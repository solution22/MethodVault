/**
 * A module-level mirror of the current lock state.
 *
 * WHY THIS EXISTS.
 * The router's `requireUnlocked` guard runs inside `beforeLoad`, which is not React — it cannot
 * call a hook. The lock state lives in a React context. Something has to bridge them.
 *
 * Two options were available and this is the less bad one:
 *   (a) Pass a snapshot into the router context at creation. REJECTED: the snapshot is captured
 *       once and would be stale forever, so a guard would keep passing on the strength of an
 *       unlock that expired an hour ago. That is a security bug, not an ergonomics one.
 *   (b) This: a getter over a mirror that <LockProvider> keeps current. The guard always reads
 *       the live value.
 *
 * WHAT MUST NEVER GO IN HERE: anything derived from a secret. This module is a plain mutable
 * module-scope variable, reachable by any code on this origin, and it survives every unmount. It
 * holds a discriminated union of state names and deadlines — nothing else — and that constraint
 * is the whole reason it is a separate file rather than a convenient bag of "app state".
 */
import { initialLockState } from './machine';
import type { LockState } from './machine';

let current: LockState = initialLockState;

export function setLockStateMirror(state: LockState): void {
  current = state;
}

export function getLockStateMirror(): LockState {
  return current;
}
