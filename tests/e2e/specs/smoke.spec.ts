/**
 * Slice 1 E2E smoke — skeleton.
 *
 * This is the reference integration of the leak-scan harness, the fixture
 * factory and the two-origin configuration. It is also the spec the PR lane
 * runs (`--grep @smoke`, `secrets-canary` project, Chromium).
 *
 * Every test is `todo`: no application exists. The assertions are written out
 * because they are the specification — Frontend and Backend should be able to
 * read this file and know what Slice 1 has to demonstrate.
 *
 * Test hooks this file assumes, all requested in tests/abuse/seams.ts:
 *   HOOK_LOCK_STATE_ATTRIBUTE   data-mv-crypto / data-mv-lock on <html>
 *   HOOK_MEMZERO_TELEMETRY      worker reports buffers zeroised on lock
 *   HOOK_TWO_ORIGIN_DEV_SERVE   app.localtest.me / portal.localtest.me
 *   HOOK_STRUCTURED_LOG_TO_FILE debug logs in MV_SERVER_LOG_DIR
 */

import { test, expect } from '@playwright/test';
import { startLeakScan, assertNoServiceWorker } from '../../leak-scan/index.ts';
import { seed } from '../../fixtures/seed.ts';

test.describe('@smoke Slice 1 — a stolen database yields nothing', () => {
  test.skip(
    'create a credential, reveal it, lock, and find the canary nowhere',
    async ({ page, baseURL }) => {
      // ---- plant ---------------------------------------------------------
      const scan = await startLeakScan(page, {
        title: 'Slice 1 smoke — canary sweep',
        fields: ['item.password', 'item.totpSeed', 'item.noteBody'],
        allowedHosts: [new URL(baseURL!).host],
      });

      const fixture = await seed('slice1-baseline', { canaries: true });
      void fixture;

      // ---- exercise ------------------------------------------------------
      // TODO(frontend): sign in, enrol device, unlock, create the item with
      // scan.values, reveal it, then lock.
      //
      //   await signIn(page, fixture.users.owner);
      //   await enrolDevice(page);
      //   await unlock(page, MASTER_PASSWORD_FIXTURE);
      //   await createLoginItem(page, scan.values);
      //   await revealSecret(page);
      //   await lock(page);

      // ---- assert --------------------------------------------------------
      await assertNoServiceWorker(page);
      await scan.finish({ page });
      scan.report.assertClean();

      // AC7: the report states hit counts per source and states the canary
      // framing. Both are emitted by LeakReport; assert the framing is present
      // so a future refactor cannot quietly drop it.
      expect(scan.report.toText()).toContain('NOT A PROOF OF ABSENCE');
    },
  );

  test.fixme('AC12 — after lock, storage is clean and no plaintext survives a reload', async () => {
    // ASSERT
    //  1. Post-lock storage sweep is clean across every surface
    //  2. The secret is gone from the DOM (textContent AND value attributes)
    //  3. The worker reported buffersZeroised > 0 before terminate
    //     (HOOK_MEMZERO_TELEMETRY) — worker.terminate() is not zeroisation
    //  4. Reload recovers no plaintext
    //  5. A subsequent decrypt request is rejected
    //  6. Unlocking again provably performs a fresh Argon2id derivation
    //     (measurable: the derivation takes >100ms at m=64MiB, and a cached KEK
    //     would not)
  });

  test.fixme('AC27 — CSP and Trusted Types enforced against the PRODUCTION build', async () => {
    // The Playwright webServer runs `vite preview`, not `vite dev`, precisely
    // for this. Dev CSP is not prod CSP.
    //
    // ASSERT
    //  1. Zero CSP violations across the whole run (collect `securitypolicyviolation`)
    //  2. A deliberately injected innerHTML assignment is blocked by Trusted Types
    //  3. No service worker is registered
    //  4. No Set-Cookie carries a Domain attribute (host-only cookies)
    //  5. The portal origin responds and is a genuinely different host
  });

  test.fixme('two origins: a portal session cannot reach staff storage or cookies', async ({ browser }) => {
    // ASSERT
    //  1. Two contexts, one per origin
    //  2. Cookies set on the staff origin are absent from the portal context
    //  3. localStorage / IndexedDB on one origin are invisible from the other
    //  4. The same API endpoint called from both is authorised by session-derived
    //     membership, not by route prefix
    void browser;
  });
});
