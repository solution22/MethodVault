/**
 * Browser-storage sweeper.
 *
 * Enumerates every client-side persistence surface and scans it for canary
 * material. Slice 1 acceptance criteria 7 and 12 both depend on this.
 *
 * Surfaces:
 *   localStorage           every key and value
 *   sessionStorage         every key and value
 *   IndexedDB              EVERY database, via indexedDB.databases() — not a
 *                          list of names the test happened to know about
 *   cookies                via BrowserContext.cookies(), so httpOnly cookies
 *                          are included; document.cookie cannot see them
 *   Cache Storage          every cache, every request URL and response body
 *
 * ---------------------------------------------------------------------------
 * WHY `indexedDB.databases()` IS THE LOAD-BEARING PART
 *
 * A sweeper that opens the databases the application is known to use finds
 * exactly the leaks somebody already thought about. The interesting leak is the
 * database a dependency created: a persisted TanStack Query cache, an analytics
 * SDK's outbox, a wasm filesystem, an error reporter's replay buffer. Those
 * have names nobody wrote down.
 *
 * `indexedDB.databases()` is available in Chromium and in WebKit/Safari 14+.
 * It is NOT available in Firefox, which is one reason the plan's browser matrix
 * is Chromium + WebKit. When it is missing, this sweeper records the source as
 * UNVERIFIABLE rather than scanning a hard-coded list and reporting clean —
 * a partial sweep that reports success is worse than no sweep, because it gets
 * cited as evidence.
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS DOES NOT SEE
 *
 *   * JS heap. A `string` that was decrypted and is still referenced lives in
 *     memory and cannot be swept from here. Plan §306: this is why key material
 *     stays in Uint8Array/WASM and is explicitly memzero'd, and why "secret
 *     material must never enter UI state" (R13) is the frontend rule.
 *   * The OS clipboard, and any clipboard history or cloud sync behind it.
 *   * Extension storage, and anything an extension copied out.
 *   * The back/forward cache and the browser's own session-restore store.
 *   * Origin Private File System handles held open by a worker at sweep time.
 *     `navigator.storage.getDirectory()` is enumerated where supported.
 */

import type { BrowserContext, Page } from '@playwright/test';
import { findCanaries, type Canary } from './canary.ts';
import type { LeakReport } from './report.ts';

export const SOURCE_LOCAL_STORAGE = 'browser.localStorage';
export const SOURCE_SESSION_STORAGE = 'browser.sessionStorage';
export const SOURCE_INDEXEDDB = 'browser.indexedDB';
export const SOURCE_COOKIES = 'browser.cookies';
export const SOURCE_CACHE_STORAGE = 'browser.cacheStorage';
export const SOURCE_OPFS = 'browser.opfs';

export const ALL_STORAGE_SOURCES = [
  SOURCE_LOCAL_STORAGE,
  SOURCE_SESSION_STORAGE,
  SOURCE_INDEXEDDB,
  SOURCE_COOKIES,
  SOURCE_CACHE_STORAGE,
  SOURCE_OPFS,
] as const;

interface RawSweep {
  localStorage: { supported: boolean; entries: [string, string][]; error?: string };
  sessionStorage: { supported: boolean; entries: [string, string][]; error?: string };
  indexedDB: {
    enumerable: boolean;
    databases: { name: string; stores: { name: string; records: number; dump: string }[]; error?: string }[];
    error?: string;
  };
  cacheStorage: {
    supported: boolean;
    caches: { name: string; entries: { url: string; body: string }[] }[];
    error?: string;
  };
  opfs: { supported: boolean; entries: { path: string; body: string }[]; error?: string };
}

export interface SweepOptions {
  readonly canaries: readonly Canary[];
  readonly report: LeakReport;
  /**
   * Sweep these origins as well as the page's current one. Storage is
   * origin-partitioned, so a sweep of the staff origin says nothing about the
   * portal origin — and the whole point of the two-origin split (plan §312) is
   * that they are separate. Pass both.
   */
  readonly additionalOrigins?: readonly string[];
}

/**
 * Sweep every storage surface for the page's current origin, plus any
 * additional origins requested. Records results into the report; call
 * `report.assertClean()` afterwards.
 */
export async function sweepBrowserStorage(page: Page, options: SweepOptions): Promise<void> {
  const { canaries, report, additionalOrigins = [] } = options;

  for (const source of ALL_STORAGE_SOURCES) report.register(source);

  const origins = [pageOrigin(page), ...additionalOrigins].filter(Boolean);
  const sweeps: { origin: string; raw: RawSweep }[] = [];

  for (const origin of origins) {
    if (origin !== pageOrigin(page)) {
      // Storage is origin-partitioned; we must actually be on the origin to
      // read it. Navigating is the only honest way to sweep the second origin.
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
    }
    sweeps.push({ origin, raw: await page.evaluate(sweepInPage) });
  }

  // ---- localStorage / sessionStorage -------------------------------------
  for (const [source, key] of [
    [SOURCE_LOCAL_STORAGE, 'localStorage'],
    [SOURCE_SESSION_STORAGE, 'sessionStorage'],
  ] as const) {
    let entries = 0;
    let failed: string | undefined;
    const hits = [];
    for (const { origin, raw } of sweeps) {
      const area = raw[key];
      if (!area.supported) {
        failed = area.error ?? `${key} is not available`;
        continue;
      }
      for (const [k, v] of area.entries) {
        entries += 1;
        hits.push(...tag(findCanaries(k, canaries), `${origin} key`));
        hits.push(...tag(findCanaries(v, canaries), `${origin} ${k}`));
      }
    }
    if (failed) report.recordUnverifiable(source, failed);
    else
      report.recordScan(source, {
        coverage: `${entries} entries across ${sweeps.length} origin(s)`,
        unitsScanned: entries,
        hits,
      });
  }

  // ---- IndexedDB ----------------------------------------------------------
  {
    const hits = [];
    let dbCount = 0;
    let recordCount = 0;
    let unverifiable: string | undefined;

    for (const { origin, raw } of sweeps) {
      if (!raw.indexedDB.enumerable) {
        unverifiable =
          raw.indexedDB.error ??
          'indexedDB.databases() is unavailable in this browser, so the set of databases ' +
            'cannot be enumerated. Scanning a hard-coded list would report clean while ' +
            'missing any database created by a dependency. Use Chromium or WebKit.';
        continue;
      }
      for (const db of raw.indexedDB.databases) {
        dbCount += 1;
        if (db.error) {
          unverifiable = `database "${db.name}" could not be read: ${db.error}`;
          continue;
        }
        hits.push(...tag(findCanaries(db.name, canaries), `${origin} db-name`));
        for (const store of db.stores) {
          recordCount += store.records;
          hits.push(...tag(findCanaries(store.name, canaries), `${origin} ${db.name}.${store.name} store-name`));
          hits.push(...tag(findCanaries(store.dump, canaries), `${origin} ${db.name}.${store.name}`));
        }
      }
    }

    if (unverifiable) report.recordUnverifiable(SOURCE_INDEXEDDB, unverifiable);
    else
      report.recordScan(SOURCE_INDEXEDDB, {
        coverage: `${dbCount} database(s), ${recordCount} record(s), enumerated via indexedDB.databases()`,
        unitsScanned: recordCount,
        hits,
      });
  }

  // ---- Cookies (context-level, so httpOnly is included) -------------------
  {
    const context: BrowserContext = page.context();
    const cookies = await context.cookies();
    const hits = [];
    for (const cookie of cookies) {
      hits.push(...tag(findCanaries(cookie.name, canaries), `cookie-name ${cookie.domain}`));
      hits.push(...tag(findCanaries(cookie.value, canaries), `cookie ${cookie.domain}${cookie.path}/${cookie.name}`));
    }
    report.recordScan(SOURCE_COOKIES, {
      coverage: `${cookies.length} cookie(s) via BrowserContext.cookies(), httpOnly included`,
      unitsScanned: cookies.length,
      hits,
    });
  }

  // ---- Cache Storage ------------------------------------------------------
  {
    const hits = [];
    let cacheCount = 0;
    let entryCount = 0;
    let unverifiable: string | undefined;

    for (const { origin, raw } of sweeps) {
      if (!raw.cacheStorage.supported) {
        unverifiable = raw.cacheStorage.error ?? 'CacheStorage is unavailable';
        continue;
      }
      for (const cache of raw.cacheStorage.caches) {
        cacheCount += 1;
        hits.push(...tag(findCanaries(cache.name, canaries), `${origin} cache-name`));
        for (const entry of cache.entries) {
          entryCount += 1;
          hits.push(...tag(findCanaries(entry.url, canaries), `${origin} ${cache.name} url`));
          hits.push(...tag(findCanaries(entry.body, canaries), `${origin} ${cache.name} ${entry.url}`));
        }
      }
    }

    if (unverifiable) report.recordUnverifiable(SOURCE_CACHE_STORAGE, unverifiable);
    else
      report.recordScan(SOURCE_CACHE_STORAGE, {
        coverage: `${cacheCount} cache(s), ${entryCount} entries`,
        unitsScanned: entryCount,
        hits,
      });
  }

  // ---- Origin Private File System -----------------------------------------
  {
    const hits = [];
    let files = 0;
    let unsupported = 0;
    for (const { origin, raw } of sweeps) {
      if (!raw.opfs.supported) {
        unsupported += 1;
        continue;
      }
      for (const entry of raw.opfs.entries) {
        files += 1;
        hits.push(...tag(findCanaries(entry.path, canaries), `${origin} opfs-path`));
        hits.push(...tag(findCanaries(entry.body, canaries), `${origin} opfs ${entry.path}`));
      }
    }
    report.recordScan(SOURCE_OPFS, {
      coverage:
        unsupported === sweeps.length
          ? 'OPFS not supported in this browser (nothing can be stored there either)'
          : `${files} file(s)`,
      unitsScanned: files,
      hits,
    });
  }

  report.trackCanaries(canaries.map((c) => c.raw));
}

function pageOrigin(page: Page): string {
  try {
    return new URL(page.url()).origin;
  } catch {
    return '';
  }
}

function tag<T extends { canary: string }>(matches: T[], label: string): T[] {
  return matches.map((m) => ({ ...m, canary: `${m.canary} @ ${label}` }));
}

/**
 * Runs inside the page. Must be self-contained — Playwright serialises the
 * function, so it can close over nothing.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
async function sweepInPage(): Promise<RawSweep> {
  const LIMIT_BYTES = 2_000_000;

  /** Structured-clone-safe deep stringify. Binary becomes hex so a canary
   *  stored as bytes is still findable; cycles are cut; everything is bounded. */
  function deepStringify(value: unknown, seen = new WeakSet<object>(), depth = 0): string {
    if (depth > 12) return '"<max-depth>"';
    if (value === null || value === undefined) return String(value);
    const t = typeof value;
    if (t === 'string') return JSON.stringify(value);
    if (t === 'number' || t === 'boolean' || t === 'bigint') return String(value);
    if (t === 'function') return '"<function>"';

    if (value instanceof ArrayBuffer) {
      return `"<ab:${[...new Uint8Array(value)].map((b) => b.toString(16).padStart(2, '0')).join('')}>"`;
    }
    if (ArrayBuffer.isView(value)) {
      const view = new Uint8Array(
        (value as ArrayBufferView).buffer,
        (value as ArrayBufferView).byteOffset,
        (value as ArrayBufferView).byteLength,
      );
      const hex = [...view].map((b) => b.toString(16).padStart(2, '0')).join('');
      // Emit both the hex and the utf8 interpretation: a canary stored as
      // UTF-8 bytes must match the raw variant, not only the hex variant.
      let text = '';
      try {
        text = new TextDecoder('utf-8', { fatal: false }).decode(view);
      } catch {
        text = '';
      }
      return `"<bytes:${hex}:${text.replace(/"/g, "'")}>"`;
    }
    if (value instanceof Date) return JSON.stringify(value.toISOString());
    if (value instanceof RegExp) return JSON.stringify(String(value));
    if (value instanceof Map) {
      return `{${[...value.entries()]
        .map(([k, v]) => `${deepStringify(k, seen, depth + 1)}:${deepStringify(v, seen, depth + 1)}`)
        .join(',')}}`;
    }
    if (value instanceof Set) {
      return `[${[...value.values()].map((v) => deepStringify(v, seen, depth + 1)).join(',')}]`;
    }

    if (typeof value === 'object') {
      if (seen.has(value as object)) return '"<cycle>"';
      seen.add(value as object);
      if (Array.isArray(value)) {
        return `[${value.map((v) => deepStringify(v, seen, depth + 1)).join(',')}]`;
      }
      const parts: string[] = [];
      for (const key of Reflect.ownKeys(value as object)) {
        if (typeof key === 'symbol') continue;
        let v: unknown;
        try {
          v = (value as any)[key];
        } catch {
          v = '<throwing-getter>';
        }
        parts.push(`${JSON.stringify(String(key))}:${deepStringify(v, seen, depth + 1)}`);
      }
      return `{${parts.join(',')}}`;
    }
    return '"<unknown>"';
  }

  const result: RawSweep = {
    localStorage: { supported: false, entries: [] },
    sessionStorage: { supported: false, entries: [] },
    indexedDB: { enumerable: false, databases: [] },
    cacheStorage: { supported: false, caches: [] },
    opfs: { supported: false, entries: [] },
  };

  for (const [key, area] of [
    ['localStorage', globalThis.localStorage],
    ['sessionStorage', globalThis.sessionStorage],
  ] as const) {
    try {
      const entries: [string, string][] = [];
      for (let i = 0; i < area.length; i++) {
        const k = area.key(i);
        if (k === null) continue;
        entries.push([k, area.getItem(k) ?? '']);
      }
      (result as any)[key] = { supported: true, entries };
    } catch (err) {
      (result as any)[key] = { supported: false, entries: [], error: String(err) };
    }
  }

  // ---- IndexedDB: enumerate EVERY database --------------------------------
  try {
    const idbAny = globalThis.indexedDB as any;
    if (typeof idbAny?.databases !== 'function') {
      result.indexedDB = {
        enumerable: false,
        databases: [],
        error:
          'indexedDB.databases() is not implemented in this browser. The set of databases ' +
          'cannot be enumerated, so this sweep cannot be complete.',
      };
    } else {
      const infos: { name?: string }[] = await idbAny.databases();
      const databases: RawSweep['indexedDB']['databases'] = [];

      for (const info of infos) {
        const name = info.name;
        if (!name) continue;
        const entry: RawSweep['indexedDB']['databases'][number] = { name, stores: [] };
        try {
          const db: IDBDatabase = await new Promise((resolve, reject) => {
            // Open without a version so we never trigger an upgrade.
            const req = globalThis.indexedDB.open(name);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
            req.onblocked = () => reject(new Error('open blocked'));
          });

          const storeNames = [...db.objectStoreNames];
          if (storeNames.length > 0) {
            const tx = db.transaction(storeNames, 'readonly');
            for (const storeName of storeNames) {
              const records: unknown[] = await new Promise((resolve, reject) => {
                const req = tx.objectStore(storeName).getAll();
                req.onsuccess = () => resolve(req.result as unknown[]);
                req.onerror = () => reject(req.error);
              });
              const keys: unknown[] = await new Promise((resolve) => {
                const req = tx.objectStore(storeName).getAllKeys();
                req.onsuccess = () => resolve(req.result as unknown[]);
                req.onerror = () => resolve([]);
              });
              const dump = `${deepStringify(keys)}${deepStringify(records)}`.slice(0, LIMIT_BYTES);
              entry.stores.push({ name: storeName, records: records.length, dump });
            }
          }
          db.close();
        } catch (err) {
          entry.error = String(err);
        }
        databases.push(entry);
      }
      result.indexedDB = { enumerable: true, databases };
    }
  } catch (err) {
    result.indexedDB = { enumerable: false, databases: [], error: String(err) };
  }

  // ---- Cache Storage -------------------------------------------------------
  try {
    if (typeof globalThis.caches === 'undefined') {
      result.cacheStorage = { supported: false, caches: [], error: 'CacheStorage unavailable' };
    } else {
      const names = await globalThis.caches.keys();
      const caches: RawSweep['cacheStorage']['caches'] = [];
      for (const cacheName of names) {
        const cache = await globalThis.caches.open(cacheName);
        const requests = await cache.keys();
        const entries: { url: string; body: string }[] = [];
        for (const request of requests) {
          let body = '';
          try {
            const response = await cache.match(request);
            body = response ? (await response.clone().text()).slice(0, LIMIT_BYTES) : '';
          } catch (err) {
            body = `<unreadable: ${String(err)}>`;
          }
          entries.push({ url: request.url, body });
        }
        caches.push({ name: cacheName, entries });
      }
      result.cacheStorage = { supported: true, caches };
    }
  } catch (err) {
    result.cacheStorage = { supported: false, caches: [], error: String(err) };
  }

  // ---- Origin Private File System -----------------------------------------
  try {
    const storage = navigator.storage as any;
    if (typeof storage?.getDirectory !== 'function') {
      result.opfs = { supported: false, entries: [] };
    } else {
      const root = await storage.getDirectory();
      const entries: { path: string; body: string }[] = [];
      const walk = async (dir: any, prefix: string, depth: number): Promise<void> => {
        if (depth > 6) return;
        for await (const [name, handle] of dir.entries()) {
          const path = `${prefix}/${name}`;
          if (handle.kind === 'file') {
            try {
              const file = await handle.getFile();
              entries.push({ path, body: (await file.text()).slice(0, LIMIT_BYTES) });
            } catch (err) {
              entries.push({ path, body: `<unreadable: ${String(err)}>` });
            }
          } else {
            await walk(handle, path, depth + 1);
          }
        }
      };
      await walk(root, '', 0);
      result.opfs = { supported: true, entries };
    }
  } catch (err) {
    result.opfs = { supported: false, entries: [], error: String(err) };
  }

  return result;
}
/* eslint-enable @typescript-eslint/no-explicit-any */
