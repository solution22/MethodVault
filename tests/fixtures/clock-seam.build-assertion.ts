/**
 * Build-output assertions.
 *
 * Slice 1 acceptance criterion 23, second half: **"the clock seam is absent
 * from the production bundle."** Plan §362 states the general form — the Clock
 * port must have "compile-time exclusion from production bundles".
 *
 * ---------------------------------------------------------------------------
 * WHY A BUNDLE SCAN AND NOT A LINT RULE
 *
 * A lint rule grades source. A bundle scan grades what ships. Those differ
 * whenever a tree-shake fails, a barrel file re-exports more than intended, a
 * dynamic import defeats dead-code elimination, or a dependency pulls a test
 * utility into the graph. Plan §105 requires three-way enforcement of the
 * module boundaries for exactly this reason: "a lint rule alone is one
 * `eslint-disable` away".
 *
 * The stakes for the clock specifically: a production build containing a way to
 * set the current time contains a way to un-expire a revoked grant, a consumed
 * step-up token, an expired elevated session or a removed device.
 *
 * ---------------------------------------------------------------------------
 * HOW TO RUN
 *
 * Wired to `npm run test:bundle-scan`, invoked by the `build-sbom` job in
 * .github/workflows/pr.yml as gate `bundle-scan`. It runs AFTER a production
 * build and reads the emitted files; it never reads source.
 *
 * This module exports the assertions as functions so they can be driven by
 * Vitest, and provides `runAllBundleAssertions()` for the CLI path.
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import { join, extname, relative } from 'node:path';

export interface BundleTarget {
  /** Human name used in failure messages, e.g. 'apps/method-web'. */
  readonly name: string;
  /** Directory holding the production build output. */
  readonly dir: string;
  /** 'browser' or 'server' — some rules apply to only one. */
  readonly kind: 'browser' | 'server';
}

/**
 * Default targets. Paths are the plan's layout (§88-103). A target whose
 * directory is missing is a FAILURE, not a skip: the commonest way this
 * assertion stops protecting anything is the build output moving.
 */
export const DEFAULT_TARGETS: BundleTarget[] = [
  { name: 'apps/method-web', dir: 'apps/method-web/dist', kind: 'browser' },
  { name: 'apps/portal', dir: 'apps/portal/dist', kind: 'browser' },
  { name: 'apps/api', dir: 'apps/api/dist', kind: 'server' },
];

export interface BannedPattern {
  readonly id: string;
  readonly pattern: RegExp;
  readonly appliesTo: readonly BundleTarget['kind'][];
  readonly why: string;
}

/**
 * What must not appear in a production bundle.
 *
 * These match identifier text, so they survive minification only where the
 * identifier is exported or appears in a string. That is a real limitation:
 * a minifier can rename `TestClock` to `t`. The mitigation is that the seam is
 * excluded at COMPILE time (the test double lives in `tests/`, which is not in
 * any app's module graph), and this scan is the tripwire that catches the day
 * somebody imports it. Where a pattern must survive minification, it is matched
 * against a string literal that a minifier preserves — see `MV_TEST_CLOCK`.
 */
export const BANNED_PATTERNS: BannedPattern[] = [
  {
    id: 'test-clock-class',
    pattern: /\bTestClock\b/,
    appliesTo: ['browser', 'server'],
    why:
      'The TestClock double is in the production bundle. Anything that can set the current ' +
      'time can un-expire a revoked grant, a consumed step-up token or a removed device. ' +
      'Slice 1 AC23.',
  },
  {
    id: 'test-clock-env-hook',
    pattern: /MV_TEST_CLOCK|__mvSetClock|__MV_CLOCK__/,
    appliesTo: ['browser', 'server'],
    why:
      'A runtime hook for overriding the clock is present. The clock seam must be a ' +
      'compile-time boundary, not an environment variable an operator or an attacker with ' +
      'config access can set.',
  },
  {
    id: 'assert-expires-at',
    pattern: /assertExpiresAt|advanceMinutes|advanceHours/,
    appliesTo: ['browser', 'server'],
    why: 'Clock test helpers are in the production bundle — the tests/ tree is reachable from the app module graph.',
  },
  {
    id: 'policy-engine-in-client',
    pattern: /@mv\/policy\/(engine|presets)|resolveEffectiveCapabilities|CAPABILITY_CEILINGS/,
    appliesTo: ['browser'],
    why:
      'The permission resolver is server-only (plan §265). The client never computes ' +
      'capabilities; it renders the masks the server sends. A client-side resolver is a ' +
      'second source of truth and, worse, publishes the ceiling table to every user.',
  },
  {
    id: 'crypto-envelope-in-api',
    pattern: /@mv\/crypto\/envelope|decryptEnvelope|unwrapVaultKey/,
    appliesTo: ['server'],
    why:
      'apps/api may import @mv/crypto/header only (plan §105). The server must not contain ' +
      'code capable of decrypting an envelope — that is the whole boundary.',
  },
  {
    id: 'math-random',
    pattern: /Math\.random\s*\(/,
    appliesTo: ['browser'],
    why:
      'Math.random() is in a client bundle. Plan §156: Math.random anywhere in the crypto ' +
      'path is a build failure. If this is a third-party dependency in a non-crypto path, ' +
      'record the exemption with the file and the reason — do not delete the rule.',
  },
  {
    id: 'fault-injection-seams',
    pattern: /MV_FAULT_|__mvFaultInject|FAULT_AUDIT_INSERT_FAIL|FAULT_KMS_UNAVAILABLE/,
    appliesTo: ['browser', 'server'],
    why:
      'A fault-injection seam is in the production build. Plan §362 requires these behind a ' +
      'build flag WITH a CI check that it is off in production. An attacker who can make the ' +
      'audit insert fail can perform privileged operations unrecorded.',
  },
  {
    id: 'test-hooks',
    pattern: /__mvTestHooks|window\.__mv(Test|Debug)/,
    appliesTo: ['browser'],
    why: 'A test hook is exposed on the production window object.',
  },
  {
    id: 'source-map-with-sources-content',
    pattern: /"sourcesContent"\s*:/,
    appliesTo: ['browser'],
    why:
      'A source map with inlined original source is being shipped. That publishes the entire ' +
      'client source, including comments describing the crypto and the exact structure of ' +
      'the unlock path. Upload source maps to the error reporter; do not serve them.',
  },
];

const SCANNABLE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.html', '.json', '.map', '.css', '.txt']);

export interface BundleViolation {
  readonly target: string;
  readonly patternId: string;
  readonly file: string;
  readonly why: string;
  readonly sample: string;
}

export async function scanBundle(target: BundleTarget): Promise<BundleViolation[]> {
  const violations: BundleViolation[] = [];

  try {
    const info = await stat(target.dir);
    if (!info.isDirectory()) throw new Error('not a directory');
  } catch {
    throw new Error(
      `Bundle scan target "${target.name}" has no build output at ${target.dir}. ` +
        'A missing target is a failure, not a skip — the commonest way this assertion stops ' +
        'protecting anything is the output path moving and the scan quietly finding nothing.',
    );
  }

  const files = await walk(target.dir);
  if (files.length === 0) {
    throw new Error(`Bundle scan target "${target.name}": ${target.dir} contains no scannable files.`);
  }

  const applicable = BANNED_PATTERNS.filter((p) => p.appliesTo.includes(target.kind));

  for (const file of files) {
    const content = await readFile(file, 'utf8');
    for (const banned of applicable) {
      const match = banned.pattern.exec(content);
      if (!match) continue;
      const index = match.index;
      violations.push({
        target: target.name,
        patternId: banned.id,
        file: relative(process.cwd(), file),
        why: banned.why,
        sample: content.slice(Math.max(0, index - 60), index + 60).replace(/\s+/g, ' '),
      });
    }
  }

  return violations;
}

export async function runAllBundleAssertions(
  targets: readonly BundleTarget[] = DEFAULT_TARGETS,
): Promise<BundleViolation[]> {
  const all: BundleViolation[] = [];
  for (const target of targets) {
    all.push(...(await scanBundle(target)));
  }
  return all;
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (entry.isFile() && SCANNABLE_EXTENSIONS.has(extname(entry.name))) out.push(full);
  }
  return out;
}

export function formatViolations(violations: readonly BundleViolation[]): string {
  if (violations.length === 0) return 'Bundle assertions: PASS';
  const lines = [`Bundle assertions: FAIL — ${violations.length} violation(s)`, ''];
  for (const v of violations) {
    lines.push(`  [${v.patternId}] ${v.target} :: ${v.file}`);
    lines.push(`      ${v.why}`);
    lines.push(`      near: …${v.sample}…`);
    lines.push('');
  }
  lines.push(
    'Honest limitation: these patterns match identifier and string text, which a minifier ' +
      'can rename. The primary control is compile-time exclusion — the test doubles live in ' +
      'tests/, outside every app module graph. This scan is the tripwire for the day that ' +
      'stops being true.',
  );
  return lines.join('\n');
}

/** CLI entry point: `node --experimental-strip-types clock-seam.build-assertion.ts` */
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/^.*[/\\]/, ''))) {
  runAllBundleAssertions()
    .then((violations) => {
      console.log(formatViolations(violations));
      if (violations.length > 0) process.exit(1);
    })
    .catch((err: unknown) => {
      console.error(`Bundle assertions: FAIL — ${String(err)}`);
      process.exit(1);
    });
}
