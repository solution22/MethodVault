# Product Requirements

Status: Planning baseline

## Product goal

Method Vault is the secure system of record for credentials and operational secrets owned or managed by Method Digital. It replaces credentials stored in documents, spreadsheets, email, chat and task descriptions.

## Organisations and boundaries

The platform supports:

- one Method Digital organisation;
- isolated client organisations;
- an internal Method vault;
- one or more vaults per client;
- a client portal limited to the client's authorised data.

“Full company vault” always means the selected client's vault. It must never include Method Digital internal credentials or another client's data.

## Primary users

- Method Vault Owner
- Security Administrator
- Client Account Manager
- Technical Manager
- Method Staff
- Method Contractor
- Auditor
- Client Owner
- Client Administrator
- Client Staff
- Client Contractor
- Client Auditor

## Core functional scope

### Vaults and secrets

- Internal and client vaults
- Collections within vaults
- Login, API key, secure note, licence, server/database, recovery code and TOTP items
- Encrypted custom fields and history
- Secure password/passphrase generation
- Search after authorised local decryption
- Credential ownership: client-owned, Method-managed, Method-owned, joint operational or temporary
- Rotation policy, sensitivity and responsible owner

### Sharing

- Share one credential
- Share selected credentials
- Share one or more collections
- Share the complete selected client vault
- Share with teams, groups or individuals
- Share with client portal users
- Permanent, scheduled or temporary access
- Formal client handover

### Permissions

- Organisation, vault, collection and item scopes
- Team/group membership
- Direct user assignments for exceptions
- Presets: No access, Use only, View, Edit, Contributor, Manager, Owner
- Granular capabilities for discover, autofill, copy, reveal, TOTP, edit, history, create, move, delete, share, export, manage access, approve and transfer
- Explainable effective access
- Requests, step-up authentication and two-person approval

### Operations

- Credential health and rotation reminders
- Access reviews
- Onboarding/offboarding
- Contractor expiry
- Client invitations and portal administration
- Tamper-resistant audit history
- Security alerts
- Encrypted export/import and recovery

## Main Method routes

- `/home`
- `/vaults`
- `/vaults/:vaultId`
- `/vaults/:vaultId/items/new`
- `/clients`
- `/clients/:clientId`
- `/access/teams`
- `/access/individuals`
- `/access/roles`
- `/access/policies`
- `/access/reviews`
- `/requests`
- `/activity`
- `/security`

## Client portal routes

- `/portal/overview`
- `/portal/passwords`
- `/portal/collections`
- `/portal/shared`
- `/portal/team`
- `/portal/requests`
- `/portal/security`
- `/portal/activity`
- `/portal/support`

## Explicitly deferred from MVP

- Browser extension
- Mobile applications
- Public secret-sharing links
- Full offline mode
- SSH agent
- AI access to decrypted vault data
- Automatic browser password capture
- Encrypted attachments unless required by the approved vertical slices

## MVP success property

If the application server, database and object storage are stolen, the attacker still cannot read vault credentials.

