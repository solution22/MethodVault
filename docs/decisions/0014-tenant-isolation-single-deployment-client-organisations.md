# ADR 0014 — Tenant isolation: one deployment, client separation by organisation records

Status: Accepted
Date: 2026-08-11
Owners: Backend and Data Architect (author), Security and Cryptography Architect, QA/DevSecOps, Product (rulings on product shape and D7)

## Context

`docs/00` requires "one Method Digital organisation" plus "isolated client organisations", and promises that a client's full company vault "must never include Method Digital internal credentials or another client's data". `docs/05` asks for foreign keys and database policies that prevent cross-organisation references. Neither document says whether "isolated" means separate deployments, separate schemas, or rows in one table — and the three have almost nothing in common in cost, in operations, or in what can go wrong.

The user ruled on the product shape on 2026-08-11 (plan §2) and separately approved the recommended default for decision **D7**.

## Decision drivers

- Method Vault is a **single product operated by Method Digital**, not a platform sold to other agencies. There is no customer who buys Method Vault, no per-client provisioning pipeline, no white-labelling, no per-client region.
- A cross-client leak is the failure that would end the product. It must be structurally impossible, not merely denied by code.
- Method staff have to reach client vaults to do the work. Whatever mechanism allows that is, by construction, the mechanism most likely to break isolation.
- The repository is greenfield. The composite-FK pattern can be applied universally from migration 0001, and applying it later would be a rewrite.

## Options considered

1. **Deployment per client.** Strongest conceivable isolation. Rejected on the product ruling: no client runs their own instance, and the operational cost — N databases, N migration runs, N restore drills, N KMS keys, N sets of monitoring — buys isolation the composite-FK design already provides, while making Method staff access across clients substantially *harder* and therefore more likely to be worked around.
2. **Schema per client in one database.** Rejected: the isolation is only as good as the `search_path` a connection happens to carry, migrations must run N times and can succeed for some clients and fail for others, and cross-organisation queries that legitimately exist (a user's membership list) become dynamic SQL.
3. **Row-level separation with a single-column `org_id`, enforced by application code and RLS.** The common answer, and rejected. RLS is a tripwire that depends on a `SET LOCAL` nobody forgets, and a single-column foreign key states "this row points at that row" without stating "in the same organisation". A single missing `WHERE org_id = $1` becomes a cross-client read.
4. **Row-level separation where a cross-organisation reference is not representable.** Chosen.

## Decision

### Product shape — normative

**Method Vault is one deployment, one database, one domain**, operated by Method Digital for its own staff, its contractors and its clients. There is no per-client provisioning, branding, region or deployment pipeline.

**"Tenant" is a data-model term in this repository and never a commercial one.** Where the code, the schema or the plan says *tenant isolation*, it means the database mechanism that keeps one client organisation's rows unreachable from another's inside the single deployment. It does not imply separate installations, schemas or databases, and it must not be used in client-facing material to imply that it does.

**Client separation is enforced by organisation records.** Method Digital is one `organisations` row; each client is another.

### The mechanism

Every tenant table carries `org_id uuid NOT NULL` and `UNIQUE (id, org_id)`, and **every child references its parent by the composite pair**. A row belonging to one client therefore cannot reference a row belonging to another: Postgres rejects the insert regardless of application bugs, because the referenced `(id, org_id)` tuple does not exist. Cross-client leakage stops being a bug class rather than being merely denied by code.

Exactly **two** tables may be referenced across an organisation boundary, and the list is closed: `users` (one human, many organisations) and `organisation_memberships` (the row that *is* the boundary crossing). Everything else is composite. Conformance check 05 fails the build on any other cross-boundary foreign key.

Supporting decisions:

- **Polymorphic scopes use four typed nullable columns** (`scope_org_id`, `scope_vault_id`, `scope_collection_id`, `scope_item_id`) with `CHECK (num_nonnulls(...) = 1)` and a composite FK on each — not a `(scope_kind, scope_id)` pair. A bare uuid with a discriminator cannot carry a foreign key, and an unreferenced id is precisely how a cross-organisation pointer gets in. `scope_org_id` additionally has `CHECK (scope_org_id = org_id)`.
- **RLS is enabled and forced on every tenant table**, with a policy calling `mv_current_org()`, which **raises** when `app.org_id` is unset. Failing closed matters more than it sounds: a policy that returns no rows when the context is missing looks like "no data", which an application renders happily. RLS is a tripwire and is never the encryption boundary (CLAUDE.md §65).
- **Account keypairs are per organisation membership, not per user.** This falls directly out of the two-table exemption: a `key_envelopes` row in organisation B must reference the recipient's public key by the composite pair, and a single global keypair would require a third exemption. The same userKEK, derived from the one master password, wraps every one of a person's per-organisation private keys, so unlock cost is unchanged. **This is a consequence of the isolation rule that Security should ratify explicitly in ADR 0002.**
- **Devices are organisation-scoped** for the same reason. One browser used for two organisations enrols twice and holds two distinct P-256 keypairs. Accepted cost, and arguably the better posture: revoking a device in one client organisation does not touch another.
- **Cross-organisation grants do not exist and are not representable.** There is no column in which to put one.

### Method staff access — decision D7 governs `managed_partner`

Method staff reach a client's vault by holding a real `organisation_memberships` row in that client's organisation with `member_kind = 'managed_partner'`. This is the intended design, and it is also the single point at which the whole structure can be undone: with organisation records in place, **cross-client isolation is one INSERT away from collapse if that row can be self-provisioned**, and every isolation test would still pass.

Decision D7's provisioning rule therefore governs the creation of every `managed_partner` membership:

- **two-person Method approval** — a first approver and a *distinct* second approver;
- **client visibility** — the client organisation can see every `managed_partner` in its organisation;
- **client-initiated removal** with an SLA;
- **full client pre-authorisation** for organisations that opt in.

This is enforced in the schema, not only in application code. `organisation_memberships.memberships_managed_partner_provisioning` is a CHECK constraint requiring, for `member_kind = 'managed_partner'`: a `second_approver_user_id` that is non-null and different from `granted_by_user_id`, a non-null `approval_ticket_ref`, a non-null `engagement_ref`, and a non-null `expires_at`. A managed-partner membership with a single approver, or with no expiry, is not insertable. `org_policies.managed_partner_preauthorised` records the client's opt-in choice, and `client_acknowledged_at` records the visibility event.

Removing a managed partner triggers the full rewrap and credential-rotation path, because a managed partner holds real keys.

### What isolation does and does not rest on

The cryptographic boundary holds **independently** of all of the above: a client user only ever receives wrapped keys for their own organisation's vaults, so they hold no key material for any other client's data. An authorisation bug is therefore not automatically a disclosure, and a key-distribution bug is not automatically an authorisation bypass. That independence is deliberate and is the reason both mechanisms exist.

## Security consequences

- **Cross-client references are rejected by the database.** The authorisation matrix asserts this as a foreign-key violation, not as an application-layer rejection — a very different claim, and the only one that survives a refactor.
- **A forgotten `SET LOCAL app.org_id` errors** rather than returning rows or returning nothing.
- **A compromised application role cannot read another organisation's rows** without a valid `app.org_id`, and cannot read any plaintext at all with one, because it holds no keys.
- **`users` is the deliberate soft spot.** It is global and RLS-exempt, because authentication by email necessarily precedes organisation selection. A compromised application role can enumerate every user's email address and display name. This is stated in the leakage budget (ADR 0008) rather than hidden. The narrow cross-organisation read that org selection needs is a single `SECURITY DEFINER` function returning routing metadata only — no keys, no vault data — rather than a weakened policy.
- **`managed_partner` remains the highest-value target in the system.** The CHECK constraint prevents self-provisioning by a single actor; it does not prevent two colluding Method administrators. That residual risk is real, is not mitigated by schema, and is why client visibility and client-initiated removal are part of the rule rather than optional extras.
- **One deployment means one blast radius for availability and for a compromised deployment.** Option 1 would have bounded both. This decision accepts that in exchange for an isolation property that does not depend on operational discipline, and it does nothing to mitigate the malicious-code-delivery risk in ADR 0011.

## Operational consequences

- One database, one migration run, one restore drill, one set of monitoring — but every one of them is now client-affecting, so the restore drill must verify per-organisation chain integrity and at least one end-to-end decrypt.
- Adding a client is inserting rows, not running a pipeline. Onboarding must therefore include the recovery-kit confirmation (decision D5) as a hard step, because there is no provisioning process in which to hide it.
- Offboarding a Method staff member means revoking memberships in **every** client organisation they held one in, and rotating every credential they were exposed to. `reveal_index` exists to make that query fast.
- A per-client export or a per-client deletion is a query, not a database drop. That is more code and less certainty than option 1, and the deletion path will need its own review before any client asks for it.
- If Method ever does sell Method Vault to another agency, this decision does not survive. That is a deliberate trade against a product ruling, not an oversight.

## Test evidence required

- A second organisation's vault id returns **404** at the API — not 403, which would confirm existence (Slice 1 criterion 14).
- Direct SQL as `mv_app` with `app.org_id = A` returns **zero** rows of organisation B on every tenant table; with the GUC unset, **every** query errors.
- Attempting to insert a child row referencing a parent in another organisation fails with a **foreign-key violation**, asserted at the database, for each parent/child pair in the schema.
- Multi-organisation membership creates **no ambient authority**: a user who is an owner in organisation A and a `staff` member in organisation B receives organisation B's ceiling in organisation B.
- A `managed_partner` insert lacking a second approver, a distinct second approver, a ticket reference, an engagement reference or an expiry is **rejected by CHECK constraint**, tested for each missing field individually.
- Conformance checks 01–05 pass, and each fails when its invariant is deliberately broken in a scratch migration.
- A client organisation can list every `managed_partner` in its own organisation, and cannot list one in any other.

## Migration/rollback

Applied from migration 0001; there is nothing to migrate. Retrofitting the composite-FK pattern onto an existing single-column schema would mean rewriting every foreign key and backfilling `org_id` on every table, which is the reason it is done first.

Rolling back to deployment-per-client is a data-partitioning exercise plus an entirely new operational model; rolling back the composite FKs to single-column FKs would remove the property this ADR exists for and requires a superseding ADR.

## Open questions

- **Two colluding Method administrators can still provision a managed partner.** Client pre-authorisation (`managed_partner_preauthorised`) narrows this for organisations that opt in. Whether Method should require a client-side approval step for *all* clients is a commercial decision that has not been taken.
- **Client-initiated removal has no SLA yet.** D7 requires one; the number is unset, and the mechanism (who is paged, what happens to in-flight sessions) is undesigned.
- **Per-client data deletion and per-client export** are unimplemented and unreviewed. Under option 1 they would have been trivial; here they are queries that must be proven complete, including audit partitions and object storage.
- **`users` remaining RLS-exempt** should be revisited if the user table ever grows beyond staff and client members — for example, if portal users are ever self-registered.
