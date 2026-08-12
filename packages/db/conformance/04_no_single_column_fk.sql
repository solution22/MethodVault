-- Conformance 04 — no single-column foreign key to a tenant table.
--
-- A single-column FK to a tenant table is the whole bug class: it says "this
-- row points at that row" without saying "in the same organisation". The
-- database will happily accept a pointer across the boundary, and the only
-- thing standing between a client and another client's data becomes
-- application code.
--
-- Single-column FKs to the four non-tenant tables are fine and expected —
-- `org_id -> organisations(id)` and `*_user_id -> users(id)` are the two
-- permitted cross-organisation references (plan §7).
SELECT
  '04_no_single_column_fk'                                        AS check_name,
  format('%s.%s', src.relname, con.conname)                       AS object_name,
  format('single-column FK to tenant table %s', tgt.relname)      AS detail
FROM pg_constraint con
JOIN pg_class src ON src.oid = con.conrelid
JOIN pg_class tgt ON tgt.oid = con.confrelid
JOIN pg_namespace n ON n.oid = src.relnamespace
WHERE con.contype = 'f'
  AND n.nspname = 'public'
  AND array_length(con.conkey, 1) = 1
  AND tgt.relname <> ALL (public.mv_non_tenant_tables())
ORDER BY src.relname, con.conname;
