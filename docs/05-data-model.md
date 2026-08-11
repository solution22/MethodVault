# Conceptual Data Model

Status: Draft; identifiers and schemas require architecture review

## Identity and tenancy

- `organisations`
- `users`
- `organisation_memberships`
- `devices`
- `auth_sessions`
- `groups`
- `group_memberships`

## Vault structure

- `vaults`
- `collections`
- `items`
- `item_versions`
- `item_collection_links`
- `tags`
- `item_tag_links`

Secret-bearing records store versioned ciphertext envelopes, never plaintext secret values.

## Key material

- `user_public_keys`
- `device_keys`
- `key_envelopes`
- `key_versions`
- `rotation_jobs`
- `recovery_envelopes`

Key-envelope rows should identify recipient subject, protected-key scope, algorithm/format version and lifecycle state without storing an unwrapped key.

## Access control

- `roles`
- `role_capabilities`
- `access_grants`
- `access_denials` if approved
- `access_conditions`
- `access_requests`
- `access_approvals`
- `access_reviews`
- `access_review_decisions`

## Operations

- `client_profiles`
- `invitations`
- `handover_cases`
- `rotation_policies`
- `notifications`
- `audit_events`
- `security_alerts`

## Required record rules

- All tenant-owned records carry a trusted organisation boundary.
- Foreign keys and database policies prevent cross-organisation references.
- Soft deletion must not silently preserve usable key access.
- Version/concurrency controls prevent overwriting newer ciphertext.
- Audit payloads use an allowlist and exclude secret values.
- Retention/deletion behaviour is documented for every table.

## Metadata classification task

Before schema approval, classify each proposed field as:

- plaintext operational metadata;
- encrypted searchable metadata;
- encrypted secret content;
- derived/redacted audit data.

