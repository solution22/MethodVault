-- ============================================================================
-- 0008 — privileges, supplementary indexes, RLS verification, conformance
--        fixtures.
--
-- Privileges are granted explicitly, table by table. There are deliberately no
-- `ALTER DEFAULT PRIVILEGES` rules: a default grant would silently hand
-- `mv_app` write access to the next audit-shaped table somebody adds, which is
-- the exact failure this schema is built to prevent.
--
-- The migration ends by re-asserting the isolation pattern and raising if any
-- tenant table is missing it. That check runs at migration time as well as in
-- CI, because a table created without RLS between two CI runs is a live
-- cross-client exposure, not a lint finding.
-- ============================================================================

BEGIN;

-- ============================================== conformance shared fixtures
-- One definition of "which tables are exempt", read by the SQL checks, the
-- runner and this migration. An exemption that is not in this function does
-- not exist.
CREATE OR REPLACE FUNCTION public.mv_non_tenant_tables()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  -- organisations : IS the tenant, so it has no org_id.
  -- users         : one human, many organisations. One of the two permitted
  --                 cross-organisation FK targets (plan §7).
  -- policy_versions: a property of the deployed code, identical for all orgs.
  -- mv_migrations : schema infrastructure.
  SELECT ARRAY['organisations','users','policy_versions','mv_migrations']::text[];
$$;

CREATE OR REPLACE FUNCTION public.mv_rls_exempt_tables()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  -- `users` is the only table readable without an organisation context, because
  -- authentication by email necessarily precedes organisation selection. The
  -- cost is stated in the leakage budget (ADR 0008): a compromised application
  -- role can enumerate every user's email address. It cannot reach any
  -- organisation's rows, keys or ciphertext without a valid app.org_id.
  -- `policy_versions` and `mv_migrations` hold no client data.
  SELECT ARRAY['users','policy_versions','mv_migrations']::text[];
$$;

CREATE OR REPLACE FUNCTION public.mv_partitioned_tenant_tables()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $$
  -- Postgres requires the partition key in every unique constraint, so these
  -- tables satisfy the isolation pattern with UNIQUE (id, org_id, <partition
  -- key>) instead of UNIQUE (id, org_id). Acceptable only because their ids
  -- are generated inside a SECURITY DEFINER function, never supplied by the
  -- application.
  SELECT ARRAY['audit_events']::text[];
$$;

-- ================================================== supplementary indexes
-- Query shapes the resolver and the index bundle depend on. Kept here rather
-- than beside each table so the access-path surface is reviewable in one place.
CREATE INDEX vaults_org_created_idx ON public.vaults (org_id, created_at DESC) WHERE status = 'active';
CREATE INDEX collections_vault_idx ON public.collections (org_id, vault_id) WHERE status = 'active';
CREATE INDEX item_field_envelopes_class_idx
  ON public.item_field_envelopes (org_id, item_version_id, field_class);
CREATE INDEX key_envelopes_protected_idx
  ON public.key_envelopes (org_id, protected_key_kind, protected_vault_key_id)
  WHERE revoked_at IS NULL;
CREATE INDEX user_public_keys_keylog_idx ON public.user_public_keys (org_id, key_log_seq);
CREATE INDEX audit_checkpoints_range_idx ON public.audit_checkpoints (org_id, from_seq, to_seq);

-- ============================================================== privileges
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

-- Revoke EXECUTE from PUBLIC on OUR functions only.
--
-- `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC` would be the
-- obvious line and it is wrong: pgcrypto and citext install their functions
-- and operators into `public` too, so it would strip `digest()` from
-- mv_audit_writer — breaking the audit chain — and citext comparison from
-- everyone. Scope the revoke to the `mv_` prefix.
DO $revoke_funcs$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'mv\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn.sig);
  END LOOP;
END
$revoke_funcs$;

GRANT USAGE ON SCHEMA public TO mv_app;
GRANT USAGE ON SCHEMA public TO mv_audit_writer;

-- Read-only, everywhere the application may look at all.
GRANT SELECT ON
  public.organisations,
  public.users,
  public.policy_versions
TO mv_app;

-- Full row lifecycle on the organisation's own data. `users` and
-- `organisations` get UPDATE separately because profile and lifecycle changes
-- are legitimate; neither gets DELETE.
GRANT UPDATE ON public.users TO mv_app;
GRANT UPDATE ON public.organisations TO mv_app;
GRANT INSERT ON public.users TO mv_app;
GRANT INSERT ON public.organisations TO mv_app;

GRANT SELECT, INSERT, UPDATE ON
  public.organisation_memberships,
  public.devices,
  public.auth_sessions,
  public.user_public_keys,
  public.user_private_keys,
  public.org_directory_keys,
  public.org_recovery_keys,
  public.groups,
  public.group_memberships,
  public.vaults,
  public.vault_keys,
  public.collections,
  public.items,
  public.item_versions,
  public.item_field_envelopes,
  public.envelope_nonces,
  public.key_envelopes,
  public.key_attestations,
  public.user_key_pins,
  public.access_requests,
  public.access_grants,
  public.access_approvals,
  public.org_policies,
  public.idempotency_keys,
  public.step_up_tokens
TO mv_app;

-- DELETE is granted on exactly two tables, both of which are caches with a
-- hard expiry. Everything else is soft-deleted, because a deleted row cannot
-- be audited and a deleted envelope cannot be recovered.
GRANT DELETE ON public.idempotency_keys, public.step_up_tokens TO mv_app;

-- The audit surface: SELECT only. Slice 1 criterion 13 asserts exactly this.
GRANT SELECT ON
  public.audit_events,
  public.audit_chain_heads,
  public.audit_checkpoints,
  public.exposure_events,
  public.reveal_index
TO mv_app;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON
  public.audit_events,
  public.audit_chain_heads,
  public.audit_checkpoints,
  public.exposure_events,
  public.reveal_index
FROM mv_app;

GRANT EXECUTE ON FUNCTION public.mv_current_org() TO mv_app, mv_audit_writer;
GRANT EXECUTE ON FUNCTION public.mv_list_memberships_for_user(uuid) TO mv_app;
GRANT EXECUTE ON FUNCTION public.mv_audit_append(uuid, text, text, text, uuid, text, uuid, uuid, uuid, uuid, uuid, jsonb) TO mv_app;
GRANT EXECUTE ON FUNCTION public.mv_exposure_append(uuid, uuid, uuid, uuid, uuid, text, smallint, text, uuid, uuid, uuid, uuid) TO mv_app;
GRANT EXECUTE ON FUNCTION public.mv_non_tenant_tables() TO mv_app;
GRANT EXECUTE ON FUNCTION public.mv_rls_exempt_tables() TO mv_app;
GRANT EXECUTE ON FUNCTION public.mv_partitioned_tenant_tables() TO mv_app;
GRANT EXECUTE ON FUNCTION public.mv_audit_payload_allowlist() TO mv_app;
GRANT EXECUTE ON FUNCTION public.mv_audit_action_allowlist() TO mv_app;
GRANT EXECUTE ON FUNCTION public.mv_audit_target_kind_allowlist() TO mv_app;

-- ================================================ migration-time tripwire
-- The same assertions the conformance runner makes, run here so a schema that
-- violates the pattern cannot be deployed at all — not merely flagged later.
DO $verify$
DECLARE
  offender text;
  problems text[] := ARRAY[]::text[];
BEGIN
  -- 1. org_id NOT NULL on every tenant table.
  FOR offender IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r','p')
      AND c.relispartition = false
      AND c.relname <> ALL (public.mv_non_tenant_tables())
      AND NOT EXISTS (
        SELECT 1 FROM pg_attribute a
        WHERE a.attrelid = c.oid AND a.attname = 'org_id'
          AND a.attnum > 0 AND NOT a.attisdropped AND a.attnotnull
      )
  LOOP
    problems := problems || format('%s: missing org_id NOT NULL', offender);
  END LOOP;

  -- 2. RLS enabled and forced.
  FOR offender IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r','p')
      AND c.relispartition = false
      AND c.relname <> ALL (public.mv_rls_exempt_tables())
      AND NOT (c.relrowsecurity AND c.relforcerowsecurity)
  LOOP
    problems := problems || format('%s: row level security not enabled and forced', offender);
  END LOOP;

  -- 3. No DEFAULT now() anywhere. A Postgres default bypasses the injectable
  --    clock and would silently defeat every expiry test.
  FOR offender IN
    SELECT format('%s.%s', c.relname, a.attname)
    FROM pg_attrdef ad
    JOIN pg_class c ON c.oid = ad.adrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = ad.adrelid AND a.attnum = ad.adnum
    WHERE n.nspname = 'public'
      AND pg_get_expr(ad.adbin, ad.adrelid) ~*
          '(now\(\)|current_timestamp|current_date|localtimestamp|transaction_timestamp|statement_timestamp|clock_timestamp)'
  LOOP
    problems := problems || format('%s: timestamp default bypasses the injectable clock', offender);
  END LOOP;

  IF array_length(problems, 1) > 0 THEN
    RAISE EXCEPTION E'schema conformance failed:\n  %', array_to_string(problems, E'\n  ');
  END IF;
END
$verify$;

COMMIT;
