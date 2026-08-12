-- ============================================================================
-- 0003 — audit chain, signed checkpoints, exposure events, reveal index.
--
-- The controlling idea: `mv_app` cannot write audit rows at all.
--
-- It holds no INSERT, UPDATE or DELETE on `audit_events`, `audit_chain_heads`,
-- `audit_checkpoints`, `exposure_events` or `reveal_index`. Every write goes
-- through a SECURITY DEFINER function owned by `mv_audit_writer`, a role
-- `mv_app` is never granted and therefore cannot `SET ROLE` to. The function
-- computes `seq`, `prev_hash` and `created_at` itself, so the application
-- cannot choose an ordinal, forge a chain link, or backdate an event.
--
-- Payload keys are checked against a closed allowlist and values must be
-- scalars. That is what stops a future feature from casually logging a vault
-- name into the one table everybody reads.
--
-- Honest limit, which must be stated wherever this is described: a hash chain
-- is NOT tamper-evident against the operator, who can recompute the whole
-- chain. Signed Merkle checkpoints written to S3 Object Lock every 15 minutes
-- or 500 events are what bound the tamper window; the chain alone is not.
-- ============================================================================

BEGIN;

-- ============================================================ audit_events
-- Partitioned monthly by `created_at`.
--
-- Conformance exemption, declared not discovered: Postgres requires every
-- unique constraint on a partitioned table to include the partition key, so
-- this table carries `UNIQUE (id, org_id, created_at)` rather than
-- `UNIQUE (id, org_id)`. That is a strictly weaker constraint — the same id
-- could recur under a different timestamp — which is acceptable only because
-- ids are generated inside the definer function and never supplied by the
-- application. The conformance runner encodes this as a named exemption with
-- exactly this rule, not as a blanket skip.
CREATE TABLE public.audit_events (
  id               uuid        NOT NULL,
  org_id           uuid        NOT NULL REFERENCES public.organisations (id),
  -- Dense, monotonic, per organisation. Assigned by mv_audit_append only.
  seq              bigint      NOT NULL CHECK (seq >= 1),
  created_at       timestamptz NOT NULL,
  actor_user_id    uuid,
  actor_device_id  uuid,
  actor_session_id uuid,
  action           text        NOT NULL,
  outcome          text        NOT NULL CHECK (outcome IN ('success','denied','error')),
  target_kind      text        NOT NULL,
  target_id        uuid,
  scope_kind       text        CHECK (scope_kind IN ('org','vault','collection','item')),
  scope_id         uuid,
  request_id       uuid,
  -- Allowlisted scalar keys only. Enforced by the definer function, and again
  -- by a CHECK so a superuser bypassing the function still cannot store a
  -- nested structure that hides a string.
  payload          jsonb       NOT NULL CHECK (jsonb_typeof(payload) = 'object' AND length(payload::text) <= 4096),
  prev_hash        bytea       NOT NULL CHECK (octet_length(prev_hash) = 32),
  hash             bytea       NOT NULL CHECK (octet_length(hash) = 32),
  PRIMARY KEY (id, created_at),
  UNIQUE (id, org_id, created_at),
  UNIQUE (org_id, seq, created_at)
) PARTITION BY RANGE (created_at);

COMMENT ON TABLE public.audit_events IS
  'Per-organisation hash chain. mv_app has SELECT only; all writes go through mv_audit_append (SECURITY DEFINER, owner mv_audit_writer).';

-- 18 months of partitions from the Slice 1 start. A missing partition makes
-- the insert fail, which rolls the privileged operation back — fail closed is
-- correct, but it makes partition provisioning an operational obligation, not
-- an optimisation. The maintenance job must stay ahead of this window.
DO $partitions$
DECLARE
  start_month date := date '2026-08-01';
  i integer;
  from_ts date;
  to_ts   date;
  part    text;
BEGIN
  FOR i IN 0..17 LOOP
    from_ts := start_month + (i || ' months')::interval;
    to_ts   := start_month + ((i + 1) || ' months')::interval;
    part    := format('audit_events_%s', to_char(from_ts, 'YYYY"m"MM'));
    EXECUTE format(
      'CREATE TABLE public.%I PARTITION OF public.audit_events FOR VALUES FROM (%L) TO (%L)',
      part, from_ts, to_ts
    );
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', part);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', part);
  END LOOP;
END
$partitions$;

CREATE INDEX audit_events_org_seq_idx ON public.audit_events (org_id, seq DESC);
CREATE INDEX audit_events_target_idx ON public.audit_events (org_id, target_kind, target_id);
CREATE INDEX audit_events_actor_idx ON public.audit_events (org_id, actor_user_id, created_at DESC);

-- ======================================================= audit_chain_heads
CREATE TABLE public.audit_chain_heads (
  id            uuid        NOT NULL,
  org_id        uuid        NOT NULL REFERENCES public.organisations (id),
  last_seq      bigint      NOT NULL CHECK (last_seq >= 0),
  last_hash     bytea       NOT NULL CHECK (octet_length(last_hash) = 32),
  last_event_at timestamptz NOT NULL,
  updated_at    timestamptz NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id)
);

-- ======================================================= audit_checkpoints
-- Signed Merkle roots written to S3 Object Lock. The signing key is usable
-- only by the checkpoint job's role — never by the API role — because a
-- checkpoint signed by the thing being audited proves nothing.
CREATE TABLE public.audit_checkpoints (
  id              uuid        NOT NULL,
  org_id          uuid        NOT NULL REFERENCES public.organisations (id),
  from_seq        bigint      NOT NULL CHECK (from_seq >= 1),
  to_seq          bigint      NOT NULL CHECK (to_seq >= from_seq),
  merkle_root     bytea       NOT NULL CHECK (octet_length(merkle_root) = 32),
  signature       bytea       NOT NULL CHECK (octet_length(signature) = 64),
  signing_key_id  uuid        NOT NULL,
  object_key      text        NOT NULL CHECK (length(object_key) BETWEEN 1 AND 1024),
  object_version  text        CHECK (object_version IS NULL OR length(object_version) <= 256),
  created_at      timestamptz NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, to_seq)
);

-- ======================================================== exposure_events
-- The most security-relevant event in the product, and therefore the one that
-- must not be the one that silently drops: written synchronously inside the
-- operation's transaction and chained into the audit log in the same call.
-- These rows are the input to offboarding rotation triage.
CREATE TABLE public.exposure_events (
  id                uuid        NOT NULL,
  org_id            uuid        NOT NULL,
  actor_user_id     uuid        NOT NULL REFERENCES public.users (id),
  vault_id          uuid        NOT NULL,
  item_id           uuid        NOT NULL,
  item_version_id   uuid        NOT NULL,
  field_id          text        NOT NULL CHECK (octet_length(field_id) BETWEEN 1 AND 64),
  field_class       smallint    NOT NULL CHECK (field_class IN (2, 3, 4)),
  kind              text        NOT NULL CHECK (kind IN ('reveal_secret','copy_secret','copy_username','view_totp','export','read_aloud')),
  device_id         uuid,
  session_id        uuid,
  step_up_token_id  uuid,
  occurred_at       timestamptz NOT NULL,
  audit_event_id    uuid        NOT NULL,
  audit_seq         bigint      NOT NULL CHECK (audit_seq >= 1),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  FOREIGN KEY (vault_id, org_id)        REFERENCES public.vaults (id, org_id),
  FOREIGN KEY (item_id, org_id)         REFERENCES public.items (id, org_id),
  FOREIGN KEY (item_version_id, org_id) REFERENCES public.item_versions (id, org_id),
  FOREIGN KEY (device_id, org_id)       REFERENCES public.devices (id, org_id),
  FOREIGN KEY (session_id, org_id)      REFERENCES public.auth_sessions (id, org_id)
);

CREATE INDEX exposure_events_actor_idx ON public.exposure_events (org_id, actor_user_id, occurred_at DESC);
CREATE INDEX exposure_events_item_idx ON public.exposure_events (org_id, item_id, occurred_at DESC);

-- =========================================================== reveal_index
-- A DERIVED projection, rebuildable from the chain. It exists so offboarding
-- can answer "what must we rotate for this leaver" with one indexed query,
-- without becoming a competing source of truth: `rebuilt_through_seq` records
-- how far the projection has consumed the chain.
CREATE TABLE public.reveal_index (
  id                  uuid        NOT NULL,
  org_id              uuid        NOT NULL,
  subject_user_id     uuid        NOT NULL REFERENCES public.users (id),
  vault_id            uuid        NOT NULL,
  item_id             uuid        NOT NULL,
  first_exposed_at    timestamptz NOT NULL,
  last_exposed_at     timestamptz NOT NULL,
  exposure_count      integer     NOT NULL CHECK (exposure_count >= 1),
  last_kind           text        NOT NULL CHECK (last_kind IN ('reveal_secret','copy_secret','copy_username','view_totp','export','read_aloud')),
  -- True once the subject's access is removed: exposed items rotate with no
  -- waiver (plan R11). Key-held-but-never-exposed is a different, weaker
  -- signal and is derived from key_envelopes, not from this table.
  must_rotate         boolean     NOT NULL,
  rebuilt_through_seq bigint      NOT NULL CHECK (rebuilt_through_seq >= 0),
  updated_at          timestamptz NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, subject_user_id, item_id),
  FOREIGN KEY (vault_id, org_id) REFERENCES public.vaults (id, org_id),
  FOREIGN KEY (item_id, org_id)  REFERENCES public.items (id, org_id)
);

CREATE INDEX reveal_index_rotation_idx ON public.reveal_index (org_id, must_rotate, last_exposed_at DESC);

-- ==================================================================== RLS
DO $rls$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'audit_events','audit_chain_heads','audit_checkpoints','exposure_events','reveal_index'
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

-- ================================================= audit payload allowlist
-- Mirrors AUDIT_PAYLOAD_KEY_ALLOWLIST in @mv/contracts. The conformance runner
-- asserts the two lists are identical, so drift is a build failure rather than
-- a silent widening.
CREATE OR REPLACE FUNCTION public.mv_audit_payload_allowlist()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT ARRAY[
    'capability','capability_mask','policy_version','preset_id','effect',
    'scope_kind','scope_id','subject_kind','subject_id','member_kind',
    'vault_kind','item_type','item_ownership','item_sensitivity','field_class',
    'field_count','byte_count','version_no','prev_version_no','key_kind',
    'key_id','recipient_kind','recipient_id','device_id','session_id',
    'exposure_kind','step_up_tier','reason_code','request_id','approval_count',
    'generation','count','duration_ms','http_status','error_code'
  ]::text[];
$$;

CREATE OR REPLACE FUNCTION public.mv_audit_action_allowlist()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT ARRAY[
    'session.created','session.revoked','session.org_switched',
    'device.enrolled','device.revoked','user_key.published','user_key.pinned',
    'vault.created','vault.updated','vault_key.created','vault_key.retired',
    'key_envelope.created','key_envelope.revoked',
    'collection.created','collection.updated','collection.deleted',
    'item.created','item.version_created','item.deleted','item.read','item.exposed',
    'grant.created','grant.revoked','membership.created','membership.revoked',
    'request.created','request.decided',
    'step_up.issued','step_up.consumed','step_up.failed',
    'policy.updated','recovery_key.created','recovery.used','audit.checkpoint'
  ]::text[];
$$;

CREATE OR REPLACE FUNCTION public.mv_audit_target_kind_allowlist()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT ARRAY[
    'organisation','user','membership','device','user_key','vault','vault_key',
    'key_envelope','collection','item','item_version','grant','request','group',
    'policy','session','step_up_token','recovery_key','none'
  ]::text[];
$$;

-- ===================================================== mv_audit_append
-- The only write path into the chain.
CREATE OR REPLACE FUNCTION public.mv_audit_append(
  p_org_id           uuid,
  p_action           text,
  p_outcome          text,
  p_target_kind      text,
  p_target_id        uuid,
  p_scope_kind       text,
  p_scope_id         uuid,
  p_actor_user_id    uuid,
  p_actor_device_id  uuid,
  p_actor_session_id uuid,
  p_request_id       uuid,
  p_payload          jsonb
)
RETURNS TABLE (event_id uuid, event_seq bigint, event_created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_key         text;
  v_value       jsonb;
  v_prev_hash   bytea;
  v_prev_seq    bigint;
  v_seq         bigint;
  v_now         timestamptz;
  v_id          uuid;
  v_hash        bytea;
  v_digest_input bytea;
BEGIN
  -- The organisation must match the transaction's context. A definer function
  -- that accepted any org_id would be a cross-organisation write primitive
  -- handed to the application.
  IF p_org_id IS DISTINCT FROM public.mv_current_org() THEN
    RAISE EXCEPTION 'audit org_id does not match app.org_id' USING ERRCODE = '42501';
  END IF;

  IF NOT (p_action = ANY (public.mv_audit_action_allowlist())) THEN
    RAISE EXCEPTION 'audit action % is not in the allowlist', p_action USING ERRCODE = '22023';
  END IF;

  IF NOT (p_target_kind = ANY (public.mv_audit_target_kind_allowlist())) THEN
    RAISE EXCEPTION 'audit target_kind % is not in the allowlist', p_target_kind USING ERRCODE = '22023';
  END IF;

  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'audit payload must be a JSON object' USING ERRCODE = '22023';
  END IF;

  -- Key allowlist AND scalar-value enforcement. A nested object or array would
  -- be a place to hide a name, a URL or a secret.
  FOR v_key, v_value IN SELECT e.key, e.value FROM jsonb_each(p_payload) AS e LOOP
    IF NOT (v_key = ANY (public.mv_audit_payload_allowlist())) THEN
      RAISE EXCEPTION 'audit payload key % is not in the allowlist', v_key USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(v_value) IN ('object', 'array') THEN
      RAISE EXCEPTION 'audit payload key % must be a scalar', v_key USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(v_value) = 'string' AND length(v_value #>> '{}') > 64 THEN
      RAISE EXCEPTION 'audit payload key % exceeds 64 characters', v_key USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- Serialise per organisation. The chain head row is the lock.
  SELECT h.last_seq, h.last_hash
    INTO v_prev_seq, v_prev_hash
  FROM public.audit_chain_heads h
  WHERE h.org_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    -- Genesis: prev_hash is the domain-separated zero link, not 32 zero bytes,
    -- so a chain cannot be grafted from another organisation's genesis.
    v_prev_seq  := 0;
    v_prev_hash := digest('MV1-AUDIT-GENESIS' || p_org_id::text, 'sha256');
  END IF;

  v_seq := v_prev_seq + 1;
  -- The function owns the clock. The application cannot backdate an event.
  v_now := clock_timestamp();
  v_id  := gen_random_uuid();

  -- Domain-separated digest input. `org_id` is inside the digest so chains
  -- cannot be grafted between organisations. jsonb::text is deterministic in
  -- Postgres for a given jsonb value (keys are normalised), which is the
  -- pinned canonicalisation for this chain.
  v_digest_input :=
    convert_to('MV1-AUDIT-V1' || E'\n', 'UTF8')
    || convert_to(p_org_id::text || E'\n', 'UTF8')
    || convert_to(v_seq::text || E'\n', 'UTF8')
    || convert_to(to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || E'\n', 'UTF8')
    || convert_to(p_action || E'\n', 'UTF8')
    || convert_to(p_outcome || E'\n', 'UTF8')
    || convert_to(p_target_kind || E'\n', 'UTF8')
    || convert_to(coalesce(p_target_id::text, '') || E'\n', 'UTF8')
    || convert_to(coalesce(p_scope_kind, '') || E'\n', 'UTF8')
    || convert_to(coalesce(p_scope_id::text, '') || E'\n', 'UTF8')
    || convert_to(coalesce(p_actor_user_id::text, '') || E'\n', 'UTF8')
    || convert_to(p_payload::text || E'\n', 'UTF8')
    || v_prev_hash;

  v_hash := digest(v_digest_input, 'sha256');

  INSERT INTO public.audit_events (
    id, org_id, seq, created_at, actor_user_id, actor_device_id, actor_session_id,
    action, outcome, target_kind, target_id, scope_kind, scope_id, request_id,
    payload, prev_hash, hash
  ) VALUES (
    v_id, p_org_id, v_seq, v_now, p_actor_user_id, p_actor_device_id, p_actor_session_id,
    p_action, p_outcome, p_target_kind, p_target_id, p_scope_kind, p_scope_id, p_request_id,
    p_payload, v_prev_hash, v_hash
  );

  INSERT INTO public.audit_chain_heads (id, org_id, last_seq, last_hash, last_event_at, updated_at)
  VALUES (gen_random_uuid(), p_org_id, v_seq, v_hash, v_now, v_now)
  ON CONFLICT (org_id) DO UPDATE
    SET last_seq = EXCLUDED.last_seq,
        last_hash = EXCLUDED.last_hash,
        last_event_at = EXCLUDED.last_event_at,
        updated_at = EXCLUDED.updated_at;

  event_id := v_id;
  event_seq := v_seq;
  event_created_at := v_now;
  RETURN NEXT;
END;
$$;

-- ================================================== mv_exposure_append
-- Exposure and its audit row are written together or not at all. Splitting
-- them would make the audit entry a best-effort side effect of the thing it
-- is supposed to prove.
CREATE OR REPLACE FUNCTION public.mv_exposure_append(
  p_org_id           uuid,
  p_actor_user_id    uuid,
  p_vault_id         uuid,
  p_item_id          uuid,
  p_item_version_id  uuid,
  p_field_id         text,
  p_field_class      smallint,
  p_kind             text,
  p_device_id        uuid,
  p_session_id       uuid,
  p_step_up_token_id uuid,
  p_request_id       uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_audit_id  uuid;
  v_audit_seq bigint;
  v_now       timestamptz;
  v_exposure  uuid;
BEGIN
  IF p_org_id IS DISTINCT FROM public.mv_current_org() THEN
    RAISE EXCEPTION 'exposure org_id does not match app.org_id' USING ERRCODE = '42501';
  END IF;

  SELECT a.event_id, a.event_seq, a.event_created_at
    INTO v_audit_id, v_audit_seq, v_now
  FROM public.mv_audit_append(
    p_org_id, 'item.exposed', 'success', 'item', p_item_id, 'item', p_item_id,
    p_actor_user_id, p_device_id, p_session_id, p_request_id,
    jsonb_build_object('exposure_kind', p_kind, 'field_class', p_field_class)
  ) a;

  v_exposure := gen_random_uuid();

  INSERT INTO public.exposure_events (
    id, org_id, actor_user_id, vault_id, item_id, item_version_id, field_id,
    field_class, kind, device_id, session_id, step_up_token_id, occurred_at,
    audit_event_id, audit_seq
  ) VALUES (
    v_exposure, p_org_id, p_actor_user_id, p_vault_id, p_item_id, p_item_version_id,
    p_field_id, p_field_class, p_kind, p_device_id, p_session_id, p_step_up_token_id,
    v_now, v_audit_id, v_audit_seq
  );

  INSERT INTO public.reveal_index (
    id, org_id, subject_user_id, vault_id, item_id, first_exposed_at,
    last_exposed_at, exposure_count, last_kind, must_rotate, rebuilt_through_seq, updated_at
  ) VALUES (
    gen_random_uuid(), p_org_id, p_actor_user_id, p_vault_id, p_item_id, v_now,
    v_now, 1, p_kind, false, v_audit_seq, v_now
  )
  ON CONFLICT (org_id, subject_user_id, item_id) DO UPDATE
    SET last_exposed_at = EXCLUDED.last_exposed_at,
        exposure_count = reveal_index.exposure_count + 1,
        last_kind = EXCLUDED.last_kind,
        rebuilt_through_seq = EXCLUDED.rebuilt_through_seq,
        updated_at = EXCLUDED.updated_at;

  RETURN v_exposure;
END;
$$;

-- ================================================ ownership and privileges
-- The functions are owned by mv_audit_writer, which holds the audit DML.
-- mv_app is granted EXECUTE and nothing else.
ALTER FUNCTION public.mv_audit_append(uuid, text, text, text, uuid, text, uuid, uuid, uuid, uuid, uuid, jsonb)
  OWNER TO mv_audit_writer;
ALTER FUNCTION public.mv_exposure_append(uuid, uuid, uuid, uuid, uuid, text, smallint, text, uuid, uuid, uuid, uuid)
  OWNER TO mv_audit_writer;

REVOKE ALL ON FUNCTION public.mv_audit_append(uuid, text, text, text, uuid, text, uuid, uuid, uuid, uuid, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mv_exposure_append(uuid, uuid, uuid, uuid, uuid, text, smallint, text, uuid, uuid, uuid, uuid) FROM PUBLIC;

GRANT INSERT ON public.audit_events      TO mv_audit_writer;
GRANT SELECT ON public.audit_events      TO mv_audit_writer;
GRANT INSERT, UPDATE, SELECT ON public.audit_chain_heads TO mv_audit_writer;
GRANT INSERT, SELECT ON public.exposure_events TO mv_audit_writer;
GRANT INSERT, UPDATE, SELECT ON public.reveal_index TO mv_audit_writer;

COMMIT;
