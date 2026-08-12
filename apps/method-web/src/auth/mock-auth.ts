/**
 * MOCK authentication state. Slice 1 wave 1 only — replaced by the real session exchange in
 * wave 2 (plan §14: "Endpoints: session exchange/org/heartbeat/step-up …").
 *
 * IT IS DELIBERATELY IN-MEMORY ONLY.
 *
 * Not because a mock could not persist, but because persisting it would teach the codebase the
 * wrong shape. The real session is an opaque 256-bit token in a host-only, HttpOnly,
 * SameSite=Lax cookie the JavaScript cannot read (plan §3, §8). A mock backed by localStorage
 * would produce components that read the session synchronously from storage, and every one of
 * them would need rewriting — and one of them would be missed.
 *
 * Consequence you will notice immediately: reloading signs you out. That is correct. Refresh
 * always lands locked (plan §8), and in wave 1 there is no cookie to keep you signed in.
 */
import type { OrgId, UserId } from '@/types/pending';
import { asId } from '@/types/pending';

/**
 * Which kind of organisation the active membership is in. Drives the requireOrgKind guard.
 *
 * `client` users do not belong in this application AT ALL — they belong on the portal origin
 * (plan §8, R5). A client-org session reaching app.methodvault.<domain> is a routing bug or an
 * attack, and the guard says so rather than rendering a degraded staff UI.
 */
export type OrgKind = 'method' | 'client';

export interface MockSession {
  readonly userId: UserId;
  readonly displayName: string;
  readonly email: string;
  readonly activeOrgId: OrgId;
  readonly activeOrgName: string;
  readonly activeOrgKind: OrgKind;
  /** Device enrolment is a separate step from sign-in (plan §14 criterion 2). */
  readonly deviceEnrolled: boolean;
}

const MOCK_SESSION: MockSession = {
  userId: asId<UserId>('7b3f1d2e-0c44-4b0a-9f21-5a6d8e0c1a33'),
  displayName: 'Sabrina',
  email: 'sabrina@solution22.com.au',
  activeOrgId: asId<OrgId>('1f0a9c74-6b2e-4d51-8a7c-2e9b4d6f1c08'),
  activeOrgName: 'Method Digital',
  activeOrgKind: 'method',
  deviceEnrolled: false,
};

type Listener = () => void;

let session: MockSession | null = null;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** useSyncExternalStore subscribe. */
export function subscribeToSession(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSession(): MockSession | null {
  return session;
}

export function mockSignIn(): MockSession {
  session = MOCK_SESSION;
  emit();
  return session;
}

export function mockEnrolDevice(): void {
  if (session === null) return;
  session = { ...session, deviceEnrolled: true };
  emit();
}

export function mockSignOut(): void {
  session = null;
  emit();
}

/**
 * Org switch. Locks the vault (plan §8 lists org switch as a lock trigger) — the caller is
 * responsible for dispatching LOCK_REQUESTED with reason 'org_switch'; this function only moves
 * the session, so the ordering is visible at the call site rather than hidden in here.
 */
export function mockSwitchOrg(orgId: OrgId, orgName: string, kind: OrgKind): void {
  if (session === null) return;
  session = { ...session, activeOrgId: orgId, activeOrgName: orgName, activeOrgKind: kind };
  emit();
}
