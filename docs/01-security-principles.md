# Security Principles

Status: Mandatory planning constraints

1. **Zero knowledge:** server-side services store ciphertext and wrapped keys, not plaintext vault content.
2. **Client-side cryptography:** authorised clients encrypt before network transmission and decrypt only after access is proven.
3. **No custom crypto:** select established algorithms and audited implementations through an ADR and specialist review.
4. **Authentication is not decryption:** SSO/passkeys establish identity; a separate mechanism unlocks vault key material.
5. **Least privilege:** access is scoped, explainable, time-bound where possible and reviewed regularly.
6. **Tenant isolation:** organisation identifiers are derived from trusted authorisation context, never accepted blindly from clients.
7. **Defence in depth:** encryption, authorisation, RLS, session controls, monitoring and secure operations reinforce one another.
8. **Secure failure:** malformed ciphertext, missing keys, stale versions and partial rotations fail closed.
9. **Minimal metadata:** encrypt sensitive metadata; document any metadata intentionally left visible to the server.
10. **Recovery without universal plaintext:** organisation recovery must be explicit, audited and preferably require two authorised people.
11. **No secret observability:** logs and telemetry contain identifiers and event types, never secret values or key material.
12. **Fresh review:** authors do not provide the only review of their own security-critical work.

## Initial algorithm candidates requiring ADR approval

- Password-derived key: Argon2id with versioned parameters calibrated for supported clients
- Authenticated encryption: XChaCha20-Poly1305 or AES-256-GCM
- Public-key wrapping/sharing: vetted library primitive with authenticated recipient binding
- Randomness: operating-system cryptographically secure RNG

Candidate names are not approval. The Security Architect must select libraries, parameters, nonce strategy, encoded format and upgrade path.

## Sensitive client behaviours

- Clear secret material from UI state as soon as practical on lock/logout/navigation.
- Never persist plaintext secrets to localStorage, IndexedDB, service-worker caches or URL state.
- Restrict clipboard lifetime and communicate that clipboard clearing is best effort.
- Reauthenticate before reveal/export/high-risk access.
- Prefer autofill/use-only permissions over reveal.
- Lock on inactivity, session revocation and device removal.

