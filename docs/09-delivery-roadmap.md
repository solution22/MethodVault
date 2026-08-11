# Delivery Roadmap

Status: Proposed; each stage requires approval

## Gate 0 — planning

- Repository assessment
- Product scope
- Threat model
- Key hierarchy
- Permission model
- Data/API boundaries
- Test strategy
- Worktree and ownership plan

## Slice 1 — prove the security boundary

- Authenticate a test user
- Enrol a device
- Create and unlock a vault
- Generate a vault key locally
- Create one test credential
- Encrypt before network transmission
- Store ciphertext
- Retrieve and decrypt locally
- Lock and clear local sensitive state
- Record redacted audit events
- Unit, integration and E2E tests

## Stage 2 — organisations and permissions

- Method and client organisations
- Vaults and collections
- Teams/groups and membership
- Capability presets
- Effective-access engine and explanation
- Isolation and authorisation tests

## Stage 3 — sharing

- Per-user wrapped keys
- Team/group access
- Credential and collection sharing
- Complete selected client-vault sharing
- Revocation and key rotation
- Security review and tests

## Stage 4 — client portal

- Invitation and verification
- Client roles/groups
- Shared credentials and requests
- Client activity/security
- Handover workflow

## Stage 5 — security operations

- Credential health
- Rotation reminders
- Access reviews
- Temporary access
- High-risk/two-person approval
- Recovery/emergency access
- Alerts and backup restoration

## Stage 6 — hardening

- Architecture and cryptographic review
- Penetration test
- Accessibility and performance audits
- Incident/recovery exercises
- Remediation and retesting

Do not start browser extensions, mobile apps, public links or AI features during MVP.

