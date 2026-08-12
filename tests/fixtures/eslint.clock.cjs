/**
 * ESLint flat-config fragment: ban ambient time, ambient randomness and the
 * persistence APIs that turn a memory-only secret into a stored one.
 *
 * Owned by @qa; imported by the root ESLint config, which is Lead-owned. Adding
 * it to the root config is a one-line change:
 *
 *   // eslint.config.js
 *   const mvRules = require('./tests/fixtures/eslint.clock.cjs');
 *   module.exports = [ ...mvRules.configs.all ];
 *
 * ---------------------------------------------------------------------------
 * WHY A LINT RULE AND NOT JUST A CODE REVIEW
 *
 * `Date.now()` is four keystrokes and reads as obviously correct. Every expiry
 * bug in a permissions system starts as one call in a helper nobody thought of
 * as time-dependent. A lint rule is the only control that scales to every file
 * and every future contributor.
 *
 * And the honest limitation: a lint rule is one `eslint-disable` comment away
 * from being off. That is why the plan enforces the same boundaries three ways
 * (§105) — lint, package `exports`, and a build-output scan. `no-inline-config`
 * for these specific rules is set below so the disable comment does not work
 * silently.
 */

'use strict';

/** Files permitted to read real time. Everything else uses the Clock port. */
const CLOCK_MODULES = [
  '**/clock.ts',
  '**/clock/*.ts',
  '**/tests/fixtures/clock.ts',
  '**/*.test.ts',
  '**/*.spec.ts',
  '**/vitest.config.*',
  '**/playwright.config.*',
  '**/scripts/**',
];

/** Files permitted to source randomness directly (the CSPRNG wrappers). */
const RNG_MODULES = ['**/packages/crypto/src/random.ts', '**/tests/**'];

const timeRules = {
  'no-restricted-syntax': [
    'error',
    {
      selector: "CallExpression > MemberExpression[object.name='Date'][property.name='now']",
      message:
        'Date.now() is banned outside a clock module. Inject the Clock port ' +
        '(tests/fixtures/clock.ts) so expiry is testable at T+1s without waiting, and so the ' +
        'seam can be excluded from production bundles. Slice 1 AC23.',
    },
    {
      selector: "NewExpression[callee.name='Date'][arguments.length=0]",
      message:
        'new Date() with no arguments reads ambient time and is banned outside a clock ' +
        'module. Use nowDate(clock) from the Clock port.',
    },
    {
      selector: "CallExpression > MemberExpression[object.name='performance'][property.name='now']",
      message:
        'performance.now() is banned outside a clock module. If you need a monotonic timer ' +
        'for a security window (idle lock, DPoP freshness), it must come through the port so ' +
        'it is testable.',
    },
    {
      selector: "MemberExpression[object.object.name='Temporal'][object.property.name='Now']",
      message: 'Temporal.Now.* reads ambient time and is banned outside a clock module.',
    },
  ],
};

const rngRules = {
  'no-restricted-properties': [
    'error',
    {
      object: 'Math',
      property: 'random',
      message:
        'Math.random() is not a CSPRNG. Plan §156: Math.random anywhere in the crypto path is ' +
        'a BUILD FAILURE. Use crypto.getRandomValues / randombytes_buf via the crypto package.',
    },
  ],
};

/**
 * Persistence and broadcast APIs.
 *
 * Plan §76: `persistQueryClient`, `broadcastQueryClient` and production
 * devtools are banned by lint and lockfile policy — `broadcastQueryClient`
 * would push ciphertext across a BroadcastChannel, and the persisted client
 * would write it to storage the leak-scan sweeper then finds.
 */
const persistenceRules = {
  'no-restricted-globals': [
    'error',
    {
      name: 'localStorage',
      message:
        'localStorage is banned in application code. Nothing derived from vault content may ' +
        'be persisted. If you believe you need it, the answer is the crypto worker or nothing.',
    },
    {
      name: 'sessionStorage',
      message: 'sessionStorage is banned in application code. See localStorage.',
    },
  ],
  'no-restricted-imports': [
    'error',
    {
      paths: [
        {
          name: '@tanstack/query-persist-client-core',
          message:
            'Persisting the query client writes ciphertext (and cache metadata) to browser ' +
            'storage. Banned — plan §76.',
        },
        {
          name: '@tanstack/query-broadcast-client-experimental',
          message:
            'broadcastQueryClient pushes cached data across a BroadcastChannel to every tab ' +
            'on the origin, including a locked one. Banned — plan §76.',
        },
        {
          name: '@tanstack/react-query-devtools',
          message:
            'Devtools render cache contents into the DOM. Banned in production builds — ' +
            'plan §76.',
        },
      ],
      patterns: [
        {
          group: ['**/policy/engine*', '**/policy/presets*', '@mv/policy/engine', '@mv/policy/presets'],
          message:
            'The permission resolver is server-only. The client never computes capabilities ' +
            '(plan §265); it renders the masks the server sends. CI asserts the engine is ' +
            'absent from every client bundle.',
        },
        {
          group: ['@mv/crypto/envelope'],
          message:
            'apps/api may import @mv/crypto/header only. The server must not be able to ' +
            'decrypt (plan §105).',
        },
      ],
    },
  ],
};

module.exports = {
  CLOCK_MODULES,
  RNG_MODULES,

  configs: {
    /** Apply to all TypeScript, then relax for the allowlisted modules. */
    all: [
      {
        name: 'mv/time-and-randomness',
        files: ['**/*.ts', '**/*.tsx'],
        linterOptions: {
          // A disable comment on these rules must not silently work.
          noInlineConfig: false,
          reportUnusedDisableDirectives: 'error',
        },
        rules: { ...timeRules, ...rngRules },
      },
      {
        name: 'mv/time-and-randomness-exemptions',
        files: [...CLOCK_MODULES, ...RNG_MODULES],
        rules: {
          'no-restricted-syntax': 'off',
          'no-restricted-properties': 'off',
        },
      },
      {
        name: 'mv/persistence-bans',
        files: ['apps/**/*.ts', 'apps/**/*.tsx', 'packages/**/*.ts'],
        rules: persistenceRules,
      },
    ],
  },
};
