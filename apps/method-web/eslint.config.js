// @ts-check
/**
 * Method Vault staff SPA — ESLint flat config.
 *
 * The rules in the "SECURITY BANS" block are not style. Each one closes a route by which a
 * plaintext secret could reach durable storage, a URL, a log, a third party or an eval sink.
 * They are cheap to bypass with `eslint-disable`, which is exactly why plan §3 pairs every
 * important one with a second, non-lint enforcement (bundle scan, CSP, package `exports`, or a
 * runtime tripwire in src/security/). Treat a disable comment on any of them as a security
 * change requiring CODEOWNERS review, not a lint waiver.
 */
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import globals from 'globals';

/**
 * The ONLY module permitted to touch a browser persistence API. It stores one non-secret UI
 * preference behind a value allowlist. Nothing else in the app may reference localStorage,
 * sessionStorage, indexedDB or caches at all.
 */
const PERSISTENCE_ALLOWLIST = ['src/platform/persistence-allowlist.ts'];

/** The only module permitted to read the wall clock (plan §10: injectable Clock port). */
const CLOCK_ALLOWLIST = ['src/lib/clock.ts'];

/** The only module permitted to touch the clipboard. */
const CLIPBOARD_ALLOWLIST = ['src/secret-ui/CopyButton.tsx'];

/** The only modules permitted to reference the service-worker API — to disable it. */
const SERVICE_WORKER_ALLOWLIST = ['src/security/no-service-worker.ts'];

/** The only modules permitted to import the Secret boundary type. */
const SECRET_IMPORT_ALLOWLIST = [
  'src/secret-boundary/**',
  'src/secret-ui/**',
  'src/crypto-adapter/**',
  'src/data/fixtures.ts',
];

const BANNED_PACKAGES = [
  {
    name: '@tanstack/react-query-persist-client',
    message:
      'BANNED (plan §3). Persisting the query cache writes server responses to localStorage or IndexedDB. Even ciphertext-only caching is a disk-forensics oracle (decision D4 is still open) and it survives lock.',
  },
  {
    name: '@tanstack/query-persist-client-core',
    message: 'BANNED (plan §3). See @tanstack/react-query-persist-client.',
  },
  {
    name: '@tanstack/query-sync-storage-persister',
    message: 'BANNED (plan §3). See @tanstack/react-query-persist-client.',
  },
  {
    name: '@tanstack/query-broadcast-client-experimental',
    message:
      'BANNED (plan §3). broadcastQueryClient pushes cache contents across a BroadcastChannel to every tab, including tabs that are locked. BroadcastChannel in this app may only move tabs TOWARD locked (plan §8).',
  },
  {
    name: '@tanstack/react-query-devtools',
    message:
      'BANNED in production (plan §3). Devtools renders cache contents into the DOM. If you need it locally, add it behind a dev-only dynamic import and a build-time assertion that it is absent from dist/.',
  },
  {
    name: '@tanstack/router-devtools',
    message: 'BANNED in production (plan §3). Renders route state, including search params, into the DOM.',
  },
  {
    name: '@mv/policy/engine',
    message:
      'BANNED in every client bundle (plan §3, §6). The client NEVER computes capabilities; it renders the server resolver’s masks. CI asserts this module is absent from the build output.',
  },
  {
    name: '@mv/policy/presets',
    message: 'BANNED in every client bundle (plan §3, §6). Presets are server-side constants.',
  },
];

const CSSINJS_PACKAGES = [
  '@emotion/react',
  '@emotion/styled',
  'styled-components',
  '@stitches/react',
  'goober',
  'jss',
].map((name) => ({
  name,
  message:
    'BANNED. CSS-in-JS injects <style> at runtime and forces style-src \'unsafe-inline\', which is the single directive holding back injected-stylesheet attacks. Styling is Tailwind + Radix precisely so style-src \'self\' can hold (plan §3).',
}));

const TELEMETRY_PACKAGES = [
  '@sentry/react',
  '@sentry/browser',
  '@sentry/core',
  'bugsnag-js',
  '@bugsnag/js',
  'logrocket',
  'posthog-js',
  'mixpanel-browser',
  '@datadog/browser-rum',
  '@datadog/browser-logs',
  'react-ga4',
].map((name) => ({
  name,
  message:
    'BANNED. No third-party error reporting and no analytics in the MVP, by decision. Error reporters serialise thrown objects, component stacks and surrounding locals — the most reliable way ever invented to ship a password to a vendor. See src/components/ErrorBoundary.tsx for the scrubbing replacement.',
}));

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**'] },

  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,

  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
      globals: { ...globals.browser },
    },
    plugins: {
      'react-hooks': reactHooks,
      'jsx-a11y': jsxA11y,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.strict.rules,

      // ---------------------------------------------------------------------------------
      // SECURITY BANS
      // ---------------------------------------------------------------------------------

      'no-restricted-imports': [
        'error',
        { paths: [...BANNED_PACKAGES, ...CSSINJS_PACKAGES, ...TELEMETRY_PACKAGES] },
      ],

      'no-restricted-globals': [
        'error',
        {
          name: 'localStorage',
          message:
            'Persistence API. Allowed only in src/platform/persistence-allowlist.ts (docs/07, CLAUDE.md).',
        },
        {
          name: 'sessionStorage',
          message: 'Persistence API. Allowed only in src/platform/persistence-allowlist.ts.',
        },
        {
          name: 'indexedDB',
          message:
            'Persistence API. Allowed only in src/platform/persistence-allowlist.ts. The device keypair lives in IndexedDB but is created and read by @mv/crypto, never by UI code.',
        },
        {
          name: 'caches',
          message: 'Cache Storage is a persistence API and a canary-scan target. Not allowed in UI code.',
        },
        {
          name: 'name',
          message:
            'window.name survives navigation and cross-origin redirects. It is a storage channel. Use an explicit variable.',
        },
      ],

      'no-restricted-syntax': [
        'error',
        // --- persistence, reachable via window.* or globalThis.* ---
        {
          selector:
            "MemberExpression[property.name=/^(localStorage|sessionStorage|indexedDB|caches)$/]",
          message:
            'Persistence API. Allowed only in src/platform/persistence-allowlist.ts (docs/07 forbids plaintext secrets in localStorage, sessionStorage, IndexedDB and service-worker caches).',
        },
        {
          selector: "CallExpression[callee.property.name='setItem']",
          message: 'Web Storage write. Allowed only in src/platform/persistence-allowlist.ts.',
        },
        {
          selector: "CallExpression[callee.property.name='openDatabase']",
          message: 'WebSQL is a persistence API and is banned.',
        },

        // --- service worker ---
        {
          selector: "MemberExpression[property.name='serviceWorker']",
          message:
            'No service worker is registered by this application, ever. A service worker is a persistent same-origin cache that outlives the lock state machine. Allowed only in src/security/no-service-worker.ts, which exists to disable it.',
        },

        // --- eval-family / Trusted Types sinks ---
        {
          selector: "CallExpression[callee.name='eval']",
          message: "Blocked by CSP script-src 'self' and by require-trusted-types-for 'script'. Remove it.",
        },
        {
          selector: "NewExpression[callee.name='Function']",
          message: 'new Function is eval. Blocked by CSP. Remove it.',
        },
        {
          selector: "MemberExpression[property.name='innerHTML']",
          message:
            "Trusted Types sink. src/security/trusted-types.ts installs a `default` policy that rejects every string, so this throws at runtime; the lint rule is here so you find out at commit time instead.",
        },
        {
          selector: "MemberExpression[property.name='outerHTML'][parent.type='AssignmentExpression']",
          message: 'Trusted Types sink. See innerHTML.',
        },
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message:
            'Trusted Types sink and an XSS primitive. There is no content in this product that needs raw HTML rendering.',
        },
        {
          selector: "CallExpression[callee.property.name='insertAdjacentHTML']",
          message: 'Trusted Types sink. See innerHTML.',
        },
        {
          selector: "CallExpression[callee.property.name='write'][callee.object.name='document']",
          message: 'document.write is a script sink. Remove it.',
        },

        // --- randomness (plan §5.1: Math.random anywhere in the crypto path is a build failure) ---
        {
          selector: "MemberExpression[object.name='Math'][property.name='random']",
          message:
            'Math.random is not a CSPRNG. Use crypto.getRandomValues via src/lib/ids.ts. Plan §5.1 makes this a build failure in the crypto path; it is banned app-wide so nothing can drift into that path later.',
        },

        // --- injectable clock (plan §10) ---
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message:
            'Use the injectable Clock port (src/lib/clock.ts). Plan §10 requires this from the first commit so that expiry, idle timeout and grant windows are testable at T+1s without real waiting.',
        },
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Use the injectable Clock port (src/lib/clock.ts). See Date.now().',
        },

        // --- secrets must not become strings that leave the boundary ---
        {
          selector: "CallExpression[callee.name='structuredClone']",
          message:
            'structuredClone silently copies own enumerable properties and would smuggle a value across a postMessage or state boundary. The Secret type deliberately makes it throw; do not call it on application data.',
        },
        {
          selector: "CallExpression[callee.object.name='JSON'][callee.property.name='stringify'][arguments.0.name=/[Ss]ecret/]",
          message: 'Do not serialise anything named like a secret. Secret#toJSON throws by design.',
        },

        // --- URLs (the "no secrets in URLs" chokepoint) ---
        {
          selector: "CallExpression[callee.property.name=/^(pushState|replaceState)$/]",
          message:
            'Navigate through TanStack Router so validated search params and the dev entropy guard both run. Direct History API calls bypass the "no secrets in URLs" chokepoint (plan §8).',
        },

        // --- misc ---
        {
          selector: "CallExpression[callee.object.name='console'][callee.property.name=/^(log|debug|info|dir|table|trace)$/]",
          message:
            'Console output is captured by extensions, devtools recordings and Playwright traces (plan §10 names traces as the worst artefact offender). If you need diagnostics, emit a code and a correlation id through src/components/ErrorBoundary.tsx.',
        },
      ],

      'no-restricted-properties': [
        'error',
        {
          object: 'navigator',
          property: 'clipboard',
          message:
            'Clipboard access is centralised in src/secret-ui/CopyButton.tsx so that every copy is capability-gated, step-up-gated, audited as an exposure_event, and labelled best-effort.',
        },
        {
          object: 'navigator',
          property: 'sendBeacon',
          message: 'No telemetry transport exists in this application.',
        },
        {
          object: 'window',
          property: 'open',
          message:
            'Use src/lib/launch-site.ts, which sets noopener/noreferrer and records the exposure. A bare window.open leaks an opener handle into an unlocked tab.',
        },
      ],

      // ---------------------------------------------------------------------------------
      // TYPE SAFETY THAT MATTERS HERE
      // ---------------------------------------------------------------------------------
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'separate-type-imports' }],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        // A Secret interpolated into a template literal must be a type error before it is a
        // runtime throw. Allowing only string/number keeps that true.
        { allowNumber: true, allowBoolean: false, allowAny: false, allowNullish: false, allowRegExp: false },
      ],

      // ---------------------------------------------------------------------------------
      // ACCESSIBILITY (WCAG 2.2 AA is a merge gate — plan §8)
      // ---------------------------------------------------------------------------------
      'jsx-a11y/no-autofocus': ['error', { ignoreNonDOM: true }],
      'jsx-a11y/media-has-caption': 'off',
    },
  },

  // -------------------------------------------------------------------------------------
  // ALLOWLISTED MODULES — each is narrow, reviewed, and the reason is written down.
  // -------------------------------------------------------------------------------------
  {
    files: PERSISTENCE_ALLOWLIST,
    rules: { 'no-restricted-globals': 'off', 'no-restricted-syntax': 'off' },
  },
  {
    files: CLOCK_ALLOWLIST,
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    files: CLIPBOARD_ALLOWLIST,
    rules: { 'no-restricted-properties': 'off' },
  },
  {
    files: SERVICE_WORKER_ALLOWLIST,
    rules: { 'no-restricted-syntax': 'off', 'no-restricted-globals': 'off' },
  },
  {
    // src/security/* installs the runtime tripwires and must be able to name the sinks it poisons.
    files: ['src/security/**'],
    rules: { 'no-restricted-syntax': 'off', 'no-restricted-properties': 'off' },
  },
  {
    // src/lib/launch-site.ts is the single audited caller of window.open.
    files: ['src/lib/launch-site.ts'],
    rules: { 'no-restricted-properties': 'off' },
  },

  // -------------------------------------------------------------------------------------
  // THE Secret BOUNDARY — a nominal type that must not spread.
  //
  // Everything outside the allowlist below is forbidden from importing it. That is what stops
  // a Secret from being handed to useState, a TanStack Query cache entry, a router loader
  // return value, a search param or a Zustand store, which is plan R13's stronger restatement:
  // "secret material must never enter UI state", not "clear it on lock".
  // -------------------------------------------------------------------------------------
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: SECRET_IMPORT_ALLOWLIST,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...BANNED_PACKAGES, ...CSSINJS_PACKAGES, ...TELEMETRY_PACKAGES],
          patterns: [
            {
              group: ['**/secret-boundary', '**/secret-boundary/*', '@/secret-boundary', '@/secret-boundary/*'],
              message:
                'The Secret type may only be imported by src/secret-boundary/**, src/secret-ui/**, src/crypto-adapter/** and the static fixtures. If you need one somewhere else, you are about to put plaintext into application state — read plan §8 and R13 first, then extend SECRET_IMPORT_ALLOWLIST in a PR that touches nothing else.',
            },
          ],
        },
      ],
    },
  },

  // -------------------------------------------------------------------------------------
  // ROUTES — the "no secrets in URLs" chokepoint.
  // -------------------------------------------------------------------------------------
  {
    files: ['src/routes/**/*.{ts,tsx}', 'src/app/router.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "Property[key.name='validateSearch'][value.type!='CallExpression']",
          message:
            'Every route with search params must declare validateSearch via safeSearch() from src/app/search-params.ts. safeSearch is the single place where the schema is parsed AND the high-entropy assertion runs.',
        },
        {
          selector: "MemberExpression[property.name='innerHTML']",
          message: 'Trusted Types sink.',
        },
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: 'Use src/lib/clock.ts.',
        },
      ],
    },
  },

  // Workers run without a DOM.
  {
    files: ['src/**/*.worker.ts'],
    languageOptions: { globals: { ...globals.worker } },
  },

  {
    files: ['*.js', '*.mjs', 'scripts/**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: { globals: { ...globals.node } },
  },
);
