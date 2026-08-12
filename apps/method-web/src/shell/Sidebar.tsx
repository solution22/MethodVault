/**
 * The 240px collapsible sidebar from mockup 1.
 *
 * Nav order is fixed by docs/12 §1 ("The nav matches docs/00 exactly"): Home, Vaults, Clients,
 * Teams & Access, Requests, Activity, Security. Six of the seven are not in Slice 1; they route
 * to <NotInThisSlice> rather than being hidden, so the guard chain and the information
 * architecture are both real from the first commit and later stages are infill rather than
 * rework (docs/12 §6).
 *
 * Items that lead to an unbuilt screen are marked visibly and in their accessible name. Silently
 * routing a user to a placeholder is a worse experience than telling them first.
 */
import type { ReactNode } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';
import { cn } from '@/lib/cn';
import { Icon } from '@/components/ui/Icon';
import type { IconName } from '@/components/ui/Icon';
import { MethodDigitalWordmark, ProductMark } from './Wordmark';

interface NavItem {
  readonly to: string;
  readonly label: string;
  readonly icon: IconName;
  readonly inSlice1: boolean;
}

const NAV: readonly NavItem[] = [
  { to: '/home', label: 'Home', icon: 'home', inSlice1: false },
  { to: '/vaults', label: 'Vaults', icon: 'vault', inSlice1: true },
  { to: '/clients', label: 'Clients', icon: 'clients', inSlice1: false },
  { to: '/access/teams', label: 'Teams & Access', icon: 'teams', inSlice1: false },
  { to: '/requests', label: 'Requests', icon: 'requests', inSlice1: false },
  { to: '/activity', label: 'Activity', icon: 'activity', inSlice1: true },
  { to: '/security', label: 'Security', icon: 'security', inSlice1: false },
];

export function Sidebar({
  collapsed,
  onToggleCollapsed,
}: {
  collapsed: boolean;
  onToggleCollapsed: () => void;
}): ReactNode {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  return (
    <nav
      aria-label="Main"
      className={cn(
        'flex shrink-0 flex-col border-r border-hairline bg-canvas',
        collapsed ? 'w-[var(--spacing-sidebar-collapsed)]' : 'w-[var(--spacing-sidebar)]',
      )}
    >
      <div className={cn('flex h-[var(--spacing-topbar)] items-center', collapsed ? 'justify-center' : 'px-4')}>
        <Link to="/vaults" className="rounded-[var(--radius-control)]">
          <ProductMark collapsed={collapsed} />
          <span className="mv-sr-only">Method Vault — go to vaults</span>
        </Link>
      </div>

      <ul className="flex flex-1 flex-col gap-0.5 px-2 py-2">
        {NAV.map((item) => {
          const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
          return (
            <li key={item.to}>
              <Link
                to={item.to}
                // aria-current is what tells a screen reader which nav item is the current page.
                // The violet fill alone is a colour-only signal (SC 1.4.1); the left bar and
                // aria-current are the non-colour halves.
                aria-current={active ? 'page' : undefined}
                aria-label={item.inSlice1 ? undefined : `${item.label} (not built in this slice)`}
                className={cn(
                  'relative flex h-10 items-center gap-3 rounded-[var(--radius-control)] px-3 text-body',
                  collapsed && 'justify-center px-0',
                  active
                    ? 'bg-accent-soft font-medium text-accent-text'
                    : 'text-fg-secondary hover:bg-surface-hover hover:text-fg',
                )}
              >
                {active ? (
                  <span aria-hidden="true" className="absolute left-0 top-2 h-6 w-[3px] rounded-r bg-accent" />
                ) : null}
                <Icon name={item.icon} size={18} />
                {collapsed ? null : (
                  <>
                    <span className="truncate">{item.label}</span>
                    {item.inSlice1 ? null : (
                      <span
                        aria-hidden="true"
                        title="Not built in this slice"
                        className="ml-auto size-1.5 shrink-0 rounded-full bg-fg-disabled"
                      />
                    )}
                  </>
                )}
              </Link>
            </li>
          );
        })}
      </ul>

      <div className={cn('border-t border-hairline p-4', collapsed && 'px-2')}>
        <MethodDigitalWordmark collapsed={collapsed} />
      </div>

      <div className="border-t border-hairline p-2">
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          className={cn(
            'flex h-9 w-full items-center gap-2 rounded-[var(--radius-control)] px-3 text-compact text-fg-muted',
            'hover:bg-surface-hover hover:text-fg',
            collapsed && 'justify-center px-0',
          )}
        >
          <Icon name={collapsed ? 'chevron-right' : 'chevrons-left'} size={16} />
          {collapsed ? <span className="mv-sr-only">Expand sidebar</span> : <span>Collapse</span>}
        </button>
      </div>
    </nav>
  );
}
