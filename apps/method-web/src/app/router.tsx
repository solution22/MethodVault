/**
 * The route tree — plan §8.
 *
 * CODE-BASED, not file-based. File-based routing generates `routeTree.gen.ts` at build time via a
 * Vite plugin. A generated, machine-written file is the last place you want the guard composition
 * to live in a product where the guard chain is part of the security narrative: it cannot be
 * reviewed in a diff, and CODEOWNERS cannot meaningfully protect it. This tree is explicit and
 * readable top to bottom.
 *
 * GUARDS COMPOSE ON LAYOUT ROUTES AS: requireAuth → requireOrgKind → requireUnlocked.
 * See src/auth/guards.ts for the standing caveat that all three are COSMETIC — the server
 * authorises every operation independently (plan §8).
 *
 * SEARCH PARAMS are validated through `safeSearch()` (src/app/search-params.ts), which is the
 * single chokepoint where the schema is parsed AND the high-entropy assertion runs. An ESLint
 * rule requires `validateSearch` to be a call expression so no route can bypass it.
 *
 * ROUTES NOT IN SLICE 1 render <NotInThisSlice> and are listed here in full, because the route
 * tree IS the information architecture and a half-tree invites someone to invent the other half.
 */
import { createRootRouteWithContext, createRoute, createRouter, Outlet, redirect } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { NotInThisSlice } from '@/components/NotInThisSlice';
import { AppShell } from '@/shell/AppShell';
import { requireAuth, requireOrgKind, requireUnlocked } from '@/auth/guards';
import type { LockState } from '@/lock/machine';
import { SignInScreen } from '@/routes/auth/SignInScreen';
import { DeviceEnrolScreen } from '@/routes/auth/DeviceEnrolScreen';
import { LockedScreen } from '@/routes/LockedScreen';
import { VaultsListScreen } from '@/routes/vaults/VaultsListScreen';
import { VaultDetailScreen } from '@/routes/vaults/VaultDetailScreen';
import { NewItemWizard } from '@/routes/vaults/NewItemWizard';
import { ActivityScreen } from '@/routes/ActivityScreen';
import { WrongOriginScreen } from '@/routes/WrongOriginScreen';
import {
  activitySearchSchema,
  authSearchSchema,
  newItemSearchSchema,
  safeSearch,
  vaultDetailSearchSchema,
  vaultsSearchSchema,
} from './search-params';

/**
 * Router context.
 *
 * The lock state is read through a GETTER, not passed as a value. A snapshot captured when the
 * router was created would let a guard pass on the strength of an unlock that has since expired.
 */
export interface RouterContext {
  getLockState: () => LockState;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
});

/**
 * The root route renders ONLY the outlet plus an error boundary.
 *
 * <LiveRegionProvider> and <LockProvider> deliberately sit ABOVE <RouterProvider> in main.tsx,
 * not here. Two reasons:
 *   1. The requireUnlocked guard runs in beforeLoad, outside React, and reads the lock state
 *      through src/lock/lock-state-ref.ts. If the provider were inside the router, the guard
 *      would be reading state owned by the thing it is guarding.
 *   2. Idle timing, the tab-close handler and the BroadcastChannel must survive every navigation
 *      and every route-level error. A provider mounted inside the route tree is remounted by a
 *      root error boundary reset, which would silently restart the idle timer.
 */
function RootLayout(): ReactNode {
  return (
    <ErrorBoundary>
      <Outlet />
    </ErrorBoundary>
  );
}

/* ---------------------------------------------------------------------------------------------
 * /auth/* — PUBLIC. No guard. Reachable while anonymous, and reachable while locked.
 * ------------------------------------------------------------------------------------------ */
const authLayout = createRoute({
  getParentRoute: () => rootRoute,
  id: '_auth',
  component: () => <Outlet />,
});

const signInRoute = createRoute({
  getParentRoute: () => authLayout,
  path: '/auth/sign-in',
  validateSearch: safeSearch(authSearchSchema, '/auth/sign-in'),
  component: SignInScreen,
});

const deviceEnrolRoute = createRoute({
  getParentRoute: () => authLayout,
  path: '/auth/device-enrol',
  validateSearch: safeSearch(authSearchSchema, '/auth/device-enrol'),
  component: DeviceEnrolScreen,
});

const authCallbackRoute = createRoute({
  getParentRoute: () => authLayout,
  path: '/auth/callback',
  component: () => (
    <NotInThisSlice
      title="Sign-in callback"
      route="/auth/callback"
      stage="Slice 1, with the real OIDC session exchange"
      summary="Receives the identity provider's response and exchanges it for a first-party opaque session token. There are no JWTs in this product (plan §3)."
    />
  ),
});

const authInviteRoute = createRoute({
  getParentRoute: () => authLayout,
  path: '/auth/invite/$token',
  component: () => (
    <NotInThisSlice
      title="Accept invitation"
      route="/auth/invite/:token"
      stage="Stage 4, with client portal onboarding"
      summary="Invitations are deferred past MVP (plan R7). Note the token in this path is the one route parameter that IS credential-shaped, and it will need explicit handling in the entropy guard's allowlist plus a one-time, short-lived, single-use design."
    />
  ),
});

const authRecoverRoute = createRoute({
  getParentRoute: () => authLayout,
  path: '/auth/recover',
  component: () => (
    <NotInThisSlice
      title="Account recovery"
      route="/auth/recover"
      stage="Stage 5"
      summary="Recovery uses the organisation's offline recovery kit or another enrolled device. There is no reset link, because we cannot read the vault (plan §5.6)."
    />
  ),
});

/* ---------------------------------------------------------------------------------------------
 * /locked — requireAuth ONLY. Deliberately NOT behind requireUnlocked, which would be circular.
 * ------------------------------------------------------------------------------------------ */
const lockedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/locked',
  validateSearch: safeSearch(authSearchSchema, '/locked'),
  beforeLoad: ({ location }) => {
    requireAuth(location.href);
  },
  component: LockedScreen,
});

const wrongOriginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/wrong-origin',
  component: WrongOriginScreen,
});

/**
 * /portal/* on the STAFF origin. Not a portal implementation — an explainer.
 * The portal is a separate origin and separate deployment (plan §8, R5). Nothing may be added
 * under this path.
 */
const portalBoundaryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/portal/$',
  component: WrongOriginScreen,
});

/* ---------------------------------------------------------------------------------------------
 * The authenticated staff application.
 *
 * THE GUARD CHAIN LIVES HERE, ON THE LAYOUT, IN ORDER. Every screen below inherits it, so no
 * individual route can forget one.
 * ------------------------------------------------------------------------------------------ */
const appLayout = createRoute({
  getParentRoute: () => rootRoute,
  id: '_app',
  beforeLoad: ({ context, location }) => {
    requireAuth(location.href);
    requireOrgKind('method');
    requireUnlocked(context.getLockState, location.href);
  },
  component: AppShell,
});

const indexRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/',
  // Slice 1's landing screen is /vaults, not /home — /home is the Stage 2 dashboard (mockup 1).
  beforeLoad: () => {
    throw redirect({ to: '/vaults', search: { kind: 'all', sort: 'recent' } });
  },
  component: () => null,
});

const homeRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/home',
  component: () => (
    <NotInThisSlice
      title="Vault control centre"
      route="/home"
      stage="Stage 2"
      summary="The dashboard from mockup 1: security posture, vault access breakdown, pending approvals, live activity. Most of it depends on client-side health scoring and on sharing, neither of which exists in Slice 1."
    />
  ),
});

const vaultsIndexRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/vaults/',
  validateSearch: safeSearch(vaultsSearchSchema, '/vaults'),
  component: VaultsListScreen,
});

const vaultDetailRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/vaults/$vaultId',
  validateSearch: safeSearch(vaultDetailSearchSchema, '/vaults/$vaultId'),
  component: VaultDetailScreen,
});

const collectionDetailRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/vaults/$vaultId/collections/$collectionId',
  component: () => (
    <NotInThisSlice
      title="Collection"
      route="/vaults/:vaultId/collections/:collectionId"
      stage="Stage 2"
      summary="Collections exist in the data model from migration 0002 but have no UI in Slice 1 (docs/12 §6: no collections sidebar)."
    />
  ),
});

const newItemRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/vaults/$vaultId/items/new',
  validateSearch: safeSearch(newItemSearchSchema, '/vaults/$vaultId/items/new'),
  component: NewItemWizard,
});

const itemDetailRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/vaults/$vaultId/items/$itemId',
  /*
   * The item detail is a DRAWER on the vault screen, not a page (mockup 6). This route exists so
   * a deep link from an email, an audit row or a bookmark resolves, and it forwards to the drawer
   * URL. Keeping both shapes rendering independently would mean maintaining two item views.
   */
  beforeLoad: ({ params }) => {
    throw redirect({
      to: '/vaults/$vaultId',
      params: { vaultId: params.vaultId },
      search: { item: params.itemId, type: 'all' as const, sort: 'recent' as const },
    });
  },
  component: () => null,
});

const activityRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/activity',
  validateSearch: safeSearch(activitySearchSchema, '/activity'),
  component: ActivityScreen,
});

/** Routes that exist in plan §8 but are not built. Declared, so the IA is complete. */
function placeholder(path: string, title: string, stage: string, summary?: string) {
  return createRoute({
    getParentRoute: () => appLayout,
    path,
    component: () => (
      <NotInThisSlice title={title} route={path} stage={stage} {...(summary !== undefined ? { summary } : {})} />
    ),
  });
}

const notBuiltRoutes = [
  placeholder('/clients', 'Clients', 'Stage 4', 'Client organisations, portal users and handover (mockup 3).'),
  placeholder('/clients/$clientId/overview', 'Client overview', 'Stage 4'),
  placeholder('/clients/$clientId/vaults', 'Client vaults', 'Stage 4'),
  placeholder('/clients/$clientId/people', 'Client people', 'Stage 4'),
  placeholder('/clients/$clientId/portal', 'Client portal management', 'Stage 4'),
  placeholder('/clients/$clientId/handover', 'Client handover', 'Stage 4'),
  placeholder(
    '/access/teams',
    'Teams & Access',
    'Stage 2',
    'Access groups, the Inherited/Direct badges and the effective-access explainer (mockup 4). The explainer must render the server\'s nine-step trace, never a client-side computation (plan §6).',
  ),
  placeholder('/access/individuals', 'Individual access', 'Stage 2'),
  placeholder('/access/roles', 'Permission presets', 'Stage 2', 'Presets are frozen code constants under a policy_version, never database rows (plan R7).'),
  placeholder('/access/policies', 'Access policies', 'Stage 3'),
  placeholder('/access/reviews', 'Access reviews', 'Stage 5', 'Deferred past MVP (plan R7).'),
  placeholder('/requests', 'Access requests', 'Stage 5', 'Two-person approval, risk pills and duration-bounded grants (mockup 5).'),
  placeholder('/requests/$requestId', 'Access request', 'Stage 5'),
  placeholder('/security', 'Security', 'Stage 2', 'Recovery public-key fingerprint, key log, device attestations and the org key continuity view (plan §5.6).'),
  placeholder('/settings/profile', 'Profile', 'Stage 2'),
  placeholder('/settings/devices', 'Devices', 'Slice 1.5', 'Device and session management are demanded by the threat model but appear in no route in docs/00 — added by plan amendment R12.'),
  placeholder('/settings/sessions', 'Sessions', 'Slice 1.5'),
  placeholder('/settings/recovery', 'Recovery', 'Stage 5'),
];

/* ------------------------------------------------------------------------------------------ */

const routeTree = rootRoute.addChildren([
  authLayout.addChildren([signInRoute, deviceEnrolRoute, authCallbackRoute, authInviteRoute, authRecoverRoute]),
  lockedRoute,
  wrongOriginRoute,
  portalBoundaryRoute,
  appLayout.addChildren([
    indexRoute,
    homeRoute,
    vaultsIndexRoute,
    vaultDetailRoute,
    collectionDetailRoute,
    newItemRoute,
    itemDetailRoute,
    activityRoute,
    ...notBuiltRoutes,
  ]),
]);

export function createAppRouter(getLockState: () => LockState) {
  return createRouter({
    routeTree,
    context: { getLockState },
    defaultPreload: false,
    /*
     * defaultPreload is OFF.
     *
     * Preloading on hover fetches ciphertext and capability masks for routes the user has not
     * chosen to visit. In an ordinary app that is a latency win; here it means the audit log and
     * the access-generation counters record reads the user never performed, and it widens the
     * set of key envelopes fetched into memory during an unlocked session for no security
     * benefit. Turn it on per-route if a specific screen justifies it.
     */
    defaultStaleTime: 0,
    scrollRestoration: true,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
