#!/usr/bin/env bash
#
# scan-artifacts.sh — the mandatory post-run scanner for the `secrets-canary`
# Playwright project.
#
# Rationale (docs/11-integrated-plan.md §10): CI artifacts are a leak channel.
# A Playwright trace carries DOM snapshots *plus* network bodies *plus* console
# output; a video carries whatever was on screen; an HTML report inlines both.
# Uploading those from a run that used realistic secrets would publish the
# secrets to every person with repository read access, forever, in a location
# nobody thinks of as a secret store.
#
# The plan's answer is to invert the problem: the `secrets-canary` project runs
# with every fixture set to `CANARY-<uuid>` and every artifact turned fully ON,
# and this scanner greps the artifacts. A hit is then a *finding*, not a
# disclosure — and artifacts become the leak detector instead of the leak.
#
# The counterpart rule, enforced in tests/e2e/playwright.config.ts, is that the
# `secrets-realistic` project produces no video, no screenshots and no traces at
# all.
#
# ---------------------------------------------------------------------------
# WHAT THIS CANNOT DO — state this in every report that cites it.
#
#   * It is a canary strategy, not a proof of absence. It proves that these
#     particular byte sequences, in these particular encodings, are absent from
#     these particular files. It cannot prove that no secret leaked.
#   * It cannot read pixels. A screenshot or video frame showing a revealed
#     secret is invisible to grep. Rendered-text leakage is covered by the DOM
#     assertions in the E2E suite, not here.
#   * Compression and re-encoding defeat it. Playwright traces are ZIP archives,
#     so this script expands them; anything gzip'd inside a response body it
#     does not decompress will not be matched.
# ---------------------------------------------------------------------------
#
# Usage:
#   scripts/ci/scan-artifacts.sh [dir ...]
#
# Defaults to test-results/ playwright-report/ blob-report/.
#
# Additional canary values may be supplied by the run itself in
# test-results/canaries.json (written by tests/leak-scan). Those are scanned in
# addition to the CANARY- prefix, which catches values the harness forgot to
# register.

set -euo pipefail

DIRS=("$@")
if [ ${#DIRS[@]} -eq 0 ]; then
  DIRS=(test-results playwright-report blob-report)
fi

CANARY_PREFIX="${MV_CANARY_PREFIX:-CANARY-}"
MANIFEST="${MV_CANARY_MANIFEST:-test-results/canaries.json}"

WORKDIR="$(mktemp -d)"
trap 'rm -rf "$WORKDIR"' EXIT

PATTERNS="$WORKDIR/patterns.txt"

# ---------------------------------------------------------------------------
# Build the pattern list: every needle in every encoding an artifact writer
# might plausibly apply. Base64 is generated at all three byte alignments,
# because a canary embedded mid-payload will not be base64-aligned to its own
# first byte.
# ---------------------------------------------------------------------------
node --input-type=module -e '
import { readFileSync, existsSync } from "node:fs";

const prefix = process.argv[1];
const manifestPath = process.argv[2];

const needles = new Set([prefix]);
if (existsSync(manifestPath)) {
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
    const values = Array.isArray(parsed) ? parsed : (parsed.canaries ?? []);
    for (const v of values) {
      if (typeof v === "string" && v.length >= 8) needles.add(v);
      else if (v && typeof v.raw === "string" && v.raw.length >= 8) needles.add(v.raw);
    }
  } catch (err) {
    console.error("scan-artifacts: could not parse " + manifestPath + ": " + err.message);
    process.exit(3);
  }
}

const patterns = new Set();
const add = (s) => { if (s && s.length >= 6) patterns.add(s); };

for (const needle of needles) {
  add(needle);
  add(needle.toLowerCase());
  add(needle.toUpperCase());

  const bytes = Buffer.from(needle, "utf8");

  // base64 at three alignments, standard and url alphabets, core fragment only
  for (let shift = 0; shift < 3; shift++) {
    const padded = Buffer.concat([Buffer.alloc(shift, 0x41), bytes]);
    const b64 = padded.toString("base64").replace(/=+$/, "");
    const core = b64.slice(shift === 0 ? 0 : Math.ceil((shift * 8) / 6) + 1, b64.length - 2);
    add(core);
    add(core.replace(/\+/g, "-").replace(/\//g, "_"));
  }

  // hex, both cases
  const hex = bytes.toString("hex");
  add(hex);
  add(hex.toUpperCase());

  // percent-encoding, including over-encoding of unreserved characters
  add(encodeURIComponent(needle));
  add([...needle].map((c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")).join(""));
  add([...needle].map((c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()).join(""));

  // JSON / JS unicode escapes
  add([...needle].map((c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")).join(""));

  // UTF-16LE, as it would appear in a memory or heap dump
  add(Buffer.from(needle, "utf16le").toString("hex"));
}

process.stdout.write([...patterns].join("\n") + "\n");
' "$CANARY_PREFIX" "$MANIFEST" > "$PATTERNS"

PATTERN_COUNT="$(wc -l < "$PATTERNS" | tr -d ' ')"
echo "scan-artifacts: $PATTERN_COUNT patterns derived from the canary prefix '$CANARY_PREFIX'${MANIFEST:+ and $MANIFEST}."

# ---------------------------------------------------------------------------
# Expand every archive so compressed artifacts are actually scanned.
# Playwright traces are ZIP files; grep over the compressed bytes finds nothing
# and would report a clean run over the single richest artifact we produce.
# ---------------------------------------------------------------------------
EXPANDED="$WORKDIR/expanded"
mkdir -p "$EXPANDED"
ARCHIVES=0

for dir in "${DIRS[@]}"; do
  [ -d "$dir" ] || continue
  while IFS= read -r -d '' archive; do
    ARCHIVES=$((ARCHIVES + 1))
    target="$EXPANDED/$(printf '%s' "$archive" | tr '/ ' '__')"
    mkdir -p "$target"
    if ! unzip -qq -o "$archive" -d "$target" 2>/dev/null; then
      echo "::warning title=Unreadable artifact archive::scan-artifacts could not expand '$archive'. It was NOT scanned."
      echo "scan-artifacts: FAIL — an artifact archive could not be expanded: $archive" >&2
      echo "  An unscannable artifact is not a clean artifact." >&2
      exit 1
    fi
  done < <(find "$dir" -type f \( -name '*.zip' -o -name '*.trace' \) -print0)
done

echo "scan-artifacts: expanded $ARCHIVES archive(s)."

# ---------------------------------------------------------------------------
# Scan
# ---------------------------------------------------------------------------
SCAN_DIRS=()
for dir in "${DIRS[@]}"; do
  [ -d "$dir" ] && SCAN_DIRS+=("$dir")
done
[ -d "$EXPANDED" ] && SCAN_DIRS+=("$EXPANDED")

if [ ${#SCAN_DIRS[@]} -eq 0 ]; then
  echo "scan-artifacts: FAIL — none of the requested artifact directories exist:" >&2
  printf '  %s\n' "${DIRS[@]}" >&2
  echo >&2
  echo "  The secrets-canary project is configured with artifacts fully ON. If it" >&2
  echo "  produced no artifacts, either it did not run or its configuration was" >&2
  echo "  changed. Both mean this gate has no evidence behind it, so it fails." >&2
  exit 1
fi

FILE_COUNT="$(find "${SCAN_DIRS[@]}" -type f | wc -l | tr -d ' ')"
echo "scan-artifacts: scanning $FILE_COUNT file(s) across ${SCAN_DIRS[*]}"

HITS="$WORKDIR/hits.txt"
set +e
grep -r -a -o -b -F -f "$PATTERNS" "${SCAN_DIRS[@]}" > "$HITS" 2>/dev/null
GREP_STATUS=$?
set -e

if [ "$GREP_STATUS" -gt 1 ]; then
  echo "scan-artifacts: FAIL — grep exited $GREP_STATUS. The scan did not complete." >&2
  exit 1
fi

if [ -s "$HITS" ]; then
  echo
  echo "::error title=Canary found in CI artifacts::A canary value appears in the Playwright artifacts."
  echo "scan-artifacts: FAIL — canary material found in CI artifacts." >&2
  echo >&2
  echo "Hits per file:" >&2
  cut -d: -f1 "$HITS" | sort | uniq -c | sort -rn >&2
  echo >&2
  echo "First 40 hits (offset and matched encoding):" >&2
  head -n 40 "$HITS" >&2
  echo >&2
  cat >&2 <<'EOF'
What this means: material that in a real run would be a live credential has been
written into an artifact that CI uploads and retains. Fix the leak, not the
scanner. Do NOT add an exclusion here — an exclusion converts a detector into a
blindfold.

Do not upload this run's artifacts. If they were already uploaded, treat the
canary values as burned, delete the artifact, and record the event.
EOF
  exit 1
fi

echo
echo "scan-artifacts: PASS — 0 hits across $FILE_COUNT files and $PATTERN_COUNT patterns."
cat <<'EOF'

Canary framing (mandatory in any report citing this result):
  This is a canary strategy, NOT a proof of absence. It shows that these byte
  sequences, in these encodings, are absent from these files. It does not show
  that no secret leaked. It cannot read pixels, and it does not decompress
  response bodies nested inside artifacts.
EOF
