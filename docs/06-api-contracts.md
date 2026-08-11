# API Contract Principles

Status: Boundary definition; endpoints are provisional

## Rules

- APIs accept and return versioned ciphertext envelopes for secret fields.
- Organisation identity is derived from authorised membership/session context.
- Resource identifiers are always checked against tenant and capability.
- Mutation endpoints require optimistic concurrency/idempotency where relevant.
- Error responses never echo secret payloads.
- Request/response logs redact ciphertext payloads, keys, TOTP and authentication material.

## Provisional resources

- `/api/v1/vaults`
- `/api/v1/vaults/:vaultId/collections`
- `/api/v1/vaults/:vaultId/items`
- `/api/v1/items/:itemId/versions`
- `/api/v1/key-envelopes`
- `/api/v1/groups`
- `/api/v1/access-grants`
- `/api/v1/access/effective`
- `/api/v1/access-requests`
- `/api/v1/access-reviews`
- `/api/v1/invitations`
- `/api/v1/devices`
- `/api/v1/sessions`
- `/api/v1/audit-events`
- `/api/v1/security-alerts`

## Encrypted item envelope concept

```json
{
  "formatVersion": 1,
  "itemId": "opaque-id",
  "keyVersion": 1,
  "algorithm": "selected-by-approved-adr",
  "nonce": "base64url",
  "ciphertext": "base64url",
  "associatedDataVersion": 1,
  "clientRevision": 3
}
```

This is conceptual only. Security must approve canonical encoding, associated data, size limits and replay/version handling before implementation.

## Contract collaboration

Backend owns server enforcement and OpenAPI/schema generation. Frontend owns client encryption adapters and typed consumption. Both must approve boundary changes; QA owns contract tests.

