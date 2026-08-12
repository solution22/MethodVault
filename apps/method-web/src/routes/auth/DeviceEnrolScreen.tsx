/**
 * /auth/device-enrol — MOCKED.
 *
 * What the real one must do (plan §3, §5.7, criterion 2, criterion 20):
 *   - Generate a WebCrypto ECDSA P-256 keypair with `extractable: false`, stored in IndexedDB.
 *     Non-extractable is the point: it is "the only browser mechanism making a key genuinely
 *     non-exfiltratable" (plan §3). Even code that reaches the CryptoKey cannot read it out.
 *   - Write a key-log GENESIS entry, signed, so the append-only org key log has a root the client
 *     can verify on next launch (criterion 2).
 *   - Prove the private key appears in NO request body (criterion 2 asserts this directly).
 *   - Drive DPoP (RFC 9449) on every subsequent request; key-envelope and secret endpoints reject
 *     anything without a valid, unrevoked device proof (plan §5.7). Without this, "a stolen cookie
 *     retrieves every wrapped key the user can reach" — described in the plan as the
 *     highest-severity finding against the backend proposal.
 *
 * KNOWN OPEN ITEM, carried from plan §4 threat 9 and §13: Safari evicts IndexedDB after roughly
 * seven days of non-use, which DESTROYS the non-extractable device key and triggers a
 * re-enrolment storm. There is no defined recovery path yet. This screen is where that path will
 * have to live, and it is flagged in the report as unresolved.
 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { mockEnrolDevice } from '@/auth/mock-auth';
import { AuthLayout, MockNotice, Reassurance } from './SignInScreen';

export function DeviceEnrolScreen(): ReactNode {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { redirect?: string };
  const [busy, setBusy] = useState(false);

  return (
    <AuthLayout
      title="Enrol this device"
      subtitle="Method Vault binds your account to the devices you actually use, so a stolen session cannot be replayed from somewhere else."
    >
      <dl className="mb-6 divide-y divide-hairline rounded-[var(--radius-control)] border border-hairline">
        <Row label="Device">This browser</Row>
        <Row label="Key type">ECDSA P-256, non-extractable</Row>
        <Row label="Stored">On this device only</Row>
      </dl>

      <Button
        variant="primary"
        size="lg"
        className="w-full"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          mockEnrolDevice();
          void navigate({ to: '/locked', search: { redirect: search.redirect } });
        }}
      >
        {busy ? 'Enrolling…' : 'Enrol this device'}
      </Button>

      <ul className="mt-6 flex flex-col gap-2 border-t border-hairline pt-5 text-compact text-fg-secondary">
        <Reassurance>
          The private key is generated here and marked non-extractable — it cannot be read out of
          this browser, by us or by anything else.
        </Reassurance>
        <Reassurance>Only the public key is sent, and it is signed into your key log.</Reassurance>
        <Reassurance>
          You can remove this device later. Removing it immediately stops it from retrieving any
          key.
        </Reassurance>
      </ul>

      <p className="mt-4 flex gap-2 text-label text-fg-muted">
        <Icon name="info" size={13} className="mt-0.5 shrink-0" />
        <span>
          On iPhone and iPad, Safari deletes this key if you do not use Method Vault for about a
          week, and you will be asked to enrol again. We have not finished designing that recovery
          path — see the open items in the delivery plan.
        </span>
      </p>

      <MockNotice>
        This is a mocked enrolment. No keypair is generated, nothing is stored, and no key log
        exists. The real implementation needs @mv/crypto.
      </MockNotice>
    </AuthLayout>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <div className="flex justify-between gap-4 px-3 py-2.5 text-compact">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="text-fg">{children}</dd>
    </div>
  );
}
