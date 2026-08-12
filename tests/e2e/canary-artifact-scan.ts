/**
 * Playwright `globalTeardown` — the mandatory post-run artifact scanner.
 *
 * Plan §356: the `secrets-canary` project runs "with a mandatory post-run
 * scanner that greps every artifact and fails the build on any hit".
 *
 * This is the in-process half. The other half is
 * `scripts/ci/scan-artifacts.sh`, which CI runs as a separate step with
 * `if: always()`. Both exist deliberately:
 *
 *   * globalTeardown fails the local run immediately, so a developer finds the
 *     leak before pushing.
 *   * The CI step runs even when Playwright itself crashed or was cancelled —
 *     exactly the runs where teardown does not execute and where artifacts are
 *     most likely to be half-written and un-scanned.
 *
 * A single mechanism would miss one of those cases, and the case it missed
 * would be the one that mattered.
 */

import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { FullConfig } from '@playwright/test';

const REPO_ROOT = resolve(new URL('../..', import.meta.url).pathname);
const SCANNER = resolve(REPO_ROOT, 'scripts/ci/scan-artifacts.sh');

export default async function globalTeardown(config: FullConfig): Promise<void> {
  const projects = config.projects.map((p) => p.name);
  const ranCanary = projects.includes('secrets-canary');
  const ranRealistic = projects.includes('secrets-realistic');

  // ---------------------------------------------------------------------
  // secrets-realistic must have produced no rich artifacts at all.
  //
  // Checked here as well as in CI, because the failure this guards against is
  // somebody adding `trace: 'retain-on-failure'` to the realistic project and
  // it working fine locally for a week.
  // ---------------------------------------------------------------------
  if (ranRealistic && !ranCanary) {
    const leaked = await findRichArtifacts();
    if (leaked.length > 0) {
      throw new Error(
        [
          'The secrets-realistic project produced trace, video or screenshot artifacts:',
          ...leaked.map((f) => `  ${f}`),
          '',
          'That project runs with realistic fixtures. A Playwright trace carries DOM',
          'snapshots plus network bodies plus console output. These files must not exist.',
          'Fix tests/e2e/playwright.config.ts, or whatever overrode it — do not delete this',
          'check.',
        ].join('\n'),
      );
    }
    return;
  }

  if (!ranCanary) return;

  try {
    await access(SCANNER);
  } catch {
    throw new Error(
      `The canary artifact scanner is missing at ${SCANNER}. The secrets-canary project ` +
        'runs with artifacts fully on and must not complete without being scanned.',
    );
  }

  const exitCode = await run('bash', [SCANNER], REPO_ROOT);

  if (exitCode !== 0) {
    throw new Error(
      [
        'Canary material was found in the Playwright artifacts, or the scan could not',
        'complete. See the scanner output above.',
        '',
        'Fix the leak, not the scanner. An exclusion turns a detector into a blindfold.',
        '',
        'If these artifacts were already uploaded anywhere, treat the canary values as',
        'burned, delete the artifact, and record the event.',
      ].join('\n'),
    );
  }
}

function run(command: string, args: string[], cwd: string): Promise<number> {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { cwd, stdio: 'inherit' });
    child.on('error', () => resolvePromise(1));
    child.on('close', (code) => resolvePromise(code ?? 1));
  });
}

async function findRichArtifacts(): Promise<string[]> {
  const { readdir } = await import('node:fs/promises');
  const { join, extname } = await import('node:path');
  const rich = new Set(['.zip', '.webm', '.png', '.jpeg', '.jpg']);
  const out: string[] = [];

  const walk = async (dir: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (rich.has(extname(entry.name))) out.push(full);
    }
  };

  await walk(resolve(REPO_ROOT, 'test-results'));
  await walk(resolve(REPO_ROOT, 'playwright-report'));
  return out;
}
