/**
 * The 4-up stat tile row that sits under the page header on mockups 2, 3, 4 and 5.
 *
 * Slice 1 note: the mockups' tiles count things that do not exist yet (client vaults, shared,
 * needs attention). Only counts backed by PLAINTEXT OPERATIONAL columns (docs/12 §4) can be
 * server-computed; anything derived from decrypted material is client-side and out of Slice 1.
 * `caption` exists so a tile can say where its number came from when that is not obvious.
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon } from './Icon';
import type { IconName } from './Icon';

export interface StatTileProps {
  readonly label: string;
  readonly value: string | number;
  readonly icon: IconName;
  readonly caption?: string;
  /** Renders as a link-styled tile with a chevron, per mockup 3. */
  readonly onActivate?: () => void;
  readonly tone?: 'default' | 'warning';
}

export function StatTile({ label, value, icon, caption, onActivate, tone = 'default' }: StatTileProps): ReactNode {
  const inner = (
    <>
      <span
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-[var(--radius-control)]',
          tone === 'warning' ? 'bg-warning-bg text-warning-fg' : 'bg-accent-soft text-accent-text',
        )}
      >
        <Icon name={icon} size={19} />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-label text-fg-muted">{label}</span>
        <span className="block text-2xl font-semibold leading-8 text-fg">{value}</span>
        {caption !== undefined ? (
          <span className="block truncate text-label text-fg-muted">{caption}</span>
        ) : null}
      </span>
    </>
  );

  if (onActivate !== undefined) {
    return (
      <button
        type="button"
        onClick={onActivate}
        className="mv-card flex w-full items-center gap-3 p-4 text-left hover:bg-surface-hover"
      >
        {inner}
        <Icon name="chevron-right" size={16} className="ml-auto shrink-0 text-fg-muted" />
      </button>
    );
  }

  return <div className="mv-card flex items-center gap-3 p-4">{inner}</div>;
}

export function StatTileRow({ children }: { children: ReactNode }): ReactNode {
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}
