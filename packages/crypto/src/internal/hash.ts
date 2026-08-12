/**
 * SHA-256 for the Merkle version digest.
 *
 * Uses the platform WebCrypto digest rather than libsodium so that `./header`
 * stays free of any code able to decrypt (see `src/header/index.ts`). WebCrypto
 * `digest` is present and identical in Node 22 LTS, every target browser and a
 * module Web Worker, and it is the only hash primitive this subpath needs.
 *
 * The digest is async because `crypto.subtle.digest` is. That propagates
 * through the Merkle API; it is not worth a synchronous re-implementation of
 * SHA-256 to avoid, and a hand-rolled hash would violate `docs/01` principle 3.
 */

import { NotInitialisedError } from './errors.js';

export const SHA256_LENGTH = 32;

function subtle(): SubtleCrypto {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c || typeof c.subtle?.digest !== 'function') {
    throw new NotInitialisedError(
      'WebCrypto SubtleCrypto is unavailable; a secure context is required',
    );
  }
  return c.subtle;
}

export async function sha256(...parts: readonly Uint8Array[]): Promise<Uint8Array> {
  let total = 0;
  for (const p of parts) total += p.length;
  const input = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    input.set(p, offset);
    offset += p.length;
  }
  const digest = await subtle().digest('SHA-256', input);
  return new Uint8Array(digest);
}
