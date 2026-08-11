# Permissions Model

Status: Draft for Security and Backend agreement

## Subjects

- User
- Team/group
- Client group
- Contractor group
- Role assignment

## Scopes

1. Organisation
2. Vault
3. Collection
4. Credential

## Capability set

`discover`, `view_metadata`, `autofill`, `copy_username`, `copy_secret`, `reveal_secret`, `view_totp`, `edit`, `view_history`, `create`, `move`, `delete`, `share`, `export`, `manage_access`, `approve`, `transfer_ownership`.

## Presets

| Preset | Intent |
|---|---|
| No access | Item is undiscoverable |
| Use only | Autofill/use without reveal; no export |
| View | Reveal/copy permitted; no modification |
| Edit | View and update existing items |
| Contributor | Create and manage content without access administration |
| Manager | Manage content and scoped access |
| Owner | Full scoped authority including transfer/recovery where policy permits |

Presets map to explicit capabilities in one versioned policy definition. Do not hard-code preset meaning inconsistently across clients.

## Initial resolution algorithm

1. Reject suspended, deleted, expired or invalid-session subjects.
2. Establish trusted organisation and requested resource ancestry.
3. Collect active direct and group grants applicable to each ancestor scope.
4. Remove grants outside their start/end time or approval conditions.
5. Apply organisation policy ceilings.
6. Apply explicit scope-specific denies.
7. Combine remaining allows capability-by-capability.
8. Require contextual controls such as reauthentication or second approval.
9. Return effective capabilities plus an explanation path.

Security must approve explicit-deny semantics. The UI must show inherited/direct source, group, scope and conditions.

## Sharing rules

- Sharing an item distributes wrapped key access; it does not duplicate plaintext.
- Full-company sharing is limited to the selected client organisation.
- Export, sharing and access management are denied by default.
- Revocation blocks future key retrieval but cannot erase a previously revealed value.
- Rotate keys after membership removal; rotate the underlying credential when exposure warrants it.

## Separation of duties

- Infrastructure administrators do not automatically decrypt vaults.
- Audit readers cannot reveal secrets.
- A high-risk requester cannot be the sole approver of their request.
- Recovery actions require explicit authority and preferably two people.

