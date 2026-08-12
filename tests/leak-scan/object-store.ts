/**
 * Object-store scanner.
 *
 * Plan §354 lists the object store alongside requests, browser storage, server
 * logs and pg_dump. Slice 1 has no object storage — attachments are deferred
 * (plan §42) and the S3 Object Lock buckets for audit checkpoints and backups
 * do not exist yet (plan §1: no IaC, no environments).
 *
 * Rather than leaving the surface out of the harness and rediscovering it at
 * Stage 3, the source is registered and explicitly DEFERRED with a written
 * reason. A deferred source fails `assertClean()` unless the caller passes
 * `{ allowDeferred: true }`, which keeps the decision at the call site where a
 * reviewer sees it, instead of hiding in a list of sources nobody enumerated.
 *
 * The adapter interface below is what an implementation must provide. It is
 * intentionally storage-agnostic (S3, MinIO, a local directory) so the Stage 3
 * work is writing one adapter, not designing a scanner.
 */

import { StreamingMatcher, type Canary } from './canary.ts';
import type { LeakReport } from './report.ts';

export const SOURCE_OBJECT_STORE = 'objectstore.contents';

export interface ObjectStoreEntry {
  readonly key: string;
  /** Object metadata — user metadata leaks as readily as body bytes. */
  readonly metadata?: Readonly<Record<string, string>>;
  /** Read the object body. Chunked so large objects do not have to fit in RAM. */
  read(): AsyncIterable<string>;
}

export interface ObjectStoreAdapter {
  readonly name: string;
  list(): AsyncIterable<ObjectStoreEntry>;
}

export interface ObjectStoreScanOptions {
  readonly canaries: readonly Canary[];
  readonly report: LeakReport;
  /** Omit to record the source as deferred with the standard Slice 1 reason. */
  readonly adapter?: ObjectStoreAdapter;
  readonly sourceName?: string;
}

export const SLICE_1_DEFERRAL_REASON =
  'No object storage exists in Slice 1. Attachments are deferred from MVP (plan §42), and ' +
  'the S3 Object Lock buckets for audit checkpoints and backups are not provisioned (plan §1). ' +
  'This surface MUST be scanned from the slice that introduces object storage — audit ' +
  'checkpoints (§296) reach it before attachments do.';

export async function scanObjectStore(options: ObjectStoreScanOptions): Promise<void> {
  const { canaries, report, adapter, sourceName = SOURCE_OBJECT_STORE } = options;

  report.register(sourceName);

  if (!adapter) {
    report.defer(sourceName, SLICE_1_DEFERRAL_REASON);
    return;
  }

  const matcher = new StreamingMatcher(canaries);
  let objects = 0;
  let bytes = 0;

  try {
    for await (const entry of adapter.list()) {
      objects += 1;
      matcher.push(entry.key);
      if (entry.metadata) {
        for (const [k, v] of Object.entries(entry.metadata)) {
          matcher.push(k);
          matcher.push(v);
        }
      }
      for await (const chunk of entry.read()) {
        bytes += chunk.length;
        matcher.push(chunk);
      }
    }
  } catch (err) {
    report.recordUnverifiable(sourceName, `${adapter.name}: ${String(err)}`);
    return;
  }

  if (objects === 0) {
    report.recordUnverifiable(
      sourceName,
      `${adapter.name} listed zero objects. An empty bucket scans clean and proves nothing.`,
    );
    return;
  }

  report.recordScan(sourceName, {
    coverage: `${adapter.name}: ${objects} object(s), ${bytes} bytes (keys, metadata and bodies)`,
    unitsScanned: bytes,
    hits: matcher.results(),
  });
}
