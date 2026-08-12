-- Conformance 08 — `mv_app` cannot write audit data, and cannot become the
-- role that can.
--
-- Three separate things have to hold, and all three are load-bearing:
--
--   1. `mv_app` holds no INSERT/UPDATE/DELETE/TRUNCATE on any audit table. If
--      it did, it could choose `seq`, `prev_hash` and `created_at`, and the
--      chain would prove nothing about the application.
--   2. `mv_app` is not a member of `mv_audit_writer`, directly or transitively.
--      A grant of that role turns rule 1 into one `SET ROLE` away from nothing.
--   3. `mv_app` does not have BYPASSRLS or SUPERUSER, which would make every
--      isolation policy decorative.
SELECT
  '08_audit_privileges'                                    AS check_name,
  format('%s:%s', t.table_name, p.privilege)               AS object_name,
  'mv_app holds a write privilege on an audit table'       AS detail
FROM unnest(ARRAY[
       'audit_events', 'audit_chain_heads', 'audit_checkpoints',
       'exposure_events', 'reveal_index'
     ]) AS t(table_name)
CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS p(privilege)
WHERE has_table_privilege('mv_app', format('public.%I', t.table_name), p.privilege)

UNION ALL

SELECT
  '08_audit_privileges'                                          AS check_name,
  'mv_app'                                                       AS object_name,
  'mv_app is a member of mv_audit_writer and can SET ROLE to it' AS detail
WHERE pg_has_role('mv_app', 'mv_audit_writer', 'MEMBER')

UNION ALL

SELECT
  '08_audit_privileges'                                          AS check_name,
  'mv_app'                                                       AS object_name,
  format('mv_app has %s', CASE WHEN r.rolsuper THEN 'SUPERUSER' ELSE 'BYPASSRLS' END) AS detail
FROM pg_roles r
WHERE r.rolname = 'mv_app' AND (r.rolsuper OR r.rolbypassrls)

ORDER BY object_name;
