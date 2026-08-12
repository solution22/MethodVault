/**
 * NO SERVICE WORKER. EVER.
 *
 * CLAUDE.md and docs/07 both forbid plaintext secrets in service-worker caches. This app goes
 * further and registers none at all, because "no secrets in the SW cache" is a property nobody
 * can verify once a service worker exists, while "there is no service worker" is a property you
 * can assert in one line.
 *
 * Why it matters more here than in a normal app:
 *   - A service worker is a same-origin, persistent, cache-backed interceptor of every request
 *     the page makes. It outlives the tab, outlives the lock state machine, and survives reload —
 *     the one thing plan §8 guarantees ("refresh always lands locked") is exactly what a service
 *     worker is designed to defeat.
 *   - Its Cache Storage is durable disk. Slice 1 criterion 7 scans Cache Storage for the canary.
 *   - A worker installed by a COMPROMISED deployment persists after the deployment is fixed. Plan
 *     §4 names malicious code delivery as the top risk and notes every page load is a fresh trust
 *     decision; a service worker converts one bad page load into a permanent one.
 *
 * This module does three things, in order of increasing paranoia.
 */

export type ServiceWorkerFinding =
  | { readonly kind: 'clean' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'stale-registrations-removed'; readonly scopes: readonly string[] }
  | { readonly kind: 'removal-failed'; readonly scopes: readonly string[] };

/**
 * 1. Poison `register` so nothing — not our code, not a dependency, not injected script — can
 *    install one. Done synchronously at boot, before any other module runs.
 */
function poisonRegistration(): void {
  if (typeof ServiceWorkerContainer === 'undefined') return;
  const reject = (): Promise<never> =>
    Promise.reject(
      new Error(
        'MV_SERVICE_WORKER_FORBIDDEN: Method Vault registers no service worker. See src/security/no-service-worker.ts.',
      ),
    );
  try {
    Object.defineProperty(ServiceWorkerContainer.prototype, 'register', {
      value: reject,
      writable: false,
      configurable: false,
    });
  } catch {
    // A frozen prototype or a hostile environment. Nothing to do; step 3 still reports.
  }
}

/**
 * 2. Remove anything already installed and wipe Cache Storage.
 *
 * A registration can predate this build — a previous deploy, a proxy, a rogue script, or a
 * developer experiment. Finding one is a SECURITY EVENT, not a cleanup task, and the caller must
 * surface it rather than silently unregistering and moving on.
 */
async function removeExisting(): Promise<ServiceWorkerFinding> {
  if (!('serviceWorker' in navigator)) return { kind: 'unsupported' };

  const registrations = await navigator.serviceWorker.getRegistrations();
  if (registrations.length === 0) {
    await purgeCacheStorage();
    return { kind: 'clean' };
  }

  const scopes = registrations.map((registration) => registration.scope);
  const results = await Promise.all(registrations.map(async (r) => r.unregister()));
  await purgeCacheStorage();

  return results.every(Boolean)
    ? { kind: 'stale-registrations-removed', scopes }
    : { kind: 'removal-failed', scopes };
}

/**
 * Cache Storage is independent of service workers — any script can open a cache. Nothing in this
 * application uses it, so anything present is either a leftover or an intrusion. Emptying it at
 * boot keeps criterion 7's Cache Storage sweep meaningful.
 */
async function purgeCacheStorage(): Promise<void> {
  if (!('caches' in window)) return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.map(async (key) => caches.delete(key)));
  } catch {
    // Storage may be unavailable (private mode, quota). Not fatal.
  }
}

/**
 * 3. The assertion QA can call.
 *
 * Exported so the E2E suite can await it and assert `{ kind: 'clean' }` — criterion 27's
 * "no service worker is registered" then has a first-party check to pair with its external one.
 */
export async function assertNoServiceWorker(): Promise<ServiceWorkerFinding> {
  poisonRegistration();
  return removeExisting();
}
