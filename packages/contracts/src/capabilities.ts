/**
 * The Method Vault capability vocabulary — FROZEN.
 *
 * There are exactly **16** capabilities (plan §6, ADR 0012 / decision D1).
 * `autofill` was removed because a web application cannot type a credential
 * into another origin, and shipping an unenforceable capability would make an
 * administrator believe a grantee cannot learn a secret when they can.
 *
 * Its bit is **reserved, not reclaimed**. Bit 2 is permanently unavailable.
 * A future browser extension reintroduces `autofill` at bit 2 under a NEW
 * `policy_version`; it must never be renumbered into a bit that an already
 * issued grant means something else by. Renumbering an issued bitmask is a
 * silent privilege change, which is why the reservation is encoded here as
 * data and asserted by the preset snapshot test rather than left as a comment.
 *
 * Bit numbers are part of the wire contract. They may never be reordered.
 */
import { z } from "zod";

/**
 * Capability identifiers in bit order. Exactly 16 entries.
 * Reordering this array is a breaking policy change.
 */
export const CAPABILITIES = [
  "discover",
  "view_metadata",
  "copy_username",
  "copy_secret",
  "reveal_secret",
  "view_totp",
  "edit",
  "view_history",
  "create",
  "move",
  "delete",
  "share",
  "export",
  "manage_access",
  "approve",
  "transfer_ownership",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

export const CAPABILITY_COUNT = 16 as const;

/**
 * Capability → bit index. Bit 2 is absent: it belongs to the retired
 * `autofill` identifier and must stay absent.
 */
export const CAPABILITY_BIT: Readonly<Record<Capability, number>> = Object.freeze({
  discover: 0,
  view_metadata: 1,
  // bit 2 — RESERVED, see RESERVED_CAPABILITY_BITS
  copy_username: 3,
  copy_secret: 4,
  reveal_secret: 5,
  view_totp: 6,
  edit: 7,
  view_history: 8,
  create: 9,
  move: 10,
  delete: 11,
  share: 12,
  export: 13,
  manage_access: 14,
  approve: 15,
  transfer_ownership: 16,
});

/**
 * Retired identifiers whose bits may never be reused for a different meaning.
 * A reserved bit set in any mask is a hard validation failure.
 */
export const RESERVED_CAPABILITY_BITS: Readonly<Record<string, number>> = Object.freeze({
  /** Removed by decision D1 / ADR 0012. Reinstating it requires a new policy_version. */
  autofill: 2,
});

export const RESERVED_CAPABILITY_MASK: number = Object.values(RESERVED_CAPABILITY_BITS).reduce(
  (m, bit) => (m | (1 << bit)) >>> 0,
  0,
);

/** Highest bit index in use or reserved. */
export const HIGHEST_CAPABILITY_BIT = 16 as const;

/** Union of every live capability bit. Reserved bits are NOT included. */
export const ALL_CAPABILITIES_MASK: number = CAPABILITIES.reduce(
  (m, c) => (m | (1 << CAPABILITY_BIT[c])) >>> 0,
  0,
);

/** Bit index → capability, for decoding. */
export const CAPABILITY_BY_BIT: Readonly<Record<number, Capability>> = Object.freeze(
  Object.fromEntries(CAPABILITIES.map((c) => [CAPABILITY_BIT[c], c])) as Record<number, Capability>,
);

export const CapabilitySchema = z.enum(CAPABILITIES);

/** Thrown by the assert helpers. Carries bit numbers only — never a mask value from a body. */
export class CapabilityMaskError extends Error {
  readonly offendingBits: readonly number[];
  constructor(message: string, offendingBits: readonly number[]) {
    super(message);
    this.name = "CapabilityMaskError";
    this.offendingBits = offendingBits;
  }
}

/** Bits set in `mask` that are neither live nor addressable as a capability. */
export function invalidBitsOf(mask: number): number[] {
  const bad: number[] = [];
  for (let bit = 0; bit < 32; bit += 1) {
    const set = ((mask >>> bit) & 1) === 1;
    if (!set) continue;
    if (CAPABILITY_BY_BIT[bit] === undefined) bad.push(bit);
  }
  return bad;
}

export function isUint32(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
}

export function isValidCapabilityMask(mask: number): boolean {
  return isUint32(mask) && ((mask & ~ALL_CAPABILITIES_MASK) >>> 0) === 0;
}

/**
 * Validate a uint32 capability mask. Names the offending bits, and names the
 * reserved identifier explicitly so "someone renumbered autofill" is a
 * legible failure rather than a mysterious extra permission.
 */
export function assertCapabilityMask(mask: number): number {
  if (!isUint32(mask)) {
    throw new CapabilityMaskError("capability mask must be a uint32 integer", []);
  }
  const bad = invalidBitsOf(mask);
  if (bad.length === 0) return mask >>> 0;
  const reservedNames = Object.entries(RESERVED_CAPABILITY_BITS)
    .filter(([, bit]) => bad.includes(bit))
    .map(([name, bit]) => `${name} (bit ${bit}, reserved)`);
  const unknown = bad
    .filter((bit) => !Object.values(RESERVED_CAPABILITY_BITS).includes(bit))
    .map((bit) => `bit ${bit}`);
  throw new CapabilityMaskError(
    `capability mask sets non-capability bits: ${[...reservedNames, ...unknown].join(", ")}`,
    bad,
  );
}

export function encodeCapabilities(caps: Iterable<Capability>): number {
  let mask = 0;
  for (const c of caps) {
    const bit = CAPABILITY_BIT[c];
    if (bit === undefined) throw new CapabilityMaskError(`unknown capability: ${String(c)}`, []);
    mask = (mask | (1 << bit)) >>> 0;
  }
  return mask;
}

/** Decode to capability names in canonical (bit) order. Reserved/unknown bits throw. */
export function decodeCapabilities(mask: number): Capability[] {
  assertCapabilityMask(mask);
  return CAPABILITIES.filter((c) => ((mask >>> CAPABILITY_BIT[c]) & 1) === 1);
}

export function hasCapability(mask: number, cap: Capability): boolean {
  return ((mask >>> CAPABILITY_BIT[cap]) & 1) === 1;
}

export function unionMasks(...masks: readonly number[]): number {
  return masks.reduce((a, b) => (a | b) >>> 0, 0) >>> 0;
}

/** `allow & ceiling & ~deny` — the shape of plan §6 step 7. Deny always wins. */
export function applyDeny(allow: number, deny: number): number {
  return (allow & ~deny) >>> 0;
}

export function applyCeiling(mask: number, ceiling: number): number {
  return (mask & ceiling) >>> 0;
}

/** Zod schema for a capability bitmask on the wire. */
export const CapabilityMaskSchema = z
  .number()
  .int()
  .min(0)
  .max(0xffffffff)
  .superRefine((mask, ctx) => {
    const bad = invalidBitsOf(mask);
    if (bad.length > 0) {
      ctx.addIssue({
        code: "custom",
        message: `capability mask sets non-capability bits: ${bad.join(", ")}`,
      });
    }
  });

/** Renders a mask as `{capability: boolean}` for the effective-access explainer. */
export function toCapabilityRecord(mask: number): Record<Capability, boolean> {
  const out = {} as Record<Capability, boolean>;
  for (const c of CAPABILITIES) out[c] = hasCapability(mask, c);
  return out;
}
