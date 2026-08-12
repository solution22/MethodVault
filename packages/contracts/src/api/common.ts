/**
 * Shared request/response pieces for the Slice 1 API surface.
 *
 * Two invariants run through every schema here:
 *
 *  - **The client never computes capabilities.** Every row carries `allowed`
 *    and `conditional` masks plus a `capsVersion` produced by the same server
 *    resolver that authorises writes (plan §6). A `capsVersion` the client
 *    does not recognise renders everything disabled.
 *  - **Ids are derived, not accepted.** `orgId` is taken from the session,
 *    never from a body. Where a body field would duplicate a URL parameter it
 *    is simply absent; a value present in two places is a disagreement waiting
 *    to happen (plan §9, Slice 1 criterion 3).
 */
import { z } from "zod";

import { CapabilityMaskSchema } from "../capabilities.js";
import { POLICY_VERSION } from "../presets.js";
import { InstantSchema, UuidSchema } from "../primitives.js";

/** Per-row capability envelope attached to every list and detail response. */
export const CapsSchema = z.strictObject({
  /** Effective capability bitmask: `allow & ceiling & ~deny`. */
  allowed: CapabilityMaskSchema,
  /** Capabilities whose contributing grants carry conditions (step-up, approval, time). */
  conditional: CapabilityMaskSchema,
  /** Integer policy version the masks were resolved under. Unknown ⇒ disable everything. */
  capsVersion: z.number().int().min(1),
});
export type Caps = z.infer<typeof CapsSchema>;

export const CURRENT_CAPS_VERSION = POLICY_VERSION;

/**
 * Freshness block mirrored from the response headers, so a cached or replayed
 * body carries its own provenance. Headers remain the transport; this is the
 * correctness backstop (plan §9).
 */
export const FreshnessSchema = z.strictObject({
  accessGeneration: z.number().int().min(0),
  serverTime: InstantSchema,
  policyVersion: z.number().int().min(1),
});
export type Freshness = z.infer<typeof FreshnessSchema>;

/** Cursor pagination. Never name-ordered: the server cannot read names (plan §7). */
export const PageQuerySchema = z.strictObject({
  limit: z.number().int().min(1).max(500).default(100),
  cursor: z.string().max(200).optional(),
});

export function pageOf<T extends z.ZodTypeAny>(item: T) {
  return z.strictObject({
    items: z.array(item),
    nextCursor: z.string().max(200).nullable(),
    /** Rows omitted because the caller lacks `discover`. Present so an audit tool is never silently wrong. */
    omittedCount: z.number().int().min(0),
  });
}

/** Server-assigned revision used with `If-Match`. Monotonic per item. */
export const RevisionSchema = z.number().int().min(0);

/** Client-generated UUIDv7. Doubles as the idempotency anchor via `UNIQUE(item_id, version_id)`. */
export const VersionIdSchema = UuidSchema;

/** Ed25519 detached signature, base64url (64 bytes). */
export const SignatureSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{86}$/, "signature must be 64 bytes of unpadded base64url");

/** SHA-256 Merkle root over per-field leaves, base64url (32 bytes). */
export const MerkleRootSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, "merkle root must be 32 bytes of unpadded base64url");

/**
 * The signed struct binding a version to its author (plan §5.4).
 * The digest is a **Merkle root**, not a flat concatenation, so a reader who is
 * withheld class-3 fields can still verify the signature from the supplied
 * leaf hashes (adjudication L1).
 */
export const VersionAuthenticitySchema = z.strictObject({
  authorKeyId: UuidSchema,
  signature: SignatureSchema,
  merkleRoot: MerkleRootSchema,
  /** Client wall clock at signing, milliseconds. Advisory; the server records its own time. */
  clientTsMs: z.number().int().min(0),
  prevVersionId: UuidSchema.nullable(),
});
export type VersionAuthenticity = z.infer<typeof VersionAuthenticitySchema>;
