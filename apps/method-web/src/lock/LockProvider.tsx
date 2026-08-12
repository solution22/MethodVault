/**
 * The React driver for the lock state machine.
 *
 * Everything policy-shaped lives in machine.ts (pure) and idle-timer.worker.ts (off-thread).
 * This file wires them to the DOM: activity listeners, visibility, tab close, BroadcastChannel,
 * and the crypto adapter's lock() call.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { monotonic, now } from '@/lib/clock';
import { getCryptoAdapter } from '@/crypto-adapter';
import { getSession, subscribeToSession } from '@/auth/mock-auth';
import { openLockChannel } from './broadcast';
import { setLockStateMirror } from './lock-state-ref';
import type { LockBroadcast, LockChannel } from './broadcast';
import { DEFAULT_LOCK_POLICY, lockReducer, initialLockState } from './machine';
import type { LockEvent, LockPolicy, LockReason, LockState, RevocationReason } from './machine';
import type { IdleTimerCommand, IdleTimerNotice } from './idle-timer.worker';

export interface LockContextValue {
  readonly state: LockState;
  /** Live countdown, fed by the worker. null when locked. */
  readonly idleMsRemaining: number | null;
  readonly absoluteMsRemaining: number | null;
  readonly policy: LockPolicy;
  /** MOCK unlock. Wave 2 hands the password to @mv/crypto's Argon2id. */
  requestUnlock(readPassword: () => string): Promise<{ ok: boolean }>;
  lockNow(reason: LockReason): void;
  markActivity(): void;
  /** Simulates an SSE `session.revoked` / `device.removed` event. */
  simulateRevocation(reason: RevocationReason): void;
  dismissIdleWarning(): void;
}

const LockContext = createContext<LockContextValue | null>(null);

/**
 * Activity signals.
 *
 * `keydown` and `pointerdown` only — deliberately NOT `mousemove` or `scroll`. A trackpad resting
 * under a hand, an autoscrolling page, or a screen-sharing tool nudging the cursor will hold a
 * mousemove-based idle timer open forever, which quietly converts a 10-minute idle policy into no
 * policy at all. Intent-bearing events only.
 *
 * `focusin` is included so keyboard-only navigation through a form counts as activity even when
 * the individual keystrokes land inside a component that stops propagation.
 */
const ACTIVITY_EVENTS = ['keydown', 'pointerdown', 'focusin'] as const;

/** Coalesce activity so a burst of typing is one worker message, not sixty. */
const ACTIVITY_THROTTLE_MS = 5_000;

export function LockProvider({
  children,
  policy = DEFAULT_LOCK_POLICY,
}: {
  children: ReactNode;
  policy?: LockPolicy;
}): ReactNode {
  const reduce = useCallback(
    (state: LockState, event: LockEvent) => lockReducer(state, event, policy),
    [policy],
  );
  const [state, dispatch] = useReducer(reduce, initialLockState);
  const [idleMsRemaining, setIdleMsRemaining] = useState<number | null>(null);
  const [absoluteMsRemaining, setAbsoluteMsRemaining] = useState<number | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const channelRef = useRef<LockChannel | null>(null);
  const lastActivityRef = useRef<number>(0);
  const stateKindRef = useRef<LockState['kind']>(state.kind);
  stateKindRef.current = state.kind;

  /*
   * Keep the module-level mirror current so the router's beforeLoad guards read the LIVE state.
   * Written during render rather than in an effect on purpose: beforeLoad can run before effects
   * flush, and a guard reading a one-tick-stale "unlocked" is exactly the failure this mirror
   * exists to avoid.
   */
  setLockStateMirror(state);

  /* -------------------------------------------------------------------------------------
   * Boot. The session probe. In wave 2 this is a call to the session endpoint; today it
   * resolves synchronously off the in-memory mock.
   * ---------------------------------------------------------------------------------- */
  useEffect(() => {
    const resolve = (): void => {
      dispatch(
        getSession() === null
          ? { type: 'BOOT_RESOLVED_ANONYMOUS' }
          : { type: 'BOOT_RESOLVED_AUTHENTICATED' },
      );
    };
    resolve();
    return subscribeToSession(() => {
      // A sign-in or sign-out in the mock store. The machine treats both explicitly; there is no
      // path here that could land in `unlocked`.
      dispatch(getSession() === null ? { type: 'SIGNED_OUT' } : { type: 'SIGNED_IN' });
    });
  }, []);

  /* -------------------------------------------------------------------------------------
   * BroadcastChannel. Inbound messages may only move THIS tab toward locked.
   * ---------------------------------------------------------------------------------- */
  useEffect(() => {
    const channel = openLockChannel((message: LockBroadcast) => {
      switch (message.type) {
        case 'lock':
          dispatch({ type: 'LOCK_REQUESTED', reason: 'broadcast_from_other_tab' });
          break;
        case 'revoked':
          dispatch({ type: 'REVOKED', reason: message.reason });
          break;
        case 'org-switch': {
          const session = getSession();
          // Only lock if this tab is on a DIFFERENT org than the one just switched to; a tab
          // already viewing that org has no stale key material to drop.
          if (session !== null && session.activeOrgId !== message.orgId) {
            dispatch({ type: 'LOCK_REQUESTED', reason: 'org_switch' });
          }
          break;
        }
      }
    });
    channelRef.current = channel;
    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, []);

  /* -------------------------------------------------------------------------------------
   * The idle worker. Started on unlock, stopped on lock.
   * ---------------------------------------------------------------------------------- */
  const stopWorker = useCallback(() => {
    const worker = workerRef.current;
    if (worker === null) return;
    const stop: IdleTimerCommand = { type: 'stop' };
    worker.postMessage(stop);
    worker.terminate();
    workerRef.current = null;
    setIdleMsRemaining(null);
    setAbsoluteMsRemaining(null);
  }, []);

  const startWorker = useCallback(() => {
    stopWorker();
    // `new URL(..., import.meta.url)` is the form Vite understands for a bundled module worker.
    // worker-src 'self' in the CSP permits it; a blob: worker would not be permitted, which is
    // intentional — a blob worker is arbitrary code from a string.
    const worker = new Worker(new URL('./idle-timer.worker.ts', import.meta.url), {
      type: 'module',
      name: 'mv-idle-timer',
    });
    worker.addEventListener('message', (event: MessageEvent<IdleTimerNotice>) => {
      const notice = event.data;
      switch (notice.type) {
        case 'tick':
          setIdleMsRemaining(notice.idleMsRemaining);
          setAbsoluteMsRemaining(notice.absoluteMsRemaining);
          break;
        case 'idle-warning':
          dispatch({ type: 'IDLE_WARNING' });
          break;
        case 'idle-expired':
          dispatch({ type: 'LOCK_REQUESTED', reason: 'idle_timeout' });
          break;
        case 'absolute-expired':
          dispatch({ type: 'LOCK_REQUESTED', reason: 'absolute_timeout' });
          break;
      }
    });
    const start: IdleTimerCommand = {
      type: 'start',
      config: {
        idleMs: policy.idleMs,
        hiddenIdleMs: policy.hiddenIdleMs,
        absoluteMs: policy.absoluteMs,
        idleWarningLeadMs: policy.idleWarningLeadMs,
        tickMs: 1_000,
      },
    };
    worker.postMessage(start);
    workerRef.current = worker;
  }, [policy, stopWorker]);

  useEffect(() => {
    if (state.kind === 'unlocked' && workerRef.current === null) startWorker();
    if (state.kind !== 'unlocked' && workerRef.current !== null) stopWorker();
  }, [state.kind, startWorker, stopWorker]);

  useEffect(() => stopWorker, [stopWorker]);

  /* -------------------------------------------------------------------------------------
   * Activity, visibility, tab close.
   * ---------------------------------------------------------------------------------- */
  const markActivity = useCallback(() => {
    if (stateKindRef.current !== 'unlocked') return;
    const at = monotonic();
    if (at - lastActivityRef.current < ACTIVITY_THROTTLE_MS) return;
    lastActivityRef.current = at;
    const command: IdleTimerCommand = { type: 'activity' };
    workerRef.current?.postMessage(command);
    dispatch({ type: 'ACTIVITY', atMs: now() });
  }, []);

  useEffect(() => {
    const handler = (): void => {
      markActivity();
    };
    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName, handler, { passive: true, capture: true });
    }
    return () => {
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, handler, { capture: true });
      }
    };
  }, [markActivity]);

  useEffect(() => {
    const onVisibility = (): void => {
      const hidden = document.visibilityState === 'hidden';
      const command: IdleTimerCommand = { type: hidden ? 'hidden' : 'visible' };
      workerRef.current?.postMessage(command);
      dispatch(hidden ? { type: 'TAB_HIDDEN', atMs: now() } : { type: 'TAB_VISIBLE', atMs: now() });
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    /*
     * Tab close.
     *
     * `pagehide` rather than `beforeunload`: beforeunload is unreliable on mobile Safari and
     * disqualifies the page from the back/forward cache. Note this handler is BEST-EFFORT — a
     * crashed tab, a killed process or a closed laptop lid runs nothing at all. The real
     * guarantee that a closed tab is locked comes from the fact that key material is per-tab and
     * in-memory only, so tab death IS lock. This handler exists to tell the OTHER tabs.
     */
    const onPageHide = (): void => {
      if (stateKindRef.current !== 'unlocked') return;
      channelRef.current?.send({ v: 1, type: 'lock', reason: 'tab_closing' });
      // Fire-and-forget: the page is going away and there is no time to await.
      void getCryptoAdapter().lock();
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  /* -------------------------------------------------------------------------------------
   * The locking transition: zeroise, then settle.
   * ---------------------------------------------------------------------------------- */
  useEffect(() => {
    if (state.kind !== 'locking') return;
    let cancelled = false;
    void (async () => {
      // sodium_memzero + terminate happens inside the adapter. Wave 2 must make this a real await.
      await getCryptoAdapter().lock();
      if (!cancelled) dispatch({ type: 'LOCK_COMPLETED' });
    })();
    return () => {
      cancelled = true;
    };
  }, [state.kind]);

  /* -------------------------------------------------------------------------------------
   * Actions.
   * ---------------------------------------------------------------------------------- */
  const requestUnlock = useCallback(
    async (readPassword: () => string): Promise<{ ok: boolean }> => {
      dispatch({ type: 'UNLOCK_REQUESTED' });
      /*
       * WAVE 2: `readPassword()` produces a string from the uncontrolled input. It must be turned
       * into a Secret and handed straight to the worker, and this function must never store it,
       * close over it, retry with it, or put it in a promise that outlives the call.
       *
       * Today it is read and discarded so the shape of the call site is right; a non-empty value
       * "succeeds" so the shell is navigable.
       */
      const length = readPassword().length;
      await Promise.resolve();
      if (length === 0) {
        dispatch({ type: 'UNLOCK_FAILED' });
        return { ok: false };
      }
      dispatch({ type: 'UNLOCK_SUCCEEDED', atMs: now() });
      return { ok: true };
    },
    [],
  );

  const lockNow = useCallback((reason: LockReason) => {
    dispatch({ type: 'LOCK_REQUESTED', reason });
    channelRef.current?.send({ v: 1, type: 'lock', reason });
  }, []);

  const simulateRevocation = useCallback((reason: RevocationReason) => {
    dispatch({ type: 'REVOKED', reason });
    channelRef.current?.send({ v: 1, type: 'revoked', reason });
  }, []);

  const dismissIdleWarning = useCallback(() => {
    markActivity();
  }, [markActivity]);

  const value = useMemo<LockContextValue>(
    () => ({
      state,
      idleMsRemaining,
      absoluteMsRemaining,
      policy,
      requestUnlock,
      lockNow,
      markActivity,
      simulateRevocation,
      dismissIdleWarning,
    }),
    [
      state,
      idleMsRemaining,
      absoluteMsRemaining,
      policy,
      requestUnlock,
      lockNow,
      markActivity,
      simulateRevocation,
      dismissIdleWarning,
    ],
  );

  return <LockContext value={value}>{children}</LockContext>;
}

export function useLock(): LockContextValue {
  const value = useContext(LockContext);
  if (value === null) throw new Error('useLock must be used inside <LockProvider>');
  return value;
}

/**
 * Subscribe to "the tab just went to the background".
 *
 * SecretDisplay uses this to re-mask immediately, which is the visible half of the rejected
 * lock-on-hidden policy (plan §8): we do not force a full Argon2id re-derivation on every
 * alt-tab, but nothing stays revealed on a screen the user is not looking at.
 */
export function useOnTabHidden(handler: () => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') ref.current();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
}
