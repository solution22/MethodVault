/**
 * Canonical envelope wire format — normative v1 (plan §5.3).
 *
 * This module is the single source of truth for the byte layout, the suite
 * allowlist and the size caps. `@mv/crypto/header` MUST import these constants
 * rather than restate them: two copies of a wire format is how a downgrade
 * gets through.
 *
 * What this module does NOT do: any cryptography. It measures and range-checks
 * bytes. Everything it rejects is rejected *before any key material is touched*
 * (Slice 1 criterion 11).
 *
 * The AAD is described here for reference only. It is **reconstructed
 * independently by each side and never transported**; the layout constants
 * exist so that `@mv/crypto` and the conformance tests agree on offsets.
 */
import { z } from "zod";

import {
  Base64UrlSchema,
  UuidSchema,
  base64UrlDecodedLength,
  decodeBase64Url,
  utf8Length,
} from "./primitives.js";

/* ------------------------------------------------------------------ suites */

/**
 * `suite_id` allowlist. Unknown ⇒ 400, never pass-through (plan §9).
 * 0x01 = MV1.XCHACHA20POLY1305 / ARGON2ID / HPKE-X25519-SHA256-CHACHA20POLY1305
 */
export const SUITE_MV1 = 0x01 as const;
export const SUPPORTED_SUITE_IDS = [SUITE_MV1] as const;
export const SUITE_LABELS: Readonly<Record<number, string>> = Object.freeze({
  [SUITE_MV1]: "MV1.XCHACHA20POLY1305/ARGON2ID/HPKE-X25519-SHA256-CHACHA20POLY1305",
});

/** `format_version` allowlist. */
export const FORMAT_VERSION_1 = 0x01 as const;
export const SUPPORTED_FORMAT_VERSIONS = [FORMAT_VERSION_1] as const;

/** Wrapped-key algorithm allowlist for `key_envelopes`. */
export const WRAP_ALGORITHMS = ["HPKE-X25519-HKDF-SHA256-CHACHA20POLY1305-AUTH"] as const;
export type WrapAlgorithm = (typeof WRAP_ALGORITHMS)[number];
export const WrapAlgorithmSchema = z.enum(WRAP_ALGORITHMS);

/* ---------------------------------------------------------------- classes */

/**
 * Field classes (plan §5.3).
 *  1 tree    — vault / collection / tag name        → vault INDEX key (adjudication L2)
 *  2 meta    — item name, username, URIs, labels    → vault INDEX key
 *  3 secret  — password, TOTP seed, note body       → vault CONTENT key (adjudication L3)
 *  4 history — prior values of class 2/3            → the key of the version it belongs to
 */
export const FIELD_CLASS_TREE = 1 as const;
export const FIELD_CLASS_META = 2 as const;
export const FIELD_CLASS_SECRET = 3 as const;
export const FIELD_CLASS_HISTORY = 4 as const;

export const FIELD_CLASSES = [
  FIELD_CLASS_TREE,
  FIELD_CLASS_META,
  FIELD_CLASS_SECRET,
  FIELD_CLASS_HISTORY,
] as const;
export type FieldClass = (typeof FIELD_CLASSES)[number];

export const FieldClassSchema = z.union([
  z.literal(FIELD_CLASS_TREE),
  z.literal(FIELD_CLASS_META),
  z.literal(FIELD_CLASS_SECRET),
  z.literal(FIELD_CLASS_HISTORY),
]);

/** Which vault key kind a class must be encrypted under. Checked server-side against `vault_keys.kind`. */
export const CLASS_KEY_KIND: Readonly<Record<FieldClass, "index" | "content">> = Object.freeze({
  [FIELD_CLASS_TREE]: "index",
  [FIELD_CLASS_META]: "index",
  [FIELD_CLASS_SECRET]: "content",
  // History rows carry the key of the version they belong to; the class of the
  // *original* field determines the kind, so the server checks the recorded
  // `origin_field_class` rather than 4 itself.
  [FIELD_CLASS_HISTORY]: "content",
});

/* ----------------------------------------------------------------- layout */

/** Byte offsets of the wire record. Any change is a `format_version` bump. */
export const ENVELOPE_LAYOUT = Object.freeze({
  suiteId: 0,
  formatVersion: 1,
  fieldClass: 2,
  reserved: 3,
  nonce: 4,
  nonceLength: 24,
  ciphertext: 28,
  /** Poly1305 tag is the last 16 bytes of `ciphertext‖tag`. */
  tagLength: 16,
  headerLength: 28,
});

/** Per-class ciphertext‖tag caps, in bytes (plan §5.3). */
export const MAX_CIPHERTEXT_BYTES: Readonly<Record<FieldClass, number>> = Object.freeze({
  [FIELD_CLASS_TREE]: 4 * 1024,
  [FIELD_CLASS_META]: 64 * 1024 + 16,
  [FIELD_CLASS_SECRET]: 64 * 1024 + 16,
  [FIELD_CLASS_HISTORY]: 64 * 1024 + 16,
});

/** Aggregate cap across every envelope of one item version. */
export const MAX_ITEM_AGGREGATE_BYTES = 1024 * 1024;

/** Maximum number of field envelopes in one version (plan §9). */
export const MAX_FIELD_ENVELOPES_PER_VERSION = 64;

/** HPKE wrapped-key blob cap — sized for a future ML-KEM-768 + X25519 hybrid so the column never migrates. */
export const MAX_WRAPPED_KEY_BYTES = 4 * 1024;

/** `sodium_pad` block size applied before encryption (ISO/IEC 7816-4). */
export const PAD_BLOCK_BYTES: Readonly<Record<FieldClass, number>> = Object.freeze({
  [FIELD_CLASS_TREE]: 32,
  [FIELD_CLASS_META]: 32,
  [FIELD_CLASS_SECRET]: 64,
  [FIELD_CLASS_HISTORY]: 64,
});

/**
 * AAD layout (plan §5.3) — **documentation and offsets only**.
 * Reconstructed independently by both sides; never present on the wire.
 * Fixed-width UUIDs, exactly one length prefix, exactly this order.
 * No JSON, CBOR or JCS anywhere in the AAD path.
 */
export const AAD_LAYOUT = Object.freeze({
  domainSeparator: "MV1-AAD\u0000",
  domainSeparatorBytes: 8,
  aadVersion: 1,
  order: [
    "domain_separator:8",
    "aad_version:u8",
    "suite_id:u8",
    "field_class:u8",
    "org_id:16",
    "scope_id:16",
    "object_id:16",
    "version_id:16",
    "key_id:16",
    "field_id_len:u16",
    "field_id:utf8",
  ] as const,
  maxFieldIdBytes: 64,
});

/* --------------------------------------------------------------- field ids */

export const MAX_FIELD_ID_BYTES = 64;

/** The one reserved field id: the single class-1/2 index envelope of a version. */
export const INDEX_FIELD_ID = "__index" as const;

/** Item types (docs/00 "core functional scope"). */
export const ITEM_TYPES = [
  "login",
  "api_key",
  "secure_note",
  "licence",
  "server",
  "database",
  "recovery_code",
  "totp",
] as const;
export type ItemType = (typeof ITEM_TYPES)[number];
export const ItemTypeSchema = z.enum(ITEM_TYPES);

/**
 * Class-3 field-id registry per item type. A `field_id` must be in the registry
 * for the item's type, or a UUID (custom field).
 *
 * Custom field ids are UUIDs, never labels: a `field_id` of "AWS root password"
 * would be a plaintext leak in a column classified as operational metadata.
 * Labels live inside the class-2 index envelope.
 */
export const SECRET_FIELD_REGISTRY: Readonly<Record<ItemType, readonly string[]>> = Object.freeze({
  login: Object.freeze(["password", "totp_seed", "note_body"]),
  api_key: Object.freeze(["api_key", "api_secret", "note_body"]),
  secure_note: Object.freeze(["note_body"]),
  licence: Object.freeze(["licence_key", "note_body"]),
  server: Object.freeze(["password", "ssh_private_key", "ssh_passphrase", "note_body"]),
  database: Object.freeze(["password", "connection_string", "note_body"]),
  recovery_code: Object.freeze(["recovery_codes", "note_body"]),
  totp: Object.freeze(["totp_seed", "note_body"]),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REGISTRY_NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;

export const FieldIdSchema = z
  .string()
  .min(1)
  .max(MAX_FIELD_ID_BYTES)
  .refine((s) => utf8Length(s) <= MAX_FIELD_ID_BYTES, `field_id must be ≤ ${MAX_FIELD_ID_BYTES} UTF-8 bytes`)
  .refine(
    (s) => s === INDEX_FIELD_ID || UUID_RE.test(s) || REGISTRY_NAME_RE.test(s),
    "field_id must be a registry name, a lowercase UUID, or __index",
  );

export function isCustomFieldId(fieldId: string): boolean {
  return UUID_RE.test(fieldId);
}

export function isFieldIdValidFor(itemType: ItemType, fieldId: string): boolean {
  if (fieldId === INDEX_FIELD_ID) return true;
  if (isCustomFieldId(fieldId)) return true;
  return SECRET_FIELD_REGISTRY[itemType].includes(fieldId);
}

/* --------------------------------------------------------------- envelope */

export interface EnvelopeHeader {
  readonly suiteId: number;
  readonly formatVersion: number;
  readonly fieldClass: number;
  readonly reserved: number;
  readonly nonce: Uint8Array;
  readonly ciphertextLength: number;
  readonly totalLength: number;
}

export type EnvelopeHeaderResult =
  | { readonly ok: true; readonly header: EnvelopeHeader }
  | { readonly ok: false; readonly reason: EnvelopeRejectReason; readonly at?: string };

/** Closed set of structural rejection reasons. Feeds `ENVELOPE_REJECTED` detail templates. */
export const ENVELOPE_REJECT_REASONS = [
  "malformed_base64url",
  "too_short",
  "unknown_suite_id",
  "unknown_format_version",
  "unknown_field_class",
  "reserved_byte_not_zero",
  "class_mismatch",
  "ciphertext_too_short",
  "ciphertext_too_long",
] as const;
export type EnvelopeRejectReason = (typeof ENVELOPE_REJECT_REASONS)[number];

/**
 * Parse and structurally validate a base64url envelope record.
 * Pure, allocation-bounded, and returns a typed result rather than throwing —
 * a thrown error would serialise the offending bytes into a stack trace.
 */
export function parseEnvelopeHeader(value: string): EnvelopeHeaderResult {
  const bytes = decodeBase64Url(value);
  if (bytes === null) return { ok: false, reason: "malformed_base64url" };
  if (bytes.length < ENVELOPE_LAYOUT.headerLength + ENVELOPE_LAYOUT.tagLength) {
    return { ok: false, reason: "too_short" };
  }
  const suiteId = bytes[ENVELOPE_LAYOUT.suiteId]!;
  const formatVersion = bytes[ENVELOPE_LAYOUT.formatVersion]!;
  const fieldClass = bytes[ENVELOPE_LAYOUT.fieldClass]!;
  const reserved = bytes[ENVELOPE_LAYOUT.reserved]!;

  if (!(SUPPORTED_SUITE_IDS as readonly number[]).includes(suiteId)) {
    return { ok: false, reason: "unknown_suite_id" };
  }
  if (!(SUPPORTED_FORMAT_VERSIONS as readonly number[]).includes(formatVersion)) {
    return { ok: false, reason: "unknown_format_version" };
  }
  if (!(FIELD_CLASSES as readonly number[]).includes(fieldClass)) {
    return { ok: false, reason: "unknown_field_class" };
  }
  if (reserved !== 0x00) return { ok: false, reason: "reserved_byte_not_zero" };

  const ciphertextLength = bytes.length - ENVELOPE_LAYOUT.headerLength;
  if (ciphertextLength <= ENVELOPE_LAYOUT.tagLength) {
    return { ok: false, reason: "ciphertext_too_short" };
  }
  if (ciphertextLength > MAX_CIPHERTEXT_BYTES[fieldClass as FieldClass]) {
    return { ok: false, reason: "ciphertext_too_long" };
  }

  return {
    ok: true,
    header: {
      suiteId,
      formatVersion,
      fieldClass,
      reserved,
      nonce: bytes.subarray(ENVELOPE_LAYOUT.nonce, ENVELOPE_LAYOUT.nonce + ENVELOPE_LAYOUT.nonceLength),
      ciphertextLength,
      totalLength: bytes.length,
    },
  };
}

/** A base64url envelope record whose header parses and whose caps hold. */
export const EnvelopeBytesSchema = Base64UrlSchema.superRefine((value, ctx) => {
  const result = parseEnvelopeHeader(value);
  if (!result.ok) {
    ctx.addIssue({ code: "custom", message: `envelope rejected: ${result.reason}` });
  }
});

/**
 * One field envelope as carried in a request or response body.
 *
 * `keyId` is transported because the reader needs it to reconstruct the AAD and
 * the server needs it to check `vault_keys.kind` against the class. `orgId`,
 * `vaultId`, `itemId` and `versionId` are **not** carried per envelope — the
 * client derives them from the URL it called and the server from the session
 * and the row. Anything present in two places is a disagreement waiting to
 * happen (plan §9).
 */
export const FieldEnvelopeSchema = z
  .strictObject({
    fieldId: FieldIdSchema,
    fieldClass: FieldClassSchema,
    keyId: UuidSchema,
    envelope: EnvelopeBytesSchema,
  })
  .superRefine((v, ctx) => {
    const parsed = parseEnvelopeHeader(v.envelope);
    if (parsed.ok && parsed.header.fieldClass !== v.fieldClass) {
      ctx.addIssue({
        code: "custom",
        path: ["fieldClass"],
        message: "envelope rejected: class_mismatch",
      });
    }
  });

export type FieldEnvelope = z.infer<typeof FieldEnvelopeSchema>;

/**
 * A field the caller is not entitled to receive. The server supplies the
 * Merkle leaf hash so a restricted reader can still verify the version
 * signature without receiving the withheld ciphertext, and so that a
 * *removed* field is detectable (adjudication L1).
 */
export const WithheldFieldSchema = z.strictObject({
  fieldId: FieldIdSchema,
  fieldClass: FieldClassSchema,
  /** SHA-256(field_id ‖ envelope_bytes), base64url, 32 bytes. */
  leafHash: Base64UrlSchema.refine(
    (s) => base64UrlDecodedLength(s) === 32,
    "leafHash must decode to exactly 32 bytes",
  ),
});
export type WithheldField = z.infer<typeof WithheldFieldSchema>;

/** Aggregate size check across one version's envelopes. */
export function aggregateEnvelopeBytes(envelopes: readonly FieldEnvelope[]): number {
  let total = 0;
  for (const e of envelopes) total += base64UrlDecodedLength(e.envelope);
  return total;
}

export const FieldEnvelopeListSchema = z
  .array(FieldEnvelopeSchema)
  .max(MAX_FIELD_ENVELOPES_PER_VERSION)
  .superRefine((list, ctx) => {
    if (aggregateEnvelopeBytes(list) > MAX_ITEM_AGGREGATE_BYTES) {
      ctx.addIssue({ code: "custom", message: "envelope rejected: item_aggregate_too_long" });
    }
    const seen = new Set<string>();
    for (const e of list) {
      if (seen.has(e.fieldId)) {
        ctx.addIssue({ code: "custom", message: `duplicate field_id: ${e.fieldId}` });
      }
      seen.add(e.fieldId);
    }
  });

/** Exactly one class-1/2 index envelope must be present in a version (plan §9). */
export const IndexEnvelopeSchema = FieldEnvelopeSchema.superRefine((v, ctx) => {
  if (v.fieldId !== INDEX_FIELD_ID) {
    ctx.addIssue({ code: "custom", path: ["fieldId"], message: `index envelope must use field_id ${INDEX_FIELD_ID}` });
  }
  if (v.fieldClass !== FIELD_CLASS_TREE && v.fieldClass !== FIELD_CLASS_META) {
    ctx.addIssue({ code: "custom", path: ["fieldClass"], message: "index envelope must be class 1 or 2" });
  }
});

/** A wrapped key blob (HPKE output), base64url, ≤ 4 KiB. */
export const WrappedKeySchema = Base64UrlSchema.refine(
  (s) => {
    const n = base64UrlDecodedLength(s);
    return n > 0 && n <= MAX_WRAPPED_KEY_BYTES;
  },
  `wrapped key must decode to between 1 and ${MAX_WRAPPED_KEY_BYTES} bytes`,
);
