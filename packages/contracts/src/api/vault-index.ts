/**
 * Vault index bundle — `GET /api/v1/vaults/{vaultId}/index`.
 *
 * One request returns everything the client needs to build its local, hashed
 * search index and render the tree: the class-1 name envelopes for the vault
 * and its collections, and one class-2 index envelope per item. No class-3
 * bytes ever appear here — a metadata-only reader must receive **zero** class-3
 * bytes across an entire session (Slice 1 criterion 18).
 *
 * Server-side name ordering is impossible by design: the server cannot read a
 * name. The affected entities are bounded (vaults ≤ 500/org, collections ≤
 * 1000/vault) precisely so the whole bundle can be fetched and sorted client
 * side (plan §7).
 */
import { z } from "zod";

import { EnvelopeBytesSchema, FIELD_CLASS_TREE, parseEnvelopeHeader } from "../envelope.js";
import { VaultKindSchema } from "../enums.js";
import { InstantSchema, UuidSchema } from "../primitives.js";
import { CapsSchema, FreshnessSchema } from "./common.js";
import { ItemSummarySchema } from "./items.js";

/** Bounds that make client-side sort and dedupe viable. Enforced server-side. */
export const INDEX_BUNDLE_LIMITS = Object.freeze({
  maxVaultsPerOrg: 500,
  maxCollectionsPerVault: 1000,
  maxGroupsPerOrg: 500,
  /** Above this, the client must degrade to server-side facet filtering on plaintext fields only. */
  clientSearchItemCeiling: 25_000,
});

/** A class-1 name envelope: encrypted under the vault INDEX key (adjudication L2). */
export const NameEnvelopeSchema = EnvelopeBytesSchema.superRefine((value, ctx) => {
  const parsed = parseEnvelopeHeader(value);
  if (parsed.ok && parsed.header.fieldClass !== FIELD_CLASS_TREE) {
    ctx.addIssue({ code: "custom", message: "name envelope must be class 1" });
  }
});

export const CollectionNodeSchema = z.strictObject({
  collectionId: UuidSchema,
  parentCollectionId: UuidSchema.nullable(),
  nameEnvelope: NameEnvelopeSchema,
  /** Key the name envelope is encrypted under — the vault index key. */
  keyId: UuidSchema,
  itemCount: z.number().int().min(0),
  updatedAt: InstantSchema,
  caps: CapsSchema,
});
export type CollectionNode = z.infer<typeof CollectionNodeSchema>;

export const VaultIndexBundleSchema = z.strictObject({
  vaultId: UuidSchema,
  kind: VaultKindSchema,
  nameEnvelope: NameEnvelopeSchema,
  /** The vault index key id. Class 1 and class 2 envelopes in this bundle use it. */
  indexKeyId: UuidSchema,
  /** The vault content key id. Present so the client knows which key to request envelopes for; no content bytes here. */
  contentKeyId: UuidSchema,
  collections: z.array(CollectionNodeSchema).max(INDEX_BUNDLE_LIMITS.maxCollectionsPerVault),
  items: z.array(ItemSummarySchema),
  /** True when the item count exceeds `clientSearchItemCeiling` and the client must disclose server-side filtering. */
  clientSearchDegraded: z.boolean(),
  caps: CapsSchema,
  freshness: FreshnessSchema,
  etag: z.string().max(64),
});
export type VaultIndexBundle = z.infer<typeof VaultIndexBundleSchema>;

/** Vault list row. Names are ciphertext; ordering is by `createdAt`, never by name. */
export const VaultSummarySchema = z.strictObject({
  vaultId: UuidSchema,
  kind: VaultKindSchema,
  nameEnvelope: NameEnvelopeSchema,
  indexKeyId: UuidSchema,
  contentKeyId: UuidSchema,
  itemCount: z.number().int().min(0),
  createdAt: InstantSchema,
  updatedAt: InstantSchema,
  caps: CapsSchema,
});
export type VaultSummary = z.infer<typeof VaultSummarySchema>;

export const VaultListResponseSchema = z.strictObject({
  items: z.array(VaultSummarySchema).max(INDEX_BUNDLE_LIMITS.maxVaultsPerOrg),
  omittedCount: z.number().int().min(0),
  freshness: FreshnessSchema,
});
