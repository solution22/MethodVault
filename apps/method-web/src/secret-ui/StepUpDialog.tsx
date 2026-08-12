/**
 * Tier-1 step-up prompt — MOCKED.
 *
 * docs/12 §5.5: "Screen 6's reveal control needs a step-up path. Revealing is Tier-1 step-up
 * (docs/11 §9); the mockup shows a bare eye icon."
 *
 * Plan §9, two tiers:
 *   Tier 1 (reveal_secret, view_totp, copy_secret) — a 401 challenge mints a 5-minute AAL2
 *     elevated session scoped to the org, hard expiry, no sliding window, with a server-side
 *     budget (~25 reveals).
 *   Tier 2 (export, transfer_ownership, recovery, grant management, bulk >25) — a single-use
 *     token bound to action + resource + request fingerprint, 120 s TTL, consumed atomically.
 *
 * THE CLIENT HOLDS NO "I AM ELEVATED" FLAG. Plan §9: "Elevated state lives server-side only".
 * This component therefore returns a boolean meaning "the server accepted the challenge", and
 * every subsequent privileged call is authorised by the server independently. A client-side
 * `isElevated` boolean would be a bearer flag an attacker could flip.
 *
 * Slice 1 uses master-password re-entry; WebAuthn replaces it in Slice 1.5.
 *
 * This is genuinely modal — unlike the detail drawer — so Radix Dialog is the right primitive:
 * the user must resolve it before continuing, and the background must not be reachable.
 */
import { useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { SecretField } from './SecretField';
import type { SecretFieldHandle } from './SecretField';
import { useAnnounce } from '@/a11y/LiveRegion';

export interface StepUpRequest {
  readonly action: string;
  readonly resourceLabel: string;
  readonly tier: 1 | 2;
}

export interface StepUpDialogProps {
  readonly request: StepUpRequest | null;
  readonly onResolve: (elevated: boolean) => void;
}

export function StepUpDialog({ request, onResolve }: StepUpDialogProps): ReactNode {
  const fieldRef = useRef<SecretFieldHandle>(null);
  const announce = useAnnounce();
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const submit = useCallback(async (): Promise<void> => {
    const handle = fieldRef.current;
    if (handle === null) return;
    if (handle.length() === 0) {
      setError('Enter your master password.');
      return;
    }
    setBusy(true);

    /*
     * WAVE 2: read the Secret, hand it to @mv/crypto to derive the auth-domain value
     * (HKDF info="mv1/auth", NOT the KEK domain — plan §5.7), POST the step-up challenge, and
     * resolve on the server's answer. Nothing about the outcome is cached here.
     */
    const secret = handle.read();
    secret.wipe();
    handle.clear();
    await Promise.resolve();

    setBusy(false);
    onResolve(true);
  }, [onResolve]);

  const open = request !== null;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onResolve(false);
      }}
    >
      <Dialog.Portal>
        {/*
          Radix writes inline style attributes onto the overlay and content for positioning and
          for its --radix-* custom properties. That is exactly why the CSP carries
          style-src-attr 'unsafe-inline' while style-src stays 'self'.
        */}
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-card)] border border-border bg-surface-raised p-5 shadow-2xl"
          onOpenAutoFocus={() => {
            announce('stepUp.required', {});
          }}
        >
          <div className="mb-3 flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-[var(--radius-control)] bg-accent-soft text-accent-text">
              <Icon name="lock" size={18} />
            </span>
            <div>
              <Dialog.Title className="text-section font-semibold text-fg">
                Confirm it is you
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-compact text-fg-secondary">
                {request === null
                  ? null
                  : `Re-enter your master password to ${request.action} for ${request.resourceLabel}. This authorises a short, audited window — not a permanent change.`}
              </Dialog.Description>
            </div>
          </div>

          <form
            onSubmit={(event) => {
              // CSP form-action 'none' already blocks native submission; preventing it here keeps
              // the behaviour explicit rather than relying on a header we might not control in
              // every environment.
              event.preventDefault();
              void submit();
            }}
            // No autoComplete on the form either.
            autoComplete="off"
          >
            <SecretField
              ref={fieldRef}
              label="Master password"
              autoFocus
              required
              {...(error !== undefined ? { error } : {})}
              hint="Paste works. Your master password is never sent to our servers."
            />

            <div className="mt-4 flex justify-end gap-2">
              <Dialog.Close asChild>
                <Button variant="ghost">Cancel</Button>
              </Dialog.Close>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Checking…' : 'Confirm'}
              </Button>
            </div>
          </form>

          <p className="mt-4 border-t border-hairline pt-3 text-label text-fg-muted">
            This is a mocked step-up. In the shipped product the server mints a five-minute
            elevated session with a reveal budget, and every reveal is recorded against it.
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Hook that owns a single step-up dialog for a screen.
 *
 * `require()` returns a promise resolving to whether the server accepted. Note it does NOT cache
 * a positive result — see the "no client-side elevated flag" note at the top. Wave 2 may add
 * suppression of the PROMPT while a server-side elevated session is known to be live, but the
 * authorisation itself must still be re-checked server-side on every call.
 */
export function useStepUp(): {
  readonly dialog: ReactNode;
  require: (request: StepUpRequest) => Promise<boolean>;
} {
  const [request, setRequest] = useState<StepUpRequest | null>(null);
  const resolverRef = useRef<((elevated: boolean) => void) | null>(null);

  const require = useCallback(
    async (next: StepUpRequest): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        resolverRef.current = resolve;
        setRequest(next);
      }),
    [],
  );

  const onResolve = useCallback((elevated: boolean) => {
    setRequest(null);
    resolverRef.current?.(elevated);
    resolverRef.current = null;
  }, []);

  return {
    dialog: <StepUpDialog request={request} onResolve={onResolve} />,
    require,
  };
}
