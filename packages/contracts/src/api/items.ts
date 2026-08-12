/**
 * Ciphertext-bearing item endpoints (plan §9, Slice 1 scope).
 *
 *   POST /api/v1/vaults/{vaultId}/items          create item + version 1
 *   POST /api/v1/items/{itemId}/versions         new version
 *   GET  /api/v1/items/{itemId}                  read item (current version)
 *
 * Saving an item **re-encrypts every field**: an unchanged envelope's AAD would
 * still claim the previous `version_id`. That is a deliberate accepted cost
 * (plan §5.3) and it is why the create and new-version bodies have the same
 * shape — there is no partial update.
 */
import { z } from "zod";

import {
  FieldEnvelopeListSchema,
  FieldIdSchema,
  IndexEnvelopeSchema,
  ItemTypeSchema,
  isFieldIdValidFor,
  FIELD_CLASS_SECRET,
  FIELD_CLASS_HISTORY,
  WithheldFieldSchema,
} from "../envelope.js";
import { ItemOwnershipSchema, ItemSensitivitySchema } from "../enums.js";
import { InstantSchema, UuidSchema } from "../primitives.js";
import {
  CapsSchema,
  FreshnessSchema,
  RevisionSchema,
  VersionAuthenticitySchema,
  VersionIdSchema,
  pageOf,
} from "./common.js";

/**
 * Non-secret operational metadata carried in plaintext. Each field is here
 * because the server must evaluate it for lifecycle, ordering or authorisation
 * and none of them can identify a client system, account, person or credential.
 * There is deliberately **no name, username or URL column** — those live inside
 * the class-2 index envelope.
 */
export const ItemOperationalSchema = z.strictObject({
  type: ItemTypeSchema,
  ownership: ItemOwnershipSchema,
  sensitivity: ItemSensitivitySchema,
  /** When the underlying credential is next due for rotation. Supplied by the client's clock port, never `now()`. */
  rotationDueAt: InstantSchema.nullable(),
  /** Optional collection placement. A single collection in Slice 1; M:N is deferred. */
  collectionId: UuidSchema.nullable(),
});

/** The payload of one item version: exactly one index envelope plus its field envelopes. */
export const VersionPayloadSchema = z
  .strictObject({
    /** Client-generated UUIDv7. Bound into every envelope's AAD. */
    versionId: VersionIdSchema,
    indexEnvelope: IndexEnvelopeSchema,
    fields: FieldEnvelopeListSchema,
    authenticity: VersionAuthenticitySchema,
  })
  .superRefine((v, ctx) => {
    for (const f of v.fields) {
      if (f.fieldClass !== FIELD_CLASS_SECRET && f.fieldClass !== FIELD_CLASS_HISTORY) {
        ctx.addIssue({
          code: "custom",
          path: ["fields"],
          message: "only class 3 and class 4 envelopes may appear in fields; class 1/2 go in indexEnvelope",
        });
        break;
      }
    }
  });

export const CreateItemRequestSchema = z
  .strictObject({
    /** Client-chosen item id (UUIDv7) so create is idempotent under retry. */
    itemId: UuidSchema,
    operational: ItemOperationalSchema,
    version: VersionPayloadSchema,
  })
  .superRefine((body, ctx) => {
    for (const f of body.version.fields) {
      if (!isFieldIdValidFor(body.operational.type, f.fieldId)) {
        ctx.addIssue({
          code: "custom",
          path: ["version", "fields"],
          message: `field ${f.fieldId} is not in the registry for item type ${body.operational.type}`,
        });
      }
    }
  });
export type CreateItemRequest = z.infer<typeof CreateItemRequestSchema>;

/**
 * New version. `If-Match: "<revision>"` is mandatory; a missing precondition is
 * 428 and a stale one is 409 (plan §9). The body never carries the expected
 * revision — a header and a body field would be two sources of truth.
 */
export const CreateVersionRequestSchema = z.strictObject({
  version: VersionPayloadSchema,
  /** Operational metadata changes ride with the version so history stays coherent. */
  operational: ItemOperationalSchema.optional(),
});
export type CreateVersionRequest = z.infer<typeof CreateVersionRequestSchema>;

/** A version as returned. Withheld class-3 fields arrive as leaf hashes, not omissions. */
export const VersionResponseSchema = z.strictObject({
  versionId: VersionIdSchema,
  versionNo: RevisionSchema,
  prevVersionId: UuidSchema.nullable(),
  createdAt: InstantSchema,
  createdByUserId: UuidSchema,
  indexEnvelope: IndexEnvelopeSchema,
  fields: FieldEnvelopeListSchema,
  withheldFields: z.array(WithheldFieldSchema).max(64),
  authenticity: VersionAuthenticitySchema,
});
export type VersionResponse = z.infer<typeof VersionResponseSchema>;

export const ItemResponseSchema = z.strictObject({
  itemId: UuidSchema,
  vaultId: UuidSchema,
  operational: ItemOperationalSchema,
  revision: RevisionSchema,
  createdAt: InstantSchema,
  updatedAt: InstantSchema,
  deletedAt: InstantSchema.nullable(),
  currentVersion: VersionResponseSchema,
  caps: CapsSchema,
  freshness: FreshnessSchema,
  /** Value for `If-Match` on the next mutation. */
  etag: z.string().max(64),
});
export type ItemResponse = z.infer<typeof ItemResponseSchema>;

/** Item list row. Carries the index envelope so the client can build its local search index. */
export const ItemSummarySchema = z.strictObject({
  itemId: UuidSchema,
  vaultId: UuidSchema,
  operational: ItemOperationalSchema,
  revision: RevisionSchema,
  updatedAt: InstantSchema,
  currentVersionId: VersionIdSchema,
  indexEnvelope: IndexEnvelopeSchema,
  caps: CapsSchema,
});
export type ItemSummary = z.infer<typeof ItemSummarySchema>;

export const ItemListResponseSchema = pageOf(ItemSummarySchema);

/**
 * Reveal is a separate, step-up-gated read. It returns the class-3 envelopes
 * the list endpoint withholds, and writes an `exposure_event` synchronously in
 * the same transaction (plan §7).
 */
export const RevealRequestSchema = z.strictObject({
  fieldIds: z.array(FieldIdSchema).min(1).max(64),
  /** Which action the caller is performing. Determines the exposure kind recorded. */
  intent: z.enum(["reveal_secret", "copy_secret", "view_totp", "read_aloud", "export"]),
});
export type RevealRequest = z.infer<typeof RevealRequestSchema>;

export const RevealResponseSchema = z.strictObject({
  itemId: UuidSchema,
  versionId: VersionIdSchema,
  fields: FieldEnvelopeListSchema,
  /** Id of the exposure event written for this read. Displayed in the activity view. */
  exposureEventId: UuidSchema,
  freshness: FreshnessSchema,
});
export type RevealResponse = z.infer<typeof RevealResponseSchema>;
