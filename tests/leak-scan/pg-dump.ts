/**
 * `pg_dump --data-only` scanner.
 *
 * This is the single most direct test of the product's central claim. Slice 1's
 * stated goal (plan §457) is "prove that a stolen database yields nothing".
 * A stolen database IS a dump. If a canary planted as an item password appears
 * anywhere in `pg_dump --data-only`, the zero-knowledge property is false, and
 * no amount of API-level authorisation testing compensates.
 *
 * Every column is scanned, not a chosen subset. Scanning only the columns we
 * expect to hold ciphertext would miss the actual failure mode: plaintext
 * landing in an audit payload, an error column, a job queue row, a search
 * index, a materialised view, or a column somebody added last week.
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS DOES NOT COVER
 *
 *   * WAL and PITR archives. A value deleted before the dump can still be in
 *     the write-ahead log. Restore-drill scope, not this scanner's.
 *   * Postgres server logs (`log_statement = all` writes parameter values).
 *     Scan those with the server-log scanner, pointed at the cluster's log_
 *     directory.
 *   * TOAST-compressed values are decompressed by pg_dump, so those are fine —
 *     but any value the application itself compressed before storing is not.
 *   * Backups, snapshots and replicas, which are the same bytes in other places.
 */

import { spawn } from 'node:child_process';
import { StreamingMatcher, type Canary } from './canary.ts';
import type { LeakReport } from './report.ts';

export const SOURCE_PG_DUMP = 'db.pg_dump';

export interface PgDumpScanOptions {
  readonly canaries: readonly Canary[];
  readonly report: LeakReport;
  /** Connection string. Defaults to $MV_TEST_DATABASE_URL. */
  readonly connectionString?: string;
  /** pg_dump binary. Defaults to $MV_PG_DUMP or `pg_dump` on PATH. */
  readonly pgDumpBin?: string;
  /** Extra pg_dump arguments, e.g. ['--schema=public']. */
  readonly extraArgs?: readonly string[];
  /** Milliseconds before the dump is abandoned. Default 120000. */
  readonly timeoutMs?: number;
  readonly sourceName?: string;
}

export async function scanPgDump(options: PgDumpScanOptions): Promise<void> {
  const {
    canaries,
    report,
    extraArgs = [],
    timeoutMs = 120_000,
    sourceName = SOURCE_PG_DUMP,
  } = options;

  report.register(sourceName);

  const connectionString = options.connectionString ?? process.env['MV_TEST_DATABASE_URL'];
  if (!connectionString) {
    report.recordUnverifiable(
      sourceName,
      'no connection string. Set MV_TEST_DATABASE_URL or pass connectionString. ' +
        'Acceptance criterion 7 requires the database dump to be scanned.',
    );
    return;
  }

  const bin = options.pgDumpBin ?? process.env['MV_PG_DUMP'] ?? 'pg_dump';

  // --data-only: we are looking for values, not DDL.
  // --no-owner/--no-privileges/--no-comments: less noise, fewer false positives.
  // --inserts: emit one INSERT per row rather than a COPY stream. Slower, but
  //   it keeps a row's values on one line, which makes a hit's context legible
  //   in the report instead of pointing into the middle of a tab-separated blob.
  const args = [
    '--data-only',
    '--no-owner',
    '--no-privileges',
    '--no-comments',
    '--inserts',
    ...extraArgs,
    connectionString,
  ];

  const matcher = new StreamingMatcher(canaries);
  let bytes = 0;
  let stderr = '';

  const outcome = await new Promise<{ ok: true } | { ok: false; reason: string }>((resolve) => {
    let child;
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      resolve({ ok: false, reason: `could not spawn ${bin}: ${String(err)}` });
      return;
    }

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ ok: false, reason: `pg_dump exceeded ${timeoutMs}ms and was killed` });
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      bytes += chunk.length;
      matcher.push(chunk);
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        ok: false,
        reason:
          `could not run ${bin}: ${err.message}. Install the Postgres client tools; ` +
          'without pg_dump the "a stolen database yields nothing" claim is untested.',
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ ok: true });
      else resolve({ ok: false, reason: `pg_dump exited ${code}: ${stderr.trim().slice(0, 500)}` });
    });
  });

  if (!outcome.ok) {
    report.recordUnverifiable(sourceName, outcome.reason);
    return;
  }

  if (bytes === 0) {
    report.recordUnverifiable(
      sourceName,
      'pg_dump produced no output. An empty dump scans clean and means nothing — ' +
        'the database was empty, or the wrong one was dumped.',
    );
    return;
  }

  report.recordScan(sourceName, {
    coverage: `pg_dump --data-only, ${formatBytes(bytes)}`,
    unitsScanned: bytes,
    hits: matcher.results(),
  });
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1024 ** 2).toFixed(1)} MiB`;
}
