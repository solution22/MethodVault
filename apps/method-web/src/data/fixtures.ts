/**
 * Static local data for the shell.
 *
 * ============================================================================================
 * NO REALISTIC SECRETS. EVER. NOT EVEN FAKE ONES THAT LOOK REAL.
 * ============================================================================================
 * CLAUDE.md: "Never write secrets to logs, analytics, URLs, crash reports, TEST FIXTURES or
 * screenshots" and "Never use real client credentials in any non-production environment."
 *
 * Every secret-shaped value below is a sentinel that is obviously not a credential — long,
 * self-describing, and impossible to mistake for a real password in a screenshot, a bug report,
 * a demo recording or a CI artefact. That last one matters: plan §10 turns CI artefacts into the
 * leak detector, and a fixture that looks like a password produces a false positive in the canary
 * scanner, which trains people to ignore it.
 *
 * Deliberately NOT using the `CANARY-<uuid>` form either — that belongs to QA's
 * `secrets-canary` Playwright project and must not collide with these.
 *
 * The client names here are the ones in the supplied mockups, which are Method Digital's real
 * clients. They are display names only, they appear in no credential, and docs/12 §4 records
 * that display names are plaintext operational data. If that is not acceptable for a demo build,
 * change the strings here — nothing else references them.
 */
import { asId } from '@/types/pending';
import type {
  AuditEventView,
  EffectiveAccess,
  ItemListRow,
  ItemId,
  OrgId,
  Uuid,
  VaultId,
  VaultListRow,
} from '@/types/pending';
import { Secret } from '@/secret-boundary';

/** Obvious, self-describing sentinel. Never a plausible password. */
const NOT_A_SECRET = (label: string): string =>
  `EXAMPLE-PLACEHOLDER-NOT-A-REAL-${label.toUpperCase().replace(/[^A-Z]/g, '')}-DO-NOT-USE`;

export const MOCK_ORG_ID = asId<OrgId>('1f0a9c74-6b2e-4d51-8a7c-2e9b4d6f1c08');

/**
 * Capability masks are computed SERVER-SIDE and their bit values come from @mv/contracts, which
 * does not exist yet. Rather than invent bit positions the fixtures cannot possibly get right,
 * every row carries this single placeholder and the screens ask a NAMED question via
 * `mockCan()` below. Wave 2 deletes both.
 */
const PENDING_ACCESS = {
  effective: 0,
  conditional: 0,
  capsVersion: 'pending',
} as unknown as EffectiveAccess;

/**
 * What the Slice 1 seeded user can do. Slice 1 grants exactly one vault-owner grant (plan §14),
 * so this is `true` for everything the shell renders — which means the DENIED states of every
 * secret affordance are currently unexercised. Flip an entry here to see them; wave 2 replaces
 * this with `hasCapability(row.access.effective, Capability.X)`.
 */
export const mockCan = {
  reveal_secret: true,
  copy_secret: true,
  view_totp: true,
  create_item: true,
  update_item: true,
  export: false,
  view_history: true,
} as const;

/**
 * Slice 1 has ONE vault (docs/12 §6: "one vault, no sharing, no client column, no access groups,
 * no health scoring, no collections sidebar"). A second is listed so the vaults screen is a list
 * rather than a single card, and so the "no access = undiscoverable" property has something to
 * demonstrate once L2's index-key name encryption is real.
 */
export const MOCK_VAULT_ID = asId<VaultId>('a1c2e3f4-5b6d-4e7f-8a9b-0c1d2e3f4a5b');

const nowIsh = 1_754_870_000_000; // fixed epoch ms so fixtures are deterministic across runs

export const mockVaults: readonly VaultListRow[] = [
  {
    id: MOCK_VAULT_ID,
    kind: 'internal',
    name: 'Method Digital',
    description: 'Internal operations, tools and infrastructure',
    itemCount: 6,
    updatedAtMs: nowIsh - 35 * 60_000,
    access: PENDING_ACCESS,
  },
  {
    id: asId<VaultId>('b2d3f4a5-6c7e-4f8a-9b0c-1d2e3f4a5b6c'),
    kind: 'client_primary',
    name: 'PRD Group',
    description: 'Web development, SEO and digital marketing',
    itemCount: 0,
    updatedAtMs: nowIsh - 26 * 60 * 60_000,
    access: PENDING_ACCESS,
  },
];

export const mockItems: readonly ItemListRow[] = [
  {
    id: asId<ItemId>('c3e4a5b6-7d8f-4a9b-8c0d-2e3f4a5b6c7d'),
    type: 'login',
    name: 'WordPress — Method Digital site',
    username: 'admin@methoddigital.example',
    uri: 'https://example.invalid/wp-admin',
    sensitivity: 'standard',
    ownership: 'method_owned',
    rotationDueAtMs: null,
    lastUsedAtMs: nowIsh - 12 * 60_000,
    access: PENDING_ACCESS,
  },
  {
    id: asId<ItemId>('d4f5b6c7-8e9a-4b0c-9d1e-3f4a5b6c7d8e'),
    type: 'login',
    name: 'Cloudflare DNS',
    username: 'ops@methoddigital.example',
    uri: 'https://example.invalid/dns',
    sensitivity: 'elevated',
    ownership: 'method_owned',
    rotationDueAtMs: null,
    lastUsedAtMs: nowIsh - 60 * 60_000,
    access: PENDING_ACCESS,
  },
  {
    id: asId<ItemId>('e5a6c7d8-9f0b-4c1d-8e2f-4a5b6c7d8e9f'),
    type: 'api_key',
    name: 'Google Analytics 4 service account',
    username: 'analytics@methoddigital.example',
    uri: null,
    sensitivity: 'standard',
    ownership: 'method_owned',
    rotationDueAtMs: null,
    lastUsedAtMs: nowIsh - 2 * 60 * 60_000,
    access: PENDING_ACCESS,
  },
  {
    id: asId<ItemId>('f6b7d8e9-0a1c-4d2e-9f3a-5b6c7d8e9f0a'),
    type: 'login',
    name: 'Meta Business Suite',
    username: 'social@methoddigital.example',
    uri: 'https://example.invalid/business',
    sensitivity: 'standard',
    ownership: 'method_owned',
    rotationDueAtMs: nowIsh - 4 * 24 * 60 * 60_000,
    lastUsedAtMs: nowIsh - 24 * 60 * 60_000,
    access: PENDING_ACCESS,
  },
  {
    id: asId<ItemId>('a7c8e9f0-1b2d-4e3f-8a4b-6c7d8e9f0a1b'),
    type: 'server',
    name: 'cPanel production',
    username: 'md_admin',
    uri: null,
    sensitivity: 'high',
    ownership: 'method_owned',
    rotationDueAtMs: null,
    lastUsedAtMs: nowIsh - 25 * 60 * 60_000,
    access: PENDING_ACCESS,
  },
  {
    id: asId<ItemId>('b8d9f0a1-2c3e-4f4a-9b5c-7d8e9f0a1b2c'),
    type: 'secure_note',
    name: 'Office alarm and door codes',
    username: '—',
    uri: null,
    sensitivity: 'high',
    ownership: 'method_owned',
    rotationDueAtMs: null,
    lastUsedAtMs: nowIsh - 3 * 24 * 60 * 60_000,
    access: PENDING_ACCESS,
  },
];

/**
 * The "decrypted" secret for an item.
 *
 * In the real product this comes from @mv/crypto after an authorised local decrypt. Here it is
 * constructed on demand and never cached, which happens to be exactly the right lifecycle: the
 * Secret should be created at the point of use and die with the component.
 */
export function getMockSecret(itemId: ItemId, field: 'password' | 'totp'): Secret | null {
  const item = mockItems.find((candidate) => candidate.id === itemId);
  if (item === undefined) return null;
  if (field === 'totp') return null; // TOTP needs deriveTotp() from @mv/crypto.
  return Secret.unsafeFromString(NOT_A_SECRET('password'), 'Password');
}

export const mockAuditEvents: readonly AuditEventView[] = [
  {
    id: asId<Uuid>('11111111-1111-4111-8111-111111111111'),
    atMs: nowIsh - 9 * 60_000,
    action: 'vault.unlocked',
    outcome: 'success',
    actorDisplayName: 'Sabrina',
    targetKind: 'vault',
    redacted: false,
    targetName: 'Method Digital',
  },
  {
    id: asId<Uuid>('22222222-2222-4222-8222-222222222222'),
    atMs: nowIsh - 12 * 60_000,
    action: 'item.revealed',
    outcome: 'success',
    actorDisplayName: 'Sabrina',
    targetKind: 'item',
    redacted: false,
    targetName: 'WordPress — Method Digital site',
  },
  {
    id: asId<Uuid>('33333333-3333-4333-8333-333333333333'),
    atMs: nowIsh - 48 * 60_000,
    action: 'item.copied',
    outcome: 'denied',
    actorDisplayName: 'Tom Richards',
    targetKind: 'item',
    redacted: false,
    targetName: 'cPanel production',
  },
  {
    // A redacted row. Present, not omitted — plan §9. The UI must show that something happened
    // and withhold only the identity.
    id: asId<Uuid>('44444444-4444-4444-8444-444444444444'),
    atMs: nowIsh - 3 * 60 * 60_000,
    action: 'grant.changed',
    outcome: 'success',
    actorDisplayName: null,
    targetKind: 'collection',
    redacted: true,
    targetName: null,
  },
  {
    id: asId<Uuid>('55555555-5555-4555-8555-555555555555'),
    atMs: nowIsh - 5 * 60 * 60_000,
    action: 'device.verified',
    outcome: 'success',
    actorDisplayName: 'James',
    targetKind: 'device',
    redacted: false,
    targetName: 'MacBook Pro — Chrome',
  },
  {
    id: asId<Uuid>('66666666-6666-4666-8666-666666666666'),
    atMs: nowIsh - 26 * 60 * 60_000,
    action: 'item.created',
    outcome: 'success',
    actorDisplayName: 'Sabrina',
    targetKind: 'item',
    redacted: false,
    targetName: 'Office alarm and door codes',
  },
];

/** Rows the viewer may not see at all. Rendered as a count, never as placeholder rows. */
export const mockOmittedAuditCount = 3;
