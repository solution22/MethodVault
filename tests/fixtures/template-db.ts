/**
 * Per-worker Postgres template databases.
 *
 * Plan §362 requires "a deterministic fixture factory with per-worker DB
 * templates" from the first commit, and §348 requires integration tests to run
 * against "real Postgres with no mocked authz".
 *
 * ---------------------------------------------------------------------------
 * WHY TEMPLATES RATHER THAN TRUNCATE-BETWEEN-TESTS
 *
 * Truncation leaves the schema, the roles, the RLS policies and the triggers in
 * whatever state the previous test put them. This product's isolation model is
 * enforced by composite foreign keys, RLS policies, a `SECURITY DEFINER` audit
 * function and a deferred constraint trigger on `vault_keys` — all objects that
 * a truncate does not reset and that a test can plausibly disturb. Worse, a
 * test that accidentally depends on a leftover row passes for months and then
 * fails when the suite is reordered.
 *
 * `CREATE DATABASE ... TEMPLATE` gives every test a byte-identical clone of a
 * freshly migrated database in roughly the time a truncate takes, with no
 * shared state at all.
 *
 * ---------------------------------------------------------------------------
 * NO DOCKER
 *
 * The team has no Docker and no pnpm (plan §21). Locally the cluster comes from
 * `embedded-postgres`; in CI it is a `postgres:17` service container. Both run
 * the IDENTICAL migration set, invoked as `npm run db:migrate` against the
 * template — not a hand-maintained schema dump, which is the usual way local
 * and CI schemas drift until a migration bug only reproduces in one of them.
 *
 * ---------------------------------------------------------------------------
 * DEPENDENCIES (declared in tests/package.json, NOT installed)
 *
 *   pg                  Postgres client
 *   embedded-postgres   local cluster, no Docker
 *
 * Both are loaded via dynamic import with an explanatory error, so this module
 * type-checks and can be reasoned about before anything is installed.
 */

import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Minimal shape of the bits of `pg.Client` used here. */
interface PgClientLike {
  connect(): Promise<void>;
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}

export interface DatabaseHandle {
  /** Connection string for the freshly cloned database. */
  readonly url: string;
  /** Database name. */
  readonly name: string;
  /** Drop it. Safe to call twice. */
  drop(): Promise<void>;
}

const MIGRATIONS_DIR = process.env['MV_MIGRATIONS_DIR'] ?? 'packages/db/migrations';
const TEMPLATE_PREFIX = 'mv_tmpl_';
const CLONE_PREFIX = 'mv_test_';

/**
 * Vitest sets VITEST_WORKER_ID (1-based); Playwright sets TEST_PARALLEL_INDEX
 * (0-based). Either identifies the worker; the fallback of 0 is correct for a
 * single-process run.
 */
export function workerId(): number {
  const vitest = process.env['VITEST_WORKER_ID'];
  if (vitest) return Number.parseInt(vitest, 10);
  const playwright = process.env['TEST_PARALLEL_INDEX'];
  if (playwright) return Number.parseInt(playwright, 10) + 1;
  return 0;
}

async function loadPg(): Promise<{ Client: new (config: { connectionString: string }) => PgClientLike }> {
  try {
    return (await import('pg')) as unknown as {
      Client: new (config: { connectionString: string }) => PgClientLike;
    };
  } catch {
    throw new Error(
      "Cannot load 'pg'. It is declared in tests/package.json but nothing is installed yet. " +
        'The Lead owns the root package.json and lockfile; see tests/README.md, "Tooling ' +
        "dependencies this role needs\".",
    );
  }
}

/** Admin connection string — able to CREATE/DROP DATABASE. */
function adminUrl(): string {
  const url =
    process.env['MV_TEST_ADMIN_DATABASE_URL'] ??
    process.env['MV_TEST_DATABASE_URL']?.replace(/\/[^/?]+(\?|$)/, '/postgres$1');
  if (!url) {
    throw new Error(
      'No MV_TEST_ADMIN_DATABASE_URL or MV_TEST_DATABASE_URL. Start a local cluster with ' +
        'startLocalPostgres(), or set the variables (CI sets both).',
    );
  }
  return url;
}

function withDatabaseName(url: string, name: string): string {
  return url.replace(/\/[^/?]+(\?|$)/, `/${name}$1`);
}

/**
 * A fingerprint over the migration set. The template is rebuilt whenever it
 * changes, so a stale template cannot survive a migration edit — which is the
 * failure mode that makes "it passes locally" a permanent condition.
 */
export async function migrationFingerprint(dir = MIGRATIONS_DIR): Promise<string> {
  const hash = createHash('sha256');
  let files: string[];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith('.sql') || f.endsWith('.ts')).sort();
  } catch {
    throw new Error(
      `No migrations directory at ${dir}. Backend owns packages/db/migrations; until it ` +
        'exists, integration tests have no schema to run against.',
    );
  }
  if (files.length === 0) throw new Error(`${dir} contains no migrations.`);
  for (const file of files) {
    hash.update(file);
    hash.update(await readFile(join(dir, file)));
  }
  return hash.digest('hex').slice(0, 12);
}

let templatePromise: Promise<string> | undefined;

/**
 * Create (once per process) a template database with the full migration set
 * applied, and return its name. Concurrent callers share one build.
 */
export async function ensureTemplate(): Promise<string> {
  templatePromise ??= buildTemplate();
  return templatePromise;
}

async function buildTemplate(): Promise<string> {
  const { Client } = await loadPg();
  const fingerprint = await migrationFingerprint();
  const templateName = `${TEMPLATE_PREFIX}${fingerprint}`;

  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  try {
    const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [templateName]);
    if (existing.rows.length > 0) return templateName;

    // Drop stale templates from earlier migration sets so a long-lived local
    // cluster does not accumulate one database per edit.
    const stale = await admin.query(
      'SELECT datname FROM pg_database WHERE datname LIKE $1 AND datname <> $2',
      [`${TEMPLATE_PREFIX}%`, templateName],
    );
    for (const row of stale.rows) {
      await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(String(row['datname']))} WITH (FORCE)`);
    }

    await admin.query(`CREATE DATABASE ${quoteIdent(templateName)}`);
  } finally {
    await admin.end();
  }

  // Apply the migrations through the project's own runner. Anything else — a
  // schema dump, a hand-written DDL file — is a second definition of the
  // schema, and the two will disagree.
  await runMigrations(withDatabaseName(adminUrl(), templateName));

  // Mark it a template AND forbid connections, so no test can accidentally
  // write to the thing every other test is cloned from.
  const admin2 = new Client({ connectionString: adminUrl() });
  await admin2.connect();
  try {
    await admin2.query('UPDATE pg_database SET datistemplate = true, datallowconn = true WHERE datname = $1', [
      templateName,
    ]);
  } finally {
    await admin2.end();
  }

  return templateName;
}

async function runMigrations(connectionString: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn('npm', ['run', 'db:migrate'], {
      env: { ...process.env, MV_TEST_DATABASE_URL: connectionString, DATABASE_URL: connectionString },
      stdio: 'pipe',
    });
    let stderr = '';
    child.stderr.on('data', (c: Buffer) => (stderr += c.toString()));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`db:migrate exited ${code} while building the template:\n${stderr}`)),
    );
  });
}

let cloneCounter = 0;

/**
 * Clone the template into a fresh database. One per test, or one per test file
 * — never one shared across a suite, or you are back to shared state with extra
 * steps.
 */
export async function createDatabaseFromTemplate(label = 'test'): Promise<DatabaseHandle> {
  const { Client } = await loadPg();
  const template = await ensureTemplate();
  const safeLabel = label.replace(/[^a-z0-9]+/gi, '_').slice(0, 24).toLowerCase();
  const name = `${CLONE_PREFIX}w${workerId()}_${safeLabel}_${(cloneCounter += 1)}_${process.pid}`;

  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${quoteIdent(name)} TEMPLATE ${quoteIdent(template)}`);
  } finally {
    await admin.end();
  }

  const url = withDatabaseName(adminUrl(), name);
  let dropped = false;

  return {
    url,
    name,
    async drop(): Promise<void> {
      if (dropped) return;
      dropped = true;
      const cleaner = new Client({ connectionString: adminUrl() });
      await cleaner.connect();
      try {
        await cleaner.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`);
      } finally {
        await cleaner.end();
      }
    },
  };
}

/** Clone, run, drop — even if the callback throws. */
export async function withDatabase<T>(
  label: string,
  fn: (db: DatabaseHandle) => Promise<T>,
): Promise<T> {
  const db = await createDatabaseFromTemplate(label);
  try {
    return await fn(db);
  } finally {
    await db.drop();
  }
}

/**
 * Remove clones left behind by a crashed run. Safe to call at suite start.
 */
export async function dropOrphanedClones(): Promise<number> {
  const { Client } = await loadPg();
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  try {
    const rows = (await admin.query('SELECT datname FROM pg_database WHERE datname LIKE $1', [`${CLONE_PREFIX}%`]))
      .rows;
    for (const row of rows) {
      await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(String(row['datname']))} WITH (FORCE)`);
    }
    return rows.length;
  } finally {
    await admin.end();
  }
}

// ---------------------------------------------------------------------------
// Local cluster (no Docker)
// ---------------------------------------------------------------------------

export interface LocalPostgres {
  readonly url: string;
  stop(): Promise<void>;
}

/**
 * Start a local Postgres via `embedded-postgres`. No-op when
 * MV_TEST_DATABASE_URL is already set (CI service container), so the same test
 * code runs unchanged in both places.
 *
 * Data lives in `.pgdata/` which is gitignored. Port defaults to 54329 to stay
 * clear of a developer's own Postgres on 5432 — connecting a test suite that
 * creates and drops databases to somebody's real local cluster is a bad day.
 */
export async function startLocalPostgres(): Promise<LocalPostgres | undefined> {
  if (process.env['MV_TEST_DATABASE_URL']) return undefined;

  let EmbeddedPostgres: new (config: Record<string, unknown>) => {
    initialise(): Promise<void>;
    start(): Promise<void>;
    stop(): Promise<void>;
    createDatabase(name: string): Promise<void>;
  };
  try {
    const mod = (await import('embedded-postgres')) as unknown as { default: typeof EmbeddedPostgres };
    EmbeddedPostgres = mod.default;
  } catch {
    throw new Error(
      "Cannot load 'embedded-postgres'. It is declared in tests/package.json but nothing is " +
        'installed yet. There is no Docker on this team\'s machines (plan §21), so this is the ' +
        'only local path — set MV_TEST_DATABASE_URL to use an existing cluster instead.',
    );
  }

  const port = Number.parseInt(process.env['MV_LOCAL_PG_PORT'] ?? '54329', 10);
  const user = 'mv_ci';
  const password = 'mv_ci_not_a_secret'; // canary-grade; never a real credential
  const database = 'postgres';

  const pg = new EmbeddedPostgres({
    databaseDir: '.pgdata',
    user,
    password,
    port,
    persistent: false,
  });

  await pg.initialise();
  await pg.start();

  const url = `postgres://${user}:${password}@127.0.0.1:${port}/${database}`;
  process.env['MV_TEST_ADMIN_DATABASE_URL'] = url;
  process.env['MV_TEST_DATABASE_URL'] = url;

  return {
    url,
    async stop() {
      await pg.stop();
    },
  };
}

/** Quote an identifier. Names here are constructed, not user input, but a
 *  database-creation helper that concatenates unquoted identifiers is a bad
 *  habit to leave lying around in a security product. */
function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}
