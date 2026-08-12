/**
 * Cross-tab lock coordination.
 *
 * THE RULE (plan §8): "BroadcastChannel may move other tabs TOWARD locked, NEVER toward unlocked."
 *
 * This is not a style preference. Unlock is per-tab and requires a fresh Argon2id derivation in
 * that tab's own worker; a message that could move a tab toward unlocked would be a way to obtain
 * an unlocked session without the master password, from any script that can post to the channel —
 * and BroadcastChannel is same-origin, so injected script on this origin qualifies.
 *
 * The type union below therefore has NO unlock member, and `receive()` re-validates the shape of
 * every inbound message rather than trusting the sender. Both are needed: the type union stops
 * our own code from adding one, and the runtime check stops anyone else's code from forging one.
 *
 * Note also what is NOT sent: no user id, no org name, no vault id, no session token, no
 * ciphertext. A BroadcastChannel message is readable by every same-origin context including any
 * injected script, so it carries a reason code and nothing else.
 */
import type { LockReason, RevocationReason } from './machine';

const CHANNEL_NAME = 'mv.lock.v1';

/**
 * Every message here is lock-ward. `orgId` on the org-switch message is a UUID the other tab
 * already knows from its own URL; it is included so a tab already on the new org does not lock
 * itself unnecessarily.
 */
export type LockBroadcast =
  | { readonly v: 1; readonly type: 'lock'; readonly reason: LockReason }
  | { readonly v: 1; readonly type: 'revoked'; readonly reason: RevocationReason }
  | { readonly v: 1; readonly type: 'org-switch'; readonly orgId: string };

const LOCK_REASONS: ReadonlySet<string> = new Set<LockReason>([
  'user_requested',
  'idle_timeout',
  'absolute_timeout',
  'org_switch',
  'tab_closing',
  'broadcast_from_other_tab',
  'unlock_failed_limit',
]);

const REVOCATION_REASONS: ReadonlySet<string> = new Set<RevocationReason>([
  'session_revoked',
  'device_removed',
  'membership_ended',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Runtime validation of an inbound message.
 *
 * Fails closed: anything unrecognised is DROPPED, not "handled as best we can". A malformed
 * message must never be interpreted as a weaker instruction than it appears to be.
 */
function parse(raw: unknown): LockBroadcast | null {
  if (raw === null || typeof raw !== 'object') return null;
  const message = raw as Record<string, unknown>;
  if (message['v'] !== 1) return null;

  switch (message['type']) {
    case 'lock':
      return typeof message['reason'] === 'string' && LOCK_REASONS.has(message['reason'])
        ? { v: 1, type: 'lock', reason: message['reason'] as LockReason }
        : null;
    case 'revoked':
      return typeof message['reason'] === 'string' && REVOCATION_REASONS.has(message['reason'])
        ? { v: 1, type: 'revoked', reason: message['reason'] as RevocationReason }
        : null;
    case 'org-switch':
      return typeof message['orgId'] === 'string' && UUID_RE.test(message['orgId'])
        ? { v: 1, type: 'org-switch', orgId: message['orgId'] }
        : null;
    default:
      return null;
  }
}

export interface LockChannel {
  send(message: LockBroadcast): void;
  close(): void;
}

export function openLockChannel(onMessage: (message: LockBroadcast) => void): LockChannel {
  if (typeof BroadcastChannel === 'undefined') {
    // No cross-tab coordination available. Each tab still locks itself on its own timers; the
    // only loss is that a lock in tab A does not immediately lock tab B. Degrade, do not crash.
    return { send: () => undefined, close: () => undefined };
  }

  const channel = new BroadcastChannel(CHANNEL_NAME);
  channel.addEventListener('message', (event: MessageEvent<unknown>) => {
    const message = parse(event.data);
    if (message !== null) onMessage(message);
  });

  return {
    send: (message) => {
      channel.postMessage(message);
    },
    close: () => {
      channel.close();
    },
  };
}
