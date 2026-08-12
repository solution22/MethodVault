/**
 * The TanStack Query client.
 *
 * PLAN §3: "Server cache: TanStack Query, CIPHERTEXT ONLY; persistQueryClient /
 * broadcastQueryClient / prod Devtools banned by lint + lockfile policy. broadcastQueryClient
 * would push ciphertext across a BroadcastChannel."
 *
 * Three controls, none of which is sufficient alone:
 *   1. The bans are in eslint.config.js and must also be a lockfile-policy check, since a
 *      transitive dependency could pull the persist packages in.
 *   2. No persister is configured here, so the cache is memory-only and dies with the tab.
 *   3. A dev-mode cache scanner (below) throws if a `Secret` ever reaches a cache entry, because
 *      the whole point of a memory-only ciphertext cache is defeated the moment plaintext enters
 *      it.
 *
 * The cache is also CLEARED ON LOCK. Not because ciphertext is dangerous — it is not, that is the
 * entire premise — but because a stale cache after an org switch or a revocation would let the UI
 * render rows the user is no longer entitled to see, and "the UI showed me something after my
 * access was removed" is a finding regardless of whether the bytes were readable.
 */
import { QueryClient } from '@tanstack/react-query';
import { Secret } from '@/secret-boundary';

export function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        // No automatic background refetch of ciphertext the user may no longer be entitled to.
        // Freshness comes from the MV-Access-Generation header and the SSE stream (plan §9), not
        // from polling.
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        staleTime: 30_000,
        // Short. A locked tab should not be holding a 5-minute garbage-collection window over
        // responses it can no longer decrypt.
        gcTime: 2 * 60_000,
        retry: (failureCount, error) => {
          // Never retry an authorisation or step-up failure — retrying a 401 STEP_UP_REQUIRED
          // just burns the server-side reveal budget (plan §9).
          const status = (error as { status?: number } | null)?.status;
          if (status === 401 || status === 403 || status === 404) return false;
          return failureCount < 2;
        },
      },
      mutations: { retry: false },
    },
  });

  if (__MV_DEV__) installSecretLeakScanner(client);

  return client;
}

/**
 * Dev tripwire: refuse to hold a Secret in the query cache.
 *
 * The ESLint import allowlist already stops `Secret` being imported into a component that could
 * put one here. This catches the case the lint rule cannot see: a Secret produced inside an
 * allowlisted module and returned through a query function.
 */
function installSecretLeakScanner(client: QueryClient): void {
  const containsSecret = (value: unknown, depth = 0): boolean => {
    if (depth > 5 || value === null || typeof value !== 'object') return false;
    if (value instanceof Secret) return true;
    if (Array.isArray(value)) return value.some((entry) => containsSecret(entry, depth + 1));
    return Object.values(value).some((entry) => containsSecret(entry, depth + 1));
  };

  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated') return;
    if (containsSecret(event.query.state.data)) {
      throw new Error(
        '[mv/query-cache] A Secret reached the TanStack Query cache. The cache holds CIPHERTEXT ' +
          'ONLY (plan §3). Decrypt at the point of render and let the Secret die with the ' +
          'component. Query key withheld.',
      );
    }
  });
}

/**
 * Called on every lock transition. See the header note on why a ciphertext cache is still cleared.
 */
export function clearCacheOnLock(client: QueryClient): void {
  client.cancelQueries().catch(() => undefined);
  client.clear();
}
