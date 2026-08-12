# `@mv/contracts`

The frozen boundary between `apps/api`, `apps/method-web`, `apps/portal` and `packages/db`.

This is the only three-way-owned path in the repository (`@backend @frontend @security`) and the only realistic collision point. **Change it only in pull requests that touch nothing else.**

## What lives here

| Module | Contents |
|---|---|
| `./capabilities` | The 16-capability vocabulary, the reserved-bit table, the uint32 bitmask codec |
| `./presets` | The seven presets as frozen constants, `POLICY_VERSION`, the canonical digest |
| `./envelope` | The §5.3 wire record: byte layout, suite allowlist, size caps, field-id registry |
| `./errors` | RFC 9457 problem+json, the closed `code` enum, the detail guard |
| `./headers` | Header name constants |
| `./classification` | `table.column → {class, rationale}` over every column `@mv/db` defines |
| `./api` | Request/response schemas for the Slice 1 ciphertext-bearing endpoints |

Runtime dependency: `zod` only. No crypto, no Node built-ins, no database driver — the package has to load unchanged in a browser bundle.

## The two things most likely to be got wrong

**1. `autofill` is removed, and its bit is reserved.** There are exactly 16 capabilities, occupying bits 0–16 with **bit 2 permanently unavailable**. A future browser extension reintroduces `autofill` at bit 2 under a *new* `policy_version`. It must never be renumbered into a different bit, because every issued grant is a stored bitmask and renumbering silently changes what those grants mean. `assertCapabilityMask` rejects the reserved bit by name so this failure is legible.

**2. `detail` never echoes a request body.** Error bodies land in logs, devtools, screenshots and CI artefacts. `detail` may name field ids, lengths and enum values; it may not contain anything the caller supplied as content. This is enforced structurally — `problemDetail(messageId, params)` builds from a closed template table whose parameters are numbers, enum members and validated field ids — with `assertSafeDetail` as the backstop for hand-written strings.

## Presets live here, not in `@mv/policy`

Plan §3 lists `@mv/policy/presets` as server-only. The **frozen table** is nonetheless in `@mv/contracts` because:

- the preset→capability matrix is not confidential — the effective-access explainer renders all 16 rows client-side, and `@mv/policy/render` is explicitly a shared export;
- `packages/db` migration 0004 must insert the same digest into `policy_versions`, and `@mv/db` must not depend on a server-only package;
- one frozen table with one snapshot test is a stronger guarantee than the same table in two packages.

What stays server-only is **resolution**: the nine-step lattice, the ceilings, and the explanation trace. `@mv/policy/presets` should import `PRESETS` from here rather than restate it.

Any change to `presets.snapshot.json` or `src/presets.ts` fails `src/presets.snapshot.test.ts`, which routes the change through the Security CODEOWNERS on this path and forces a new `policy_version`. **Do not regenerate the snapshot to make the test pass.**

## What `@mv/policy` must export

Written down here so the next wave can build against a frozen capability vocabulary. Four subpaths, and the split is a security boundary enforced three ways — the `exports` map, a dependency-cruiser rule, and a build-output bundle scan — because a lint rule is one `eslint-disable` away.

### `@mv/policy/types` — **shared**

Types and pure data with no resolution logic. Safe in a client bundle.

```ts
type Subject      = { kind: "user"; userId: string } | { kind: "group"; groupId: string };
type Scope        = { kind: "org" | "vault" | "collection" | "item"; id: string };
type Ancestry     = readonly Scope[];                    // [org, vault, collection?, item?], depth ≤ 4
type GrantView    = { grantId, effect, mask, presetId, scope, subject, startsAt, endsAt, conditions, policyVersion };
type Decision     = { effective: number; conditional: number; capsVersion: number };
type TraceStep    = { step: 1..9; messageId: string; params: Record<string, string|number|boolean>; redacted: boolean };
type Explanation  = { decision: Decision; steps: readonly TraceStep[] };
```

`TraceStep` carries `{messageId, params}`, never prose: the client owns wording, localisation and screen-reader phrasing. A trace node the viewer cannot decrypt arrives `redacted: true` and renders as *"a collection you cannot view"*.

### `@mv/policy/engine` — **server only**

```ts
resolve(input: ResolveInput, clock: Clock): Decision;
explain(input: ResolveInput, clock: Clock): Explanation;
dryRun(input: ResolveInput, change: ProposedChange, clock: Clock): { before: Decision; after: Decision };
```

Requirements the engine must satisfy, all of which are assertable:

- **Deny wins globally.** `effective = OR(allow) & ceiling[memberKind] & ~OR(deny)`. A deny at any ancestor removes those capabilities everywhere below and cannot be overridden by a more specific allow. Specificity ordering is rejected (ADR 0013).
- Subject-state checks (session, user, membership, expiry) run **before** the lattice, as a gate, not as denies.
- The clock is **injected**. `Date.now()` and `new Date()` are lint-banned and the seam is compile-excluded from production bundles.
- `resolve` and `explain` must agree on every input. This is a property test, not a unit test.
- Monotonicity: adding an allow never reduces `effective`; adding a deny never increases it.
- The engine must not appear in any client bundle, and CI asserts its absence.

### `@mv/policy/presets` — **server only**

```ts
import { PRESETS, POLICY_VERSION } from "@mv/contracts/presets";   // re-export, do not restate
ceilingFor(memberKind: MemberKind): number;                        // frozen code constants
assertPolicyRegistryMatches(row: PolicyVersionRow): void;          // boot-time check vs the DB
```

Ceilings deliberately have no database column: a DB-writable ceiling is the same privilege-escalation surface as a DB-writable preset. If ceilings ever change, the digest in `@mv/contracts` must widen to cover them and `policy_versions` must gain a new row.

### `@mv/policy/render` — **shared**

```ts
renderDecision(d: Decision): { capability: Capability; allowed: boolean; conditional: boolean }[];
renderTrace(e: Explanation): RenderableTrace;   // pure formatting; no resolution
```

Rendering only. If `render` ever needs to decide something, that decision belongs in `engine`.
