/**
 * Playwright configuration — two projects, exactly as specified in
 * docs/11-integrated-plan.md §356.
 *
 * ---------------------------------------------------------------------------
 * THE ARTIFACT PROBLEM, AND WHY THERE ARE TWO PROJECTS
 *
 * CI artifacts are a leak channel. A Playwright **trace** is the worst offender
 * in the toolchain: it carries DOM snapshots *plus* network request and
 * response bodies *plus* console output, zipped into a file that CI uploads and
 * retains and that anyone with repository read access can download. A video
 * carries whatever was on screen. The HTML report inlines both.
 *
 * A single project running realistic fixtures with `trace: 'on-first-retry'` —
 * the default everyone copies — publishes credentials to the whole
 * organisation, permanently, from the artefact of a *passing-then-flaky* test.
 *
 * So:
 *
 *   secrets-realistic  Realistic fixtures. video OFF, screenshot OFF, trace OFF.
 *                      No artifacts exist, so none can leak. Debugging a
 *                      failure here means re-running it under secrets-canary,
 *                      NOT turning traces on.
 *
 *   secrets-canary     Every secret-bearing fixture is `CANARY-<uuid>`.
 *                      Artifacts fully ON — trace, video, screenshots. A
 *                      mandatory post-run scanner greps every artifact and
 *                      fails the build on any hit.
 *
 * The inversion is the point: artifacts stop being the leak and become the
 * detector. A canary in a trace is a finding you can act on rather than a
 * credential you must rotate.
 *
 * ---------------------------------------------------------------------------
 * TWO ORIGINS
 *
 * Plan §312 / R5: the client portal is a separate ORIGIN, not a route prefix.
 * Cookies are host-scoped and paths are not a boundary. Both origins are
 * configured here from the first commit, because retrofitting an origin split
 * after cookies exist is usually done wrong.
 *
 * `baseURL` is the staff app. `portalBaseURL` is exposed as a typed test option
 * so a test asks for it rather than reading an env var, and so the two-origin
 * fixture can open a second context against the portal without hard-coding a
 * host.
 *
 * ---------------------------------------------------------------------------
 * ENVIRONMENT
 *
 *   MV_STAFF_BASE_URL    default http://app.localtest.me:4173
 *   MV_PORTAL_BASE_URL   default http://portal.localtest.me:4174
 *   MV_E2E_PROJECT       run one project only (CI PR lane runs secrets-canary)
 *   MV_E2E_BROWSER       chromium | webkit
 *   MV_SERVER_LOG_DIR    where the API writes debug logs, for the leak scan
 *
 * `localtest.me` resolves to 127.0.0.1 with no hosts-file edit and gives two
 * genuinely different hosts, so host-scoped cookie behaviour is real rather
 * than simulated. Two ports on `localhost` would share an origin for cookie
 * purposes and would quietly invalidate every isolation assertion.
 */

import { defineConfig, devices } from '@playwright/test';

/** Typed options every test can consume via `test.use` / fixtures. */
export interface MvTestOptions {
  /** The client portal origin. Separate origin, not a route prefix. */
  readonly portalBaseURL: string;
  /** True in `secrets-canary`: fixtures must be CANARY-<uuid>. */
  readonly canaryMode: boolean;
  /** One-entry-per-origin allowlist for the leak-scan network recorder. */
  readonly leakScanAllowedHosts: readonly string[];
}

const STAFF_BASE_URL = process.env['MV_STAFF_BASE_URL'] ?? 'http://app.localtest.me:4173';
const PORTAL_BASE_URL = process.env['MV_PORTAL_BASE_URL'] ?? 'http://portal.localtest.me:4174';

const STAFF_HOST = new URL(STAFF_BASE_URL).host;
const PORTAL_HOST = new URL(PORTAL_BASE_URL).host;

const isCI = Boolean(process.env['CI']);
const onlyProject = process.env['MV_E2E_PROJECT'];
const browserName = (process.env['MV_E2E_BROWSER'] ?? 'chromium') as 'chromium' | 'webkit';

/**
 * Guard: refuse to run if somebody has set the usual "just turn traces on"
 * environment overrides. Those flags would apply to `secrets-realistic` too,
 * which is precisely the disclosure this configuration exists to prevent.
 */
for (const forbidden of ['PWTEST_TRACE', 'PW_TEST_TRACE', 'PLAYWRIGHT_FORCE_TRACING']) {
  if (process.env[forbidden]) {
    throw new Error(
      `${forbidden} is set. Forcing tracing on would apply it to the secrets-realistic ` +
        'project, whose fixtures are realistic and whose traces would carry DOM snapshots, ' +
        'network bodies and console output into an uploaded artifact. Re-run the failing ' +
        'test under the secrets-canary project instead.',
    );
  }
}

const browser = browserName === 'webkit' ? devices['Desktop Safari'] : devices['Desktop Chrome'];

export default defineConfig<MvTestOptions>({
  testDir: './specs',
  outputDir: '../../test-results',
  snapshotDir: './__snapshots__',

  // Determinism over speed. A flaky security test is a test people learn to
  // re-run, and a re-run is how a real isolation failure gets dismissed.
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  workers: isCI ? 2 : undefined,
  timeout: 60_000,
  expect: { timeout: 10_000 },

  reporter: isCI
    ? [
        ['list'],
        ['html', { open: 'never', outputFolder: '../../playwright-report' }],
        ['json', { outputFile: '../../test-results/results.json' }],
        ['github'],
      ]
    : [['list'], ['html', { open: 'never', outputFolder: '../../playwright-report' }]],

  /**
   * Mandatory post-run artifact scan. Runs after every project, including
   * after failures — which is when artifacts are richest and most likely to
   * hold something they should not.
   */
  globalTeardown: './canary-artifact-scan.ts',

  use: {
    baseURL: STAFF_BASE_URL,
    portalBaseURL: PORTAL_BASE_URL,
    canaryMode: false,
    leakScanAllowedHosts: [STAFF_HOST],

    // Never persist auth state to disk between runs. A storageState file is a
    // credential in the repository working tree, and this suite exercises
    // device-bound sessions where a replayed state is meaningless anyway.
    storageState: undefined,

    actionTimeout: 15_000,
    navigationTimeout: 30_000,

    // Deterministic rendering for the a11y and visual assertions.
    locale: 'en-AU',
    timezoneId: 'Australia/Sydney',
    colorScheme: 'light',
    viewport: { width: 1280, height: 900 },

    // Ignore no certificate errors. A test that tolerates a bad certificate is
    // a test that would not notice a MITM in the fixture environment.
    ignoreHTTPSErrors: false,

    // Permissions are granted per test, never globally. Clipboard access in
    // particular must be explicit: a suite with ambient clipboard permission
    // cannot tell whether the product asked for it.
    permissions: [],
  },

  projects: [
    // -----------------------------------------------------------------------
    // secrets-realistic — realistic fixtures, NO artifacts.
    //
    // video, screenshot and trace are all 'off'. Do not change these. If a
    // test here fails and you need to see why, re-run it under secrets-canary.
    // -----------------------------------------------------------------------
    {
      name: 'secrets-realistic',
      use: {
        ...browser,
        baseURL: STAFF_BASE_URL,
        portalBaseURL: PORTAL_BASE_URL,
        canaryMode: false,
        leakScanAllowedHosts: [STAFF_HOST, PORTAL_HOST],

        video: 'off',
        screenshot: 'off',
        trace: 'off',
      },
    },

    // -----------------------------------------------------------------------
    // secrets-canary — CANARY-<uuid> fixtures, artifacts fully ON.
    //
    // Safe precisely because nothing here is a real secret, and because
    // ./canary-artifact-scan.ts fails the build if any canary reaches an
    // artifact. Do not run this project with realistic fixtures.
    // -----------------------------------------------------------------------
    {
      name: 'secrets-canary',
      use: {
        ...browser,
        baseURL: STAFF_BASE_URL,
        portalBaseURL: PORTAL_BASE_URL,
        canaryMode: true,
        leakScanAllowedHosts: [STAFF_HOST, PORTAL_HOST],

        video: 'on',
        screenshot: 'on',
        trace: 'on',
      },
    },
  ].filter((p) => !onlyProject || p.name === onlyProject),

  /**
   * Two servers, two origins, started from the PRODUCTION build.
   *
   * `vite preview`, not `vite dev`. Slice 1 acceptance criterion 27 requires
   * CSP and Trusted Types to be asserted against the production build, and the
   * plan is blunt about why: "dev CSP is not prod CSP; testing dev is pure
   * false confidence." The dev server injects inline scripts, disables the
   * hash-based CSP and serves unminified modules — so a dev-server E2E proves
   * nothing about what ships.
   */
  webServer: [
    {
      command: 'npm run preview --workspace apps/method-web',
      url: STAFF_BASE_URL,
      reuseExistingServer: !isCI,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        MV_SERVER_LOG_DIR: process.env['MV_SERVER_LOG_DIR'] ?? 'test-results/server-logs',
        MV_LOG_LEVEL: 'debug',
      },
    },
    {
      command: 'npm run preview --workspace apps/portal',
      url: PORTAL_BASE_URL,
      reuseExistingServer: !isCI,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        MV_SERVER_LOG_DIR: process.env['MV_SERVER_LOG_DIR'] ?? 'test-results/server-logs',
        MV_LOG_LEVEL: 'debug',
      },
    },
  ],
});
