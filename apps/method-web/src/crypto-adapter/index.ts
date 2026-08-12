/**
 * Crypto adapter — PLACEHOLDER.
 *
 * CODEOWNERS: /apps/method-web/src/crypto-adapter/** is @frontend @security. Nothing in this
 * directory ships without Security review (CLAUDE.md §70).
 *
 * This wave implements NO cryptography. @mv/crypto is being written concurrently and is not
 * importable. Every method below returns a typed NOT_IMPLEMENTED error rather than throwing,
 * both because plan §8 requires Result types over exceptions ("stacks get serialised by error
 * reporters and capture locals") and because a stub that throws produces a stack that looks like
 * a real failure in triage.
 *
 * WHAT WAVE 2 MUST REPLACE THIS WITH — and what it must NOT do:
 *   - The real adapter is a thin client over a MODULE WEB WORKER that owns libsodium-wrappers-sumo
 *     and @hpke/*. This file must never import a crypto library directly; if it does, key material
 *     lands on the main thread where sodium_memzero cannot reach it reliably and where a heap
 *     snapshot taken while unlocked contains it.
 *   - `unlock` must read Argon2id params from the server envelope and enforce the client-side
 *     floor (m ≥ 32 MiB, t ≥ 2) BEFORE deriving. Criterion 5: a stubbed server returning
 *     t=1/m=8MiB or a zero salt must cause a refusal, and that refusal is a UI state the /locked
 *     screen has to render — see KDF_PARAMS_BELOW_FLOOR.
 *   - `lock` must sodium_memzero every key buffer and THEN terminate. Plan §8: "worker.terminate()
 *     is not zeroisation".
 *   - `decryptItem` must reconstruct AAD from ids the CLIENT already knows (route params, its own
 *     model) and never from identifiers echoed in the response body (plan §5.3, normative
 *     decryption rule). The signature below takes those ids explicitly for exactly that reason.
 */
import { err } from '@/types/pending';
import type { CryptoAdapter, CryptoError, Result } from '@/types/pending';
import { correlationId } from '@/lib/ids';

function notImplemented(): Result<never, CryptoError> {
  return err<CryptoError>({ code: 'NOT_IMPLEMENTED', correlationId: correlationId() });
}

export const placeholderCryptoAdapter: CryptoAdapter = {
  unlock: () => Promise.resolve(notImplemented()),
  lock: () => Promise.resolve(),
  decryptItem: () => Promise.resolve(notImplemented()),
  encryptItem: () => Promise.resolve(notImplemented()),
  wrapKeyForRecipient: () => Promise.resolve(notImplemented()),
  generateSecret: () => Promise.resolve(notImplemented()),
  validateEnvelope: () => notImplemented(),
  deriveTotp: () => Promise.resolve(notImplemented()),
};

/**
 * Wave 2 replaces this with `createCryptoClient()` from @mv/crypto, which must:
 *   1. fetch the WASM binary,
 *   2. verify its SHA-384 against a pinned constant BEFORE instantiation (plan §3; criterion 28
 *      requires a byte-flipped binary to refuse to initialise and the app to fail closed rather
 *      than fall back to a JS implementation),
 *   3. start the module worker,
 *   4. resolve only once the worker has confirmed initialisation.
 */
export function getCryptoAdapter(): CryptoAdapter {
  return placeholderCryptoAdapter;
}
