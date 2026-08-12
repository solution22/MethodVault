# `tests/` — definition of done and evidence requirements

Owner: **@qa** (`.github/CODEOWNERS`). `tests/authz-matrix/**` is co-owned with
Backend, `tests/abuse/**` with Security.

---

## The standing rule

> **"Tests pass" is not evidence. A slice claim without verbatim command output,
> the authorisation-matrix IDs covered, the IDs deliberately deferred, and a
> review by an agent that did not author the code, is an unverified claim and
> must be reported as one.**

`docs/10-risk-register.md` lists **"false confidence from passing tests"** as a
High risk in its own right, alongside cross-client access and key-hierarchy
flaws. It is on that list because in a zero-knowledge product the tests are the
*only* thing standing between a design document and a claim made to a client. A
green tick that nobody can trace to an assertion is worse than a red one: red
gets fixed.

`CLAUDE.md` §86 says the same thing from the other direction: *never claim
completion when required tests have not run; report environmental blockers
explicitly.*

---

## Definition of done for a slice

A slice is done when **all seven** hold. Six out of seven is not done.

1. **Every acceptance criterion has a named, executed assertion.** Not "covered
   by the E2E suite" — a file path, a test name, and its output.
2. **The full PR lane is green, and `scripts/ci/pending-gates.txt` is empty.**
   Every line in that file is a CI gate that ran nothing and reported PENDING.
   A lane green with pending gates is green about nothing.
3. **The nightly lane has run and been triaged** — full E2E across Chromium and
   WebKit, the axe sweep, fast-check at 10k runs with the seed recorded, and
   Stryker at ≥85% on `packages/crypto` and the policy engine.
4. **The authorisation-matrix IDs are enumerated**: covered, and deliberately
   deferred with a reason. `formatSummary()` prints the deferred list; paste it.
5. **A manual accessibility pass** — keyboard plus NVDA and VoiceOver — signed
   by someone who did not author the screens. Axe covers roughly 30–40% of WCAG
   2.2 AA; automated green is not an accessibility claim.
6. **Security and QA review by agents that did not author the code**
   (CLAUDE.md §82). Findings resolved, or accepted in writing with a named
   accepter.
7. **The report states what was NOT tested**, and states the canary framing
   verbatim wherever a leak-scan result is cited.

---

## What a slice report must contain

### a. Verbatim command output

Not a summary. Not "all tests passed". The actual output, with the command line
above it:

```
$ npm run test:authz
  …
  passed 41 · failed 0 · pending 14
```

A paraphrase cannot be checked. Verbatim output shows the counts, and the
counts are where an honest report and a hopeful one differ — a suite that
reports `0 passed` is passing.

### b. Authorisation-matrix IDs, covered and deferred

```
Covered  (41): AZ-001 … AZ-029, AZ-033 … AZ-039, AZ-044 … AZ-047
Deferred (14): AZ-030, AZ-031, AZ-032 — HOOK_CLASS3_BYTE_COUNTER not implemented
               AZ-040 … AZ-043      — step-up lands in Slice 1.5
               AZ-050 … AZ-055      — the explainer is Slice 2
```

Every deferred ID needs a reason and an owner. "Not yet implemented" is a
reason; silence is not.

### c. Which of the 30 Slice 1 criteria were demonstrated

Cite the criterion number, the test that proves it, and the output. A criterion
with no test is deferred, not met.

### d. The canary framing, verbatim

Any report citing a leak-scan result must reproduce the framing statement from
`tests/leak-scan/README.md`. `LeakReport.toText()` appends it automatically so
it cannot be dropped by forgetting.

### e. What was not tested

Environmental blockers, seams not yet provided, surfaces deferred. Explicitly.

### f. The claim, stated precisely

Plan §496: *the Slice 1 report must claim "the server cannot read vault
contents" and must **not** claim "reveal is protected".* Different claims,
different evidence. `Copy only` and `View` differ only by on-screen display
(ADR 0012); neither withholds the secret, so no report may imply that a preset
prevents disclosure.

---

## What is in here

| Path | What it is |
|---|---|
| `leak-scan/` | The reusable canary harness. Network, browser storage, server logs, `pg_dump`, object store. Used by every slice. |
| `fixtures/` | `seed(scenario)`, the injectable `Clock`, per-worker Postgres template databases, the lint-rule config, the production-bundle assertions. |
| `authz-matrix/` | The authorisation matrix as **data** (`matrix.ts`), plus a runner that executes every row at unit and API level. |
| `abuse/` | The twelve abuse cases as skeletons with their assertions written out, and `seams.ts` — the formal fault-injection ask. |
| `e2e/` | `playwright.config.ts` (two projects, two origins), the mandatory artifact scanner, spec skeletons. |
| `package.json` | Declares the tooling this role needs. **Nothing is installed.** |

---

## Slice 1 acceptance criteria: where each one lives

Legend — **HOME**: the assertion lives in this harness. **PARTIAL**: this
harness carries part of it; another role owns the rest. **ELSEWHERE**: no home
here; the CI gate exists but the test belongs to another role.

| # | Criterion (abbreviated) | Status | Where |
|---|---|---|---|
| 1 | Unauthenticated `/api/v1/*` → 401 | HOME | `authz-matrix` AZ-001 |
| 2 | Device enrolment, non-extractable key, key-log genesis | PARTIAL | key-log: `abuse` AB-05; private key absent from requests: `leak-scan` network. Non-extractability is Security/Frontend. |
| 3 | Vault `org_id` from session; client value ignored | HOME | AZ-003 |
| 4 | Vault keys CSPRNG client-side, never transmitted unwrapped | PARTIAL | `leak-scan` network proves absence for a planted value; "no code path" is Security's crypto suite + `boundaries` gate |
| 5 | Argon2id params from envelope; downgrade refused | HOME | AB-12 + seam `FAULT_KDF_PARAM_DOWNGRADE` |
| 6 | Request body is ciphertext only, schema-validated | PARTIAL | `leak-scan` network; the frozen schema is `packages/contracts` (Backend) |
| 7 | **Canary appears zero times**, report states hit counts + framing | **HOME** | `tests/leak-scan` — this is the criterion the harness was built for |
| 8 | Round-trip decrypt reproduces plaintext across four classes | ELSEWHERE | Security's crypto suite; `e2e/specs/smoke.spec.ts` covers the end-to-end path |
| 9 | Every negative crypto case: typed error, no partial plaintext | PARTIAL | API-side subset in AB-06; primitive-level vectors are `packages/crypto` (Security) |
| 10 | Envelope X for Y rejected; replay rejected; ciphertext unchanged | HOME | AB-06, AB-05 |
| 11 | Unknown `format_version` / `suite_id` rejected before key material | HOME | AB-06 |
| 12 | Lock: storage clean, DOM clean, memzero, reload recovers nothing | PARTIAL | storage sweep is HOME (`leak-scan`); DOM and memzero need `HOOK_LOCK_STATE_ATTRIBUTE` + `HOOK_MEMZERO_TELEMETRY` |
| 13 | Audit: allowlist, chain, fault-injected failure rolls back | HOME | AB-09 (nine assertions) |
| 14 | Cross-tenant: 404 at API, zero rows via SQL, GUC unset errors | HOME | AZ-002, AZ-006, AZ-007, AZ-008, AZ-011 |
| 15 | Schema conformance, two-way classification | ELSEWHERE | CI gates `db-conformance` + `classification`; the tests are `packages/db` (Backend/Security) |
| 16 | **Authorisation without keys is inert** | HOME | AZ-015, AB-03 |
| 17 | Version authenticity, Merkle leaf for withheld fields | HOME | AB-05 |
| 18 | Per-field withholding: zero class-3 bytes over a session | HOME | AZ-030/031/033/035/037 + the runner's `proxy` layer (needs `HOOK_CLASS3_BYTE_COUNTER`) |
| 19 | Recovery envelope invariant raises at COMMIT | ELSEWHERE | scenarios carry `withRecoveryEnvelope`; the trigger test is `packages/db` (Backend) |
| 20 | DPoP: replay without device key rejected; removal wipes key | HOME | AB-04 |
| 21 | Compromised IdP yields zero plaintext | HOME | AB-10 + seam `FAULT_IDP_COMPROMISE` |
| 22 | KMS second-wrap present; stored bytes ≠ submitted bytes | PARTIAL | unavailability via `FAULT_KMS_UNAVAILABLE`; the stored-bytes comparison is Backend |
| 23 | **Injectable clock; seam absent from production bundle** | **HOME** | `fixtures/clock.ts`, `eslint.clock.cjs`, `clock-seam.build-assertion.ts`, AZ-014/025–029 |
| 24 | capsMask matches `/access/effective` over 500 pairs | HOME | AZ-052 + CI gate `caps-differential` |
| 25 | Idempotency: replay identical, retry with same ciphertext no false 409 | **NO HOME** | contract tests (Backend). Flagged: the subtle half — the client must not re-encrypt on retry, so the server fingerprint must be computed over bytes stable across retries (plan §334) — has no test anywhere yet. |
| 26 | Step-up: 401 challenge, 300s hard expiry, tier-2 single use | HOME | AZ-040–043 |
| 27 | CSP + Trusted Types against the **production** build | PARTIAL | `playwright.config.ts` runs `vite preview`; `assertNoServiceWorker` is HOME; the CSP itself needs `HOOK_PROD_CSP_CONFIG_IN_REPO` |
| 28 | WASM pin: byte-flipped libsodium refuses to initialise | **NO HOME** | Security owns; no CI gate exists yet either |
| 29 | Accessibility: axe zero serious/critical, manual NVDA + VoiceOver | PARTIAL | `nightly.yml` `a11y` job; the manual pass is a human gate recorded in the slice report |
| 30 | OpenAPI byte-identical, policy checksum, migrations, SBOM, provenance, independent review | HOME (CI) | `pr.yml` `openapi` + `build-sbom`; `release.yml`; independent review via CODEOWNERS |

**Criteria with no home anywhere: 25 (idempotency) and 28 (WASM pin).** Both
need an owner before Slice 1 can be claimed.

---

## Running things

Nothing runs yet: no dependencies are installed and no application code exists.
When it does:

```bash
npm run test:unit:coverage          # unit + component, coverage thresholds
npm run test:vectors                # crypto KAT + frozen regression vectors
npm run test:authz                  # the authorisation matrix, both layers
npm run test:abuse                  # abuse cases
npm run test:e2e                    # both Playwright projects
npm run test:e2e:smoke              # PR lane: secrets-canary, Chromium, @smoke
npm run test:bundle-scan            # production-bundle assertions
bash scripts/ci/scan-artifacts.sh   # canary scan over CI artifacts
bash scripts/ci/check-ownership.sh --list   # print the branch-ownership map
```

Local Postgres comes from `embedded-postgres` on port 54329 (no Docker). CI
uses a `postgres:17` service container. Both run the identical migration set.

---

## CI lanes

| Lane | File | Blocks | Budget |
|---|---|---|---|
| PR | `.github/workflows/pr.yml` | yes — see the `[BLOCK]`/`[WARN]` prefixes | ≤12 min |
| Nightly | `.github/workflows/nightly.yml` | no, but gates a **slice** | ~45–70 min |
| Release | `.github/workflows/release.yml` | yes | — |

Two structural rules in the PR lane:

**No silent passes.** `npm run x --if-present` returns 0 when the script does
not exist, which would make the whole lane green from the first commit while
running nothing. Every gate goes through `scripts/ci/require-script.sh`, which
**fails** on a missing script unless the gate id is listed in
`scripts/ci/pending-gates.txt`. That file is `@qa`-owned, printed in every run
summary, and must be empty before a slice is claimed.

**No skipped-means-passed.** GitHub treats a `skipped` dependency as satisfied.
The `gate-summary` job runs with `if: always()` and fails unless every blocking
job reported `success` — treating `skipped` and `cancelled` as failures.

---

## Tooling dependencies this role needs (declared, not installed)

`tests/package.json` lists them. **The QA role does not run `npm install` and
does not write the root `package.json`, `package-lock.json` or
`tsconfig.base.json`** — the Lead owns those and batches them, because four
agents editing one lockfile is the highest-collision path in the repository.

Two things the Lead must do before any of this executes:

1. **Add `tests` to the root `workspaces` array**, or hoist these into root
   `devDependencies`. The root currently declares `packages/*` and `apps/*`
   only, so `tests/package.json` is inert and every import in `tests/**`
   resolves to nothing.
2. **Add the script names** from `tests/package.json` to the root manifest with
   the right workspace plumbing. `require-script.sh` looks them up in the
   **root** manifest; the gate ids in `pending-gates.txt` map one-to-one.

Also Lead-owned, before branch protection is enabled: pin every third-party
GitHub Action to a full commit SHA (tags are mutable — `uses: foo/bar@v4` is a
supply-chain trust decision renewed on every run), and add a
`.github/dependabot.yml` entry for `github-actions`.

---

## Things this harness deliberately cannot do

Stated here so they are never implied elsewhere.

- **The leak scan is a canary strategy, not a proof of absence.** It cannot see
  plaintext that was never planted, a secret rendered as pixels, a payload it
  did not decode, or a side channel.
- **Coverage measures what ran, not what was asserted.** That is what the
  mutation-testing target exists for, and why it is scoped to the two modules
  where a vacuous assertion is actually dangerous.
- **Timing parity between 404 and 403 is a warning, not a gate** (plan §330).
  Query count and query shape *are* asserted; perfect timing equality is not
  claimed, because a flaky timing gate trains people to ignore red.
- **Nothing here defends against a compromised deployment.** Every client-side
  control this harness tests runs in JavaScript the server ships. That is the
  top risk in the register, it is unmitigable in a web application, and no test
  in this directory can detect it from inside the browser. See ADR 0011 and
  decision D2.
