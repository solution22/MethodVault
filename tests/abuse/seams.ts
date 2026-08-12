/**
 * FAULT-INJECTION SEAMS AND TEST HOOKS — a formal ask of Backend and Frontend.
 *
 * This file is the contract. It is data, not prose, so that the ask can be
 * diffed, reviewed, and closed one line at a time — and so that a seam nobody
 * built shows up as an unimplemented entry rather than as a test that quietly
 * never ran.
 *
 * ---------------------------------------------------------------------------
 * WHY THESE ARE REQUIRED, NOT NICE TO HAVE
 *
 * docs/11-integrated-plan.md §362 lists "fault-injection seams (audit-insert
 * failure, KMS unavailable, envelope substitution) behind a build flag with a
 * CI check it is off in production" as infrastructure that must exist from the
 * first commit.
 *
 * The reason is specific to this product. Several of its most important
 * security properties are properties of the FAILURE path:
 *
 *   * "A fault-injected audit failure rolls back the privileged operation"
 *     (AC13). You cannot assert this without being able to make the audit
 *     insert fail. Untested, the product's fail-closed audit guarantee is a
 *     code-reading exercise, and the first time it matters is during an
 *     incident.
 *   * "A valid session minted by a fully compromised IdP yields zero plaintext"
 *     (AC21). This requires an IdP you can compromise.
 *   * "A stubbed server returning t=1, m=8MiB or a zero salt causes the client
 *     to refuse to unlock" (AC5). This requires a server that will lie.
 *   * "A re-signed envelope from a non-authorised key is rejected" (AC17). This
 *     requires the ability to substitute ciphertext as an operator would.
 *
 * None of these can be reached from the outside. They are the specific, narrow
 * places where a test must be able to make the system misbehave.
 *
 * ---------------------------------------------------------------------------
 * THE SAFETY REQUIREMENT THAT COMES WITH THEM
 *
 * Every seam here is a deliberate weakness. `FAULT_AUDIT_INSERT_FAIL` in
 * production is an attacker performing privileged operations unrecorded.
 * `FAULT_IDP_COMPROMISE` is an authentication bypass. So each seam must be:
 *
 *   1. **Compile-time excluded**, not runtime-guarded. `if (process.env.X)` is
 *      not exclusion — the code is in the bundle and the environment is
 *      mutable. Use a build-time constant the bundler can eliminate.
 *   2. **Asserted absent from the production build.** The pattern
 *      `MV_FAULT_|__mvFaultInject` is already in
 *      tests/fixtures/clock-seam.build-assertion.ts and runs as CI gate
 *      `bundle-scan` on every PR.
 *   3. **Scoped to one operation**, never a global mode. A seam that turns
 *      audit off for a process is far more dangerous than one that fails a
 *      single named insert.
 */

export type SeamOwner = 'backend' | 'frontend' | 'security' | 'devsecops';
export type SeamKind = 'fault-injection' | 'test-hook' | 'environment';

export interface Seam {
  readonly id: string;
  readonly kind: SeamKind;
  readonly owner: SeamOwner;
  readonly title: string;
  /** What the test needs to be able to make happen. */
  readonly behaviour: string;
  /** Suggested activation mechanism. Backend/Frontend may propose better. */
  readonly mechanism: string;
  /** Abuse cases and acceptance criteria that cannot be tested without it. */
  readonly blocks: readonly string[];
  /** What goes wrong if this ships enabled. Drives the exclusion requirement. */
  readonly dangerIfShipped: string;
  readonly status: 'requested' | 'agreed' | 'implemented';
}

export const SEAMS: readonly Seam[] = [
  // -------------------------------------------------------------------------
  // Fault injection
  // -------------------------------------------------------------------------
  {
    id: 'FAULT_AUDIT_INSERT_FAIL',
    kind: 'fault-injection',
    owner: 'backend',
    title: 'Make the audit insert fail inside the operation transaction',
    behaviour:
      'For ONE named operation, the SECURITY DEFINER audit-append call raises an exception ' +
      'while the surrounding transaction is still open. The test then asserts the privileged ' +
      'operation rolled back completely — no grant row, no key envelope, no item version.',
    mechanism:
      'A per-request header or a scoped test-only override consumed by the audit module, ' +
      'compiled out of production. NOT a global flag: a process-wide "audit off" mode is far ' +
      'more dangerous than a single failed insert.',
    blocks: ['AB-09', 'AC13'],
    dangerIfShipped:
      'An attacker who can trigger it performs privileged operations that leave no audit trail — ' +
      'which is precisely the abuse case this seam exists to prove is impossible.',
    status: 'requested',
  },
  {
    id: 'FAULT_AUDIT_CHECKPOINT_UNAVAILABLE',
    kind: 'fault-injection',
    owner: 'backend',
    title: 'Make the signed WORM checkpoint job fail',
    behaviour:
      'The 15-minute Merkle-root checkpoint to S3 Object Lock fails or hangs. The test asserts ' +
      'the system surfaces AUDIT_UNAVAILABLE (503) rather than continuing silently, and that ' +
      'the chain remains verifiable once checkpointing resumes.',
    mechanism: 'Test-only failure injection in the checkpoint job\'s storage client.',
    blocks: ['AB-09'],
    dangerIfShipped:
      'Checkpoint cadence IS the tamper window against a superuser who can recompute a chain ' +
      '(plan §296). Suppressing checkpoints silently widens that window indefinitely.',
    status: 'requested',
  },
  {
    id: 'FAULT_KMS_UNAVAILABLE',
    kind: 'fault-injection',
    owner: 'backend',
    title: 'Make KMS GenerateDataKey / Decrypt fail',
    behaviour:
      'The KMS second-wrap becomes unavailable. The test asserts the system fails CLOSED — no ' +
      'unwrapped material is returned, no fallback to storing unwrapped bytes, and the error is ' +
      'typed and carries no key material.',
    mechanism: 'Injectable KMS client with a test-only failing implementation.',
    blocks: ['AC22'],
    dangerIfShipped:
      'Forcing KMS failure could induce a fallback path that stores password-derived artefacts ' +
      'unwrapped — defeating the entire defence against DB-only compromise (plan §5.5).',
    status: 'requested',
  },
  {
    id: 'FAULT_ENVELOPE_SUBSTITUTION',
    kind: 'fault-injection',
    owner: 'backend',
    title: 'Substitute ciphertext or a key envelope on read, as a malicious operator would',
    behaviour:
      'Return, for a named item, (a) a class-3 envelope from a different item, (b) an envelope ' +
      'wrapped to a public key not in the sender\'s key-log entry, (c) a version signed by a key ' +
      'absent from the org key log, or (d) a Merkle leaf hash that does not match the withheld ' +
      'field. The client must reject each with a typed error and must not display partial content.',
    mechanism:
      'A read-path interceptor active only for a nominated item id, compiled out of production.',
    blocks: ['AB-05', 'AC10', 'AC17'],
    dangerIfShipped:
      'This is literally the malicious-operator capability. In production it would let the ' +
      'server feed chosen ciphertext to a client.',
    status: 'requested',
  },
  {
    id: 'FAULT_STALE_VERSION_SERVE',
    kind: 'fault-injection',
    owner: 'backend',
    title: 'Serve a valid, correctly-signed OLDER version as the current one',
    behaviour:
      'Rollback attack. The version is legitimately signed, so signature verification passes; ' +
      'detection must come from cross-checking version_id against the item\'s audit-chain entries ' +
      'under the latest signed checkpoint. The test asserts the mismatch is detected AND alerts.',
    mechanism: 'Read-path interceptor for a nominated item id.',
    blocks: ['AB-05', 'AC17'],
    dangerIfShipped:
      'A rotated-away credential could be silently re-served as current, sending a user to ' +
      'authenticate with a password the attacker knows.',
    status: 'requested',
  },
  {
    id: 'FAULT_KDF_PARAM_DOWNGRADE',
    kind: 'fault-injection',
    owner: 'backend',
    title: 'Serve weakened Argon2id parameters or a zero salt from the pre-auth salt endpoint',
    behaviour:
      'Return t=1, m=8 MiB, or an all-zero salt, or a salt reused across two users. The client ' +
      'must refuse to unlock and must say why, rather than deriving a weak KEK and proceeding.',
    mechanism: 'Test-only response override on the salt endpoint.',
    blocks: ['AB-12', 'AC5'],
    dangerIfShipped:
      'Every user\'s KEK becomes brute-forceable. Note the honest limit already recorded in the ' +
      'plan: the client-side floor defends against DB tampering, NOT against a server shipping ' +
      'modified JS that removes the floor.',
    status: 'requested',
  },
  {
    id: 'FAULT_IDP_COMPROMISE',
    kind: 'fault-injection',
    owner: 'backend',
    title: 'An IdP stub that mints a valid identity assertion for any user',
    behaviour:
      'A fully compromised identity provider issues a valid token for a target user. The test ' +
      'asserts the attacker obtains an authenticated session and ZERO plaintext: no wrapped key ' +
      'for any vault the device is not enrolled for, and no ability to derive the userKEK.',
    mechanism:
      'A test IdP the API federates with in the test environment only, with an obviously fake ' +
      'issuer that production configuration cannot accept.',
    blocks: ['AB-10', 'AC21'],
    dangerIfShipped: 'Complete authentication bypass.',
    status: 'requested',
  },
  {
    id: 'FAULT_CSPRNG_REPEAT',
    kind: 'fault-injection',
    owner: 'security',
    title: 'Force a nonce repeat to prove the (key_id, nonce) uniqueness tripwire fires',
    behaviour:
      'Submit two envelopes with the same key_id and nonce. The server must reject the second ' +
      'with ENVELOPE_REJECTED and raise an alert.',
    mechanism: 'Crafted request payload — no production code change needed.',
    blocks: ['AB-06'],
    dangerIfShipped:
      'n/a — this one is exercisable from outside. Listed because the constraint is kept as a ' +
      'CSPRNG-FAILURE TRIPWIRE, not for collision defence (192-bit nonces make collisions moot), ' +
      'and a tripwire nobody tests is a tripwire nobody knows is disconnected.',
    status: 'requested',
  },
  {
    id: 'FAULT_SSE_DROP',
    kind: 'fault-injection',
    owner: 'backend',
    title: 'Drop the event stream',
    behaviour:
      'session.revoked / grant.changed / device.removed are never delivered. The test asserts ' +
      'enforcement still happens on the next request via MV-Access-Generation, proving the ' +
      'stream is a UX fast path and not the enforcement mechanism.',
    mechanism: 'Test-only suppression of SSE publication.',
    blocks: ['AB-04'],
    dangerIfShipped:
      'Low direct danger; the point is to prove the product does not depend on it. Plan §336: ' +
      '"neither is enforcement".',
    status: 'requested',
  },

  // -------------------------------------------------------------------------
  // Test hooks — not faults, but without them whole surfaces are untestable
  // -------------------------------------------------------------------------
  {
    id: 'HOOK_SEED_WRITER',
    kind: 'test-hook',
    owner: 'backend',
    title: 'Implement tests/fixtures/seed.ts `SeedWriter` in packages/db',
    behaviour:
      'Insert pre-resolved fixture rows with ids, timestamps and expiries ALREADY ASSIGNED. The ' +
      'writer must not generate ids or timestamps; the determinism is the point, and a ' +
      'DEFAULT now() on an expiry column is already a schema-conformance failure (plan §275).',
    mechanism: 'A test-only export from @mv/db.',
    blocks: ['every authorisation-matrix row at API level', 'every abuse case'],
    dangerIfShipped: 'A seeding path that can create arbitrary memberships is a privilege-escalation API.',
    status: 'requested',
  },
  {
    id: 'HOOK_RESOLVER_ADAPTER',
    kind: 'test-hook',
    owner: 'backend',
    title: 'Export the permission resolver for direct invocation',
    behaviour:
      'The SAME function the API uses to authorise writes, callable in-process with an injected ' +
      'clock. Not a re-implementation and not a wrapper that pre-filters inputs.',
    mechanism: '@mv/policy/engine export plus an injectable Clock parameter.',
    blocks: ['AZ-001..AZ-055 unit layer'],
    dangerIfShipped: 'n/a — server-side only, and already excluded from client bundles.',
    status: 'requested',
  },
  {
    id: 'HOOK_MV_APP_ROLE',
    kind: 'test-hook',
    owner: 'backend',
    title: 'A least-privilege `mv_app` connection string, distinct from the migration role',
    behaviour:
      'Tests must connect AS mv_app to assert that it holds no INSERT/UPDATE/DELETE on ' +
      'audit_events, that RLS returns zero cross-org rows, and that an unset app.org_id errors. ' +
      'Running those assertions as the owner proves nothing.',
    mechanism: 'MV_TEST_APP_DATABASE_URL, created by the migrations themselves.',
    blocks: ['AZ-006', 'AZ-007', 'AZ-008', 'AB-03', 'AC13', 'AC14'],
    dangerIfShipped: 'n/a — this is the production role.',
    status: 'requested',
  },
  {
    id: 'HOOK_STRUCTURED_LOG_TO_FILE',
    kind: 'test-hook',
    owner: 'backend',
    title: 'Write structured logs to MV_SERVER_LOG_DIR at debug level under test',
    behaviour:
      'The leak-scan server-log scanner can only scan files. Debug level specifically: a logger ' +
      'that redacts at info and dumps bodies at debug leaks the moment somebody raises the level ' +
      'during an incident.',
    mechanism: 'MV_SERVER_LOG_DIR + MV_LOG_LEVEL=debug, already set by the Playwright webServer config.',
    blocks: ['AC7'],
    dangerIfShipped: 'n/a — production logs to the platform sink.',
    status: 'requested',
  },
  {
    id: 'HOOK_CLASS3_BYTE_COUNTER',
    kind: 'test-hook',
    owner: 'backend',
    title: 'A way to count class-3 envelope bytes in a response',
    behaviour:
      'AC18 demands "zero class-3 bytes over the wire across an entire session". That is a byte ' +
      'count, not a status code. The test needs either a response marker identifying class-3 ' +
      'envelope fields, or a documented wire shape stable enough to count from outside.',
    mechanism:
      'Preferably the latter: a stable envelope wire format the test can parse, so the assertion ' +
      'does not depend on a hook that could itself be wrong.',
    blocks: ['AZ-030', 'AZ-031', 'AZ-035', 'AZ-037', 'AC18'],
    dangerIfShipped: 'n/a if implemented as a stable wire format rather than a hook.',
    status: 'requested',
  },
  {
    id: 'HOOK_CLOCK_INJECTION_SERVER',
    kind: 'test-hook',
    owner: 'backend',
    title: 'Accept an injected Clock in the API composition root',
    behaviour:
      'Server-side expiry (grants, memberships, elevated sessions, step-up tokens, DPoP ' +
      'freshness) must be testable at T+1s without waiting. The clock is injected at ' +
      'composition, never read from a request header — a header would be a production-reachable ' +
      'time override.',
    mechanism: 'Constructor injection in the test harness only.',
    blocks: ['AZ-014', 'AZ-025..AZ-029', 'AZ-041', 'AC23'],
    dangerIfShipped:
      'If implemented as a request header, an attacker sets the clock backwards and un-expires ' +
      'a revoked grant or a consumed step-up token.',
    status: 'requested',
  },
  {
    id: 'HOOK_QUERY_COUNTER',
    kind: 'test-hook',
    owner: 'backend',
    title: 'Expose per-request query count and shape in the test harness',
    behaviour:
      'Plan §330 requires query-count and query-shape parity between the not-found and no-access ' +
      'paths. Timing parity is explicitly NOT claimed and is a warning gate; query parity is the ' +
      'part that is actually assertable, so it must be observable.',
    mechanism: 'A test-only query recorder on the Drizzle client.',
    blocks: ['AZ-002', 'AZ-004'],
    dangerIfShipped: 'n/a.',
    status: 'requested',
  },
  {
    id: 'HOOK_LOCK_STATE_ATTRIBUTE',
    kind: 'test-hook',
    owner: 'frontend',
    title: 'A non-secret DOM attribute reflecting crypto-worker and lock state',
    behaviour:
      'E2E tests need deterministic waits for "worker ready", "unlocked", "locked", "re-masked". ' +
      'Polling for a rendered secret is both flaky and exactly the thing the suite must not do.',
    mechanism:
      'data-mv-crypto="ready|initialising" and data-mv-lock="locked|unlocked" on <html>. Both ' +
      'carry no secret material, so they may ship.',
    blocks: ['AC12', 'AC27', 'AC29', 'every E2E spec'],
    dangerIfShipped: 'None — they carry no secret and reveal nothing an observer cannot see.',
    status: 'requested',
  },
  {
    id: 'HOOK_MEMZERO_TELEMETRY',
    kind: 'test-hook',
    owner: 'frontend',
    title: 'The crypto worker reports buffers zeroised on lock',
    behaviour:
      'AC12 requires "key buffers sodium_memzero\'d before terminate". From outside the worker ' +
      'that is unobservable. A normal (non-test-only) message on lock — {type:"locked", ' +
      'buffersZeroised:n} — makes it assertable.',
    mechanism:
      'A regular worker message, not a test hook, so it exists in production and cannot drift ' +
      'from the code path being asserted.',
    blocks: ['AC12'],
    dangerIfShipped: 'None — a count, not content.',
    status: 'requested',
  },
  {
    id: 'HOOK_TWO_ORIGIN_DEV_SERVE',
    kind: 'test-hook',
    owner: 'frontend',
    title: 'Serve the staff and portal apps on two genuinely different hosts locally and in CI',
    behaviour:
      'app.localtest.me:4173 and portal.localtest.me:4174 (localtest.me resolves to 127.0.0.1 ' +
      'with no hosts-file edit). Two ports on `localhost` share an origin for cookie purposes, ' +
      'which would silently invalidate every host-scoped-cookie assertion.',
    mechanism: 'vite preview host configuration; already assumed by tests/e2e/playwright.config.ts.',
    blocks: ['AC27', 'two-origin E2E fixture'],
    dangerIfShipped: 'n/a.',
    status: 'requested',
  },
  {
    id: 'HOOK_PROD_CSP_CONFIG_IN_REPO',
    kind: 'test-hook',
    owner: 'frontend',
    title: 'Commit the production CSP and security headers as a file the test can read',
    behaviour:
      'AC27 requires CSP and Trusted Types asserted against the PRODUCTION build. If the CSP is ' +
      'configured in a CDN console, CI cannot see it and the assertion is against a dev header ' +
      'instead — "pure false confidence" (plan §362).',
    mechanism: 'A committed static-host config that both `vite preview` and production consume.',
    blocks: ['AC27'],
    dangerIfShipped: 'n/a — this is the production configuration.',
    status: 'requested',
  },
  {
    id: 'HOOK_BUILD_OUTPUT_PATHS',
    kind: 'test-hook',
    owner: 'frontend',
    title: 'Stable production build output paths',
    behaviour:
      'tests/fixtures/clock-seam.build-assertion.ts scans apps/*/dist. A moved output path makes ' +
      'the scan find nothing; the scanner treats a missing target as a FAILURE for that reason, ' +
      'so the paths need to be stable or declared.',
    mechanism: 'apps/method-web/dist, apps/portal/dist, apps/api/dist — or tell QA otherwise.',
    blocks: ['AC23', 'AC27', 'bundle-scan gate'],
    dangerIfShipped: 'n/a.',
    status: 'requested',
  },
  {
    id: 'HOOK_CANARY_FIXTURE_MODE',
    kind: 'test-hook',
    owner: 'backend',
    title: 'Honour canary fixtures end to end',
    behaviour:
      'When seeded with CANARY-<uuid> secret values, nothing in the stack may normalise, ' +
      'truncate, hash or re-encode them in a way that defeats the scanners. Canaries are 43 ' +
      'characters and must survive as-is through encryption, storage and retrieval.',
    mechanism: 'No code change expected; flagged so it is not broken by a later validation rule.',
    blocks: ['AC7', 'every leak scan'],
    dangerIfShipped: 'n/a.',
    status: 'requested',
  },
];

export function seamsFor(owner: SeamOwner): readonly Seam[] {
  return SEAMS.filter((s) => s.owner === owner);
}

export function seamsBlocking(id: string): readonly Seam[] {
  return SEAMS.filter((s) => s.blocks.some((b) => b.includes(id)));
}

export function unimplementedSeams(): readonly Seam[] {
  return SEAMS.filter((s) => s.status !== 'implemented');
}

/** Markdown for the slice report and for handing to the other roles. */
export function toMarkdown(seams: readonly Seam[] = SEAMS): string {
  const lines = ['| id | owner | kind | blocks | status |', '|---|---|---|---|---|'];
  for (const s of seams) {
    lines.push(`| \`${s.id}\` | ${s.owner} | ${s.kind} | ${s.blocks.join(', ')} | ${s.status} |`);
  }
  return lines.join('\n');
}
