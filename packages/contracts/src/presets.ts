/**
 * The seven access presets — FROZEN CODE CONSTANTS.
 *
 * Presets are deliberately NOT database rows (plan R7): a DB-writable
 * preset→capability map is a privilege-escalation surface, because anyone with
 * write access to that table can silently redefine what an issued grant means.
 * Changing a preset ships a new `policy_version` plus a migration inserting a
 * `policy_versions` row — never a row edit.
 *
 * `Use only` is renamed **Copy only** (decision D1 / ADR 0012): without a
 * browser extension there is no "use without seeing", so the preset is named
 * for what it actually permits.
 *
 * The 7 × 16 matrix is mirrored in `presets.snapshot.json`. Any change to a
 * preset fails `presets.snapshot.test.ts`, which forces a Security review
 * through CODEOWNERS rather than letting a mask drift in a routine PR.
 */
import { z } from "zod";
import {
  CAPABILITIES,
  CAPABILITY_BIT,
  RESERVED_CAPABILITY_BITS,
  encodeCapabilities,
  type Capability,
} from "./capabilities.js";

/**
 * Monotonic policy version. Every `access_grants` row is stamped with the
 * version it was authored under, so a vocabulary change can never silently
 * reinterpret an existing mask.
 */
export const POLICY_VERSION = 1 as const;
export const POLICY_VERSION_LABEL = "mv-policy-v1" as const;

export const PRESET_IDS = [
  "no_access",
  "copy_only",
  "view",
  "edit",
  "contributor",
  "manager",
  "owner",
] as const;

export type PresetId = (typeof PRESET_IDS)[number];

export const PresetIdSchema = z.enum(PRESET_IDS);

export interface PresetDefinition {
  readonly id: PresetId;
  /** Stable message id. The client owns all user-facing wording (plan §8). */
  readonly messageId: `preset.${PresetId}`;
  readonly capabilities: readonly Capability[];
  readonly mask: number;
}

function preset(id: PresetId, capabilities: readonly Capability[]): PresetDefinition {
  return Object.freeze({
    id,
    messageId: `preset.${id}` as const,
    capabilities: Object.freeze([...capabilities]),
    mask: encodeCapabilities(capabilities),
  });
}

const NO_ACCESS: readonly Capability[] = [];

/**
 * Copy only — obtain the credential via the clipboard, never on screen.
 * Receives class-3 envelopes (ADR 0012): this is an audit-signal and
 * shoulder-surfing distinction, NOT a confidentiality boundary.
 */
const COPY_ONLY: readonly Capability[] = [
  "discover",
  "view_metadata",
  "copy_username",
  "copy_secret",
  "view_totp",
];

/** View — reveal and copy permitted, including history; no modification. */
const VIEW: readonly Capability[] = [...COPY_ONLY, "reveal_secret", "view_history"];

/** Edit — View plus updating existing items. No create/move/delete. */
const EDIT: readonly Capability[] = [...VIEW, "edit"];

/** Contributor — manage content lifecycle; no access administration, no export. */
const CONTRIBUTOR: readonly Capability[] = [...EDIT, "create", "move", "delete"];

/**
 * Manager — content plus scoped access administration.
 * `export` is deliberately withheld: bulk extraction is the highest-value
 * exfiltration path and belongs to the scope owner (docs/04 "export, sharing
 * and access management are denied by default"; plan §9 tier-2 step-up).
 */
const MANAGER: readonly Capability[] = [...CONTRIBUTOR, "share", "manage_access", "approve"];

/** Owner — full scoped authority. */
const OWNER: readonly Capability[] = [...CAPABILITIES];

export const PRESETS: Readonly<Record<PresetId, PresetDefinition>> = Object.freeze({
  no_access: preset("no_access", NO_ACCESS),
  copy_only: preset("copy_only", COPY_ONLY),
  view: preset("view", VIEW),
  edit: preset("edit", EDIT),
  contributor: preset("contributor", CONTRIBUTOR),
  manager: preset("manager", MANAGER),
  owner: preset("owner", OWNER),
});

export const PRESET_LIST: readonly PresetDefinition[] = Object.freeze(
  PRESET_IDS.map((id) => PRESETS[id]),
);

export function presetMask(id: PresetId): number {
  return PRESETS[id].mask;
}

/** The 7 × 16 matrix, row-major in `PRESET_IDS` × `CAPABILITIES` order. */
export function presetMatrix(): boolean[][] {
  return PRESET_IDS.map((p) =>
    CAPABILITIES.map((c) => ((PRESETS[p].mask >>> CAPABILITY_BIT[c]) & 1) === 1),
  );
}

/**
 * The exact byte string hashed to produce `POLICY_DIGEST_SHA256`.
 *
 * Deliberately hand-rolled and line-oriented: no JSON, no canonicalisation
 * library, nothing whose serialisation can change under a dependency bump.
 * `packages/db` stores this digest in `policy_versions.checksum`; the API
 * refuses to start if the stored digest and the code constants disagree.
 */
export function canonicalPolicyDigestInput(): string {
  const lines: string[] = [];
  lines.push("MV-POLICY-DIGEST");
  lines.push("digest_version=1");
  lines.push(`policy_version=${POLICY_VERSION}`);
  lines.push(`policy_version_label=${POLICY_VERSION_LABEL}`);
  lines.push(`capability_count=${CAPABILITIES.length}`);
  lines.push("capabilities:");
  for (const c of CAPABILITIES) lines.push(`  ${c}=${CAPABILITY_BIT[c]}`);
  lines.push("reserved:");
  for (const [name, bit] of Object.entries(RESERVED_CAPABILITY_BITS).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    lines.push(`  ${name}=${bit}`);
  }
  lines.push("presets:");
  for (const id of PRESET_IDS) {
    lines.push(`  ${id}=0x${PRESETS[id].mask.toString(16).padStart(8, "0")}`);
  }
  return lines.join("\n") + "\n";
}

/**
 * SHA-256 (hex, lowercase) of `canonicalPolicyDigestInput()`.
 *
 * Held as a literal so that `@mv/contracts` needs no hashing dependency and
 * works unchanged in a browser bundle. Verified by the snapshot test and by
 * migration 0004, which inserts the same value into `policy_versions`.
 */
export const POLICY_DIGEST_SHA256 =
  "74f761bb04d2d91d6752c425c39948e716e09372109da9d4b10a33c4e503ea95" as const;
