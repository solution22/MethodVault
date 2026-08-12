/**
 * @mv/leak-scan — the reusable canary harness.
 *
 * ONE module, used by every slice. Read ./README.md before using it; in
 * particular, read the framing statement, which every report citing this
 * harness must reproduce.
 *
 * Typical use inside a Playwright test:
 *
 *   const scan = await startLeakScan(page, {
 *     fields: ['item.password', 'item.totpSeed', 'item.noteBody'],
 *     allowedHosts: [new URL(process.env.MV_STAFF_BASE_URL!).host],
 *   });
 *
 *   await createItemWithSecrets(page, scan.values);   // plant the canaries
 *   await revealAndLock(page);
 *
 *   await scan.finish({ page });                       // sweep every surface
 *   scan.report.assertClean();                         // throws with the table
 *
 * Typical use from a Node integration test (no browser):
 *
 *   const report = new LeakReport('slice-1 storage scan');
 *   const canaries = [makeCanary('item.password', plantedValue)];
 *   await scanServerLogs({ canaries, report });
 *   await scanPgDump({ canaries, report });
 *   await scanObjectStore({ canaries, report });
 *   report.assertClean({ allowDeferred: true });       // object store, Slice 1
 */

export {
  CANARY_PREFIX,
  makeCanary,
  makeCanaries,
  canaryVariants,
  findCanaries,
  StreamingMatcher,
  variantParityFixture,
  type Canary,
  type CanaryEncoding,
  type CanaryVariant,
  type Match,
} from './canary.ts';

export {
  LeakReport,
  CANARY_FRAMING,
  type SourceResult,
  type SourceStatus,
  type AssertOptions,
} from './report.ts';

export {
  attachNetworkRecorder,
  assertNoServiceWorker,
  SOURCE_REQUESTS,
  SOURCE_HOSTS,
  SOURCE_RESPONSES,
  SOURCE_WEBSOCKETS,
  type NetworkRecorder,
  type NetworkRecorderOptions,
  type HostViolation,
} from './network.ts';

export {
  sweepBrowserStorage,
  ALL_STORAGE_SOURCES,
  SOURCE_LOCAL_STORAGE,
  SOURCE_SESSION_STORAGE,
  SOURCE_INDEXEDDB,
  SOURCE_COOKIES,
  SOURCE_CACHE_STORAGE,
  SOURCE_OPFS,
  type SweepOptions,
} from './browser-storage.ts';

export { scanServerLogs, SOURCE_SERVER_LOGS, type ServerLogScanOptions } from './server-logs.ts';
export { scanPgDump, SOURCE_PG_DUMP, type PgDumpScanOptions } from './pg-dump.ts';
export {
  scanObjectStore,
  SOURCE_OBJECT_STORE,
  SLICE_1_DEFERRAL_REASON,
  type ObjectStoreAdapter,
  type ObjectStoreEntry,
  type ObjectStoreScanOptions,
} from './object-store.ts';

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Page } from '@playwright/test';
import { makeCanary, type Canary } from './canary.ts';
import { LeakReport } from './report.ts';
import { attachNetworkRecorder, assertNoServiceWorker, type NetworkRecorder } from './network.ts';
import { sweepBrowserStorage } from './browser-storage.ts';
import { scanServerLogs } from './server-logs.ts';
import { scanPgDump } from './pg-dump.ts';
import { scanObjectStore, type ObjectStoreAdapter } from './object-store.ts';

export interface StartLeakScanOptions {
  /** Field labels to mint canaries for, e.g. ['item.password']. */
  readonly fields: readonly string[];
  /** Request-host allowlist. One entry, or two for the staff+portal pair. */
  readonly allowedHosts: readonly string[];
  readonly title?: string;
  readonly scanResponses?: boolean;
}

export interface FinishLeakScanOptions {
  readonly page: Page;
  /** Sweep the portal origin too. Storage is origin-partitioned. */
  readonly additionalOrigins?: readonly string[];
  /** Skip the pg_dump scan (e.g. a pure-frontend test with no database). */
  readonly skipDatabase?: boolean;
  /** Skip the server-log scan. */
  readonly skipServerLogs?: boolean;
  /** Provide to actually scan object storage; omit and it records as deferred. */
  readonly objectStore?: ObjectStoreAdapter;
  /** Write the report to disk. Defaults to $MV_LEAK_REPORT_DIR or test-results/leak-scan. */
  readonly reportDir?: string;
  readonly reportName?: string;
}

export interface LeakScan {
  readonly report: LeakReport;
  readonly canaries: readonly Canary[];
  /** field label -> planted value. Put these into your fixtures. */
  readonly values: Readonly<Record<string, string>>;
  readonly recorder: NetworkRecorder;
  finish(options: FinishLeakScanOptions): Promise<LeakReport>;
}

/**
 * Mint canaries, attach the network recorder, and return the values to plant.
 * Call BEFORE the first navigation — the recorder cannot see traffic that
 * already happened.
 */
export async function startLeakScan(
  page: Page,
  options: StartLeakScanOptions,
): Promise<LeakScan> {
  const report = new LeakReport(options.title ?? 'Leak scan');
  const canaries = options.fields.map((f) => makeCanary(f));
  report.trackCanaries(canaries.map((c) => c.raw));

  const values: Record<string, string> = {};
  for (const c of canaries) values[c.label] = c.raw;

  const recorder = await attachNetworkRecorder(page, {
    canaries,
    report,
    allowedHosts: options.allowedHosts,
    ...(options.scanResponses === undefined ? {} : { scanResponses: options.scanResponses }),
  });

  return {
    report,
    canaries,
    values,
    recorder,
    async finish(finishOptions: FinishLeakScanOptions): Promise<LeakReport> {
      await assertNoServiceWorker(finishOptions.page);

      recorder.finalise();

      await sweepBrowserStorage(finishOptions.page, {
        canaries,
        report,
        ...(finishOptions.additionalOrigins
          ? { additionalOrigins: finishOptions.additionalOrigins }
          : {}),
      });

      if (!finishOptions.skipServerLogs) {
        await scanServerLogs({ canaries, report });
      } else {
        report.defer(
          'server.logs',
          'skipped by the caller (skipServerLogs). Acceptance criterion 7 is not satisfied by this run.',
        );
      }

      if (!finishOptions.skipDatabase) {
        await scanPgDump({ canaries, report });
      } else {
        report.defer(
          'db.pg_dump',
          'skipped by the caller (skipDatabase). "A stolen database yields nothing" is untested by this run.',
        );
      }

      await scanObjectStore({
        canaries,
        report,
        ...(finishOptions.objectStore ? { adapter: finishOptions.objectStore } : {}),
      });

      await writeReport(report, finishOptions);
      return report;
    },
  };
}

/**
 * Persist the report next to the test artifacts, and register the planted
 * canary values so scripts/ci/scan-artifacts.sh can search for the exact
 * values this run used, not only the CANARY- prefix.
 */
export async function writeReport(
  report: LeakReport,
  options: { reportDir?: string; reportName?: string } = {},
): Promise<void> {
  const dir =
    options.reportDir ?? process.env['MV_LEAK_REPORT_DIR'] ?? join('test-results', 'leak-scan');
  const name = options.reportName ?? `leak-scan-${Date.now()}`;

  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${name}.txt`), report.toText(), 'utf8');
  await writeFile(join(dir, `${name}.md`), report.toMarkdown(), 'utf8');
  await writeFile(join(dir, `${name}.json`), JSON.stringify(report.toJSON(), null, 2), 'utf8');

  // Append to the manifest the artifact scanner reads.
  const manifestPath = process.env['MV_CANARY_MANIFEST'] ?? join('test-results', 'canaries.json');
  await mkdir(dirname(manifestPath), { recursive: true });
  let existing: string[] = [];
  try {
    const { readFile } = await import('node:fs/promises');
    const parsed = JSON.parse(await readFile(manifestPath, 'utf8'));
    existing = Array.isArray(parsed) ? parsed : (parsed.canaries ?? []);
  } catch {
    existing = [];
  }
  const merged = [...new Set([...existing, ...report.plantedCanaries])];
  await writeFile(manifestPath, JSON.stringify({ canaries: merged }, null, 2), 'utf8');

  // Also surface the table in the CI job summary. A report nobody reads is
  // not evidence, and the summary is the one place people actually look.
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary) {
    const { appendFile } = await import('node:fs/promises');
    await appendFile(summary, `${report.toMarkdown()}\n\n`, 'utf8');
  }
}
