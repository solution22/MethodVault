/**
 * <SecretDisplay> — the READ side of a secret. Mockup 6's password row, and the item detail
 * drawer generally.
 *
 * Four affordances, each SEPARATELY gated and separately audited:
 *   Reveal        show the characters on screen for 20 s        cap: reveal_secret   tier-1 step-up
 *   Copy          put them on the clipboard, best effort        cap: copy_secret     tier-1 step-up
 *   Read aloud    speak them phonetically (decision D6)         cap: reveal_secret   tier-1 step-up
 *   Launch site   open the URL and copy                         cap: copy_secret     tier-1 step-up
 *
 * "Separately gated" is from docs/12 §3 and matters: a user may hold `copy_secret` without
 * `reveal_secret` under the Copy only preset, and the UI must reflect that rather than treating
 * "can see it" and "can use it" as one permission.
 *
 * ============================================================================================
 * WHAT THE SCREEN READER HEARS
 * ============================================================================================
 * Plan §8: "Revealed glyphs are aria-hidden; the screen reader hears 'Password shown on screen,
 * 18 characters', never the characters." Implemented literally below: the element carrying the
 * revealed text is `aria-hidden="true"`, and the announcement comes from the closed catalogue.
 *
 * This is exactly why "Read secret aloud" has to exist. Without it, an aria-hidden reveal means a
 * blind user can never obtain the value — see read-aloud.ts.
 *
 * ============================================================================================
 * AUTO-HIDE
 * ============================================================================================
 * 20 seconds, with a VISIBLE countdown (numeric, plus a ring that degrades under
 * prefers-reduced-motion). The countdown is visible because a value that vanishes without warning
 * mid-transcription is worse than one that never appeared.
 *
 * The countdown is also announced once at 5 s remaining — politely, so it does not interrupt a
 * screen reader mid-word.
 *
 * On `visibilitychange → hidden` the secret re-masks IMMEDIATELY. That is the visible half of the
 * rejected lock-on-tab-hidden policy (plan §8): we do not force Argon2id on every alt-tab, but
 * nothing stays on screen behind a screen-share, a projector or a colleague.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Button, IconButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useAnnounce } from '@/a11y/LiveRegion';
import type { FieldLabel } from '@/a11y/messages';
import { useOnTabHidden } from '@/lock/LockProvider';
import { Secret } from '@/secret-boundary';
import { CopyButton } from './CopyButton';
import { recordExposure } from './exposure';
import type { ExposureIntent } from './exposure';
import { assertSpokenSequenceLeaksNothing, buildSpokenSequence } from './read-aloud';

const REVEAL_MS = 20_000;
const WARN_AT_MS = 5_000;
const MASK_GLYPH = '•';
const READ_ALOUD_INTERVAL_MS = 900;

export interface SecretDisplayProps {
  readonly fieldLabel: FieldLabel;
  /** Resolves the value at the moment of use. Never held in state by this component. */
  readonly getSecret: () => Secret | null;
  /** Length for the mask and the announcement, available without disclosing anything. */
  readonly length: number;
  readonly exposureBase: Omit<ExposureIntent, 'kind'>;

  readonly canReveal: boolean;
  readonly canCopy: boolean;
  readonly revealDeniedReason?: string;
  readonly copyDeniedReason?: string;

  /** Tier-1 step-up. Must resolve true before ANY of the four affordances discloses. */
  readonly requestStepUp: (action: string) => Promise<boolean>;
  readonly className?: string;
}

export function SecretDisplay({
  fieldLabel,
  getSecret,
  length,
  exposureBase,
  canReveal,
  canCopy,
  revealDeniedReason,
  copyDeniedReason,
  requestStepUp,
  className,
}: SecretDisplayProps): ReactNode {
  const announce = useAnnounce();
  const [revealed, setRevealed] = useState<string | null>(null);
  const [msRemaining, setMsRemaining] = useState(REVEAL_MS);
  const [reading, setReading] = useState(false);
  const [spoken, setSpoken] = useState<string>('');
  const warnedRef = useRef(false);
  const liveId = useId();

  /* ------------------------------------------------------------------------------------
   * Masking.
   * --------------------------------------------------------------------------------- */
  const mask = useCallback(
    (reason: 'timeout' | 'user' | 'background') => {
      setRevealed((current) => {
        if (current === null) return null;
        if (reason === 'background') announce('secret.hiddenOnBackground', { label: fieldLabel });
        else announce('secret.hidden', { label: fieldLabel });
        return null;
      });
      setMsRemaining(REVEAL_MS);
      warnedRef.current = false;
    },
    [announce, fieldLabel],
  );

  // Re-mask when the tab goes to the background, and stop any read-aloud in progress.
  useOnTabHidden(() => {
    mask('background');
    setReading(false);
    setSpoken('');
  });

  // The auto-hide countdown.
  useEffect(() => {
    if (revealed === null) return;
    const interval = setInterval(() => {
      setMsRemaining((remaining) => {
        const next = remaining - 1000;
        if (next <= 0) {
          mask('timeout');
          return REVEAL_MS;
        }
        if (!warnedRef.current && next <= WARN_AT_MS) {
          warnedRef.current = true;
          announce('secret.autoHideWarning', { label: fieldLabel, seconds: next / 1000 });
        }
        return next;
      });
    }, 1000);
    return () => {
      clearInterval(interval);
    };
  }, [revealed, mask, announce, fieldLabel]);

  /* ------------------------------------------------------------------------------------
   * Reveal.
   * --------------------------------------------------------------------------------- */
  const onReveal = useCallback(async (): Promise<void> => {
    if (revealed !== null) {
      mask('user');
      return;
    }
    if (!canReveal) return;

    if (!(await requestStepUp('reveal this password'))) return;

    const recorded = await recordExposure({ ...exposureBase, kind: 'reveal' });
    if (!recorded.ok) return;

    const secret = getSecret();
    if (secret === null) return;

    /*
     * The plaintext becomes a string here. That is unavoidable — the DOM renders strings — and it
     * is the point at which plan §4's honest limit applies: this string cannot be erased. It is
     * held in local component state for at most 20 s and is dropped on mask, on background, and
     * on unmount. It never leaves this component, never enters a store, and never enters the
     * query cache.
     */
    secret.withPlaintext((plaintext) => {
      setRevealed(plaintext);
    });
    setMsRemaining(REVEAL_MS);
    warnedRef.current = false;
    announce('secret.revealed', { label: fieldLabel, characters: length, seconds: REVEAL_MS / 1000 });
  }, [revealed, canReveal, requestStepUp, exposureBase, getSecret, mask, announce, fieldLabel, length]);

  /* ------------------------------------------------------------------------------------
   * Read aloud — decision D6.
   * --------------------------------------------------------------------------------- */
  const onReadAloud = useCallback(async (): Promise<void> => {
    if (reading) {
      setReading(false);
      setSpoken('');
      announce('readAloud.stopped', { label: fieldLabel });
      return;
    }
    // Gated by reveal_secret: speaking the value discloses it just as fully as showing it.
    if (!canReveal) return;
    if (!(await requestStepUp('read this password aloud'))) return;

    const recorded = await recordExposure({ ...exposureBase, kind: 'read_aloud' });
    if (!recorded.ok) return;

    const secret = getSecret();
    if (secret === null) return;

    const utterances = secret.withPlaintext((plaintext) => {
      const sequence = buildSpokenSequence(plaintext);
      assertSpokenSequenceLeaksNothing(plaintext, sequence);
      return sequence;
    });

    setReading(true);
    announce('readAloud.started', { label: fieldLabel, characters: length });

    let index = 0;
    const interval = setInterval(() => {
      const utterance = utterances[index];
      if (utterance === undefined) {
        clearInterval(interval);
        setReading(false);
        setSpoken('');
        announce('readAloud.finished', { label: fieldLabel });
        return;
      }
      // One character per update into a DEDICATED assertive region. Not the shared LiveRegion —
      // see read-aloud.ts for why that separation is load-bearing for criterion 29.
      setSpoken(`${utterance}. `);
      index += 1;
    }, READ_ALOUD_INTERVAL_MS);
  }, [reading, canReveal, requestStepUp, exposureBase, getSecret, announce, fieldLabel, length]);

  // Escape stops the reading, as promised in the start announcement.
  useEffect(() => {
    if (!reading) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setReading(false);
      setSpoken('');
      announce('readAloud.stopped', { label: fieldLabel });
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [reading, announce, fieldLabel]);

  const seconds = Math.ceil(msRemaining / 1000);

  return (
    <div className={cn('rounded-[var(--radius-control)] border border-hairline bg-canvas-sunken p-3', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-label text-fg-muted">{fieldLabel}</span>
        {revealed !== null ? <RevealCountdown seconds={seconds} total={REVEAL_MS / 1000} /> : null}
      </div>

      <div className="mt-1.5 flex items-center gap-2">
        {/*
          THE GLYPHS ARE aria-hidden IN BOTH STATES.
          Masked: the dots are meaningless noise to a screen reader ("bullet bullet bullet …").
          Revealed: plan §8 forbids the characters reaching assistive tech this way.
          The accessible information comes from the sibling <span className="mv-sr-only"> below.
        */}
        <span
          aria-hidden="true"
          className={cn('min-w-0 flex-1 truncate text-body', revealed === null ? 'mv-secret-mask' : 'mv-secret-revealed')}
        >
          {revealed ?? MASK_GLYPH.repeat(Math.min(length, 24))}
        </span>

        <span className="mv-sr-only">
          {revealed === null
            ? `${fieldLabel} hidden, ${String(length)} characters.`
            : `${fieldLabel} shown on screen, ${String(length)} characters. Hiding in ${String(seconds)} seconds.`}
        </span>

        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            icon={revealed === null ? 'eye' : 'eye-off'}
            label={
              !canReveal
                ? `Reveal ${fieldLabel} — not available. ${revealDeniedReason ?? 'You do not have permission to reveal this.'}`
                : revealed === null
                  ? `Reveal ${fieldLabel} on screen for 20 seconds. You will be asked to confirm your master password, and the reveal is recorded.`
                  : `Hide ${fieldLabel}`
            }
            aria-pressed={revealed !== null}
            disabled={!canReveal}
            variant="ghost"
            onClick={() => {
              void onReveal();
            }}
          />

          <CopyButton
            getSecret={getSecret}
            fieldLabel={fieldLabel}
            exposure={{ ...exposureBase, kind: 'copy' }}
            disabled={!canCopy}
            {...(copyDeniedReason !== undefined ? { disabledReason: copyDeniedReason } : {})}
            requestStepUp={async () => requestStepUp(`copy this ${fieldLabel.toLowerCase()}`)}
          />

          {/*
            Read aloud is a FIRST-CLASS control in the row, not hidden behind a "more" menu and not
            offered only to screen-reader users. Plan §8 calls for it to be "first-class,
            keyboard-reachable"; detecting assistive tech to conditionally show it is both
            unreliable and a privacy problem.
          */}
          <IconButton
            icon="speaker"
            label={
              !canReveal
                ? `Read ${fieldLabel} aloud — not available. ${revealDeniedReason ?? 'You do not have permission to reveal this.'}`
                : reading
                  ? `Stop reading ${fieldLabel} aloud`
                  : `Read ${fieldLabel} aloud, character by character. Spoken phonetically. You will be asked to confirm your master password, and this is recorded as a disclosure.`
            }
            aria-pressed={reading}
            disabled={!canReveal}
            variant="ghost"
            onClick={() => {
              void onReadAloud();
            }}
          />
        </div>
      </div>

      {/*
        The dedicated read-aloud surface. Present only while reading, and it is the ONLY element in
        the application that carries anything derived from a secret into the accessibility tree —
        phonetically transformed, one character at a time. See read-aloud.ts.
      */}
      {reading ? (
        <div
          id={liveId}
          role="status"
          aria-live="assertive"
          aria-atomic="true"
          className="mv-sr-only"
          data-testid="mv-read-aloud"
        >
          {spoken}
        </div>
      ) : null}

      {reading ? (
        <p className="mt-2 text-label text-warning-fg">
          <Icon name="speaker" size={13} className="mr-1 inline align-[-2px]" />
          Reading aloud. Press Escape to stop. Anyone nearby can hear this.
        </p>
      ) : null}
    </div>
  );
}

/**
 * The visible auto-hide countdown. Numeric text is the primary signal; the ring is decorative and
 * is what disappears under prefers-reduced-motion (handled in index.css), so the information
 * survives with motion off.
 */
function RevealCountdown({ seconds, total }: { seconds: number; total: number }): ReactNode {
  const fraction = Math.max(0, Math.min(1, seconds / total));
  const circumference = 2 * Math.PI * 7;
  return (
    <span className="flex items-center gap-1.5 text-label tabular-nums text-warning-fg">
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
        <circle
          cx="9"
          cy="9"
          r="7"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - fraction)}
          transform="rotate(-90 9 9)"
        />
      </svg>
      {`Hides in ${String(seconds)}s`}
    </span>
  );
}
