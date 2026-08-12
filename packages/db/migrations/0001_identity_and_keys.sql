-- ============================================================================
-- 0001 — bootstrap, identity and user/organisation key material
--
-- Establishes: extensions, the four roles, the org-context tripwire function,
-- the identity spine (organisations, users, memberships, devices, sessions),
-- per-organisation account keypairs, the organisation directory and recovery
-- keys, and groups.
--
-- Invariants applied from this migration onward, without exception:
--   * every tenant table carries `org_id uuid NOT NULL` and `UNIQUE (id, org_id)`;
--   * every child references its parent by the COMPOSITE pair, so a
--     cross-organisation reference is not representable — Postgres rejects it
--     regardless of application bugs;
--   * RLS is enabled AND forced on the table that declares it, in the same
--     migration that declares it, so there is never a window where a table
--     exists without a policy;
--   * NO column has a `DEFAULT now()`. Timestamps are supplied by the
--     application through its injectable clock port. A database default would
--     silently bypass that clock and quietly defeat every expiry test.
--
-- Only `users` and `organisation_memberships` may be referenced across an
-- organisation boundary (plan §7). Everything else is composite.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------- extensions
-- pgcrypto: digest() for the audit hash chain. No key material is derived here.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- --------------------------------------------------------------------- roles
-- mv_owner        owns schema objects; NOLOGIN.
-- mv_migrator     applies migrations; member of mv_owner and mv_audit_writer.
-- mv_app          the API runtime. No BYPASSRLS. No DML on the audit tables.
-- mv_audit_writer owns the SECURITY DEFINER audit functions. mv_app is NEVER
--                 granted membership, so `SET ROLE mv_audit_writer` fails.
DO $bootstrap$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mv_owner') THEN
    CREATE ROLE mv_owner NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mv_audit_writer') THEN
    CREATE ROLE mv_audit_writer NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mv_app') THEN
    CREATE ROLE mv_app NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mv_migrator') THEN
    CREATE ROLE mv_migrator NOLOGIN NOINHERIT;
  END IF;

  -- The migrator may become the owner and the audit writer. The application
  -- may become neither. This asymmetry is the whole point.
  GRANT mv_owner        TO mv_migrator;
  GRANT mv_audit_writer TO mv_migrator;
END
$bootstrap$;

-- Belt and braces: if a previous migration or an operator granted mv_app the
-- audit-writer role, take it back. mv_app must never be able to SET ROLE to
-- the owner of the audit functions.
DO $revoke_audit$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_auth_members m
    JOIN pg_roles r ON r.oid = m.roleid
    JOIN pg_roles g ON g.oid = m.member
    WHERE r.rolname = 'mv_audit_writer' AND g.rolname = 'mv_app'
  ) THEN
    REVOKE mv_audit_writer FROM mv_app;
  END IF;
END
$revoke_audit$;

-- ------------------------------------------------------------ migration log
CREATE TABLE IF NOT EXISTS public.mv_migrations (
  version     text        NOT NULL PRIMARY KEY,
  name        text        NOT NULL,
  checksum    text        NOT NULL,
  applied_at  timestamptz NOT NULL
);

-- ---------------------------------------------- organisation context tripwire
-- RLS is a tripwire, never the encryption boundary (CLAUDE.md §65). Its one
-- job is to fail CLOSED: an unset `app.org_id` raises rather than matching
-- every row, so a forgotten `SET LOCAL` is a loud error and not a silent
-- cross-client read.
CREATE OR REPLACE FUNCTION public.mv_current_org()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  raw text;
BEGIN
  raw := current_setting('app.org_id', true);
  IF raw IS NULL OR raw = '' THEN
    RAISE EXCEPTION 'app.org_id is not set for this transaction'
      USING ERRCODE = '42501',
            HINT = 'Issue SET LOCAL app.org_id = ''<uuid>'' after deriving the organisation from the session.';
  END IF;
  RETURN raw::uuid;
END;
$$;

COMMENT ON FUNCTION public.mv_current_org() IS
  'Organisation-scoping GUC reader. Raises when unset: fail closed, never "return everything".';

-- ============================================================== organisations
-- Not a tenant table: it IS the tenant. One deployment, one database; a
-- "tenant" here is a client organisation record, never a separate install
-- (plan §2, ADR 0014).
CREATE TABLE public.organisations (
  id                uuid        NOT NULL PRIMARY KEY,
  kind              text        NOT NULL CHECK (kind IN ('method', 'client')),
  display_name      text        NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
  slug              text        NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  status            text        NOT NULL CHECK (status IN ('active', 'suspended', 'closed')),
  -- Monotonic per organisation. Bumped when any grant, membership or key
  -- changes; surfaced as MV-Access-Generation. Invalidates capability masks.
  -- It MUST NOT lock a vault, or every trivial grant edit becomes a DoS.
  access_generation bigint      NOT NULL CHECK (access_generation >= 0),
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  closed_at         timestamptz
);

COMMENT ON TABLE public.organisations IS
  'Client separation boundary. Exactly one row has kind=''method''; every client is a separate row.';

-- Exactly one Method organisation can ever exist.
CREATE UNIQUE INDEX organisations_single_method_uidx
  ON public.organisations ((kind)) WHERE kind = 'method';

-- ===================================================================== users
-- Cross-organisation by design and therefore NOT a tenant table: one human,
-- one row, memberships in many organisations. This is one of the only two
-- permitted cross-organisation FK targets.
--
-- KDF parameters live here because the master password is a property of the
-- person, not of an organisation. The verifier is derived under the
-- "mv1/auth" HKDF label; the KEK is derived under "mv1/kek" and never reaches
-- the server (plan §5.7).
CREATE TABLE public.users (
  id                  uuid        NOT NULL PRIMARY KEY,
  email               citext      NOT NULL UNIQUE,
  display_name        text        NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
  status              text        NOT NULL CHECK (status IN ('active', 'suspended', 'deactivated')),
  kdf_algorithm       text        NOT NULL CHECK (kdf_algorithm = 'argon2id'),
  kdf_salt            bytea       NOT NULL CHECK (octet_length(kdf_salt) = 16),
  -- Client-enforced floor is m >= 32 MiB, t >= 2 (plan §5.1). Enforced here
  -- too, so a tampered row cannot serve a downgrade the client must reject.
  kdf_memory_kib      integer     NOT NULL CHECK (kdf_memory_kib >= 32768),
  kdf_iterations      integer     NOT NULL CHECK (kdf_iterations >= 2),
  kdf_parallelism     integer     NOT NULL CHECK (kdf_parallelism >= 1),
  kdf_params_version  integer     NOT NULL CHECK (kdf_params_version >= 1),
  auth_verifier       bytea       CHECK (auth_verifier IS NULL OR octet_length(auth_verifier) BETWEEN 16 AND 256),
  created_at          timestamptz NOT NULL,
  updated_at          timestamptz NOT NULL,
  deactivated_at      timestamptz
);

COMMENT ON COLUMN public.users.auth_verifier IS
  'Server-side verifier over the mv1/auth HKDF output. Never the KEK, never the master password.';

-- ================================================== organisation_memberships
-- The second and last permitted cross-organisation FK target.
--
-- `managed_partner` is a Method person holding a real membership in a client
-- organisation. Cross-organisation grants do not exist and are structurally
-- unrepresentable, so this row is the ONLY path to a client's data — which is
-- why decision D7's provisioning rule is enforced here as a CHECK rather than
-- left to application code (ADR 0014).
CREATE TABLE public.organisation_memberships (
  id                       uuid        NOT NULL,
  org_id                   uuid        NOT NULL REFERENCES public.organisations (id),
  user_id                  uuid        NOT NULL REFERENCES public.users (id),
  member_kind              text        NOT NULL CHECK (member_kind IN ('owner', 'staff', 'contractor', 'managed_partner', 'auditor')),
  status                   text        NOT NULL CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
  granted_by_user_id       uuid        REFERENCES public.users (id),
  -- D7: two-person Method approval, client visibility, client-initiated removal.
  second_approver_user_id  uuid        REFERENCES public.users (id),
  approval_ticket_ref      text        CHECK (approval_ticket_ref IS NULL OR approval_ticket_ref ~ '^[A-Z0-9][A-Z0-9-]{2,31}$'),
  engagement_ref           text        CHECK (engagement_ref IS NULL OR engagement_ref ~ '^[A-Z0-9][A-Z0-9-]{2,31}$'),
  client_acknowledged_at   timestamptz,
  starts_at                timestamptz NOT NULL,
  expires_at               timestamptz,
  created_at               timestamptz NOT NULL,
  revoked_at               timestamptz,
  revoked_by_user_id       uuid        REFERENCES public.users (id),
  reason_code              text        CHECK (reason_code IN ('offboarding','engagement_ended','policy_violation','access_review','least_privilege','client_request','security_incident','superseded','expired','administrative')),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, user_id),
  CONSTRAINT memberships_window_ordered CHECK (expires_at IS NULL OR expires_at > starts_at),
  -- Decision D7, enforced structurally: a managed_partner membership cannot
  -- exist without a named second approver, a ticket reference, an engagement
  -- reference and a hard expiry. Self-provisioning is not representable.
  CONSTRAINT memberships_managed_partner_provisioning CHECK (
    member_kind <> 'managed_partner'
    OR (
      second_approver_user_id IS NOT NULL
      AND second_approver_user_id <> granted_by_user_id
      AND approval_ticket_ref IS NOT NULL
      AND engagement_ref IS NOT NULL
      AND expires_at IS NOT NULL
    )
  ),
  CONSTRAINT memberships_revocation_reasoned CHECK (revoked_at IS NULL OR reason_code IS NOT NULL)
);

CREATE INDEX memberships_user_idx ON public.organisation_memberships (user_id, status);
CREATE INDEX memberships_org_kind_idx ON public.organisation_memberships (org_id, member_kind, status);

-- ================================================================== devices
-- Tenant-scoped deliberately. A device is reachable only inside the
-- organisation it was enrolled for, so `auth_sessions -> devices` stays a
-- composite reference and the exemption list stays at exactly two tables.
-- Consequence, accepted and documented: one browser used for two
-- organisations enrols twice and holds two distinct P-256 keypairs.
--
-- There is no free-text device label. A user-typed nickname ("Acme admin
-- laptop") would be an identifying plaintext string in a column classified as
-- operational metadata. The UI renders platform + browser + enrolment date.
CREATE TABLE public.devices (
  id                      uuid        NOT NULL,
  org_id                  uuid        NOT NULL,
  user_id                 uuid        NOT NULL,
  platform                text        NOT NULL CHECK (platform IN ('macos','windows','linux','ios','android','other')),
  browser                 text        NOT NULL CHECK (browser IN ('chrome','firefox','safari','edge','other')),
  -- WebCrypto ECDSA P-256, extractable:false. The private key never leaves the
  -- browser and cannot be exported; this is the SPKI public half.
  public_key              bytea       NOT NULL CHECK (octet_length(public_key) BETWEEN 32 AND 256),
  public_key_fingerprint  bytea       NOT NULL CHECK (octet_length(public_key_fingerprint) = 32),
  -- RFC 9449 JWK thumbprint, bound into every DPoP proof from this device.
  dpop_jkt                bytea       NOT NULL CHECK (octet_length(dpop_jkt) = 32),
  status                  text        NOT NULL CHECK (status IN ('pending','active','revoked')),
  enrolled_at             timestamptz NOT NULL,
  last_seen_at            timestamptz,
  revoked_at              timestamptz,
  revoked_reason_code     text        CHECK (revoked_reason_code IN ('offboarding','engagement_ended','policy_violation','access_review','least_privilege','client_request','security_incident','superseded','expired','administrative')),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, public_key_fingerprint),
  FOREIGN KEY (org_id, user_id) REFERENCES public.organisation_memberships (org_id, user_id)
);

CREATE INDEX devices_org_user_idx ON public.devices (org_id, user_id, status);

-- ============================================================ auth_sessions
-- Opaque 256-bit tokens, stored hashed. No JWTs: `active_org_id` needs a row
-- read per request anyway, so a JWT would buy nothing and import alg-confusion
-- and key-rotation risk (plan §3).
CREATE TABLE public.auth_sessions (
  id                    uuid        NOT NULL,
  org_id                uuid        NOT NULL,
  user_id               uuid        NOT NULL,
  device_id             uuid        NOT NULL,
  audience              text        NOT NULL CHECK (audience IN ('staff','portal')),
  token_hash            bytea       NOT NULL CHECK (octet_length(token_hash) = 32),
  refresh_token_hash    bytea       CHECK (refresh_token_hash IS NULL OR octet_length(refresh_token_hash) = 32),
  -- A replayed refresh revokes the whole family and alerts (plan §3).
  refresh_family_id     uuid        NOT NULL,
  refresh_generation    integer     NOT NULL CHECK (refresh_generation >= 0),
  idp_subject           text        NOT NULL CHECK (length(idp_subject) BETWEEN 1 AND 255),
  created_at            timestamptz NOT NULL,
  last_seen_at          timestamptz NOT NULL,
  idle_expires_at       timestamptz NOT NULL,
  absolute_expires_at   timestamptz NOT NULL,
  revoked_at            timestamptz,
  revoked_reason_code   text        CHECK (revoked_reason_code IN ('offboarding','engagement_ended','policy_violation','access_review','least_privilege','client_request','security_incident','superseded','expired','administrative')),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (token_hash),
  UNIQUE (refresh_token_hash),
  FOREIGN KEY (org_id, user_id) REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (device_id, org_id) REFERENCES public.devices (id, org_id),
  CONSTRAINT sessions_absolute_after_idle CHECK (absolute_expires_at >= idle_expires_at)
);

CREATE INDEX sessions_org_user_idx ON public.auth_sessions (org_id, user_id, revoked_at);
CREATE INDEX sessions_family_idx ON public.auth_sessions (refresh_family_id);

-- ======================================================== user_public_keys
-- One account keypair PER ORGANISATION MEMBERSHIP, not per user.
--
-- Forced by the isolation rule: a `key_envelopes` row in organisation B must
-- reference the recipient's public key by the composite pair, and the only
-- permitted cross-organisation references are `users` and
-- `organisation_memberships`. A single global keypair would require a third
-- exemption. The same userKEK (derived from the one master password) wraps
-- every one of a person's per-organisation private keys, so this costs the
-- user nothing at unlock time. Flagged for Security ratification in ADR 0002.
CREATE TABLE public.user_public_keys (
  id                        uuid        NOT NULL,
  org_id                    uuid        NOT NULL,
  user_id                   uuid        NOT NULL,
  purpose                   text        NOT NULL CHECK (purpose IN ('encryption','signing')),
  algorithm                 text        NOT NULL CHECK (algorithm IN ('x25519','ed25519')),
  public_key                bytea       NOT NULL CHECK (octet_length(public_key) = 32),
  fingerprint               bytea       NOT NULL CHECK (octet_length(fingerprint) = 32),
  -- Append-only, client-verified organisation key log. Gaps or rewrites are
  -- detectable because the sequence is dense and unique per organisation.
  key_log_seq               bigint      NOT NULL CHECK (key_log_seq >= 0),
  prev_key_id               uuid,
  -- Key continuity: publishing a key requires a signature from an existing
  -- active key of the same user. This, not TOFU, is what defeats server-side
  -- public-key substitution (plan §4 threat 1).
  continuity_signature      bytea       CHECK (continuity_signature IS NULL OR octet_length(continuity_signature) = 64),
  continuity_exempt_reason  text        CHECK (continuity_exempt_reason IN ('genesis','recovery_two_person')),
  status                    text        NOT NULL CHECK (status IN ('active','retired','compromised')),
  created_at                timestamptz NOT NULL,
  revoked_at                timestamptz,
  revoked_reason_code       text        CHECK (revoked_reason_code IN ('offboarding','engagement_ended','policy_violation','access_review','least_privilege','client_request','security_incident','superseded','expired','administrative')),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, fingerprint),
  UNIQUE (org_id, key_log_seq),
  FOREIGN KEY (org_id, user_id) REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (prev_key_id, org_id) REFERENCES public.user_public_keys (id, org_id),
  CONSTRAINT user_keys_continuity_required CHECK (
    continuity_signature IS NOT NULL OR continuity_exempt_reason IS NOT NULL
  ),
  CONSTRAINT user_keys_algorithm_matches_purpose CHECK (
    (purpose = 'encryption' AND algorithm = 'x25519')
    OR (purpose = 'signing' AND algorithm = 'ed25519')
  )
);

CREATE INDEX user_public_keys_lookup_idx
  ON public.user_public_keys (org_id, user_id, purpose, status);

-- ======================================================= user_private_keys
-- The private half, wrapped once per unlock factor and once per enrolled
-- device. Stored under a KMS second wrap because these blobs are the offline
-- brute-force oracle for a stolen database (plan §5.5).
CREATE TABLE public.user_private_keys (
  id                          uuid        NOT NULL,
  org_id                      uuid        NOT NULL,
  user_id                     uuid        NOT NULL,
  public_key_id               uuid        NOT NULL,
  unlock_factor               text        NOT NULL CHECK (unlock_factor IN ('master_password','device','passkey_prf','org_recovery')),
  device_id                   uuid,
  wrapped_private_key         bytea       NOT NULL CHECK (octet_length(wrapped_private_key) BETWEEN 32 AND 4096),
  wrap_algorithm              text        NOT NULL CHECK (wrap_algorithm IN ('xchacha20poly1305','HPKE-X25519-HKDF-SHA256-CHACHA20POLY1305-AUTH')),
  -- KMS second wrap. `kms_key_arn` names the CMK; the context hash lets a
  -- restore drill prove the encryption context was {org_id, table, row_id}
  -- without storing the context itself.
  kms_key_arn                 text        CHECK (kms_key_arn IS NULL OR length(kms_key_arn) BETWEEN 20 AND 2048),
  kms_encryption_context_hash bytea       CHECK (kms_encryption_context_hash IS NULL OR octet_length(kms_encryption_context_hash) = 32),
  created_at                  timestamptz NOT NULL,
  revoked_at                  timestamptz,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  FOREIGN KEY (org_id, user_id) REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (public_key_id, org_id) REFERENCES public.user_public_keys (id, org_id),
  FOREIGN KEY (device_id, org_id) REFERENCES public.devices (id, org_id),
  CONSTRAINT private_keys_device_factor CHECK (
    (unlock_factor = 'device') = (device_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX user_private_keys_factor_uidx
  ON public.user_private_keys (org_id, public_key_id, unlock_factor)
  WHERE device_id IS NULL AND revoked_at IS NULL;

CREATE UNIQUE INDEX user_private_keys_device_uidx
  ON public.user_private_keys (org_id, public_key_id, device_id)
  WHERE device_id IS NOT NULL AND revoked_at IS NULL;

-- ====================================================== org_directory_keys
-- The organisation-wide metadata key. Scope deliberately narrow after
-- adjudication L2: group names (which sit outside any vault) and the blind
-- uniqueness tokens for vault names. Vault and collection NAMES are encrypted
-- under that vault's index key, so a member who cannot open a vault cannot
-- decrypt its name — "No access = undiscoverable" becomes a property of the
-- cryptography rather than of the UI.
CREATE TABLE public.org_directory_keys (
  id           uuid        NOT NULL,
  org_id       uuid        NOT NULL REFERENCES public.organisations (id),
  key_version  integer     NOT NULL CHECK (key_version >= 1),
  status       text        NOT NULL CHECK (status IN ('active','retired','compromised')),
  created_at   timestamptz NOT NULL,
  retired_at   timestamptz,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, key_version)
);

CREATE UNIQUE INDEX org_directory_keys_active_uidx
  ON public.org_directory_keys (org_id) WHERE status = 'active';

-- ======================================================= org_recovery_keys
-- The single rule preventing individual account loss from destroying a client
-- vault. Every vault key is additionally wrapped to this key at creation,
-- enforced by a deferred constraint trigger in 0002 (plan §5.6).
CREATE TABLE public.org_recovery_keys (
  id             uuid        NOT NULL,
  org_id         uuid        NOT NULL REFERENCES public.organisations (id),
  algorithm      text        NOT NULL CHECK (algorithm = 'x25519'),
  public_key     bytea       NOT NULL CHECK (octet_length(public_key) = 32),
  fingerprint    bytea       NOT NULL CHECK (octet_length(fingerprint) = 32),
  -- MVP fixes quorum at 1; Shamir 3-of-5 splitting is Stage 5. The column
  -- exists now so raising the quorum is a data change, not a migration.
  quorum         smallint    NOT NULL CHECK (quorum >= 1),
  shares_total   smallint    NOT NULL CHECK (shares_total >= quorum),
  custody_model  text        NOT NULL CHECK (custody_model IN ('client_held','method_sealed_consented','method_shamir')),
  status         text        NOT NULL CHECK (status IN ('active','retired','compromised')),
  created_at     timestamptz NOT NULL,
  activated_at   timestamptz,
  retired_at     timestamptz,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, fingerprint)
);

CREATE UNIQUE INDEX org_recovery_keys_active_uidx
  ON public.org_recovery_keys (org_id) WHERE status = 'active';

-- ================================================================== groups
-- A group is an X25519 keypair. The group private key is HPKE-wrapped once per
-- member public key, so a vault grant is O(1) per group rather than
-- O(members), and no plaintext group secret ever exists.
--
-- Declared here rather than with the access tables because `key_envelopes`
-- (0002) references groups as both a protected key and a recipient.
CREATE TABLE public.groups (
  id                uuid        NOT NULL,
  org_id            uuid        NOT NULL REFERENCES public.organisations (id),
  -- Class-1 envelope under the organisation directory key.
  -- 45 = 28-byte header + 17-byte minimum ciphertext‖tag; 4124 = header + the
  -- 4 KiB class-1 cap. The API rejects anything outside this before the row
  -- is reached; the CHECK is here so a direct SQL write cannot bypass it.
  name_envelope     bytea       NOT NULL CHECK (octet_length(name_envelope) BETWEEN 45 AND 4124),
  -- HMAC(directory bidx key, NFKC-casefold(name)). Restores UNIQUE; leaks
  -- equality within this one key scope only (plan §7 leakage budget).
  name_bidx         bytea       NOT NULL CHECK (octet_length(name_bidx) = 32),
  directory_key_id  uuid        NOT NULL,
  public_key        bytea       NOT NULL CHECK (octet_length(public_key) = 32),
  fingerprint       bytea       NOT NULL CHECK (octet_length(fingerprint) = 32),
  status            text        NOT NULL CHECK (status IN ('active','archived')),
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  archived_at       timestamptz,
  created_by_user_id uuid       NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, name_bidx),
  UNIQUE (org_id, fingerprint),
  FOREIGN KEY (directory_key_id, org_id) REFERENCES public.org_directory_keys (id, org_id)
);

CREATE TABLE public.group_memberships (
  id                 uuid        NOT NULL,
  org_id             uuid        NOT NULL,
  group_id           uuid        NOT NULL,
  user_id            uuid        NOT NULL,
  role               text        NOT NULL CHECK (role IN ('member','manager')),
  added_by_user_id   uuid        NOT NULL REFERENCES public.users (id),
  created_at         timestamptz NOT NULL,
  removed_at         timestamptz,
  reason_code        text        CHECK (reason_code IN ('offboarding','engagement_ended','policy_violation','access_review','least_privilege','client_request','security_incident','superseded','expired','administrative')),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, group_id, user_id),
  FOREIGN KEY (group_id, org_id) REFERENCES public.groups (id, org_id),
  FOREIGN KEY (org_id, user_id) REFERENCES public.organisation_memberships (org_id, user_id)
);

-- ================================================ membership discovery hole
-- Org selection happens BEFORE an organisation is chosen, so it cannot run
-- under `app.org_id`. Rather than weaken RLS on the memberships table, the one
-- legitimate cross-organisation read gets a narrow, auditable definer function
-- that returns routing metadata only — no keys, no vault data.
CREATE OR REPLACE FUNCTION public.mv_list_memberships_for_user(p_user_id uuid)
RETURNS TABLE (
  org_id       uuid,
  org_kind     text,
  display_name text,
  slug         text,
  member_kind  text,
  status       text,
  expires_at   timestamptz
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT m.org_id, o.kind, o.display_name, o.slug, m.member_kind, m.status, m.expires_at
  FROM public.organisation_memberships m
  JOIN public.organisations o ON o.id = m.org_id
  WHERE m.user_id = p_user_id
    AND m.revoked_at IS NULL
    AND o.status = 'active';
$$;

REVOKE ALL ON FUNCTION public.mv_list_memberships_for_user(uuid) FROM PUBLIC;

-- ==================================================================== RLS
-- Enabled AND forced on every tenant table declared in this migration, in the
-- same migration that declares it. `organisations` is scoped to the current
-- organisation; `users` is deliberately exempt and is documented as such in
-- the classification manifest and the leakage budget (ADR 0008).
DO $rls$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'organisation_memberships','devices','auth_sessions','user_public_keys',
    'user_private_keys','org_directory_keys','org_recovery_keys','groups','group_memberships'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY mv_org_isolation ON public.%I USING (org_id = public.mv_current_org()) WITH CHECK (org_id = public.mv_current_org())',
      t
    );
  END LOOP;
END
$rls$;

ALTER TABLE public.organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organisations FORCE ROW LEVEL SECURITY;
CREATE POLICY mv_org_isolation ON public.organisations
  USING (id = public.mv_current_org())
  WITH CHECK (id = public.mv_current_org());

COMMIT;
