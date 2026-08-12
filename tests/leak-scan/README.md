# `tests/leak-scan` — the canary harness

Owner: **@qa**. Consumed by every slice. Do not fork it; extend it.

---

## The framing statement — reproduce this verbatim in any report that cites a result from this harness

> **This is a canary strategy, not a proof of absence.**
>
> A green result shows that specific high-entropy tokens, in a specific set of
> encodings, were absent from a specific set of places at a specific moment. It
> does not show that no secret leaked. It cannot see plaintext that was never
> planted as a canary, a secret rendered as pixels in a screenshot or video
> frame, a secret inside a payload we did not decode, a secret that left by a
> channel this run did not exercise, or information carried by timing, size or
> ordering rather than by bytes.
>
> A green result raises the cost of an undetected leak. It is evidence, not a
> guarantee.

This is not boilerplate humility. `docs/10-risk-register.md` lists **"false
confidence from passing tests"** as a High risk in its own right, and
`docs/11-integrated-plan.md` §354 requires the framing to appear in *every*
report. A leak scan is the single most quotable green tick in this product and
therefore the one most likely to be over-claimed. `LeakReport.toText()` and
`toMarkdown()` append the statement automatically so it cannot be omitted by
forgetting.

---

## What it covers

| Source | Module | Notes |
|---|---|---|
| `network.requests` | `network.ts` | method, URL, every header name and value, body (text, binary as utf8/latin1/hex) |
| `network.hosts` | `network.ts` | one-entry host allowlist; a request to an undeclared host is a finding **even without a canary** |
| `network.responses` | `network.ts` | a canary in a *response* means the server held plaintext |
| `network.websockets` | `network.ts` | frames sent and received |
| `browser.localStorage` | `browser-storage.ts` | keys and values |
| `browser.sessionStorage` | `browser-storage.ts` | keys and values |
| `browser.indexedDB` | `browser-storage.ts` | **every** database via `indexedDB.databases()`, every store, keys and records, binary as hex *and* utf8 |
| `browser.cookies` | `browser-storage.ts` | via `BrowserContext.cookies()`, so `httpOnly` is included |
| `browser.cacheStorage` | `browser-storage.ts` | every cache, request URLs and response bodies |
| `browser.opfs` | `browser-storage.ts` | Origin Private File System, where supported |
| `server.logs` | `server-logs.ts` | streamed, at **debug** level, from `$MV_SERVER_LOG_DIR` |
| `db.pg_dump` | `pg-dump.ts` | `pg_dump --data-only`, every column |
| `objectstore.contents` | `object-store.ts` | adapter-based; **deferred** in Slice 1 with a written reason |

## Design rules that make the result mean something

**A source that was not scanned is not a clean source.** Every scanner
registers its source before running. An exception, a missing binary, an
unsupported browser API, or zero files found produces an `unverifiable` row that
**fails** `assertClean()`. The failure mode this prevents is the important one:
a scanner that silently drops a surface leaves a shorter list of green ticks and
nobody counts the rows.

Concretely, these all fail rather than pass:

- `indexedDB.databases()` unavailable (Firefox) — because scanning a hard-coded
  list of database names finds only the leaks somebody already thought of;
- `pg_dump` not on `PATH`, or producing zero bytes;
- no log files under `MV_SERVER_LOG_DIR` — the usual cause is the server logging
  to stdout, which means acceptance criterion 7 is untested;
- zero requests intercepted — the recorder attached too late;
- an artifact archive that cannot be expanded (`scripts/ci/scan-artifacts.sh`).

**Every encoding, not the raw value.** Nothing leaks in the form you planted it.
`canary.ts` searches raw, upper, lower, base64 at all three byte alignments
(standard and URL alphabets), hex in both cases, percent-encoded and
over-percent-encoded, `\u`-escaped, and UTF-16LE hex. Base64 alignment is the
subtle one: a canary at byte offset 7 of a JSON body is not base64-aligned to
its own first byte, so `btoa(canary)` as a pattern misses it.

**Streaming with overlap.** `StreamingMatcher` keeps a `longestNeedle - 1`
overlap between chunks. Without it, a canary straddling a 64 KiB read boundary
is missed — precisely in the large outputs (dumps, logs) where leaks hide.

**Reports never restate the leak.** A hit is reported as
`[REDACTED-CANARY:43B]` plus masked surrounding context. Leak reports get pasted
into tickets and chat; a report that quotes the leaked value is a second leak.

**Host allowlist violations are recorded as hits.** They fail the same
assertion. A security product that contacts an undeclared host has already
failed, whether or not that request carried a secret.

## What it deliberately does not cover

- **The JS heap.** A decrypted `string` still referenced in memory cannot be
  swept from here. This is why key material stays in `Uint8Array`/WASM and is
  explicitly `sodium_memzero`'d (plan §306), and why R13 strengthens the rule to
  "secret material must never enter UI state".
- **Pixels.** A screenshot or video frame showing a revealed secret is invisible
  to grep. DOM-level assertions in the E2E suite cover rendered text; nothing
  covers an image.
- **The OS clipboard**, and any clipboard history or cloud sync behind it.
- **WAL / PITR archives, backups, replicas** — the same bytes in other places.
- **Timing, size and ordering side channels.**
- **Extension storage**, and anything an extension copied out.

## Usage

Browser test:

```ts
import { startLeakScan } from '../leak-scan/index.ts';

const scan = await startLeakScan(page, {
  fields: ['item.password', 'item.totpSeed', 'item.noteBody'],
  allowedHosts: [new URL(process.env.MV_STAFF_BASE_URL!).host],
});

await createItem(page, scan.values);   // plant them
await revealSecret(page);
await lockVault(page);

await scan.finish({ page, additionalOrigins: [process.env.MV_PORTAL_BASE_URL!] });
scan.report.assertClean();
```

Node integration test:

```ts
const report = new LeakReport('slice-1 at-rest scan');
const canaries = [makeCanary('item.password', plantedValue)];
await scanServerLogs({ canaries, report });
await scanPgDump({ canaries, report });
await scanObjectStore({ canaries, report });      // records as deferred
report.assertClean({ allowDeferred: true });      // the deferral is at the call site, in review
```

## Environment

| Variable | Purpose |
|---|---|
| `MV_TEST_DATABASE_URL` | connection string for `pg_dump` |
| `MV_PG_DUMP` | override the `pg_dump` binary |
| `MV_SERVER_LOG_DIR` | directory the API writes structured debug logs to under test |
| `MV_LEAK_REPORT_DIR` | where reports are written (default `test-results/leak-scan`) |
| `MV_CANARY_MANIFEST` | manifest of planted values, read by `scripts/ci/scan-artifacts.sh` (default `test-results/canaries.json`) |

## Dependencies on other roles

The harness cannot scan what is not produced. These are tracked as formal asks
in `tests/abuse/seams.ts`:

- **Backend** must write structured logs to `MV_SERVER_LOG_DIR` at debug level
  under test. Without it, `server.logs` reports UNVERIFIABLE and AC7 is not met.
- **Backend** must expose `MV_TEST_DATABASE_URL` pointing at the same database
  the run wrote to, and `pg_dump` must be installed in the CI image.
- **Frontend** must not register a service worker (AC27). `assertNoServiceWorker`
  enforces it, and it is also what keeps route interception complete.

## Duplication with `scripts/ci/scan-artifacts.sh`

The artifact scanner derives the same encoding set in shell plus inline Node. It
must run when `node_modules` is absent and after the E2E job has already failed,
so it cannot import this module. `variantParityFixture()` exists so a unit test
can assert the two derive the same set — if they drift, the artifact scanner
becomes the weaker of the two and nobody notices.
