/**
 * Domain enumerations shared by the API surface and the database schema.
 *
 * Every value here is **plaintext operational metadata**: the server must
 * evaluate it for tenancy, authorisation, ordering, concurrency or lifecycle,
 * and no value can identify a specific client system, account, person or
 * credential (plan §7 classification rule). Adding a value that fails that
 * test is a leak, not a feature.
 *
 * `packages/db` mirrors these as Postgres CHECK constraints rather than native
 * enum types: a CHECK is alterable in one statement and shows up in
 * `information_schema`, which the conformance runner reads.
 */
import { z } from "zod";

/** Method Digital is `method`; every client is a `client`. There is one deployment (plan §2). */
export const ORGANISATION_KINDS = ["method", "client"] as const;
export type OrganisationKind = (typeof ORGANISATION_KINDS)[number];

/**
 * Membership kinds — the ~4 authorisation shapes the twelve product personas
 * map onto (plan R9). `managed_partner` is a Method person holding a real
 * membership row in a client organisation; cross-org grants do not exist.
 */
export const MEMBER_KINDS = ["owner", "staff", "contractor", "managed_partner", "auditor"] as const;
export type MemberKind = (typeof MEMBER_KINDS)[number];

export const MEMBERSHIP_STATUSES = ["invited", "active", "suspended", "revoked"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const USER_STATUSES = ["active", "suspended", "deactivated"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const ORGANISATION_STATUSES = ["active", "suspended", "closed"] as const;
export type OrganisationStatus = (typeof ORGANISATION_STATUSES)[number];

export const VAULT_KINDS = [
  "internal",
  "client_primary",
  "client_secondary",
  "handover",
  "temporary",
] as const;
export type VaultKind = (typeof VAULT_KINDS)[number];

/** Credential ownership (docs/00). Operational, never identifying. */
export const ITEM_OWNERSHIPS = [
  "client_owned",
  "method_managed",
  "method_owned",
  "joint_operational",
  "temporary",
] as const;
export type ItemOwnership = (typeof ITEM_OWNERSHIPS)[number];

export const ITEM_SENSITIVITIES = ["standard", "high", "critical"] as const;
export type ItemSensitivity = (typeof ITEM_SENSITIVITIES)[number];

/** Vault key kinds (adjudication L3). Index covers classes 1–2; content covers class 3. */
export const VAULT_KEY_KINDS = ["index", "content"] as const;
export type VaultKeyKind = (typeof VAULT_KEY_KINDS)[number];

/**
 * What a `key_envelopes` row protects. `item` exists from migration 0002 and is
 * unused until Stage 3, so that per-item sharing does not need a schema change
 * to a table that will hold millions of rows.
 */
export const PROTECTED_KEY_KINDS = [
  "vault_index",
  "vault_content",
  "item",
  "group",
  "account",
  "org_directory",
] as const;
export type ProtectedKeyKind = (typeof PROTECTED_KEY_KINDS)[number];

/** Who a `key_envelopes` row is wrapped to. */
export const RECIPIENT_KINDS = ["user", "group", "org_recovery"] as const;
export type RecipientKind = (typeof RECIPIENT_KINDS)[number];

export const KEY_STATUSES = ["active", "retired", "compromised"] as const;
export type KeyStatus = (typeof KEY_STATUSES)[number];

export const DEVICE_STATUSES = ["pending", "active", "revoked"] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

export const GRANT_EFFECTS = ["allow", "deny"] as const;
export type GrantEffect = (typeof GRANT_EFFECTS)[number];

export const SCOPE_KINDS = ["org", "vault", "collection", "item"] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];

export const SUBJECT_KINDS = ["user", "group"] as const;
export type SubjectKind = (typeof SUBJECT_KINDS)[number];

/**
 * Exposure kinds — the events that put plaintext in front of a human.
 * These are written synchronously inside the operation's transaction and are
 * the input to offboarding rotation triage (plan §7, R11).
 */
export const EXPOSURE_KINDS = [
  "reveal_secret",
  "copy_secret",
  "copy_username",
  "view_totp",
  "export",
  "read_aloud",
] as const;
export type ExposureKind = (typeof EXPOSURE_KINDS)[number];

/** Access-request lifecycle. Requests are immutable; a change is withdraw + create. */
export const REQUEST_STATES = ["open", "approved", "rejected", "withdrawn", "expired"] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

export const APPROVAL_DECISIONS = ["approve", "reject"] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

export const STEP_UP_TIERS = [1, 2] as const;
export type StepUpTier = (typeof STEP_UP_TIERS)[number];

export const STEP_UP_FACTORS = ["master_password", "webauthn"] as const;
export type StepUpFactor = (typeof STEP_UP_FACTORS)[number];

export const SESSION_AUDIENCES = ["staff", "portal"] as const;
export type SessionAudience = (typeof SESSION_AUDIENCES)[number];

/** Reasons a grant or membership was revoked. Closed set: free text would leak. */
export const REASON_CODES = [
  "offboarding",
  "engagement_ended",
  "policy_violation",
  "access_review",
  "least_privilege",
  "client_request",
  "security_incident",
  "superseded",
  "expired",
  "administrative",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

/**
 * Closed audit action vocabulary. `mv_audit_append` validates against this
 * list, so an unknown action cannot reach the chain.
 */
export const AUDIT_ACTIONS = [
  "session.created",
  "session.revoked",
  "session.org_switched",
  "device.enrolled",
  "device.revoked",
  "user_key.published",
  "user_key.pinned",
  "vault.created",
  "vault.updated",
  "vault_key.created",
  "vault_key.retired",
  "key_envelope.created",
  "key_envelope.revoked",
  "collection.created",
  "collection.updated",
  "collection.deleted",
  "item.created",
  "item.version_created",
  "item.deleted",
  "item.read",
  "item.exposed",
  "grant.created",
  "grant.revoked",
  "membership.created",
  "membership.revoked",
  "request.created",
  "request.decided",
  "step_up.issued",
  "step_up.consumed",
  "step_up.failed",
  "policy.updated",
  "recovery_key.created",
  "recovery.used",
  "audit.checkpoint",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_OUTCOMES = ["success", "denied", "error"] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export const AUDIT_TARGET_KINDS = [
  "organisation",
  "user",
  "membership",
  "device",
  "user_key",
  "vault",
  "vault_key",
  "key_envelope",
  "collection",
  "item",
  "item_version",
  "grant",
  "request",
  "group",
  "policy",
  "session",
  "step_up_token",
  "recovery_key",
  "none",
] as const;
export type AuditTargetKind = (typeof AUDIT_TARGET_KINDS)[number];

/**
 * The ONLY keys permitted inside an audit payload. `mv_audit_append` rejects a
 * payload containing anything else, which is what stops a future feature from
 * quietly logging a vault name or a field value. Every value must be an id, an
 * enum member, a count, a boolean or a bounded integer — never free text.
 */
export const AUDIT_PAYLOAD_KEY_ALLOWLIST = [
  "capability",
  "capability_mask",
  "policy_version",
  "preset_id",
  "effect",
  "scope_kind",
  "scope_id",
  "subject_kind",
  "subject_id",
  "member_kind",
  "vault_kind",
  "item_type",
  "item_ownership",
  "item_sensitivity",
  "field_class",
  "field_count",
  "byte_count",
  "version_no",
  "prev_version_no",
  "key_kind",
  "key_id",
  "recipient_kind",
  "recipient_id",
  "device_id",
  "session_id",
  "exposure_kind",
  "step_up_tier",
  "reason_code",
  "request_id",
  "approval_count",
  "generation",
  "count",
  "duration_ms",
  "http_status",
  "error_code",
] as const;
export type AuditPayloadKey = (typeof AUDIT_PAYLOAD_KEY_ALLOWLIST)[number];

/* ------------------------------------------------------------- zod mirrors */

export const OrganisationKindSchema = z.enum(ORGANISATION_KINDS);
export const MemberKindSchema = z.enum(MEMBER_KINDS);
export const MembershipStatusSchema = z.enum(MEMBERSHIP_STATUSES);
export const UserStatusSchema = z.enum(USER_STATUSES);
export const OrganisationStatusSchema = z.enum(ORGANISATION_STATUSES);
export const VaultKindSchema = z.enum(VAULT_KINDS);
export const ItemOwnershipSchema = z.enum(ITEM_OWNERSHIPS);
export const ItemSensitivitySchema = z.enum(ITEM_SENSITIVITIES);
export const VaultKeyKindSchema = z.enum(VAULT_KEY_KINDS);
export const ProtectedKeyKindSchema = z.enum(PROTECTED_KEY_KINDS);
export const RecipientKindSchema = z.enum(RECIPIENT_KINDS);
export const KeyStatusSchema = z.enum(KEY_STATUSES);
export const DeviceStatusSchema = z.enum(DEVICE_STATUSES);
export const GrantEffectSchema = z.enum(GRANT_EFFECTS);
export const ScopeKindSchema = z.enum(SCOPE_KINDS);
export const SubjectKindSchema = z.enum(SUBJECT_KINDS);
export const ExposureKindSchema = z.enum(EXPOSURE_KINDS);
export const RequestStateSchema = z.enum(REQUEST_STATES);
export const ApprovalDecisionSchema = z.enum(APPROVAL_DECISIONS);
export const StepUpFactorSchema = z.enum(STEP_UP_FACTORS);
export const SessionAudienceSchema = z.enum(SESSION_AUDIENCES);
export const ReasonCodeSchema = z.enum(REASON_CODES);
export const AuditActionSchema = z.enum(AUDIT_ACTIONS);
export const AuditOutcomeSchema = z.enum(AUDIT_OUTCOMES);
export const AuditTargetKindSchema = z.enum(AUDIT_TARGET_KINDS);
