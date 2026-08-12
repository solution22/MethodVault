#!/usr/bin/env bash
#
# require-script.sh — run a CI gate, and fail loudly if the gate has no
# implementation behind it.
#
# The problem this solves (plan §10, and CLAUDE.md §86 "never claim completion
# when required tests have not run"): `npm run x --if-present` returns 0 when
# the script does not exist. A CI lane built on `--if-present` reports green
# from the first commit and stays green until somebody notices that nothing ran.
# That is the exact "false confidence from passing tests" risk in the register.
#
# Rules:
#   * If the npm script exists, it runs. Its exit code is the gate's result.
#   * If it does not exist and the gate id is NOT in pending-gates.txt, the gate
#     FAILS. Missing implementation is a red gate, never a green one.
#   * If it does not exist and the gate id IS in pending-gates.txt, the gate
#     reports PENDING: exit 0, plus a GitHub warning annotation and a line in
#     the job summary. Adding an entry to that file is a reviewed change to a
#     @qa-owned path, so a gate can only be silenced deliberately and visibly.
#
# pending-gates.txt must be empty before any slice may be claimed complete.
# See tests/README.md, "Definition of done".
#
# Usage:
#   scripts/ci/require-script.sh <gate-id> <npm-script> [-- extra args]

set -euo pipefail

GATE_ID="${1:-}"
NPM_SCRIPT="${2:-}"
shift 2 || true

if [ -z "$GATE_ID" ] || [ -z "$NPM_SCRIPT" ]; then
  echo "usage: require-script.sh <gate-id> <npm-script> [args...]" >&2
  exit 2
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PENDING_FILE="$REPO_ROOT/scripts/ci/pending-gates.txt"

note() {
  echo "$1"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    echo "$1" >> "$GITHUB_STEP_SUMMARY"
  fi
}

script_exists() {
  node -e '
    const fs = require("node:fs");
    const pkg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    process.exit((pkg.scripts && pkg.scripts[process.argv[2]]) ? 0 : 1);
  ' "$REPO_ROOT/package.json" "$NPM_SCRIPT"
}

script_body() {
  node -e '
    const fs = require("node:fs");
    const pkg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    process.stdout.write((pkg.scripts && pkg.scripts[process.argv[2]]) || "");
  ' "$REPO_ROOT/package.json" "$NPM_SCRIPT"
}

# A forwarding script — `npm run x --workspaces --if-present` — exits 0 when
# there are no workspaces, or when no workspace declares the script. That is
# exactly the silent pass this wrapper exists to prevent, and the root manifest
# already ships several of them. Count real workspaces before trusting one.
workspace_count() {
  node -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const root = process.argv[1];
    let n = 0;
    for (const group of ["packages", "apps"]) {
      const dir = path.join(root, group);
      if (!fs.existsSync(dir)) continue;
      for (const entry of fs.readdirSync(dir)) {
        if (fs.existsSync(path.join(dir, entry, "package.json"))) n += 1;
      }
    }
    process.stdout.write(String(n));
  ' "$REPO_ROOT"
}

is_pending() {
  [ -f "$PENDING_FILE" ] || return 1
  grep -Eq "^[[:space:]]*${GATE_ID}([[:space:]]|$)" "$PENDING_FILE"
}

if script_exists; then
  BODY="$(script_body)"
  WORKSPACES="$(workspace_count)"

  # A `--workspaces` forwarding script with zero workspaces runs nothing and
  # exits 0. Treat it exactly like a missing script.
  case "$BODY" in
    *--workspaces*)
      if [ "$WORKSPACES" = "0" ]; then
        if is_pending; then
          note "::warning title=PENDING GATE::${GATE_ID} — '${NPM_SCRIPT}' forwards to workspaces and there are none. Nothing ran."
          note "PENDING GATE ${GATE_ID}: nothing ran. This gate is NOT evidence of anything."
          exit 0
        fi
        echo "::error title=Vacuous gate::${GATE_ID} — '${NPM_SCRIPT}' forwards to workspaces and there are none." >&2
        cat >&2 <<EOF

gate ${GATE_ID}: FAIL — \`${NPM_SCRIPT}\` is a workspace-forwarding script and
there are no workspaces under packages/ or apps/.

  ${NPM_SCRIPT}: ${BODY}

It would exit 0 having run nothing, which is the silent pass this wrapper
exists to prevent. Either implement the gate, or list ${GATE_ID} in
scripts/ci/pending-gates.txt with a reason.
EOF
        exit 1
      fi
      case "$BODY" in
        *--if-present*)
          note "::warning title=Weak gate::${GATE_ID} — '${NPM_SCRIPT}' uses --if-present, so a workspace that does not declare it is silently skipped. Verify coverage per workspace."
          ;;
      esac
      ;;
  esac

  echo "gate ${GATE_ID}: running \`npm run ${NPM_SCRIPT}\` (${WORKSPACES} workspace(s))"
  if is_pending; then
    note "::warning title=Stale pending gate::Gate '${GATE_ID}' is listed in scripts/ci/pending-gates.txt but \`${NPM_SCRIPT}\` now exists. Remove the entry."
  fi
  exec npm run "$NPM_SCRIPT" --silent -- "$@"
fi

if is_pending; then
  REASON="$(grep -E "^[[:space:]]*${GATE_ID}([[:space:]]|$)" "$PENDING_FILE" | head -n1 | sed -E "s/^[[:space:]]*${GATE_ID}[[:space:]]*//")"
  note "::warning title=PENDING GATE::${GATE_ID} — npm script '${NPM_SCRIPT}' does not exist yet. ${REASON}"
  note "PENDING GATE ${GATE_ID}: nothing ran. This gate is NOT evidence of anything."
  exit 0
fi

echo "::error title=Missing gate implementation::${GATE_ID} — npm script '${NPM_SCRIPT}' does not exist." >&2
cat >&2 <<EOF

gate ${GATE_ID}: FAIL — there is no \`${NPM_SCRIPT}\` script in the root package.json.

A CI gate with nothing behind it must fail, not pass. Choose one:

  1. Implement the gate (add the npm script), or
  2. Add an explicit line to scripts/ci/pending-gates.txt:

       ${GATE_ID}    reason, owning role, and the slice it lands in

     That file is @qa-owned, so silencing a gate is a reviewed decision and is
     printed in every run's job summary. It must be empty before a slice can be
     claimed complete.
EOF
exit 1
