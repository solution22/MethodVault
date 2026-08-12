# `tests/fixtures` — deterministic fixtures, the clock seam, template databases

Owner: **@qa**. Three things live here, and each closes a gap that is expensive
to retrofit (`docs/11-integrated-plan.md` §362).

## 1. `seed(scenario)` — one fixture API

```ts
const f = await seed('two-orgs');
f.vaults.vaultA.id          // deterministic; identical on every machine
f.users.dualRole.id
f.clock.advanceHours(2)     // no waiting

const f = await seed('slice1-baseline', { canaries: true, writer });
f.canaries['aws-root.password']   // plant, then leak-scan for it
```

One entry point, on purpose. Helper functions like `createVaultWithOwner()`
grow a second, undocumented data model that drifts from the schema and produce
tests whose preconditions can only be discovered by reading three layers of
helper. Here a test's preconditions are a scenario name, and every scenario is
declared in `scenarios.ts` where a reviewer can read them end to end.

**Two modes.** Plan-only (no writer) resolves ids and values without a database
— which is what lets the authorisation matrix and the abuse cases exist before
Backend's schema does. Materialised (with a `SeedWriter`) writes the same
resolved plan into a cloned template database. Both share one plan, so a row
asserted at the unit layer and the same row asserted at the API layer are
provably the same row.

**Everything is deterministic.** Ids are `sha256(namespace ‖ scenario ‖ path)`
shaped as UUIDv7. A failing CI run reports ids you can reproduce locally.
Timestamps are offsets from `FIXTURE_EPOCH` (2026-01-01T00:00:00Z); nothing
calls `Date.now()`.

**No real credentials, ever** (CLAUDE.md §68). Secret-bearing fields are either
an obviously-synthetic placeholder or, in canary mode, `CANARY-<uuid>`.
Fixture emails use `.invalid`, which RFC 2606 guarantees can never resolve.

Scenarios: `empty`, `slice1-baseline`, `two-orgs`, `managed-partner`,
`capability-granularity`, `inheritance-and-deny`, `lifecycle`,
`approval-and-stepup`.

## 2. The Clock seam

`Clock` is a one-method port. Production supplies `systemClock`; tests supply
`TestClock`.

Why it must exist from the first commit rather than being retrofitted: every
time-dependent control in this product — grant `ends_at`, membership
`expires_at`, the 5-minute elevated session, the 120-second tier-2 token, the
10-minute idle lock, the 8-hour absolute lock, DPoP freshness, refresh-token
reuse windows, audit checkpoint cadence — has the same failure mode, *it never
expired*, and the same reason it goes untested, *testing it honestly means
waiting*. `assertExpiresAt()` asserts allow at T−1s and deny at T+1s in
microseconds.

`TestClock` counts reads, and `assertExpiresAt` fails when the read count is
zero. An implementation that calls `Date.now()` internally passes the
before-expiry half of every expiry test and fails only after a real wait that
no suite performs. Counting the reads is what catches it.

Three enforcement points, because one is not enough:

| Layer | Mechanism | Catches |
|---|---|---|
| Source | `eslint.clock.cjs` bans `Date.now()`, `new Date()`, `performance.now()`, `Temporal.Now.*` outside a clock module | new code |
| Schema | the `information_schema` conformance gate fails any expiry-bearing column with `DEFAULT now()` (plan §275) | Postgres inventing timestamps behind the injected clock |
| Build | `clock-seam.build-assertion.ts` fails if `TestClock`, `MV_TEST_CLOCK` or `__mvSetClock` reaches a production bundle (AC23) | tree-shake failures, barrel re-exports, `eslint-disable` |

A production build that contains a way to set the current time contains a way
to un-expire a revoked grant, a consumed step-up token or a removed device.
That is why the third row exists.

`eslint.clock.cjs` also carries the `Math.random` ban (plan §156: a build
failure in the crypto path), the `localStorage`/`sessionStorage` bans, the
`persistQueryClient`/`broadcastQueryClient`/devtools bans (plan §76), and the
module-boundary import bans. Wire it into the root ESLint config, which is
Lead-owned:

```js
const mv = require('./tests/fixtures/eslint.clock.cjs');
module.exports = [ ...mv.configs.all ];
```

## 3. Per-worker template databases

`withDatabase(label, fn)` clones a template into a fresh database, runs, and
drops it — even on throw.

Templates rather than truncate-between-tests, because this product's isolation
is enforced by objects a truncate does not reset: composite foreign keys, RLS
policies, a `SECURITY DEFINER` audit function, a deferred constraint trigger on
`vault_keys`. And because a test that accidentally depends on a leftover row
passes for months and then fails when the suite is reordered.

The template is built by running the project's own `npm run db:migrate` — never
a schema dump. A dump is a second definition of the schema and the two will
disagree. The template name embeds a fingerprint of the migration set, so
editing a migration rebuilds it rather than leaving a stale template that makes
"it passes locally" a permanent condition.

**No Docker** (plan §21). Locally, `startLocalPostgres()` brings up
`embedded-postgres` on port **54329** — deliberately not 5432, because a suite
that creates and drops databases should not be pointed at a developer's real
cluster. In CI, `MV_TEST_DATABASE_URL` points at the `postgres:17` service
container and `startLocalPostgres()` is a no-op. Both run the identical
migration set.

## Environment

| Variable | Purpose |
|---|---|
| `MV_TEST_DATABASE_URL` | the test database (CI service container, or set by `startLocalPostgres`) |
| `MV_TEST_ADMIN_DATABASE_URL` | a connection able to `CREATE`/`DROP DATABASE` |
| `MV_TEST_APP_DATABASE_URL` | the least-privilege `mv_app` role — required for AC13/AC14 |
| `MV_LOCAL_PG_PORT` | override the embedded-postgres port (default 54329) |
| `MV_MIGRATIONS_DIR` | override `packages/db/migrations` |

## Dependencies on other roles

`pg` and `embedded-postgres` are declared in `tests/package.json` and are **not
installed** — the Lead owns the root manifest and the lockfile. `SeedWriter`
(`HOOK_SEED_WRITER`), the `mv_app` connection string (`HOOK_MV_APP_ROLE`) and
server-side clock injection (`HOOK_CLOCK_INJECTION_SERVER`) are formal asks of
Backend; see `tests/abuse/seams.ts`.
