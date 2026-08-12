/**
 * ============================================================================================
 * TEMPORARY. EVERY EXPORT IN THIS FILE MUST BE DELETED AND REPLACED BY A REAL IMPORT.
 * ============================================================================================
 *
 * `@mv/contracts` and `@mv/crypto` are being written concurrently by Backend and Security and
 * are not importable yet. This file exists so the shell can typecheck without guessing at, or
 * vendoring a copy of, their real shapes.
 *
 * Rules for this file:
 *   1. Nothing here is authoritative. Where a shape is genuinely unknown it is `unknown` or an
 *      opaque brand, NOT an invented field list. An invented field list is worse than no type,
 *      because it will typecheck against the wrong reality.
 *   2. Nothing here implements behaviour. No parsing, no validation, no encoding.
 *   3. When the real packages land, delete this file. `tsc` will then point at every call site
 *      that needs rewiring, which is the entire point of keeping it in one place.
 *
 * The exact exports required from each package are listed at the bottom under
 * "WAVE 2 — WHAT THIS APP NEEDS FROM @mv/contracts AND @mv/crypto".
 */

/* --------------------------------------------------------------------------------------------
 * Identifiers
 * --------------------------------------------------------------------------------------------
 * Branded so an OrgId cannot be passed where a VaultId is expected. The real brands will come
 * from @mv/contracts; these must be replaced wholesale, not merged.
 */
declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

export type Uuid = Brand<string, 'Uuid'>;
export type OrgId = Brand<string, 'OrgId'>;
export type UserId = Brand<string, 'UserId'>;
export type VaultId = Brand<string, 'VaultId'>;
export type CollectionId = Brand<string, 'CollectionId'>;
export type ItemId = Brand<string, 'ItemId'>;
export type ItemVersionId = Brand<string, 'ItemVersionId'>;
export type KeyId = Brand<string, 'KeyId'>;
export type DeviceId = Brand<string, 'DeviceId'>;
/** `field_id` from plan §5.3 — a registry key for known fields, a UUID for custom fields. */
export type FieldId = Brand<string, 'FieldId'>;

/** Unsafe cast used only by the static fixtures. Delete with this file. */
export const asId = <T extends string>(value: string): T => value as T;

/* --------------------------------------------------------------------------------------------
 * Envelopes — plan §5.3
 * --------------------------------------------------------------------------------------------
 * The UI never constructs, parses, inspects, mutates, logs or compares an envelope. It carries
 * them from the API to @mv/crypto and back. Modelling the wire record here would be an
 * invitation to do otherwise, so it is opaque on purpose.
 */
export type EnvelopeB64 = Brand<string, 'EnvelopeB64'>;

/** Class 1 tree · 2 meta · 3 secret · 4 history. */
export type FieldClass = 1 | 2 | 3 | 4;

/* --------------------------------------------------------------------------------------------
 * Capabilities — plan §6
 * --------------------------------------------------------------------------------------------
 * A uint32 bitmask over 16 capabilities, computed SERVER-SIDE ONLY. The client never resolves
 * permissions; it renders the mask the server sent. There is deliberately no bit-name table
 * here — publishing one would invite client-side resolution, which plan §6 forbids ("One
 * resolver, one answer").
 */
export type CapabilityMask = Brand<number, 'CapabilityMask'>;
export type CapsVersion = Brand<string, 'CapsVersion'>;

export interface EffectiveAccess {
  readonly effective: CapabilityMask;
  readonly conditional: CapabilityMask;
  readonly capsVersion: CapsVersion;
}

/**
 * Until @mv/contracts ships the real capability enum, the shell asks a named question rather
 * than testing a bit it invented. Wave 2 replaces every call with `has(mask, Capability.X)`.
 */
export type CapabilityName =
  | 'view_metadata'
  | 'reveal_secret'
  | 'copy_secret'
  | 'view_totp'
  | 'export'
  | 'create_item'
  | 'update_item'
  | 'view_history';

/* --------------------------------------------------------------------------------------------
 * Errors — plan §9 (RFC 9457 problem+json, closed machine code enum)
 * -------------------------------------------------------------------------------------------- */
export type ProblemCode =
  | 'NOT_FOUND'
  | 'CAPABILITY_DENIED'
  | 'ENVELOPE_REJECTED'
  | 'VERSION_CONFLICT'
  | 'PRECONDITION_REQUIRED'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'STEP_UP_REQUIRED'
  | 'APPROVAL_REQUIRED'
  | 'POLICY_VERSION_STALE'
  | 'RATE_LIMITED'
  | 'GENERATION_STALE'
  | 'AUDIT_UNAVAILABLE';

export interface ProblemDetails {
  readonly code: ProblemCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly correlationId: string;
  /** `{messageId, params}` — plan §8: "Server text is {messageId, params}, never prose". */
  readonly messageId: string;
  readonly params: Readonly<Record<string, string | number>>;
}

/* --------------------------------------------------------------------------------------------
 * Domain enums that are plaintext operational columns (plan §7 classification table)
 * -------------------------------------------------------------------------------------------- */
export type VaultKind = 'internal' | 'client_primary' | 'client_secondary' | 'handover' | 'temporary';
/** docs/12 §3: TOTP is a FIELD on a login, not a standalone type. */
export type ItemType = 'login' | 'api_key' | 'secure_note' | 'licence' | 'server';
export type Ownership = 'client_owned' | 'method_managed' | 'method_owned';
export type Sensitivity = 'standard' | 'elevated' | 'high';

/* --------------------------------------------------------------------------------------------
 * Result — plan §8: "Result types, never thrown exceptions — stacks get serialised by error
 * reporters and capture locals."
 * -------------------------------------------------------------------------------------------- */
export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

export type CryptoErrorCode =
  | 'NOT_IMPLEMENTED'
  | 'LOCKED'
  | 'WRONG_KEY'
  | 'AUTH_TAG_INVALID'
  | 'AAD_MISMATCH'
  | 'UNKNOWN_SUITE'
  | 'UNKNOWN_FORMAT_VERSION'
  | 'RESERVED_BYTE_NONZERO'
  | 'KDF_PARAMS_BELOW_FLOOR'
  | 'WASM_INTEGRITY_FAILED'
  | 'SIGNATURE_INVALID';

/**
 * A crypto error carries a CODE and nothing else. Slice 1 criterion 9 requires "no ciphertext or
 * key bytes in the message" — the cheapest way to guarantee that is to have no message.
 */
export interface CryptoError {
  readonly code: CryptoErrorCode;
  readonly correlationId: string;
}

/* --------------------------------------------------------------------------------------------
 * The crypto adapter interface — plan §8
 * --------------------------------------------------------------------------------------------
 * Shape only. The implementation is a module Web Worker in @mv/crypto and is NOT in this app.
 * `Secret` is imported from the local boundary type; wave 2 must decide whether Secret lives in
 * @mv/crypto (preferred — it should be created by whoever holds the plaintext) or stays here.
 */
import type { Secret } from '@/secret-boundary';

export interface KdfParams {
  readonly algorithm: 'argon2id';
  readonly memoryKib: number;
  readonly iterations: number;
  readonly parallelism: number;
  readonly saltB64: string;
  readonly version: number;
}

export interface CryptoAdapter {
  /**
   * Argon2id over the master password with server-supplied, floor-checked params.
   * Slice 1 criterion 5: a stubbed server returning t=1/m=8MiB or a zero salt MUST refuse.
   */
  unlock(input: { password: Secret; params: KdfParams }): Promise<Result<void, CryptoError>>;
  /** sodium_memzero every key buffer, THEN terminate. terminate() alone is not zeroisation. */
  lock(): Promise<void>;
  decryptItem(input: {
    orgId: OrgId;
    vaultId: VaultId;
    itemId: ItemId;
    versionId: ItemVersionId;
    keyId: KeyId;
    fields: ReadonlyArray<{ fieldId: FieldId; fieldClass: FieldClass; envelope: EnvelopeB64 }>;
  }): Promise<Result<ReadonlyMap<FieldId, Secret>, CryptoError>>;
  encryptItem(input: unknown): Promise<Result<unknown, CryptoError>>;
  wrapKeyForRecipient(input: unknown): Promise<Result<unknown, CryptoError>>;
  generateSecret(input: { length: number; classes: readonly string[] }): Promise<Result<Secret, CryptoError>>;
  validateEnvelope(envelope: EnvelopeB64): Result<void, CryptoError>;
  deriveTotp(input: { secret: Secret; serverTimeMs: number }): Promise<Result<{ code: string; expiresInMs: number }, CryptoError>>;
}

/* --------------------------------------------------------------------------------------------
 * Read models the shell renders. These are the SHAPE OF THE SCREEN, not the shape of the API.
 * Wave 2 replaces them with the generated types and adds a mapping layer if they differ.
 * -------------------------------------------------------------------------------------------- */

/** A vault row after class-1 name decryption. `name` is plaintext ONLY in memory, post-unlock. */
export interface VaultListRow {
  readonly id: VaultId;
  readonly kind: VaultKind;
  readonly name: string;
  readonly description: string;
  readonly itemCount: number;
  readonly updatedAtMs: number;
  readonly access: EffectiveAccess;
}

/** A credential row after class-2 metadata decryption. NO class-3 bytes are present. */
export interface ItemListRow {
  readonly id: ItemId;
  readonly type: ItemType;
  readonly name: string;
  readonly username: string;
  readonly uri: string | null;
  readonly sensitivity: Sensitivity;
  readonly ownership: Ownership;
  readonly rotationDueAtMs: number | null;
  readonly lastUsedAtMs: number | null;
  readonly access: EffectiveAccess;
}

export type AuditOutcome = 'success' | 'denied' | 'failed';

export interface AuditEventView {
  readonly id: Uuid;
  readonly atMs: number;
  /** Plaintext operational (plan §7). */
  readonly action: string;
  readonly outcome: AuditOutcome;
  readonly actorDisplayName: string | null;
  readonly targetKind: 'vault' | 'item' | 'collection' | 'device' | 'session' | 'grant' | 'org';
  /**
   * plan §9: subjects with org-scope view_history get REDACTED ROWS, NOT OMISSION. When true the
   * row is present and the identity is withheld, and the UI must say so rather than render a gap.
   */
  readonly redacted: boolean;
  readonly targetName: string | null;
}

/* ============================================================================================
 * WAVE 2 — WHAT THIS APP NEEDS FROM @mv/contracts AND @mv/crypto
 * ============================================================================================
 *
 * FROM @mv/contracts
 * ------------------
 * 1. Branded id types + Zod schemas: OrgId, UserId, VaultId, CollectionId, ItemId,
 *    ItemVersionId, KeyId, DeviceId, FieldId. The SCHEMAS matter as much as the types: the
 *    router's validateSearch parses `vaultId`/`itemId` out of the URL and needs a real parser,
 *    not a cast (src/app/search-params.ts).
 * 2. `Capability` enum + `hasCapability(mask, cap)` + the `CapsVersion` constant this build
 *    understands. Required so the UI can fail closed on an unrecognised capsVersion (plan §6:
 *    "renders everything disabled and prompts for reload"). The UI needs the NAMES to label the
 *    16-row capability list in the effective-access explainer; it must not need the BIT VALUES.
 * 3. `ProblemDetails` schema + the closed `ProblemCode` enum + a `messageId` catalogue key type.
 *    The UI owns wording and screen-reader phrasing (plan §8); it needs the exhaustive key union
 *    so a new server messageId is a compile error, not an empty string in a live region.
 * 4. Response envelopes for: GET /vaults, GET /vaults/:id/index, GET /items/:id (with the
 *    per-field envelope list and the Merkle leaf hashes for WITHHELD fields — L1), GET
 *    /audit/events, GET /access/effective. Each must carry per-row `allowed`/`conditional`
 *    masks and `capsVersion` (plan §6).
 * 5. Header names as constants: MV-Access-Generation, MV-Server-Time, MV-Policy-Version,
 *    MV-Request-Id, MV-Step-Up. MV-Server-Time drives TOTP skew and must not be read from a
 *    string literal in three different files.
 * 6. The step-up challenge body shape for a 401 STEP_UP_REQUIRED (tier, scope, expiry) and the
 *    tier-2 single-use token request shape.
 * 7. `ItemType`, `Ownership`, `Sensitivity`, `VaultKind` enums, and the FIELD REGISTRY per item
 *    type (field_id → { fieldClass, labelMessageId }). The Add-credential wizard is generated
 *    from this registry; today it is hardcoded for `login` only.
 * 8. `ExposureEventKind` — the exact enum for reveal / copy / export / view_totp / launch /
 *    read_aloud. The UI emits these; they must not be free strings. NOTE: `launch` and
 *    `read_aloud` are NEW and may not be in the backend's current list — see the report.
 *
 * FROM @mv/crypto
 * ---------------
 * 9.  The `CryptoAdapter` interface above, as the package's own export, plus the worker
 *     bootstrap (`createCryptoClient(): Promise<CryptoAdapter>`) including the WASM SHA-384 pin
 *     check. The UI must be able to distinguish "worker failed to start" from "wrong password"
 *     without reading an error message.
 * 10. `Secret` — ideally OWNED BY @mv/crypto, since the worker is what produces plaintext. The
 *     local implementation in src/secret-boundary/ is a placeholder with the required hostile
 *     behaviours already asserted; if @mv/crypto exports its own, delete ours and keep the
 *     invariant tests.
 * 11. `KdfParams` + the client-enforced floor constants (m≥32MiB, t≥2) as EXPORTED VALUES, so
 *     the /locked screen can show the user which parameters were used and the refuse-to-unlock
 *     path is testable from the UI side (criterion 5).
 * 12. `CryptoError` with a code-only shape. No message field. If the package ships a `message`,
 *     criterion 9 becomes untestable from the UI.
 * 13. A `formatFingerprint(publicKey): string` helper for the org key log / recovery public-key
 *     fingerprint shown in /security (plan §5.6). The UI must not do its own hex grouping.
 * 14. The AAD reconstruction inputs (plan §5.3) as an explicit parameter object, so the UI can
 *     be seen to pass route-derived ids and never response-body ids ("normative decryption rule").
 */
