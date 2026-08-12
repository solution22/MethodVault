/**
 * The authorisation-matrix runner — skeleton.
 *
 * Executes every row of `matrix.ts` at BOTH the unit layer (the resolver, in
 * process, no HTTP) and the API layer (a real request against a real Fastify
 * instance against a real Postgres, no mocked authz — plan §348).
 *
 * ---------------------------------------------------------------------------
 * WHY BOTH LAYERS, MECHANICALLY
 *
 * Plan §350: "A resolver that says 'deny' while the endpoint returns data is
 * precisely the false confidence docs/10 warns about."
 *
 * That divergence is not hypothetical. It happens when a list endpoint builds
 * its own query with a hand-written `WHERE org_id = $1` instead of going
 * through the resolver, when a bulk endpoint authorises the collection but not
 * each item, or when a cache serves a row computed under a previous grant. None
 * of those are visible from a unit test of the resolver, and all of them return
 * secret material.
 *
 * Driving both layers from ONE row is what makes them comparable. Two separate
 * suites for "the same rule" always diverge, and the divergence is never
 * written down.
 *
 * ---------------------------------------------------------------------------
 * STATUS: every row is `todo`.
 *
 * No resolver and no API exist. The runner reports each row as PENDING and
 * fails if a row claims `status: 'ready'` while its adapter is missing — so
 * marking a row ready without implementing it is a red build, not a green one.
 *
 * Wiring it up is two adapters, below. Both are formal asks of Backend; see
 * tests/abuse/seams.ts.
 */

import {
  AUTHZ_MATRIX,
  validateMatrix,
  type AssertionLayer,
  type MatrixRow,
  type Outcome,
} from './matrix.ts';
import { seed, type SeededFixture, type SeedWriter } from '../fixtures/seed.ts';
import { TestClock } from '../fixtures/clock.ts';

// ---------------------------------------------------------------------------
// Adapters — what Backend must provide
// ---------------------------------------------------------------------------

/**
 * The unit-layer adapter: call the permission resolver directly.
 *
 * Must be the SAME function the API uses to authorise writes. A test-only
 * re-implementation, or a wrapper that pre-filters its inputs, tests nothing.
 */
export interface ResolverAdapter {
  readonly name: string;
  /**
   * Resolve effective capabilities for a subject against a resource, at the
   * instant given by the clock.
   */
  resolve(input: {
    readonly fixture: SeededFixture;
    readonly subjectUserId: string;
    readonly scopeKind: string;
    readonly scopeId: string;
    readonly atMs: number;
  }): Promise<{
    readonly effective: readonly string[];
    readonly conditional: readonly string[];
    readonly explanation: unknown;
    /** DENY_ALL from step 1 — distinct from "no grants matched". */
    readonly gateFailed: boolean;
  }>;
}

/**
 * The API-layer adapter: perform the row's operation as an HTTP request with a
 * real authenticated session and a valid DPoP proof.
 *
 * DPoP is not optional here. Plan §243 makes device binding mandatory on
 * key-envelope and secret endpoints, so an API adapter that omits the proof
 * would test a path production rejects.
 */
export interface ApiAdapter {
  readonly name: string;
  request(input: {
    readonly fixture: SeededFixture;
    readonly asUserId: string;
    readonly row: MatrixRow;
    readonly atMs: number;
  }): Promise<{
    readonly status: number;
    readonly errorCode?: string;
    readonly body: unknown;
    /** Bytes of class-3 envelope in the response. Required for proxy rows. */
    readonly class3Bytes: number;
    /** Queries executed, for the 404/403 query-shape parity assertion. */
    readonly queryCount?: number;
  }>;
}

/** Direct SQL as the least-privilege `mv_app` role, for `sql`-layer rows. */
export interface SqlAdapter {
  readonly name: string;
  /** Run as mv_app with `SET LOCAL app.org_id`. */
  asApp(orgId: string | null, fn: (query: (sql: string, params?: unknown[]) => Promise<unknown[]>) => Promise<void>): Promise<void>;
}

export interface RunnerAdapters {
  readonly resolver?: ResolverAdapter;
  readonly api?: ApiAdapter;
  readonly sql?: SqlAdapter;
  readonly writer?: SeedWriter;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export type RowStatus = 'pass' | 'fail' | 'pending';

export interface LayerResult {
  readonly layer: AssertionLayer;
  readonly status: RowStatus;
  readonly detail: string;
}

export interface RowResult {
  readonly row: MatrixRow;
  readonly layers: readonly LayerResult[];
  readonly status: RowStatus;
}

export interface RunSummary {
  readonly results: readonly RowResult[];
  readonly passed: number;
  readonly failed: number;
  readonly pending: number;
  /** Row ids with no assertion executed at any layer. */
  readonly deferredIds: readonly string[];
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

export async function runMatrix(
  adapters: RunnerAdapters = {},
  rows: readonly MatrixRow[] = AUTHZ_MATRIX,
): Promise<RunSummary> {
  const structural = validateMatrix();
  if (structural.length > 0) {
    throw new Error(
      `The authorisation matrix is malformed:\n${structural.map((p) => `  - ${p}`).join('\n')}`,
    );
  }

  const results: RowResult[] = [];

  for (const row of rows) {
    const layers: LayerResult[] = [];

    // A row marked 'ready' with no adapter is a lie about coverage, and the
    // whole value of this table is that it does not lie about coverage.
    if (row.status === 'ready') {
      const missing = row.assertions.filter((layer) => !hasAdapter(adapters, layer));
      if (missing.length > 0) {
        results.push({
          row,
          status: 'fail',
          layers: [
            {
              layer: missing[0] as AssertionLayer,
              status: 'fail',
              detail:
                `row is marked 'ready' but no adapter is wired for: ${missing.join(', ')}. ` +
                "A 'ready' row that cannot run is worse than a 'todo' row, because the slice " +
                'report will count it as covered.',
            },
          ],
        });
        continue;
      }
    }

    for (const layer of row.assertions) {
      layers.push(await runLayer(row, layer, adapters));
    }

    const status: RowStatus = layers.some((l) => l.status === 'fail')
      ? 'fail'
      : layers.every((l) => l.status === 'pending')
        ? 'pending'
        : 'pass';

    results.push({ row, layers, status });
  }

  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.filter((r) => r.status === 'fail').length;
  const pending = results.filter((r) => r.status === 'pending').length;

  return {
    results,
    passed,
    failed,
    pending,
    deferredIds: results.filter((r) => r.status === 'pending').map((r) => r.row.id),
  };
}

function hasAdapter(adapters: RunnerAdapters, layer: AssertionLayer): boolean {
  switch (layer) {
    case 'unit':
      return Boolean(adapters.resolver);
    case 'api':
    case 'proxy':
      return Boolean(adapters.api);
    case 'sql':
      return Boolean(adapters.sql);
    case 'crypto':
    case 'ui':
      return false; // driven from the crypto suite and the E2E suite respectively
    default:
      return false;
  }
}

async function runLayer(
  row: MatrixRow,
  layer: AssertionLayer,
  adapters: RunnerAdapters,
): Promise<LayerResult> {
  if (!hasAdapter(adapters, layer)) {
    return {
      layer,
      status: 'pending',
      detail: pendingReason(layer),
    };
  }

  const clock = new TestClock();
  const fixture = await seed(row.scenario, {
    clock,
    ...(adapters.writer ? { writer: adapters.writer } : {}),
  });

  try {
    switch (layer) {
      case 'unit':
        return await runUnitLayer(row, fixture, adapters.resolver!, clock);
      case 'api':
        return await runApiLayer(row, fixture, adapters.api!, clock);
      case 'proxy':
        return await runProxyLayer(row, fixture, adapters.api!, clock);
      case 'sql':
        return { layer, status: 'pending', detail: 'SQL-layer assertions are written per row; see the row rationale.' };
      default:
        return { layer, status: 'pending', detail: pendingReason(layer) };
    }
  } finally {
    await adapters.writer?.cleanup?.(fixture);
  }
}

async function runUnitLayer(
  row: MatrixRow,
  fixture: SeededFixture,
  resolver: ResolverAdapter,
  clock: TestClock,
): Promise<LayerResult> {
  const subject = fixture.users[row.subject];
  if (!subject) {
    return {
      layer: 'unit',
      status: 'fail',
      detail: `subject "${row.subject}" is not in scenario "${row.scenario}"`,
    };
  }

  const scopeId = resolveScopeId(row, fixture);
  if (!scopeId) {
    return { layer: 'unit', status: 'fail', detail: `scope "${row.scope.key}" is not in scenario "${row.scenario}"` };
  }

  const resolved = await resolver.resolve({
    fixture,
    subjectUserId: subject.id,
    scopeKind: row.scope.kind,
    scopeId,
    atMs: clock.now(),
  });

  const allowed =
    row.capability === '*' || row.capability === 'n/a'
      ? !resolved.gateFailed && resolved.effective.length > 0
      : resolved.effective.includes(row.capability);

  const expectedAllow = row.expected.outcome === 'allow';

  if (allowed !== expectedAllow) {
    return {
      layer: 'unit',
      status: 'fail',
      detail:
        `resolver ${allowed ? 'allowed' : 'denied'} ${row.capability}, expected ` +
        `${expectedAllow ? 'allow' : 'deny'} (${row.expected.outcome})`,
    };
  }

  // Every time-conditioned row must prove the resolver actually consulted the
  // injected clock. Otherwise it is reading real time and the assertion is
  // vacuous until a real wait occurs.
  if (row.condition === 'time-window' || row.condition === 'membership-expiry') {
    if (clock.readCount === 0) {
      return {
        layer: 'unit',
        status: 'fail',
        detail:
          'the resolver never read the injected clock on a time-conditioned row. It is reading ' +
          'real time, so this assertion proves nothing about expiry.',
      };
    }
  }

  return { layer: 'unit', status: 'pass', detail: `resolver agreed (${resolver.name})` };
}

async function runApiLayer(
  row: MatrixRow,
  fixture: SeededFixture,
  api: ApiAdapter,
  clock: TestClock,
): Promise<LayerResult> {
  const subject = fixture.users[row.subject];
  const asUserId = subject?.id ?? '';

  const response = await api.request({ fixture, asUserId, row, atMs: clock.now() });

  const expectedStatus = row.expected.httpStatus ?? statusForOutcome(row.expected.outcome);
  if (expectedStatus !== undefined && response.status !== expectedStatus) {
    return {
      layer: 'api',
      status: 'fail',
      detail: `HTTP ${response.status}, expected ${expectedStatus}`,
    };
  }

  if (row.expected.errorCode && response.errorCode !== row.expected.errorCode) {
    return {
      layer: 'api',
      status: 'fail',
      detail: `error code ${response.errorCode ?? '(none)'}, expected ${row.expected.errorCode}`,
    };
  }

  return { layer: 'api', status: 'pass', detail: `API agreed (${api.name})` };
}

/**
 * Proxy-layer assertion: count class-3 envelope BYTES on the wire.
 *
 * This is what AC18 actually demands — "receives zero class-3 bytes over the
 * wire across an entire session" — and it is a strictly stronger claim than any
 * status-code assertion. An endpoint can return 403 for `GET /items/:id/secret`
 * while a list endpoint bundles the same envelope into a bulk payload.
 */
async function runProxyLayer(
  row: MatrixRow,
  fixture: SeededFixture,
  api: ApiAdapter,
  clock: TestClock,
): Promise<LayerResult> {
  const subject = fixture.users[row.subject];
  const response = await api.request({
    fixture,
    asUserId: subject?.id ?? '',
    row,
    atMs: clock.now(),
  });

  const shouldReceiveClass3 = row.expected.outcome === 'allow' && isSecretCapability(row.capability);

  if (!shouldReceiveClass3 && response.class3Bytes > 0) {
    return {
      layer: 'proxy',
      status: 'fail',
      detail:
        `${response.class3Bytes} bytes of class-3 envelope crossed the wire for a subject that ` +
        'must receive none. The status code is irrelevant: the bytes were sent.',
    };
  }

  if (shouldReceiveClass3 && response.class3Bytes === 0) {
    return {
      layer: 'proxy',
      status: 'fail',
      detail: 'expected class-3 envelope bytes and received none',
    };
  }

  return { layer: 'proxy', status: 'pass', detail: `${response.class3Bytes} class-3 bytes on the wire` };
}

function isSecretCapability(capability: string): boolean {
  return ['reveal_secret', 'copy_secret', 'view_totp', 'export', 'edit'].includes(capability);
}

function resolveScopeId(row: MatrixRow, fixture: SeededFixture): string | undefined {
  switch (row.scope.kind) {
    case 'org':
      return fixture.orgs[row.scope.key]?.id;
    case 'vault':
      return fixture.vaults[row.scope.key]?.id;
    case 'collection':
      return fixture.collections[row.scope.key]?.id;
    case 'item':
      return fixture.items[row.scope.key]?.id;
    case 'endpoint':
      return row.scope.key;
    default:
      return undefined;
  }
}

function statusForOutcome(outcome: Outcome): number | undefined {
  switch (outcome) {
    case 'allow':
      return 200;
    case 'deny':
      return 403;
    case 'not_found':
      return 404;
    case 'unauthenticated':
    case 'step_up_required':
      return 401;
    case 'approval_required':
      return 403;
    case 'conflict':
      return 409;
    default:
      return undefined;
  }
}

function pendingReason(layer: AssertionLayer): string {
  switch (layer) {
    case 'unit':
      return 'no ResolverAdapter — @mv/policy/engine does not exist yet (Backend)';
    case 'api':
    case 'proxy':
      return 'no ApiAdapter — apps/api does not exist yet (Backend)';
    case 'sql':
      return 'no SqlAdapter — packages/db and the mv_app role do not exist yet (Backend)';
    case 'crypto':
      return 'asserted from the crypto suite in packages/crypto (Security), not from this runner';
    case 'ui':
      return 'asserted from the E2E suite (Frontend), not from this runner';
    default:
      return 'no adapter';
  }
}

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

export function formatSummary(summary: RunSummary): string {
  const lines: string[] = [];
  lines.push('Authorisation matrix');
  lines.push('====================');
  lines.push('');

  for (const result of summary.results) {
    const icon = result.status === 'pass' ? 'PASS' : result.status === 'fail' ? 'FAIL' : 'PEND';
    lines.push(`${icon}  ${result.row.id}  ${result.row.title}`);
    for (const layer of result.layers) {
      if (layer.status !== 'pass') lines.push(`         [${layer.layer}] ${layer.detail}`);
    }
  }

  lines.push('');
  lines.push(`passed ${summary.passed} · failed ${summary.failed} · pending ${summary.pending}`);
  lines.push('');

  if (summary.pending > 0) {
    lines.push('DEFERRED ROW IDS (must be listed verbatim in the slice report):');
    lines.push(`  ${summary.deferredIds.join(', ')}`);
    lines.push('');
    lines.push(
      'A pending row is not a passing row. The slice report must state which matrix ids were ' +
        'covered and which were deliberately deferred, with the reason. "Tests pass" without ' +
        'that list is an unverified claim — tests/README.md, "Definition of done".',
    );
  }

  return lines.join('\n');
}
