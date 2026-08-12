/**
 * Boot-time self-check for the Secret boundary.
 *
 * Plan §8 requires "tests asserting JSON.stringify, template interpolation, String(),
 * console.log and structuredClone all throw or redact". Those tests belong to QA and live in
 * tests/. This file is the RUNTIME half of the same assertion: it runs once at boot in dev and
 * refuses to start the app if any hostile hook has been lost — to a refactor, a transpiler
 * setting, a polyfill, or a dependency that monkey-patches Object.prototype.
 *
 * It is compiled out of production by the `__MV_DEV__` guard at the call site (src/main.tsx),
 * so it costs nothing in the shipped bundle. A unit test cannot catch a build-configuration
 * regression that only manifests in the real bundle; this can, in dev, on every reload.
 */
import { Secret, SecretBoundaryViolation } from './secret';

function expectThrows(operation: string, fn: () => unknown): string | null {
  try {
    fn();
  } catch (error) {
    if (error instanceof SecretBoundaryViolation) return null;
    // A DataCloneError from structuredClone is also an acceptable failure mode.
    if (error instanceof Error && error.name === 'DataCloneError') return null;
    return `${operation}: threw ${error instanceof Error ? error.name : 'a non-Error'} instead of SecretBoundaryViolation`;
  }
  return `${operation}: DID NOT THROW — the Secret boundary is broken`;
}

/**
 * @returns the list of broken invariants. Empty means healthy.
 */
export function assertSecretBoundaryHolds(): readonly string[] {
  const probe = Secret.unsafeFromString('MV-BOUNDARY-PROBE-NOT-A-REAL-SECRET', 'probe');
  const failures: string[] = [];

  const push = (result: string | null): void => {
    if (result !== null) failures.push(result);
  };

  push(expectThrows('JSON.stringify(secret)', () => JSON.stringify(probe)));
  push(expectThrows('JSON.stringify({ nested: secret })', () => JSON.stringify({ nested: probe })));
  push(expectThrows('JSON.stringify([secret])', () => JSON.stringify([probe])));
  // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- the point is that this must throw
  push(expectThrows('template interpolation', () => `${probe as unknown as string}`));
  push(expectThrows('String(secret)', () => String(probe)));
  push(expectThrows('secret.toString()', () => probe.toString()));
  push(expectThrows('secret + ""', () => (probe as unknown as number) + 0));
  push(expectThrows('structuredClone(secret)', () => structuredClone(probe)));
  push(expectThrows('structuredClone({ nested: secret })', () => structuredClone({ nested: probe })));

  // Not-throwing invariants.
  if (Object.keys(probe).includes('bytes')) {
    failures.push('the backing buffer is an own enumerable property — it must be a #private field');
  }
  if (probe.length !== 35) {
    failures.push(`Secret#length reported ${String(probe.length)}, expected 35`);
  }

  probe.wipe();
  if (!probe.isWiped) failures.push('wipe() did not clear the buffer');
  push(expectThrows('read after wipe', () => probe.withPlaintext((v) => v)));

  return failures;
}
