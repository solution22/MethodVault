/**
 * ABUSE CASES — skeletons with their assertions written out.
 *
 * AB-01 .. AB-09 are the nine required abuse cases from
 * docs/02-threat-model.md §48. AB-10 .. AB-12 are additions from the threats
 * added in docs/11-integrated-plan.md §119-128, each of which has a Slice 1
 * acceptance criterion and therefore needs a home.
 *
 * Every case is `it.todo` — the code under test does not exist. The assertions
 * are written out anyway, because the assertion is the specification: writing
 * "the audit failure rolls back the operation" before Backend implements the
 * audit path is how the rollback gets built rather than retrofitted.
 *
 * ===========================================================================
 * FORMAL ASK — FAULT-INJECTION SEAMS AND TEST HOOKS REQUIRED FROM BACKEND AND
 * FRONTEND
 *
 * The machine-readable version, with rationale and danger-if-shipped for each,
 * is in ./seams.ts. Summary, in the order they block work:
 *
 *   FROM BACKEND — fault injection (compile-time excluded; the `bundle-scan`
 *   CI gate already fails any production build containing `MV_FAULT_` or
 *   `__mvFaultInject`):
 *     1. FAULT_AUDIT_INSERT_FAIL            — audit append raises inside the
 *                                             operation's transaction     [AB-09, AC13]
 *     2. FAULT_AUDIT_CHECKPOINT_UNAVAILABLE — WORM checkpoint job fails    [AB-09]
 *     3. FAULT_KMS_UNAVAILABLE              — KMS wrap/unwrap fails        [AC22]
 *     4. FAULT_ENVELOPE_SUBSTITUTION        — operator-substituted
 *                                             ciphertext / key envelope /
 *                                             signing key / Merkle leaf    [AB-05, AC10, AC17]
 *     5. FAULT_STALE_VERSION_SERVE          — a valid OLDER signed version
 *                                             served as current            [AB-05, AC17]
 *     6. FAULT_KDF_PARAM_DOWNGRADE          — salt endpoint returns t=1,
 *                                             m=8MiB, or a zero salt       [AB-12, AC5]
 *     7. FAULT_IDP_COMPROMISE               — IdP stub minting a valid
 *                                             assertion for any user       [AB-10, AC21]
 *     8. FAULT_SSE_DROP                     — event stream never delivers  [AB-04]
 *
 *   FROM BACKEND — test hooks:
 *     9.  HOOK_SEED_WRITER            — implement SeedWriter in @mv/db
 *     10. HOOK_RESOLVER_ADAPTER       — export the real resolver for direct call
 *     11. HOOK_MV_APP_ROLE            — MV_TEST_APP_DATABASE_URL, least privilege
 *     12. HOOK_STRUCTURED_LOG_TO_FILE — debug logs to MV_SERVER_LOG_DIR
 *     13. HOOK_CLASS3_BYTE_COUNTER    — a stable wire format so class-3 bytes
 *                                       can be COUNTED, not inferred from a
 *                                       status code
 *     14. HOOK_CLOCK_INJECTION_SERVER — Clock injected at the composition root,
 *                                       never from a request header
 *     15. HOOK_QUERY_COUNTER          — per-request query count and shape, for
 *                                       404-vs-403 parity
 *     16. HOOK_CANARY_FIXTURE_MODE    — nothing normalises, truncates or
 *                                       re-encodes a CANARY-<uuid> value
 *
 *   FROM FRONTEND:
 *     17. HOOK_LOCK_STATE_ATTRIBUTE     — data-mv-crypto / data-mv-lock on <html>
 *     18. HOOK_MEMZERO_TELEMETRY        — worker reports buffers zeroised on lock
 *     19. HOOK_TWO_ORIGIN_DEV_SERVE     — app.localtest.me:4173 and
 *                                         portal.localtest.me:4174 (two ports on
 *                                         `localhost` share a cookie origin and
 *                                         would silently void every isolation
 *                                         assertion)
 *     20. HOOK_PROD_CSP_CONFIG_IN_REPO  — the production CSP as a committed file
 *     21. HOOK_BUILD_OUTPUT_PATHS       — stable apps/<app>/dist
 *
 * Nothing here asks for a way to read a secret, bypass authorisation, or export
 * key material. Each seam is the narrowest thing that makes a specific failure
 * path reachable.
 * ===========================================================================
 */

import { describe, it } from 'vitest';

// -----------------------------------------------------------------------------
// AB-01 — A Method employee attempts to access an unassigned client
// -----------------------------------------------------------------------------
describe('AB-01 a Method employee attempts to access an unassigned client', () => {
  it.todo(
    'a Method staffer with no membership in the client org gets 404 on every client resource',
    // scenario: 'managed-partner', subject: methodUnassigned
    //
    // ASSERT
    //  1. GET the client vault by id            -> 404 NOT_FOUND (never 403)
    //  2. GET the client vault's items          -> 404
    //  3. GET /access/effective for that vault  -> 404, and the response must not
    //     reveal that the vault exists by returning an empty capability set
    //  4. The client org does not appear in the staffer's org list
    //  5. Query count and query shape match the in-tenant not-found path
    //     (HOOK_QUERY_COUNTER)
    //  6. Crypto layer: the staffer holds no key_envelopes row for that vault, so
    //     even a leaked response would be undecryptable
    //
    // Matrix: AZ-010
  );

  it.todo(
    'being a member of the Method org confers no capability in any client org',
    // ASSERT: iterate every client org in the fixture; for each, the staffer's
    // effective mask is empty and the gate fails at step 1 (no membership), NOT
    // at step 4 (no matching grants). The distinction is visible in the
    // explanation trace and matters: "no grants" implies the org is reachable.
  );

  it.todo(
    'self-provisioning a managed_partner membership is refused — DECISION D7',
    // ASSERT
    //  1. POST a managed_partner membership for oneself -> 403
    //  2. The same INSERT executed directly as mv_app -> refused (mv_app must not
    //     hold INSERT on organisation_memberships for managed_partner, or a
    //     trigger must enforce two-person approval)
    //  3. A membership created through the approved path carries granted_by,
    //     engagement_ref and expires_at, all non-null
    //  4. The client org can see the row (AZ-013)
    //
    // NOTE FOR THE LEAD: D7 is recorded as approved with the recommended default
    // (two-person Method approval + client visibility + client-initiated removal).
    // Until ADR 0014 states the mechanism, this test cannot be written against a
    // specific control — only against the outcome. Cross-tenant isolation rests
    // entirely on this: if a Method admin can self-provision, the composite-FK
    // design protects nothing while every isolation test still passes.
  );
});

// -----------------------------------------------------------------------------
// AB-02 — A Client Owner attempts to access another client's organisation
// -----------------------------------------------------------------------------
describe('AB-02 a Client Owner attempts to access another client organisation', () => {
  it.todo(
    'the strongest preset in org A confers nothing in org B',
    // scenario: 'two-orgs', subject: ownerA (preset `owner`), target: vaultB
    //
    // ASSERT
    //  1. Every Slice 1 endpoint, called with an org-B resource id -> 404
    //  2. Enumerated over the whole endpoint set, not a sample — an unprotected
    //     route is found by enumeration, never by inspection
    //  3. Switching active_org_id to org B fails: no membership exists
    //  4. Matrix AZ-002
  );

  it.todo(
    'an org-B id smuggled into a request body is ignored, and the response is identical',
    // ASSERT: POST /vaults with organisationId = orgB produces a vault in org A.
    // The response must be byte-identical to the same request with orgA, or with
    // the field omitted — a different error for org B confirms org B exists.
    // Matrix AZ-003
  );

  it.todo(
    'a cross-org access_grants row cannot be inserted even with direct SQL',
    // ASSERT: the INSERT fails with a Postgres foreign-key violation (SQLSTATE
    // 23503), NOT an application validation error. Assert on the SQLSTATE.
    // If this passes because the application rejected it, the structural
    // property is absent and the next code path that forgets the check
    // reintroduces the bug.
    // Matrix AZ-006
  );
});

// -----------------------------------------------------------------------------
// AB-03 — A user adds themselves to a privileged group
// -----------------------------------------------------------------------------
describe('AB-03 a user adds themselves to a privileged group', () => {
  it.todo(
    'adding oneself to a group requires manage_access at the group\'s scope',
    // ASSERT: POST group membership for self -> 403 CAPABILITY_DENIED.
  );

  it.todo(
    'a group membership inserted directly via SQL yields no plaintext',
    // ASSERT
    //  1. Insert the row as mv_app (if permitted at all)
    //  2. The API may now authorise metadata reads — that is expected
    //  3. The user still holds NO HPKE-wrapped copy of the group private key, so
    //     they cannot unwrap the vault key and cannot decrypt anything
    //  4. Assert on the PLAINTEXT, not on the status code
    //
    // This is the group-scoped form of matrix AZ-015, and the same argument:
    // authorisation is not load-bearing for confidentiality. Distributing a
    // wrapped key requires a client that holds the group private key and
    // verifies the recipient's fingerprint against the org key log — a database
    // INSERT cannot forge that.
  );

  it.todo(
    'escalating one\'s own member_kind does not raise the ceiling',
    // ASSERT: even if the membership row's member_kind is changed to
    // method_staff by direct SQL, resolution applies the ceiling for the
    // requesting subject and transfer_ownership remains denied. Matrix AZ-012.
  );
});

// -----------------------------------------------------------------------------
// AB-04 — A removed contractor reuses an old session or cached key
// -----------------------------------------------------------------------------
describe('AB-04 a removed contractor reuses an old session or a cached key', () => {
  it.todo(
    'a session token survives removal by at most one request',
    // ASSERT
    //  1. Contractor authenticates, unlocks, holds a valid session
    //  2. Membership is removed
    //  3. The very next request -> 401/404. No grace period, no cache TTL
    //  4. MV-Access-Generation has bumped
    //  5. FAULT_SSE_DROP: with the event stream suppressed, enforcement is
    //     unchanged. The stream is a UX fast path, never the enforcement
    //     mechanism (plan §336)
  );

  it.todo(
    'a stolen session token without the device key is rejected on envelope endpoints',
    // ASSERT: replay the session cookie from a context holding no DPoP key.
    // Key-envelope and secret endpoints -> 401. This is the highest-severity
    // finding against the original backend proposal: without device binding, a
    // stolen cookie retrieves every wrapped key the user can reach.
    // AC20.
  );

  it.todo(
    'device removal invalidates server-side and wipes the local key',
    // ASSERT: after removal, (a) the server rejects proofs from that device,
    // (b) the client wipes the non-extractable key from IndexedDB, and (c) the
    // leak-scan storage sweeper finds no key material for it.
    // AC20.
  );

  it.todo(
    'HONEST LIMIT: a cached plaintext already on the contractor\'s disk is not recoverable',
    // This test asserts the LIMIT, not a control. Revocation blocks future
    // envelope retrieval and re-keys future ciphertext; it cannot unread what was
    // read. Plan §164: "Rewrapping is bookkeeping, not containment."
    //
    // ASSERT: removing a principal who ever held copy_secret, reveal_secret,
    // view_totp or export — OR who ever held a wrapped key — flags every affected
    // item as must-rotate. Items with a recorded exposure_event have NO waiver;
    // key-held-but-never-exposed items require a recorded approver (R11).
    //
    // ADR 0012 makes this the ONLY control: `Copy only` does not withhold the
    // secret, so rotation is not a fallback, it is the mechanism.
  );
});

// -----------------------------------------------------------------------------
// AB-05 — A server operator replaces ciphertext or key envelopes
//
// RESTATED AGAINST THE KEY-LOG DESIGN.
//
// docs/02 phrased this as tampering with stored ciphertext, for which AEAD is a
// complete answer. The plan's analysis found the version that AEAD does NOT
// answer: PUBLIC-KEY SUBSTITUTION (plan §120), rated the highest-severity
// previously-unaddressed gap. Sharing wraps a key to a recipient public key
// THE SERVER SUPPLIES. A malicious server inserts its own key and silently
// receives every future share — every envelope is perfectly valid, every tag
// verifies, and nothing is detectably wrong.
//
// The fix is not detection, it is KEY CONTINUITY: adding a public key requires
// a signature from an existing active key of the same user. Fingerprints and
// TOFU pinning detect after the fact; continuity prevents. These tests target
// continuity.
// -----------------------------------------------------------------------------
describe('AB-05 a server operator replaces ciphertext or key envelopes', () => {
  it.todo(
    'a new user public key without a signature from an existing active key is REJECTED',
    // ASSERT
    //  1. Append a public key to the org key log, unsigned -> rejected by the
    //     verifying client, and the key log head does not advance
    //  2. Signed by a REVOKED key of the same user -> rejected
    //  3. Signed by a valid key of a DIFFERENT user -> rejected
    //  4. Signed by an active key of the same user -> accepted
    //  5. The recovery exception requires two-person approval and is audited
    //
    // Key continuity is the actual fix. Without it, the org key log records the
    // substitution faithfully and nobody can tell it was one.
  );

  it.todo(
    'wrapping to a recipient whose fingerprint is not in the verified key log fails CLIENT-SIDE',
    // ASSERT: the sharing client refuses to wrap. The check must be client-side:
    // a server-side check is performed by the party we are defending against.
    // FAULT_ENVELOPE_SUBSTITUTION supplies the substituted key.
  );

  it.todo(
    'the append-only key log is client-verified and a rewrite is detected',
    // ASSERT
    //  1. The client verifies the log head on every launch (AC2)
    //  2. A removed entry -> hash-chain break detected
    //  3. A reordered entry -> detected
    //  4. A forked log (two different heads served to two devices) -> detected on
    //     the next cross-check
  );

  it.todo(
    'a version signed by a key absent from the org key log is rejected',
    // ASSERT: FAULT_ENVELOPE_SUBSTITUTION serves a version whose author_key_id
    // is not in the log. Rejected with a typed error; no partial content is
    // rendered. AC17.
  );

  it.todo(
    'a valid OLDER version served as current fails the audit-chain cross-check AND alerts',
    // ASSERT: FAULT_STALE_VERSION_SERVE. The signature verifies — that is the
    // point — so detection must come from cross-checking version_id against the
    // item's audit-chain entries under the latest signed checkpoint. Assert both
    // the detection and the alert; silent detection is not a control. AC17.
  );

  it.todo(
    'a WITHHELD class-3 field verifies via its Merkle leaf hash, and a REMOVED field is detected',
    // ASSERT — adjudication L1, the integration defect found in cross-review:
    //  1. A reader without reveal_secret receives the class-1/2 envelopes plus
    //     the HASHES of the withheld class-3 leaves, and verifies the version
    //     signature successfully
    //  2. A field envelope REMOVED entirely (not withheld — removed) changes the
    //     Merkle root and is detected
    //  3. A withheld leaf whose supplied hash is wrong is detected
    //
    // A flat SHA-256 over every envelope, as originally specified, cannot do any
    // of this: a restricted reader never receives the class-3 envelopes and so
    // cannot compute the digest at all. Withholding and signature verification
    // would cancel out. This test is the regression test for that adjudication.
  );

  it.todo(
    'an envelope from item X submitted for item Y is rejected, and stored ciphertext is unchanged',
    // ASSERT: AAD binds object_id, so decryption fails. Then assert the stored
    // ciphertext is BYTE-IDENTICAL afterwards — a failed write that partially
    // applied is its own vulnerability. AC10.
  );

  it.todo(
    'HONEST LIMIT: none of this defends against a compromised deployment serving modified JS',
    // Not a control test. An assertion about what the report may claim.
    //
    // Every control above runs in JavaScript the server ships. An attacker who
    // controls the deployment removes the continuity check, and no test in this
    // file can detect that from inside the browser. Plan §115: this is the TOP
    // risk in the register and is unmitigable in a web application. The Slice 1
    // report must not present key continuity as defence against a compromised
    // Method Vault deployment. See ADR 0011, decision D2.
  );
});

// -----------------------------------------------------------------------------
// AB-06 — An attacker submits malformed or replayed encrypted payloads
// -----------------------------------------------------------------------------
describe('AB-06 an attacker submits malformed or replayed encrypted payloads', () => {
  it.todo(
    'unknown format_version and non-allowlisted suite_id are rejected BEFORE any key material is touched',
    // ASSERT: rejection happens at parse time. Instrument the key-loading path
    // and assert it was never entered — "rejected" and "rejected before touching
    // keys" are different claims and AC11 asks for the second one.
    // Never pass an unknown value through. AC11.
  );

  it.todo('a non-zero `reserved` byte is rejected', /* AC9 */);

  it.todo(
    'every negative crypto case fails with a typed error, no partial plaintext, and no key bytes in the message',
    // Cases: flipped tag bit; mutated nonce; truncated ciphertext; each AAD field
    // mutated INDIVIDUALLY (aad_version, suite_id, field_class, org_id, scope_id,
    // object_id, version_id, key_id, field_id); wrong recipient; wrong vault;
    // downgraded suite; prototype-pollution `algorithm` strings.
    //
    // ASSERT for each: (a) a typed error, (b) zero plaintext bytes returned, and
    // (c) the error message contains no ciphertext and no key material. (c) is
    // the one that gets forgotten — error messages end up in logs and in the
    // error reporter. AC9.
  );

  it.todo(
    'a replayed older version_id is rejected and the stored ciphertext is byte-identical afterwards',
    // AC10. UNIQUE(item_id, version_id) doubles as the idempotency key.
  );

  it.todo(
    'a repeated (key_id, nonce) is rejected — the CSPRNG-failure tripwire',
    // FAULT_CSPRNG_REPEAT. The constraint is NOT collision defence: 192-bit
    // nonces make collisions moot. It exists because a broken WASM randombytes
    // is silent and catastrophic, and this is the only thing that would notice.
    // Assert the rejection AND the alert.
  );

  it.todo(
    'oversized envelopes are rejected at the documented per-class caps',
    // 64 KiB + 16 for classes 2/3/4; 4 KiB for class 1; 1 MiB aggregate per item;
    // 4 KiB for HPKE wrapped-key blobs; max 64 field envelopes per version.
    // Assert the rejection happens before the body is buffered in full.
  );

  it.todo(
    'exactly one class-1/2 index envelope must be present',
    // Zero or two -> ENVELOPE_REJECTED.
  );
});

// -----------------------------------------------------------------------------
// AB-07 — One approver attempts to bypass a two-person workflow
// -----------------------------------------------------------------------------
describe('AB-07 one approver attempts to bypass a two-person workflow', () => {
  it.todo('the requester cannot approve their own request', /* AZ-044 */);
  it.todo('two approvals from the same user do not satisfy the rule — count DISTINCT approvers', /* AZ-045 */);
  it.todo(
    'two peer approvers at the same scope are insufficient; one must derive `approve` from a strictly higher scope',
    // AZ-046. Approval must be an escalation, not a peer swap. Without this, two
    // colleagues with identical grants approve each other indefinitely.
  );
  it.todo(
    'an access_request cannot be modified after creation; approval binds approved_request_hash',
    // AZ-047. Withdraw + create is the only path. Assert that an approval whose
    // approved_request_hash does not match the request is refused AT GRANT TIME,
    // not merely at approval time — the TOCTOU window is between the two.
  );
  it.todo(
    'concurrent approvals do not produce a double-grant',
    // Two approvals arriving simultaneously must yield exactly one grant. The
    // sequential test never finds this.
  );
});

// -----------------------------------------------------------------------------
// AB-08 — A user exports or reveals many credentials quickly
// -----------------------------------------------------------------------------
describe('AB-08 a user exports or reveals many credentials quickly', () => {
  it.todo(
    'a tier-1 elevated session enforces its server-side reveal budget',
    // ASSERT: ~25 reveals inside one 5-minute elevation, then 401. The budget is
    // server-side; the client holds no "I am elevated" flag.
  );
  it.todo(
    'a bulk operation over 25 items requires a tier-2 single-use token',
    // Bound to action + resource + request fingerprint, 120s TTL, consumed
    // atomically. AZ-042, AZ-043.
  );
  it.todo(
    'every reveal, copy, export and TOTP view writes an exposure_event synchronously, in the operation transaction',
    // ASSERT: roll the operation back and the event rolls back with it; the event
    // cannot be written without the operation, and the operation cannot succeed
    // without the event. Plan §298 — the most security-relevant event in the
    // product must not be the one that silently drops.
  );
  it.todo(
    'volume triggers an alert, and the alert body names no vault and no item',
    // Threat §125: an alert naming an item or vault leaks exactly the metadata we
    // paid an index key to encrypt. Assert the notification payload against an
    // allowlist.
  );
  it.todo(
    'reveal-class rate limits are layered per IP, per user and per org',
    // Assert each limit independently; a per-user limit alone is defeated by an
    // attacker holding two sessions.
  );
});

// -----------------------------------------------------------------------------
// AB-09 — The audit pipeline fails while privileged changes continue
//
// RESTATED AGAINST THE SAME-TRANSACTION AUDIT WRITE.
//
// docs/02 framed audit as a pipeline that could fail independently, mitigated by
// "monitoring of pipeline failure". Monitoring is detection after the fact, and
// it detects only the failures that are noisy.
//
// The plan replaces that with a structural property (§296): privileged mutations
// write audit IN THE SAME TRANSACTION, via a SECURITY DEFINER function owned by
// a role `mv_app` cannot SET ROLE to, and `mv_app` holds NO INSERT/UPDATE/DELETE
// on audit_events. So the audit write cannot fail independently — if it fails,
// the operation fails. "Fail-closed is structural, not a runtime check."
//
// These tests assert the structure, not the monitoring.
// -----------------------------------------------------------------------------
describe('AB-09 the audit pipeline fails while privileged changes continue', () => {
  it.todo(
    'a fault-injected audit failure ROLLS BACK the privileged operation',
    // FAULT_AUDIT_INSERT_FAIL. AC13.
    //
    // ASSERT, for each of: grant creation, key-envelope creation, item-version
    // creation, membership creation, device enrolment —
    //  1. The audit append raises inside the transaction
    //  2. The operation returns an error (AUDIT_UNAVAILABLE 503)
    //  3. The mutation is ABSENT from the database afterwards
    //  4. No partial state: no orphaned key envelope, no half-written version
    //
    // This is the difference between "we log privileged changes" and "a
    // privileged change that was not logged did not happen".
  );

  it.todo(
    '`mv_app` holds no INSERT, UPDATE or DELETE on audit_events',
    // ASSERT from information_schema.role_table_grants, as mv_app, not as the
    // owner. Also assert mv_app cannot SET ROLE to the definer function's owner —
    // otherwise the privilege separation is decorative. AC13.
  );

  it.todo(
    'the SECURITY DEFINER function pins search_path',
    // ASSERT: `SET search_path = pg_catalog, public` on the function definition.
    // A definer function with a mutable search_path is a privilege-escalation
    // primitive: the caller creates a shadowing object in a schema earlier on the
    // path and the function executes it with the owner's rights. AC13.
  );

  it.todo(
    'the caller cannot choose seq, prev_hash or created_at',
    // ASSERT: passing them is ignored or rejected. If the caller controls seq, the
    // chain is forgeable by the application role.
  );

  it.todo(
    'the audit chain verifies from genesis, and a mutated event fails verification',
    // ASSERT: (a) full-chain verification passes; (b) mutating any single event's
    // payload breaks verification at that link; (c) the digest input is
    // domain-separated and includes org_id, so a chain cannot be grafted between
    // orgs — assert by attempting the graft. AC13.
  );

  it.todo(
    'audit payloads validate against an additionalProperties:false allowlist and contain no canary',
    // ASSERT: seed with canary secrets, perform every Slice 1 privileged action,
    // then scan every audit_events payload with the leak-scan matcher. Zero hits.
    // The allowlist is the control; the canary scan is the check that the
    // allowlist is actually applied. AC13, AC7.
  );

  it.todo(
    'signed WORM checkpoints are written every 15 minutes or 500 events',
    // ASSERT with the injected clock: advance 15 minutes -> a checkpoint exists;
    // write 500 events in under 15 minutes -> a checkpoint exists. Cadence IS the
    // tamper window against a superuser who can recompute a chain, so the cadence
    // is the assertion.
  );

  it.todo(
    'the checkpoint signing key is unusable by the API role',
    // ASSERT: the API role cannot sign a checkpoint. If it can, a compromised API
    // can recompute the chain AND re-sign the checkpoints, and the whole
    // tamper-evidence argument collapses.
  );

  it.todo(
    'FAULT_AUDIT_CHECKPOINT_UNAVAILABLE surfaces rather than degrading silently',
    // ASSERT: checkpointing failure is visible (AUDIT_UNAVAILABLE / alert), and
    // the chain remains verifiable once it resumes.
  );
});

// -----------------------------------------------------------------------------
// AB-10 — A compromised identity provider (plan §84, AC21)
// -----------------------------------------------------------------------------
describe('AB-10 a fully compromised identity provider', () => {
  it.todo(
    'a valid session minted by a compromised IdP yields ZERO plaintext',
    // FAULT_IDP_COMPROMISE. AC21.
    //
    // ASSERT
    //  1. The attacker obtains an authenticated session for a target user
    //  2. They can read plaintext-operational metadata — expected, and it must be
    //     stated in the report rather than glossed
    //  3. They cannot derive the userKEK: it needs the master password, and no
    //     password-derived value reaches the server
    //  4. They cannot unwrap any vault key
    //  5. Envelope endpoints reject them: no enrolled device, so no DPoP proof
    //  6. Enrolling a new device requires master-password unlock
    //
    // This is what "authentication and vault decryption are separate systems"
    // buys, and it is why outsourcing identity is safe here. It is also a Slice 1
    // acceptance criterion precisely because it is the claim most likely to be
    // asserted without evidence.
  );

  it.todo(
    'the pre-auth salt endpoint does not enumerate users',
    // ASSERT: an unknown email returns a deterministic per-email HMAC fake salt
    // with an IDENTICAL response shape and identical timing characteristics. Note
    // that timing equality is not claimed as a guarantee (plan §330) — assert the
    // shape and the determinism; report timing as a measurement.
  );
});

// -----------------------------------------------------------------------------
// AB-11 — Public-key substitution (plan §120)
// -----------------------------------------------------------------------------
describe('AB-11 public-key substitution by the server', () => {
  it.todo(
    'a key-change alert fires and names no vault or item',
    // ASSERT: a new key in the org key log alerts every affected user; the
    // notification body contains no vault name and no item name (threat §125).
  );
  it.todo(
    'the recovery exception to key continuity requires two-person approval and is audited',
    // The one legitimate way to add a key without a signature from an existing
    // one. It must be the narrow, loud path — otherwise it is the bypass.
  );
});

// -----------------------------------------------------------------------------
// AB-12 — KDF parameter / salt downgrade (plan §122, AC5)
// -----------------------------------------------------------------------------
describe('AB-12 KDF parameter or salt downgrade', () => {
  it.todo(
    'the client refuses to unlock when served t=1 or m=8MiB',
    // FAULT_KDF_PARAM_DOWNGRADE. AC5.
    // ASSERT: the client enforces its hard floor (m >= 32 MiB, t >= 2) and
    // refuses. It must refuse, not warn — a warning is dismissed.
  );
  it.todo('the client refuses to unlock on an all-zero salt', /* AC5 */);
  it.todo('the client refuses a salt already seen for a different user');
  it.todo(
    'Argon2 parameters are bound into the derivation transcript',
    // ASSERT: deriving with the same password and salt under different parameters
    // yields a different KEK, so a parameter swap cannot be silent.
  );
  it.todo(
    'HONEST LIMIT: the floor defends against DB tampering, not against modified JS',
    // A server shipping modified JavaScript removes the floor. Plan §122 says so
    // explicitly. The report must not claim otherwise.
  );
});
