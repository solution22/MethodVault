/**
 * @mv/fixtures — deterministic test fixtures, the injectable clock, and
 * per-worker Postgres template databases.
 *
 * One entry point for data: `seed(scenario)`. One entry point for time:
 * `TestClock`. One entry point for a database: `withDatabase()`.
 *
 * See ./README.md.
 */

export {
  type Clock,
  systemClock,
  nowDate,
  nowIso,
  TestClock,
  DEFAULT_TEST_EPOCH,
  assertExpiresAt,
  atInstant,
  type TestClockOptions,
} from './clock.ts';

export {
  deterministicUuid,
  orderedUuid,
  deterministicEmail,
  deterministicBytes,
  FIXTURE_EPOCH,
  MS,
} from './ids.ts';

export {
  SCENARIOS,
  getScenario,
  idFor,
  emailFor,
  instantFor,
  CAPABILITIES,
  RESERVED_CAPABILITY_IDS,
  PRESETS,
  MEMBER_KINDS,
  type ScenarioName,
  type ScenarioPlan,
  type Capability,
  type Preset,
  type MemberKind,
  type ScopeKind,
  type GrantEffect,
} from './scenarios.ts';

export {
  seed,
  fixtureBytes,
  type SeedOptions,
  type SeedWriter,
  type SeededFixture,
  type ResolvedOrg,
  type ResolvedUser,
  type ResolvedMembership,
  type ResolvedGroup,
  type ResolvedVault,
  type ResolvedCollection,
  type ResolvedItem,
  type ResolvedGrant,
  type ResolvedAccessRequest,
} from './seed.ts';

export {
  workerId,
  ensureTemplate,
  createDatabaseFromTemplate,
  withDatabase,
  dropOrphanedClones,
  migrationFingerprint,
  startLocalPostgres,
  type DatabaseHandle,
  type LocalPostgres,
} from './template-db.ts';

export {
  scanBundle,
  runAllBundleAssertions,
  formatViolations,
  DEFAULT_TARGETS,
  BANNED_PATTERNS,
  type BundleTarget,
  type BundleViolation,
  type BannedPattern,
} from './clock-seam.build-assertion.ts';
