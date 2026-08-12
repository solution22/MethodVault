#!/usr/bin/env node
/**
 * check-coverage.mjs — enforce the per-area coverage thresholds from
 * docs/11-integrated-plan.md §10:
 *
 *   >= 90% on crypto and authz
 *   >= 70% everywhere else
 *
 * Vitest's own `thresholds` config can express global and per-glob numbers, but
 * it is configured inside a workspace this role does not own, and a threshold
 * that lives next to the code it grades is one line away from being lowered in
 * the same PR that breaks it. This check reads the emitted coverage summary and
 * is owned by @qa.
 *
 * It deliberately fails when:
 *   - the summary file is missing (a suite that did not run is not a pass),
 *   - the summary contains zero files (an empty run is not a pass),
 *   - a high-assurance area matched no files at all (a renamed directory must
 *     not silently drop crypto out of the 90% band).
 *
 * Usage:
 *   node scripts/ci/check-coverage.mjs [path/to/coverage-summary.json]
 *
 * Expects Vitest/Istanbul `json-summary` output:
 *   coverage: { reporter: ['text', 'json-summary'] }
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, relative, sep } from 'node:path';

const SUMMARY_PATH = resolve(process.argv[2] ?? 'coverage/coverage-summary.json');
const REPO_ROOT = resolve(new URL('../..', import.meta.url).pathname);

/**
 * Areas are matched against the repo-relative path, most specific first.
 * `mustMatch` means: if this area matches no file, the run is invalid.
 */
const AREAS = [
  {
    name: 'crypto',
    threshold: 90,
    mustMatch: true,
    test: (p) =>
      p.startsWith('packages/crypto/src/') ||
      p.includes('/crypto-adapter/'),
  },
  {
    name: 'authz',
    threshold: 90,
    mustMatch: true,
    test: (p) =>
      p.startsWith('packages/policy/src/engine/') ||
      p.startsWith('packages/policy/src/presets/') ||
      p.includes('/authz/'),
  },
  {
    name: 'everything else',
    threshold: 70,
    mustMatch: false,
    test: () => true,
  },
];

/** Metrics graded. Branches is included on purpose: line coverage alone is the
 *  easiest number in software to inflate, and a permission resolver is nothing
 *  but branches. */
const METRICS = ['statements', 'branches', 'functions', 'lines'];

function fail(message) {
  console.error(`check-coverage: FAIL — ${message}`);
  process.exitCode = 1;
}

if (!existsSync(SUMMARY_PATH)) {
  console.error(`check-coverage: FAIL — no coverage summary at ${SUMMARY_PATH}.`);
  console.error('  A suite that did not run is not a pass. Configure Vitest with');
  console.error("  coverage.reporter including 'json-summary'.");
  process.exit(1);
}

/** @type {Record<string, any>} */
const summary = JSON.parse(readFileSync(SUMMARY_PATH, 'utf8'));
const fileEntries = Object.entries(summary).filter(([k]) => k !== 'total');

if (fileEntries.length === 0) {
  console.error('check-coverage: FAIL — the coverage summary contains no files.');
  console.error('  An empty run reports 100% of nothing. That is not evidence.');
  process.exit(1);
}

/** @type {Map<string, {files: string[], totals: Record<string, {covered: number, total: number}>}>} */
const buckets = new Map(
  AREAS.map((a) => [
    a.name,
    { files: [], totals: Object.fromEntries(METRICS.map((m) => [m, { covered: 0, total: 0 }])) },
  ]),
);

for (const [absPath, data] of fileEntries) {
  const rel = relative(REPO_ROOT, resolve(absPath)).split(sep).join('/');
  const area = AREAS.find((a) => a.test(rel));
  const bucket = buckets.get(area.name);
  bucket.files.push(rel);
  for (const metric of METRICS) {
    const m = data[metric];
    if (!m) continue;
    bucket.totals[metric].covered += m.covered ?? 0;
    bucket.totals[metric].total += m.total ?? 0;
  }
}

console.log('check-coverage: thresholds from docs/11-integrated-plan.md §10\n');

for (const area of AREAS) {
  const bucket = buckets.get(area.name);

  if (bucket.files.length === 0) {
    if (area.mustMatch) {
      fail(
        `high-assurance area "${area.name}" matched no source file. Either the ` +
          'suite did not run, or a directory was renamed out from under the ' +
          `${area.threshold}% band. Both are failures.`,
      );
    } else {
      console.log(`  ${area.name.padEnd(16)} (no files)`);
    }
    continue;
  }

  const parts = [];
  let areaFailed = false;
  for (const metric of METRICS) {
    const { covered, total } = bucket.totals[metric];
    const pct = total === 0 ? 100 : (covered / total) * 100;
    const ok = pct + 1e-9 >= area.threshold;
    if (!ok) areaFailed = true;
    parts.push(`${metric} ${pct.toFixed(2)}%${ok ? '' : ' <<'}`);
  }

  const label = `${area.name} (>= ${area.threshold}%, ${bucket.files.length} files)`;
  console.log(`  ${areaFailed ? 'FAIL' : 'ok  '} ${label}`);
  console.log(`       ${parts.join('  ')}`);

  if (areaFailed) {
    fail(`area "${area.name}" is below its ${area.threshold}% threshold.`);
  }
}

if (process.exitCode === 1) {
  console.error('\ncheck-coverage: coverage thresholds not met.');
} else {
  console.log('\ncheck-coverage: PASS');
  console.log(
    'Note: coverage is a measure of what ran, not of what was asserted. ' +
      'Mutation testing (nightly, packages/crypto and the policy engine) is the ' +
      'check that the assertions mean anything.',
  );
}
