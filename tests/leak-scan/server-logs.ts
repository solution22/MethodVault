/**
 * Server-log scanner.
 *
 * Plan §354 requires the canary to be absent from "server logs at debug level".
 * Debug level is the point: an application that redacts at info and dumps whole
 * request bodies at debug has a leak the moment somebody raises the level
 * during an incident, which is exactly when the logs get shipped somewhere and
 * read by people.
 *
 * This scanner streams files, so a multi-gigabyte log does not have to fit in
 * memory, and it matches across chunk boundaries (see StreamingMatcher) so a
 * canary split by a 64 KiB read boundary is still found.
 *
 * ---------------------------------------------------------------------------
 * A FORMAL DEPENDENCY ON BACKEND
 *
 * This can only scan what is written to disk. The plan calls for "a structured
 * logger that rejects unknown fields" (§362); that logger must, under test,
 * write to a file in `MV_SERVER_LOG_DIR` at debug level. Without that the E2E
 * lane will run with logs going to stdout, this scanner will find no files, and
 * it will report UNVERIFIABLE rather than clean — which is correct, and also
 * means acceptance criterion 7 cannot be satisfied. See the formal ask in
 * tests/abuse/seams.ts.
 */

import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { StreamingMatcher, type Canary } from './canary.ts';
import type { LeakReport } from './report.ts';

export const SOURCE_SERVER_LOGS = 'server.logs';

export interface ServerLogScanOptions {
  readonly canaries: readonly Canary[];
  readonly report: LeakReport;
  /** Directories to walk recursively. Defaults to $MV_SERVER_LOG_DIR. */
  readonly dirs?: readonly string[];
  /** Individual files to scan in addition to the directories. */
  readonly files?: readonly string[];
  /** File extensions considered logs. Empty extension is always included. */
  readonly extensions?: readonly string[];
  /**
   * Fail if no log files were found. Default true. A log scan that found no
   * logs proves nothing, and the usual cause is that the server logged to
   * stdout instead of the configured directory.
   */
  readonly requireFiles?: boolean;
  /** Source name, so several log sets can be reported separately. */
  readonly sourceName?: string;
}

const DEFAULT_EXTENSIONS = ['.log', '.ndjson', '.jsonl', '.json', '.txt', '.out', '.err', ''];

export async function scanServerLogs(options: ServerLogScanOptions): Promise<void> {
  const {
    canaries,
    report,
    files = [],
    extensions = DEFAULT_EXTENSIONS,
    requireFiles = true,
    sourceName = SOURCE_SERVER_LOGS,
  } = options;

  const dirs = options.dirs ?? (process.env['MV_SERVER_LOG_DIR'] ? [process.env['MV_SERVER_LOG_DIR']] : []);

  report.register(sourceName);

  if (dirs.length === 0 && files.length === 0) {
    report.recordUnverifiable(
      sourceName,
      'no log directory configured. Set MV_SERVER_LOG_DIR (and make the API write ' +
        'structured logs there at debug level) or pass dirs/files explicitly. ' +
        'Acceptance criterion 7 requires server logs to be scanned.',
    );
    return;
  }

  const targets: string[] = [...files];
  const missingDirs: string[] = [];

  for (const dir of dirs) {
    try {
      targets.push(...(await walk(dir, extensions)));
    } catch (err) {
      missingDirs.push(`${dir} (${String(err)})`);
    }
  }

  if (missingDirs.length > 0) {
    report.recordUnverifiable(
      sourceName,
      `log directories could not be read: ${missingDirs.join('; ')}`,
    );
    return;
  }

  if (targets.length === 0) {
    if (requireFiles) {
      report.recordUnverifiable(
        sourceName,
        `no log files found under ${dirs.join(', ')}. A log scan that found no logs is not ` +
          'a clean log scan — the usual cause is the server logging to stdout rather than ' +
          'to MV_SERVER_LOG_DIR.',
      );
    } else {
      report.recordScan(sourceName, { coverage: 'no log files present', unitsScanned: 0 });
    }
    return;
  }

  const matcher = new StreamingMatcher(canaries);
  let bytes = 0;

  for (const file of targets) {
    try {
      await new Promise<void>((resolve, reject) => {
        const stream = createReadStream(file, { encoding: 'utf8', highWaterMark: 64 * 1024 });
        stream.on('data', (chunk) => {
          const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
          bytes += text.length;
          matcher.push(text);
        });
        stream.on('end', () => resolve());
        stream.on('error', reject);
      });
    } catch (err) {
      report.recordUnverifiable(sourceName, `could not read ${file}: ${String(err)}`);
      return;
    }
  }

  report.recordScan(sourceName, {
    coverage: `${targets.length} file(s), ${formatBytes(bytes)}`,
    unitsScanned: bytes,
    hits: matcher.results(),
  });
}

async function walk(dir: string, extensions: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await walk(full, extensions)));
      continue;
    }
    if (!entry.isFile()) continue;
    if (!extensions.includes(extname(entry.name))) continue;
    const info = await stat(full);
    if (info.size === 0) continue;
    out.push(full);
  }
  return out;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1024 ** 2).toFixed(1)} MiB`;
}
