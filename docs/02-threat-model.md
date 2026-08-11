# Initial Threat Model

Status: Draft for specialist review

## Protected assets

- Vault plaintext and historical values
- Master password and derived keys
- Account, organisation, vault, collection and item keys
- TOTP seeds and recovery codes
- Authentication sessions and device credentials
- Membership, permissions and approval state
- Recovery material and encrypted backups
- Audit integrity

## Trust boundaries

1. User and authorised device
2. Browser/application execution environment
3. Authentication provider
4. Method Vault API
5. Database and object storage
6. Key-management service for server operational keys only
7. Logging/monitoring pipeline
8. Backup and recovery environment
9. Third-party integrations

## Principal threats

| Threat | Initial control direction |
|---|---|
| Database/server theft | Client-side authenticated encryption; no plaintext server storage |
| Cross-client access | Tenant-scoped authorisation; database isolation tests; scoped wrapped keys |
| Malicious administrator | Separate infrastructure admin from vault decryption authority |
| Phishing | Passkeys/WebAuthn; device binding; origin-bound authentication |
| Stolen device | Local secure storage, short lock timeout, revocation, reauthentication |
| XSS/supply-chain compromise | Strict CSP, minimal dependencies, lockfile integrity, scanning and review |
| Session theft | Secure cookies/tokens, rotation, short lifetime, device/session controls |
| Clipboard capture | Prefer autofill, clear clipboard best-effort, reveal restrictions |
| Removed member retaining access | Rewrap/rotate affected keys; rotate underlying secret when previously revealed |
| Replay/tampered ciphertext | AEAD, versioned envelopes, contextual associated data, replay controls |
| Recovery abuse | Two-person approval, offline recovery material, strong audit and alerts |
| Audit tampering | Append-oriented protected store, restricted writer, monitoring of pipeline failure |
| Backup leakage | Client ciphertext only; encrypted immutable backups; restore drills |
| Metadata inference | Encrypt sensitive names/URLs/usernames where feasible; document leakage budget |
| Bulk export/exfiltration | Default deny, step-up authentication, approval, rate/volume alerts |

## Required abuse cases

- A Method employee attempts to access an unassigned client.
- A Client Owner attempts to access another client's organisation.
- A user adds themselves to a privileged group.
- A removed contractor reuses an old session or cached key.
- A server operator replaces ciphertext or key envelopes.
- An attacker submits malformed or replayed encrypted payloads.
- One approver attempts to bypass a two-person workflow.
- A user exports or reveals many credentials quickly.
- The audit pipeline fails while privileged changes continue.

## Open questions

- Supported client platforms and browser limitations
- Required offline behaviour
- Recovery authority and quorum
- Whether item names, URLs and usernames are server-visible metadata
- Whether organisation policy permits escrowed recovery
- Required Australian data residency and retention periods

