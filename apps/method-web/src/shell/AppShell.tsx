/**
 * The application frame: sidebar + top bar + main region.
 *
 * Landmark structure is explicit, because the shell is what a screen-reader user navigates by:
 *   <nav aria-label="Main">      the sidebar
 *   <header>                     the top bar (banner landmark)
 *   <main id="mv-main">          the routed content
 *   <aside>                      the detail drawer, when a screen opens one
 * Plus a skip link, which is SC 2.4.1 and is genuinely useful here — the sidebar is seven links
 * and the top bar is three controls before any content.
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Outlet, useRouterState } from '@tanstack/react-router';
import { readBooleanPreference, writeBooleanPreference } from '@/platform/persistence-allowlist';
import { useLock } from '@/lock/LockProvider';
import { useAnnounce } from '@/a11y/LiveRegion';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { IdleWarningBanner } from './IdleWarningBanner';

export function AppShell(): ReactNode {
  const [collapsed, setCollapsed] = useState(() => readBooleanPreference('sidebarCollapsed', false));
  const { state, idleMsRemaining, lockNow, dismissIdleWarning } = useLock();
  const announce = useAnnounce();
  const routePattern = useRouterState({ select: (s) => s.matches.at(-1)?.routeId ?? null });

  const toggleCollapsed = useCallback(() => {
    setCollapsed((previous) => {
      const next = !previous;
      writeBooleanPreference('sidebarCollapsed', next);
      return next;
    });
  }, []);

  const warning = state.kind === 'unlocked' && state.idleWarningActive;

  useEffect(() => {
    if (!warning || idleMsRemaining === null) return;
    announce('lock.idleWarning', { seconds: Math.ceil(idleMsRemaining / 1000) });
    // Deliberately keyed on `warning` alone so this fires ONCE when the warning opens, not on
    // every countdown tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warning]);

  return (
    <div className="flex h-full min-h-0 bg-canvas">
      <a href="#mv-main" className="mv-sr-only mv-skip-link">
        Skip to main content
      </a>

      <Sidebar collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />

        {warning ? (
          <IdleWarningBanner
            msRemaining={idleMsRemaining ?? 0}
            onStayUnlocked={dismissIdleWarning}
            onLockNow={() => {
              lockNow('user_requested');
            }}
          />
        ) : null}

        <main id="mv-main" tabIndex={-1} className="min-h-0 flex-1 overflow-hidden">
          {/*
            The boundary sits INSIDE the shell, not around it. A render failure in a screen must
            not take out the navigation and the lock control — a user whose screen crashed still
            needs to be able to lock their vault.
          */}
          <ErrorBoundary code="UI_ROUTE_FAILED" {...(routePattern !== null ? { routePattern } : {})}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}

/**
 * Standard page header. Used by every screen so the h1, the description and the action slot are
 * consistent — and so there is exactly one h1 per page (SC 1.3.1).
 */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}): ReactNode {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 px-6 pb-4 pt-6">
      <div className="min-w-0">
        <h1 className="text-page-title font-semibold tracking-tight text-fg">{title}</h1>
        {description !== undefined ? (
          <p className="mt-1 text-body text-fg-secondary">{description}</p>
        ) : null}
      </div>
      {actions !== undefined ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
