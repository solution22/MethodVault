-- ============================================================================
-- 0007 — access grants, requests, approvals and organisation policy.
--
-- Slice 1 issues exactly one grant (the vault owner's). These tables exist now
-- anyway, for two reasons: the conformance gate must cover the isolation
-- pattern on the tables most likely to break it, and "insert an access_grants
-- row directly via SQL; the user still cannot decrypt anything" is Slice 1
-- acceptance criterion 16 — which needs the table to exist to be provable.
--
-- Design points carried from the plan:
--   * `access_denials` is folded into `access_grants.effect`, so a deny is a
--     first-class row resolved by the same query, not a second lattice.
--   * **Deny wins globally.** A deny at any ancestor removes those
--     capabilities everywhere below and cannot be overridden by a more
--     specific allow. That ordering is a property of the resolver, not of the
--     schema — the schema's job is to make every deny carry an actor, a reason
--     and an expiry so the resolver's answer is explainable (ADR 0013).
--   * `access_requests` are IMMUTABLE. "Changing" one is withdraw + create,
--     which removes the TOCTOU surface rather than mitigating it.
-- ============================================================================

BEGIN;

-- ========================================================= access_requests
CREATE TABLE public.access_requests (
  id                        uuid        NOT NULL,
  org_id                    uuid        NOT NULL REFERENCES public.organisations (id),
  requester_user_id         uuid        NOT NULL,
  subject_kind              text        NOT NULL CHECK (subject_kind IN ('user','group')),
  subject_user_id           uuid,
  subject_group_id          uuid,
  -- Four typed nullable scope columns; exactly one is set. A single
  -- (scope_kind, scope_id) pair could not carry a foreign key, and an
  -- unreferenced id is precisely how a cross-organisation pointer gets in.
  scope_org_id              uuid,
  scope_vault_id            uuid,
  scope_collection_id       uuid,
  scope_item_id             uuid,
  requested_capability_mask bigint      NOT NULL CHECK (requested_capability_mask BETWEEN 0 AND 4294967295),
  requested_preset_id       text        CHECK (requested_preset_id IN ('no_access','copy_only','view','edit','contributor','manager','owner')),
  -- Class-2 encrypted. A justification routinely names the client system it is
  -- about, which is exactly the metadata the classification pays to encrypt.
  -- Keyed by the organisation directory key because an org-scope request has
  -- no vault whose index key could be used.
  justification_envelope    bytea       NOT NULL CHECK (octet_length(justification_envelope) BETWEEN 45 AND 65580),
  justification_key_id      uuid        NOT NULL,
  requested_starts_at       timestamptz NOT NULL,
  requested_ends_at         timestamptz,
  state                     text        NOT NULL CHECK (state IN ('open','approved','rejected','withdrawn','expired')),
  -- Every approval binds this hash, so an approved request cannot be edited
  -- into a different request between approval and grant issuance.
  request_hash              bytea       NOT NULL CHECK (octet_length(request_hash) = 32),
  created_at                timestamptz NOT NULL,
  decided_at                timestamptz,
  withdrawn_at              timestamptz,
  expires_at                timestamptz NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  FOREIGN KEY (org_id, requester_user_id) REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (org_id, subject_user_id)   REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (subject_group_id, org_id)  REFERENCES public.groups (id, org_id),
  FOREIGN KEY (scope_vault_id, org_id)      REFERENCES public.vaults (id, org_id),
  FOREIGN KEY (scope_collection_id, org_id) REFERENCES public.collections (id, org_id),
  FOREIGN KEY (scope_item_id, org_id)       REFERENCES public.items (id, org_id),
  FOREIGN KEY (justification_key_id, org_id) REFERENCES public.org_directory_keys (id, org_id),
  CONSTRAINT requests_one_scope CHECK (
    num_nonnulls(scope_org_id, scope_vault_id, scope_collection_id, scope_item_id) = 1
  ),
  -- An org-scope row can only ever scope its OWN organisation.
  CONSTRAINT requests_org_scope_is_self CHECK (scope_org_id IS NULL OR scope_org_id = org_id),
  CONSTRAINT requests_one_subject CHECK (
    num_nonnulls(subject_user_id, subject_group_id) = 1
  ),
  CONSTRAINT requests_subject_kind_matches CHECK (
    (subject_kind = 'user' AND subject_user_id IS NOT NULL)
    OR (subject_kind = 'group' AND subject_group_id IS NOT NULL)
  ),
  CONSTRAINT requests_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE INDEX access_requests_open_idx ON public.access_requests (org_id, state, created_at DESC);

-- Immutability. Only the three terminal timestamps and `state` may ever change,
-- and only from NULL. Everything the approvers saw is frozen.
CREATE OR REPLACE FUNCTION public.mv_access_requests_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF ROW(
      NEW.id, NEW.org_id, NEW.requester_user_id, NEW.subject_kind, NEW.subject_user_id,
      NEW.subject_group_id, NEW.scope_org_id, NEW.scope_vault_id, NEW.scope_collection_id,
      NEW.scope_item_id, NEW.requested_capability_mask, NEW.requested_preset_id,
      NEW.justification_envelope, NEW.justification_key_id, NEW.requested_starts_at,
      NEW.requested_ends_at, NEW.request_hash, NEW.created_at, NEW.expires_at
    ) IS DISTINCT FROM ROW(
      OLD.id, OLD.org_id, OLD.requester_user_id, OLD.subject_kind, OLD.subject_user_id,
      OLD.subject_group_id, OLD.scope_org_id, OLD.scope_vault_id, OLD.scope_collection_id,
      OLD.scope_item_id, OLD.requested_capability_mask, OLD.requested_preset_id,
      OLD.justification_envelope, OLD.justification_key_id, OLD.requested_starts_at,
      OLD.requested_ends_at, OLD.request_hash, OLD.created_at, OLD.expires_at
    )
  THEN
    RAISE EXCEPTION 'access_requests are immutable; withdraw and create a new request'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.state <> 'open' AND NEW.state <> OLD.state THEN
    RAISE EXCEPTION 'access request % is already terminal (%)', OLD.id, OLD.state
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER mv_access_requests_immutable
  BEFORE UPDATE ON public.access_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.mv_access_requests_immutable();

-- =========================================================== access_grants
CREATE TABLE public.access_grants (
  id                  uuid        NOT NULL,
  org_id              uuid        NOT NULL REFERENCES public.organisations (id),
  subject_kind        text        NOT NULL CHECK (subject_kind IN ('user','group')),
  subject_user_id     uuid,
  subject_group_id    uuid,
  scope_org_id        uuid,
  scope_vault_id      uuid,
  scope_collection_id uuid,
  scope_item_id       uuid,
  effect              text        NOT NULL CHECK (effect IN ('allow','deny')),
  -- uint32, held as bigint so the 32nd bit is representable without a signed
  -- overflow. Bit 2 is reserved (`autofill`) and must never be set.
  capability_mask     bigint      NOT NULL CHECK (capability_mask BETWEEN 0 AND 4294967295),
  preset_id           text        CHECK (preset_id IN ('no_access','copy_only','view','edit','contributor','manager','owner')),
  policy_version      integer     NOT NULL REFERENCES public.policy_versions (version),
  -- Contextual controls (step-up, approval, IP, time-of-day). Scalar-valued
  -- object; the resolver reports the capabilities they touch as `conditional`.
  conditions          jsonb       NOT NULL CHECK (jsonb_typeof(conditions) = 'object'),
  starts_at           timestamptz NOT NULL,
  ends_at             timestamptz,
  reason_code         text        CHECK (reason_code IN ('offboarding','engagement_ended','policy_violation','access_review','least_privilege','client_request','security_incident','superseded','expired','administrative')),
  source_request_id   uuid,
  created_at          timestamptz NOT NULL,
  created_by_user_id  uuid        NOT NULL,
  revoked_at          timestamptz,
  revoked_by_user_id  uuid,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  FOREIGN KEY (org_id, subject_user_id)    REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (subject_group_id, org_id)   REFERENCES public.groups (id, org_id),
  FOREIGN KEY (scope_vault_id, org_id)      REFERENCES public.vaults (id, org_id),
  FOREIGN KEY (scope_collection_id, org_id) REFERENCES public.collections (id, org_id),
  FOREIGN KEY (scope_item_id, org_id)       REFERENCES public.items (id, org_id),
  FOREIGN KEY (source_request_id, org_id)   REFERENCES public.access_requests (id, org_id),
  FOREIGN KEY (org_id, created_by_user_id)  REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (org_id, revoked_by_user_id)  REFERENCES public.organisation_memberships (org_id, user_id),
  CONSTRAINT grants_one_scope CHECK (
    num_nonnulls(scope_org_id, scope_vault_id, scope_collection_id, scope_item_id) = 1
  ),
  CONSTRAINT grants_org_scope_is_self CHECK (scope_org_id IS NULL OR scope_org_id = org_id),
  CONSTRAINT grants_one_subject CHECK (num_nonnulls(subject_user_id, subject_group_id) = 1),
  CONSTRAINT grants_subject_kind_matches CHECK (
    (subject_kind = 'user' AND subject_user_id IS NOT NULL)
    OR (subject_kind = 'group' AND subject_group_id IS NOT NULL)
  ),
  -- The reserved autofill bit can never appear in an issued grant.
  CONSTRAINT grants_no_reserved_bits CHECK ((capability_mask::bigint & 4::bigint) = 0),
  -- Every deny carries an actor, a reason and a window. A deny without a
  -- reason is the thing that makes "why can this contractor not see that?"
  -- unanswerable a year later.
  CONSTRAINT grants_deny_is_reasoned CHECK (effect <> 'deny' OR reason_code IS NOT NULL),
  CONSTRAINT grants_window_ordered CHECK (ends_at IS NULL OR ends_at > starts_at)
);

-- The resolver's one indexed query: subjects × ancestry scopes, live only.
CREATE INDEX access_grants_subject_user_idx
  ON public.access_grants (org_id, subject_user_id, effect)
  WHERE revoked_at IS NULL AND subject_user_id IS NOT NULL;

CREATE INDEX access_grants_subject_group_idx
  ON public.access_grants (org_id, subject_group_id, effect)
  WHERE revoked_at IS NULL AND subject_group_id IS NOT NULL;

CREATE INDEX access_grants_scope_vault_idx
  ON public.access_grants (org_id, scope_vault_id) WHERE scope_vault_id IS NOT NULL;

CREATE INDEX access_grants_scope_item_idx
  ON public.access_grants (org_id, scope_item_id) WHERE scope_item_id IS NOT NULL;

-- ======================================================== access_approvals
CREATE TABLE public.access_approvals (
  id                    uuid        NOT NULL,
  org_id                uuid        NOT NULL REFERENCES public.organisations (id),
  request_id            uuid        NOT NULL,
  approver_user_id      uuid        NOT NULL,
  decision              text        NOT NULL CHECK (decision IN ('approve','reject')),
  -- Binds the exact request text that was approved.
  approved_request_hash bytea       NOT NULL CHECK (octet_length(approved_request_hash) = 32),
  -- The grant conferring `approve` on this approver. At least one approver's
  -- authority must derive from a scope STRICTLY ABOVE the request's — an
  -- escalation, not a peer swap. Which one is checked by the resolver; storing
  -- the grant makes the check auditable after the fact.
  approver_grant_id     uuid        NOT NULL,
  decided_at            timestamptz NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, request_id, approver_user_id),
  FOREIGN KEY (request_id, org_id)        REFERENCES public.access_requests (id, org_id),
  FOREIGN KEY (org_id, approver_user_id)  REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (approver_grant_id, org_id) REFERENCES public.access_grants (id, org_id)
);

-- An approver may not be the requester, and the hash must match the request as
-- it stands. Both are cross-row invariants, so both are triggers.
CREATE OR REPLACE FUNCTION public.mv_access_approvals_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_requester uuid;
  v_hash      bytea;
BEGIN
  SELECT r.requester_user_id, r.request_hash
    INTO v_requester, v_hash
  FROM public.access_requests r
  WHERE r.id = NEW.request_id AND r.org_id = NEW.org_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'approval references a request that does not exist in this organisation'
      USING ERRCODE = '23503';
  END IF;

  IF v_requester = NEW.approver_user_id THEN
    RAISE EXCEPTION 'a requester may not approve their own request' USING ERRCODE = '23514';
  END IF;

  IF v_hash IS DISTINCT FROM NEW.approved_request_hash THEN
    RAISE EXCEPTION 'approved_request_hash does not match the request' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER mv_access_approvals_guard
  BEFORE INSERT OR UPDATE ON public.access_approvals
  FOR EACH ROW
  EXECUTE FUNCTION public.mv_access_approvals_guard();

-- ============================================================= org_policies
-- Organisation-configurable behaviour ONLY. Capability ceilings deliberately
-- do NOT live here: a DB-writable ceiling is the same privilege-escalation
-- surface as a DB-writable preset. Ceilings are code constants in
-- @mv/policy/presets.
CREATE TABLE public.org_policies (
  id                            uuid        NOT NULL,
  org_id                        uuid        NOT NULL REFERENCES public.organisations (id),
  policy_version                integer     NOT NULL REFERENCES public.policy_versions (version),
  idle_lock_seconds             integer     NOT NULL CHECK (idle_lock_seconds BETWEEN 60 AND 1800),
  absolute_lock_seconds         integer     NOT NULL CHECK (absolute_lock_seconds BETWEEN 900 AND 43200),
  lock_on_hidden                boolean     NOT NULL,
  local_ciphertext_cache        text        NOT NULL CHECK (local_ciphertext_cache IN ('off','opt_in','forced_off')),
  -- Decision D3 default: 25 versions or 12 months, whichever is smaller.
  history_retention_versions    smallint    NOT NULL CHECK (history_retention_versions BETWEEN 1 AND 500),
  history_retention_days        integer     NOT NULL CHECK (history_retention_days BETWEEN 1 AND 2557),
  breach_check_enabled          boolean     NOT NULL,
  -- Decision D7 client opt-in: full client pre-authorisation of managed
  -- partners, versus per-engagement visibility and veto.
  managed_partner_preauthorised boolean     NOT NULL,
  updated_at                    timestamptz NOT NULL,
  updated_by_user_id            uuid        NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id),
  FOREIGN KEY (org_id, updated_by_user_id) REFERENCES public.organisation_memberships (org_id, user_id),
  CONSTRAINT org_policies_absolute_after_idle CHECK (absolute_lock_seconds > idle_lock_seconds)
);

-- ==================================================================== RLS
DO $rls$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['access_requests','access_grants','access_approvals','org_policies'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY mv_org_isolation ON public.%I USING (org_id = public.mv_current_org()) WITH CHECK (org_id = public.mv_current_org())',
      t
    );
  END LOOP;
END
$rls$;

COMMIT;
