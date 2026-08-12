/**
 * The injectable Clock port.
 *
 * Plan §10 lists this under "Test infrastructure that must exist from the first commit", with a
 * lint ban on Date.now()/new Date() and "compile-time exclusion from production bundles" for the
 * test seam. Slice 1 criterion 23 requires proving that an expiring membership and an expiring
 * grant both deny at T+1s with no real waiting, and that the seam is absent from the production
 * bundle.
 *
 * On the frontend the same seam is what makes the lock state machine testable: idle 10 min,
 * absolute 8 h and the 60 s hidden-tab timer cannot be verified by a suite that has to wait.
 *
 * This is the ONLY module allowed to call Date.now() (eslint.config.js CLOCK_ALLOWLIST).
 */

export interface Clock {
  /** Milliseconds since the Unix epoch. */
  now(): number;
  /**
   * Monotonic milliseconds since navigation start. Use this for DURATIONS — countdowns, idle
   * measurement, elapsed time. now() is wall-clock and moves when the user or NTP changes the
   * system time, which would let someone extend an unlock window by winding the clock back.
   */
  monotonic(): number;
}

const systemClock: Clock = {
  now: () => Date.now(),
  monotonic: () => performance.now(),
};

let current: Clock = systemClock;

export function getClock(): Clock {
  return current;
}

export const now = (): number => current.now();
export const monotonic = (): number => current.monotonic();

/**
 * Test seam.
 *
 * `__MV_DEV__` is a build-time define (vite.config.ts). In a production build the constant folds
 * to `false`, the body becomes dead code and the bundler drops it, so the shipped artefact has
 * no way to replace the clock. That is criterion 23's "the clock seam is absent from the
 * production bundle" — assertable by grepping dist/ for `__mvSetClock`.
 */
export function __mvSetClock(clock: Clock | null): void {
  if (!__MV_DEV__) return;
  current = clock ?? systemClock;
}

/* ---------------------------------------------------------------------------------------------
 * Formatting. Centralised so relative times are consistent and, more importantly, so nothing
 * anywhere else needs to reach for `new Date()`.
 * ------------------------------------------------------------------------------------------ */

const rtf = new Intl.RelativeTimeFormat('en-AU', { numeric: 'auto' });

/** "12m ago", "Yesterday", "3 days ago" — the mockups' "Last used" column. */
export function formatRelative(atMs: number, nowMs: number = now()): string {
  const deltaMs = atMs - nowMs;
  const abs = Math.abs(deltaMs);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (abs < minute) return 'Just now';
  if (abs < hour) return rtf.format(Math.round(deltaMs / minute), 'minute');
  if (abs < day) return rtf.format(Math.round(deltaMs / hour), 'hour');
  if (abs < 30 * day) return rtf.format(Math.round(deltaMs / day), 'day');
  return formatAbsolute(atMs);
}

const absoluteFormatter = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const timeFormatter = new Intl.DateTimeFormat('en-AU', {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

export function formatAbsolute(atMs: number): string {
  return absoluteFormatter.format(atMs);
}

/** "11 Aug, 10:21am" — the audit timeline's right-hand column. */
export function formatTimestamp(atMs: number): string {
  return `${absoluteFormatter.format(atMs)}, ${timeFormatter.format(atMs).toLowerCase()}`;
}

/** "9:59" — the countdown on a reveal or an auto-lock warning. */
export function formatCountdown(msRemaining: number): string {
  const total = Math.max(0, Math.ceil(msRemaining / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes)}:${seconds.toString().padStart(2, '0')}`;
}
