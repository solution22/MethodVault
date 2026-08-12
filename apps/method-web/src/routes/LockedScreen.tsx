/**
 * /locked — the unlock screen.
 *
 * This is the screen the product lands on after every refresh (plan §8: "Refresh always lands
 * locked; 'remember unlock' is rejected for MVP"), so it is the one users see most often after
 * the vault list. It has to be fast to get through and honest about what it is doing.
 *
 * ACCESSIBILITY, the two that bite here:
 *   - SC 3.3.8 Accessible Authentication: PASTE MUST WORK. <SecretField> attaches no paste
 *     handler and asserts in dev that nothing else does. Called out explicitly in plan §8.
 *   - autofocus on the master-password field is correct HERE and nowhere else: it is the sole
 *     purpose of the screen and it is what a keyboard user expects.
 *
 * WHAT THE REAL VERSION ADDS (criterion 5):
 *   Argon2id params are read from the server envelope, not hard-coded, and the client enforces a
 *   FLOOR of m ≥ 32 MiB, t ≥ 2. A stubbed server returning t=1/m=8 MiB or a zero salt must cause
 *   the client to REFUSE TO UNLOCK. That refusal is a UI state this screen owns, and it is
 *   sketched below as `KdfRefusedNotice` so the copy exists before the mechanism does.
 */
import { useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { SecretField } from '@/secret-ui/SecretField';
import type { SecretFieldHandle } from '@/secret-ui/SecretField';
import { useLock } from '@/lock/LockProvider';
import { lockReasonMessageId } from '@/lock/machine';
import { useAnnounce } from '@/a11y/LiveRegion';
import { AuthLayout, MockNotice } from './auth/SignInScreen';

/** Client-owned wording for each lock reason (plan §8: message ids, never server prose). */
const REASON_TEXT: Readonly<Record<string, string>> = {
  'lock.reason.fresh': 'Enter your master password to decrypt your vault on this device.',
  'lock.reason.user': 'You locked your vault.',
  'lock.reason.idle': 'Your vault locked after 10 minutes of inactivity.',
  'lock.reason.absolute': 'Your vault locked because it had been unlocked for 8 hours.',
  'lock.reason.orgSwitch': 'Your vault locked because you switched organisation.',
  'lock.reason.tabClosing': 'Your vault locked when the tab closed.',
  'lock.reason.otherTab': 'Your vault locked because you locked it in another tab.',
  'lock.reason.failedAttempts': 'That master password did not work.',
  'lock.reason.sessionRevoked': 'Your session was revoked.',
  'lock.reason.deviceRemoved': 'This device was removed from your account.',
  'lock.reason.membershipEnded': 'Your membership of this organisation ended.',
};

export function LockedScreen(): ReactNode {
  const fieldRef = useRef<SecretFieldHandle>(null);
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { redirect?: string };
  const { state, requestUnlock } = useLock();
  const announce = useAnnounce();
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const onSubmit = useCallback(async (): Promise<void> => {
    const handle = fieldRef.current;
    if (handle === null) return;
    if (handle.length() === 0) {
      setError('Enter your master password.');
      handle.focus();
      return;
    }

    setError(undefined);
    setBusy(true);

    /*
     * The value is read ONCE, by ref, and passed as a thunk so requestUnlock controls exactly when
     * the string comes into existence. It is never assigned to component state, never closed over
     * beyond this call, and never retried with.
     */
    const result = await requestUnlock(() => handle.read().withPlaintext((plaintext) => plaintext));

    handle.clear();
    setBusy(false);

    if (!result.ok) {
      setError('That master password did not unlock the vault.');
      announce('lock.unlockFailed', {});
      handle.focus();
      return;
    }

    announce('lock.unlocked', {});
    void navigate({ to: search.redirect ?? '/vaults' });
  }, [announce, navigate, requestUnlock, search.redirect]);

  const reasonId =
    state.kind === 'authenticated_locked' ? lockReasonMessageId(state.lastLockReason) : 'lock.reason.fresh';
  const reason = REASON_TEXT[reasonId] ?? REASON_TEXT['lock.reason.fresh'] ?? '';

  if (state.kind === 'revoked') {
    return (
      <AuthLayout
        title="Your session was revoked"
        subtitle="Re-entering your master password will not restore access. This is not a lock — the server has ended this session."
      >
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          onClick={() => {
            void navigate({ to: '/auth/sign-in' });
          }}
        >
          Sign in again
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Unlock your vault" subtitle={reason}>
      <form
        onSubmit={(event) => {
          // CSP form-action 'none' already prevents native submission. Explicit anyway.
          event.preventDefault();
          void onSubmit();
        }}
        autoComplete="off"
      >
        <SecretField
          ref={fieldRef}
          label="Master password"
          autoFocus
          required
          allowPeek
          {...(error !== undefined ? { error } : {})}
          hint="Paste works. This is derived on your device and is never sent to our servers."
        />

        <Button type="submit" variant="primary" size="lg" className="mt-4 w-full" disabled={busy}>
          {busy ? 'Deriving your key…' : 'Unlock'}
        </Button>
      </form>

      {busy ? (
        <p className="mt-3 text-center text-label text-fg-muted">
          This takes a second or two on purpose — the key derivation is deliberately slow so a
          stolen database cannot be brute-forced quickly.
        </p>
      ) : null}

      <div className="mt-6 border-t border-hairline pt-5">
        <p className="flex gap-2 text-compact text-fg-secondary">
          <Icon name="key" size={15} className="mt-0.5 shrink-0 text-accent-text" />
          <span>
            Forgotten your master password? Your account can be recovered from another enrolled
            device or your organisation&rsquo;s recovery kit. There is no reset link — we cannot
            read your vault, so we cannot reset it for you.
          </span>
        </p>
      </div>

      <MockNotice>
        This is a mocked unlock: any non-empty value succeeds. The real one runs Argon2id in a
        worker against server-supplied parameters and refuses to unlock if those parameters are
        below the safe floor.
      </MockNotice>
    </AuthLayout>
  );
}

/**
 * The refuse-to-unlock state for criterion 5. Not reachable yet — the mocked unlock has no
 * parameters to check — but the copy is written here so the security behaviour is not invented
 * under time pressure in wave 2.
 */
export function KdfRefusedNotice({ reason }: { reason: 'below_floor' | 'zero_salt' }): ReactNode {
  return (
    <div role="alert" className="mt-4 rounded-[var(--radius-control)] border border-danger-border bg-danger-bg p-3">
      <p className="flex gap-2 text-compact text-danger-fg">
        <Icon name="alert-octagon" size={15} className="mt-0.5 shrink-0" />
        <span>
          <strong className="font-semibold">Method Vault refused to unlock.</strong>{' '}
          {reason === 'zero_salt'
            ? 'The server sent an invalid key-derivation salt.'
            : 'The server asked for weaker key derivation than is safe.'}{' '}
          Continuing would produce a key that is cheap to attack, so we stopped. This can mean the
          service has been tampered with — do not retry on this network, and report it.
        </span>
      </p>
    </div>
  );
}
