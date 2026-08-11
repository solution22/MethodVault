# Integrated Architecture Plan — Gate 0

Status: **Proposed. Awaiting user approval. No application code may be written until this is approved** (CLAUDE.md §45–57).
Date: 2026-08-11
Produced by: Lead Architect, integrating Security & Cryptography, Backend & Data, Frontend & UX, and QA/DevSecOps specialists over two rounds (independent analysis, then cross-review).

> **Agent-team fallback disclosure.** Claude Code Agent Teams was not enabled in this session, and the `.claude/agents/` specialist definitions referenced by `CLAUDE.md` §34 and `docs/prompts/KICKOFF.md` §12 **do not exist in this repository** — the starter pack's `.claude/` directory was never copied in. Per the fallback clause, the four roles were run as isolated subagents with briefs written inline from the role definitions in `CLAUDE.md` §27–32. Each held an independent context; none saw another's output until the cross-review round, which was routed through the Lead. **Recommended remediation:** commit real `.claude/agents/` definitions so these roles are reproducible across sessions, and add `.claude/rules/`.

---

## 1. Repository assessment

| Aspect | Finding |
|---|---|
| Git state | Greenfield. **Zero commits** on `main`. Nothing tracked. `origin` = `github.com/solution22/MethodVault.git`, **no remote heads** (empty remote). |
| Working tree | `CLAUDE.md`, `README.md`, `docs/` (11 baselines + `decisions/README.md` + `prompts/KICKOFF.md`) — all untracked. Two stray `.DS_Store` files. |
| Application code | None. No `package.json`, no source, no lockfile. |
| Tests / CI | None. No `.github/`, no test config, no branch protection (cannot exist without a commit). |
| Deployment config | None. No IaC, no environments. |
| `.claude/` | Missing entirely — see fallback disclosure above. |
| Local toolchain | Node **v25.9.0** (non-LTS Current), npm 11.12.1, Python 3.9.6, gh 2.96.0. **No pnpm. No Docker.** |

**Consequences that shaped this plan.** Nothing is legacy, so every decision here is a free choice and the composite-FK isolation pattern (§7) can be applied universally from migration 0001. Node 25 is a non-LTS line and must not be the target — pin **Node 22 LTS**. The absence of Docker rules out testcontainers as the documented local path; tenant-isolation tests use `embedded-postgres` locally and a Postgres service container in CI, running the identical migration set. The absence of pnpm settled the package-manager question (§3).

**Task zero, before any branch:** initialise the repo (initial commit, push to the empty remote, branch protection, CODEOWNERS). None of the CI gates in §10 can exist until a commit does. This has not been done — no commits were made during planning.

---

## 2. Confirmed requirements vs recommendations

### Product shape — confirmed by user, 2026-08-11

**Method Vault is a single product, not a platform.** One deployment, one database, one domain, operated by Method Digital for its own staff, its contractors and its clients. It is not white-labelled, not sold to other agencies, and no client ever runs their own instance. There is no per-client provisioning, branding, region or deployment pipeline, and no concept of a customer who buys Method Vault.

**"Tenant" in this document is a data-model term, never a commercial one.** Where the plan says *tenant isolation*, it means the database-level mechanism (composite foreign keys, `org_id` scoping, RLS) that keeps one client organisation's rows unreachable from another's inside the single deployment. It does not imply separate installations, schemas or databases. The word is retained only where it names that mechanism.

**Client separation is enforced by organisation records** (user decision, 2026-08-11, over the two simpler alternatives offered). Method Digital is one organisation; each client is another. Because every tenant row carries `org_id` and children reference parents by the composite pair, a row belonging to one client **cannot reference** a row belonging to another — Postgres rejects it regardless of application bugs, so cross-client leakage stops being a bug class rather than being merely denied by code. This is what makes `docs/00` line 19 ("full company vault … must never include Method Digital internal credentials or another client's data") a structural property instead of a promise.

Consequences carried forward: decision **D7** (who may create a `managed_partner` membership) **remains open and blocking**, because with org records in place, Method staff reach a client's vault by holding a real membership row in that client's organisation — which puts cross-client isolation exactly one INSERT away from collapse if that row can be self-provisioned. Independently of the above, **the cryptographic boundary holds regardless**: a client user only ever receives wrapped keys for their own vaults, so they hold no key material for any other client's data. To be ratified in ADR 0014.

### Confirmed as written
Zero-knowledge posture and all twelve security principles (`docs/01`); the MVP success property (`docs/00` line 123) *as narrowed in §4*; organisation/vault/collection/item scoping; the seven-preset model; client-side-only decryption; the Method and portal route sets; the six-stage roadmap; the deferred-from-MVP list (extension, mobile, public links, offline, SSH agent, AI access, browser capture, attachments).

### Recommended amendments to the baselines

| # | Doc | Amendment | Raised by |
|---|---|---|---|
| R1 | `docs/00`, `docs/01`, `docs/04`, `docs/10` | **Remove the `autofill` capability from MVP** — it cannot exist without the deferred browser extension. Rename preset `Use only` → **`Copy only`**. Correct `docs/01`'s "prefer autofill/use-only over reveal" to "prefer copy over reveal; **neither prevents disclosure**". Correct `docs/10`'s "prefer use-only" mitigation, which does not exist in MVP. Reserve the `autofill` enum id so a later extension cannot collide with a policy version. **DECIDED by user, 2026-08-11 (D1) — see ADR 0012.** | All four, independently |
| R2 | `docs/00` line 123 | **Narrow the MVP success property.** True for *theft of storage*; false for a *compromised deployment*. Restate: "If the application server, database and object storage are **stolen**, the attacker still cannot read vault credentials." Add the residual-risk statement from §4. | Security, QA |
| R3 | `docs/02` "Malicious administrator" row | **The stated control does not work.** The server ships the JavaScript that performs the crypto. Separating infra admin from vault decryption authority does nothing against whoever controls the deployment pipeline or CDN. Rewrite with the honest control set (§4). | Security, QA |
| R4 | `docs/02` audit-tampering row | Append-only storage is **not tamper-evident against the operator**, who can recompute a whole chain. Replace with hash chain **plus signed, Object-Locked checkpoints every 15 min**, client-verified. | Security, QA |
| R5 | `docs/03` | Strike **"client portal web client *or* portal route boundary"**. It must be a **separate origin** — cookies are host-scoped, paths are not a boundary. Ambiguity here determines repo shape, cookie design and blast radius, and is expensive to reverse after Stage 3. | Frontend, Security, QA |
| R6 | `docs/03` key hierarchy | Omits the **per-org recovery wrap on vault keys** and the metadata key tier. Both must exist in Slice 1 or a later migration requires every client to re-wrap everything. | Security, Backend |
| R7 | `docs/05` | Drop `roles` / `role_capabilities` **as tables** — a DB-writable preset→capability map is a privilege-escalation surface. Presets become versioned code constants with a `policy_versions` record table. Fold `access_denials` into `access_grants.effect`; keep denies as first-class rows. Defer `tags`, `item_collection_links` (M:N), `access_reviews`, `rotation_jobs`, `handover_cases`, `invitations`, `notifications`, `security_alerts` past MVP. | Backend, Security |
| R8 | `docs/06` envelope example | **Unsafe as written.** Free-text `algorithm` invites downgrade/confusion; nothing is cryptographically bound; `keyVersion` as an int is ambiguous across vaults; `clientRevision` conflates optimistic concurrency with envelope state. Replaced wholesale by §5.3. | All four |
| R9 | `docs/00` roles | The twelve user roles are **personas, not authorisation shapes**. Implement ~4 member kinds × 7 presets and map the twelve onto them. Building twelve role objects is scope with no security value. | Backend, QA |
| R10 | `docs/00` search | "Search after authorised local decryption" has an **uncosted scale ceiling** (~20k items/vault) and forbids server-side pagination of a filtered list. Write the ceiling down. | Frontend, Backend, QA |
| R11 | `docs/04` rotation | "Rotate the underlying credential when exposure warrants it" is too soft and has **no input data**. Default becomes rotate-on-removal, prioritised by `exposure_events` (§7): exposed items must rotate with no waiver; key-held-but-never-exposed items should rotate with a recorded approver. | Security, QA |
| R12 | `docs/00` routes | Route list is **incomplete**: missing item detail, collection detail, request detail, all of `/settings/*` (devices, sessions, recovery), all of `/auth/*`, and `/locked`. Device and session management are demanded by the threat model but appear in no route. | Frontend |
| R13 | `docs/07` | "Clear secret material from UI state on lock" presumes secrets live in UI state. Strengthen to **"secret material must never enter UI state"** — stronger, and mechanically testable. | Frontend |
| R14 | `docs/08` | Three gates are **not testable as written**: "known-answer vectors" (none exist for a bespoke envelope — split into imported RFC/Wycheproof primitive vectors vs frozen self-generated *regression* vectors, labelled as such); "randomness" (statistical testing at suite scale is theatre — replace with lint bans, CSPRNG-only sourcing, nonce uniqueness at scale); "build reproducibility" (undefined — either commit to two builds producing an identical `sha256`, or downgrade honestly to lockfile integrity + SBOM equality). "Independent penetration testing" has no vendor, budget, date, scope or owner. | QA |

---

## 3. Recommended stack

| Layer | Recommendation | Alternative | Why |
|---|---|---|---|
| Runtime | **Node 22 LTS** (`.nvmrc`, `engines`, CI-enforced) | Bun 1.x | Local v25.9.0 is non-LTS; LTS security support to 2027. Local/CI drift on native and WASM crypto is a real defect source. |
| Language | TypeScript 5.x `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` | — | Shared types are the main defence against boundary drift. |
| API | **Fastify 5 + Zod** (`fastify-type-provider-zod`) | Hono | One schema drives runtime validation, TS types and OpenAPI 3.1 emission. NestJS rejected — opaque request pipeline in an auditable product. |
| Data access | **Drizzle** (SQL-first) | Kysely | Emitted SQL is readable, so you can *see* whether a query is org-scoped. **Prisma rejected** — fights RLS/`SET LOCAL`. |
| Database | **Postgres 17, RDS Multi-AZ, `ap-southeast-2`, PITR 35d** | Supabase Sydney (managed PG only, PostgREST/GoTrue/Realtime provably off, CI-checked) | Composite FKs, RLS and pg-boss need real Postgres. |
| Frontend | **React 19 + Vite 7, SPA, no SSR** | Remix/React Router SPA mode | RSC payloads and SSR logs are an untyped plaintext path; a static build enables hash-based CSP with no nonce server, and a bucket+CDN is not a live target. |
| Router | TanStack Router (validated search params) | React Router 7 data mode | Typed, validated search params make "no secrets in URLs" enforceable rather than aspirational. |
| Server cache | TanStack Query, **ciphertext only**; `persistQueryClient`/`broadcastQueryClient`/prod Devtools banned by lint + lockfile policy | — | `broadcastQueryClient` would push ciphertext across a BroadcastChannel. |
| Styling | Tailwind v4 + Radix (vendored) | vanilla-extract | Security, not taste: CSS-in-JS forces `style-src 'unsafe-inline'`. |
| Crypto (browser) | **libsodium-wrappers-sumo** (Argon2id, XChaCha20-Poly1305, X25519, Ed25519) + **@hpke/core** + **@hpke/chacha20poly1305**, in a **module Web Worker**, WASM **SHA-384 pinned and verified before instantiation** | — | Audited implementations; WASM linear memory can actually be wiped. WebCrypto lacks Argon2, XChaCha20 and HPKE. |
| Crypto (Node) | `@node-rs/argon2` (prebuilt, no node-gyp) for the auth verifier and KATs only | `argon2` | Never used for vault keys. |
| Device key | WebCrypto **ECDSA P-256, `extractable:false`**, in IndexedDB, driving **DPoP (RFC 9449)** | Ed25519 CryptoKey | The only browser mechanism making a key genuinely non-exfiltratable. |
| Monorepo | **npm workspaces** | pnpm | pnpm is not installed; a security product's reproducible build should not add a bootstrap prerequisite. Phantom-dependency protection is replaced by `eslint-plugin-import/no-extraneous-dependencies` per workspace + `knip` + `npm ci --ignore-scripts` with a narrow allowlist + `npm audit signatures`. Net posture is **stronger** than pnpm's, because lifecycle scripts are the actual npm attack vector. |
| Hosting | AWS `ap-southeast-2` (Sydney), ECS Fargate + ALB, S3 with Object Lock, KMS, Secrets Manager, GitHub OIDC federation | Fly.io `syd` + Neon | Residency + KMS + WORM + OIDC in one accountable boundary. DR to `ap-southeast-4` (Melbourne) so data never leaves Australia. |
| Jobs | pg-boss (transactional enqueue) | SQS + worker | Zero new infra for MVP. Job payloads must never contain ciphertext, envelopes or key material. |
| Identity | Hosted OIDC IdP for *identity only*; first-party opaque session tokens; `@simplewebauthn/server` for step-up from Slice 1.5 | WorkOS / Stytch (verify AU residency) | Because identity ≠ decryption, outsourcing identity is safe here: a fully compromised IdP yields zero plaintext (and that is a Slice 1 test). |

**Session tokens: no JWTs.** Because `active_org_id` requires a DB read per request anyway, a JWT buys nothing and imports alg-confusion and key-rotation risk. Opaque 256-bit tokens, stored hashed. Access 10 min; rotating refresh with **reuse detection** (a replayed refresh revokes the whole family and alerts); staff 8h idle / 12h absolute; portal 4h / 8h. Revocation takes effect within one request.

**Repository layout** (npm workspaces):

```
methodvault/
├── packages/
│   ├── crypto/        @mv/crypto     — exports ./header (parse+validate ONLY) and ./envelope (encrypt/decrypt)
│   ├── policy/        @mv/policy     — ./types (shared) | ./engine (server-only) | ./presets (server-only) | ./render (shared)
│   ├── contracts/     @mv/contracts  — Zod schemas, error codes, classification manifest, generated openapi.json
│   └── db/                           — schema, migrations, RLS policies, conformance fixtures
├── apps/
│   ├── api/                          — Fastify
│   ├── method-web/                   — staff SPA        (origin: app.methodvault.<domain>)
│   └── portal/                       — client SPA, empty placeholder in Slice 1 (origin: portal.methodvault.<domain>)
├── infra/terraform/{modules,envs/{dev,staging,prod}}
└── tests/{authz-matrix,abuse,e2e,vectors}
```

`apps/api` may import `@mv/crypto/header` and **never** `@mv/crypto/envelope`; `apps/method-web` and `apps/portal` may never import `@mv/policy/engine` or `@mv/policy/presets`. Enforced **three ways** — `package.json` `exports` map, dependency-cruiser rule, and a build-output bundle scan — because a lint rule alone is one `eslint-disable` away.

---

## 4. Trust boundaries and threat summary

### Enforceable
Confidentiality of data at rest in DB, object storage and backups (client-side AEAD) — **this is the only boundary the MVP success property actually holds for**. Tenant and capability authorisation at the API, independent of encryption. Origin-bound authentication and device-bound request proofs. Cryptographic rejection of tampered ciphertext, wrong-vault envelopes and downgraded suites.

### Not enforceable — must be accepted in writing
**A compromised Method Vault deployment can steal secrets.** The server ships the JavaScript that performs the crypto; every page load is a fresh trust decision. This defeats zero-knowledge completely and is **more likely than cold database theft**. `docs/02`'s "malicious administrator" control does not address it. Partial mitigations only: reproducible builds with published artefact hashes, deploy signing with two-person approval, an immutable release log, strict CSP without `unsafe-inline`, and SRI where the bundler supports it. Real mitigation requires an extension or native app, both deferred. Australian legal compulsion (TOLA capability notices) can target exactly this weakness. **→ Decision D2.**

Also not enforceable: the browser as a boundary (shared, extension-hostile, not ours); memory zeroisation in JS (strings are immutable and GC-copied — key material stays in `Uint8Array`/WASM and is explicitly `sodium_memzero`'d, but a value that ever becomes a `string` cannot be erased); the clipboard (OS clipboard history, cloud sync, and any focused page with permission); rival password managers capturing our fields (ignore attributes are requests, not controls).

### Threats added to `docs/02`
1. **Public-key substitution** — sharing wraps to a recipient public key *the server supplies*; a malicious server inserts its own and silently receives every future share. **Highest-severity previously-unaddressed gap.** Fix: fingerprints + an append-only, client-verified org key log, **plus key continuity** (adding a public key requires a signature from an existing active key of the same user; recovery excepted with two-person approval). Continuity is the actual fix — TOFU and pinning are detection after the fact.
2. **Offline brute force of master passwords after DB theft** — the wrapped-KEK blobs are the oracle. Fix: KMS second-wrap on password-derived artefacts (§5.5).
3. **KDF parameter/salt downgrade** — salt and Argon2 params are served pre-auth; the client must enforce a hard floor and bind params into the derivation transcript. (Note: this defends against DB tampering, **not** against a server shipping modified JS that removes the floor.)
4. **Pre-auth user enumeration** via the salt endpoint — return a deterministic per-email HMAC fake salt, with identical response shape **and identical timing**.
5. **Audit tamper-evidence** — see R4.
6. **Notification/email side channel** — an alert naming an item or vault leaks the metadata we paid to encrypt.
7. **TOTP co-location** — storing the TOTP seed beside the password collapses 2FA to 1FA. Product decision, must be stated.
8. **Item history retention** — rotating a credential does not remove old ciphertext still decryptable by the old DEK. **→ Decision D3.**
9. **Browser storage eviction** (Safari ~7 days of non-use) destroys non-extractable device keys, triggering re-enrolment storms. Needs a defined recovery path. *Unresolved — see §13.*

---

## 5. Key hierarchy, sharing, revocation, recovery

### 5.1 Hierarchy

```
master password ──Argon2id(salt_u, params_v)──► userKEK ─┐
passkey PRF (Slice 1.5) ──HKDF──► userKEK' ──────────────┤ both wrap the SAME:
                                                          ▼
                              accountKeyPair   X25519 (enc) + Ed25519 (sign)
                                 │  wrapped copies: per unlock factor, per enrolled device, per org recovery key
                                 ▼
                              groupKeyPair X25519 — group private HPKE-wrapped to each member's X25519 key
                                 ▼
                              vault INDEX key  ──► class 1 + class 2 envelopes  (names, usernames, URIs, labels)
                              vault CONTENT key ──► class 3 envelopes           (passwords, TOTP seeds, note bodies)
                                 └──► (Stage 3) per-item DEKs
```

| Choice | Selection | Alternative |
|---|---|---|
| KDF | Argon2id, m=64 MiB, t=3, p=1, 32B out, 16B CSPRNG salt, versioned; **client-enforced floor** m≥32 MiB, t≥2 | scrypt N=2^17. PBKDF2 rejected at any iteration count. |
| AEAD | XChaCha20-Poly1305, 24B random nonce | AES-256-GCM via WebCrypto (future attachment streaming only) |
| Wrapping | HPKE (RFC 9180) `DHKEM(X25519,HKDF-SHA256)/HKDF-SHA256/ChaCha20Poly1305`, **mode_auth** | libsodium `crypto_box_seal` + explicit Ed25519 signature |
| Signatures | Ed25519 — version authorship, device enrolment, key-log entries, audit chain heads | ECDSA P-256 |
| RNG | `crypto.getRandomValues` / `randombytes_buf`. `Math.random` anywhere in the crypto path is a **build failure**. | — |

`mode_auth` is chosen deliberately: it gives recipient binding *and* sender authentication in one primitive, which is what makes the "envelope wrapped by a key not in the sender's key-log entry" test assertable.

**Group access without a shared password.** A group is an X25519 keypair; the group private key is HPKE-wrapped once per member public key. Vault keys wrap to *group* public keys, so a vault grant is O(1) per group, not O(members). No plaintext group secret ever exists. Wrapping to a recipient requires the wrapper's client to verify the recipient's fingerprint against the org key log — otherwise the server chooses who can read.

### 5.2 Revocation and rotation — what is and is not achievable

Revocation **achieves**: blocking future envelope retrieval (server-enforced), removing the subject's wrapped copies, and re-keying so future ciphertext is unreadable. It **cannot** achieve unreading: anyone who ever held the vault key could have cached every DEK and plaintext locally. Rewrapping is bookkeeping, not containment.

**Rotate the underlying credential** — not just keys — whenever a departing principal held `reveal_secret`, `copy_secret`, `export` or `view_totp`, **or** held a wrapped key at any point. `exposure_events` (§7) turns this from a blanket rule into a prioritised one (R11). Rotation runs as a resumable state machine with fail-closed partial states.

### 5.3 Canonical envelope + AAD contract — **normative v1**

This supersedes `docs/06`'s example and all three specialists' round-1 proposals. Envelopes are **per-field**, in four classes:

| class | contents | key |
|---|---|---|
| 1 tree | vault name, collection name, tag name | vault INDEX key *(Lead adjudication L2)* |
| 2 meta | item name, username, URIs, icon hint, custom-field **labels** | vault INDEX key |
| 3 secret | password, TOTP seed, note body, custom-field **values**, recovery codes, connection strings | vault CONTENT key |
| 4 history | prior values of class 2/3 | the key of the version it belongs to |

**Wire record** (binary, base64url in JSON):

```
off  len  field
0     1   suite_id        u8   0x01 = MV1.XCHACHA20POLY1305 / ARGON2ID / HPKE-X25519-SHA256-CHACHA20POLY1305
1     1   format_version  u8   0x01
2     1   field_class     u8   1..4
3     1   reserved        u8   0x00 — MUST be zero; non-zero ⇒ reject
4    24   nonce                CSPRNG per encryption
28    N   ciphertext‖tag       Poly1305 tag = last 16 bytes
```

Limits: `N ≤ 64 KiB + 16` (classes 2/3/4), `≤ 4 KiB` (class 1), aggregate ≤ 1 MiB per item, HPKE wrapped-key blobs ≤ 4 KiB (sized for a future ML-KEM-768 + X25519 hybrid, to avoid a ciphertext-column migration). `sodium_pad` (ISO/IEC 7816-4) before encryption — 64-byte blocks for class 3, 32-byte otherwise — implementing the length-inference control.

**AAD — reconstructed independently, never transported:**

```
AAD = "MV1-AAD\x00"        8B   domain separator
    ‖ u8  aad_version = 1
    ‖ u8  suite_id
    ‖ u8  field_class
    ‖ 16B org_id
    ‖ 16B scope_id      vault_id (classes 2-4) | named object's id (class 1)
    ‖ 16B object_id     item_id (classes 2-4)  | 0x00…00 (class 1)
    ‖ 16B version_id    client-generated UUIDv7
    ‖ 16B key_id        UUID of the key row used
    ‖ u16 len ‖ field_id  UTF-8, ≤ 64 bytes
```

Fixed-width UUIDs, one length prefix, exactly this order. **No JSON, CBOR or JCS anywhere in the AAD path** — this eliminates the canonicalisation bug class outright. (JCS remains acceptable for the audit chain only, with a pinned implementation and RFC 8785 vectors in CI.)

**Normative decryption rule:** the client reconstructs AAD from **ids it already knows** (route parameters, its own model) — never from identifier fields echoed in the response body. The server's `aadContext` equality check is an early-failure convenience only and must never be the client's source of truth.

**Reconciliation of the three competing proposals:**

- `collectionId` **removed** (Security's own round-1 field, withdrawn). Items are multi-collection and movable; binding it would make `move` transitively require `reveal_secret`, contradicting `docs/04`.
- `keyVersion` int → **`key_id` UUID**. `docs/06` is wrong; an int is ambiguous across vaults.
- `versionNo` → **client-generated `version_id` UUIDv7**. The client cannot know a server-assigned ordinal before POST; the server keeps its own monotonic `version_no` as a separate, non-AAD column, and `UNIQUE(item_id, version_id)` doubles as the idempotency key.
- `clientRevision` **removed from the envelope**. Optimistic concurrency is `If-Match: <version_no>`.
- **Consequence all roles accepted:** saving an item **re-encrypts every field**, because an unchanged envelope's AAD would claim the old `version_id`. ~8 fields × a few hundred bytes, sub-millisecond, and it makes each version independently verifiable. The edit form must therefore hold the whole decrypted item to save any part of it.
- Custom field ids are **UUIDs, not labels** — a `field_id` of `"AWS root password"` would be a plaintext leak in a column classified non-secret. Labels live inside class 2.

### 5.4 Version authenticity — closing the "operator replaces ciphertext" gap

Each item version carries `author_key_id` (Ed25519) and a detached signature over a domain-separated struct binding `org_id ‖ vault_id ‖ item_id ‖ version_id ‖ prev_version_id ‖ client_ts_ms ‖ <digest of the version's field envelopes>`. Every reader verifies it against the org key log. Rollback to an older *legitimately signed* version is caught by cross-checking `version_id` against the item's audit-chain entries under the latest signed checkpoint.

> **Lead adjudication L1 — integration defect found in cross-review.** Security specified the digest as a flat SHA-256 over *every* envelope in the version, ordered by `field_id`. That is **incompatible with per-field withholding**: a user lacking `reveal_secret` never receives the class-3 envelopes and therefore cannot compute the digest or verify the signature — the two controls cancel out. **Resolution: the digest becomes a Merkle root over per-field leaves** `SHA-256(field_id ‖ envelope_bytes)`, sorted by `field_id`. The server supplies the hashes of withheld leaves, so a restricted reader verifies the full signature without receiving withheld ciphertext, and field **omission** becomes detectable — which is exactly what QA required and what a flat concat digest could not deliver. To be ratified in ADR 0002.

### 5.5 KMS second-wrap

AEAD ciphertext under a 256-bit random DEK has nothing to brute-force, so the second wrap is scoped to the **password-derived** artefacts only: `user_private_keys.wrapped_private_key` and `key_envelopes.wrapped_key`, wrapped with AWS KMS `GenerateDataKey` per org (plaintext DEK cached ~5 min, so one KMS call per org per 5 min), encryption context `{org_id, table, row_id}`. **Honest limit:** this defeats DB-only compromise (backup leak, replica exfil, SQL injection, snapshot theft) and does **nothing** against a full server compromise where the attacker holds the KMS role. It must never be reported as defeating "server theft". It also adds two new criticals — permanent loss if the KMS key is destroyed, and an availability veto if it is unavailable — so restore drills must include KMS key survival across account and region.

### 5.6 Recovery

Every vault key is **additionally wrapped to the owning org's X25519 recovery public key at creation**, enforced by a deferred constraint trigger that raises at COMMIT if a `vault_keys` row lands without a live recovery envelope. This is structural, not a code path anyone can forget, and it is the single rule preventing individual account loss from destroying a client vault.

Method Digital: recovery private key generated offline, split **3-of-5** (Shamir), shares printed, never stored digitally, never in the product. Client orgs: an offline recovery kit (256-bit key as a 24-word phrase) held by the Client Owner; Method holds a sealed copy **only** with written per-client consent. Escrow-by-default is **rejected** — it makes Method a single point of compromise for every client and undermines the commercial claim. Controls: air-gapped reconstruction, two-person ticket-referenced action, immediate alert to all org owners, 24h delay for non-emergency use, recovery public-key fingerprint displayed in `/security`, all events chained into the audit log. For MVP, `quorum` is present in the schema but fixed at 1; Shamir splitting is Stage 5.

**What is lost.** If a user forgets their password and has no enrolled device, only their *account* is lost. If the last holder of a vault key is lost and no recovery envelope exists, that vault is **permanently unrecoverable** — there is no backdoor, and backups contain the same ciphertext. **→ Decision D5.**

### 5.7 Authentication vs decryption

OIDC/passkeys establish *identity*; a separate master password → Argon2id → userKEK performs *unlock*. The account keypair is wrapped independently by every unlock factor, so factors are additive and independently revocable. Domain separation is mandatory: `HKDF(argon2Output, info="mv1/auth")` vs `info="mv1/kek"`, and preferably no password-derived value reaches the server at all.

**Device binding is required, not optional.** Every request carries a DPoP proof signed by the device's non-extractable P-256 key; key-envelope and secret endpoints reject any request lacking a valid, unrevoked device proof. Without this, a stolen cookie retrieves every wrapped key the user can reach — the highest-severity finding against the backend proposal.

---

## 6. Permission-resolution model

Capabilities are a `uint32` bitmask over 16 capabilities (17 minus `autofill`, R1). Presets are frozen constants in `@mv/policy/presets` under a `policy_version`; changing one ships `presets.v2` plus a migration, never a row edit.

```
1. Gate: session valid ∧ user active ∧ membership active ∧ not expired      → else DENY_ALL
2. Ancestry: [org, vault, collection…, item]                                (depth ≤ 4)
3. Subjects: {user_id} ∪ {active group_ids in org}
4. Candidates: active grants where subject ∈ Subjects ∧ scope ∈ ancestry     (one indexed query)
5. Window: drop grants outside [starts_at, ends_at) or failing conditions
6. allow = OR(allow masks);  deny = OR(deny masks)
7. effective = allow & ceiling[member_kind] & ~deny
8. conditional = capabilities whose contributing grants carry conditions
9. return { effective, conditional, explanation }
```

**Deny wins globally.** A deny at *any* ancestor removes those capabilities everywhere below and cannot be overridden by a more specific allow. Specificity ordering is rejected — it is how every "why can this contractor see that?" incident happens. Cost: you cannot carve an exception under a deny; mitigated by requiring `manage_access` **at the deny's own scope** to create or remove one, surfacing denies prominently in the explainer, and keeping the default posture "no grant" rather than "explicit deny". Subject-state checks run *before* the lattice, not as denies. Every deny row carries `actor_id`, `reason_code`, `created_at`, `expires_at`.

**One resolver, one answer.** The client **never** computes capabilities. Every list and detail response carries per-row `allowed` and `conditional` bitmasks plus a `capsVersion`, computed by the same server resolver that authorises writes — 800 bytes for a 200-row list, zero extra round-trips, no divergence. An unrecognised `capsVersion` renders **everything disabled** (fail closed) and prompts for reload, so a vocabulary change can never silently reinterpret bits into a privilege grant. The nine-step explanation trace is fetched on demand for one resource at a time. `@mv/policy/engine` must not appear in any client bundle, and CI asserts its absence.

**Cross-org access.** Method staff hold a real `organisation_memberships` row in each client org with `member_kind='managed_partner'`, carrying `granted_by`, `engagement_ref` and `expires_at`. **Cross-org grants do not exist and are structurally unrepresentable.** Client orgs can see every `managed_partner` in their org. Removal triggers the full rewrap + credential-rotation path, because a managed partner holds real keys. **→ Decision D7** (who may create the row).

**Approval integrity.** `access_requests` are **immutable** — "changing" one is withdraw + create, which removes the TOCTOU surface rather than mitigating it; each approval additionally binds `approved_request_hash`. Approvers must be distinct users, none may be the requester, and at least one approver's `approve` capability must derive from a grant at a scope **strictly above** the request's — an escalation, not a peer swap.

---

## 7. Data model and metadata classification

Every tenant table: `org_id uuid NOT NULL`, `UNIQUE(id, org_id)`, children referencing parents **by the composite pair**, so a cross-org reference is *not representable* regardless of application bugs. Polymorphic scopes use four typed nullable `scope_*` columns + `CHECK(num_nonnulls = 1)`. RLS via `SET LOCAL app.org_id` is a **tripwire, never the boundary** (CLAUDE.md §65). A CI conformance test enumerates `information_schema` and fails any table missing the pattern, any expiry-bearing column carrying `DEFAULT now()` (which would bypass the injectable clock), and any FK crossing an org boundary except `users` / `organisation_memberships`.

**MVP tables.** Identity: `organisations` (+`access_generation`), `users`, `organisation_memberships`, `devices`, `user_public_keys`, `user_private_keys`, `auth_sessions`, `key_attestations`, `user_key_pins`. Keys: `org_directory_keys`, `org_recovery_keys`, `vault_keys` (`kind ∈ {index, content}`), `key_envelopes` (recipient user/group/org_recovery, `protected_key_kind` including a forward-compatible `item_key`). Vault: `vaults`, `collections`, `items` (+ nullable `content_key_id`, unused until Stage 3), `item_versions` (class-1/2 envelope inline), `item_field_envelopes`. Access: `groups`, `group_memberships`, `access_grants` (with `effect`), `access_requests`, `access_approvals`, `org_policies`, `policy_versions`. Operations: `audit_events` (monthly partitions), `audit_chain_heads`, `exposure_events`, `reveal_index`, `idempotency_keys`, `step_up_tokens`.

> **Lead adjudication L2 — vault/collection name key scoping.** Security ruled tree names encrypted under a single **per-org** metadata key; Backend objected that this lets every org member decrypt the names of vaults they cannot open, and Security's ruling did not rebut that point. **Resolution: class-1 names for vaults and collections use that vault's INDEX key**; only group names (which sit outside any vault) use the org directory key. This makes "No access = undiscoverable" a property of the cryptography rather than of the UI, at zero additional cost since the index key exists anyway. To be ratified in ADR 0008.

> **Lead adjudication L3 — index key / content key split, adopted.** Backend proposed splitting each vault's key into an **index key** (class 1+2) and a **content key** (class 3); Security's model had classes 2 and 3 sharing one item DEK, making withholding a *server-side* control only and explicitly not a crypto boundary. Adopting the split converts per-field withholding from cosmetic to cryptographic for one extra key and one extra envelope per grant. It also makes `view_metadata`-only access safe against a future API bug. **Adopted**; Security to ratify in ADR 0002. The residual limitation must still be written into the threat model: **item- and collection-scope grants remain server-enforced, not cryptographic**, because a whole vault shares one content key. That becomes unacceptable at Stage 3 when a single credential is shared to a portal user, which is why `items.content_key_id` and `protected_key_kind='item_key'` exist from migration 0002.

**Classification** (the rule: a field may be plaintext **only if** the server must evaluate it for tenancy, authorisation, ordering, concurrency or lifecycle, **and** its value cannot identify a specific client system, account, person or credential):

| Class | Fields |
|---|---|
| Plaintext operational | `organisations.display_name` and `slug`; all user, membership, group, grant, request, approval and session rows; `vaults.kind` (`internal / client_primary / client_secondary / handover / temporary`); ids, timestamps, `items.type`, `ownership`, `sensitivity`, `rotation_due_at`, `revision`; key-envelope routing metadata; audit actor/action/target ids |
| Encrypted searchable (class 1/2) | vault name, collection name, tag name, item name, username, URIs, custom-field **labels**, `access_requests.justification` |
| Encrypted secret (class 3/4) | password, TOTP seed, note body, custom-field **values**, recovery codes, licence keys, connection strings, all history values |
| Derived / redacted | audit payloads (allowlisted keys only); password strength/reuse flags (client-computed, never persisted); breach-check results (client-only, opt-in); notification bodies (must never contain a vault or item name) |

**Accepted leakage budget.** The server learns the org/vault/collection/item graph, item counts and types, timestamps, revision counts, who shares with whom, and padded ciphertext size buckets. It learns no names, usernames, URLs or secrets. Search, name-sort and dedupe run client-side. Blind indexing and searchable encryption are rejected for MVP — they leak query patterns and add unaudited crypto, violating `docs/01` principle 3. One deliberate exception: **blind uniqueness tokens** (`name_bidx = HMAC(key, NFKC-casefold(name))`) restore `UNIQUE` constraints the server cannot otherwise enforce, leaking equality-within-one-key-scope only. Name-ordered *server* pagination dies; the affected entities (vaults ≤500/org, collections ≤1000/vault, groups ≤500/org) are small enough to fetch whole and sort client-side. Metadata-key rotation must include a client step to recompute these tokens.

**A CI test fails the build if any column is absent from the classification manifest, and if any manifest entry has no matching column** — two-way. This is the only thing that stops the classification decaying on the first migration.

**Audit.** Per-org hash chain written by a `SECURITY DEFINER` function with `SET search_path = pg_catalog, public`, owned by a role `mv_app` cannot `SET ROLE` to; `mv_app` holds **no** INSERT/UPDATE/DELETE on `audit_events`, so it cannot choose `seq`, `prev_hash` or `created_at`. Digest input is domain-separated and includes `org_id` so chains cannot be grafted between orgs. Privileged mutations write audit **in the same transaction** — fail-closed is structural, not a runtime check. Signed Merkle-root checkpoints to S3 Object Lock **every 15 minutes or 500 events**, because checkpoint cadence *is* the tamper window against a superuser who can recompute a chain; the signing key is usable only by the checkpoint job's role, never the API role. Compliance mode in prod only, governance mode in dev/staging (compliance mode is irreversible; one bad write is permanent and permanently billable).

**`exposure_events`** (reveal, copy, export, TOTP view) are written **synchronously inside the operation's transaction** and chained into the audit log — they are the input to offboarding rotation triage, and the most security-relevant event in the product must not be the one that silently drops. `reveal_index` is a *derived projection*, rebuildable from the chain, giving offboarding an indexed "what must we rotate for this leaver" query without creating a competing source of truth. Reading exposure data requires auditor/`view_history` capability; it is not peer-readable.

---

## 8. Frontend architecture and the portal boundary

**Routes.** `/auth/{sign-in,callback,device-enrol,invite/:token,recover}` (public) · `/locked` · staff app `/home`, `/vaults`, `/vaults/:vaultId`, `/vaults/:vaultId/collections/:collectionId`, `/vaults/:vaultId/items/{new,:itemId}`, `/clients`, `/clients/:clientId/{overview,vaults,people,portal,handover}`, `/access/{teams,individuals,roles,policies,reviews}`, `/requests`, `/requests/:requestId`, `/activity`, `/security`, `/settings/{profile,devices,sessions,recovery}` · portal `/portal/{overview,passwords,collections,shared,team,requests,security,activity,support}`. Guards compose as `requireAuth → requireOrgKind → requireUnlocked → requireCapability`. Loaders fetch ciphertext and capability masks and **must never hold plaintext** — that would put secrets in router state.

**Crypto module.** A narrow typed interface (`unlock`, `lock`, `encryptItem`, `decryptItem`, `wrapKeyForRecipient`, `generateSecret`, `validateEnvelope`, `deriveTotp`), running in a module Web Worker with WASM primitives. `Result` types, never thrown exceptions — stacks get serialised by error reporters and capture locals. A `Secret` wrapper with a `#private` field and throwing `toJSON`/`Symbol.toPrimitive`/inspect hooks, with tests asserting `JSON.stringify`, template interpolation, `String()`, `console.log` and `structuredClone` all throw or redact. **`worker.terminate()` is not zeroisation** — `sodium_memzero` every key buffer first; terminate is belt-and-braces. The Worker is **not an XSS boundary** (same origin; attacker JS can `postMessage` it) — it removes accidental exposure, not deliberate attack. Shortening the unlocked window is the only real control.

**Lock model.** Per-tab unlock (not SharedWorker) so `terminate()` stays meaningful, at the cost of one Argon2id per tab. Idle **10 min** (org-configurable 1–30), absolute **8h**. Lock on tab close, session revocation, device removal, org switch. **Lock-on-tab-hidden is rejected as mandatory** — `visibilitychange` fires on every tab switch and would train users to hate the product; instead, on `hidden` immediately re-mask any revealed secret and start a shortened 60s idle timer, with full lock-on-hidden available as a per-org high-security policy. Idle timing runs in the worker (background tabs throttle main-thread timers). BroadcastChannel may move other tabs **toward** locked, never toward unlocked. Refresh always lands locked; "remember unlock" is rejected for MVP.

**Search.** Matching uses **hashed tokens, not plaintext**: an index over `HMAC(sessionIndexKey, NFKC-casefold(token))` truncated to 8 bytes, with 2–8 char prefixes indexed as separate entries (infix search is lost; accepted). Display names decrypt **per viewport only** (~50 rows) and drop on scroll-out. Name sorting decrypts transiently during index build, stores the resulting `itemId[]` permutation, and discards the names. Result: steady-state resident plaintext ≈ **5 KB**, peak during indexing ≈ **300 KB** (one page), versus ~6 MB under the naive design — a heap snapshot taken while unlocked no longer contains readable item names. The index is zeroed on lock and never posted wholesale to the main thread. Above ~25k items, degrade to server-side facet filtering on **plaintext operational fields only**, with explicit UI disclosure of what the server learns. Never silently return partial results.

**Client portal: separate origin, separate deployment.** `app.methodvault.<domain>` and `portal.methodvault.<domain>`, shared packages. Grounds: a portal XSS must not reach staff cookies, storage or the staff crypto worker; cookies are host-scoped and paths are not a boundary; CSP, WAF and rate limits tighten independently; and it structurally forces the API to authorise by session-derived membership rather than by route. Costs accepted: two builds, two IdP registrations, duplicated shell, two logins for dual-role users. **The origin must be reserved and cookies made host-only (never `Domain`) from Slice 1** — retrofitting origins after cookies exist is usually done wrong. WebAuthn RP ID is the registrable domain so one passkey works across both surfaces. **Client-side guards are cosmetic**; the server derives org kind and membership from the session, and `/portal/*` and `/vaults/*` hitting the same endpoint are indistinguishable except by the caller's membership.

> **Lead adjudication L4 — API topology.** Backend specified a third origin `api.methodvault.<domain>`; Frontend countered with the API mounted same-origin under each app via edge routing. **Frontend's topology is adopted**: it eliminates CORS entirely, keeps session cookies host-scoped and `SameSite=Lax` rather than `SameSite=None` third-party cookies (which Chrome is actively deprecating), and yields `connect-src 'self'`. Backend's CSP must be amended accordingly.

**Effective-access explainer** — the hardest UX problem in the product. Three entry lenses (from a resource, from a person, inline from a blocked action). A plain-sentence verdict, then a 16-row capability list (always icon **and** text, never colour alone), then a derivation trace mirroring the nine resolver steps, each expandable: subject validity → ancestry breadcrumb → grant cards → dropped grants with reasons and dates → ceiling clipping → explicit denies → union → contextual controls → result. Every grant card links to its source. A **"what would change if…"** control re-runs resolution server-side in dry-run and diffs the verdict. Trace nodes the viewer cannot decrypt arrive `redacted: true` and render as *"a collection you cannot view"*. Server text is `{messageId, params}`, never prose — the client owns wording, localisation and screen-reader phrasing.

**Accessibility (WCAG 2.2 AA).** The criteria that actually bite: **3.3.8** — paste **must** work in the master-password field; **2.4.11** — the auto-lock warning must not obscure the focused control; **2.5.8** — 32px targets for copy/reveal in dense rows; **2.5.7** — a menu equivalent for any drag-to-move. Revealed glyphs are `aria-hidden`; the screen reader hears *"Password shown on screen, 18 characters"*, never the characters. **A blind user who cannot obtain the secret at all is excluded from the product's core function** — so a first-class, keyboard-reachable **"Read secret aloud (character by character)"** action is required, gated by the same step-up and writing the same `exposure_event`. **→ Decision D6.** Axe covers ~30–40% of AA; a manual keyboard + NVDA/VoiceOver pass per slice, evidenced by a non-author, is a mandatory merge gate.

---

## 9. API boundary summary

Ciphertext-bearing endpoints accept and return the §5.3 envelope. `orgId`, `vaultId` and `itemId` are **not** in the wire envelope — the client derives them from the URL it called; the server derives them from the session and row. Anything present in both places is a disagreement waiting to happen.

**What the server validates about an envelope it cannot decrypt:** `format_version`/`suite_id`/`field_class`/`wrapAlg` ∈ hard-coded allowlists (unknown → 400, **never** pass-through); `reserved` byte is zero; nonce is exactly the suite's length; ciphertext length within per-class and per-item caps; ≤64 field envelopes per version; `key_id` resolves to a non-retired row in **this org and vault** and its `kind` matches the class submitted; `field_id` is in the registry for the item type, or a UUID for custom fields; exactly one class-1/2 index envelope present; `recipientPublicKeyId` belongs to the recipient and is unrevoked; `(key_id, nonce)` unique — kept **not** for collision defence (192-bit nonces make that moot) but as a **CSPRNG-failure tripwire**, since a broken WASM `randombytes` is silent and catastrophic. **It cannot validate** that the ciphertext decrypts, that the right key was used, or that plaintext went in the right field.

**Errors:** RFC 9457 problem+json with a closed machine `code` enum, `retryable`, and a displayable `correlationId`. `detail` may name field ids, lengths and enum values; never ciphertext, never a body echo. `NOT_FOUND` 404 · `CAPABILITY_DENIED` 403 · `ENVELOPE_REJECTED` 400 · `VERSION_CONFLICT` 409 · `PRECONDITION_REQUIRED` 428 · `IDEMPOTENCY_KEY_REUSED` 409 · `STEP_UP_REQUIRED` 401 · `APPROVAL_REQUIRED` 403 · `POLICY_VERSION_STALE` 409 (retryable) · `RATE_LIMITED` 429 · `GENERATION_STALE` 409 · `AUDIT_UNAVAILABLE` 503.

**404 vs 403:** out-of-tenant → 404; in-tenant without `discover` → 404; in-tenant lacking the operation → 403. Query-count and query-shape parity between not-found and no-access paths; perfect timing equality is **not** claimed, and the timing test is a warning, not a gate (a flaky timing gate trains people to ignore it).

**Concurrency:** `If-Match: "<version_no>"` required on every `PATCH`/`DELETE`/new-version `POST`; missing → 428; mismatch → **409** carrying `{currentRevision, yourRevision, updatedBy, changedFieldIds, fetchUrl}` — metadata plus a fetch URL, never the competing ciphertext inline, because error bodies land in logs and devtools. Three resolution choices only: keep theirs, replace with mine, compare side-by-side. **Never auto-merge encrypted fields.**

**Idempotency:** one UUID per *user intent*, reused across automatic retries. **The client must not re-encrypt on retry** — a fresh nonce would change the payload — so the server's fingerprint must be computed over bytes stable across retries, or every legitimate retry falsely 409s. Double-wrapping is independently prevented by `UNIQUE(protected_key_id, recipient_user_id) WHERE revoked_at IS NULL`.

**Freshness:** every response carries `MV-Access-Generation` (monotonic per user+org), `MV-Server-Time` (for TOTP skew), `MV-Policy-Version`, `MV-Request-Id`, `ETag`. An SSE stream (`session.revoked`, `grant.changed`, `device.removed`, `key.rotated`, `policy.updated`, `membership.changed`) is the fast path; the header is the correctness backstop; **neither is enforcement** — a revoked session is rejected on its next request regardless of delivery, and <5s is a UX target, not a security property. A generation bump invalidates capability masks but **must never lock the vault** (only session/device revocation locks), or every trivial grant edit becomes a self-inflicted DoS.

**Step-up, two tiers.** Tier 1 (`reveal_secret`, `view_totp`, `copy_secret`): a 401 challenge mints a 5-minute AAL2 elevated session scoped to the org, hard expiry, no sliding window, with a server-side budget (e.g. 25 reveals). Tier 2 (`export`, `transfer_ownership`, recovery, grant management, bulk >25 items): a **single-use token bound to action + resource + request fingerprint**, 120s TTL, consumed atomically — no elevated session accepted. Elevated state lives server-side only; the client holds no bearer "I am elevated" flag. This converts an unbounded time window into a bounded, individually-authorised, individually-audited set of operations, and produces the volume signal `docs/02` wants for exfiltration alerting for free. Slice 1 uses **master-password re-entry** as the step-up factor; WebAuthn replaces it in Slice 1.5.

**Audit reads:** subjects with org-scope `view_history` (Auditor, Security Admin, Owner) get **redacted rows, not omission** — a row is present with action, outcome, timestamp and target *kind*, only the identity withheld, because omission makes an audit tool silently wrong. Everyone else gets omission plus `meta.omittedCount`, since a redacted row still discloses activity volume for a resource they are denied. Cross-org rows are never returned in any mode.

**Rate limits:** layered token buckets per IP/user/org, strict on reveal-class and key-envelope reads with volume alerts. Auth endpoints get progressive delay and **no account lockout** (a DoS vector) — instead force step-up and alert.

---

## 10. Test and CI strategy

**Tooling.** Vitest + Testing Library; in-process HTTP integration against **real Postgres with no mocked authz**; `embedded-postgres` locally (no Docker) and a Postgres service container in CI, both running the identical migration set; Playwright (Chromium + WebKit) with true multi-context for two simultaneous authenticated users; `@axe-core/playwright` + `vitest-axe`; OpenAPI generated from Zod with a CI drift gate and `openapi-diff` breaking-change gate; fast-check property tests; **StrykerJS mutation testing on exactly two targets** — the permission resolver and the crypto envelope module, 85% threshold, nightly only.

**Every row of the authorisation matrix is asserted at unit *and* API level.** A resolver that says "deny" while the endpoint returns data is precisely the false confidence `docs/10` warns about. The matrix covers tenant isolation (including `managed_partner` bounded by ceilings, multi-org membership creating **no ambient authority**, and cross-org grant rows being structurally unrepresentable — asserted as an FK violation, not an app-layer rejection), grant sourcing and inheritance, lifecycle and time, capability granularity, approval and step-up, and explainability determinism.

**Crypto suite.** RFC 9106 (Argon2id), RFC 8439 / XChaCha (AEAD), RFC 9180 (HPKE) and RFC 8032 (Ed25519) vectors, run in **both** Node and a real browser. Frozen envelope vectors are **regression** fixtures, explicitly labelled — self-generated vectors tested against the code that generated them prove format stability and nothing more, and anyone reporting "KAT passing" without that distinction is manufacturing false confidence. Negative suite: flipped tag bit, mutated nonce, mutated AAD field-by-field, truncated envelope, non-zero `reserved`, unknown suite/format, wrong recipient, wrong vault, replayed `version_id`, downgraded suite, prototype-pollution `algorithm` strings. Every one must fail with a typed error, no partial plaintext, and no ciphertext or key bytes in the message.

**"No plaintext leaves the client" is a canary strategy, not a proof, and every report must say so.** A 32-char high-entropy token plus its base64/hex/URL variants, asserted absent from: every request (method, URL, headers, body, via `page.route` on `**/*`, with a one-entry host allowlist), every browser storage surface (`localStorage`, `sessionStorage`, all IndexedDB databases, cookies, Cache Storage), server logs at debug level, `pg_dump --data-only`, and the object store.

**CI artifacts are a leak channel — turned into the leak detector.** Two Playwright projects: `secrets-realistic` (realistic fixtures; video, screenshots **and traces** off — traces are the worst offender, carrying DOM snapshots *plus* network bodies *plus* console) and `secrets-canary` (all fixtures are `CANARY-<uuid>`, artifacts fully on, with a mandatory post-run scanner that greps every artifact and fails the build on any hit).

**PR lane (≤12 min, blocking):** format/lint/types · Gitleaks · unit + component + crypto KAT (coverage ≥90% on crypto and authz, ≥70% elsewhere) · migrations forward + drift · API/contract + full tenant-isolation matrix · OpenAPI diff · SCA (`npm audit` + OSV) · CodeQL · build + SBOM · E2E smoke · licence policy. **Nightly (~45–70 min):** full E2E across browsers, full a11y sweep, fast-check at 10k runs, Stryker, k6 against staging, weekly restore drill. **Release:** cosign keyless via OIDC, SLSA provenance, SBOM attestation, prod approval by someone other than the PR author.

**Branch protection:** linear history, no force-push, signed commits, ≥1 approval (≥2 plus Security CODEOWNERS review for `packages/crypto/**`, `**/authz/**`, `packages/db/migrations/**`), all blocking checks required, stale approvals dismissed, admins included.

**Test infrastructure that must exist from the first commit** (retrofit cost is the whole argument): injectable `Clock` port with a lint ban on `Date.now()`/`new Date()` and **compile-time exclusion from production bundles**; the leak-scan harness as one reusable fixture; the two-way classification manifest gate; a deterministic fixture factory with per-worker DB templates; fault-injection seams (audit-insert failure, KMS unavailable, envelope substitution) behind a build flag with a CI check it is off in production; key-log genesis; recovery envelope at vault creation; `policy_versions` stamped on grants; `exposure_events`; audit `seq` + hash chain from event #1; golden-vector directory; a structured logger that **rejects unknown fields**; the `Secret` type and persistence-API lint bans; the `information_schema` conformance test; idempotency and optimistic concurrency; **CSP asserted against the production build** (dev CSP is not prod CSP — testing dev is pure false confidence); and the two-origin E2E fixture.

---

## 11. Worktree, branch and agent-ownership plan

One long-lived branch per role (`sec/*`, `be/*`, `fe/*`, `qa/*`), one worktree each under `.claude/worktrees/`, integration only via PR into `main` **by the Lead**. Nobody pushes to `main`. Rebase before every PR, no merge commits. Root configs and the lockfile are batched by the Lead — highest collision risk. A CI job fails any PR touching files outside its branch prefix's declared ownership.

```
*                                        @lead
/packages/crypto/**                      @security @qa      # security may not self-approve
/packages/crypto/vectors/**              @security @qa
/packages/policy/**                      @backend @security
/packages/contracts/**                   @backend @frontend @security
/packages/db/migrations/**               @backend @security @qa
/packages/db/classification.*            @security @backend @qa
/apps/api/**                             @backend
/apps/api/src/authz/**                   @backend @security
/apps/api/src/audit/**                   @backend @security @qa
/apps/method-web/**                      @frontend
/apps/method-web/src/crypto-adapter/**   @frontend @security
/apps/method-web/src/secret-*/**         @frontend @security
/apps/portal/**                          @frontend @security
/tests/**                                @qa
/tests/authz-matrix/**                   @qa @backend
/tests/abuse/**                          @qa @security
/.github/workflows/**                    @qa @lead
/docs/decisions/**                       @lead
/package.json /package-lock.json /tsconfig*.json /.nvmrc   @lead
```

`packages/contracts` is the only three-way-owned path and the only realistic collision point. **Freeze it before parallel work starts**, and change it only in PRs that touch nothing else.

---

## 12. Updated risk register

| Risk | Impact | Mitigation | Owner | Δ |
|---|---|---|---|---|
| **Malicious code delivery** (compromised deployment or CI serving a hostile bundle) | Critical | Reproducible builds, published artefact hashes, two-person deploy approval, immutable release log, strict CSP, Trusted Types, WASM hash pin. **Residual risk cannot be eliminated in a web app** | Security/DevSecOps | **NEW — now the top risk** |
| **Public-key substitution by the server** | Critical | Fingerprints, append-only client-verified org key log, **key continuity** (new key signed by an existing key), HPKE `mode_auth`, TOFU pinning, key-change alerts | Security | **NEW** |
| Flawed key hierarchy | Critical | §5, ADRs 0001–0002, external review, narrow proof slice | Security | unchanged |
| Recovery causes permanent loss or universal access | Critical | Recovery envelope at vault creation (structural trigger), 3-of-5 offline, escrow rejected, drills | Security/Product | tightened |
| Cross-client access | Critical | Composite-FK unrepresentability, `managed_partner` memberships, no cross-org grants, RLS tripwire, conformance test | Backend/QA | tightened |
| **`managed_partner` self-provisioning** | Critical | Isolation is now one membership INSERT away; needs two-person approval + client visibility + client veto | Backend/Security | **NEW — D7** |
| XSS exposes unlocked secrets | Critical | CSP + Trusted Types + dependency budget + short unlock window + step-up. **Unmitigable once it lands** | Frontend/Security | honest restatement |
| Supply-chain compromise | Critical | `--ignore-scripts` + allowlist, ≤5-package crypto closure, provenance, lockfile review by a non-author | DevSecOps | tightened |
| Audit logs leak secrets / are tampered | Critical | Allowlist in the definer function, 15-min signed WORM checkpoints, client verification | Backend/QA | cadence tightened |
| Client portal mis-scoping | Critical | Separate origin, host-only cookies, distinct audiences, membership-derived authorisation | Backend/Frontend | resolved to separate origin |
| **KMS key destruction or unavailability** | Critical | Second-wrap adds a hard dependency; restore drills must cover KMS survival across account and region | DevSecOps | **NEW** |
| Metadata exposes client information | High | §7 classification + two-way manifest CI gate | Security/Backend | resolved |
| Permission rules become incomprehensible | High | Deny-wins, one resolver, explanation trace, mutation testing, monotonicity properties | Backend/Frontend | detector added |
| Revoked user retains revealed password | High | `exposure_events`-driven rotation triage. **`Use only` does not exist in MVP, so rotation is the only control** | Operations | honest restatement |
| **Item history retains decryptable plaintext** | High | Retention cap + hard purge with envelopes on rotation | Security/Product | **NEW — D3** |
| False confidence from passing tests | High | Canary framing stated in every report, mutation testing, independent review, abuse cases | QA/Security | tightened |
| Backup cannot restore | High | Immutable backups, quarterly scripted restore drills incl. chain verification and one end-to-end decrypt | DevSecOps | dated |
| **Browser storage eviction destroys device keys** | Medium | Safari evicts IndexedDB after ~7 days idle; needs a defined re-enrolment path | Frontend | **NEW — unresolved** |
| Multi-agent code collisions | Medium | Worktrees, CODEOWNERS, ownership CI check, single integrator | Lead | unchanged |
| Cost/scope expansion | Medium | Vertical slices, explicit MVP exclusions | Lead/Product | unchanged |

---

## 13. Unresolved — requires your decision

**Resolved:**

- **D1. Browser extension — OUT of MVP.** Decided by the user, 2026-08-11. Recorded in **ADR 0012**. Consequences now normative: the capability set is **16, not 17** (`autofill` removed, enum id reserved); the preset is **`Copy only`**, not `Use only`; `docs/01`'s "prefer autofill/use-only over reveal" and `docs/10`'s "prefer use-only" mitigation are both corrected, because **neither exists in MVP and rotation is the only control** for a departing principal who saw a credential; per-field class-3 withholding therefore applies to metadata-only readers, not to `Copy only` holders, which is what Slice 1 criterion 18 asserts.

**APPROVED 2026-08-11 — the user accepted the recommended default for every decision below, and ratified all four adjudications. The italicised recommendation in each entry is now the decision.** The CLAUDE.md §45 planning gate is cleared; Slice 1 implementation is authorised.

**Formerly blocking Slice 1:**

- **D2. Do you accept that a compromised Method Vault deployment can steal secrets, and that "zero-knowledge" in a web app protects data at rest rather than against us?** Sets every client-facing security claim and funds the reproducible-build controls. *Recommend: accept and disclose; proceed web-only with those controls funded.*
- **D7. Who may create a `managed_partner` membership in a client org?** Cross-tenant isolation now rests entirely on this. If a Method admin can self-provision, the composite-FK design protects nothing while every isolation test still passes. *Recommend: two-person Method approval + client visibility + client-initiated removal with an SLA; full client pre-authorisation for orgs that opt in.*
- **D4. Local ciphertext cache — default on or off, and for whom?** The only way to avoid a 3–6s cold unlock at scale, but it creates a disk-forensics offline oracle that bypasses the KMS second-wrap. *Recommend: opt-in per device; on for Method staff on managed devices with a strong master password, off for contractors and all portal users, org policy can force off.*

**Blocking schema or contract sign-off:**

- **D3. Item history retention default.** *Recommend: 25 versions or 12 months, whichever is smaller; per-org override up to 7 years; hard purge with envelopes on revocation-driven rotation.*
- **D6. Is WCAG 2.2 AA contractual, and is "Read secret aloud" acceptable?** A genuine accessibility-vs-shoulder-surfing conflict; without a ruling we either exclude blind users from the core function or ship an audible-secret path nobody signed off. *Recommend: ship it, step-up-gated and audited.*
- **D8. Do you accept that Method admins who are not members of a client org will see vault UUIDs rather than names, and that no notification email will ever name a vault or item?** The operational cost of encrypting tree names. *Recommend: accept.*
- **D9. Audit retention — 7 years in S3 Object Lock compliance mode?** Irreversible; a misconfiguration is permanent and permanently billable. *Recommend: yes, compliance in prod only, governance in dev/staging, retention config under two-person change control.*
- **D5. Is a permanently unrecoverable client vault an acceptable outcome** if the client loses their kit and their last key-holder? *Recommend: yes, with mandatory kit confirmation at org creation and annual attestation.*
- **D10. Recovery quorum and share holders** (named individuals for 3-of-5), and whether Method may hold a sealed copy of client recovery kits. *Recommend: 3-of-5 for Method; clients hold their own; Method holds nothing without written per-client consent.*
- **D11. Australian residency and retention** — must ciphertext, backups, audit logs and KMS all stay in `ap-southeast-2`, with DR to `ap-southeast-4`? *Recommend: yes, AU-only, audit 7 years, item history per D3.*
- **D12. Third-party breach checking (HIBP k-anonymity)** — permitted, and per-client opt-in? *Recommend: off by default, per-org opt-in, disclosed.*

**Specialist disagreements I have adjudicated** (ratify or overturn): **L1** Merkle-root version digest instead of a flat concat, so withholding and signature verification can coexist; **L2** tree names under the vault index key rather than an org-wide metadata key, so "No access = undiscoverable" is cryptographic; **L3** adopt the index/content key split, making per-field withholding cryptographic rather than server-enforced; **L4** same-origin API per app instead of a third `api.` origin.

**Known-open engineering items** (not blocking approval, must not be forgotten): Safari IndexedDB eviction and the device-key re-enrolment path; Shamir share integrity (plain Shamir silently reconstructs a *wrong* key from a corrupted share — needs per-share checksums and a commitment, with frozen vectors, before Stage 5); SRI is largely unimplementable for a code-split ES-module bundle, so reproducible builds and published hashes must carry that weight rather than SRI; `npm ci --ignore-scripts` needs a vetted rebuild allowlist so the gate is not disabled the first time CI fails.

---

## 14. Slice 1 — exact acceptance criteria

**Goal:** prove that a stolen database yields nothing. **Not** in scope: sharing, groups, grants beyond a single vault-owner grant, the client portal, search UI beyond a filter box, rotation, recovery workflows, attachments.

**Scope.** Migrations 0001–0008 (identity/keys, vault/items/envelopes, audit + chain + exposure, policy versions, idempotency + step-up tokens, key attestations + pins, access tables created for conformance coverage, indexes/RLS/fixtures). Endpoints: session exchange/org/heartbeat/step-up, time, crypto suites, devices, user public and private keys, policy presets, org recovery keys, vaults, vault keys, key envelopes, items, item versions, vault index, effective access, audit events, event stream. Screens: sign-in, device enrol, locked, vault list, item new, item detail, activity.

**Deferred to Slice 1.5:** WebAuthn as the login and step-up factor, passkey PRF enrolment. **Not deferred:** the auth≠decryption separation itself, which *is* the slice — Slice 1 ships OIDC session **plus** separate master-password unlock **plus** non-extractable device key **plus** DPoP on envelope endpoints **plus** step-up-before-reveal via master-password re-entry.

Each criterion is independently verifiable and produces evidence:

1. A seeded user authenticates; any unauthenticated `/api/v1/*` call returns 401.
2. Device enrolment creates a non-extractable P-256 keypair and a key-log genesis entry; the private key appears in no request body; the client verifies the log head on next launch.
3. Vault creation derives `org_id` from the session; a request supplying a different `organisationId` produces the identical result (the client value is ignored).
4. The vault index and content keys are generated client-side from CSPRNG; no code path transmits either unwrapped.
5. Unlock derives the KEK via Argon2id with ADR-approved versioned parameters read from the envelope, not hard-coded; a stubbed server returning `t=1, m=8MiB` or a zero salt causes the client to refuse to unlock.
6. One credential is created; the request body contains only ciphertext, nonces, versions and non-secret metadata, validated against the frozen envelope schema.
7. **Canary appears zero times** in: request bodies/URLs/headers, server logs, `pg_dump`, `localStorage`, `sessionStorage`, every IndexedDB database, cookies and Cache Storage. Report states hit counts per source and states the canary framing.
8. Retrieval and local decrypt reproduce the exact plaintext, field for field, across all four classes present.
9. Every negative crypto case fails with a typed error, no partial plaintext, and no ciphertext or key bytes in the message: flipped tag bit, mutated nonce, truncated ciphertext, non-zero `reserved`, and each AAD field mutated individually.
10. An envelope from item X submitted for item Y is rejected; a replayed older `version_id` is rejected; the stored ciphertext is byte-identical afterwards.
11. Unknown `format_version` and non-allowlisted `suite_id` are rejected **before any key material is touched**.
12. Lock: post-lock storage sweep clean, secret gone from the DOM, key buffers `sodium_memzero`'d before terminate, reload recovers no plaintext, a subsequent decrypt request rejects, and a fresh Argon2id derivation is provably required.
13. Every action writes an audit row validated against an `additionalProperties:false` allowlist, containing no canary; the chain verifies; a mutated event fails verification; a fault-injected audit failure **rolls back** the privileged operation; `mv_app` holds no INSERT/UPDATE/DELETE on `audit_events`; the definer function's `search_path` is pinned.
14. Cross-tenant: a second org's vault id returns 404 at the API; direct SQL as `mv_app` with `app.org_id=A` returns zero B rows on every tenant table; with the GUC unset every query errors.
15. Schema conformance green: `org_id NOT NULL`, `UNIQUE(id, org_id)`, RLS on, no single-column FK to a tenant table, no FK crossing an org boundary except `users`/`organisation_memberships`, no `DEFAULT now()` on expiry-bearing columns, every column classified two-way.
16. **Authorisation without keys is inert:** insert an `access_grants` row directly via SQL; the user still cannot decrypt anything.
17. **Version authenticity:** a re-signed envelope from a non-authorised key is rejected; a valid older `version_id` served as current fails the audit-chain cross-check and alerts; a withheld class-3 field verifies via its Merkle leaf hash (L1); a **removed** field envelope is detected.
18. **Per-field withholding:** a user with `view_metadata` but without `reveal_secret`/`copy_secret` receives **zero class-3 bytes** over the wire across an entire session (proxy-level assertion).
19. **Recovery envelope invariant:** creating a `vault_keys` row without a recovery envelope raises at COMMIT, for both index and content keys.
20. **DPoP:** a valid session token replayed without the device key is rejected on key-envelope and secret endpoints; device removal invalidates it server-side and wipes the local key.
21. **Compromised-IdP test:** a valid session minted by a fully compromised IdP stub yields zero plaintext.
22. **KMS second-wrap** present on stored `key_envelopes` and `user_private_keys` — stored bytes differ from submitted bytes, and reads return the client's originals.
23. **Injectable clock** proves an expiring membership and an expiring grant both deny at T+1s with no real waiting; the clock seam is absent from the production bundle.
24. `capsMask` on every item row matches `GET /access/effective` for the same subject/resource — differential test over 500 random pairs; an unrecognised `capsVersion` renders everything disabled.
25. Idempotency: a replayed create returns the identical response and creates one row; a retry reusing key **and ciphertext** does not falsely 409.
26. Step-up: reveal without `MV-Step-Up` → 401 with the challenge body; with a valid elevated session → 200; at T+301s → 401; a tier-2 token is single-use.
27. **CSP + Trusted Types enforced against the production build** during the full E2E run with zero violations; a deliberately injected `innerHTML` fails the build; no service worker is registered; no `Set-Cookie` carries a `Domain` attribute; portal origin reserved.
28. **WASM pin:** a byte-flipped libsodium binary refuses to initialise and the app fails closed rather than falling back to JS.
29. Accessibility: axe reports zero serious/critical on all seven screens in locked and unlocked states; full keyboard operation; no live-region string contains any substring of the secret; manual NVDA + VoiceOver pass signed by a non-author.
30. `openapi.json` and generated types regenerate byte-identically; `policy_versions` checksum matches the code constants; migrations apply from empty and are N-1 compatible; full CI green with SBOM and provenance attached; security review by an agent that did not author the code.

**The Slice 1 report must claim "the server cannot read vault contents" and must not claim "reveal is protected".** Different claims, different evidence.

---

## 15. ADR register (to be written on approval, not before)

0001 crypto suite and libraries · 0002 key hierarchy, envelope format, Merkle version digest, index/content split · 0003 authentication and unlock separation · 0004 device enrolment, DPoP, session model · 0005 public-key distribution, key log, key continuity · 0006 recovery model and quorum · 0007 group and sharing key model, rotation triggers · 0008 metadata classification and leakage budget · 0009 KMS second-wrap · 0010 audit integrity and checkpoint cadence · 0011 web-delivery trust and its limits · 0012 autofill/use-only scope resolution · 0013 permission conflict resolution and deny semantics · 0014 tenant isolation strategy · 0015 hosting, residency, backup and restore · 0016 portal origin separation.
