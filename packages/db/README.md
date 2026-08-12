# `@mv/db`

Schema, checked-in SQL migrations, RLS policies and the conformance gate.

## Running it

```bash
npm run build -w @mv/contracts          # the conformance runner reads the manifest from here
DATABASE_URL=postgres://… npm run db:migrate     -w @mv/db
DATABASE_URL=postgres://… npm run conformance    -w @mv/db
```

Migrations are applied in filename order, one transaction per file, with the file's SHA-256 recorded. Re-applying an unchanged file is a no-op; a **changed** file that has already been applied is a hard failure, because a mutated migration means the live schema is not the reviewed schema.

## Migrations

| File | Contents |
|---|---|
| `0001_identity_and_keys.sql` | Extensions; the four roles; `mv_current_org()`; `organisations`, `users`, `organisation_memberships`, `devices`, `auth_sessions`, `user_public_keys`, `user_private_keys`, `org_directory_keys`, `org_recovery_keys`, `groups`, `group_memberships`; the narrow membership-discovery definer function |
| `0002_vault_items_and_envelopes.sql` | `vaults`, `vault_keys`, `collections`, `items`, `item_versions`, `item_field_envelopes`, `envelope_nonces`, `key_envelopes`; the two deferred constraint triggers enforcing the recovery-envelope invariant |
| `0003_audit_chain_and_exposure.sql` | `audit_events` (18 monthly partitions), `audit_chain_heads`, `audit_checkpoints`, `exposure_events`, `reveal_index`; `mv_audit_append` and `mv_exposure_append` as SECURITY DEFINER functions owned by `mv_audit_writer`; the payload/action/target allowlists |
| `0004_policy_versions.sql` | The `policy_versions` registry and the version-1 row, checksum matching `@mv/contracts` |
| `0005_idempotency_and_step_up.sql` | `idempotency_keys`, `step_up_tokens`; the exposure→step-up foreign key |
| `0006_key_attestations_and_pins.sql` | `key_attestations`, `user_key_pins` |
| `0007_access_grants_requests_policies.sql` | `access_requests` (immutable), `access_grants` (allow/deny), `access_approvals`, `org_policies` |
| `0008_indexes_rls_and_fixtures.sql` | Explicit privilege grants, supplementary indexes, the conformance fixture functions, and a migration-time assertion of the isolation pattern |

## The invariants

Every tenant table carries `org_id uuid NOT NULL` and `UNIQUE (id, org_id)`, and every child references its parent by the **composite pair**. A cross-organisation reference is therefore not representable: Postgres rejects it regardless of application bugs. That is what turns "a client must never see another client's data" from a promise into a structural property.

Two tables may be referenced across an organisation boundary, and only two: `users` and `organisation_memberships`.

RLS is **enabled and forced** on every tenant table, with a policy whose predicate calls `mv_current_org()`. That function **raises** when `app.org_id` is unset — queries error rather than returning nothing, and certainly rather than returning everything. RLS is a tripwire, never the encryption boundary.

**No column has a `DEFAULT now()`.** Timestamps come from the application's injectable clock. The one deliberate exception is `mv_audit_append`, which calls `clock_timestamp()` itself precisely so the application *cannot* choose an audit timestamp.

`mv_app` holds no INSERT, UPDATE or DELETE on any audit table and is not a member of `mv_audit_writer`, so it cannot `SET ROLE` to the owner of the functions that do.

## Roles

| Role | Purpose |
|---|---|
| `mv_owner` | Owns schema objects. NOLOGIN. |
| `mv_migrator` | Applies migrations. Member of `mv_owner` and `mv_audit_writer`. |
| `mv_app` | The API runtime. No BYPASSRLS. No audit DML. DELETE on exactly two expiring cache tables. |
| `mv_audit_writer` | Owns the SECURITY DEFINER audit functions and holds the audit DML. `mv_app` is never granted it. |

## Conformance

`npm run conformance` runs thirteen checks. They are not style rules; each closes a bug class code review cannot reliably catch.

1. every tenant table has `org_id uuid NOT NULL`
2. every tenant table has `UNIQUE (id, org_id)` — or, for a declared partitioned table, `UNIQUE (id, org_id, <partition key>)`
3. RLS enabled **and forced**, with a `WITH CHECK` policy referencing `mv_current_org()`
4. no single-column foreign key to a tenant table
5. no foreign key crosses an organisation boundary: every FK to a tenant table maps `org_id → org_id`, and FKs to non-tenant tables may only target `organisations`, `users`, `policy_versions`
6. no timestamp-producing column default anywhere
7. classification manifest matches the schema **both ways**
8. `mv_app` holds no audit write privilege, is not a member of `mv_audit_writer`, and has neither SUPERUSER nor BYPASSRLS
9. every SECURITY DEFINER function pins `search_path`; the audit functions are owned by `mv_audit_writer`
10. the recovery-envelope triggers exist, are CONSTRAINT triggers, and are DEFERRABLE INITIALLY DEFERRED
11. the database audit allowlists match `@mv/contracts`
12. the `policy_versions` row matches the frozen code constants
13. the Drizzle schema and the database agree, column for column, both ways

## Declared exemptions

Exemptions live in SQL functions (`mv_non_tenant_tables()`, `mv_rls_exempt_tables()`, `mv_partitioned_tenant_tables()`) so that adding one is a visible schema change reviewed by the same three owners. An exemption that is not in those functions does not exist.

- **`organisations`** is the tenant, so it has no `org_id`. It still has RLS, scoped to `id = mv_current_org()`.
- **`users`** is global and RLS-exempt. Authentication by email must happen before an organisation is selected. The cost — a compromised application role can enumerate email addresses — is stated in the leakage budget (ADR 0008). It cannot reach any organisation's rows, keys or ciphertext without a valid `app.org_id`.
- **`policy_versions`** and **`mv_migrations`** hold no client data.
- **`audit_events`** is partitioned, so Postgres requires the partition key in every unique constraint. It carries `UNIQUE (id, org_id, created_at)`, which is strictly weaker; acceptable only because its ids are generated inside a SECURITY DEFINER function and never supplied by the application.

## What is NOT verified

Nothing in this package has been executed. There is no database and no installed dependency in this working tree, so the migrations have not been applied, the conformance runner has not run, and the SQL has not been parsed by Postgres. Treat every claim above as intent until `npm run db:migrate && npm run conformance` passes on a real Postgres 17.
