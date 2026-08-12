/**
 * /vaults/:vaultId/items/new — the 4-step Add credential wizard. Mockup 7, in Slice 1 form.
 *
 * DEVIATIONS FROM THE MOCKUP (docs/12 §5, all mandatory):
 *   §5.1  The "Allow autofill" toggle is REMOVED. Autofill requires the browser extension, out of
 *         MVP (D1 / ADR 0012). The word does not appear in this application.
 *   §5.2  "Use only" is relabelled "COPY ONLY" in the permissions picker and in the effective-
 *         permissions strip. Under MVP semantics the holder CAN obtain the plaintext; the preset
 *         limits on-screen reveal and export, not disclosure.
 *   §5.3  "Allow password reveal for Use only" becomes "Allow password reveal", and the helper
 *         text does NOT imply the credential is unreadable without it.
 *
 * KEPT FROM THE MOCKUP, deliberately (docs/12 §3): "Encrypted on this device" and "The credential
 * will be encrypted before it leaves this device" — accurate, and the product's core claim stated
 * where the user can see it.
 *
 * SLICE 1 REDUCTIONS: steps 2 and 3 are frames. There is no sharing, no access group and no
 * per-item policy in Slice 1 (plan §14), so those panels state that rather than presenting
 * controls that would silently do nothing.
 */
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { TextField } from '@/components/ui/TextField';
import { StatusBadge } from '@/components/StatusBadge';
import { LengthMeter, SecretField } from '@/secret-ui/SecretField';
import type { SecretFieldHandle } from '@/secret-ui/SecretField';
import { useAnnounce } from '@/a11y/LiveRegion';
import type { ItemType, Ownership } from '@/types/pending';

const STEPS = [
  { index: 1, title: 'Details' },
  { index: 2, title: 'Access' },
  { index: 3, title: 'Security' },
  { index: 4, title: 'Review' },
] as const;

const TYPES: readonly { id: ItemType; label: string; icon: Parameters<typeof Icon>[0]['name'] }[] = [
  { id: 'login', label: 'Login', icon: 'lock' },
  { id: 'api_key', label: 'API key', icon: 'key' },
  { id: 'secure_note', label: 'Secure note', icon: 'requests' },
  { id: 'licence', label: 'Licence', icon: 'requests' },
  { id: 'server', label: 'Server', icon: 'vault' },
];

const OWNERSHIP: readonly { id: Ownership; label: string }[] = [
  { id: 'client_owned', label: 'Client-owned' },
  { id: 'method_managed', label: 'Method-managed' },
  { id: 'method_owned', label: 'Method-owned' },
];

export function NewItemWizard(): ReactNode {
  const { vaultId } = useParams({ from: '/_app/vaults/$vaultId/items/new' });
  const { step } = useSearch({ from: '/_app/vaults/$vaultId/items/new' });
  const navigate = useNavigate();
  const announce = useAnnounce();

  const passwordRef = useRef<SecretFieldHandle>(null);
  const [type, setType] = useState<ItemType>('login');
  const [ownership, setOwnership] = useState<Ownership>('method_owned');
  const [name, setName] = useState('');
  const [passwordLength, setPasswordLength] = useState(0);

  const goToStep = (next: number): void => {
    const clamped = Math.min(4, Math.max(1, next));
    const target = STEPS.find((candidate) => candidate.index === clamped);
    void navigate({
      to: '/vaults/$vaultId/items/new',
      params: { vaultId },
      search: { step: clamped },
    });
    if (target !== undefined) {
      announce('wizard.step', { index: target.index, total: STEPS.length, title: target.title });
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="px-6 pb-8 pt-6">
        <nav aria-label="Breadcrumb" className="mb-3 text-compact text-fg-muted">
          <ol className="flex items-center gap-1.5">
            <li>Vaults</li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="text-fg">
              Add credential
            </li>
          </ol>
        </nav>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-page-title font-semibold tracking-tight text-fg">Add credential</h1>
            <p className="mt-1 text-body text-fg-secondary">
              Store a new login securely and control exactly who can access it.
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                void navigate({
                  to: '/vaults/$vaultId',
                  params: { vaultId },
                  search: { type: 'all', sort: 'recent' },
                });
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" disabled title="Saving needs @mv/crypto and the items endpoint">
              Save credential
            </Button>
          </div>
        </div>

        <StepIndicator current={step} onStep={goToStep} />

        <div className="mt-6 grid gap-4 xl:grid-cols-[1fr_360px]">
          <div className="flex flex-col gap-4">
            {step === 1 ? (
              <DetailsStep
                type={type}
                onType={setType}
                name={name}
                onName={setName}
                ownership={ownership}
                onOwnership={setOwnership}
                passwordRef={passwordRef}
                passwordLength={passwordLength}
                onPasswordLength={setPasswordLength}
              />
            ) : null}
            {step === 2 ? <AccessStep /> : null}
            {step === 3 ? <SecurityStep /> : null}
            {step === 4 ? <ReviewStep name={name} type={type} ownership={ownership} /> : null}

            <div className="flex justify-between">
              <Button
                variant="secondary"
                iconLeft="chevron-left"
                disabled={step === 1}
                onClick={() => {
                  goToStep(step - 1);
                }}
              >
                Back
              </Button>
              <Button
                variant="secondary"
                iconRight="chevron-right"
                disabled={step === 4}
                onClick={() => {
                  goToStep(step + 1);
                }}
              >
                Next
              </Button>
            </div>
          </div>

          <SummaryPanel name={name} type={type} ownership={ownership} passwordLength={passwordLength} />
        </div>
      </div>
    </div>
  );
}

/**
 * The stepper.
 *
 * A real <ol> with aria-current, not a row of decorated divs. Screen-reader users need to know
 * how many steps there are and which one they are on (SC 3.3.2 / 2.4.8), and the visited/unvisited
 * distinction must not be colour-only (SC 1.4.1) — hence the tick glyph on completed steps.
 */
function StepIndicator({ current, onStep }: { current: number; onStep: (step: number) => void }): ReactNode {
  return (
    <nav aria-label="Add credential steps" className="mt-6">
      <ol className="flex items-center gap-2">
        {STEPS.map((step, index) => {
          const done = step.index < current;
          const active = step.index === current;
          return (
            <li key={step.index} className="flex flex-1 items-center gap-2">
              <button
                type="button"
                aria-current={active ? 'step' : undefined}
                onClick={() => {
                  onStep(step.index);
                }}
                className="flex items-center gap-2 rounded-[var(--radius-control)] px-1 py-1"
              >
                <span
                  className={
                    active
                      ? 'grid size-7 place-items-center rounded-full bg-accent-strong text-compact font-semibold text-white'
                      : done
                        ? 'grid size-7 place-items-center rounded-full bg-success-bg text-success-fg'
                        : 'grid size-7 place-items-center rounded-full border border-border-strong text-compact text-fg-muted'
                  }
                >
                  {done ? <Icon name="check" size={14} /> : step.index}
                </span>
                <span className={active ? 'text-compact font-medium text-fg' : 'text-compact text-fg-muted'}>
                  {step.title}
                </span>
                <span className="mv-sr-only">
                  {`, step ${String(step.index)} of ${String(STEPS.length)}${done ? ', completed' : ''}`}
                </span>
              </button>
              {index < STEPS.length - 1 ? (
                <span aria-hidden="true" className="h-px flex-1 bg-hairline" />
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function DetailsStep({
  type,
  onType,
  name,
  onName,
  ownership,
  onOwnership,
  passwordRef,
  passwordLength,
  onPasswordLength,
}: {
  type: ItemType;
  onType: (next: ItemType) => void;
  name: string;
  onName: (next: string) => void;
  ownership: Ownership;
  onOwnership: (next: Ownership) => void;
  passwordRef: React.RefObject<SecretFieldHandle | null>;
  passwordLength: number;
  onPasswordLength: (next: number) => void;
}): ReactNode {
  return (
    <>
      <Card>
        <CardHeader title="Credential details" icon="info" />
        <CardBody className="flex flex-col gap-4">
          <fieldset>
            <legend className="mb-2 text-compact font-medium text-fg-secondary">Type</legend>
            <div role="radiogroup" aria-label="Credential type" className="flex flex-wrap gap-2">
              {TYPES.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={type === option.id}
                  onClick={() => {
                    onType(option.id);
                  }}
                  className={
                    type === option.id
                      ? 'flex h-9 items-center gap-2 rounded-[var(--radius-control)] border border-accent-ring bg-accent-soft px-3 text-compact font-medium text-accent-text'
                      : 'flex h-9 items-center gap-2 rounded-[var(--radius-control)] border border-border-strong px-3 text-compact text-fg-secondary hover:bg-surface-hover'
                  }
                >
                  <Icon name={option.icon} size={15} />
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          <TextField
            label="Credential name"
            value={name}
            onChange={(event) => {
              onName(event.target.value);
            }}
            placeholder="WordPress — Method Digital site"
            hint="Encrypted before it leaves this device. Our servers never see it."
          />

          <TextField label="Website URL" type="url" placeholder="https://example.com/wp-admin" />
          <TextField label="Username or email" autoComplete="off" spellCheck={false} />

          <div>
            <SecretField
              ref={passwordRef}
              label="Password"
              allowPeek
              onLengthChange={onPasswordLength}
              hint="Paste works. Generate a strong one if you do not have it already."
            />
            <div className="mt-2">
              <LengthMeter length={passwordLength} />
            </div>
            <Button
              variant="secondary"
              size="sm"
              iconLeft="rotate"
              className="mt-2"
              disabled
              title="Generation needs the CSPRNG in @mv/crypto"
            >
              Generate
            </Button>
          </div>

          {/*
            TOTP. docs/12 §4 keeps TOTP as a field on a login rather than a standalone type, which
            is the better model. Threat 7 in plan §4 has to be surfaced here, at the moment the
            user decides to store it — not in a settings page nobody reads.
          */}
          {type === 'login' ? (
            <div>
              <TextField label="One-time code secret (TOTP)" placeholder="Not available in this build" disabled />
              <p className="mt-1.5 flex gap-2 text-label text-warning-fg">
                <Icon name="alert-triangle" size={13} className="mt-0.5 shrink-0" />
                <span>
                  Storing a one-time code beside the password means anyone who can open this
                  credential has both factors. That is convenient, and it means this credential is
                  protected by one factor, not two.
                </span>
              </p>
            </div>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Organise" icon="vault" />
        <CardBody className="flex flex-col gap-4">
          <fieldset>
            <legend className="mb-2 text-compact font-medium text-fg-secondary">Ownership</legend>
            <div role="radiogroup" aria-label="Ownership" className="flex flex-wrap gap-2">
              {OWNERSHIP.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={ownership === option.id}
                  onClick={() => {
                    onOwnership(option.id);
                  }}
                  className={
                    ownership === option.id
                      ? 'h-9 rounded-[var(--radius-control)] border border-accent-ring bg-accent-soft px-3 text-compact font-medium text-accent-text'
                      : 'h-9 rounded-[var(--radius-control)] border border-border-strong px-3 text-compact text-fg-secondary hover:bg-surface-hover'
                  }
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>
          <p className="text-label text-fg-muted">
            Collections and tags are not in this slice.
          </p>
        </CardBody>
      </Card>
    </>
  );
}

function AccessStep(): ReactNode {
  return (
    <Card>
      <CardHeader title="Access permissions" icon="teams" />
      <CardBody>
        <p className="text-body text-fg-secondary">
          Sharing, access groups and per-credential grants are not in this slice. This vault has a
          single owner grant and this credential inherits it.
        </p>

        {/*
          The preset vocabulary, shown so the naming is fixed from the first commit. "Copy only",
          NEVER "Use only" (docs/12 §5.2). The explanation is the honest one from ADR 0012: the
          preset limits reveal and export, not disclosure.
        */}
        <div className="mt-4 rounded-[var(--radius-control)] border border-hairline p-3">
          <h3 className="text-compact font-medium text-fg">Permission presets</h3>
          <ul className="mt-2 flex flex-wrap gap-2">
            {['Manage', 'Edit', 'Copy only', 'View'].map((preset) => (
              <li key={preset}>
                <StatusBadge tone="info" icon="shield-check">
                  {preset}
                </StatusBadge>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-label text-fg-muted">
            <strong className="font-medium text-fg-secondary">Copy only</strong> limits revealing a
            password on screen and exporting it. It does not stop someone who holds it from reading
            what they paste — rotating the credential is the only control once a person has had
            access to it.
          </p>
        </div>
      </CardBody>
    </Card>
  );
}

function SecurityStep(): ReactNode {
  return (
    <Card>
      <CardHeader title="Security controls" icon="security" />
      <CardBody>
        <p className="text-body text-fg-secondary">
          Per-credential security policy is not in this slice. Two controls from the design are
          listed here so the naming is settled:
        </p>
        <ul className="mt-3 flex flex-col gap-3">
          <PolicyRow
            title="Require reauthentication before reveal"
            body="Revealing, copying and reading a password aloud always require your master password again. In this build that is enforced for every credential and cannot be turned off."
          />
          <PolicyRow
            title="Allow password reveal"
            body="Controls whether holders of the Copy only preset can display the password on screen. It does not make the credential unreadable to them — they can still copy it."
          />
          <PolicyRow
            title="Mark as high sensitivity"
            body="Raises the credential in rotation triage and in the offboarding report."
          />
        </ul>
        {/*
          NOTE FOR REVIEWERS: mockup 7's "Allow autofill" toggle is deliberately absent, and the
          mockup's "Allow password reveal FOR USE ONLY" has lost the trailing clause — docs/12
          §5.1 and §5.3.
        */}
      </CardBody>
    </Card>
  );
}

function PolicyRow({ title, body }: { title: string; body: string }): ReactNode {
  return (
    <li className="rounded-[var(--radius-control)] border border-hairline p-3">
      <p className="text-compact font-medium text-fg">{title}</p>
      <p className="mt-1 text-label text-fg-muted">{body}</p>
    </li>
  );
}

function ReviewStep({ name, type, ownership }: { name: string; type: ItemType; ownership: Ownership }): ReactNode {
  return (
    <Card>
      <CardHeader title="Review" icon="check-circle" />
      <CardBody>
        <dl className="divide-y divide-hairline">
          <ReviewRow label="Name">{name.length === 0 ? 'Not set' : name}</ReviewRow>
          <ReviewRow label="Type">{TYPES.find((candidate) => candidate.id === type)?.label ?? type}</ReviewRow>
          <ReviewRow label="Ownership">
            {OWNERSHIP.find((candidate) => candidate.id === ownership)?.label ?? ownership}
          </ReviewRow>
          <ReviewRow label="Shared with">Nobody — sharing is not in this slice</ReviewRow>
        </dl>
        <p className="mt-4 flex gap-2 rounded-[var(--radius-control)] border border-warning-border bg-warning-bg p-3 text-compact text-warning-fg">
          <Icon name="alert-triangle" size={15} className="mt-0.5 shrink-0" />
          <span>
            Saving is not wired up. It needs the client-side encryption module and the items
            endpoint, neither of which exists yet. Nothing you have typed will be stored.
          </span>
        </p>
      </CardBody>
    </Card>
  );
}

function ReviewRow({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <div className="flex justify-between gap-4 py-2.5 text-compact">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="text-right text-fg">{children}</dd>
    </div>
  );
}

/**
 * The right-hand summary panel from mockup 7.
 *
 * The "Security" checklist at the bottom is KEPT verbatim in spirit (docs/12 §3): "Encrypted on
 * this device" and "The credential will be encrypted before it leaves this device" are accurate
 * and are the product's core claim stated where the user can see it. The autofill line from the
 * mockup is gone; "Export disabled" stays because export is a real capability.
 */
function SummaryPanel({
  name,
  type,
  ownership,
  passwordLength,
}: {
  name: string;
  type: ItemType;
  ownership: Ownership;
  passwordLength: number;
}): ReactNode {
  return (
    <aside aria-label="Credential summary" className="mv-card h-fit p-4">
      <h2 className="text-section font-semibold text-fg">Credential summary</h2>

      <div className="mt-3 flex items-start gap-3">
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-control)] bg-accent-soft text-accent-text"
        >
          <Icon name={TYPES.find((candidate) => candidate.id === type)?.icon ?? 'lock'} size={18} />
        </span>
        <div className="min-w-0">
          <p className="truncate text-compact font-medium text-fg">
            {name.length === 0 ? 'Untitled credential' : name}
          </p>
          <p className="mt-0.5 text-label text-fg-muted">
            {OWNERSHIP.find((candidate) => candidate.id === ownership)?.label}
          </p>
        </div>
      </div>

      <h3 className="mt-5 text-label font-semibold uppercase tracking-wide text-fg-muted">
        Effective permissions
      </h3>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {/* "Copy only", never "Use only" (docs/12 §5.2). */}
        {['Manage', 'Copy only', 'View'].map((preset) => (
          <li key={preset}>
            <StatusBadge tone="info" icon="shield-check">
              {preset}
            </StatusBadge>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-label text-fg-muted">
        Shown from the design vocabulary only. In the shipped product this strip is rendered from
        the server&rsquo;s access trace, never computed here.
      </p>

      <h3 className="mt-5 text-label font-semibold uppercase tracking-wide text-fg-muted">Security</h3>
      <ul className="mt-2 flex flex-col gap-1.5">
        <SecurityLine tone="ok">Encrypted on this device</SecurityLine>
        <SecurityLine tone="ok">Password hidden by default</SecurityLine>
        <SecurityLine tone="ok">Reauthentication required before reveal</SecurityLine>
        <SecurityLine tone="off">Export disabled</SecurityLine>
        <SecurityLine tone="ok">
          {passwordLength === 0 ? 'No password entered yet' : `Password is ${String(passwordLength)} characters`}
        </SecurityLine>
      </ul>

      <p className="mt-4 flex gap-2 rounded-[var(--radius-control)] border border-info-border bg-info-bg p-3 text-label text-info-fg">
        <Icon name="shield-check" size={14} className="mt-0.5 shrink-0" />
        <span>The credential will be encrypted before it leaves this device.</span>
      </p>
    </aside>
  );
}

function SecurityLine({ tone, children }: { tone: 'ok' | 'off'; children: ReactNode }): ReactNode {
  return (
    <li className="flex items-start gap-2 text-compact">
      <Icon
        name={tone === 'ok' ? 'check-circle' : 'minus-circle'}
        size={14}
        className={tone === 'ok' ? 'mt-0.5 shrink-0 text-success-fg' : 'mt-0.5 shrink-0 text-fg-muted'}
      />
      <span className={tone === 'ok' ? 'text-fg-secondary' : 'text-fg-muted'}>{children}</span>
    </li>
  );
}
