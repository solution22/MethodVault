/**
 * Shared primitive schemas and byte helpers.
 *
 * Nothing in this file performs cryptography. It parses and measures bytes so
 * that the API can reject malformed wire records before any key material is
 * touched (plan §9, Slice 1 criterion 11).
 */
import { z } from "zod";

/** RFC 4122 / RFC 9562 UUID string, lowercase canonical form. */
export const UuidSchema = z.uuid();
export type Uuid = z.infer<typeof UuidSchema>;

/** Unpadded base64url (RFC 4648 §5). Padding is rejected: one encoding, one byte string. */
export const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

export const Base64UrlSchema = z
  .string()
  .min(1)
  .regex(BASE64URL_RE, "must be unpadded base64url (RFC 4648 §5)")
  .refine((s) => s.length % 4 !== 1, "invalid base64url length");

export type Base64Url = z.infer<typeof Base64UrlSchema>;

/** RFC 3339 timestamp with a mandatory `Z` offset. Wall-clock strings only, never Date objects on the wire. */
export const InstantSchema = z.iso.datetime({ offset: false });
export type Instant = z.infer<typeof InstantSchema>;

/** Milliseconds since the Unix epoch, as a safe integer. */
export const EpochMillisSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

/** Decoded byte length of an unpadded base64url string. Returns -1 for an impossible length. */
export function base64UrlDecodedLength(value: string): number {
  const rem = value.length % 4;
  if (rem === 1) return -1;
  return Math.floor((value.length * 3) / 4);
}

const B64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64URL_LOOKUP: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries([...B64URL_ALPHABET].map((c, i) => [c, i])),
);

/**
 * Decode unpadded base64url to bytes. Returns `null` on any malformed input
 * rather than throwing, so callers can turn it into a typed problem response
 * without an exception carrying the offending string into a stack trace.
 */
export function decodeBase64Url(value: string): Uint8Array | null {
  if (!BASE64URL_RE.test(value)) return null;
  const outLen = base64UrlDecodedLength(value);
  if (outLen < 0) return null;
  const out = new Uint8Array(outLen);
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (const ch of value) {
    const v = B64URL_LOOKUP[ch];
    if (v === undefined) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
  }
  // Trailing bits must be zero; a non-zero remainder means two strings would
  // decode to the same bytes, which would break `(key_id, nonce)` uniqueness.
  if (bits > 0 && (acc & ((1 << bits) - 1)) !== 0) return null;
  return o === outLen ? out : null;
}

/** Encode bytes as unpadded base64url. */
export function encodeBase64Url(bytes: Uint8Array): string {
  let out = "";
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 6) {
      bits -= 6;
      out += B64URL_ALPHABET[(acc >> bits) & 0x3f];
    }
  }
  if (bits > 0) out += B64URL_ALPHABET[(acc << (6 - bits)) & 0x3f];
  return out;
}

/** UTF-8 byte length of a string, without allocating when it is pure ASCII. */
export function utf8Length(value: string): number {
  let n = 0;
  for (const ch of value) {
    const cp = ch.codePointAt(0) ?? 0;
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

/** A base64url string of an exact decoded byte length. */
export function base64UrlOfLength(bytes: number, label: string) {
  return Base64UrlSchema.refine(
    (s) => base64UrlDecodedLength(s) === bytes,
    `${label} must decode to exactly ${bytes} bytes`,
  );
}

/** A base64url string within a decoded byte-length range. */
export function base64UrlWithin(min: number, max: number, label: string) {
  return Base64UrlSchema.refine((s) => {
    const n = base64UrlDecodedLength(s);
    return n >= min && n <= max;
  }, `${label} must decode to between ${min} and ${max} bytes`);
}
