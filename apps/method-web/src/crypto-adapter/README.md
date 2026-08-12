# `src/crypto-adapter/` — co-owned by @frontend and @security

CODEOWNERS maps `/apps/method-web/src/crypto-adapter/**` to `@frontend @security`. Nothing here
merges on a frontend approval alone (CLAUDE.md §70: "Require independent review before shipping
cryptography, recovery or key-sharing code").

## What is here now

A typed placeholder. No cryptography, no key material, no worker. Every method returns
`{ ok: false, error: { code: 'NOT_IMPLEMENTED' } }`.

## What must be true of the replacement

| Requirement | Source |
|---|---|
| All primitives run in a **module Web Worker**, never on the main thread | plan §3, §8 |
| WASM SHA-384 **pinned and verified before instantiation**; a byte-flipped binary refuses to initialise and the app fails closed with no JS fallback | plan §3, criterion 28 |
| `unlock` enforces the client-side Argon2id floor (m ≥ 32 MiB, t ≥ 2) **before** deriving, using params read from the server envelope rather than hard-coded | criterion 5 |
| `lock` calls `sodium_memzero` on every key buffer **and then** terminates. `terminate()` is not zeroisation | plan §8 |
| AAD is reconstructed from **ids the client already knows** (route params, own model), never from identifiers echoed in the response body | plan §5.3 |
| Errors are **code-only**. No message, no ciphertext, no key bytes, no partial plaintext | criterion 9 |
| `Result` types, never thrown exceptions | plan §8 |
| A withheld class-3 field still verifies via its Merkle leaf hash | plan §5.4 (L1) |

## What this directory must never do

- Import a crypto library into the main thread.
- Accept an `algorithm` string from a response body (plan R8: free-text `algorithm` invites
  downgrade and confusion).
- Return plaintext as a `string` to the caller. It returns `Secret`, which is what stops the
  value entering router state or the query cache.
- Log anything. Not even a length.
