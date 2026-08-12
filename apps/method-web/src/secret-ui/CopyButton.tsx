/**
 * <CopyButton> — the ONLY module in this application permitted to touch the clipboard
 * (eslint.config.js CLIPBOARD_ALLOWLIST).
 *
 * ============================================================================================
 * BEST-EFFORT. SAY SO, EVERY TIME.
 * ============================================================================================
 * docs/12 §5.4: "Clipboard copy must be labelled best-effort. Any 'clears in 30 seconds'
 * affordance needs wording that does not promise more than the browser can deliver."
 * Plan §4 lists the clipboard among the things that are NOT enforceable: "the clipboard (OS
 * clipboard history, cloud sync, and any focused page with permission)".
 *
 * What actually happens to a copied password, none of which we control:
 *   - Windows Clipboard History (Win+V) keeps it, and syncs it to the user's Microsoft account.
 *   - macOS Universal Clipboard pushes it to every nearby Apple device over iCloud.
 *   - Clipboard managers (Alfred, Raycast, Maccy, Ditto) archive it to disk indefinitely.
 *   - Any focused page with clipboard-read permission can read it.
 *   - Android and iOS surface a "pasted from Method Vault" toast to other apps.
 *
 * And the clear itself is unreliable, twice over:
 *   1. We cannot VERIFY what is on the clipboard. `clipboard-read` is denied in our own
 *      Permissions-Policy — deliberately, since granting it would let this page read whatever the
 *      user copied elsewhere. So the delayed clear overwrites blindly: if the user copied
 *      something else in the meantime, we would destroy THEIR clipboard, which is why the
 *      overwrite writes a marker string rather than an empty one and only runs while the document
 *      still has focus.
 *   2. `writeText` needs transient user activation in some browsers. Thirty seconds after a
 *      click there is none, so the clear can simply be refused. That is reported to the user
 *      rather than assumed to have worked.
 *
 * The user-facing copy therefore says "we will try", never "it will be cleared".
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Button, IconButton } from '@/components/ui/Button';
import { useAnnounce } from '@/a11y/LiveRegion';
import type { FieldLabel } from '@/a11y/messages';
import { Secret } from '@/secret-boundary';
import { recordExposure } from './exposure';
import type { ExposureIntent } from './exposure';

/** Placeholder written over the clipboard on the delayed clear. Not empty — see note 1 above. */
const CLEAR_MARKER = '—';
const CLEAR_AFTER_MS = 30_000;
const CONFIRMATION_MS = 2_500;

export interface CopyButtonProps {
  /** Resolves the value at click time. Never held. */
  readonly getSecret: () => Secret | null;
  readonly fieldLabel: FieldLabel;
  /** Written before the clipboard is touched. A rejection blocks the copy (plan §7). */
  readonly exposure: ExposureIntent;
  /** From the server's capability mask. The client never decides this (plan §6). */
  readonly disabled?: boolean;
  readonly disabledReason?: string;
  readonly variant?: 'icon' | 'button';
  readonly className?: string;
  /** Tier-1 step-up. Resolves true once the user has re-authenticated (plan §9). */
  readonly requestStepUp?: () => Promise<boolean>;
}

type Phase = 'idle' | 'working' | 'copied' | 'cleared' | 'clear-failed' | 'failed';

export function CopyButton({
  getSecret,
  fieldLabel,
  exposure,
  disabled = false,
  disabledReason,
  variant = 'icon',
  className,
  requestStepUp,
}: CopyButtonProps): ReactNode {
  const announce = useAnnounce();
  const [phase, setPhase] = useState<Phase>('idle');
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(
    () => () => {
      for (const timer of timersRef.current) clearTimeout(timer);
    },
    [],
  );

  const schedule = (fn: () => void, ms: number): void => {
    timersRef.current.push(setTimeout(fn, ms));
  };

  const onCopy = useCallback(async (): Promise<void> => {
    if (disabled || phase === 'working') return;
    setPhase('working');

    // 1. Step-up FIRST. Copy is a tier-1 operation (plan §9).
    if (requestStepUp !== undefined) {
      const elevated = await requestStepUp();
      if (!elevated) {
        setPhase('idle');
        return;
      }
    }

    // 2. Record the exposure BEFORE disclosing. Plan §7: exposure events are written inside the
    //    operation's transaction, and "the most security-relevant event in the product must not
    //    be the one that silently drops". A failure here means no copy.
    const recorded = await recordExposure(exposure);
    if (!recorded.ok) {
      setPhase('failed');
      schedule(() => {
        setPhase('idle');
      }, CONFIRMATION_MS);
      return;
    }

    // 3. Only now touch the clipboard.
    if (!('clipboard' in navigator)) {
      announce('clipboard.unavailable', {});
      setPhase('failed');
      return;
    }

    const secret = getSecret();
    if (secret === null) {
      setPhase('failed');
      return;
    }

    try {
      // withPlaintext scopes the string to this call. It is passed directly to writeText and not
      // assigned to anything that outlives the expression.
      await secret.withPlaintext(async (plaintext) => navigator.clipboard.writeText(plaintext));
    } catch {
      setPhase('failed');
      announce('clipboard.unavailable', {});
      return;
    }

    setPhase('copied');
    announce('clipboard.copied', { label: fieldLabel, seconds: CLEAR_AFTER_MS / 1000 });

    // 4. The best-effort clear.
    schedule(() => {
      // Only attempt while this document still has focus. Overwriting the clipboard of a user who
      // has moved to another application, and has since copied something of their own, is a real
      // harm we would be causing for a benefit we cannot verify.
      if (!document.hasFocus()) {
        setPhase('clear-failed');
        announce('clipboard.clearFailed', { label: fieldLabel });
        return;
      }
      navigator.clipboard.writeText(CLEAR_MARKER).then(
        () => {
          setPhase('cleared');
          announce('clipboard.clearAttempted', { label: fieldLabel });
        },
        () => {
          setPhase('clear-failed');
          announce('clipboard.clearFailed', { label: fieldLabel });
        },
      );
    }, CLEAR_AFTER_MS);

    schedule(() => {
      setPhase((current) => (current === 'copied' ? 'idle' : current));
    }, CONFIRMATION_MS);
  }, [announce, disabled, exposure, fieldLabel, getSecret, phase, requestStepUp]);

  /*
   * The accessible name carries the caveat. A tooltip does not reach keyboard or screen-reader
   * users reliably, and this is exactly the caveat those users most need — they cannot see the
   * transient "Copied" state either.
   */
  const label = disabled
    ? `Copy ${fieldLabel} — not available. ${disabledReason ?? 'You do not have permission to copy this.'}`
    : `Copy ${fieldLabel} to the clipboard. Best effort only: we will try to overwrite the clipboard after ${String(
        CLEAR_AFTER_MS / 1000,
      )} seconds, but your browser and operating system may keep a copy.`;

  const visibleText =
    phase === 'copied'
      ? 'Copied'
      : phase === 'cleared'
        ? 'Clear attempted'
        : phase === 'clear-failed'
          ? 'Clear failed'
          : phase === 'failed'
            ? 'Copy failed'
            : 'Copy';

  if (variant === 'icon') {
    return (
      <IconButton
        icon={phase === 'copied' ? 'check' : 'copy'}
        label={label}
        disabled={disabled}
        variant="ghost"
        className={cn(phase === 'copied' && 'text-success-fg', className)}
        onClick={() => {
          void onCopy();
        }}
      />
    );
  }

  return (
    <Button
      variant="secondary"
      iconLeft={phase === 'copied' ? 'check' : 'copy'}
      disabled={disabled}
      aria-label={label}
      className={className}
      onClick={() => {
        void onCopy();
      }}
    >
      {visibleText}
    </Button>
  );
}

/**
 * Direct clipboard write, for callers that are not a button — currently only the "Launch site"
 * affordance, which opens a URL and copies in one action.
 *
 * It lives HERE rather than in a util module so that `navigator.clipboard` still appears in
 * exactly one file, which is what makes the ESLint allowlist a real inventory of clipboard
 * access rather than a formality. The caller is still responsible for step-up and for recording
 * the exposure BEFORE calling this.
 */
export async function writeSecretToClipboard(secret: Secret): Promise<boolean> {
  if (!('clipboard' in navigator)) return false;
  try {
    await secret.withPlaintext(async (plaintext) => navigator.clipboard.writeText(plaintext));
    return true;
  } catch {
    return false;
  }
}

/**
 * The standing caveat, rendered next to any group of copy affordances.
 *
 * Separate from the button so it appears once per panel rather than once per field, and so the
 * wording is defined in exactly one place.
 */
export function ClipboardCaveat(): ReactNode {
  return (
    <p className="text-label text-fg-muted">
      Copying is best effort. Method Vault tries to overwrite your clipboard after 30 seconds, but
      clipboard history, sync and other applications are outside our control — treat anything you
      copy as disclosed.
    </p>
  );
}
