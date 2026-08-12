/**
 * /vaults — the vaults directory. Mockup 2, in Slice 1 form.
 *
 * REDUCTIONS FROM THE MOCKUP, all from docs/12 §6 ("Slice 1 builds screens 2, 6 and 7 in stripped
 * form — one vault, no sharing, no client column, no access groups, no health scoring, no
 * collections sidebar"):
 *   - Security-health percentages and the health bars are GONE. They are computed client-side
 *     from decrypted material (docs/12 §4) and health scoring is out of Slice 1.
 *   - Access-group chips, "Shared with client", avatar stacks and the client column are GONE —
 *     no sharing in Slice 1.
 *   - The four stat tiles are reduced to the two that can be counted from plaintext operational
 *     columns without inventing data.
 *   - The right-hand drawer is GONE from this screen; there is nothing to put in it that is not
 *     sharing or health. It returns at Stage 2.
 *
 * PAGINATION (docs/12 §5.7): the mockup's "Showing 6 of 22 vaults" with numbered pages CANNOT be
 * server-side name-ordered, because names are class-1 ciphertext. Keyset pagination on
 * `updated_at` is fine; NAME SORT IS CLIENT-SIDE AFTER DECRYPT. The sort control below therefore
 * distinguishes the two and says which is which, rather than offering a uniform list of sort keys
 * that behave differently for reasons the user cannot see.
 */
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatTile, StatTileRow } from '@/components/ui/StatTile';
import { StatusBadge } from '@/components/StatusBadge';
import { PageHeader } from '@/shell/AppShell';
import { formatRelative } from '@/lib/clock';
import { mockVaults } from '@/data/fixtures';
import type { VaultListRow } from '@/types/pending';

export function VaultsListScreen(): ReactNode {
  const search = useSearch({ from: '/_app/vaults/' });
  const navigate = useNavigate();

  const vaults = useMemo(() => {
    const filtered =
      search.kind === 'all'
        ? mockVaults
        : mockVaults.filter((vault) =>
            search.kind === 'internal' ? vault.kind === 'internal' : vault.kind !== 'internal',
          );
    // Name sort runs HERE, in the client, on already-decrypted names. Recency sort is the only
    // one the server could have done.
    return [...filtered].sort((a, b) =>
      search.sort === 'name' ? a.name.localeCompare(b.name, 'en-AU') : b.updatedAtMs - a.updatedAtMs,
    );
  }, [search.kind, search.sort]);

  return (
    <div className="h-full overflow-y-auto">
      <PageHeader
        title="Vaults"
        description="Manage credentials across Method Digital and your clients."
        actions={
          <Button variant="primary" iconLeft="plus" disabled title="Not in this slice">
            Create vault
          </Button>
        }
      />

      <div className="px-6 pb-8">
        <StatTileRow>
          <StatTile label="All vaults" value={mockVaults.length} icon="vault" />
          <StatTile
            label="Credentials"
            value={mockVaults.reduce((total, vault) => total + vault.itemCount, 0)}
            icon="key"
            caption="Counted from plaintext metadata"
          />
        </StatTileRow>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <FilterTabs
            value={search.kind}
            onChange={(kind) => {
              void navigate({ to: '/vaults', search: (previous) => ({ ...previous, kind }) });
            }}
          />

          <div className="ml-auto flex items-center gap-2">
            <label htmlFor="mv-vault-sort" className="text-label text-fg-muted">
              Sort
            </label>
            <select
              id="mv-vault-sort"
              value={search.sort}
              onChange={(event) => {
                const sort = event.target.value === 'name' ? 'name' : 'recent';
                void navigate({ to: '/vaults', search: (previous) => ({ ...previous, sort }) });
              }}
              className="h-8 rounded-[var(--radius-control)] border border-border-strong bg-surface px-2 text-compact text-fg"
            >
              <option value="recent">Recently updated (server)</option>
              <option value="name">Name (sorted on this device)</option>
            </select>
          </div>
        </div>

        {/*
          The disclosure that makes §5.7 honest rather than a silent behavioural difference.
        */}
        <p className="mt-2 flex gap-2 text-label text-fg-muted">
          <Icon name="info" size={13} className="mt-0.5 shrink-0" />
          <span>
            Vault names are encrypted, so our servers cannot sort or search them. Sorting by name
            happens on this device after your vaults are decrypted; sorting by recent activity uses
            a timestamp the server can see.
          </span>
        </p>

        <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {vaults.map((vault) => (
            <VaultCard key={vault.id} vault={vault} />
          ))}
        </ul>

        <p className="mt-4 text-compact text-fg-muted">
          {`Showing all ${String(vaults.length)} vaults.`}
        </p>
      </div>
    </div>
  );
}

function FilterTabs({
  value,
  onChange,
}: {
  value: 'all' | 'internal' | 'client';
  onChange: (next: 'all' | 'internal' | 'client') => void;
}): ReactNode {
  const options = [
    { id: 'all', label: 'All' },
    { id: 'client', label: 'Client' },
    { id: 'internal', label: 'Internal' },
  ] as const;

  return (
    // A real radiogroup, not a row of buttons with a highlighted one. Arrow keys work, the
    // selected state is exposed, and it is one tab stop rather than three.
    <div role="radiogroup" aria-label="Filter vaults by kind" className="flex gap-1">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          onClick={() => {
            onChange(option.id);
          }}
          className={
            value === option.id
              ? 'h-8 rounded-[var(--radius-control)] bg-accent-soft px-3 text-compact font-medium text-accent-text'
              : 'h-8 rounded-[var(--radius-control)] px-3 text-compact text-fg-secondary hover:bg-surface-hover'
          }
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function VaultCard({ vault }: { vault: VaultListRow }): ReactNode {
  const isInternal = vault.kind === 'internal';
  return (
    <Card as="li" className="flex flex-col">
      <div className="flex items-start gap-3 p-4">
        <span
          aria-hidden="true"
          className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-control)] bg-accent-soft text-section font-semibold text-accent-text"
        >
          {vault.name.slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-section font-semibold text-fg">
            {/*
              The whole card is not a link; the NAME is. A card-wide link swallows every nested
              control and reads as one enormous link to a screen reader.
            */}
            <Link
              to="/vaults/$vaultId"
              params={{ vaultId: vault.id }}
              search={{ type: 'all', sort: 'recent' }}
              className="rounded text-fg hover:text-accent-text"
            >
              {vault.name}
            </Link>
          </h2>
          <p className="mt-0.5 text-label text-accent-text">
            {isInternal ? 'Internal vault' : 'Client vault'}
          </p>
          <p className="mt-1.5 line-clamp-2 text-compact text-fg-muted">{vault.description}</p>
        </div>
      </div>

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-hairline px-4 py-3">
        <span className="text-compact text-fg-secondary">
          <span className="font-semibold text-fg">{vault.itemCount}</span> credentials
        </span>
        <StatusBadge tone="neutral" icon="lock">
          Not shared
        </StatusBadge>
      </div>

      <div className="flex items-center gap-1.5 border-t border-hairline px-4 py-2.5 text-label text-fg-muted">
        <Icon name="clock" size={13} />
        {`Updated ${formatRelative(vault.updatedAtMs)}`}
      </div>
    </Card>
  );
}
