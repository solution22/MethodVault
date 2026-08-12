/**
 * `seed(scenario)` — the single fixture API.
 *
 * Plan §362: "a deterministic fixture factory with per-worker DB templates"
 * must exist from the first commit.
 *
 * ONE entry point, on purpose. The alternative — helpers like `createOrg()`,
 * `createVaultWithOwner()`, `givenAContractorWhoCanRead()` — grows a second,
 * undocumented data model that drifts from the schema, and produces tests whose
 * preconditions can only be discovered by reading three layers of helper. With
 * one entry point, a test's preconditions are a scenario name, and every
 * scenario is declared in one file that a reviewer can read end to end.
 *
 * ---------------------------------------------------------------------------
 * TWO MODES
 *
 *   Plan-only (`materialise: false`, the default when no writer is available):
 *     returns resolved ids and values without touching a database. This is what
 *     lets the authorisation matrix and the abuse cases be written NOW, before
 *     Backend's schema exists, and asserted at the unit layer.
 *
 *   Materialised (`writer` supplied): the same plan, written into a database
 *     cloned from the migrated template.
 *
 * The two share one resolved plan, so a row asserted at the unit layer and the
 * same row asserted at the API layer are provably the same row — which is what
 * plan §350 requires when it says every matrix row is asserted at both levels.
 *
 * ---------------------------------------------------------------------------
 * A FORMAL ASK OF BACKEND
 *
 * `SeedWriter` is the interface Backend must implement (in `packages/db`, as a
 * test-only export) for the materialised mode. It is deliberately small and
 * deliberately NOT an ORM: it takes resolved rows with ids already assigned,
 * because the determinism is the point.
 *
 * See tests/abuse/seams.ts for the full list of asks.
 */

import { CANARY_PREFIX } from '../leak-scan/canary.ts';
import { randomUUID } from 'node:crypto';
import { TestClock } from './clock.ts';
import { FIXTURE_EPOCH, deterministicBytes } from './ids.ts';
import {
  getScenario,
  idFor,
  emailFor,
  instantFor,
  type ScenarioName,
  type ScenarioPlan,
  type Capability,
  type MemberKind,
  type Preset,
  type ScopeKind,
  type GrantEffect,
} from './scenarios.ts';

// ---------------------------------------------------------------------------
// Resolved shapes — the plan with ids and instants filled in
// ---------------------------------------------------------------------------

export interface ResolvedOrg {
  readonly key: string;
  readonly id: string;
  readonly kind: 'method' | 'client';
  readonly displayName: string;
  readonly slug: string;
}

export interface ResolvedUser {
  readonly key: string;
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly status: 'active' | 'suspended' | 'deleted';
}

export interface ResolvedMembership {
  readonly key: string;
  readonly id: string;
  readonly userId: string;
  readonly orgId: string;
  readonly memberKind: MemberKind;
  readonly status: 'active' | 'suspended' | 'removed';
  readonly expiresAt: number | undefined;
  readonly engagementRef: string | undefined;
  readonly grantedByUserId: string | undefined;
}

export interface ResolvedGroup {
  readonly key: string;
  readonly id: string;
  readonly orgId: string;
  readonly name: string;
  readonly memberUserIds: readonly string[];
}

export interface ResolvedVault {
  readonly key: string;
  readonly id: string;
  readonly orgId: string;
  readonly name: string;
  readonly kind: string;
  readonly indexKeyId: string;
  readonly contentKeyId: string;
  readonly withRecoveryEnvelope: boolean;
}

export interface ResolvedCollection {
  readonly key: string;
  readonly id: string;
  readonly orgId: string;
  readonly vaultId: string;
  readonly parentCollectionId: string | undefined;
  readonly name: string;
}

export interface ResolvedItem {
  readonly key: string;
  readonly id: string;
  readonly orgId: string;
  readonly vaultId: string;
  readonly collectionIds: readonly string[];
  readonly versionId: string;
  readonly name: string;
  readonly username: string;
  readonly type: string;
  /** field name -> plaintext value that will be encrypted client-side. */
  readonly secrets: Readonly<Record<string, string>>;
}

export interface ResolvedGrant {
  readonly key: string;
  readonly id: string;
  readonly orgId: string;
  readonly subjectKind: 'user' | 'group';
  readonly subjectId: string;
  readonly scopeKind: ScopeKind;
  readonly scopeId: string;
  readonly effect: GrantEffect;
  readonly preset: Preset | undefined;
  readonly capabilities: readonly Capability[] | undefined;
  readonly startsAt: number | undefined;
  readonly endsAt: number | undefined;
  readonly condition: string | undefined;
  readonly reasonCode: string | undefined;
}

export interface ResolvedAccessRequest {
  readonly key: string;
  readonly id: string;
  readonly orgId: string;
  readonly requesterUserId: string;
  readonly scopeKind: ScopeKind;
  readonly scopeId: string;
  readonly capabilities: readonly Capability[];
  readonly approverUserIds: readonly string[];
  readonly state: string;
}

export interface SeededFixture {
  readonly scenario: ScenarioName;
  readonly plan: ScenarioPlan;
  /** The clock this fixture was seeded against. Advance it to test expiry. */
  readonly clock: TestClock;
  /** Canary values planted, when `canaries: true`. Feed to the leak scan. */
  readonly canaries: Readonly<Record<string, string>>;
  readonly orgs: Readonly<Record<string, ResolvedOrg>>;
  readonly users: Readonly<Record<string, ResolvedUser>>;
  readonly memberships: Readonly<Record<string, ResolvedMembership>>;
  readonly groups: Readonly<Record<string, ResolvedGroup>>;
  readonly vaults: Readonly<Record<string, ResolvedVault>>;
  readonly collections: Readonly<Record<string, ResolvedCollection>>;
  readonly items: Readonly<Record<string, ResolvedItem>>;
  readonly grants: Readonly<Record<string, ResolvedGrant>>;
  readonly accessRequests: Readonly<Record<string, ResolvedAccessRequest>>;
  /** True when rows were actually written. False for a plan-only seed. */
  readonly materialised: boolean;
}

/**
 * What Backend must implement for materialised seeding. Rows arrive with ids
 * assigned; the writer inserts them and nothing else. It must NOT generate
 * ids, timestamps or defaults — that would reintroduce the nondeterminism this
 * module exists to remove, and `DEFAULT now()` on an expiry column is already
 * a schema-conformance failure (plan §275).
 */
export interface SeedWriter {
  readonly name: string;
  write(fixture: SeededFixture): Promise<void>;
  /** Optional: called after a test to remove what was written. */
  cleanup?(fixture: SeededFixture): Promise<void>;
}

export interface SeedOptions {
  /**
   * Replace every secret-bearing field with `CANARY-<uuid>`. Required for the
   * `secrets-canary` Playwright project and for any run whose artifacts will
   * be uploaded.
   */
  readonly canaries?: boolean;
  /** Clock to seed against. Defaults to a TestClock at FIXTURE_EPOCH. */
  readonly clock?: TestClock;
  /** Supply to write the fixture to a database. Omit for a plan-only seed. */
  readonly writer?: SeedWriter;
}

/**
 * THE fixture API.
 *
 *   const f = await seed('two-orgs');
 *   f.vaults.vaultA.id            // deterministic, stable across runs
 *   f.clock.advanceHours(2)       // no waiting
 *
 *   const f = await seed('slice1-baseline', { canaries: true, writer });
 *   f.canaries['aws-root.password']   // plant this, then leak-scan for it
 */
export async function seed(
  scenario: ScenarioName,
  options: SeedOptions = {},
): Promise<SeededFixture> {
  const plan = getScenario(scenario);
  const clock = options.clock ?? new TestClock({ start: FIXTURE_EPOCH + plan.seededAtOffset });
  const useCanaries = options.canaries ?? false;
  const canaries: Record<string, string> = {};

  const orgs: Record<string, ResolvedOrg> = {};
  for (const spec of plan.orgs) {
    orgs[spec.key] = {
      key: spec.key,
      id: idFor(scenario, 'org', spec.key),
      kind: spec.kind,
      displayName: spec.displayName,
      slug: spec.slug,
    };
  }

  const users: Record<string, ResolvedUser> = {};
  for (const spec of plan.users) {
    users[spec.key] = {
      key: spec.key,
      id: idFor(scenario, 'user', spec.key),
      email: emailFor(scenario, spec.key),
      displayName: spec.displayName,
      status: spec.status,
    };
  }

  const memberships: Record<string, ResolvedMembership> = {};
  for (const spec of plan.memberships) {
    memberships[spec.key] = {
      key: spec.key,
      id: idFor(scenario, 'membership', spec.key),
      userId: require_(users, spec.userKey, 'user', spec.key).id,
      orgId: require_(orgs, spec.orgKey, 'org', spec.key).id,
      memberKind: spec.memberKind,
      status: spec.status,
      expiresAt: instantFor(spec.expiresAtOffset),
      engagementRef: spec.engagementRef,
      grantedByUserId: spec.grantedByUserKey
        ? require_(users, spec.grantedByUserKey, 'user', spec.key).id
        : undefined,
    };
  }

  const groups: Record<string, ResolvedGroup> = {};
  for (const spec of plan.groups) {
    groups[spec.key] = {
      key: spec.key,
      id: idFor(scenario, 'group', spec.key),
      orgId: require_(orgs, spec.orgKey, 'org', spec.key).id,
      name: spec.name,
      memberUserIds: spec.memberUserKeys.map((k) => require_(users, k, 'user', spec.key).id),
    };
  }

  const vaults: Record<string, ResolvedVault> = {};
  for (const spec of plan.vaults) {
    vaults[spec.key] = {
      key: spec.key,
      id: idFor(scenario, 'vault', spec.key),
      orgId: require_(orgs, spec.orgKey, 'org', spec.key).id,
      name: spec.name,
      kind: spec.kind,
      // The index/content split is adjudication L3 and exists from migration
      // 0002. Fixtures carry both key ids so per-field withholding can be
      // asserted cryptographically rather than as a server-side courtesy.
      indexKeyId: idFor(scenario, 'vaultkey.index', spec.key),
      contentKeyId: idFor(scenario, 'vaultkey.content', spec.key),
      withRecoveryEnvelope: spec.withRecoveryEnvelope,
    };
  }

  const collections: Record<string, ResolvedCollection> = {};
  for (const spec of plan.collections) {
    const vault = require_(vaults, spec.vaultKey, 'vault', spec.key);
    collections[spec.key] = {
      key: spec.key,
      id: idFor(scenario, 'collection', spec.key),
      orgId: vault.orgId,
      vaultId: vault.id,
      parentCollectionId: spec.parentCollectionKey
        ? idFor(scenario, 'collection', spec.parentCollectionKey)
        : undefined,
      name: spec.name,
    };
  }

  const items: Record<string, ResolvedItem> = {};
  for (const spec of plan.items) {
    const vault = require_(vaults, spec.vaultKey, 'vault', spec.key);
    const secrets: Record<string, string> = {};
    for (const [field, placeholder] of Object.entries(spec.secrets)) {
      if (useCanaries) {
        const value = `${CANARY_PREFIX}${randomUUID()}`;
        secrets[field] = value;
        canaries[`${spec.key}.${field}`] = value;
      } else {
        secrets[field] = placeholder;
      }
    }
    items[spec.key] = {
      key: spec.key,
      id: idFor(scenario, 'item', spec.key),
      orgId: vault.orgId,
      vaultId: vault.id,
      collectionIds: (spec.collectionKeys ?? []).map((k) => idFor(scenario, 'collection', k)),
      versionId: idFor(scenario, 'itemversion', `${spec.key}.1`),
      name: spec.name,
      username: spec.username,
      type: spec.type,
      secrets,
    };
  }

  const grants: Record<string, ResolvedGrant> = {};
  for (const spec of plan.grants) {
    const scopeId =
      spec.scope.kind === 'org'
        ? require_(orgs, spec.scope.key, 'org', spec.key).id
        : spec.scope.kind === 'vault'
          ? require_(vaults, spec.scope.key, 'vault', spec.key).id
          : spec.scope.kind === 'collection'
            ? require_(collections, spec.scope.key, 'collection', spec.key).id
            : require_(items, spec.scope.key, 'item', spec.key).id;

    grants[spec.key] = {
      key: spec.key,
      id: idFor(scenario, 'grant', spec.key),
      orgId: require_(orgs, spec.orgKey, 'org', spec.key).id,
      subjectKind: spec.subject.kind,
      subjectId:
        spec.subject.kind === 'user'
          ? require_(users, spec.subject.userKey, 'user', spec.key).id
          : require_(groups, spec.subject.groupKey, 'group', spec.key).id,
      scopeKind: spec.scope.kind,
      scopeId,
      effect: spec.effect,
      preset: spec.preset,
      capabilities: spec.capabilities,
      startsAt: instantFor(spec.startsAtOffset),
      endsAt: instantFor(spec.endsAtOffset),
      condition: spec.condition,
      reasonCode: spec.reasonCode,
    };
  }

  const accessRequests: Record<string, ResolvedAccessRequest> = {};
  for (const spec of plan.accessRequests) {
    const scopeId =
      spec.scope.kind === 'item'
        ? require_(items, spec.scope.key, 'item', spec.key).id
        : spec.scope.kind === 'vault'
          ? require_(vaults, spec.scope.key, 'vault', spec.key).id
          : spec.scope.kind === 'collection'
            ? require_(collections, spec.scope.key, 'collection', spec.key).id
            : require_(orgs, spec.scope.key, 'org', spec.key).id;

    accessRequests[spec.key] = {
      key: spec.key,
      id: idFor(scenario, 'accessrequest', spec.key),
      orgId: require_(orgs, spec.orgKey, 'org', spec.key).id,
      requesterUserId: require_(users, spec.requesterUserKey, 'user', spec.key).id,
      scopeKind: spec.scope.kind,
      scopeId,
      capabilities: spec.capabilities,
      approverUserIds: spec.approverUserKeys.map((k) => require_(users, k, 'user', spec.key).id),
      state: spec.state,
    };
  }

  const fixture: SeededFixture = {
    scenario,
    plan,
    clock,
    canaries,
    orgs,
    users,
    memberships,
    groups,
    vaults,
    collections,
    items,
    grants,
    accessRequests,
    materialised: Boolean(options.writer),
  };

  if (options.writer) {
    await options.writer.write(fixture);
  }

  return fixture;
}

/**
 * Deterministic non-secret material for a fixture — salts, opaque handles,
 * device ids. NEVER key material; see the warning on `deterministicBytes`.
 */
export function fixtureBytes(scenario: ScenarioName, path: string, length: number): string {
  return deterministicBytes(scenario, path, length);
}

function require_<T>(
  bag: Record<string, T>,
  key: string,
  kind: string,
  referencedBy: string,
): T {
  const value = bag[key];
  if (!value) {
    throw new Error(
      `Scenario error: "${referencedBy}" references ${kind} "${key}", which is not declared ` +
        'in the scenario. Fixture plans are validated eagerly so a typo fails at seed time ' +
        'rather than producing a test that asserts the wrong thing.',
    );
  }
  return value;
}
