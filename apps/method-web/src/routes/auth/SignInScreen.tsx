/**
 * /auth/sign-in — MOCKED.
 *
 * ============================================================================================
 * AUTHENTICATION IS NOT DECRYPTION. THIS SCREEN DOES NOT UNLOCK ANYTHING.
 * ============================================================================================
 * Plan §5.7: "OIDC/passkeys establish IDENTITY; a separate master password → Argon2id → userKEK
 * performs UNLOCK." Plan §14 calls that separation "the slice" itself.
 *
 * So there is deliberately NO master-password field here. Signing in lands you on /locked, and
 * the unlock is a second, separate act. That is a real product decision users will notice and
 * ask about, which is why the screen says so in plain language rather than hoping they infer it.
 *
 * Slice 1 uses a hosted OIDC IdP for identity only. Criterion 21 requires proving that a valid
 * session minted by a FULLY COMPROMISED IdP stub yields zero plaintext — which is only true
 * because of the separation this screen embodies.
 */
import type { ReactNode } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { ProductMark } from '@/shell/Wordmark';
import { mockSignIn } from '@/auth/mock-auth';

export function SignInScreen(): ReactNode {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { redirect?: string };

  return (
    <AuthLayout
      title="Sign in to Method Vault"
      subtitle="Signing in proves who you are. It does not unlock your vault — that needs your master password, which we never receive."
    >
      <Button
        variant="primary"
        size="lg"
        className="w-full"
        onClick={() => {
          mockSignIn();
          void navigate({ to: '/auth/device-enrol', search: { redirect: search.redirect } });
        }}
      >
        Continue with your Method Digital account
      </Button>

      <p className="mt-4 text-compact text-fg-muted">
        You will be asked to enrol this device, then to unlock your vault.
      </p>

      <ul className="mt-6 flex flex-col gap-2 border-t border-hairline pt-5 text-compact text-fg-secondary">
        <Reassurance>Your master password never leaves this device.</Reassurance>
        <Reassurance>
          Signing in gives you an identity, not access to any credential — those are decrypted here,
          on this device, after you unlock.
        </Reassurance>
        <Reassurance>Every sign-in and every device is recorded in the audit log.</Reassurance>
      </ul>

      <MockNotice>
        This is a mocked sign-in. There is no identity provider, no session cookie and no network
        call; the button sets an in-memory flag. Reloading signs you back out.
      </MockNotice>
    </AuthLayout>
  );
}

export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}): ReactNode {
  return (
    <main id="mv-main" className="grid min-h-full place-items-center bg-canvas px-6 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <ProductMark />
        </div>
        <div className="mv-card p-6">
          <h1 className="text-xl font-semibold text-fg">{title}</h1>
          <p className="mt-2 text-body text-fg-secondary">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </main>
  );
}

export function Reassurance({ children }: { children: ReactNode }): ReactNode {
  return (
    <li className="flex gap-2">
      <Icon name="shield-check" size={15} className="mt-0.5 shrink-0 text-success-fg" />
      <span>{children}</span>
    </li>
  );
}

export function MockNotice({ children }: { children: ReactNode }): ReactNode {
  return (
    <p className="mt-6 rounded-[var(--radius-control)] border border-warning-border bg-warning-bg px-3 py-2.5 text-label text-warning-fg">
      <Icon name="alert-triangle" size={13} className="mr-1.5 inline align-[-2px]" />
      {children}
    </p>
  );
}
