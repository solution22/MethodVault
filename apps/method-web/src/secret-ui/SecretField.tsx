/**
 * <SecretField> — the INPUT for a secret. Master password, new credential password, TOTP seed.
 *
 * UNCONTROLLED. There is no `value` prop, no `onChange`, and the typed characters never enter
 * React state. Plan R13: "secret material must never enter UI state". A controlled password
 * input puts the plaintext in a fiber node, in the React devtools tree, in every re-render's
 * closure, and in any state snapshot — and none of that can be cleared on lock.
 *
 * The value is read ONCE, by ref, at submit, via the imperative handle, and handed straight to
 * the crypto worker.
 *
 * ============================================================================================
 * PASTE MUST WORK — WCAG 2.2 SC 3.3.8 (Accessible Authentication)
 * ============================================================================================
 * Plan §8 names 3.3.8 as one of the criteria that "actually bite": paste MUST work in the
 * master-password field. There is deliberately NO onPaste handler on this component, and a
 * dev-mode assertion below fails the build if one is ever attached. Blocking paste in a password
 * manager would be self-defeating anyway — it forces users toward short, typeable, memorable
 * passwords, which is the opposite of what the Argon2id KEK needs.
 *
 * ============================================================================================
 * RIVAL PASSWORD MANAGERS
 * ============================================================================================
 * The `data-*-ignore` attributes below are REQUESTS, NOT CONTROLS. Plan §4 is explicit: "rival
 * password managers capturing our fields (ignore attributes are requests, not controls)". They
 * are set because they work often enough to reduce accidental capture, and they must never be
 * described in a report as preventing it. Nor does `autocomplete="off"` — browsers routinely
 * ignore it on password inputs, by design, precisely because sites used to abuse it.
 */
import { useEffect, useId, useImperativeHandle, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { cn } from '@/lib/cn';
import { Secret } from '@/secret-boundary';
import { IconButton } from '@/components/ui/Button';

export interface SecretFieldHandle {
  /**
   * Read the current value as a Secret. Call at submit, once.
   *
   * Returns a Secret rather than a string so the caller cannot casually put it in state — the
   * type system stops it and the ESLint import allowlist stops the type spreading.
   */
  read(): Secret;
  /** Character count for a strength meter or a "N characters" hint. Never the content. */
  length(): number;
  /**
   * Blank the input.
   *
   * HONEST LIMIT: this clears what is DISPLAYED and what the DOM node holds. It does not erase
   * the immutable JS strings the engine already created for each intermediate value, nor any
   * copy the GC has moved. Plan §4: "a value that ever becomes a string cannot be erased."
   */
  clear(): void;
  focus(): void;
}

export interface SecretFieldProps {
  readonly label: string;
  readonly hint?: string;
  readonly error?: string;
  readonly ref?: Ref<SecretFieldHandle>;
  readonly required?: boolean;
  readonly placeholder?: string;
  /** Fires with the LENGTH only, so a strength meter can render without seeing the value. */
  readonly onLengthChange?: (length: number) => void;
  /** Lets the user toggle visibility of what THEY are typing. Off by default. */
  readonly allowPeek?: boolean;
  readonly autoFocus?: boolean;
  readonly className?: string;
  readonly id?: string;
}

export function SecretField({
  label,
  hint,
  error,
  ref,
  required = false,
  placeholder,
  onLengthChange,
  allowPeek = false,
  autoFocus = false,
  className,
  id: providedId,
}: SecretFieldProps): ReactNode {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const inputRef = useRef<HTMLInputElement>(null);
  const [peeking, setPeeking] = useState(false);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  useImperativeHandle(
    ref,
    (): SecretFieldHandle => ({
      read: () => Secret.unsafeFromString(inputRef.current?.value ?? '', label),
      length: () => inputRef.current?.value.length ?? 0,
      clear: () => {
        if (inputRef.current !== null) inputRef.current.value = '';
        onLengthChange?.(0);
      },
      focus: () => inputRef.current?.focus(),
    }),
    [label, onLengthChange],
  );

  useEffect(() => {
    if (!__MV_DEV__) return;
    const node = inputRef.current;
    if (node === null) return;
    /*
     * SC 3.3.8 tripwire. If anything ever attaches a paste blocker to this input — a wrapper
     * component, a global handler, a well-meaning "security" library — this catches it on the
     * first paste rather than in a manual audit six months later.
     */
    const onPaste = (event: ClipboardEvent): void => {
      queueMicrotask(() => {
        if (event.defaultPrevented) {
          throw new Error(
            '[mv/SecretField] A paste into a secret field was prevented. WCAG 2.2 SC 3.3.8 requires ' +
              'paste to work in the master-password field (plan §8). Find and remove the handler.',
          );
        }
      });
    };
    node.addEventListener('paste', onPaste);
    return () => {
      node.removeEventListener('paste', onPaste);
    };
  }, []);

  const describedBy = [hint !== undefined ? hintId : null, error !== undefined ? errorId : null]
    .filter((value): value is string => value !== null)
    .join(' ');

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-compact font-medium text-fg-secondary">
        {label}
        {required ? (
          <>
            <span aria-hidden="true" className="ml-1 text-danger-fg">
              *
            </span>
            <span className="mv-sr-only"> (required)</span>
          </>
        ) : null}
      </label>

      <div className="relative flex items-center">
        <input
          id={id}
          ref={inputRef}
          type={peeking ? 'text' : 'password'}
          required={required}
          placeholder={placeholder}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- the master-password field on /locked
          // is the sole purpose of that screen; autofocus there is correct and is what a keyboard
          // user expects. Never set it anywhere else.
          autoFocus={autoFocus}
          // No `name`. A named input is what a browser and a form serialiser key on; an unnamed
          // one is invisible to both. Nothing here is ever natively submitted (CSP form-action
          // 'none'), so it costs nothing.
          autoComplete="off"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          // Third-party password-manager ignore attributes. Requests, not controls — see header.
          data-1p-ignore=""
          data-lpignore="true"
          data-bwignore="true"
          data-protonpass-ignore="true"
          data-dashlane-ignore="true"
          data-form-type="other"
          aria-describedby={describedBy.length > 0 ? describedBy : undefined}
          aria-invalid={error !== undefined ? true : undefined}
          onInput={onLengthChange === undefined ? undefined : (event) => {
            onLengthChange(event.currentTarget.value.length);
          }}
          className={cn(
            'h-10 w-full rounded-[var(--radius-control)] border bg-canvas-sunken px-3 font-mono text-body text-fg',
            'placeholder:font-sans placeholder:text-fg-disabled',
            allowPeek && 'pr-11',
            error !== undefined ? 'border-danger-fg' : 'border-border-strong',
          )}
        />
        {allowPeek ? (
          <IconButton
            icon={peeking ? 'eye-off' : 'eye'}
            // The label describes what the CONTROL DOES, and states the risk. A bare "Show" is
            // ambiguous about current state for a screen-reader user; aria-pressed carries state.
            label={peeking ? 'Hide what you are typing' : 'Show what you are typing (visible on screen)'}
            aria-pressed={peeking}
            variant="ghost"
            className="absolute right-1.5"
            onClick={() => {
              setPeeking((previous) => !previous);
            }}
          />
        ) : null}
      </div>

      {hint !== undefined ? (
        <p id={hintId} className="text-label text-fg-muted">
          {hint}
        </p>
      ) : null}
      {error !== undefined ? (
        <p id={errorId} className="text-label text-danger-fg">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Strength meter driven by LENGTH ONLY.
 *
 * The mockup (screen 7) shows "Strong password · 24 characters" with a segmented bar. A real
 * zxcvbn-style estimate needs the plaintext, which would mean either passing the value up into
 * React state — forbidden — or shipping a 400 KB dictionary into a bundle whose top risk is a
 * hostile bundle.
 *
 * WAVE 2 SHOULD MOVE THIS INTO THE CRYPTO WORKER: the worker already holds the value, can compute
 * a proper estimate, and can return a score without the plaintext ever crossing back to the main
 * thread. docs/12 §4: strength flags are "client-computed, never persisted". Until then, length
 * is an honest partial signal and is labelled as such rather than dressed up as an estimate.
 */
export function LengthMeter({ length }: { length: number }): ReactNode {
  const segments = 4;
  const filled = length === 0 ? 0 : length < 12 ? 1 : length < 16 ? 2 : length < 20 ? 3 : 4;
  const label = length === 0 ? 'No password entered' : length < 12 ? 'Short' : length < 16 ? 'Adequate length' : 'Good length';

  return (
    <div className="flex items-center gap-2">
      <span aria-hidden="true" className="flex flex-1 gap-1">
        {Array.from({ length: segments }, (_, index) => (
          <span
            key={index}
            className={cn(
              'h-1 flex-1 rounded-full',
              index < filled ? (filled >= 3 ? 'bg-success' : 'bg-warning') : 'bg-hairline',
            )}
          />
        ))}
      </span>
      {/* Text, not just a coloured bar — SC 1.4.1. */}
      <span className="text-label text-fg-muted">
        {`${label} · ${String(length)} characters`}
      </span>
    </div>
  );
}
