/**
 * The injectable Clock.
 *
 * Plan §362 lists this as infrastructure that must exist from the first commit,
 * and Slice 1 acceptance criterion 23 states the property it buys:
 *
 *   "An injectable clock proves an expiring membership and an expiring grant
 *    both deny at T+1s with no real waiting; the clock seam is absent from the
 *    production bundle."
 *
 * Two halves, and both matter.
 *
 * **Testability.** Time-dependent authorisation is the part of a permissions
 * system that never gets tested, because testing it honestly means waiting.
 * `access_grants.ends_at`, `organisation_memberships.expires_at`, the 5-minute
 * elevated session, the 120-second tier-2 token, the 10-minute idle lock, the
 * 8-hour absolute lock, DPoP proof freshness, refresh-token reuse windows,
 * audit checkpoint cadence — every one is a security control whose failure mode
 * is "it never expired". `sleep(301_000)` is not a test anyone runs twice.
 *
 * **The seam must not ship.** A production build that contains a way to set the
 * current time contains a way to un-expire a revoked grant, a consumed step-up
 * token, or a removed device. That is why the seam is a compile-time boundary
 * enforced by a build-output assertion (`clock-seam.build-assertion.ts`), not a
 * runtime `if (process.env.NODE_ENV === 'test')`.
 *
 * ---------------------------------------------------------------------------
 * THE CONTRACT WITH BACKEND AND FRONTEND
 *
 * `Clock` is the port. Production supplies `systemClock`. Nothing outside a
 * clock module may call `Date.now()`, `new Date()`, `performance.now()` or
 * `Temporal.Now.*`; that is enforced by the lint rule in `eslint.clock.cjs`.
 *
 * The database half is separate and equally load-bearing: the plan's schema
 * conformance test fails any expiry-bearing column carrying `DEFAULT now()`
 * (§275), because a default evaluated by Postgres bypasses the injected clock
 * entirely and makes expiry untestable at exactly the layer that enforces it.
 * The application supplies the timestamp; the database does not invent one.
 */

/** The port. One method. Anything richer becomes a second source of truth. */
export interface Clock {
  /** Milliseconds since the Unix epoch. */
  now(): number;
}

/** Convenience derived from the port; never a second source of time. */
export function nowDate(clock: Clock): Date {
  return new Date(clock.now());
}

export function nowIso(clock: Clock): string {
  return new Date(clock.now()).toISOString();
}

/**
 * The production implementation. This is the ONLY place in the product
 * permitted to call `Date.now()`, and the lint rule allowlists this file by
 * path.
 */
export const systemClock: Clock = {
  now: () => Date.now(),
};

export interface TestClockOptions {
  /** Starting instant. Default: 2026-01-01T00:00:00.000Z — fixed, not `now`. */
  readonly start?: number | string | Date;
  /**
   * Advance by this many ms on every read. Default 0.
   *
   * A clock that never moves makes "the same instant twice" indistinguishable
   * from "cached the value", which hides a real bug class. A clock that moves
   * on every read makes tests non-deterministic. Default 0; set it deliberately
   * in the handful of tests that need monotonic distinctness.
   */
  readonly tickOnRead?: number;
}

/** Default epoch for tests: a fixed, boring, in-the-past instant. */
export const DEFAULT_TEST_EPOCH = Date.parse('2026-01-01T00:00:00.000Z');

/**
 * The test double. Deterministic, manually advanced, and it records its reads
 * so a test can assert that a code path consulted the clock at all — an
 * expiry check that never reads the clock is the bug, and it passes every
 * assertion about the returned value.
 */
export class TestClock implements Clock {
  private current: number;
  private readonly tick: number;
  private reads = 0;

  constructor(options: TestClockOptions = {}) {
    const start = options.start ?? DEFAULT_TEST_EPOCH;
    this.current =
      typeof start === 'number' ? start : start instanceof Date ? start.getTime() : Date.parse(start);
    if (Number.isNaN(this.current)) {
      throw new TypeError(`TestClock: unparseable start value ${String(options.start)}`);
    }
    this.tick = options.tickOnRead ?? 0;
  }

  now(): number {
    this.reads += 1;
    const value = this.current;
    this.current += this.tick;
    return value;
  }

  /** Number of times the clock was read. Assert this is > 0 in expiry tests. */
  get readCount(): number {
    return this.reads;
  }

  resetReadCount(): void {
    this.reads = 0;
  }

  /** Move forward. Negative values are rejected — time does not go backwards,
   *  and a test that needs it is testing clock skew, which is `setTo`. */
  advance(ms: number): this {
    if (ms < 0) {
      throw new RangeError(
        'TestClock.advance: refusing a negative advance. If you are modelling clock skew ' +
          'or a rewound server clock, use setTo() so the intent is visible in the test.',
      );
    }
    this.current += ms;
    return this;
  }

  advanceSeconds(s: number): this {
    return this.advance(s * 1000);
  }

  advanceMinutes(m: number): this {
    return this.advance(m * 60_000);
  }

  advanceHours(h: number): this {
    return this.advance(h * 3_600_000);
  }

  advanceDays(d: number): this {
    return this.advance(d * 86_400_000);
  }

  /** Jump to an absolute instant, including backwards. */
  setTo(when: number | string | Date): this {
    const value =
      typeof when === 'number' ? when : when instanceof Date ? when.getTime() : Date.parse(when);
    if (Number.isNaN(value)) throw new TypeError(`TestClock.setTo: unparseable ${String(when)}`);
    this.current = value;
    return this;
  }

  get currentMs(): number {
    return this.current;
  }

  get currentIso(): string {
    return new Date(this.current).toISOString();
  }
}

/**
 * The canonical expiry assertion: valid at T-1s, denied at T+1s, with no real
 * waiting. Acceptance criterion 23 is exactly this shape applied to an
 * expiring membership and an expiring grant.
 *
 * `check` must return true for "allowed". The helper also asserts the clock was
 * actually read, because an implementation that hard-codes `Date.now()` passes
 * the before-expiry case and fails only on a real 24-hour wait.
 */
export async function assertExpiresAt(
  clock: TestClock,
  expiresAtMs: number,
  check: () => boolean | Promise<boolean>,
  label = 'subject',
): Promise<void> {
  clock.setTo(expiresAtMs - 1000);
  clock.resetReadCount();
  const before = await check();
  const readsBefore = clock.readCount;

  clock.setTo(expiresAtMs + 1000);
  const after = await check();

  const problems: string[] = [];
  if (!before) problems.push(`${label} was already denied at T-1s (expected allow)`);
  if (after) problems.push(`${label} was still allowed at T+1s (expected deny)`);
  if (readsBefore === 0) {
    problems.push(
      `${label} never read the injected clock. It is reading real time, so this assertion ` +
        'proves nothing about expiry — it would pass today and fail only after a real wait.',
    );
  }
  if (problems.length > 0) {
    throw new Error(`assertExpiresAt failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }
}

/**
 * Freeze a clock for the duration of a callback and restore afterwards. Useful
 * where a helper needs a stable instant across several reads without changing
 * the surrounding test's clock position.
 */
export async function atInstant<T>(
  clock: TestClock,
  when: number | string | Date,
  fn: () => T | Promise<T>,
): Promise<T> {
  const saved = clock.currentMs;
  clock.setTo(when);
  try {
    return await fn();
  } finally {
    clock.setTo(saved);
  }
}
