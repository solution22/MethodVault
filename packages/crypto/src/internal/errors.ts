/**
 * Typed cryptographic errors.
 *
 * SECURITY CONTRACT (docs/11 §10, §14 criterion 9; docs/01 principle 11):
 *
 *   No error thrown by this package may contain ciphertext, plaintext, key
 *   material, nonces, tags, passwords or any other byte string derived from a
 *   secret — not in `message`, not in `detail`, not in `stack`, not in a
 *   `cause` chain.
 *
 * That is enforced structurally rather than by review:
 *
 *   1. `message` is built only from a fixed, static per-code sentence plus a
 *      rendering of `detail`.
 *   2. `detail` values are restricted to finite numbers, booleans and short
 *      identifier-shaped strings by {@link sanitiseDetail}. Anything else is
 *      replaced with the literal `[redacted]`. Base64 or hex ciphertext is
 *      longer than the cap and/or contains disallowed characters, so it cannot
 *      survive sanitisation.
 *   3. Nothing in this package ever passes `{ cause }`. A cause chain is a
 *      classic leak route because reporters serialise it recursively, and the
 *      underlying libsodium/HPKE errors are not under our control.
 *   4. Because `stack` embeds `message`, and `message` is provably safe, the
 *      stack is safe too. `test/lint/no-secret-in-errors.test.ts` asserts this
 *      against real ciphertext and real key bytes.
 *
 * `detail` exists so an operator can act on a rejection (which limit, which
 * class, which length) without ever seeing content. docs/11 §9 permits field
 * ids, lengths and enum values in `problem+json.detail`; this is that set.
 */

/** Closed enum of machine-readable crypto error codes. */
export const CryptoErrorCode = {
  UNKNOWN_SUITE: 'MV_CRYPTO_UNKNOWN_SUITE',
  UNKNOWN_FORMAT_VERSION: 'MV_CRYPTO_UNKNOWN_FORMAT_VERSION',
  UNKNOWN_FIELD_CLASS: 'MV_CRYPTO_UNKNOWN_FIELD_CLASS',
  RESERVED_BYTE_NOT_ZERO: 'MV_CRYPTO_RESERVED_BYTE_NOT_ZERO',
  MALFORMED_RECORD: 'MV_CRYPTO_MALFORMED_RECORD',
  SIZE_LIMIT_EXCEEDED: 'MV_CRYPTO_SIZE_LIMIT_EXCEEDED',
  AAD_INPUT_INVALID: 'MV_CRYPTO_AAD_INPUT_INVALID',
  AAD_MISMATCH: 'MV_CRYPTO_AAD_MISMATCH',
  DECRYPTION_FAILED: 'MV_CRYPTO_DECRYPTION_FAILED',
  KEY_WRAP_FAILED: 'MV_CRYPTO_KEY_WRAP_FAILED',
  KEY_UNWRAP_FAILED: 'MV_CRYPTO_KEY_UNWRAP_FAILED',
  SIGNATURE_INVALID: 'MV_CRYPTO_SIGNATURE_INVALID',
  MERKLE_VERIFICATION_FAILED: 'MV_CRYPTO_MERKLE_VERIFICATION_FAILED',
  KDF_POLICY_VIOLATION: 'MV_CRYPTO_KDF_POLICY_VIOLATION',
  SECRET_MISUSE: 'MV_CRYPTO_SECRET_MISUSE',
  RANDOM_SOURCE_FAILURE: 'MV_CRYPTO_RANDOM_SOURCE_FAILURE',
  NOT_INITIALISED: 'MV_CRYPTO_NOT_INITIALISED',
} as const;

export type CryptoErrorCode = (typeof CryptoErrorCode)[keyof typeof CryptoErrorCode];

/** Values permitted in an error `detail`. Deliberately narrow. */
export type SafeDetailValue = number | boolean | string;
export type CryptoErrorDetail = Readonly<Record<string, SafeDetailValue>>;

const MAX_DETAIL_STRING_LENGTH = 64;
const MAX_DETAIL_KEYS = 8;
/** Identifier-shaped: enum names, field ids, UUIDs, limit names. */
const SAFE_DETAIL_STRING = /^[A-Za-z0-9._:/-]{1,64}$/;
export const REDACTED = '[redacted]';

/**
 * Reduce arbitrary detail to values that provably cannot carry secret bytes.
 * Never throws — an error constructor that can itself throw is a fault-handling
 * hazard, so unsafe input is redacted rather than rejected.
 */
export function sanitiseDetail(detail: Readonly<Record<string, unknown>> | undefined): CryptoErrorDetail {
  if (detail === undefined) return Object.freeze({});
  const out: Record<string, SafeDetailValue> = {};
  let n = 0;
  for (const key of Object.keys(detail)) {
    if (n >= MAX_DETAIL_KEYS) break;
    if (!SAFE_DETAIL_STRING.test(key)) continue;
    const value = detail[key];
    n += 1;
    if (typeof value === 'number') {
      out[key] = Number.isFinite(value) ? value : REDACTED;
    } else if (typeof value === 'boolean') {
      out[key] = value;
    } else if (typeof value === 'string') {
      out[key] = value.length <= MAX_DETAIL_STRING_LENGTH && SAFE_DETAIL_STRING.test(value) ? value : REDACTED;
    } else {
      out[key] = REDACTED;
    }
  }
  return Object.freeze(out);
}

function renderDetail(detail: CryptoErrorDetail): string {
  const keys = Object.keys(detail);
  if (keys.length === 0) return '';
  return ` (${keys.map((k) => `${k}=${String(detail[k])}`).join(', ')})`;
}

/**
 * Base class for every error this package throws.
 *
 * Callers should branch on {@link MvCryptoError.code} (stable, machine-readable)
 * or `instanceof` a subclass, never on the message text.
 */
export class MvCryptoError extends Error {
  readonly code: CryptoErrorCode;
  readonly detail: CryptoErrorDetail;

  constructor(code: CryptoErrorCode, summary: string, detail?: Readonly<Record<string, unknown>>) {
    const safe = sanitiseDetail(detail);
    super(`${code}: ${summary}${renderDetail(safe)}`);
    this.name = new.target.name;
    this.code = code;
    this.detail = safe;
    // Deliberately no `cause`: see the file header.
  }

  /** Safe by construction — the whole object is already sanitised. */
  override toString(): string {
    return this.message;
  }

  toJSON(): { name: string; code: CryptoErrorCode; detail: CryptoErrorDetail } {
    return { name: this.name, code: this.code, detail: this.detail };
  }
}

/** `suite_id` is not in the allowlist. Thrown before any key material is touched. */
export class SuiteRejectedError extends MvCryptoError {
  constructor(detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.UNKNOWN_SUITE, 'unsupported cryptographic suite identifier', detail);
  }
}

/** `format_version` is not in the allowlist. Thrown before any key material is touched. */
export class FormatVersionRejectedError extends MvCryptoError {
  constructor(detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.UNKNOWN_FORMAT_VERSION, 'unsupported envelope format version', detail);
  }
}

export class FieldClassRejectedError extends MvCryptoError {
  constructor(detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.UNKNOWN_FIELD_CLASS, 'field class outside the closed set 1..4', detail);
  }
}

export class ReservedByteError extends MvCryptoError {
  constructor(detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.RESERVED_BYTE_NOT_ZERO, 'reserved byte must be zero', detail);
  }
}

export class MalformedRecordError extends MvCryptoError {
  constructor(summary: string, detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.MALFORMED_RECORD, summary, detail);
  }
}

export class SizeLimitExceededError extends MvCryptoError {
  constructor(summary: string, detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.SIZE_LIMIT_EXCEEDED, summary, detail);
  }
}

export class AadInputError extends MvCryptoError {
  constructor(summary: string, detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.AAD_INPUT_INVALID, summary, detail);
  }
}

export class AadMismatchError extends MvCryptoError {
  constructor(summary: string, detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.AAD_MISMATCH, summary, detail);
  }
}

/**
 * The single failure mode for "this ciphertext did not open".
 *
 * Tag failure, wrong key, wrong AAD and ISO/IEC 7816-4 unpad failure all raise
 * exactly this error with exactly this shape. Distinguishing them would build a
 * padding oracle and would tell an attacker which of the AAD fields they got
 * wrong, so the distinction is deliberately not available to the caller.
 */
export class DecryptionFailedError extends MvCryptoError {
  constructor(detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.DECRYPTION_FAILED, 'authenticated decryption failed', detail);
  }
}

export class KeyWrapError extends MvCryptoError {
  constructor(summary: string, detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.KEY_WRAP_FAILED, summary, detail);
  }
}

export class KeyUnwrapFailedError extends MvCryptoError {
  constructor(detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.KEY_UNWRAP_FAILED, 'HPKE key unwrap failed', detail);
  }
}

export class SignatureInvalidError extends MvCryptoError {
  constructor(summary: string, detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.SIGNATURE_INVALID, summary, detail);
  }
}

export class MerkleVerificationError extends MvCryptoError {
  constructor(summary: string, detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.MERKLE_VERIFICATION_FAILED, summary, detail);
  }
}

/** The client-enforced Argon2id floor refused to derive. See docs/11 §4 threat 3. */
export class KdfPolicyError extends MvCryptoError {
  constructor(summary: string, detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.KDF_POLICY_VIOLATION, summary, detail);
  }
}

export class SecretMisuseError extends MvCryptoError {
  constructor(summary: string, detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.SECRET_MISUSE, summary, detail);
  }
}

export class RandomSourceError extends MvCryptoError {
  constructor(summary: string, detail?: Readonly<Record<string, unknown>>) {
    super(CryptoErrorCode.RANDOM_SOURCE_FAILURE, summary, detail);
  }
}

export class NotInitialisedError extends MvCryptoError {
  constructor(summary: string) {
    super(CryptoErrorCode.NOT_INITIALISED, summary);
  }
}
