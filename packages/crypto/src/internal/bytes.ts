/**
 * Byte primitives shared by the `./header` and `./envelope` subpaths.
 *
 * DEPENDENCY RULE: this module must remain dependency-free and must never
 * import libsodium, HPKE or anything else able to decrypt. It is reachable from
 * `./header`, which the API server imports. See `test/lint/subpath-isolation.test.ts`.
 *
 * Encoders here are hand-written rather than delegating to `Buffer`, `atob` or
 * `btoa` so that identical bytes are produced in Node, in a browser and in a
 * module Web Worker with no environment branching — a base64url decoder that
 * behaves differently per runtime is a wire-format bug waiting for production.
 */

import { AadInputError, MalformedRecordError } from './errors.js';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export const NIL_UUID = '00000000-0000-0000-0000-000000000000';

export function utf8Encode(value: string): Uint8Array {
  return textEncoder.encode(value);
}

export function utf8Decode(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

export function concatBytes(...parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

export function u8(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new MalformedRecordError('u8 value out of range', { value });
  }
  return Uint8Array.of(value);
}

export function u16be(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new MalformedRecordError('u16 value out of range', { value });
  }
  return Uint8Array.of((value >>> 8) & 0xff, value & 0xff);
}

export function u32be(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new MalformedRecordError('u32 value out of range', { value });
  }
  return Uint8Array.of((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
}

/** Big-endian unsigned 64-bit. Used for `client_ts_ms` in the version struct. */
export function u64be(value: number | bigint): Uint8Array {
  const v = typeof value === 'bigint' ? value : BigInt(value);
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new MalformedRecordError('u64 value is not a safe integer', {});
  }
  if (v < 0n || v > 0xffff_ffff_ffff_ffffn) {
    throw new MalformedRecordError('u64 value out of range', {});
  }
  const out = new Uint8Array(8);
  let rest = v;
  for (let i = 7; i >= 0; i--) {
    out[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
}

const UUID_TEXT =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * Parse the canonical textual UUID form into 16 fixed-width bytes.
 *
 * Strict on purpose: the AAD is a security boundary, so `"1-2-3-4-5"`,
 * braces, `urn:uuid:` prefixes and Microsoft-style variants are all rejected
 * rather than coerced. Two clients that disagree about how to normalise an id
 * would compute different AAD and silently fail to interoperate.
 */
export function parseUuid(value: string, label: string): Uint8Array {
  if (typeof value !== 'string' || !UUID_TEXT.test(value)) {
    throw new AadInputError('identifier is not a canonical UUID', { field: label });
  }
  const hex = value.replace(/-/g, '');
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function formatUuid(bytes: Uint8Array): string {
  if (bytes.length !== 16) {
    throw new MalformedRecordError('UUID byte length must be 16', { length: bytes.length });
  }
  const hex = hexEncode(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isNilUuid(value: string): boolean {
  return value === NIL_UUID;
}

const HEX = '0123456789abcdef';

export function hexEncode(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += HEX[(b >> 4) & 0x0f]! + HEX[b & 0x0f]!;
  return out;
}

export function hexDecode(value: string): Uint8Array {
  if (value.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(value)) {
    throw new MalformedRecordError('value is not valid hex', { length: value.length });
  }
  const out = new Uint8Array(value.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

const B64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64URL_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64URL_ALPHABET.length; i++) table[B64URL_ALPHABET.charCodeAt(i)] = i;
  return table;
})();

/** Unpadded base64url (RFC 4648 §5). Envelopes travel this way inside JSON. */
export function base64urlEncode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += B64URL_ALPHABET[(n >> 18) & 63]! + B64URL_ALPHABET[(n >> 12) & 63]! +
      B64URL_ALPHABET[(n >> 6) & 63]! + B64URL_ALPHABET[n & 63]!;
  }
  const remaining = bytes.length - i;
  if (remaining === 1) {
    const n = bytes[i]! << 16;
    out += B64URL_ALPHABET[(n >> 18) & 63]! + B64URL_ALPHABET[(n >> 12) & 63]!;
  } else if (remaining === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += B64URL_ALPHABET[(n >> 18) & 63]! + B64URL_ALPHABET[(n >> 12) & 63]! +
      B64URL_ALPHABET[(n >> 6) & 63]!;
  }
  return out;
}

/**
 * Strict unpadded base64url decode.
 *
 * Rejects `=` padding, standard-alphabet `+`/`/`, whitespace and a trailing
 * partial group. Lenient decoders create malleability: two distinct strings
 * decoding to the same bytes means a uniqueness constraint on the encoded form
 * (for example `(key_id, nonce)`) can be bypassed.
 */
export function base64urlDecode(value: string): Uint8Array {
  if (typeof value !== 'string') {
    throw new MalformedRecordError('base64url input is not a string', {});
  }
  const len = value.length;
  if (len % 4 === 1) {
    throw new MalformedRecordError('base64url length is not a valid group size', { length: len });
  }
  const full = Math.floor(len / 4);
  const tail = len - full * 4;
  const outLength = full * 3 + (tail === 2 ? 1 : tail === 3 ? 2 : 0);
  const out = new Uint8Array(outLength);
  let o = 0;

  const sextet = (index: number): number => {
    const code = value.charCodeAt(index);
    const v = code < 128 ? B64URL_LOOKUP[code]! : -1;
    if (v < 0) throw new MalformedRecordError('base64url contains an invalid character', { offset: index });
    return v;
  };

  let i = 0;
  for (let g = 0; g < full; g++, i += 4) {
    const n = (sextet(i) << 18) | (sextet(i + 1) << 12) | (sextet(i + 2) << 6) | sextet(i + 3);
    out[o++] = (n >> 16) & 0xff;
    out[o++] = (n >> 8) & 0xff;
    out[o++] = n & 0xff;
  }
  if (tail === 2) {
    const n = (sextet(i) << 18) | (sextet(i + 1) << 12);
    if ((n & 0xffff) !== 0) throw new MalformedRecordError('base64url has non-canonical trailing bits', {});
    out[o] = (n >> 16) & 0xff;
  } else if (tail === 3) {
    const n = (sextet(i) << 18) | (sextet(i + 1) << 12) | (sextet(i + 2) << 6);
    if ((n & 0xff) !== 0) throw new MalformedRecordError('base64url has non-canonical trailing bits', {});
    out[o++] = (n >> 16) & 0xff;
    out[o] = (n >> 8) & 0xff;
  }
  return out;
}

/**
 * Length-checked, branch-free byte comparison.
 *
 * HONEST LIMIT: JavaScript makes no timing guarantees. JIT tiering, GC and
 * bounds-check elimination can all reintroduce data-dependent timing. This is
 * defence in depth over comparisons that are already authenticated by a MAC or
 * a signature; it must never be relied on as *the* control. Length is compared
 * first and leaks, which is fine — all comparands here are fixed-length.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/** Lexicographic comparison over raw bytes. Used to order Merkle leaves. */
export function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = a[i]! - b[i]!;
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return a.length === b.length ? 0 : a.length < b.length ? -1 : 1;
}

/**
 * Best-effort overwrite for buffers reachable from `./header`.
 *
 * `./envelope` uses `sodium.memzero` instead, which wipes WASM linear memory.
 * Neither can erase a value that ever became a JavaScript string — see
 * docs/11 §4 "Not enforceable".
 */
export function bestEffortZeroise(...buffers: readonly (Uint8Array | null | undefined)[]): void {
  for (const b of buffers) if (b) b.fill(0);
}
