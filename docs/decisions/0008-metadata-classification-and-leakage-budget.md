# ADR 0008 — Metadata classification and the accepted leakage budget

Status: Accepted
Date: 2026-08-11
Owners: Backend and Data Architect (author), Security and Cryptography Architect, QA/DevSecOps

## Context

`docs/05` asks for every field to be classified before schema approval but does not say what the classes mean or who decides. `docs/00` promises that a client's "full company vault" never includes another client's data, and `docs/01` forbids inventing cryptography. Between those two sits the question this ADR settles: **what does the server learn about a client's credentials even when it cannot decrypt a single one of them?**

The honest answer is "quite a lot", and the value of writing it down is that the leakage becomes a budget with a stated ceiling rather than an accumulating accident. Every additional plaintext column is easy to justify in isolation ("the server needs it for X") and impossible to justify in aggregate.

Two specific rulings were outstanding when this ADR was written:

- **Adjudication L2** — the Security specialist ruled that tree names (vault, collection, tag) should be encrypted under a single per-organisation metadata key. The Backend specialist objected that this lets every member of an organisation decrypt the names of vaults they cannot open, and Security's ruling did not rebut the point. The Lead resolved it and the user ratified the resolution on 2026-08-11.
- The **blind uniqueness token** exception to the "no searchable encryption" rule, which is the only place a keyed function of plaintext is stored server-side.

## Decision drivers

- A field may be plaintext **only if** the server must evaluate it for tenancy, authorisation, ordering, concurrency or lifecycle, **and** its value cannot identify a specific client system, account, person or credential. Both halves are required; the first half alone is available as an argument for every column ever written.
- "No access = undiscoverable" is a product promise in `docs/04`. A promise the UI keeps is a different thing from a promise the cryptography keeps.
- Blind indexing and searchable encryption leak query patterns and add unaudited cryptography, which `docs/01` principle 3 forbids.
- The classification has to survive contact with future migrations. A document nobody re-reads is not a control.

## Options considered

1. **Encrypt only secret values; leave all metadata plaintext.** Simplest, and what most password managers do. Rejected: an operator, a stolen backup or a SQL injection then yields the full list of every client's systems, admin usernames and URLs — which for an agency is close to a complete map of its clients' infrastructure. The credentials would be safe and the reconnaissance would be free.
2. **Encrypt everything including ids and timestamps.** Rejected as unimplementable: the server cannot enforce tenancy, order a list, or expire a grant on data it cannot read. It would also push every operation client-side at a scale the plan explicitly costs out.
3. **Four classes, with a written rule and a two-way CI gate.** Chosen.
4. **Add searchable encryption or a general blind index over names.** Rejected for MVP: leaks query patterns, adds unaudited primitives, and the entities that need uniqueness are small enough to fetch whole.

On L2 specifically:

- **L2-a. Tree names under a per-organisation metadata key** (Security's round-1 position). Every member holds the key, so every member can decrypt every vault name in the organisation.
- **L2-b. Tree names under that vault's own index key** (Backend's objection, adopted). Only members who can open the vault hold the key.

## Decision

### The four classes

| Class | Contents |
|---|---|
| **Plaintext operational** | Ids, timestamps, `organisations.display_name` and `slug`, all user/membership/group/grant/request/approval/session rows, `vaults.kind`, `items.type` / `ownership` / `sensitivity` / `rotation_due_at` / `revision`, key-envelope routing metadata, audit actor/action/target ids |
| **Encrypted searchable** (class 1/2) | Vault name, collection name, group name, item name, username, URIs, custom-field **labels**, access-request justification |
| **Encrypted secret** (class 3/4) | Password, TOTP seed, note body, custom-field **values**, recovery codes, licence keys, connection strings, all history values, wrapped private keys, wrapped vault keys |
| **Derived / redacted** | Audit payloads (allowlisted scalar keys only), chain hashes, Merkle roots and leaf hashes, blind index tokens, token hashes, the `reveal_index` projection |

### L2 — resolved in favour of the vault index key

**Vault and collection names are class-1 envelopes under that vault's INDEX key.** Only group names, which sit outside any vault, use the organisation directory key.

This makes "No access = undiscoverable" a property of the cryptography rather than of the UI, at zero additional cost, because the index key exists anyway under adjudication L3. Under L2-a it would have been a UI convention: the ciphertext would have been on the wire and decryptable by anyone in the organisation, and one API bug or one curious developer with a browser console would have undone it.

### The blind uniqueness token exception

`name_bidx = HMAC(bidx_key, NFKC-casefold(name))`, 32 bytes, stored on `vaults`, `collections` and `groups`. It restores `UNIQUE` constraints the server cannot otherwise enforce.

Key scoping matters and is not symmetric:

- `vaults.name_bidx` is keyed by the **organisation directory** bidx key. It cannot be keyed by the vault's own index key, because uniqueness has to be comparable across vaults that do not share a key.
- `collections.name_bidx` is keyed by the **vault index** bidx key. Uniqueness is only required within one vault, and every member of that vault holds the key.
- `groups.name_bidx` is keyed by the organisation directory bidx key.

### The two-way CI gate

The manifest lives in `@mv/contracts/classification` as `table.column → {class, rationale}` covering every column `@mv/db` defines. `packages/db/conformance/07_classification_two_way.sql` fails the build if a column is missing from the manifest **and** if a manifest entry has no matching column. This is the only thing that stops the classification decaying on the first migration.

## Security consequences

### The accepted leakage budget — what the server learns

Stated positively, so it can be read to a client:

- the organisation / vault / collection / item **graph**, including item counts per vault and collection;
- item **types**, ownership, sensitivity and rotation due dates;
- **timestamps** for creation, update, reveal and copy, and **revision counts**;
- **who shares with whom** — every grant, group membership and key envelope, by subject and scope;
- **padded ciphertext size buckets** (64-byte blocks for class 3, 32-byte otherwise);
- **equality of names within one key scope**, via the blind index tokens;
- every user's **email address and display name**, because authentication precedes organisation selection;
- each client organisation's **display name and slug** — information Method already holds in its contracts and accounting.

What the server does **not** learn: any vault, collection, group or item name; any username; any URI; any custom-field label or value; any password, seed, note body or recovery code.

### Consequences that will be felt in operations

- **Method admins who are not members of a client organisation see vault UUIDs, not names.** This is decision D8, accepted. It is the direct operational cost of L2-b and it will be irritating during support calls.
- **No notification or email may ever name a vault or an item.** An alert saying "your AWS root credential was revealed" leaks exactly the metadata this ADR pays to encrypt. Notification bodies are class "derived/redacted" and carry ids only.
- **Server-side name ordering and name-filtered pagination do not exist.** Vaults (≤500/org), collections (≤1000/vault) and groups (≤500/org) are fetched whole and sorted client-side. Above roughly 25,000 items in a vault, search degrades to server-side facet filtering on plaintext operational fields only, **with explicit UI disclosure of what the server learns**. Partial results are never returned silently.
- **Rotating the organisation directory key or a vault index key requires a client-side step** to recompute every blind index token under it. A rotation that forgets this leaves unique constraints comparing tokens under two different keys, which fails open — two vaults could then share a name.
- **A blind index is an equality oracle to anyone holding the key.** A member of an organisation can test whether a vault named "Acme production" exists by attempting to create one and observing the unique violation. Within one organisation this is accepted; across organisations it is impossible, because the tokens are keyed per organisation.

### The honest limits

- The graph alone is informative. Knowing that a client organisation has a vault with 14 `server` items and 3 `database` items, all rotated last week, tells an attacker something real even with every name encrypted.
- Size buckets survive padding. Padding to 64-byte blocks hides "8 characters versus 40"; it does not hide "a 4 KB note body versus a password".
- None of this protects against a compromised deployment. The server ships the JavaScript that performs the encryption; classification protects data at rest, not against us (ADR 0011, decision D2).

## Operational consequences

- Adding a column now requires answering one question in writing, in the manifest: can the server evaluate it for tenancy, authorisation, ordering, concurrency or lifecycle *without* the value identifying a client system, account, person or credential? A rationale that only satisfies the first half is a rejected review.
- Two free-text columns were deliberately removed during schema design rather than classified: a user-typed **device label** (replaced by `platform` + `browser` enumerations) and a free-text membership **note** (replaced by pattern-constrained `approval_ticket_ref` and `engagement_ref`). Both would have been plaintext columns into which an operator would eventually paste a client's name.
- Support and onboarding material must not describe searching by name as a server-side feature.

## Test evidence required

- The two-way conformance check passes, and fails when a column is added without a manifest entry and when an entry is orphaned. Both directions are exercised deliberately, not assumed.
- A metadata-only reader (holding `view_metadata` but neither `copy_secret` nor `reveal_secret`) receives **zero class-3 bytes across an entire session**, asserted at the proxy (Slice 1 criterion 18).
- A member of an organisation who holds no grant on a vault cannot decrypt that vault's name: the vault index key is never wrapped to them, asserted by the absence of a `key_envelopes` row and by a decrypt attempt that fails with a typed error.
- `pg_dump --data-only` contains no canary in any classified-plaintext column (Slice 1 criterion 7).
- Blind index tokens differ for the same name in two organisations, and match for the same name in one organisation.
- No notification or email template contains a vault or item name — asserted by a template scan, not by review.

## Migration/rollback

Nothing to migrate: no schema and no data exist. Reclassifying a column from plaintext to encrypted after data exists requires a client-side re-encryption pass over every affected row, because the server cannot produce the ciphertext. That asymmetry is the reason the classification is set before the first migration rather than after the first incident.

Rolling L2 back to L2-a would require re-encrypting every vault and collection name under the organisation directory key and would silently remove the "undiscoverable" property; it needs a superseding ADR.

## Open questions

- Should `organisations.display_name` be encrypted for organisations that are themselves confidential engagements? Currently accepted as plaintext; a client under NDA whose *existence* is confidential is not served by this decision.
- Padding block sizes (32/64 bytes) were chosen by inspection, not by measurement against a realistic corpus. Worth revisiting once real item-size distributions exist.
- The 25,000-item client-search ceiling is an estimate. It has not been measured on a low-end device, and the degradation path discloses more to the server than the normal path does.
