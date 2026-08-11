# System Architecture Baseline

Status: Draft; stack-neutral until repository inspection

## Logical components

- Method web client
- Client portal web client or portal route boundary
- Client cryptography module
- Authentication/session service
- Vault metadata and ciphertext API
- Authorisation/policy engine
- Sharing/key-envelope service
- Access-request/approval service
- Audit event service
- Notification service
- PostgreSQL-compatible database
- Private object storage for future encrypted attachments
- Monitoring and alerting

## Data-flow rule

Plaintext secret fields exist only inside the authorised client process for the minimum necessary time. Network payloads contain ciphertext, versioned cryptographic envelopes and non-secret authorisation metadata.

## Initial key hierarchy to validate

```text
User unlock factor
  -> user key-encryption key
     -> user private/account key material
        -> organisation/vault key envelopes granted to that user
           -> collection or item data-encryption keys
              -> encrypted item fields
```

The final design must cover multi-device enrolment, public-key identity, group access, recovery, versioning and rotation. A group must not depend on one shared plaintext group password.

## Backend responsibilities

- Authenticate requests and derive trusted organisation/user context
- Enforce scope and capability authorisation
- Store ciphertext and wrapped keys
- Prevent cross-tenant object references
- Coordinate versioning, sharing, approval and rotation workflows
- Write redacted audit events
- Rate limit and detect abuse
- Never decrypt vault contents

## Client responsibilities

- Unlock authorised key material
- Encrypt/decrypt item fields
- Validate cryptographic envelope versions and associated data
- Minimise plaintext lifetime
- Calculate local credential-health indicators
- Explain effective access using server-authoritative policy data
- Lock and clear sensitive state

## Deployment baseline

- Separate development, staging and production accounts/projects
- Australian region where supported and required
- Managed database with point-in-time recovery
- Private storage, no public buckets
- Managed operational KMS for server-side infrastructure secrets only
- Immutable encrypted backups and tested restoration
- CI identity federation rather than long-lived deployment keys

