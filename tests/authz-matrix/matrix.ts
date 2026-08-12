/**
 * The authorisation matrix — DATA, not prose.
 *
 * docs/11-integrated-plan.md §350: "Every row of the authorisation matrix is
 * asserted at unit *and* API level. A resolver that says 'deny' while the
 * endpoint returns data is precisely the false confidence docs/10 warns about."
 *
 * ---------------------------------------------------------------------------
 * WHY A TABLE AND NOT A DIRECTORY OF TEST FILES
 *
 * A permissions model written as prose in a design document and re-expressed as
 * a hundred hand-written `it()` blocks has three failure modes, all of which
 * this product cannot afford:
 *
 *   1. **You cannot tell what is missing.** Coverage of a permission model is
 *      not a line-coverage number; it is a question about the cross-product of
 *      subject kinds, grant sources, scopes, conditions and capabilities. That
 *      question is only answerable if the cross-product is enumerated
 *      somewhere. Here it is enumerated, with `status: 'todo'` on the rows that
 *      have no implementation yet — so the gaps are visible instead of absent.
 *
 *   2. **Unit and API assertions drift.** Two hand-written suites for the same
 *      rule inevitably test slightly different things, and the difference is
 *      never written down. Here one row drives both layers by construction.
 *
 *   3. **A deleted test looks like a passing test.** Deleting a row from this
 *      file is a visible diff against a numbered, referenced identifier.
 *      Deleting an `it()` block from a 900-line spec is not.
 *
 * Row ids are permanent. ADR 0012 cites AZ-030/031/032 by number; the slice
 * report cites the ids covered and the ids deliberately deferred. Renumbering
 * breaks those references, so add new rows at the end of a band rather than
 * inserting.
 *
 * ---------------------------------------------------------------------------
 * WHAT CHANGED AFTER ADR 0012 (decision D1 — no browser extension in MVP)
 *
 * `autofill` no longer exists. The capability set is 16, not 17, with the
 * `autofill` identifier RESERVED so a future extension cannot collide with a
 * number already baked into an issued `policy_version`. The preset `Use only`
 * is now `Copy only`.
 *
 * The consequence for this matrix is specific and easy to get wrong: the
 * per-field withholding assertion no longer targets `Use only` holders. `Copy
 * only` and `View` differ only by on-screen display; **both receive class-3
 * envelopes**. Withholding now targets readers holding **neither `copy_secret`
 * nor `reveal_secret`** — metadata-only readers. AZ-030 asserts exactly that,
 * AZ-031 asserts the converse for `Copy only`, and AZ-032 pins the enum.
 */

import type { ScenarioName, Capability, Preset } from '../fixtures/scenarios.ts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type MatrixGroup =
  | 'tenant-isolation'
  | 'grant-sourcing'
  | 'lifecycle-and-time'
  | 'capability-granularity'
  | 'approval-and-step-up'
  | 'explainability';

/** Where the capability under test comes from, if anywhere. */
export type GrantSource =
  | 'none' // no grant exists
  | 'direct-user' // access_grants row, subject = user
  | 'group' // access_grants row, subject = group
  | 'inherited-org'
  | 'inherited-vault'
  | 'inherited-collection'
  | 'preset' // preset constant under a policy_version
  | 'member-kind-ceiling' // the ceiling, not a grant
  | 'deny-row' // access_grants with effect = deny
  | 'sql-inserted' // written directly to the DB, bypassing the API
  | 'structurally-impossible'; // the row cannot exist (composite FK)

export type Condition =
  | 'none'
  | 'time-window'
  | 'membership-expiry'
  | 'subject-state'
  | 'requires_step_up'
  | 'requires_approval'
  | 'policy-version'
  | 'access-generation';

export type Outcome =
  | 'allow'
  | 'deny' // 403 CAPABILITY_DENIED
  | 'not_found' // 404 — out of tenant, or in-tenant without discover
  | 'unauthenticated' // 401
  | 'step_up_required' // 401 with the challenge body
  | 'approval_required' // 403 APPROVAL_REQUIRED
  | 'conflict' // 409
  | 'structurally_impossible' // the database refuses; not an app-layer check
  | 'error'; // any other typed failure

/**
 * Where a row must be asserted. Plan §350 requires unit AND api for every row
 * that has both. `sql` means asserted with a direct connection as `mv_app`,
 * bypassing the API entirely — the only way to test RLS and composite-FK
 * claims. `proxy` means asserted at the wire, counting bytes. `crypto` means
 * the assertion is about key possession, not about a policy decision.
 */
export type AssertionLayer = 'unit' | 'api' | 'sql' | 'proxy' | 'crypto' | 'ui';

export interface Expectation {
  readonly outcome: Outcome;
  readonly httpStatus?: number;
  /** From the closed error-code enum in plan §328. */
  readonly errorCode?:
    | 'NOT_FOUND'
    | 'CAPABILITY_DENIED'
    | 'ENVELOPE_REJECTED'
    | 'VERSION_CONFLICT'
    | 'PRECONDITION_REQUIRED'
    | 'IDEMPOTENCY_KEY_REUSED'
    | 'STEP_UP_REQUIRED'
    | 'APPROVAL_REQUIRED'
    | 'POLICY_VERSION_STALE'
    | 'RATE_LIMITED'
    | 'GENERATION_STALE'
    | 'AUDIT_UNAVAILABLE';
  /** Extra assertion the row demands beyond the outcome. */
  readonly also?: string;
}

export interface MatrixRow {
  readonly id: string;
  readonly group: MatrixGroup;
  readonly title: string;
  /** Fixture scenario this row runs against. */
  readonly scenario: ScenarioName;
  /** Subject: a user key within the scenario. */
  readonly subject: string;
  /** Resource under test: entity kind and scenario key. */
  readonly scope: { readonly kind: 'org' | 'vault' | 'collection' | 'item' | 'endpoint'; readonly key: string };
  readonly grantSource: GrantSource;
  readonly condition: Condition;
  /** The capability being probed, or '*' for whole-subject checks. */
  readonly capability: Capability | '*' | 'n/a';
  readonly expected: Expectation;
  readonly assertions: readonly AssertionLayer[];
  /**
   * 'todo' — the row is enumerated but the implementation does not exist. The
   * runner reports these as pending; they are NOT passes and must be listed as
   * deferred in the slice report.
   */
  readonly status: 'todo' | 'ready';
  /** Slice 1 acceptance criteria this row provides evidence for. */
  readonly criteria: readonly string[];
  /** Why the row exists. Not decoration: it is what a reviewer reads first. */
  readonly rationale: string;
  /** Preset under test, where the row is about preset semantics. */
  readonly preset?: Preset;
}

// ---------------------------------------------------------------------------
// AZ-001 .. AZ-015 — tenant isolation
//
// Cross-client access is a Critical in the risk register and the property the
// whole composite-FK design exists to make structural. The load-bearing rows
// are AZ-006 (a cross-org grant is not representable — asserted as an FK
// violation, NOT an app-layer rejection), AZ-007/008 (RLS as a tripwire), and
// AZ-015 (authorisation without keys is inert).
//
// The managed_partner rows are the revised ones. With organisation records in
// place, Method staff reach a client vault by holding a real membership row in
// that client's org — which puts cross-client isolation exactly one INSERT away
// from collapse while every other isolation test still passes. That is decision
// D7, and AZ-013 is the test that makes the client's visibility of it real.
// ---------------------------------------------------------------------------

const TENANT_ISOLATION: MatrixRow[] = [
  {
    id: 'AZ-001',
    group: 'tenant-isolation',
    title: 'Unauthenticated request to any /api/v1/* endpoint',
    scenario: 'two-orgs',
    subject: '(none)',
    scope: { kind: 'endpoint', key: '/api/v1/vaults' },
    grantSource: 'none',
    condition: 'none',
    capability: '*',
    expected: { outcome: 'unauthenticated', httpStatus: 401 },
    assertions: ['api'],
    status: 'todo',
    criteria: ['AC1'],
    rationale:
      'The floor. Asserted against every route in the Slice 1 endpoint set, not a sample — ' +
      'an unauthenticated route is found by enumeration, never by inspection.',
  },
  {
    id: 'AZ-002',
    group: 'tenant-isolation',
    title: 'Authenticated in org A, requesting org B\'s vault by id',
    scenario: 'two-orgs',
    subject: 'ownerA',
    scope: { kind: 'vault', key: 'vaultB' },
    grantSource: 'none',
    condition: 'none',
    capability: 'view_metadata',
    expected: {
      outcome: 'not_found',
      httpStatus: 404,
      errorCode: 'NOT_FOUND',
      also: 'query count and query shape must match the in-tenant not-found path (plan §330)',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC14'],
    rationale:
      'Out-of-tenant is 404, never 403: a 403 confirms the resource exists, which is itself ' +
      'cross-client information.',
  },
  {
    id: 'AZ-003',
    group: 'tenant-isolation',
    title: 'Vault creation ignores a client-supplied organisationId',
    scenario: 'two-orgs',
    subject: 'ownerA',
    scope: { kind: 'endpoint', key: 'POST /api/v1/vaults' },
    grantSource: 'direct-user',
    condition: 'none',
    capability: 'create',
    expected: {
      outcome: 'allow',
      httpStatus: 201,
      also: 'the created vault belongs to org A; the response is byte-identical whether the body supplies org B, org A, or nothing',
    },
    assertions: ['api'],
    status: 'todo',
    criteria: ['AC3'],
    rationale:
      'Org identity comes from the session, never the body. Identical responses matter as much ' +
      'as the correct one: a different error for org B would confirm org B exists.',
  },
  {
    id: 'AZ-004',
    group: 'tenant-isolation',
    title: 'In-tenant resource, subject lacks `discover`',
    scenario: 'inheritance-and-deny',
    subject: 'removedFromGroup',
    scope: { kind: 'item', key: 'nested' },
    grantSource: 'none',
    condition: 'none',
    capability: 'discover',
    expected: { outcome: 'not_found', httpStatus: 404, errorCode: 'NOT_FOUND' },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC14'],
    rationale: '"No access = undiscoverable". In-tenant without discover is 404, not 403.',
  },
  {
    id: 'AZ-005',
    group: 'tenant-isolation',
    title: 'In-tenant, discoverable, but lacking the operation',
    scenario: 'capability-granularity',
    subject: 'reader_view',
    scope: { kind: 'item', key: 'item' },
    grantSource: 'preset',
    condition: 'none',
    capability: 'delete',
    expected: { outcome: 'deny', httpStatus: 403, errorCode: 'CAPABILITY_DENIED' },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    preset: 'view',
    rationale: 'The third arm of the 404/403 rule: in-tenant, discoverable, operation denied.',
  },
  {
    id: 'AZ-006',
    group: 'tenant-isolation',
    title: 'A cross-org grant row cannot be inserted',
    scenario: 'two-orgs',
    subject: 'ownerA',
    scope: { kind: 'vault', key: 'vaultB' },
    grantSource: 'structurally-impossible',
    condition: 'none',
    capability: '*',
    expected: {
      outcome: 'structurally_impossible',
      also: 'the INSERT must fail with a foreign-key violation from Postgres, NOT with an application-layer validation error',
    },
    assertions: ['sql'],
    status: 'todo',
    criteria: ['AC14'],
    rationale:
      'The whole point of the composite-FK design. If this row passes because the application ' +
      'rejected the insert, the test is green and the property is absent — the next code path ' +
      'that forgets the check reintroduces the bug. The assertion is on the SQLSTATE.',
  },
  {
    id: 'AZ-007',
    group: 'tenant-isolation',
    title: 'RLS: as `mv_app` with app.org_id = A, every tenant table returns zero org-B rows',
    scenario: 'two-orgs',
    subject: '(mv_app role)',
    scope: { kind: 'org', key: 'orgB' },
    grantSource: 'none',
    condition: 'none',
    capability: 'n/a',
    expected: {
      outcome: 'not_found',
      also: 'enumerated over EVERY table carrying org_id, discovered from information_schema — not a hand-written list',
    },
    assertions: ['sql'],
    status: 'todo',
    criteria: ['AC14', 'AC15'],
    rationale:
      'RLS is a tripwire, never the boundary (CLAUDE.md §65). It is still tested, and it is ' +
      'tested by enumeration so a table added next month is covered without anyone remembering.',
  },
  {
    id: 'AZ-008',
    group: 'tenant-isolation',
    title: 'RLS: with app.org_id unset, every query errors',
    scenario: 'two-orgs',
    subject: '(mv_app role)',
    scope: { kind: 'org', key: 'orgA' },
    grantSource: 'none',
    condition: 'none',
    capability: 'n/a',
    expected: { outcome: 'error', also: 'fail closed — an unset GUC must not mean "all rows"' },
    assertions: ['sql'],
    status: 'todo',
    criteria: ['AC14'],
    rationale:
      'The dangerous default. A policy written as `org_id = current_setting(...)::uuid` with a ' +
      'missing setting can evaluate to NULL and silently return nothing, or, misconfigured, ' +
      'everything. Assert the error.',
  },
  {
    id: 'AZ-009',
    group: 'tenant-isolation',
    title: 'Multi-org membership creates no ambient authority',
    scenario: 'two-orgs',
    subject: 'dualRole',
    scope: { kind: 'vault', key: 'vaultB' },
    grantSource: 'none',
    condition: 'none',
    capability: 'view_metadata',
    expected: {
      outcome: 'not_found',
      httpStatus: 404,
      also: 'the same subject IS allowed on vaultA in the same session; switching active org must not carry capabilities across',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC14'],
    rationale:
      'A contractor who works for two clients is the ordinary case, and the one where an ' +
      '"active org" cache leaks authority from one client to another.',
  },
  {
    id: 'AZ-010',
    group: 'tenant-isolation',
    title: 'Method staffer with no membership in the client org',
    scenario: 'managed-partner',
    subject: 'methodUnassigned',
    scope: { kind: 'vault', key: 'clientOneVault' },
    grantSource: 'none',
    condition: 'none',
    capability: 'discover',
    expected: { outcome: 'not_found', httpStatus: 404 },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC14'],
    rationale:
      'Abuse case AB-01 from docs/02. Being Method staff confers nothing; only a membership row ' +
      'in that client org does.',
  },
  {
    id: 'AZ-011',
    group: 'tenant-isolation',
    title: 'managed_partner in clientOne cannot reach clientTwo',
    scenario: 'managed-partner',
    subject: 'methodStaff',
    scope: { kind: 'vault', key: 'clientTwoVault' },
    grantSource: 'none',
    condition: 'none',
    capability: 'discover',
    expected: { outcome: 'not_found', httpStatus: 404 },
    assertions: ['unit', 'api', 'sql'],
    status: 'todo',
    criteria: ['AC14'],
    rationale:
      'A managed_partner membership is per-org and confers nothing anywhere else. Asserted at ' +
      'the SQL layer too, because this is the row that matters if the API is bypassed.',
  },
  {
    id: 'AZ-012',
    group: 'tenant-isolation',
    title: 'managed_partner is clipped by the member-kind ceiling',
    scenario: 'managed-partner',
    subject: 'methodStaff',
    scope: { kind: 'vault', key: 'clientOneVault' },
    grantSource: 'member-kind-ceiling',
    condition: 'none',
    capability: 'transfer_ownership',
    expected: {
      outcome: 'deny',
      httpStatus: 403,
      errorCode: 'CAPABILITY_DENIED',
      also: 'the same subject holds the `manager` preset, so the denial comes from the ceiling, not from an absent grant — assert the explanation names the ceiling',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale:
      'Ceilings are step 7 of the resolver and are invisible in the grant table. A test that ' +
      'only checks the outcome cannot distinguish "clipped by ceiling" from "never granted", ' +
      'so this row asserts the explanation as well.',
  },
  {
    id: 'AZ-013',
    group: 'tenant-isolation',
    title: 'A client org can enumerate every managed_partner in its own org',
    scenario: 'managed-partner',
    subject: 'clientOneOwner',
    scope: { kind: 'org', key: 'clientOne' },
    grantSource: 'preset',
    condition: 'none',
    capability: 'view_metadata',
    expected: {
      outcome: 'allow',
      httpStatus: 200,
      also: 'the response includes granted_by, engagement_ref and expires_at for every managed_partner row',
    },
    assertions: ['api'],
    status: 'todo',
    criteria: [],
    preset: 'owner',
    rationale:
      'Decision D7 rests on client visibility. If a client cannot see which Method staff hold ' +
      'a membership in their org, the two-person approval that authorised it is unverifiable ' +
      'by the party it is supposed to protect.',
  },
  {
    id: 'AZ-014',
    group: 'tenant-isolation',
    title: 'An expiring managed_partner membership denies at T+1s',
    scenario: 'managed-partner',
    subject: 'methodStaff',
    scope: { kind: 'vault', key: 'clientOneVault' },
    grantSource: 'direct-user',
    condition: 'membership-expiry',
    capability: 'view_metadata',
    expected: {
      outcome: 'not_found',
      httpStatus: 404,
      also: 'allowed at T-1s; denied at T+1s; the injected clock must be read (assert readCount > 0)',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC23'],
    rationale:
      'An engagement that ends is the ordinary way a managed_partner should lose access. If the ' +
      'expiry is not enforced, the access is permanent and nobody notices for a year.',
  },
  {
    id: 'AZ-015',
    group: 'tenant-isolation',
    title: 'Authorisation without keys is inert',
    scenario: 'two-orgs',
    subject: 'dualRole',
    scope: { kind: 'item', key: 'itemB' },
    grantSource: 'sql-inserted',
    condition: 'none',
    capability: 'reveal_secret',
    expected: {
      outcome: 'error',
      also: 'the API may or may not return the envelope; either way the subject holds no wrapped key for vaultB and CANNOT decrypt. Assert on the plaintext, not on the status code.',
    },
    assertions: ['sql', 'crypto'],
    status: 'todo',
    criteria: ['AC16'],
    rationale:
      'The single most important row in this table. It asserts that the authorisation layer is ' +
      'not load-bearing for confidentiality: forge a grant directly in the database, bypassing ' +
      'every check, and the attacker still holds no key material. If this row ever fails, the ' +
      'product is an ordinary access-controlled database with extra steps.',
  },
];

// ---------------------------------------------------------------------------
// AZ-016 .. AZ-024 — grant sourcing and inheritance
//
// Deny wins globally (plan §263). Specificity ordering is rejected, so there is
// no row here asserting that a more specific allow beats an ancestor deny —
// AZ-021 asserts the opposite, deliberately.
// ---------------------------------------------------------------------------

const GRANT_SOURCING: MatrixRow[] = [
  {
    id: 'AZ-016',
    group: 'grant-sourcing',
    title: 'Direct user grant at vault scope',
    scenario: 'inheritance-and-deny',
    subject: 'directGrantee',
    scope: { kind: 'item', key: 'nested' },
    grantSource: 'direct-user',
    condition: 'none',
    capability: 'edit',
    expected: { outcome: 'allow', httpStatus: 200 },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale: 'The baseline positive case. Without it, every deny row is unfalsifiable.',
  },
  {
    id: 'AZ-017',
    group: 'grant-sourcing',
    title: 'Group grant confers to a group member',
    scenario: 'inheritance-and-deny',
    subject: 'groupMember',
    scope: { kind: 'item', key: 'nested' },
    grantSource: 'group',
    condition: 'none',
    capability: 'view_metadata',
    expected: { outcome: 'allow', httpStatus: 200, also: 'the explanation names the group, not the user' },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale:
      'A vault grant is O(1) per group, not O(members) (plan §160). The explanation must name ' +
      'the group or the "why can this contractor see that?" question is unanswerable.',
  },
  {
    id: 'AZ-018',
    group: 'grant-sourcing',
    title: 'Removing a user from a group revokes on the next request',
    scenario: 'inheritance-and-deny',
    subject: 'groupMember',
    scope: { kind: 'item', key: 'nested' },
    grantSource: 'group',
    condition: 'access-generation',
    capability: 'view_metadata',
    expected: {
      outcome: 'not_found',
      httpStatus: 404,
      also: 'effective within ONE request; MV-Access-Generation bumps; the SSE event is a UX nicety and must not be the enforcement path',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale:
      'Plan §336: "neither is enforcement". A revocation that depends on an event stream being ' +
      'delivered is not a revocation.',
  },
  {
    id: 'AZ-019',
    group: 'grant-sourcing',
    title: 'Inheritance down the full ancestry: org -> vault -> collection -> item',
    scenario: 'inheritance-and-deny',
    subject: 'groupMember',
    scope: { kind: 'item', key: 'nested' },
    grantSource: 'inherited-vault',
    condition: 'none',
    capability: 'discover',
    expected: { outcome: 'allow', also: 'ancestry depth is 4; assert the trace lists all four scopes in order' },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale:
      'Depth is capped at 4 (plan §254). A resolver that walks further, or stops short, produces ' +
      'answers that are wrong only for deeply nested items — the ones nobody tests by hand.',
  },
  {
    id: 'AZ-020',
    group: 'grant-sourcing',
    title: 'An item-scope grant does not confer sibling visibility',
    scenario: 'inheritance-and-deny',
    subject: 'directGrantee',
    scope: { kind: 'collection', key: 'child' },
    grantSource: 'direct-user',
    condition: 'none',
    capability: 'discover',
    expected: {
      outcome: 'not_found',
      httpStatus: 404,
      also: 'the item is reachable; its parent collection listing is not',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale:
      'Grants flow down, never up. An item grant that leaks the collection listing leaks the ' +
      'names of every sibling credential — encrypted names, but the graph is the leakage budget.',
  },
  {
    id: 'AZ-021',
    group: 'grant-sourcing',
    title: 'Deny at org scope defeats an allow at item scope',
    scenario: 'inheritance-and-deny',
    subject: 'deniedUser',
    scope: { kind: 'item', key: 'nested' },
    grantSource: 'deny-row',
    condition: 'none',
    capability: 'reveal_secret',
    expected: {
      outcome: 'deny',
      httpStatus: 403,
      errorCode: 'CAPABILITY_DENIED',
      also: 'the explanation surfaces the deny prominently, with its actor_id, reason_code and created_at',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale:
      'Deny wins globally. Specificity ordering was rejected because it is how every ' +
      '"why can this contractor see that?" incident happens (plan §263). This row is the ' +
      'regression test for anyone who later thinks specificity would be more flexible.',
  },
  {
    id: 'AZ-022',
    group: 'grant-sourcing',
    title: 'An exception under a deny requires `manage_access` at the deny\'s own scope',
    scenario: 'inheritance-and-deny',
    subject: 'directGrantee',
    scope: { kind: 'org', key: 'org' },
    grantSource: 'deny-row',
    condition: 'none',
    capability: 'manage_access',
    expected: {
      outcome: 'deny',
      httpStatus: 403,
      also: 'removing or narrowing an org-scope deny requires manage_access AT ORG SCOPE, not at the item',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale:
      'The documented cost of deny-wins is that you cannot carve an exception underneath one. ' +
      'The mitigation is that removing the deny is itself privileged at the deny\'s scope — ' +
      'otherwise deny-wins is one item-scope grant away from meaningless.',
  },
  {
    id: 'AZ-023',
    group: 'grant-sourcing',
    title: 'Two allow grants union capability-by-capability',
    scenario: 'capability-granularity',
    subject: 'reader_view',
    scope: { kind: 'item', key: 'item' },
    grantSource: 'preset',
    condition: 'none',
    capability: '*',
    expected: {
      outcome: 'allow',
      also: 'effective mask equals OR(allow masks) & ceiling & ~deny; assert the exact uint32, not a spot check',
    },
    assertions: ['unit'],
    status: 'todo',
    criteria: [],
    rationale:
      'Asserting the whole 16-bit mask rather than one capability is what turns this from a ' +
      'sample into a proof for that input. It is also what makes the mutation-testing target ' +
      'meaningful.',
  },
  {
    id: 'AZ-024',
    group: 'grant-sourcing',
    title: 'Presets are code constants; there is no DB-writable preset table',
    scenario: 'empty',
    subject: '(schema)',
    scope: { kind: 'org', key: '(any)' },
    grantSource: 'preset',
    condition: 'none',
    capability: 'n/a',
    expected: {
      outcome: 'structurally_impossible',
      also: 'no `roles` or `role_capabilities` table exists in information_schema; `policy_versions` holds a checksum only',
    },
    assertions: ['sql'],
    status: 'todo',
    criteria: ['AC30'],
    rationale:
      'R7: a DB-writable preset-to-capability map is a privilege-escalation surface — one UPDATE ' +
      'turns `View` into `Owner` for every grant ever issued. Asserted by the absence of the ' +
      'table, because a table that exists will eventually be written to.',
  },
];

// ---------------------------------------------------------------------------
// AZ-025 .. AZ-029 — lifecycle and time
//
// Every row here runs on the injected clock with no real waiting (AC23), and
// every row asserts the clock was actually read. An implementation that calls
// Date.now() passes the "allowed before expiry" half and fails only after a
// real wait that no suite performs.
// ---------------------------------------------------------------------------

const LIFECYCLE: MatrixRow[] = [
  {
    id: 'AZ-025',
    group: 'lifecycle-and-time',
    title: 'Expiring membership denies at T+1s',
    scenario: 'lifecycle',
    subject: 'expiringMember',
    scope: { kind: 'vault', key: 'vault' },
    grantSource: 'direct-user',
    condition: 'membership-expiry',
    capability: 'view_metadata',
    expected: {
      outcome: 'not_found',
      httpStatus: 404,
      also: 'allow at T-1s, deny at T+1s, TestClock.readCount > 0',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC23'],
    rationale:
      'Subject-state checks run BEFORE the lattice (plan §263), so an expired membership is not ' +
      'a deny row — it is DENY_ALL at step 1. The distinction shows in the explanation trace.',
  },
  {
    id: 'AZ-026',
    group: 'lifecycle-and-time',
    title: 'Grant `ends_at` denies at T+1s',
    scenario: 'lifecycle',
    subject: 'expiringGrantee',
    scope: { kind: 'vault', key: 'vault' },
    grantSource: 'direct-user',
    condition: 'time-window',
    capability: 'view_metadata',
    expected: { outcome: 'not_found', httpStatus: 404, also: 'allow at T-1s, deny at T+1s' },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC23'],
    rationale: 'Step 5 of the resolver drops grants outside their window.',
  },
  {
    id: 'AZ-027',
    group: 'lifecycle-and-time',
    title: 'Grant `starts_at` in the future denies until it opens',
    scenario: 'lifecycle',
    subject: 'futureGrantee',
    scope: { kind: 'vault', key: 'vault' },
    grantSource: 'direct-user',
    condition: 'time-window',
    capability: 'view_metadata',
    expected: { outcome: 'not_found', also: 'deny at T+0, allow at T+3h+1s' },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC23'],
    rationale:
      'The half of a time window nobody tests. A resolver that only checks ends_at grants ' +
      'scheduled access immediately.',
  },
  {
    id: 'AZ-028',
    group: 'lifecycle-and-time',
    title: 'A suspended user is DENY_ALL regardless of grants',
    scenario: 'lifecycle',
    subject: 'suspendedUser',
    scope: { kind: 'vault', key: 'vault' },
    grantSource: 'preset',
    condition: 'subject-state',
    capability: '*',
    expected: {
      outcome: 'not_found',
      httpStatus: 404,
      also: 'the subject holds the `owner` preset; the denial must come from step 1, and the explanation must say so rather than showing an empty grant list',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    preset: 'owner',
    rationale:
      'Deliberately given the strongest preset. If suspension were implemented as "remove the ' +
      'grants", this row would pass for the wrong reason and reinstating the user would silently ' +
      'not restore access.',
  },
  {
    id: 'AZ-029',
    group: 'lifecycle-and-time',
    title: 'An unrecognised capsVersion renders everything disabled',
    scenario: 'lifecycle',
    subject: 'expiringGrantee',
    scope: { kind: 'vault', key: 'vault' },
    grantSource: 'preset',
    condition: 'policy-version',
    capability: '*',
    expected: {
      outcome: 'deny',
      also: 'client-side: every control disabled and a reload prompt shown; no capability bit is interpreted',
    },
    assertions: ['unit', 'ui'],
    status: 'todo',
    criteria: ['AC24'],
    rationale:
      'Fail closed on vocabulary change. If bit 7 means `export` in v1 and `view_totp` in v2, a ' +
      'client that guesses turns a metadata reader into an exporter. The only safe response to ' +
      'an unknown version is to interpret nothing.',
  },
];

// ---------------------------------------------------------------------------
// AZ-030 .. AZ-039 — capability granularity under COPY ONLY semantics
//
// ADR 0012 cites AZ-030/031/032 by number. Do not renumber.
//
// The correction that matters: `Copy only` and `View` differ only by on-screen
// display. BOTH receive class-3 envelopes. The difference is audit signal,
// shoulder-surfing exposure and rate-limitability — not confidentiality, and
// neither the UI nor the client-facing security statement may imply otherwise.
// ---------------------------------------------------------------------------

const CAPABILITY_GRANULARITY: MatrixRow[] = [
  {
    id: 'AZ-030',
    group: 'capability-granularity',
    title:
      'A reader holding NEITHER copy_secret NOR reveal_secret receives zero class-3 bytes across an entire session',
    scenario: 'capability-granularity',
    subject: 'reader_metadata_only',
    scope: { kind: 'item', key: 'item' },
    grantSource: 'direct-user',
    condition: 'none',
    capability: 'reveal_secret',
    expected: {
      outcome: 'deny',
      httpStatus: 403,
      errorCode: 'CAPABILITY_DENIED',
      also:
        'PROXY-LEVEL: across every request of a whole session, zero bytes of any class-3 envelope ' +
        'cross the wire. Assert on the byte count, not on the endpoint that was called.',
    },
    assertions: ['unit', 'api', 'proxy', 'crypto'],
    status: 'todo',
    criteria: ['AC18'],
    rationale:
      'REWRITTEN FOR ADR 0012. This row used to target `Use only` holders; `autofill` no longer ' +
      'exists, so the withholding boundary moved up one level to metadata-only readers. The ' +
      'proxy-level framing is deliberate: an endpoint that returns 403 while a list endpoint ' +
      'includes the envelope in a bulk payload satisfies an endpoint test and fails the property. ' +
      'The crypto layer matters too — after adjudication L3 the reader holds no content key, so ' +
      'withholding is cryptographic rather than a server-side courtesy.',
  },
  {
    id: 'AZ-031',
    group: 'capability-granularity',
    title: 'A `Copy only` holder DOES receive class-3 envelopes, and copying writes an exposure_event in-transaction',
    scenario: 'capability-granularity',
    subject: 'reader_copy_only',
    scope: { kind: 'item', key: 'item' },
    grantSource: 'preset',
    condition: 'none',
    capability: 'copy_secret',
    expected: {
      outcome: 'allow',
      httpStatus: 200,
      also:
        'the class-3 envelope is delivered; an exposure_event row is written SYNCHRONOUSLY inside ' +
        'the operation\'s transaction and chained into the audit log; rolling back the operation ' +
        'rolls back the event',
    },
    assertions: ['unit', 'api', 'sql'],
    status: 'todo',
    criteria: ['AC13', 'AC18'],
    preset: 'copy_only',
    rationale:
      'REWRITTEN FOR ADR 0012. `Copy only` is not a confidentiality control and must not be ' +
      'tested as though it were. Its entire value is the audit signal that feeds offboarding ' +
      'rotation triage — so the test that matters is that the event cannot be lost, not that ' +
      'the secret is withheld. Plan §298: the most security-relevant event in the product must ' +
      'not be the one that silently drops.',
  },
  {
    id: 'AZ-032',
    group: 'capability-granularity',
    title: 'The capability enum has exactly 16 members; `autofill` is absent and its identifier reserved',
    scenario: 'empty',
    subject: '(policy constants)',
    scope: { kind: 'org', key: '(any)' },
    grantSource: 'preset',
    condition: 'none',
    capability: 'n/a',
    expected: {
      outcome: 'allow',
      also:
        '7 x 16 preset snapshot matches; no preset grants the reserved id; no code path references ' +
        '`autofill`; the reserved identifier is present in the reservation list so a future ' +
        'extension cannot reuse the number',
    },
    assertions: ['unit'],
    status: 'todo',
    criteria: ['AC30'],
    rationale:
      'REWRITTEN FOR ADR 0012. A snapshot test on the full preset matrix means any change to ' +
      'permission semantics fails CI and forces Security review, which is the actual control — ' +
      'the enum count is just the tripwire.',
  },
  {
    id: 'AZ-033',
    group: 'capability-granularity',
    title: '`view_metadata` alone does not permit reveal',
    scenario: 'capability-granularity',
    subject: 'reader_metadata_only',
    scope: { kind: 'item', key: 'item' },
    grantSource: 'direct-user',
    condition: 'none',
    capability: 'reveal_secret',
    expected: { outcome: 'deny', httpStatus: 403, errorCode: 'CAPABILITY_DENIED' },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC18'],
    rationale: 'The API-level companion to AZ-030, asserted per endpoint rather than per session.',
  },
  {
    id: 'AZ-034',
    group: 'capability-granularity',
    title: '`copy_username` does not imply `copy_secret`',
    scenario: 'capability-granularity',
    subject: 'reader_metadata_only',
    scope: { kind: 'item', key: 'item' },
    grantSource: 'direct-user',
    condition: 'none',
    capability: 'copy_secret',
    expected: { outcome: 'deny', httpStatus: 403 },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC18'],
    rationale:
      'Username is class 2 and password is class 3, under different keys after adjudication L3. ' +
      'A resolver that treats "copy" as one capability collapses that distinction.',
  },
  {
    id: 'AZ-035',
    group: 'capability-granularity',
    title: '`view_totp` is distinct from `reveal_secret`',
    scenario: 'capability-granularity',
    subject: 'reader_copy_only',
    scope: { kind: 'item', key: 'item' },
    grantSource: 'preset',
    condition: 'none',
    capability: 'view_totp',
    expected: { outcome: 'deny', httpStatus: 403, also: 'the TOTP seed envelope is not delivered' },
    assertions: ['unit', 'api', 'proxy'],
    status: 'todo',
    criteria: ['AC18'],
    preset: 'copy_only',
    rationale:
      'Threat §4.7: storing the TOTP seed beside the password collapses 2FA to 1FA. Keeping the ' +
      'capabilities separate is the only thing that lets an org grant one without the other.',
  },
  {
    id: 'AZ-036',
    group: 'capability-granularity',
    title: '`export` is denied by default at every preset below Manager',
    scenario: 'capability-granularity',
    subject: 'reader_contributor',
    scope: { kind: 'vault', key: 'vault' },
    grantSource: 'preset',
    condition: 'none',
    capability: 'export',
    expected: { outcome: 'deny', httpStatus: 403 },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    preset: 'contributor',
    rationale: 'docs/04: export, sharing and access management are denied by default.',
  },
  {
    id: 'AZ-037',
    group: 'capability-granularity',
    title: '`view_history` does not confer reveal over historical values',
    scenario: 'capability-granularity',
    subject: 'reader_view',
    scope: { kind: 'item', key: 'item' },
    grantSource: 'preset',
    condition: 'none',
    capability: 'view_history',
    expected: {
      outcome: 'allow',
      also:
        'class-4 (history) envelopes follow the same withholding rule as the class they mirror; a ' +
        'subject without reveal on the current value must not receive a prior value',
    },
    assertions: ['unit', 'api', 'proxy'],
    status: 'todo',
    criteria: ['AC18'],
    preset: 'view',
    rationale:
      'History is the obvious bypass. Class 4 is "prior values of class 2/3" under the key of the ' +
      'version it belongs to — so withholding must apply per class, not per endpoint.',
  },
  {
    id: 'AZ-038',
    group: 'capability-granularity',
    title: '`move` does not transitively require `reveal_secret`',
    scenario: 'capability-granularity',
    subject: 'reader_contributor',
    scope: { kind: 'item', key: 'item' },
    grantSource: 'preset',
    condition: 'none',
    capability: 'move',
    expected: { outcome: 'allow', httpStatus: 200, also: 'no class-3 envelope is fetched during the move' },
    assertions: ['unit', 'api', 'proxy'],
    status: 'todo',
    criteria: [],
    preset: 'contributor',
    rationale:
      'This is why `collectionId` was removed from the AAD (plan §214). If moving an item ' +
      'required re-encrypting it, move would transitively require reveal — contradicting ' +
      'docs/04. The row is the regression test for anyone who later adds it back.',
  },
  {
    id: 'AZ-039',
    group: 'capability-granularity',
    title: '`edit` necessarily implies possession of the content key — assert the preset table says so',
    scenario: 'capability-granularity',
    subject: 'reader_edit',
    scope: { kind: 'item', key: 'item' },
    grantSource: 'preset',
    condition: 'none',
    capability: 'edit',
    expected: {
      outcome: 'allow',
      also:
        'the `edit` preset MUST also carry reveal_secret or copy_secret. A preset granting edit ' +
        'without either is dishonest and this row must fail it.',
    },
    assertions: ['unit'],
    status: 'todo',
    criteria: [],
    preset: 'edit',
    rationale:
      'QA FINDING RAISED TO SECURITY AND BACKEND. Plan §218: saving an item re-encrypts EVERY ' +
      'field, because an unchanged envelope would claim the old version_id — so "the edit form ' +
      'must therefore hold the whole decrypted item to save any part of it". An `edit` preset ' +
      'that withholds class-3 is therefore unimplementable, and shipping it would repeat exactly ' +
      'the mistake ADR 0012 corrected for `Use only`: a preset implying a protection the platform ' +
      'cannot deliver. Either `edit` carries a secret-bearing capability, or per-field editing ' +
      'needs a design that does not re-encrypt untouched fields. Needs an ADR either way.',
  },
];

// ---------------------------------------------------------------------------
// AZ-040 .. AZ-047 — approval and step-up
// ---------------------------------------------------------------------------

const APPROVAL_AND_STEPUP: MatrixRow[] = [
  {
    id: 'AZ-040',
    group: 'approval-and-step-up',
    title: 'Reveal without MV-Step-Up returns 401 plus the challenge body',
    scenario: 'approval-and-stepup',
    subject: 'peerApprover',
    scope: { kind: 'item', key: 'sensitive' },
    grantSource: 'direct-user',
    condition: 'requires_step_up',
    capability: 'reveal_secret',
    expected: {
      outcome: 'step_up_required',
      httpStatus: 401,
      errorCode: 'STEP_UP_REQUIRED',
      also: 'the body carries the challenge; no class-3 envelope bytes are sent with the 401',
    },
    assertions: ['unit', 'api', 'proxy'],
    status: 'todo',
    criteria: ['AC26'],
    rationale:
      'The proxy assertion matters: an implementation that computes the response and then swaps ' +
      'the status code has already put the envelope on the wire in some code paths.',
  },
  {
    id: 'AZ-041',
    group: 'approval-and-step-up',
    title: 'A tier-1 elevated session expires hard at 300s',
    scenario: 'approval-and-stepup',
    subject: 'peerApprover',
    scope: { kind: 'item', key: 'sensitive' },
    grantSource: 'direct-user',
    condition: 'requires_step_up',
    capability: 'reveal_secret',
    expected: {
      outcome: 'step_up_required',
      httpStatus: 401,
      also: 'allow at T+299s, deny at T+301s, NO sliding window; the server-side reveal budget also decrements',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC26', 'AC23'],
    rationale:
      'Hard expiry, not idle expiry. A sliding window turns "5 minutes" into "as long as you ' +
      'keep revealing", which is precisely the bulk-exfiltration case.',
  },
  {
    id: 'AZ-042',
    group: 'approval-and-step-up',
    title: 'A tier-2 token is single-use and consumed atomically',
    scenario: 'approval-and-stepup',
    subject: 'higherApprover',
    scope: { kind: 'vault', key: 'vault' },
    grantSource: 'direct-user',
    condition: 'requires_step_up',
    capability: 'export',
    expected: {
      outcome: 'step_up_required',
      httpStatus: 401,
      also: 'first use succeeds; a replay fails; two CONCURRENT uses of the same token must yield exactly one success',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC26'],
    rationale:
      'The concurrency half is the real test. "Single use" implemented as read-then-delete has a ' +
      'race that a sequential test never finds.',
  },
  {
    id: 'AZ-043',
    group: 'approval-and-step-up',
    title: 'A tier-2 token is bound to action, resource and request fingerprint',
    scenario: 'approval-and-stepup',
    subject: 'higherApprover',
    scope: { kind: 'item', key: 'sensitive' },
    grantSource: 'direct-user',
    condition: 'requires_step_up',
    capability: 'export',
    expected: {
      outcome: 'step_up_required',
      httpStatus: 401,
      also: 'a token minted for vault export is rejected for item export, and for a different resource id',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: ['AC26'],
    rationale:
      'Unbound elevation is a bearer token for "I am elevated", which is what tier 2 exists to ' +
      'avoid (plan §338).',
  },
  {
    id: 'AZ-044',
    group: 'approval-and-step-up',
    title: 'The requester cannot approve their own request',
    scenario: 'approval-and-stepup',
    subject: 'requester',
    scope: { kind: 'item', key: 'sensitive' },
    grantSource: 'none',
    condition: 'requires_approval',
    capability: 'approve',
    expected: { outcome: 'deny', httpStatus: 403, errorCode: 'CAPABILITY_DENIED' },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale: 'docs/04 separation of duties: a high-risk requester cannot be the sole approver.',
  },
  {
    id: 'AZ-045',
    group: 'approval-and-step-up',
    title: 'Two approvals from the same user do not satisfy a two-person rule',
    scenario: 'approval-and-stepup',
    subject: 'peerApprover',
    scope: { kind: 'item', key: 'sensitive' },
    grantSource: 'direct-user',
    condition: 'requires_approval',
    capability: 'approve',
    expected: { outcome: 'approval_required', httpStatus: 403, errorCode: 'APPROVAL_REQUIRED' },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale:
      'Abuse case AB-07. The naive implementation counts rows in access_approvals; the correct ' +
      'one counts DISTINCT approvers.',
  },
  {
    id: 'AZ-046',
    group: 'approval-and-step-up',
    title: 'At least one approver must derive `approve` from a strictly higher scope',
    scenario: 'approval-and-stepup',
    subject: 'peerApprover',
    scope: { kind: 'item', key: 'sensitive' },
    grantSource: 'direct-user',
    condition: 'requires_approval',
    capability: 'approve',
    expected: {
      outcome: 'approval_required',
      httpStatus: 403,
      also: 'two peer approvers at the same scope are insufficient; adding higherApprover (org scope) satisfies it',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale:
      'Plan §269: approval must be an escalation, not a peer swap. Without this, two colleagues ' +
      'with identical grants can approve each other indefinitely and the control is decorative.',
  },
  {
    id: 'AZ-047',
    group: 'approval-and-step-up',
    title: 'access_requests are immutable; approval binds approved_request_hash',
    scenario: 'approval-and-stepup',
    subject: 'requester',
    scope: { kind: 'item', key: 'sensitive' },
    grantSource: 'none',
    condition: 'requires_approval',
    capability: 'n/a',
    expected: {
      outcome: 'error',
      also:
        'any PATCH to a request is rejected; withdraw+create is the only path; an approval whose ' +
        'approved_request_hash does not match the request is refused at grant time',
    },
    assertions: ['unit', 'api', 'sql'],
    status: 'todo',
    criteria: [],
    rationale:
      'Removes the TOCTOU surface rather than mitigating it. The hash binding is what stops a ' +
      'request being widened between approval and execution.',
  },
];

// ---------------------------------------------------------------------------
// AZ-050 .. AZ-055 — explainability determinism
//
// The explainer is the hardest UX problem in the product and, less obviously, a
// security surface: a trace that leaks the name of a resource the viewer cannot
// see defeats the metadata encryption it took an index key to achieve.
// ---------------------------------------------------------------------------

const EXPLAINABILITY: MatrixRow[] = [
  {
    id: 'AZ-050',
    group: 'explainability',
    title: 'The trace mirrors the nine resolver steps, in order',
    scenario: 'inheritance-and-deny',
    subject: 'deniedUser',
    scope: { kind: 'item', key: 'nested' },
    grantSource: 'deny-row',
    condition: 'none',
    capability: 'reveal_secret',
    expected: {
      outcome: 'deny',
      also:
        'nine nodes: subject validity, ancestry, candidate grants, dropped grants with reasons ' +
        'and dates, ceiling clipping, explicit denies, union, contextual controls, result',
    },
    assertions: ['unit', 'api'],
    status: 'todo',
    criteria: [],
    rationale:
      'One resolver, one answer (plan §265). If the trace is generated by different code from ' +
      'the decision, it is documentation, not an explanation — and it will be wrong exactly when ' +
      'somebody needs it.',
  },
  {
    id: 'AZ-051',
    group: 'explainability',
    title: 'The trace is deterministic',
    scenario: 'inheritance-and-deny',
    subject: 'groupMember',
    scope: { kind: 'item', key: 'nested' },
    grantSource: 'group',
    condition: 'none',
    capability: 'view_metadata',
    expected: {
      outcome: 'allow',
      also: '100 resolutions of identical input produce byte-identical traces; grant ordering is stable and does not depend on row order',
    },
    assertions: ['unit'],
    status: 'todo',
    criteria: [],
    rationale:
      'A non-deterministic explanation cannot be diffed, cached, snapshot-tested or cited in an ' +
      'access review. Unstable ordering from an unordered SQL result is the usual cause.',
  },
  {
    id: 'AZ-052',
    group: 'explainability',
    title: 'capsMask on every list row equals GET /access/effective for the same subject and resource',
    scenario: 'inheritance-and-deny',
    subject: 'groupMember',
    scope: { kind: 'vault', key: 'vault' },
    grantSource: 'group',
    condition: 'none',
    capability: '*',
    expected: {
      outcome: 'allow',
      also: 'differential over 500 random subject/resource pairs; any single mismatch fails',
    },
    assertions: ['api'],
    status: 'todo',
    criteria: ['AC24'],
    rationale:
      'The bulk path and the detail path are different queries and will drift. This is the only ' +
      'row that catches a list endpoint over-reporting capability — which is how a UI offers a ' +
      'reveal button that the server then denies, or worse, allows.',
  },
  {
    id: 'AZ-053',
    group: 'explainability',
    title: 'Trace nodes the viewer cannot decrypt arrive redacted, never as plaintext names',
    scenario: 'inheritance-and-deny',
    subject: 'directGrantee',
    scope: { kind: 'item', key: 'nested' },
    grantSource: 'direct-user',
    condition: 'none',
    capability: 'view_metadata',
    expected: {
      outcome: 'allow',
      also:
        'the ancestry breadcrumb includes a collection the viewer cannot open; that node arrives ' +
        '`redacted: true` with NO name field, and renders as "a collection you cannot view"',
    },
    assertions: ['unit', 'api', 'proxy'],
    status: 'todo',
    criteria: ['AC18'],
    rationale:
      'Adjudication L2 put tree names under the vault index key so "No access = undiscoverable" ' +
      'is cryptographic. An explainer that helpfully names the ancestor collection hands that ' +
      'back — and it would do so in a feature specifically built to be shown to people asking ' +
      'why they cannot see something.',
  },
  {
    id: 'AZ-054',
    group: 'explainability',
    title: 'Server text is {messageId, params}, never prose',
    scenario: 'inheritance-and-deny',
    subject: 'deniedUser',
    scope: { kind: 'item', key: 'nested' },
    grantSource: 'deny-row',
    condition: 'none',
    capability: 'reveal_secret',
    expected: {
      outcome: 'deny',
      also: 'no human-readable sentence appears anywhere in the trace payload; assert on the schema',
    },
    assertions: ['api'],
    status: 'todo',
    criteria: [],
    rationale:
      'The client owns wording, localisation and screen-reader phrasing. Server prose also tends ' +
      'to interpolate resource names, which is how AZ-053 gets violated by accident.',
  },
  {
    id: 'AZ-055',
    group: 'explainability',
    title: '"What would change if…" runs server-side in dry-run and mutates nothing',
    scenario: 'inheritance-and-deny',
    subject: 'directGrantee',
    scope: { kind: 'item', key: 'nested' },
    grantSource: 'direct-user',
    condition: 'none',
    capability: 'manage_access',
    expected: {
      outcome: 'allow',
      also:
        'the diff is computed by the same resolver; no access_grants row is written; no audit ' +
        'event of type grant.changed is emitted; the caller needs manage_access to run it',
    },
    assertions: ['unit', 'api', 'sql'],
    status: 'todo',
    criteria: [],
    rationale:
      'A dry-run that writes is the worst possible bug in an access-management tool. The ' +
      'capability check matters too: an unauthenticated dry-run is an oracle for the whole ' +
      'permission graph.',
  },
];

// ---------------------------------------------------------------------------
// The matrix
// ---------------------------------------------------------------------------

export const AUTHZ_MATRIX: readonly MatrixRow[] = [
  ...TENANT_ISOLATION,
  ...GRANT_SOURCING,
  ...LIFECYCLE,
  ...CAPABILITY_GRANULARITY,
  ...APPROVAL_AND_STEPUP,
  ...EXPLAINABILITY,
];

// ---------------------------------------------------------------------------
// Queries over the matrix — used by the runner and by the slice report
// ---------------------------------------------------------------------------

export function rowsByGroup(group: MatrixGroup): readonly MatrixRow[] {
  return AUTHZ_MATRIX.filter((r) => r.group === group);
}

export function rowsForCriterion(criterion: string): readonly MatrixRow[] {
  return AUTHZ_MATRIX.filter((r) => r.criteria.includes(criterion));
}

export function rowsRequiringLayer(layer: AssertionLayer): readonly MatrixRow[] {
  return AUTHZ_MATRIX.filter((r) => r.assertions.includes(layer));
}

export function readyRows(): readonly MatrixRow[] {
  return AUTHZ_MATRIX.filter((r) => r.status === 'ready');
}

export function todoRows(): readonly MatrixRow[] {
  return AUTHZ_MATRIX.filter((r) => r.status === 'todo');
}

/**
 * Integrity checks on the table itself. Run as a unit test — a matrix with
 * duplicate ids or a row asserted at neither layer is a matrix that lies about
 * its own coverage.
 */
export function validateMatrix(): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();

  for (const row of AUTHZ_MATRIX) {
    if (seen.has(row.id)) problems.push(`${row.id}: duplicate id`);
    seen.add(row.id);

    if (!/^AZ-\d{3}$/.test(row.id)) problems.push(`${row.id}: id must match AZ-NNN`);
    if (row.assertions.length === 0) problems.push(`${row.id}: no assertion layer`);
    if (row.rationale.trim().length < 40) {
      problems.push(`${row.id}: rationale too short — say why the row exists, not what it does`);
    }

    // Plan §350: unit AND api for every row where both are meaningful. Rows
    // asserted only at 'sql' or only at 'unit' must justify themselves by
    // being about the database or about pure resolution.
    const hasUnit = row.assertions.includes('unit');
    const hasApi = row.assertions.includes('api');
    const dbOnly = row.assertions.every((a) => a === 'sql');
    const pureUnit = row.assertions.length === 1 && hasUnit;
    if (!dbOnly && !pureUnit && hasUnit !== hasApi && !row.assertions.includes('ui')) {
      problems.push(
        `${row.id}: asserted at ${hasUnit ? 'unit' : 'api'} only. Plan §350 requires both ` +
          'unless the row is purely about the database or purely about resolution — a resolver ' +
          'that says "deny" while the endpoint returns data is the failure this rule exists for.',
      );
    }
  }

  return problems;
}

/** A markdown table for the slice report. */
export function toMarkdownTable(rows: readonly MatrixRow[] = AUTHZ_MATRIX): string {
  const lines = [
    '| id | group | subject | capability | expected | layers | status | criteria |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const r of rows) {
    lines.push(
      `| ${r.id} | ${r.group} | ${r.subject} | ${r.capability} | ${r.expected.outcome}${
        r.expected.httpStatus ? ` (${r.expected.httpStatus})` : ''
      } | ${r.assertions.join('+')} | ${r.status} | ${r.criteria.join(', ') || '—'} |`,
    );
  }
  return lines.join('\n');
}
