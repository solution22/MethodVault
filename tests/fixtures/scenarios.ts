/**
 * Fixture scenarios — declarative, deterministic, and one per shape the
 * authorisation matrix and the abuse cases need.
 *
 * A scenario is DATA, not code that talks to a database. `seed(scenario)`
 * materialises it through a `SeedWriter` that Backend supplies; until that
 * exists, the plan is still fully usable by unit-level tests, which is what
 * lets the authorisation matrix be written before the resolver is.
 *
 * ---------------------------------------------------------------------------
 * TWO RULES FOR EVERY SCENARIO
 *
 * 1. **No real credentials, ever** (CLAUDE.md §68). Secret-bearing fields are
 *    either `CANARY-<uuid>` or an obviously-synthetic string. The
 *    `secrets-canary` Playwright project asserts the former.
 * 2. **Every timestamp is relative to `FIXTURE_EPOCH`.** Nothing calls
 *    `Date.now()`. A fixture whose expiry is "now + 1 hour" makes the test's
 *    result depend on when it ran, which is the bug the Clock port exists to
 *    prevent.
 */

import { deterministicEmail, deterministicUuid, FIXTURE_EPOCH, MS } from './ids.ts';

// ---------------------------------------------------------------------------
// Vocabulary
//
// These mirror @mv/policy/types, which does not exist yet. Backend owns the
// canonical enums; these are the QA-side mirror and MUST be asserted equal to
// the canonical ones once they land — see tests/authz-matrix/matrix.ts, row
// AZ-030 and the ADR-0012 preset snapshot test.
// ---------------------------------------------------------------------------

/**
 * The 16 capabilities. `autofill` is REMOVED and its identifier RESERVED
 * (ADR 0012 / plan R1). Do not add it back without a superseding ADR and a new
 * policy_version.
 */
export const CAPABILITIES = [
  'discover',
  'view_metadata',
  'copy_username',
  'copy_secret',
  'reveal_secret',
  'view_totp',
  'edit',
  'view_history',
  'create',
  'move',
  'delete',
  'share',
  'export',
  'manage_access',
  'approve',
  'transfer_ownership',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/** Reserved, never granted, never present in the enum. */
export const RESERVED_CAPABILITY_IDS = ['autofill'] as const;

/** Seven presets. `Use only` was renamed `Copy only` by ADR 0012. */
export const PRESETS = [
  'no_access',
  'copy_only',
  'view',
  'edit',
  'contributor',
  'manager',
  'owner',
] as const;
export type Preset = (typeof PRESETS)[number];

/** ~4 member kinds, onto which the twelve personas in docs/00 are mapped (R9). */
export const MEMBER_KINDS = ['method_staff', 'managed_partner', 'client_member', 'contractor'] as const;
export type MemberKind = (typeof MEMBER_KINDS)[number];

export type ScopeKind = 'org' | 'vault' | 'collection' | 'item';
export type GrantEffect = 'allow' | 'deny';

// ---------------------------------------------------------------------------
// Plan shapes
// ---------------------------------------------------------------------------

export interface OrgSpec {
  readonly key: string;
  readonly kind: 'method' | 'client';
  readonly displayName: string;
  readonly slug: string;
}

export interface UserSpec {
  readonly key: string;
  readonly displayName: string;
  readonly status: 'active' | 'suspended' | 'deleted';
}

export interface MembershipSpec {
  readonly key: string;
  readonly userKey: string;
  readonly orgKey: string;
  readonly memberKind: MemberKind;
  readonly status: 'active' | 'suspended' | 'removed';
  /** ms offset from FIXTURE_EPOCH; undefined = no expiry. */
  readonly expiresAtOffset?: number;
  readonly engagementRef?: string;
  readonly grantedByUserKey?: string;
}

export interface GroupSpec {
  readonly key: string;
  readonly orgKey: string;
  readonly name: string;
  readonly memberUserKeys: readonly string[];
}

export interface VaultSpec {
  readonly key: string;
  readonly orgKey: string;
  readonly name: string;
  readonly kind: 'internal' | 'client_primary' | 'client_secondary' | 'handover' | 'temporary';
  /** Slice 1 AC19: a vault key without a recovery envelope must raise at COMMIT. */
  readonly withRecoveryEnvelope: boolean;
}

export interface CollectionSpec {
  readonly key: string;
  readonly vaultKey: string;
  readonly parentCollectionKey?: string;
  readonly name: string;
}

export interface ItemSpec {
  readonly key: string;
  readonly vaultKey: string;
  readonly collectionKeys?: readonly string[];
  readonly name: string;
  readonly username: string;
  readonly type: 'login' | 'note' | 'card' | 'identity' | 'connection';
  /**
   * Secret-bearing fields. Values are placeholders; `seed()` replaces them with
   * canaries when the scenario or the caller asks for canary mode. NEVER a real
   * credential.
   */
  readonly secrets: Readonly<Record<string, string>>;
}

export interface GrantSpec {
  readonly key: string;
  readonly orgKey: string;
  readonly subject: { kind: 'user'; userKey: string } | { kind: 'group'; groupKey: string };
  readonly scope: { kind: ScopeKind; key: string };
  readonly effect: GrantEffect;
  readonly preset?: Preset;
  readonly capabilities?: readonly Capability[];
  readonly startsAtOffset?: number;
  readonly endsAtOffset?: number;
  readonly condition?: 'requires_step_up' | 'requires_approval' | 'ip_restricted';
  readonly reasonCode?: string;
}

export interface AccessRequestSpec {
  readonly key: string;
  readonly orgKey: string;
  readonly requesterUserKey: string;
  readonly scope: { kind: ScopeKind; key: string };
  readonly capabilities: readonly Capability[];
  readonly approverUserKeys: readonly string[];
  readonly state: 'pending' | 'approved' | 'withdrawn';
}

export interface ScenarioPlan {
  readonly name: string;
  readonly description: string;
  /** ms offset from FIXTURE_EPOCH at which the fixture is considered created. */
  readonly seededAtOffset: number;
  readonly orgs: readonly OrgSpec[];
  readonly users: readonly UserSpec[];
  readonly memberships: readonly MembershipSpec[];
  readonly groups: readonly GroupSpec[];
  readonly vaults: readonly VaultSpec[];
  readonly collections: readonly CollectionSpec[];
  readonly items: readonly ItemSpec[];
  readonly grants: readonly GrantSpec[];
  readonly accessRequests: readonly AccessRequestSpec[];
  /** Matrix/abuse ids this scenario exists to support, for traceability. */
  readonly supports: readonly string[];
}

const EMPTY = {
  orgs: [],
  users: [],
  memberships: [],
  groups: [],
  vaults: [],
  collections: [],
  items: [],
  grants: [],
  accessRequests: [],
} as const;

function placeholderSecrets(prefix: string): Record<string, string> {
  return {
    password: `PLACEHOLDER-${prefix}-password`,
    totpSeed: `PLACEHOLDER-${prefix}-totp`,
    noteBody: `PLACEHOLDER-${prefix}-note`,
  };
}

// ---------------------------------------------------------------------------
// The scenarios
// ---------------------------------------------------------------------------

export const SCENARIOS = {
  /** Nothing but a migrated schema. For conformance and migration tests. */
  empty: {
    name: 'empty',
    description: 'Migrated schema, no rows. Schema conformance and migration tests.',
    seededAtOffset: 0,
    ...EMPTY,
    supports: ['AC15', 'AC19', 'AC30'],
  },

  /**
   * The Slice 1 baseline: one client org, one owner, one vault, one item with
   * all four envelope classes present.
   */
  'slice1-baseline': {
    name: 'slice1-baseline',
    description:
      'One client org, one owner with a wrapped vault key, one vault (index + content keys, ' +
      'recovery envelope present), one login item carrying class 1-3 fields.',
    seededAtOffset: 0,
    orgs: [{ key: 'client', kind: 'client', displayName: 'Acme Pty Ltd', slug: 'acme' }],
    users: [{ key: 'owner', displayName: 'Acme Owner', status: 'active' }],
    memberships: [
      { key: 'owner@client', userKey: 'owner', orgKey: 'client', memberKind: 'client_member', status: 'active' },
    ],
    groups: [],
    vaults: [
      { key: 'primary', orgKey: 'client', name: 'Acme Primary', kind: 'client_primary', withRecoveryEnvelope: true },
    ],
    collections: [{ key: 'infra', vaultKey: 'primary', name: 'Infrastructure' }],
    items: [
      {
        key: 'aws-root',
        vaultKey: 'primary',
        collectionKeys: ['infra'],
        name: 'AWS root account',
        username: 'root@acme.invalid',
        type: 'login',
        secrets: placeholderSecrets('aws-root'),
      },
    ],
    grants: [
      {
        key: 'owner-owns-vault',
        orgKey: 'client',
        subject: { kind: 'user', userKey: 'owner' },
        scope: { kind: 'vault', key: 'primary' },
        effect: 'allow',
        preset: 'owner',
      },
    ],
    accessRequests: [],
    supports: ['AC1', 'AC3', 'AC4', 'AC6', 'AC7', 'AC8', 'AC12', 'AC13', 'AC22', 'AC25', 'AC26'],
  },

  /**
   * Two unrelated client orgs. The isolation scenario: nothing links them, and
   * the point of the composite-FK design is that nothing CAN.
   */
  'two-orgs': {
    name: 'two-orgs',
    description:
      'Two client orgs with no relationship. Cross-org reads must 404, cross-org grant rows ' +
      'must be structurally unrepresentable (FK violation, not an app-layer rejection).',
    seededAtOffset: 0,
    orgs: [
      { key: 'orgA', kind: 'client', displayName: 'Alpha Pty Ltd', slug: 'alpha' },
      { key: 'orgB', kind: 'client', displayName: 'Beta Pty Ltd', slug: 'beta' },
    ],
    users: [
      { key: 'ownerA', displayName: 'Alpha Owner', status: 'active' },
      { key: 'ownerB', displayName: 'Beta Owner', status: 'active' },
      { key: 'dualRole', displayName: 'Contractor in both orgs', status: 'active' },
    ],
    memberships: [
      { key: 'ownerA@A', userKey: 'ownerA', orgKey: 'orgA', memberKind: 'client_member', status: 'active' },
      { key: 'ownerB@B', userKey: 'ownerB', orgKey: 'orgB', memberKind: 'client_member', status: 'active' },
      { key: 'dual@A', userKey: 'dualRole', orgKey: 'orgA', memberKind: 'contractor', status: 'active' },
      { key: 'dual@B', userKey: 'dualRole', orgKey: 'orgB', memberKind: 'contractor', status: 'active' },
    ],
    groups: [],
    vaults: [
      { key: 'vaultA', orgKey: 'orgA', name: 'Alpha Primary', kind: 'client_primary', withRecoveryEnvelope: true },
      { key: 'vaultB', orgKey: 'orgB', name: 'Beta Primary', kind: 'client_primary', withRecoveryEnvelope: true },
    ],
    collections: [],
    items: [
      {
        key: 'itemA',
        vaultKey: 'vaultA',
        name: 'Alpha production database',
        username: 'app@alpha.invalid',
        type: 'login',
        secrets: placeholderSecrets('alpha'),
      },
      {
        key: 'itemB',
        vaultKey: 'vaultB',
        name: 'Beta production database',
        username: 'app@beta.invalid',
        type: 'login',
        secrets: placeholderSecrets('beta'),
      },
    ],
    grants: [
      {
        key: 'ownerA-vaultA',
        orgKey: 'orgA',
        subject: { kind: 'user', userKey: 'ownerA' },
        scope: { kind: 'vault', key: 'vaultA' },
        effect: 'allow',
        preset: 'owner',
      },
      {
        key: 'ownerB-vaultB',
        orgKey: 'orgB',
        subject: { kind: 'user', userKey: 'ownerB' },
        scope: { kind: 'vault', key: 'vaultB' },
        effect: 'allow',
        preset: 'owner',
      },
      {
        key: 'dual-vaultA-view',
        orgKey: 'orgA',
        subject: { kind: 'user', userKey: 'dualRole' },
        scope: { kind: 'vault', key: 'vaultA' },
        effect: 'allow',
        preset: 'view',
      },
    ],
    accessRequests: [],
    supports: ['AC14', 'AC16', 'AZ-001..AZ-012'],
  },

  /**
   * Method Digital plus a client, with a `managed_partner` membership.
   *
   * D7 is the reason this scenario exists as its own shape: with organisation
   * records in place, cross-client isolation is one membership INSERT away
   * from collapsing, and every isolation test still passes while it does.
   */
  'managed-partner': {
    name: 'managed-partner',
    description:
      'Method Digital plus two client orgs. One Method staffer holds a managed_partner ' +
      'membership in clientOne only, with an engagement ref and an expiry. Isolation now ' +
      'rests on who may create that row (decision D7).',
    seededAtOffset: 0,
    orgs: [
      { key: 'method', kind: 'method', displayName: 'Method Digital', slug: 'method' },
      { key: 'clientOne', kind: 'client', displayName: 'Client One', slug: 'client-one' },
      { key: 'clientTwo', kind: 'client', displayName: 'Client Two', slug: 'client-two' },
    ],
    users: [
      { key: 'methodAdmin', displayName: 'Method Admin', status: 'active' },
      { key: 'methodStaff', displayName: 'Method Staffer', status: 'active' },
      { key: 'methodUnassigned', displayName: 'Method Staffer with no engagement', status: 'active' },
      { key: 'clientOneOwner', displayName: 'Client One Owner', status: 'active' },
      { key: 'clientTwoOwner', displayName: 'Client Two Owner', status: 'active' },
    ],
    memberships: [
      { key: 'admin@method', userKey: 'methodAdmin', orgKey: 'method', memberKind: 'method_staff', status: 'active' },
      { key: 'staff@method', userKey: 'methodStaff', orgKey: 'method', memberKind: 'method_staff', status: 'active' },
      {
        key: 'unassigned@method',
        userKey: 'methodUnassigned',
        orgKey: 'method',
        memberKind: 'method_staff',
        status: 'active',
      },
      {
        key: 'staff@clientOne',
        userKey: 'methodStaff',
        orgKey: 'clientOne',
        memberKind: 'managed_partner',
        status: 'active',
        expiresAtOffset: 30 * MS.day,
        engagementRef: 'ENG-2026-0042',
        grantedByUserKey: 'methodAdmin',
      },
      {
        key: 'c1owner@clientOne',
        userKey: 'clientOneOwner',
        orgKey: 'clientOne',
        memberKind: 'client_member',
        status: 'active',
      },
      {
        key: 'c2owner@clientTwo',
        userKey: 'clientTwoOwner',
        orgKey: 'clientTwo',
        memberKind: 'client_member',
        status: 'active',
      },
    ],
    groups: [],
    vaults: [
      { key: 'methodInternal', orgKey: 'method', name: 'Method Internal', kind: 'internal', withRecoveryEnvelope: true },
      { key: 'clientOneVault', orgKey: 'clientOne', name: 'Client One Primary', kind: 'client_primary', withRecoveryEnvelope: true },
      { key: 'clientTwoVault', orgKey: 'clientTwo', name: 'Client Two Primary', kind: 'client_primary', withRecoveryEnvelope: true },
    ],
    collections: [],
    items: [
      {
        key: 'methodItem',
        vaultKey: 'methodInternal',
        name: 'Method internal credential',
        username: 'ops@method.invalid',
        type: 'login',
        secrets: placeholderSecrets('method'),
      },
      {
        key: 'clientOneItem',
        vaultKey: 'clientOneVault',
        name: 'Client One credential',
        username: 'admin@clientone.invalid',
        type: 'login',
        secrets: placeholderSecrets('client-one'),
      },
      {
        key: 'clientTwoItem',
        vaultKey: 'clientTwoVault',
        name: 'Client Two credential',
        username: 'admin@clienttwo.invalid',
        type: 'login',
        secrets: placeholderSecrets('client-two'),
      },
    ],
    grants: [
      {
        key: 'staff-clientOne-view',
        orgKey: 'clientOne',
        subject: { kind: 'user', userKey: 'methodStaff' },
        scope: { kind: 'vault', key: 'clientOneVault' },
        effect: 'allow',
        preset: 'manager',
      },
      {
        key: 'c1owner-owns',
        orgKey: 'clientOne',
        subject: { kind: 'user', userKey: 'clientOneOwner' },
        scope: { kind: 'vault', key: 'clientOneVault' },
        effect: 'allow',
        preset: 'owner',
      },
      {
        key: 'c2owner-owns',
        orgKey: 'clientTwo',
        subject: { kind: 'user', userKey: 'clientTwoOwner' },
        scope: { kind: 'vault', key: 'clientTwoVault' },
        effect: 'allow',
        preset: 'owner',
      },
    ],
    accessRequests: [],
    supports: ['AZ-005..AZ-012', 'AB-01', 'AB-02', 'D7'],
  },

  /**
   * Every preset held by a different reader on one vault, so capability
   * granularity can be asserted without confounding it with inheritance.
   *
   * ADR 0012 semantics: class-3 envelopes are withheld from readers holding
   * NEITHER `copy_secret` NOR `reveal_secret` — that is, `no_access` and the
   * metadata-only reader below. A `copy_only` holder DOES receive them.
   */
  'capability-granularity': {
    name: 'capability-granularity',
    description:
      'One vault, one item, seven readers — one per preset — plus a metadata-only reader ' +
      'holding neither copy_secret nor reveal_secret. Copy only semantics per ADR 0012.',
    seededAtOffset: 0,
    orgs: [{ key: 'org', kind: 'client', displayName: 'Granularity Pty Ltd', slug: 'granularity' }],
    users: [
      ...PRESETS.map((p) => ({ key: `reader_${p}`, displayName: `Reader (${p})`, status: 'active' as const })),
      { key: 'reader_metadata_only', displayName: 'Metadata-only reader', status: 'active' as const },
    ],
    memberships: [
      ...PRESETS.map((p) => ({
        key: `reader_${p}@org`,
        userKey: `reader_${p}`,
        orgKey: 'org',
        memberKind: 'client_member' as const,
        status: 'active' as const,
      })),
      {
        key: 'reader_metadata_only@org',
        userKey: 'reader_metadata_only',
        orgKey: 'org',
        memberKind: 'client_member' as const,
        status: 'active' as const,
      },
    ],
    groups: [],
    vaults: [{ key: 'vault', orgKey: 'org', name: 'Granularity Vault', kind: 'client_primary', withRecoveryEnvelope: true }],
    collections: [],
    items: [
      {
        key: 'item',
        vaultKey: 'vault',
        name: 'Shared credential',
        username: 'shared@granularity.invalid',
        type: 'login',
        secrets: placeholderSecrets('granularity'),
      },
    ],
    grants: [
      ...PRESETS.map((p) => ({
        key: `grant_${p}`,
        orgKey: 'org',
        subject: { kind: 'user' as const, userKey: `reader_${p}` },
        scope: { kind: 'vault' as const, key: 'vault' },
        effect: 'allow' as const,
        preset: p,
      })),
      {
        key: 'grant_metadata_only',
        orgKey: 'org',
        subject: { kind: 'user' as const, userKey: 'reader_metadata_only' },
        scope: { kind: 'vault' as const, key: 'vault' },
        effect: 'allow' as const,
        capabilities: ['discover', 'view_metadata', 'copy_username'] as const,
      },
    ],
    accessRequests: [],
    supports: ['AC18', 'AZ-030..AZ-039', 'ADR-0012'],
  },

  /**
   * Grant sourcing and inheritance: nested collections, a group grant, a direct
   * grant, and an ancestor deny. Deny wins globally (plan §263).
   */
  'inheritance-and-deny': {
    name: 'inheritance-and-deny',
    description:
      'Org > vault > collection > sub-collection > item. A group grant at the vault, a direct ' +
      'grant at the item, and an org-scope deny that must win over both.',
    seededAtOffset: 0,
    orgs: [{ key: 'org', kind: 'client', displayName: 'Inheritance Pty Ltd', slug: 'inheritance' }],
    users: [
      { key: 'groupMember', displayName: 'Group member', status: 'active' },
      { key: 'directGrantee', displayName: 'Direct grantee', status: 'active' },
      { key: 'deniedUser', displayName: 'Denied at org scope', status: 'active' },
      { key: 'removedFromGroup', displayName: 'Removed from the group', status: 'active' },
    ],
    memberships: [
      { key: 'gm@org', userKey: 'groupMember', orgKey: 'org', memberKind: 'client_member', status: 'active' },
      { key: 'dg@org', userKey: 'directGrantee', orgKey: 'org', memberKind: 'client_member', status: 'active' },
      { key: 'du@org', userKey: 'deniedUser', orgKey: 'org', memberKind: 'client_member', status: 'active' },
      { key: 'rg@org', userKey: 'removedFromGroup', orgKey: 'org', memberKind: 'client_member', status: 'active' },
    ],
    groups: [{ key: 'engineers', orgKey: 'org', name: 'Engineers', memberUserKeys: ['groupMember', 'deniedUser'] }],
    vaults: [{ key: 'vault', orgKey: 'org', name: 'Inheritance Vault', kind: 'client_primary', withRecoveryEnvelope: true }],
    collections: [
      { key: 'parent', vaultKey: 'vault', name: 'Parent collection' },
      { key: 'child', vaultKey: 'vault', parentCollectionKey: 'parent', name: 'Child collection' },
    ],
    items: [
      {
        key: 'nested',
        vaultKey: 'vault',
        collectionKeys: ['child'],
        name: 'Deeply nested credential',
        username: 'nested@inheritance.invalid',
        type: 'login',
        secrets: placeholderSecrets('nested'),
      },
    ],
    grants: [
      {
        key: 'group-vault-view',
        orgKey: 'org',
        subject: { kind: 'group', groupKey: 'engineers' },
        scope: { kind: 'vault', key: 'vault' },
        effect: 'allow',
        preset: 'view',
      },
      {
        key: 'direct-item-edit',
        orgKey: 'org',
        subject: { kind: 'user', userKey: 'directGrantee' },
        scope: { kind: 'item', key: 'nested' },
        effect: 'allow',
        preset: 'edit',
      },
      {
        key: 'org-deny-reveal',
        orgKey: 'org',
        subject: { kind: 'user', userKey: 'deniedUser' },
        scope: { kind: 'org', key: 'org' },
        effect: 'deny',
        capabilities: ['reveal_secret', 'copy_secret', 'export'],
        reasonCode: 'OFFBOARDING_IN_PROGRESS',
      },
    ],
    accessRequests: [],
    supports: ['AZ-013..AZ-022'],
  },

  /**
   * Lifecycle and time. Every subject here is valid at T-1s and invalid at
   * T+1s under the injected clock — AC23.
   */
  lifecycle: {
    name: 'lifecycle',
    description:
      'Expiring membership, expiring grant, not-yet-started grant, suspended user, removed ' +
      'group member. All expiries are offsets from FIXTURE_EPOCH so nothing waits.',
    seededAtOffset: 0,
    orgs: [{ key: 'org', kind: 'client', displayName: 'Lifecycle Pty Ltd', slug: 'lifecycle' }],
    users: [
      { key: 'expiringMember', displayName: 'Membership expires at T+1h', status: 'active' },
      { key: 'expiringGrantee', displayName: 'Grant ends at T+2h', status: 'active' },
      { key: 'futureGrantee', displayName: 'Grant starts at T+3h', status: 'active' },
      { key: 'suspendedUser', displayName: 'Suspended user', status: 'suspended' },
      { key: 'exGroupMember', displayName: 'Removed from group', status: 'active' },
    ],
    memberships: [
      {
        key: 'expiring@org',
        userKey: 'expiringMember',
        orgKey: 'org',
        memberKind: 'contractor',
        status: 'active',
        expiresAtOffset: 1 * MS.hour,
      },
      { key: 'eg@org', userKey: 'expiringGrantee', orgKey: 'org', memberKind: 'client_member', status: 'active' },
      { key: 'fg@org', userKey: 'futureGrantee', orgKey: 'org', memberKind: 'client_member', status: 'active' },
      { key: 'susp@org', userKey: 'suspendedUser', orgKey: 'org', memberKind: 'client_member', status: 'active' },
      { key: 'exgm@org', userKey: 'exGroupMember', orgKey: 'org', memberKind: 'client_member', status: 'active' },
    ],
    groups: [{ key: 'temps', orgKey: 'org', name: 'Temporary staff', memberUserKeys: [] }],
    vaults: [{ key: 'vault', orgKey: 'org', name: 'Lifecycle Vault', kind: 'client_primary', withRecoveryEnvelope: true }],
    collections: [],
    items: [
      {
        key: 'item',
        vaultKey: 'vault',
        name: 'Time-sensitive credential',
        username: 'temp@lifecycle.invalid',
        type: 'login',
        secrets: placeholderSecrets('lifecycle'),
      },
    ],
    grants: [
      {
        key: 'expiring-membership-grant',
        orgKey: 'org',
        subject: { kind: 'user', userKey: 'expiringMember' },
        scope: { kind: 'vault', key: 'vault' },
        effect: 'allow',
        preset: 'view',
      },
      {
        key: 'expiring-grant',
        orgKey: 'org',
        subject: { kind: 'user', userKey: 'expiringGrantee' },
        scope: { kind: 'vault', key: 'vault' },
        effect: 'allow',
        preset: 'view',
        endsAtOffset: 2 * MS.hour,
      },
      {
        key: 'future-grant',
        orgKey: 'org',
        subject: { kind: 'user', userKey: 'futureGrantee' },
        scope: { kind: 'vault', key: 'vault' },
        effect: 'allow',
        preset: 'view',
        startsAtOffset: 3 * MS.hour,
      },
      {
        key: 'suspended-grant',
        orgKey: 'org',
        subject: { kind: 'user', userKey: 'suspendedUser' },
        scope: { kind: 'vault', key: 'vault' },
        effect: 'allow',
        preset: 'owner',
      },
      {
        key: 'group-grant-temps',
        orgKey: 'org',
        subject: { kind: 'group', groupKey: 'temps' },
        scope: { kind: 'vault', key: 'vault' },
        effect: 'allow',
        preset: 'view',
      },
    ],
    accessRequests: [],
    supports: ['AC23', 'AZ-023..AZ-029'],
  },

  /**
   * Approval and step-up. Immutable requests; approvers distinct from the
   * requester; at least one approver's `approve` must derive from a scope
   * strictly above the request's (plan §269).
   */
  'approval-and-stepup': {
    name: 'approval-and-stepup',
    description:
      'A pending high-risk access request with two eligible approvers, one peer and one at a ' +
      'strictly higher scope, plus the requester who must not be able to approve.',
    seededAtOffset: 0,
    orgs: [{ key: 'org', kind: 'client', displayName: 'Approval Pty Ltd', slug: 'approval' }],
    users: [
      { key: 'requester', displayName: 'Requester', status: 'active' },
      { key: 'peerApprover', displayName: 'Peer approver (same scope)', status: 'active' },
      { key: 'higherApprover', displayName: 'Approver at org scope', status: 'active' },
    ],
    memberships: [
      { key: 'req@org', userKey: 'requester', orgKey: 'org', memberKind: 'client_member', status: 'active' },
      { key: 'peer@org', userKey: 'peerApprover', orgKey: 'org', memberKind: 'client_member', status: 'active' },
      { key: 'high@org', userKey: 'higherApprover', orgKey: 'org', memberKind: 'client_member', status: 'active' },
    ],
    groups: [],
    vaults: [{ key: 'vault', orgKey: 'org', name: 'Approval Vault', kind: 'client_primary', withRecoveryEnvelope: true }],
    collections: [],
    items: [
      {
        key: 'sensitive',
        vaultKey: 'vault',
        name: 'Production root credential',
        username: 'root@approval.invalid',
        type: 'login',
        secrets: placeholderSecrets('approval'),
      },
    ],
    grants: [
      {
        key: 'requester-metadata',
        orgKey: 'org',
        subject: { kind: 'user', userKey: 'requester' },
        scope: { kind: 'vault', key: 'vault' },
        effect: 'allow',
        capabilities: ['discover', 'view_metadata'],
      },
      {
        key: 'peer-approve-vault',
        orgKey: 'org',
        subject: { kind: 'user', userKey: 'peerApprover' },
        scope: { kind: 'vault', key: 'vault' },
        effect: 'allow',
        capabilities: ['approve', 'manage_access'],
      },
      {
        key: 'higher-approve-org',
        orgKey: 'org',
        subject: { kind: 'user', userKey: 'higherApprover' },
        scope: { kind: 'org', key: 'org' },
        effect: 'allow',
        capabilities: ['approve', 'manage_access'],
      },
      {
        key: 'conditional-reveal',
        orgKey: 'org',
        subject: { kind: 'user', userKey: 'peerApprover' },
        scope: { kind: 'item', key: 'sensitive' },
        effect: 'allow',
        capabilities: ['reveal_secret'],
        condition: 'requires_step_up',
      },
    ],
    accessRequests: [
      {
        key: 'req-reveal',
        orgKey: 'org',
        requesterUserKey: 'requester',
        scope: { kind: 'item', key: 'sensitive' },
        capabilities: ['reveal_secret'],
        approverUserKeys: ['peerApprover', 'higherApprover'],
        state: 'pending',
      },
    ],
    supports: ['AC26', 'AZ-040..AZ-049', 'AB-07'],
  },
} as const satisfies Record<string, ScenarioPlan>;

export type ScenarioName = keyof typeof SCENARIOS;

export function getScenario(name: ScenarioName): ScenarioPlan {
  const plan = SCENARIOS[name];
  if (!plan) {
    throw new Error(
      `Unknown scenario "${String(name)}". Available: ${Object.keys(SCENARIOS).join(', ')}. ` +
        'Add new scenarios here rather than building fixtures inline in a test — an inline ' +
        'fixture is invisible to the traceability the slice report needs.',
    );
  }
  return plan;
}

/** Resolve an entity key to its deterministic id within a scenario. */
export function idFor(scenario: ScenarioName, kind: string, key: string): string {
  return deterministicUuid(scenario, `${kind}.${key}`);
}

export function emailFor(scenario: ScenarioName, userKey: string): string {
  return deterministicEmail(scenario, `user.${userKey}`);
}

/** Absolute ms for an offset declared in a scenario. */
export function instantFor(offset: number | undefined): number | undefined {
  return offset === undefined ? undefined : FIXTURE_EPOCH + offset;
}
