/**
 * /vaults/:vaultId — credential table + right-hand detail drawer. Mockup 6, in Slice 1 form.
 *
 * This is the screen the whole product turns on, and it is where the mockup and the approved
 * decisions disagree most. Every deviation below is from docs/12 §5:
 *
 *   §5.1  "Launch & autofill" is REMOVED. Autofill needs the browser extension, which is out of
 *         MVP (D1 / ADR 0012), and a web page cannot type into another origin. Replaced with
 *         "Launch site", which opens the URL AND copies the password, says so, and is audited as
 *         an exposure. The word "autofill" appears nowhere in this application.
 *   §5.2  "Use only" → "Copy only", everywhere.
 *   §5.4  Clipboard copy is labelled best-effort.
 *   §5.5  The bare eye icon gets a tier-1 step-up path.
 *   §5.6  "Read secret aloud (character by character)" is added (D6).
 *
 * Slice 1 reductions (docs/12 §6): no collections sidebar, no access column, no health column, no
 * sharing, no "who has access", no security-controls toggles. The columns that remain are the
 * ones backed by plaintext operational data plus the two class-2 fields (name, username).
 *
 * DRAWER, NOT PAGE: the mockup shows a panel beside a live list, and the selection lives in a
 * validated `?item=<uuid>` search param so it is linkable and back-button-correct. A UUID in a
 * URL is fine (plan §9 puts ids there by design); the entropy guard allowlists UUIDs for exactly
 * this reason.
 */
import { useCallback, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { Button, IconButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Drawer, DrawerField, DrawerSection } from '@/components/ui/Drawer';
import { ItemStatusBadge, StatusBadge } from '@/components/StatusBadge';
import { SecretDisplay } from '@/secret-ui/SecretDisplay';
import { CopyButton, ClipboardCaveat, writeSecretToClipboard } from '@/secret-ui/CopyButton';
import { useStepUp } from '@/secret-ui/StepUpDialog';
import { recordExposure } from '@/secret-ui/exposure';
import { launchSite } from '@/lib/launch-site';
import { useAnnounce } from '@/a11y/LiveRegion';
import { formatRelative, formatAbsolute, now } from '@/lib/clock';
import { PageHeader } from '@/shell/AppShell';
import { getMockSecret, mockCan, mockItems, mockVaults } from '@/data/fixtures';
import { Secret } from '@/secret-boundary';
import type { ItemId, ItemListRow, ItemType, VaultId } from '@/types/pending';

const TYPE_LABEL: Readonly<Record<ItemType, string>> = {
  login: 'Login',
  api_key: 'API key',
  secure_note: 'Secure note',
  licence: 'Licence',
  server: 'Server',
};

const TYPE_ICON: Readonly<Record<ItemType, Parameters<typeof Icon>[0]['name']>> = {
  login: 'user',
  api_key: 'key',
  secure_note: 'requests',
  licence: 'requests',
  server: 'vault',
};

export function VaultDetailScreen(): ReactNode {
  const { vaultId } = useParams({ from: '/_app/vaults/$vaultId' });
  const search = useSearch({ from: '/_app/vaults/$vaultId' });
  const navigate = useNavigate();
  const { dialog: stepUpDialog, require: requireStepUp } = useStepUp();

  const vault = mockVaults.find((candidate) => candidate.id === vaultId);

  const items = useMemo(() => {
    const filtered = search.type === 'all' ? mockItems : mockItems.filter((item) => item.type === search.type);
    return [...filtered].sort((a, b) =>
      search.sort === 'name'
        ? a.name.localeCompare(b.name, 'en-AU')
        : (b.lastUsedAtMs ?? 0) - (a.lastUsedAtMs ?? 0),
    );
  }, [search.type, search.sort]);

  const selected = items.find((item) => item.id === search.item) ?? null;

  const select = useCallback(
    (itemId: ItemId | null) => {
      void navigate({
        to: '/vaults/$vaultId',
        params: { vaultId },
        search: (previous) => ({ ...previous, item: itemId ?? undefined }),
      });
    },
    [navigate, vaultId],
  );

  if (vault === undefined) {
    return (
      <div className="px-6 py-16 text-center">
        <p className="text-body text-fg-secondary">
          That vault does not exist, or you do not have access to it.
        </p>
        {/*
          One message for both cases, deliberately. Plan §9: out-of-tenant → 404, and in-tenant
          without `discover` → 404. Distinguishing them in the UI would leak the existence of a
          vault the viewer is not allowed to know about.
        */}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <PageHeader
          title={vault.name}
          description={vault.description}
          actions={
            <Button
              variant="primary"
              iconLeft="plus"
              onClick={() => {
                void navigate({
                  to: '/vaults/$vaultId/items/new',
                  params: { vaultId },
                  search: { step: 1 },
                });
              }}
            >
              Add credential
            </Button>
          }
        />

        <div className="flex flex-wrap items-center gap-2 px-6 pb-4">
          <StatusBadge tone="info" icon="key">
            {`${String(items.length)} credentials`}
          </StatusBadge>
          <StatusBadge tone="neutral" icon="lock">
            Not shared
          </StatusBadge>

          <div className="ml-auto flex items-center gap-2">
            <label htmlFor="mv-item-type" className="text-label text-fg-muted">
              Type
            </label>
            <select
              id="mv-item-type"
              value={search.type}
              onChange={(event) => {
                void navigate({
                  to: '/vaults/$vaultId',
                  params: { vaultId },
                  search: (previous) => ({
                    ...previous,
                    type: event.target.value as typeof search.type,
                  }),
                });
              }}
              className="h-8 rounded-[var(--radius-control)] border border-border-strong bg-surface px-2 text-compact text-fg"
            >
              <option value="all">All types</option>
              <option value="login">Login</option>
              <option value="api_key">API key</option>
              <option value="secure_note">Secure note</option>
              <option value="licence">Licence</option>
              <option value="server">Server</option>
            </select>
          </div>
        </div>

        <div className="px-6 pb-8">
          <CredentialTable items={items} selectedId={search.item ?? null} onSelect={select} vaultId={vaultId} requireStepUp={requireStepUp} />
        </div>
      </div>

      <Drawer
        open={selected !== null}
        title={selected?.name ?? ''}
        subtitle={selected === null ? undefined : TYPE_LABEL[selected.type]}
        onClose={() => {
          select(null);
        }}
      >
        {selected === null ? null : (
          <ItemDetail item={selected} vaultId={vaultId} requireStepUp={requireStepUp} />
        )}
      </Drawer>

      {stepUpDialog}
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------
 * The credential table.
 *
 * A real <table>, not a grid of divs. The mockup's layout is a data table, screen-reader users
 * navigate tables cell-by-cell with row and column headers announced, and none of that works with
 * role="grid" bolted onto flexbox.
 *
 * The ROW is not clickable. The credential NAME is a button that opens the drawer. A clickable row
 * containing three other interactive controls is unreachable by keyboard in any sensible order and
 * produces accidental activations with a trackpad.
 * ------------------------------------------------------------------------------------------ */
function CredentialTable({
  items,
  selectedId,
  onSelect,
  vaultId,
  requireStepUp,
}: {
  items: readonly ItemListRow[];
  selectedId: ItemId | null;
  onSelect: (id: ItemId | null) => void;
  vaultId: VaultId;
  requireStepUp: (request: { action: string; resourceLabel: string; tier: 1 | 2 }) => Promise<boolean>;
}): ReactNode {
  if (items.length === 0) {
    return (
      <div className="mv-card px-6 py-14 text-center">
        <p className="text-body text-fg-secondary">No credentials of this type in this vault.</p>
      </div>
    );
  }

  return (
    <div className="mv-card overflow-hidden">
      <table className="w-full border-collapse text-compact">
        <caption className="mv-sr-only">
          Credentials in this vault. Names and usernames are decrypted on this device. Use the
          buttons in each row to copy or reveal a password; each of those is recorded.
        </caption>
        <thead>
          <tr className="border-b border-hairline bg-canvas-sunken text-left">
            <Th className="w-[38%]">Name</Th>
            <Th className="w-[26%]">Username</Th>
            <Th className="w-[14%]">Type</Th>
            <Th className="w-[12%]">Last used</Th>
            <Th className="w-[10%]">
              <span className="mv-sr-only">Actions</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <CredentialRow
              key={item.id}
              item={item}
              selected={item.id === selectedId}
              onSelect={onSelect}
              vaultId={vaultId}
              requireStepUp={requireStepUp}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Th({ children, className }: { children: ReactNode; className?: string }): ReactNode {
  return (
    <th
      scope="col"
      className={`px-4 py-2.5 text-label font-medium uppercase tracking-wide text-fg-muted ${className ?? ''}`}
    >
      {children}
    </th>
  );
}

function CredentialRow({
  item,
  selected,
  onSelect,
  vaultId,
  requireStepUp,
}: {
  item: ItemListRow;
  selected: boolean;
  onSelect: (id: ItemId | null) => void;
  vaultId: VaultId;
  requireStepUp: (request: { action: string; resourceLabel: string; tier: 1 | 2 }) => Promise<boolean>;
}): ReactNode {
  const nameRef = useRef<HTMLButtonElement>(null);
  const announce = useAnnounce();

  const rotationOverdue = item.rotationDueAtMs !== null && item.rotationDueAtMs < now();

  return (
    <tr
      className={
        selected
          ? 'border-b border-hairline bg-accent-soft last:border-b-0'
          : 'border-b border-hairline last:border-b-0 hover:bg-surface-hover'
      }
    >
      {/* <th scope="row"> makes the credential name the row header, so a screen reader announces
          it before every cell in the row. Without it, "12m ago" arrives with no context. */}
      <th scope="row" className="px-4 py-2.5 text-left font-normal">
        <span className="flex items-center gap-2.5">
          <Icon name={TYPE_ICON[item.type]} size={16} className="shrink-0 text-fg-muted" />
          <button
            ref={nameRef}
            type="button"
            aria-expanded={selected}
            onClick={() => {
              onSelect(selected ? null : item.id);
            }}
            className="min-w-0 truncate rounded text-left text-compact font-medium text-fg hover:text-accent-text"
          >
            {item.name}
            <span className="mv-sr-only">
              {selected ? ' — details panel open' : ' — open details panel'}
            </span>
          </button>
          {item.sensitivity === 'high' ? <ItemStatusBadge status="high_sensitivity" /> : null}
          {rotationOverdue ? <ItemStatusBadge status="rotation_due" /> : null}
        </span>
      </th>

      <td className="max-w-0 truncate px-4 py-2.5 text-fg-secondary">{item.username}</td>
      <td className="px-4 py-2.5 text-fg-secondary">{TYPE_LABEL[item.type]}</td>
      <td className="px-4 py-2.5 text-fg-muted">
        {item.lastUsedAtMs === null ? 'Never' : formatRelative(item.lastUsedAtMs)}
      </td>

      <td className="px-4 py-2.5">
        <div className="flex items-center justify-end gap-1">
          {/* 32px targets — plan §8 raises SC 2.5.8's 24px floor for exactly these controls. */}
          <CopyButton
            getSecret={() => getMockSecret(item.id, 'password')}
            fieldLabel="Password"
            exposure={{ vaultId, itemId: item.id, fieldId: 'password', kind: 'copy' }}
            disabled={!mockCan.copy_secret}
            requestStepUp={async () =>
              requireStepUp({ action: 'copy this password', resourceLabel: item.name, tier: 1 })
            }
          />

          {/*
            "Launch site" — NOT "Launch & autofill" (docs/12 §5.1). It opens the URL and copies
            the password. Both halves are stated in the accessible name, because a user who
            expects autofill and gets a clipboard copy has a password sitting on their clipboard
            they do not know about.
          */}
          {item.uri === null ? null : (
            <IconButton
              icon="external-link"
              label={`Launch ${item.name} in a new tab and copy the password. Method Vault cannot type it in for you — you will need to paste it.`}
              variant="ghost"
              disabled={!mockCan.copy_secret}
              onClick={() => {
                void (async () => {
                  if (!(await requireStepUp({ action: 'open this site and copy the password', resourceLabel: item.name, tier: 1 }))) return;
                  const recorded = await recordExposure({
                    vaultId,
                    itemId: item.id,
                    fieldId: 'password',
                    kind: 'launch',
                  });
                  if (!recorded.ok) return;
                  const outcome = launchSite(item.uri ?? '');
                  if (outcome !== 'opened') {
                    announce('launch.blocked', {});
                    return;
                  }
                  const secret = getMockSecret(item.id, 'password');
                  if (secret !== null) await writeSecretToClipboard(secret);
                  announce('launch.opened', { label: 'Password' });
                })();
              }}
            />
          )}

          <IconButton icon="more" label={`More actions for ${item.name}`} variant="ghost" disabled title="Not in this slice" />
        </div>
      </td>
    </tr>
  );
}

/* ---------------------------------------------------------------------------------------------
 * The detail drawer body.
 * ------------------------------------------------------------------------------------------ */
function ItemDetail({
  item,
  vaultId,
  requireStepUp,
}: {
  item: ItemListRow;
  vaultId: VaultId;
  requireStepUp: (request: { action: string; resourceLabel: string; tier: 1 | 2 }) => Promise<boolean>;
}): ReactNode {
  const stepUp = useCallback(
    async (action: string) => requireStepUp({ action, resourceLabel: item.name, tier: 1 }),
    [requireStepUp, item.name],
  );

  const passwordLength = 32; // From class-2 metadata in the real product, not from the plaintext.

  return (
    <>
      {item.uri !== null ? (
        <p className="mb-3 flex items-center gap-1.5 truncate text-compact text-accent-text">
          <Icon name="external-link" size={14} className="shrink-0" />
          <span className="truncate">{item.uri}</span>
        </p>
      ) : null}

      <DrawerSection title="Credential">
        {/* Username is class-2 metadata, not a secret — copyable without step-up, but still
            audited, because a username is half a credential. */}
        <div className="rounded-[var(--radius-control)] border border-hairline bg-canvas-sunken p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-label text-fg-muted">Username</span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-body text-fg">{item.username}</span>
            <CopyButton
              getSecret={() => Secret.unsafeFromString(item.username, 'Username')}
              fieldLabel="Username"
              exposure={{ vaultId, itemId: item.id, fieldId: 'username', kind: 'copy' }}
            />
          </div>
        </div>

        <div className="mt-2">
          <SecretDisplay
            fieldLabel="Password"
            length={passwordLength}
            getSecret={() => getMockSecret(item.id, 'password')}
            exposureBase={{ vaultId, itemId: item.id, fieldId: 'password' }}
            canReveal={mockCan.reveal_secret}
            canCopy={mockCan.copy_secret}
            revealDeniedReason="Your access to this vault is Copy only, which does not include revealing passwords on screen."
            copyDeniedReason="You have view-only access to this credential."
            requestStepUp={stepUp}
          />
        </div>

        {/*
          TOTP. docs/12 §3 shows a live code with a countdown ring, and §4 confirms TOTP is a FIELD
          on a login rather than a standalone item type. It needs deriveTotp() and MV-Server-Time
          from wave 2, so it renders as an explicit placeholder rather than a fake code.

          Also note plan §4 threat 7: storing the TOTP seed beside the password collapses 2FA to
          1FA. That is a product decision that must be stated to users, and this is where it has to
          be said.
        */}
        {item.type === 'login' ? (
          <div className="mt-2 rounded-[var(--radius-control)] border border-dashed border-hairline p-3">
            <span className="text-label text-fg-muted">TOTP code</span>
            <p className="mt-1 text-compact text-fg-muted">
              Not available in this build — one-time codes need the crypto module and the
              server&rsquo;s clock.
            </p>
          </div>
        ) : null}

        <div className="mt-2">
          <ClipboardCaveat />
        </div>
      </DrawerSection>

      <DrawerSection title="Details">
        <dl>
          <DrawerField label="Type">{TYPE_LABEL[item.type]}</DrawerField>
          <DrawerField label="Ownership">
            {item.ownership === 'client_owned'
              ? 'Client-owned'
              : item.ownership === 'method_managed'
                ? 'Method-managed'
                : 'Method-owned'}
          </DrawerField>
          <DrawerField label="Sensitivity">
            <ItemStatusBadge
              status={item.sensitivity === 'high' ? 'high_sensitivity' : item.sensitivity === 'elevated' ? 'rotation_due' : 'protected'}
            />
          </DrawerField>
          <DrawerField label="Last used">
            {item.lastUsedAtMs === null ? 'Never' : formatRelative(item.lastUsedAtMs)}
          </DrawerField>
          <DrawerField label="Rotation due">
            {item.rotationDueAtMs === null ? 'Not scheduled' : formatAbsolute(item.rotationDueAtMs)}
          </DrawerField>
        </dl>
      </DrawerSection>

      <DrawerSection title="Access">
        <p className="text-compact text-fg-muted">
          Sharing, access groups and the effective-access explainer are not in this slice. This
          vault has a single owner grant.
        </p>
      </DrawerSection>

      <div className="mt-4 flex gap-2">
        <Button variant="secondary" iconLeft="requests" disabled title="Not in this slice">
          Edit credential
        </Button>
      </div>

      {/*
        Plan §5.3 consequence the edit form must honour and which is easy to discover too late:
        saving an item RE-ENCRYPTS EVERY FIELD, because an unchanged envelope's AAD would claim the
        old version_id. So the edit form has to hold the WHOLE decrypted item to save any part of
        it — which means a user who can edit the name must be able to decrypt the password.
      */}
      <p className="mt-3 text-label text-fg-muted">
        Editing re-encrypts every field of a credential, so editing requires access to all of it.
      </p>
    </>
  );
}
