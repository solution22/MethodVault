/**
 * The lock/unlock state machine.
 *
 * booting → anonymous → authenticated_locked → unlocking → unlocked → locking → authenticated_locked
 *                                                    ↘ (any state) → revoked
 *
 * Design rules from docs/11-integrated-plan.md §8, all of which are load-bearing:
 *
 *   - PER-TAB unlock, not a SharedWorker. Cost: one Argon2id per tab. Benefit: worker.terminate()
 *     stays meaningful, because there is no other tab holding the same worker alive.
 *   - Idle 10 min (org-configurable 1–30), absolute 8 h.
 *   - Lock on tab close, session revocation, device removal, org switch.
 *   - LOCK-ON-TAB-HIDDEN IS REJECTED as mandatory. visibilitychange fires on every alt-tab; a
 *     product that demands Argon2id every time you check your email is a product people work
 *     around. Instead, on `hidden`: re-mask every revealed secret IMMEDIATELY, and shorten the
 *     idle timer to 60 s. Full lock-on-hidden remains available as a per-org high-security policy.
 *   - BroadcastChannel may move other tabs TOWARD locked, NEVER toward unlocked. See broadcast.ts.
 *   - Refresh always lands locked. Nothing about the unlocked state is persisted anywhere, so
 *     this is a property of the storage model rather than a rule the machine has to enforce.
 *
 * This module is pure: no timers, no DOM, no I/O. That is what makes criterion 23's "deny at
 * T+1s with no real waiting" achievable — every deadline is an explicit millisecond value passed
 * in, and the driver (LockProvider) supplies the clock.
 */

export type LockReason =
  | 'user_requested'
  | 'idle_timeout'
  | 'absolute_timeout'
  | 'org_switch'
  | 'tab_closing'
  | 'broadcast_from_other_tab'
  | 'unlock_failed_limit';

export type RevocationReason = 'session_revoked' | 'device_removed' | 'membership_ended';

export type LockState =
  /** Before the session probe resolves. The UI must render a neutral splash, never a form. */
  | { readonly kind: 'booting' }
  /** No session. Only /auth/* is reachable. */
  | { readonly kind: 'anonymous' }
  /**
   * Authenticated but with no key material in memory. This is where a refresh always lands, and
   * it is the state /locked renders.
   */
  | {
      readonly kind: 'authenticated_locked';
      readonly lastLockReason: LockReason | RevocationReason | null;
      readonly failedAttempts: number;
    }
  /** Argon2id is running in the worker. Typically 1–3 s; the UI must not look frozen. */
  | { readonly kind: 'unlocking' }
  | {
      readonly kind: 'unlocked';
      readonly unlockedAtMs: number;
      /** Hard wall. Not extended by activity, ever. */
      readonly absoluteDeadlineMs: number;
      /** Moves forward on activity; shortened while the tab is hidden. */
      readonly idleDeadlineMs: number;
      /** True between the warning threshold and the deadline. Drives the 2.4.11-safe banner. */
      readonly idleWarningActive: boolean;
      /** Tab is in the background: secrets are re-masked and the idle window is 60 s. */
      readonly backgrounded: boolean;
    }
  /**
   * Zeroising. Distinct from authenticated_locked because sodium_memzero + terminate is async and
   * the UI must not offer an unlock form while old key material may still be resident.
   */
  | { readonly kind: 'locking'; readonly reason: LockReason }
  /**
   * Terminal for this tab. The server has revoked the session or the device. Unlike a lock, this
   * cannot be undone by re-entering the master password — plan §9: "a revoked session is rejected
   * on its next request regardless of delivery".
   */
  | { readonly kind: 'revoked'; readonly reason: RevocationReason };

export type LockEvent =
  | { readonly type: 'BOOT_RESOLVED_ANONYMOUS' }
  | { readonly type: 'BOOT_RESOLVED_AUTHENTICATED' }
  | { readonly type: 'SIGNED_IN' }
  | { readonly type: 'SIGNED_OUT' }
  | { readonly type: 'UNLOCK_REQUESTED' }
  | { readonly type: 'UNLOCK_SUCCEEDED'; readonly atMs: number }
  | { readonly type: 'UNLOCK_FAILED' }
  | { readonly type: 'ACTIVITY'; readonly atMs: number }
  | { readonly type: 'IDLE_WARNING' }
  | { readonly type: 'LOCK_REQUESTED'; readonly reason: LockReason }
  | { readonly type: 'LOCK_COMPLETED' }
  | { readonly type: 'REVOKED'; readonly reason: RevocationReason }
  | { readonly type: 'TAB_HIDDEN'; readonly atMs: number }
  | { readonly type: 'TAB_VISIBLE'; readonly atMs: number };

export interface LockPolicy {
  /** Org-configurable 1–30 min. Default 10. */
  readonly idleMs: number;
  /** Hard wall from unlock. Default 8 h. Never extended. */
  readonly absoluteMs: number;
  /** Shortened idle window while the tab is hidden. */
  readonly hiddenIdleMs: number;
  /** How long before the idle deadline the warning banner appears. */
  readonly idleWarningLeadMs: number;
  /** Consecutive failed unlocks before the tab stops offering the form. */
  readonly maxUnlockAttempts: number;
  /**
   * Per-org high-security policy: lock outright on `hidden` rather than shortening the idle
   * window. Off by default — see the rejection note at the top of this file.
   */
  readonly lockOnHidden: boolean;
}

export const DEFAULT_LOCK_POLICY: LockPolicy = {
  idleMs: 10 * 60_000,
  absoluteMs: 8 * 60 * 60_000,
  hiddenIdleMs: 60_000,
  idleWarningLeadMs: 60_000,
  maxUnlockAttempts: 5,
  lockOnHidden: false,
};

export const initialLockState: LockState = { kind: 'booting' };

const locked = (reason: LockReason | RevocationReason | null, failedAttempts = 0): LockState => ({
  kind: 'authenticated_locked',
  lastLockReason: reason,
  failedAttempts,
});

/**
 * Pure transition function.
 *
 * Two properties a reviewer should check by reading, because they are the ones that matter:
 *   1. NOTHING transitions INTO `unlocked` except UNLOCK_SUCCEEDED from `unlocking`. There is no
 *      broadcast path, no restore path, no "remember me" path into it.
 *   2. `revoked` has no outgoing edge except SIGNED_OUT. It is a dead end by design.
 */
export function lockReducer(state: LockState, event: LockEvent, policy: LockPolicy): LockState {
  // Revocation wins from anywhere. Checked before the state switch so no state can shadow it.
  if (event.type === 'REVOKED') {
    return { kind: 'revoked', reason: event.reason };
  }
  if (event.type === 'SIGNED_OUT') {
    return { kind: 'anonymous' };
  }

  switch (state.kind) {
    case 'booting':
      switch (event.type) {
        case 'BOOT_RESOLVED_ANONYMOUS':
          return { kind: 'anonymous' };
        case 'BOOT_RESOLVED_AUTHENTICATED':
          // Refresh always lands locked (plan §8). There is no branch here that could do otherwise.
          return locked(null);
        default:
          return state;
      }

    case 'anonymous':
      return event.type === 'SIGNED_IN' ? locked(null) : state;

    case 'authenticated_locked':
      switch (event.type) {
        case 'UNLOCK_REQUESTED':
          return state.failedAttempts >= policy.maxUnlockAttempts ? state : { kind: 'unlocking' };
        default:
          return state;
      }

    case 'unlocking':
      switch (event.type) {
        case 'UNLOCK_SUCCEEDED':
          return {
            kind: 'unlocked',
            unlockedAtMs: event.atMs,
            absoluteDeadlineMs: event.atMs + policy.absoluteMs,
            idleDeadlineMs: event.atMs + policy.idleMs,
            idleWarningActive: false,
            backgrounded: false,
          };
        case 'UNLOCK_FAILED':
          return locked('unlock_failed_limit', 1);
        case 'LOCK_REQUESTED':
          // A revocation or org switch arriving mid-derivation must still abort it.
          return { kind: 'locking', reason: event.reason };
        default:
          return state;
      }

    case 'unlocked':
      switch (event.type) {
        case 'ACTIVITY': {
          // Idle extends. Absolute NEVER does — this is the line that stops an 8 h wall from
          // silently becoming "8 h since you last stopped typing".
          const window = state.backgrounded ? policy.hiddenIdleMs : policy.idleMs;
          const next = Math.min(event.atMs + window, state.absoluteDeadlineMs);
          return { ...state, idleDeadlineMs: next, idleWarningActive: false };
        }
        case 'IDLE_WARNING':
          return { ...state, idleWarningActive: true };
        case 'TAB_HIDDEN': {
          if (policy.lockOnHidden) {
            return { kind: 'locking', reason: 'idle_timeout' };
          }
          // Re-masking of revealed secrets is done by SecretDisplay listening to the same
          // visibility event; the machine's job is only to shorten the window.
          return {
            ...state,
            backgrounded: true,
            idleDeadlineMs: Math.min(event.atMs + policy.hiddenIdleMs, state.absoluteDeadlineMs),
            idleWarningActive: false,
          };
        }
        case 'TAB_VISIBLE':
          return {
            ...state,
            backgrounded: false,
            idleDeadlineMs: Math.min(event.atMs + policy.idleMs, state.absoluteDeadlineMs),
            idleWarningActive: false,
          };
        case 'LOCK_REQUESTED':
          return { kind: 'locking', reason: event.reason };
        default:
          return state;
      }

    case 'locking':
      return event.type === 'LOCK_COMPLETED' ? locked(state.reason) : state;

    case 'revoked':
      // Dead end. Only SIGNED_OUT (handled above) leaves.
      return state;
  }
}

/* ---------------------------------------------------------------------------------------------
 * Derived helpers used by the shell.
 * ------------------------------------------------------------------------------------------ */

export const isUnlocked = (state: LockState): boolean => state.kind === 'unlocked';

/** Whether the user has a session at all, regardless of key material. */
export const isAuthenticated = (state: LockState): boolean =>
  state.kind === 'authenticated_locked' ||
  state.kind === 'unlocking' ||
  state.kind === 'unlocked' ||
  state.kind === 'locking';

/**
 * Human-readable, non-alarming explanation for the /locked screen. Message ids, not prose —
 * plan §8 keeps wording in the client so screen-reader phrasing and localisation stay ours.
 */
export function lockReasonMessageId(reason: LockReason | RevocationReason | null): string {
  switch (reason) {
    case null:
      return 'lock.reason.fresh';
    case 'user_requested':
      return 'lock.reason.user';
    case 'idle_timeout':
      return 'lock.reason.idle';
    case 'absolute_timeout':
      return 'lock.reason.absolute';
    case 'org_switch':
      return 'lock.reason.orgSwitch';
    case 'tab_closing':
      return 'lock.reason.tabClosing';
    case 'broadcast_from_other_tab':
      return 'lock.reason.otherTab';
    case 'unlock_failed_limit':
      return 'lock.reason.failedAttempts';
    case 'session_revoked':
      return 'lock.reason.sessionRevoked';
    case 'device_removed':
      return 'lock.reason.deviceRemoved';
    case 'membership_ended':
      return 'lock.reason.membershipEnded';
  }
}
