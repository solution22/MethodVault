/**
 * Key-envelope and vault-creation endpoints (plan §5.6, §9).
 *
 *   POST /api/v1/vaults                                  create vault + both keys + envelopes
 *   POST /api/v1/key-envelopes                           publish wrapped keys
 *   GET  /api/v1/key-envelopes?protectedKeyId=…          fetch the caller's wrapped keys
 *
 * Vault creation is atomic and carries the recovery envelopes in the same
 * request. It has to: a `vault_keys` row without a live `org_recovery` envelope
 * raises at COMMIT via a deferred constraint trigger (plan §5.6, Slice 1
 * criterion 19), so a two-step "create the key, wrap it later" flow would
 * simply fail. That is the intended shape — the invariant is structural, not a
 * code path anyone can forget.
 *
 * The server stores `wrapped_key` under a KMS second wrap and returns the
 * caller's original bytes on read (criterion 22). No wire field describes that;
 * it is invisible to the client by construction.
 */
import { z } from "zod";

import { WrapAlgorithmSchema, WrappedKeySchema } from "../envelope.js";
import {
  ProtectedKeyKindSchema,
  RecipientKindSchema,
  VaultKeyKindSchema,
  VaultKindSchema,
} from "../enums.js";
import { InstantSchema, UuidSchema } from "../primitives.js";
import { CapsSchema, FreshnessSchema } from "./common.js";
import { NameEnvelopeSchema } from "./vault-index.js";

/**
 * Blind uniqueness token: `HMAC(bidx_key, NFKC-casefold(name))`, 32 bytes.
 *
 * The one deliberate exception to "no searchable encryption" (plan §7). It
 * restores a `UNIQUE` constraint the server could not otherwise enforce and
 * leaks equality **within one key scope only**:
 *   - `vaults.name_bidx`      → keyed by the org directory bidx key (uniqueness across the org)
 *   - `collections.name_bidx` → keyed by that vault's index bidx key (uniqueness within the vault)
 * A vault name cannot use the vault's own index key for its token, because
 * uniqueness must be comparable across vaults that do not share a key.
 */
export const BlindIndexTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, "blind index token must be 32 bytes of unpadded base64url");

/** One wrapped key, addressed to exactly one recipient. */
export const KeyEnvelopeSubmissionSchema = z.discriminatedUnion("recipientKind", [
  z.strictObject({
    envelopeId: UuidSchema,
    recipientKind: z.literal("user"),
    recipientUserId: UuidSchema,
    /** Must belong to the recipient, be unrevoked, and be in THIS organisation. */
    recipientPublicKeyId: UuidSchema,
    /** Sender authentication — HPKE `mode_auth` binds the wrapper's identity. */
    senderPublicKeyId: UuidSchema,
    wrapAlg: WrapAlgorithmSchema,
    wrappedKey: WrappedKeySchema,
  }),
  z.strictObject({
    envelopeId: UuidSchema,
    recipientKind: z.literal("group"),
    recipientGroupId: UuidSchema,
    recipientPublicKeyId: UuidSchema,
    senderPublicKeyId: UuidSchema,
    wrapAlg: WrapAlgorithmSchema,
    wrappedKey: WrappedKeySchema,
  }),
  z.strictObject({
    envelopeId: UuidSchema,
    recipientKind: z.literal("org_recovery"),
    /** The org's active X25519 recovery key. Fingerprint is shown at `/security`. */
    orgRecoveryKeyId: UuidSchema,
    senderPublicKeyId: UuidSchema,
    wrapAlg: WrapAlgorithmSchema,
    wrappedKey: WrappedKeySchema,
  }),
]);
export type KeyEnvelopeSubmission = z.infer<typeof KeyEnvelopeSubmissionSchema>;

/** A vault key plus, mandatorily, its recovery envelope and the creator's own envelope. */
export const VaultKeySubmissionSchema = z
  .strictObject({
    keyId: UuidSchema,
    kind: VaultKeyKindSchema,
    /** Envelope wrapped to the creator's own account public key. */
    selfEnvelope: KeyEnvelopeSubmissionSchema,
    /** Envelope wrapped to the organisation's recovery public key. Not optional. */
    recoveryEnvelope: KeyEnvelopeSubmissionSchema,
  })
  .superRefine((v, ctx) => {
    if (v.selfEnvelope.recipientKind !== "user") {
      ctx.addIssue({ code: "custom", path: ["selfEnvelope"], message: "selfEnvelope must be wrapped to a user" });
    }
    if (v.recoveryEnvelope.recipientKind !== "org_recovery") {
      ctx.addIssue({
        code: "custom",
        path: ["recoveryEnvelope"],
        message: "recoveryEnvelope must be wrapped to the organisation recovery key",
      });
    }
  });

/**
 * Create vault. `organisationId` is deliberately absent: the org is derived
 * from the session, and a client that supplies one is ignored rather than
 * obeyed (Slice 1 criterion 3).
 */
export const CreateVaultRequestSchema = z
  .strictObject({
    vaultId: UuidSchema,
    kind: VaultKindSchema,
    nameEnvelope: NameEnvelopeSchema,
    nameBidx: BlindIndexTokenSchema,
    indexKey: VaultKeySubmissionSchema,
    contentKey: VaultKeySubmissionSchema,
  })
  .superRefine((v, ctx) => {
    if (v.indexKey.kind !== "index") {
      ctx.addIssue({ code: "custom", path: ["indexKey"], message: "indexKey.kind must be 'index'" });
    }
    if (v.contentKey.kind !== "content") {
      ctx.addIssue({ code: "custom", path: ["contentKey"], message: "contentKey.kind must be 'content'" });
    }
    if (v.indexKey.keyId === v.contentKey.keyId) {
      ctx.addIssue({ code: "custom", message: "index and content keys must be distinct" });
    }
  });
export type CreateVaultRequest = z.infer<typeof CreateVaultRequestSchema>;

export const CreateVaultResponseSchema = z.strictObject({
  vaultId: UuidSchema,
  kind: VaultKindSchema,
  indexKeyId: UuidSchema,
  contentKeyId: UuidSchema,
  createdAt: InstantSchema,
  caps: CapsSchema,
  freshness: FreshnessSchema,
  etag: z.string().max(64),
});

/** Bulk publication of wrapped keys (sharing, rewrap, device enrolment). */
export const PublishKeyEnvelopesRequestSchema = z.strictObject({
  protectedKeyKind: ProtectedKeyKindSchema,
  protectedKeyId: UuidSchema,
  envelopes: z.array(KeyEnvelopeSubmissionSchema).min(1).max(200),
});
export type PublishKeyEnvelopesRequest = z.infer<typeof PublishKeyEnvelopesRequestSchema>;

/**
 * A key envelope as returned to its recipient. `wrappedKey` is the client's
 * original submitted bytes; the KMS second wrap is applied and removed
 * server-side and is never visible here.
 */
export const KeyEnvelopeResponseSchema = z.strictObject({
  envelopeId: UuidSchema,
  protectedKeyKind: ProtectedKeyKindSchema,
  protectedKeyId: UuidSchema,
  recipientKind: RecipientKindSchema,
  recipientUserId: UuidSchema.nullable(),
  recipientGroupId: UuidSchema.nullable(),
  orgRecoveryKeyId: UuidSchema.nullable(),
  recipientPublicKeyId: UuidSchema.nullable(),
  senderPublicKeyId: UuidSchema,
  wrapAlg: WrapAlgorithmSchema,
  wrappedKey: WrappedKeySchema,
  createdAt: InstantSchema,
  revokedAt: InstantSchema.nullable(),
});
export type KeyEnvelopeResponse = z.infer<typeof KeyEnvelopeResponseSchema>;

export const KeyEnvelopeListResponseSchema = z.strictObject({
  items: z.array(KeyEnvelopeResponseSchema).max(500),
  freshness: FreshnessSchema,
});

export const KeyEnvelopeQuerySchema = z.strictObject({
  protectedKeyId: UuidSchema.optional(),
  protectedKeyKind: ProtectedKeyKindSchema.optional(),
  /** Only ever "self" in Slice 1: a caller cannot enumerate another subject's wrapped keys. */
  recipient: z.literal("self").default("self"),
});
