/**
 * Boot-time security installation. Called from src/main.tsx BEFORE React renders.
 *
 * Order matters. Trusted Types must claim the `default` policy before any other code can, and
 * the service-worker registration API must be poisoned before any module could call it.
 */
import { monotonic } from '@/lib/clock';
import { assertSecretBoundaryHolds } from '@/secret-boundary';
import { installUrlEntropyGuard } from './entropy-guard';
import { assertNoServiceWorker } from './no-service-worker';
import type { ServiceWorkerFinding } from './no-service-worker';
import { installTrustedTypesPolicy } from './trusted-types';

export interface BootSecurityReport {
  readonly serviceWorker: ServiceWorkerFinding;
  /** Empty means the Secret boundary is intact. Non-empty in dev is a hard stop. */
  readonly secretBoundaryFailures: readonly string[];
  readonly trustedTypesInstalled: boolean;
  readonly entropyGuardInstalled: boolean;
}

export function installSynchronousSecurity(): Omit<BootSecurityReport, 'serviceWorker'> {
  installTrustedTypesPolicy(monotonic);
  installUrlEntropyGuard();

  const secretBoundaryFailures = __MV_DEV__ ? assertSecretBoundaryHolds() : [];
  if (__MV_DEV__ && secretBoundaryFailures.length > 0) {
    // Refuse to start. A broken Secret boundary means every other control in the UI layer is
    // resting on an assumption that is no longer true, and shipping past it in dev is how it
    // reaches a release.
    throw new Error(
      `MV_SECRET_BOUNDARY_BROKEN: ${String(secretBoundaryFailures.length)} invariant(s) failed:\n` +
        secretBoundaryFailures.map((failure) => `  - ${failure}`).join('\n'),
    );
  }

  return {
    secretBoundaryFailures,
    trustedTypesInstalled: 'trustedTypes' in window,
    entropyGuardInstalled: __MV_DEV__,
  };
}

/**
 * The async half. Awaited but non-blocking for render: a stale service worker is a security
 * event to report, not a reason to leave the user staring at a blank page.
 */
export async function installAsynchronousSecurity(): Promise<ServiceWorkerFinding> {
  return assertNoServiceWorker();
}
