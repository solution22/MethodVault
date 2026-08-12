/**
 * The scrubbing error boundary.
 *
 * IT NEVER RENDERS, LOGS OR STORES A THROWN OBJECT'S MESSAGE OR STACK.
 *
 * That is the whole point, and it is worth stating why so nobody "improves" it later:
 *
 *   - A JavaScript stack trace is not just function names. Devtools and every error-reporting SDK
 *     attach the enclosing scope's locals to frames. In this application the enclosing scope of a
 *     crash during decryption contains plaintext.
 *   - `error.message` is attacker- and data-influenced. A thrown string built by string
 *     interpolation somewhere downstream can carry a secret verbatim.
 *   - CLAUDE.md: "Never write secrets to logs, analytics, URLs, crash reports, test fixtures or
 *     screenshots." docs/07 lists error reports explicitly.
 *   - Plan §8: crypto uses Result types, "never thrown exceptions — stacks get serialised by
 *     error reporters and capture locals."
 *
 * So the boundary emits exactly two things: a CODE and a CORRELATION ID. The correlation id is a
 * fresh UUID with no relationship to any content; it is shown to the user so support can match it
 * against the server's MV-Request-Id, which is the only place richer detail is allowed to exist.
 *
 * There is no transport. No Sentry, no analytics, no beacon, no fetch. Errors go to a bounded
 * in-memory ring buffer and one console.error carrying code + id only. Third-party error
 * reporting is banned in eslint.config.js and there is no origin in `connect-src` to send it to.
 */
import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { correlationId } from '@/lib/ids';
import { now } from '@/lib/clock';
import { Button } from './ui/Button';
import { Icon } from './ui/Icon';

export type UiErrorCode =
  | 'UI_RENDER_FAILED'
  | 'UI_ROUTE_FAILED'
  | 'UI_UNHANDLED_REJECTION'
  | 'UI_WINDOW_ERROR'
  | 'UI_WORKER_FAILED';

export interface ScrubbedError {
  readonly code: UiErrorCode;
  readonly correlationId: string;
  readonly atMs: number;
  /**
   * Depth of the React component stack. A number, because the component NAMES are safe but the
   * habit of capturing "just a bit of context" is what puts a secret in a report eventually.
   */
  readonly componentStackDepth: number;
  /** Route pattern only — "/vaults/$vaultId", never the resolved URL with its parameter values. */
  readonly routePattern: string | null;
}

const RING_SIZE = 20;
const ring: ScrubbedError[] = [];

function record(entry: ScrubbedError): void {
  ring.push(entry);
  if (ring.length > RING_SIZE) ring.shift();
  // The only output. Code and id. Nothing derived from the thrown value.
  console.error(`[mv] ${entry.code} correlationId=${entry.correlationId}`);
}

/** For a diagnostics panel or a QA assertion that nothing richer was ever captured. */
export function getScrubbedErrors(): readonly ScrubbedError[] {
  return ring;
}

/**
 * Global handlers for what the boundary cannot catch: async rejections, event-handler throws and
 * resource errors. Without these, an unhandled rejection carrying a decryption failure reaches
 * the browser console verbatim.
 */
export function installGlobalErrorScrubbing(): void {
  window.addEventListener('error', (event) => {
    // preventDefault stops the browser printing the original message and stack to the console,
    // where a devtools recording or a screen-share would capture it.
    event.preventDefault();
    record({
      code: 'UI_WINDOW_ERROR',
      correlationId: correlationId(),
      atMs: now(),
      componentStackDepth: 0,
      routePattern: null,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    event.preventDefault();
    record({
      code: 'UI_UNHANDLED_REJECTION',
      correlationId: correlationId(),
      atMs: now(),
      componentStackDepth: 0,
      routePattern: null,
    });
  });
}

interface Props {
  readonly children: ReactNode;
  readonly code?: UiErrorCode;
  readonly routePattern?: string;
  /** Renders inline inside a panel rather than as a full page. */
  readonly compact?: boolean;
}

interface State {
  readonly failure: ScrubbedError | null;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failure: null };

  static getDerivedStateFromError(): State {
    // NOTE the signature: the error is deliberately not a parameter here. There is nothing in it
    // this component is permitted to keep.
    return {
      failure: {
        code: 'UI_RENDER_FAILED',
        correlationId: correlationId(),
        atMs: now(),
        componentStackDepth: 0,
        routePattern: null,
      },
    };
  }

  override componentDidCatch(_error: unknown, info: ErrorInfo): void {
    const failure = this.state.failure;
    if (failure === null) return;
    const entry: ScrubbedError = {
      ...failure,
      code: this.props.code ?? failure.code,
      componentStackDepth: (info.componentStack ?? '').split('\n').filter((line) => line.trim().length > 0).length,
      routePattern: this.props.routePattern ?? null,
    };
    this.setState({ failure: entry });
    record(entry);
  }

  private readonly reset = (): void => {
    this.setState({ failure: null });
  };

  override render(): ReactNode {
    const failure = this.state.failure;
    if (failure === null) return this.props.children;

    return (
      <div
        role="alert"
        className={this.props.compact === true ? 'mv-card p-4' : 'mx-auto max-w-lg px-6 py-16'}
      >
        <span className="mb-3 grid size-10 place-items-center rounded-[var(--radius-control)] bg-danger-bg text-danger-fg">
          <Icon name="alert-octagon" size={20} />
        </span>
        <h2 className="text-lg font-semibold text-fg">Something went wrong on this screen</h2>
        <p className="mt-2 text-body text-fg-secondary">
          Your vault was not affected and nothing was sent anywhere. If this keeps happening, quote
          the reference below.
        </p>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-compact">
          <dt className="text-fg-muted">Code</dt>
          <dd className="font-mono text-fg">{failure.code}</dd>
          <dt className="text-fg-muted">Reference</dt>
          <dd className="font-mono text-fg">{failure.correlationId}</dd>
        </dl>
        <div className="mt-5 flex gap-2">
          <Button variant="primary" onClick={this.reset}>
            Try again
          </Button>
        </div>
        {/*
          There is no "show details" toggle and there never will be. A details toggle is a stack
          trace with an extra click, and it is the exact control a support agent will ask a user
          to screenshot.
        */}
      </div>
    );
  }
}
