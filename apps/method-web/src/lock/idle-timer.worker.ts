/// <reference lib="webworker" />
/**
 * Idle-timer worker.
 *
 * WHY A WORKER AND NOT setTimeout.
 * Browsers throttle main-thread timers in background tabs — Chrome clamps to 1 minute after
 * ~5 minutes hidden, and freezes them entirely under certain conditions. A 10-minute idle lock
 * implemented with setTimeout therefore fires late, or not at all, in exactly the situation it
 * exists for: a tab the user walked away from. Plan §8: "Idle timing runs in the worker
 * (background tabs throttle main-thread timers)."
 *
 * Dedicated workers are throttled far less aggressively and, critically, the check here is
 * DEADLINE-BASED rather than duration-based: every tick compares the current monotonic time
 * against a stored deadline, so even if the interval is delayed the expiry is still detected on
 * the first tick after it passes, and can never be extended by the delay.
 *
 * WHAT THIS WORKER HOLDS: three numbers and a policy. No key material, no secret, no ciphertext,
 * no session token, no user identifier. That is a deliberate invariant, not an accident of the
 * current scope — the crypto worker in @mv/crypto is a SEPARATE worker, and the two must not be
 * merged. Reasons: this one runs continuously while unlocked, so it is the longest-lived
 * scriptable context in the tab, and it must survive the crypto worker being terminated as part
 * of locking. If a future change needs to put anything sensitive in here, that is a design error.
 */

const ctx = self as unknown as DedicatedWorkerGlobalScope;

export interface IdleTimerConfig {
  readonly idleMs: number;
  readonly hiddenIdleMs: number;
  readonly absoluteMs: number;
  readonly idleWarningLeadMs: number;
  /** How often to compare against the deadlines. 1 s is fine; the deadline is what matters. */
  readonly tickMs: number;
}

export type IdleTimerCommand =
  | { readonly type: 'start'; readonly config: IdleTimerConfig }
  | { readonly type: 'activity' }
  | { readonly type: 'hidden' }
  | { readonly type: 'visible' }
  | { readonly type: 'stop' };

export type IdleTimerNotice =
  | { readonly type: 'idle-warning'; readonly msRemaining: number }
  | { readonly type: 'idle-expired' }
  | { readonly type: 'absolute-expired' }
  /** Emitted every tick so the UI can render a live countdown without its own timer. */
  | { readonly type: 'tick'; readonly idleMsRemaining: number; readonly absoluteMsRemaining: number };

interface RunState {
  config: IdleTimerConfig;
  startedAt: number;
  idleDeadline: number;
  absoluteDeadline: number;
  hidden: boolean;
  warned: boolean;
  interval: ReturnType<typeof setInterval> | null;
}

let run: RunState | null = null;

/**
 * performance.now() inside a worker is monotonic and unaffected by the user changing the system
 * clock, which is why the deadlines are computed from it rather than from Date.now(). Winding
 * the OS clock backwards must not extend an unlocked session.
 */
const monotonic = (): number => performance.now();

function post(notice: IdleTimerNotice): void {
  ctx.postMessage(notice);
}

function stop(): void {
  if (run?.interval != null) clearInterval(run.interval);
  run = null;
}

function currentIdleWindow(state: RunState): number {
  return state.hidden ? state.config.hiddenIdleMs : state.config.idleMs;
}

function bumpIdle(state: RunState): void {
  // The idle deadline can never push past the absolute deadline. Activity extends idle only.
  state.idleDeadline = Math.min(monotonic() + currentIdleWindow(state), state.absoluteDeadline);
  state.warned = false;
}

function tick(): void {
  if (run === null) return;
  const at = monotonic();

  if (at >= run.absoluteDeadline) {
    post({ type: 'absolute-expired' });
    stop();
    return;
  }
  if (at >= run.idleDeadline) {
    post({ type: 'idle-expired' });
    stop();
    return;
  }

  const idleMsRemaining = run.idleDeadline - at;
  if (!run.warned && idleMsRemaining <= run.config.idleWarningLeadMs) {
    run.warned = true;
    post({ type: 'idle-warning', msRemaining: idleMsRemaining });
  }

  post({
    type: 'tick',
    idleMsRemaining,
    absoluteMsRemaining: run.absoluteDeadline - at,
  });
}

ctx.addEventListener('message', (event: MessageEvent<IdleTimerCommand>) => {
  const command = event.data;
  switch (command.type) {
    case 'start': {
      stop();
      const at = monotonic();
      run = {
        config: command.config,
        startedAt: at,
        idleDeadline: at + command.config.idleMs,
        absoluteDeadline: at + command.config.absoluteMs,
        hidden: false,
        warned: false,
        interval: null,
      };
      run.interval = setInterval(tick, command.config.tickMs);
      break;
    }
    case 'activity':
      if (run !== null) bumpIdle(run);
      break;
    case 'hidden':
      if (run !== null) {
        run.hidden = true;
        // Shorten immediately rather than at the next activity, otherwise a tab hidden at
        // t+30s of a 10-minute window would keep the long window until something touched it.
        bumpIdle(run);
      }
      break;
    case 'visible':
      if (run !== null) {
        run.hidden = false;
        bumpIdle(run);
      }
      break;
    case 'stop':
      stop();
      break;
  }
});
