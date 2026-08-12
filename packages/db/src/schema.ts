/**
 * Drizzle schema — the TYPED QUERY SURFACE over the checked-in SQL.
 *
 * The migrations in `packages/db/migrations` are authoritative. This file is
 * deliberately NOT generated from them and does not generate them: Drizzle
 * cannot express constraint triggers, RLS policies, SECURITY DEFINER
 * functions, partial unique indexes over polymorphic columns, or a foreign key
 * that pins a referenced row's `kind`. All of those are the isolation
 * mechanism, so the SQL is written by hand and reviewed by hand.
 *
 * What Drizzle buys is readable, obviously org-scoped queries — you can SEE
 * whether a query filters on `org_id`, which is why Drizzle was chosen over an
 * ORM that hides the SQL and fights `SET LOCAL`.
 *
 * Drift between this file and the database is caught by the conformance runner
 * (`npm run conformance`), which compares the columns declared here against
 * `information_schema` in both directions.
 */
import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { bytea } from "./bytea.js";

/** Every timestamp is `timestamptz`, and none has a database default. */
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/* ============================================================== identity */

export const organisations = pgTable("organisations", {
  id: uuid("id").primaryKey(),
  kind: text("kind").notNull(),
  displayName: text("display_name").notNull(),
  slug: text("slug").notNull(),
  status: text("status").notNull(),
  accessGeneration: bigint("access_generation", { mode: "bigint" }).notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  closedAt: ts("closed_at"),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull(),
  displayName: text("display_name").notNull(),
  status: text("status").notNull(),
  kdfAlgorithm: text("kdf_algorithm").notNull(),
  kdfSalt: bytea("kdf_salt").notNull(),
  kdfMemoryKib: integer("kdf_memory_kib").notNull(),
  kdfIterations: integer("kdf_iterations").notNull(),
  kdfParallelism: integer("kdf_parallelism").notNull(),
  kdfParamsVersion: integer("kdf_params_version").notNull(),
  authVerifier: bytea("auth_verifier"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  deactivatedAt: ts("deactivated_at"),
});

export const organisationMemberships = pgTable("organisation_memberships", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  userId: uuid("user_id").notNull(),
  memberKind: text("member_kind").notNull(),
  status: text("status").notNull(),
  grantedByUserId: uuid("granted_by_user_id"),
  secondApproverUserId: uuid("second_approver_user_id"),
  approvalTicketRef: text("approval_ticket_ref"),
  engagementRef: text("engagement_ref"),
  clientAcknowledgedAt: ts("client_acknowledged_at"),
  startsAt: ts("starts_at").notNull(),
  expiresAt: ts("expires_at"),
  createdAt: ts("created_at").notNull(),
  revokedAt: ts("revoked_at"),
  revokedByUserId: uuid("revoked_by_user_id"),
  reasonCode: text("reason_code"),
});

export const devices = pgTable("devices", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  userId: uuid("user_id").notNull(),
  platform: text("platform").notNull(),
  browser: text("browser").notNull(),
  publicKey: bytea("public_key").notNull(),
  publicKeyFingerprint: bytea("public_key_fingerprint").notNull(),
  dpopJkt: bytea("dpop_jkt").notNull(),
  status: text("status").notNull(),
  enrolledAt: ts("enrolled_at").notNull(),
  lastSeenAt: ts("last_seen_at"),
  revokedAt: ts("revoked_at"),
  revokedReasonCode: text("revoked_reason_code"),
});

export const authSessions = pgTable("auth_sessions", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  userId: uuid("user_id").notNull(),
  deviceId: uuid("device_id").notNull(),
  audience: text("audience").notNull(),
  tokenHash: bytea("token_hash").notNull(),
  refreshTokenHash: bytea("refresh_token_hash"),
  refreshFamilyId: uuid("refresh_family_id").notNull(),
  refreshGeneration: integer("refresh_generation").notNull(),
  idpSubject: text("idp_subject").notNull(),
  createdAt: ts("created_at").notNull(),
  lastSeenAt: ts("last_seen_at").notNull(),
  idleExpiresAt: ts("idle_expires_at").notNull(),
  absoluteExpiresAt: ts("absolute_expires_at").notNull(),
  revokedAt: ts("revoked_at"),
  revokedReasonCode: text("revoked_reason_code"),
});

export const userPublicKeys = pgTable("user_public_keys", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  userId: uuid("user_id").notNull(),
  purpose: text("purpose").notNull(),
  algorithm: text("algorithm").notNull(),
  publicKey: bytea("public_key").notNull(),
  fingerprint: bytea("fingerprint").notNull(),
  keyLogSeq: bigint("key_log_seq", { mode: "bigint" }).notNull(),
  prevKeyId: uuid("prev_key_id"),
  continuitySignature: bytea("continuity_signature"),
  continuityExemptReason: text("continuity_exempt_reason"),
  status: text("status").notNull(),
  createdAt: ts("created_at").notNull(),
  revokedAt: ts("revoked_at"),
  revokedReasonCode: text("revoked_reason_code"),
});

export const userPrivateKeys = pgTable("user_private_keys", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  userId: uuid("user_id").notNull(),
  publicKeyId: uuid("public_key_id").notNull(),
  unlockFactor: text("unlock_factor").notNull(),
  deviceId: uuid("device_id"),
  wrappedPrivateKey: bytea("wrapped_private_key").notNull(),
  wrapAlgorithm: text("wrap_algorithm").notNull(),
  kmsKeyArn: text("kms_key_arn"),
  kmsEncryptionContextHash: bytea("kms_encryption_context_hash"),
  createdAt: ts("created_at").notNull(),
  revokedAt: ts("revoked_at"),
});

export const orgDirectoryKeys = pgTable("org_directory_keys", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  keyVersion: integer("key_version").notNull(),
  status: text("status").notNull(),
  createdAt: ts("created_at").notNull(),
  retiredAt: ts("retired_at"),
});

export const orgRecoveryKeys = pgTable("org_recovery_keys", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  algorithm: text("algorithm").notNull(),
  publicKey: bytea("public_key").notNull(),
  fingerprint: bytea("fingerprint").notNull(),
  quorum: smallint("quorum").notNull(),
  sharesTotal: smallint("shares_total").notNull(),
  custodyModel: text("custody_model").notNull(),
  status: text("status").notNull(),
  createdAt: ts("created_at").notNull(),
  activatedAt: ts("activated_at"),
  retiredAt: ts("retired_at"),
});

export const groups = pgTable("groups", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  nameEnvelope: bytea("name_envelope").notNull(),
  nameBidx: bytea("name_bidx").notNull(),
  directoryKeyId: uuid("directory_key_id").notNull(),
  publicKey: bytea("public_key").notNull(),
  fingerprint: bytea("fingerprint").notNull(),
  status: text("status").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  archivedAt: ts("archived_at"),
  createdByUserId: uuid("created_by_user_id").notNull(),
});

export const groupMemberships = pgTable("group_memberships", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  groupId: uuid("group_id").notNull(),
  userId: uuid("user_id").notNull(),
  role: text("role").notNull(),
  addedByUserId: uuid("added_by_user_id").notNull(),
  createdAt: ts("created_at").notNull(),
  removedAt: ts("removed_at"),
  reasonCode: text("reason_code"),
});

/* ================================================================ vault */

export const vaults = pgTable("vaults", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  kind: text("kind").notNull(),
  nameEnvelope: bytea("name_envelope").notNull(),
  nameBidx: bytea("name_bidx").notNull(),
  directoryKeyId: uuid("directory_key_id").notNull(),
  status: text("status").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  archivedAt: ts("archived_at"),
  createdByUserId: uuid("created_by_user_id").notNull(),
});

export const vaultKeys = pgTable("vault_keys", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  vaultId: uuid("vault_id").notNull(),
  kind: text("kind").notNull(),
  keyVersion: integer("key_version").notNull(),
  status: text("status").notNull(),
  createdAt: ts("created_at").notNull(),
  retiredAt: ts("retired_at"),
  createdByUserId: uuid("created_by_user_id").notNull(),
});

export const collections = pgTable("collections", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  vaultId: uuid("vault_id").notNull(),
  parentCollectionId: uuid("parent_collection_id"),
  nameEnvelope: bytea("name_envelope").notNull(),
  nameBidx: bytea("name_bidx").notNull(),
  indexKeyId: uuid("index_key_id").notNull(),
  indexKeyKind: text("index_key_kind").notNull(),
  depth: smallint("depth").notNull(),
  status: text("status").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  deletedAt: ts("deleted_at"),
  createdByUserId: uuid("created_by_user_id").notNull(),
});

export const items = pgTable("items", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  vaultId: uuid("vault_id").notNull(),
  collectionId: uuid("collection_id"),
  type: text("type").notNull(),
  ownership: text("ownership").notNull(),
  sensitivity: text("sensitivity").notNull(),
  contentKeyId: uuid("content_key_id"),
  contentKeyKind: text("content_key_kind").notNull(),
  revision: integer("revision").notNull(),
  currentVersionId: uuid("current_version_id"),
  rotationDueAt: ts("rotation_due_at"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  deletedAt: ts("deleted_at"),
  createdByUserId: uuid("created_by_user_id").notNull(),
  updatedByUserId: uuid("updated_by_user_id").notNull(),
});

export const itemVersions = pgTable("item_versions", {
  /** This IS the client-generated `version_id` bound into every AAD. */
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  itemId: uuid("item_id").notNull(),
  versionNo: integer("version_no").notNull(),
  prevVersionId: uuid("prev_version_id"),
  indexEnvelope: bytea("index_envelope").notNull(),
  indexKeyId: uuid("index_key_id").notNull(),
  indexKeyKind: text("index_key_kind").notNull(),
  authorKeyId: uuid("author_key_id").notNull(),
  signature: bytea("signature").notNull(),
  merkleRoot: bytea("merkle_root").notNull(),
  clientTsMs: bigint("client_ts_ms", { mode: "bigint" }).notNull(),
  fieldCount: smallint("field_count").notNull(),
  totalBytes: integer("total_bytes").notNull(),
  createdAt: ts("created_at").notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
});

export const itemFieldEnvelopes = pgTable("item_field_envelopes", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  itemVersionId: uuid("item_version_id").notNull(),
  itemId: uuid("item_id").notNull(),
  fieldId: text("field_id").notNull(),
  fieldClass: smallint("field_class").notNull(),
  originFieldClass: smallint("origin_field_class").notNull(),
  keyId: uuid("key_id").notNull(),
  envelope: bytea("envelope").notNull(),
  leafHash: bytea("leaf_hash").notNull(),
  byteLength: integer("byte_length").notNull(),
  createdAt: ts("created_at").notNull(),
});

export const envelopeNonces = pgTable("envelope_nonces", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  keyId: uuid("key_id").notNull(),
  nonce: bytea("nonce").notNull(),
  createdAt: ts("created_at").notNull(),
});

export const keyEnvelopes = pgTable("key_envelopes", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  protectedKeyKind: text("protected_key_kind").notNull(),
  protectedVaultKeyId: uuid("protected_vault_key_id"),
  protectedGroupId: uuid("protected_group_id"),
  protectedUserPublicKeyId: uuid("protected_user_public_key_id"),
  protectedDirectoryKeyId: uuid("protected_directory_key_id"),
  protectedItemId: uuid("protected_item_id"),
  recipientKind: text("recipient_kind").notNull(),
  recipientUserId: uuid("recipient_user_id"),
  recipientPublicKeyId: uuid("recipient_public_key_id"),
  recipientGroupId: uuid("recipient_group_id"),
  recipientOrgRecoveryKeyId: uuid("recipient_org_recovery_key_id"),
  senderPublicKeyId: uuid("sender_public_key_id").notNull(),
  wrapAlgorithm: text("wrap_algorithm").notNull(),
  wrappedKey: bytea("wrapped_key").notNull(),
  kmsKeyArn: text("kms_key_arn"),
  kmsEncryptionContextHash: bytea("kms_encryption_context_hash"),
  createdAt: ts("created_at").notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  revokedAt: ts("revoked_at"),
  revokedReasonCode: text("revoked_reason_code"),
});

/* ================================================================ audit */

/**
 * READ ONLY from the application. Writes go through `mv_audit_append`.
 * Drizzle cannot express that, so it is stated here and enforced by the
 * privilege grant and by conformance check 08.
 */
export const auditEvents = pgTable("audit_events", {
  id: uuid("id").notNull(),
  orgId: uuid("org_id").notNull(),
  seq: bigint("seq", { mode: "bigint" }).notNull(),
  createdAt: ts("created_at").notNull(),
  actorUserId: uuid("actor_user_id"),
  actorDeviceId: uuid("actor_device_id"),
  actorSessionId: uuid("actor_session_id"),
  action: text("action").notNull(),
  outcome: text("outcome").notNull(),
  targetKind: text("target_kind").notNull(),
  targetId: uuid("target_id"),
  scopeKind: text("scope_kind"),
  scopeId: uuid("scope_id"),
  requestId: uuid("request_id"),
  payload: jsonb("payload").notNull(),
  prevHash: bytea("prev_hash").notNull(),
  hash: bytea("hash").notNull(),
});

export const auditChainHeads = pgTable("audit_chain_heads", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  lastSeq: bigint("last_seq", { mode: "bigint" }).notNull(),
  lastHash: bytea("last_hash").notNull(),
  lastEventAt: ts("last_event_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const auditCheckpoints = pgTable("audit_checkpoints", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  fromSeq: bigint("from_seq", { mode: "bigint" }).notNull(),
  toSeq: bigint("to_seq", { mode: "bigint" }).notNull(),
  merkleRoot: bytea("merkle_root").notNull(),
  signature: bytea("signature").notNull(),
  signingKeyId: uuid("signing_key_id").notNull(),
  objectKey: text("object_key").notNull(),
  objectVersion: text("object_version"),
  createdAt: ts("created_at").notNull(),
});

export const exposureEvents = pgTable("exposure_events", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  actorUserId: uuid("actor_user_id").notNull(),
  vaultId: uuid("vault_id").notNull(),
  itemId: uuid("item_id").notNull(),
  itemVersionId: uuid("item_version_id").notNull(),
  fieldId: text("field_id").notNull(),
  fieldClass: smallint("field_class").notNull(),
  kind: text("kind").notNull(),
  deviceId: uuid("device_id"),
  sessionId: uuid("session_id"),
  stepUpTokenId: uuid("step_up_token_id"),
  occurredAt: ts("occurred_at").notNull(),
  auditEventId: uuid("audit_event_id").notNull(),
  auditSeq: bigint("audit_seq", { mode: "bigint" }).notNull(),
});

export const revealIndex = pgTable("reveal_index", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  subjectUserId: uuid("subject_user_id").notNull(),
  vaultId: uuid("vault_id").notNull(),
  itemId: uuid("item_id").notNull(),
  firstExposedAt: ts("first_exposed_at").notNull(),
  lastExposedAt: ts("last_exposed_at").notNull(),
  exposureCount: integer("exposure_count").notNull(),
  lastKind: text("last_kind").notNull(),
  mustRotate: boolean("must_rotate").notNull(),
  rebuiltThroughSeq: bigint("rebuilt_through_seq", { mode: "bigint" }).notNull(),
  updatedAt: ts("updated_at").notNull(),
});

/* =============================================================== policy */

export const policyVersions = pgTable("policy_versions", {
  version: integer("version").primaryKey(),
  label: text("label").notNull(),
  checksum: text("checksum").notNull(),
  capabilityCount: smallint("capability_count").notNull(),
  reservedBitmask: bigint("reserved_bitmask", { mode: "bigint" }).notNull(),
  presetMasks: jsonb("preset_masks").notNull(),
  releasedAt: ts("released_at").notNull(),
  supersededAt: ts("superseded_at"),
});

/* ================================================================== ops */

export const idempotencyKeys = pgTable("idempotency_keys", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  userId: uuid("user_id").notNull(),
  idempotencyKey: uuid("idempotency_key").notNull(),
  endpoint: text("endpoint").notNull(),
  requestFingerprint: bytea("request_fingerprint").notNull(),
  state: text("state").notNull(),
  responseStatus: smallint("response_status"),
  responseBody: bytea("response_body"),
  responseEtag: text("response_etag"),
  createdAt: ts("created_at").notNull(),
  completedAt: ts("completed_at"),
  expiresAt: ts("expires_at").notNull(),
});

export const stepUpTokens = pgTable("step_up_tokens", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  userId: uuid("user_id").notNull(),
  sessionId: uuid("session_id").notNull(),
  deviceId: uuid("device_id").notNull(),
  tier: smallint("tier").notNull(),
  factor: text("factor").notNull(),
  tokenHash: bytea("token_hash").notNull(),
  boundAction: text("bound_action"),
  boundResourceKind: text("bound_resource_kind"),
  boundResourceId: uuid("bound_resource_id"),
  requestFingerprint: bytea("request_fingerprint"),
  budgetTotal: smallint("budget_total"),
  budgetUsed: smallint("budget_used").notNull(),
  issuedAt: ts("issued_at").notNull(),
  expiresAt: ts("expires_at").notNull(),
  consumedAt: ts("consumed_at"),
  revokedAt: ts("revoked_at"),
});

export const keyAttestations = pgTable("key_attestations", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  userId: uuid("user_id").notNull(),
  deviceId: uuid("device_id").notNull(),
  publicKeyId: uuid("public_key_id").notNull(),
  attestationFormat: text("attestation_format").notNull(),
  statement: bytea("statement").notNull(),
  signature: bytea("signature").notNull(),
  verified: boolean("verified").notNull(),
  verifiedAt: ts("verified_at"),
  createdAt: ts("created_at").notNull(),
});

export const userKeyPins = pgTable("user_key_pins", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  pinningUserId: uuid("pinning_user_id").notNull(),
  subjectUserId: uuid("subject_user_id").notNull(),
  subjectPublicKeyId: uuid("subject_public_key_id").notNull(),
  fingerprint: bytea("fingerprint").notNull(),
  keyLogSeq: bigint("key_log_seq", { mode: "bigint" }).notNull(),
  status: text("status").notNull(),
  pinnedAt: ts("pinned_at").notNull(),
  supersededAt: ts("superseded_at"),
});

/* =============================================================== access */

export const accessRequests = pgTable("access_requests", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  requesterUserId: uuid("requester_user_id").notNull(),
  subjectKind: text("subject_kind").notNull(),
  subjectUserId: uuid("subject_user_id"),
  subjectGroupId: uuid("subject_group_id"),
  scopeOrgId: uuid("scope_org_id"),
  scopeVaultId: uuid("scope_vault_id"),
  scopeCollectionId: uuid("scope_collection_id"),
  scopeItemId: uuid("scope_item_id"),
  requestedCapabilityMask: bigint("requested_capability_mask", { mode: "number" }).notNull(),
  requestedPresetId: text("requested_preset_id"),
  justificationEnvelope: bytea("justification_envelope").notNull(),
  justificationKeyId: uuid("justification_key_id").notNull(),
  requestedStartsAt: ts("requested_starts_at").notNull(),
  requestedEndsAt: ts("requested_ends_at"),
  state: text("state").notNull(),
  requestHash: bytea("request_hash").notNull(),
  createdAt: ts("created_at").notNull(),
  decidedAt: ts("decided_at"),
  withdrawnAt: ts("withdrawn_at"),
  expiresAt: ts("expires_at").notNull(),
});

export const accessGrants = pgTable("access_grants", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  subjectKind: text("subject_kind").notNull(),
  subjectUserId: uuid("subject_user_id"),
  subjectGroupId: uuid("subject_group_id"),
  scopeOrgId: uuid("scope_org_id"),
  scopeVaultId: uuid("scope_vault_id"),
  scopeCollectionId: uuid("scope_collection_id"),
  scopeItemId: uuid("scope_item_id"),
  effect: text("effect").notNull(),
  capabilityMask: bigint("capability_mask", { mode: "number" }).notNull(),
  presetId: text("preset_id"),
  policyVersion: integer("policy_version").notNull(),
  conditions: jsonb("conditions").notNull(),
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at"),
  reasonCode: text("reason_code"),
  sourceRequestId: uuid("source_request_id"),
  createdAt: ts("created_at").notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  revokedAt: ts("revoked_at"),
  revokedByUserId: uuid("revoked_by_user_id"),
});

export const accessApprovals = pgTable("access_approvals", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  requestId: uuid("request_id").notNull(),
  approverUserId: uuid("approver_user_id").notNull(),
  decision: text("decision").notNull(),
  approvedRequestHash: bytea("approved_request_hash").notNull(),
  approverGrantId: uuid("approver_grant_id").notNull(),
  decidedAt: ts("decided_at").notNull(),
});

export const orgPolicies = pgTable("org_policies", {
  id: uuid("id").primaryKey(),
  orgId: uuid("org_id").notNull(),
  policyVersion: integer("policy_version").notNull(),
  idleLockSeconds: integer("idle_lock_seconds").notNull(),
  absoluteLockSeconds: integer("absolute_lock_seconds").notNull(),
  lockOnHidden: boolean("lock_on_hidden").notNull(),
  localCiphertextCache: text("local_ciphertext_cache").notNull(),
  historyRetentionVersions: smallint("history_retention_versions").notNull(),
  historyRetentionDays: integer("history_retention_days").notNull(),
  breachCheckEnabled: boolean("breach_check_enabled").notNull(),
  managedPartnerPreauthorised: boolean("managed_partner_preauthorised").notNull(),
  updatedAt: ts("updated_at").notNull(),
  updatedByUserId: uuid("updated_by_user_id").notNull(),
});

/* ------------------------------------------------------------ migrations */

export const mvMigrations = pgTable("mv_migrations", {
  version: text("version").primaryKey(),
  name: text("name").notNull(),
  checksum: text("checksum").notNull(),
  appliedAt: ts("applied_at").notNull(),
});

/**
 * Every table, keyed by its SQL name. The conformance runner walks this to
 * compare Drizzle's view of the schema against `information_schema`.
 */
export const ALL_TABLES = {
  organisations,
  users,
  organisation_memberships: organisationMemberships,
  devices,
  auth_sessions: authSessions,
  user_public_keys: userPublicKeys,
  user_private_keys: userPrivateKeys,
  org_directory_keys: orgDirectoryKeys,
  org_recovery_keys: orgRecoveryKeys,
  groups,
  group_memberships: groupMemberships,
  vaults,
  vault_keys: vaultKeys,
  collections,
  items,
  item_versions: itemVersions,
  item_field_envelopes: itemFieldEnvelopes,
  envelope_nonces: envelopeNonces,
  key_envelopes: keyEnvelopes,
  audit_events: auditEvents,
  audit_chain_heads: auditChainHeads,
  audit_checkpoints: auditCheckpoints,
  exposure_events: exposureEvents,
  reveal_index: revealIndex,
  policy_versions: policyVersions,
  idempotency_keys: idempotencyKeys,
  step_up_tokens: stepUpTokens,
  key_attestations: keyAttestations,
  user_key_pins: userKeyPins,
  access_requests: accessRequests,
  access_grants: accessGrants,
  access_approvals: accessApprovals,
  org_policies: orgPolicies,
  mv_migrations: mvMigrations,
} as const;
