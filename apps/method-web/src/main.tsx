/**
 * Application entry point.
 *
 * ORDER MATTERS AND IS NOT NEGOTIABLE:
 *   1. Security installation, SYNCHRONOUSLY, before anything else imports or runs. Trusted Types
 *      must claim the `default` policy before any other code can, and the service-worker
 *      registration API must be poisoned before any module could call it.
 *   2. Global error scrubbing, so a failure during startup does not print a stack.
 *   3. React.
 *
 * Provider nesting, outermost first:
 *   ErrorBoundary        catches a failure in any provider below it
 *   LiveRegionProvider   must exist in the a11y tree BEFORE anything announces into it
 *   LockProvider         must outlive every navigation; owns the idle worker and the channel
 *   QueryClientProvider  ciphertext-only cache, cleared on lock
 *   RouterProvider
 *
 * LockProvider sits ABOVE the router deliberately — see the note on RootLayout in app/router.tsx.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';

import './styles/index.css';

import { installSynchronousSecurity, installAsynchronousSecurity } from '@/security/install';
import { installGlobalErrorScrubbing, ErrorBoundary } from '@/components/ErrorBoundary';
import { LiveRegionProvider } from '@/a11y/LiveRegion';
import { LockProvider } from '@/lock/LockProvider';
import { getLockStateMirror } from '@/lock/lock-state-ref';
import { createQueryClient } from '@/app/query-client';
import { createAppRouter } from '@/app/router';

// 1 & 2 — before React.
installSynchronousSecurity();
installGlobalErrorScrubbing();

/*
 * The service-worker sweep is async and must not block first paint. A stale registration is a
 * security event to REPORT, not a reason to leave the user staring at a blank page — and there is
 * nothing sensitive on screen until they unlock anyway.
 */
void installAsynchronousSecurity().then((finding) => {
  if (finding.kind === 'stale-registrations-removed' || finding.kind === 'removal-failed') {
    console.error(
      `[mv] MV_STALE_SERVICE_WORKER ${finding.kind} count=${String(finding.scopes.length)} — ` +
        'this application registers none. Investigate how one was installed on this origin.',
    );
  }
});

const queryClient = createQueryClient();
const router = createAppRouter(getLockStateMirror);

const container = document.getElementById('root');
if (container === null) throw new Error('MV_BOOT_FAILED: #root is missing from index.html');

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <LiveRegionProvider>
        <LockProvider>
          <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
          </QueryClientProvider>
        </LockProvider>
      </LiveRegionProvider>
    </ErrorBoundary>
  </StrictMode>,
);
