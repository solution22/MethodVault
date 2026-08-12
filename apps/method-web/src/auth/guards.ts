/**
 * Route guards, composed on LAYOUT routes as: requireAuth → requireOrgKind → requireUnlocked.
 *
 * ============================================================================================
 * READ THIS BEFORE TRUSTING ANYTHING IN THIS FILE
 * ============================================================================================
 * Plan §8, verbatim: "CLIENT-SIDE GUARDS ARE COSMETIC; the server derives org kind and membership
 * from the session, and /portal/* and /vaults/* hitting the same endpoint are indistinguishable
 * except by the caller's membership."
 *
 * These functions decide what to RENDER. They decide nothing about what a user may READ. Every
 * authorisation decision is made server-side by the one resolver (plan §6, "One resolver, one
 * answer") and re-made on every request. A user who edits their way past requireOrgKind in the
 * console gets a shell around a series of 403s and 404s.
 *
 * What they ARE for:
 *   - Not rendering a staff screen to a client-org session, which would be confusing and would
 *     imply access that does not exist.
 *   - Not rendering a vault screen while locked, which would show a page full of ciphertext
 *     placeholders and invite bug reports.
 *   - Sending the user somewhere useful (the unlock screen, with a return path) instead of
 *     somewhere broken.
 *
 * A guard must never be the reason a secret is not on screen. The reason a secret is not on
 * screen is that the client does not hold the key.
 */
import { redirect } from '@tanstack/react-router';
import { getSession } from './mock-auth';
import type { OrgKind } from './mock-auth';
import type { LockState } from '@/lock/machine';

export interface GuardContext {
  /**
   * Read at guard time. The lock state lives in a React context, so the router is given a getter
   * rather than a snapshot — a stale snapshot would let a guard pass on the strength of an unlock
   * that has since expired.
   */
  readonly getLockState: () => LockState;
}

/** Signed in at all. */
export function requireAuth(returnPath: string): void {
  if (getSession() !== null) return;
  throw redirect({
    to: '/auth/sign-in',
    search: { redirect: returnPath },
  });
}

/**
 * The active membership is in an organisation of the expected kind.
 *
 * A client-org session on app.methodvault.<domain> is not a permissions problem, it is a WRONG
 * ORIGIN problem — the portal is a separate origin and a separate deployment (plan §8, R5). So
 * this sends the user to an explainer rather than to a generic 403.
 */
export function requireOrgKind(expected: OrgKind): void {
  const session = getSession();
  if (session === null) return; // requireAuth runs first and has already redirected.
  if (session.activeOrgKind === expected) return;
  throw redirect({ to: '/wrong-origin' });
}

/**
 * Key material is in memory in THIS TAB.
 *
 * Unlock is per-tab (plan §8), so this is genuinely a per-tab question. It is also the guard most
 * likely to fire, because refresh always lands locked.
 */
export function requireUnlocked(getLockState: () => LockState, returnPath: string): void {
  const state = getLockState();
  if (state.kind === 'unlocked') return;
  if (state.kind === 'revoked') {
    // A revoked session cannot be recovered by re-entering the master password (plan §9). Sending
    // the user to /locked would be a dead end where nothing they type can work.
    throw redirect({ to: '/auth/sign-in' });
  }
  throw redirect({ to: '/locked', search: { redirect: returnPath } });
}

/**
 * Capability gate — DECLARED, NOT USED IN SLICE 1.
 *
 * It takes the server's mask and a capability NAME, and it exists as a signature so wave 2 has
 * one place to wire it. It is deliberately not called by any Slice 1 layout, because:
 *   - the capability bit values come from @mv/contracts and do not exist yet, and
 *   - Slice 1 has exactly one vault-owner grant (plan §14), so there is nothing to gate.
 *
 * When it is wired, two rules from plan §6 apply and are easy to miss:
 *   - An UNRECOGNISED capsVersion must render EVERYTHING DISABLED and prompt for reload. Fail
 *     closed, so a vocabulary change can never silently reinterpret bits into a grant.
 *   - The client never computes capabilities. This function tests a bit the server set; it must
 *     not derive, infer or combine them.
 */
export function requireCapability(): void {
  throw new Error(
    'requireCapability is not implemented in Slice 1 wave 1. It needs the Capability enum and ' +
      'capsVersion constant from @mv/contracts. See src/types/pending.ts item 2.',
  );
}
