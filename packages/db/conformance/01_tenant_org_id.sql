-- Conformance 01 — every tenant table carries `org_id uuid NOT NULL`.
--
-- "Tenant table" is defined by SUBTRACTION, not by an opt-in list: every base
-- or partitioned table in `public` except the four declared in
-- mv_non_tenant_tables(). A new table that forgets `org_id` therefore fails
-- this check by default, which is the opposite of a registry that someone
-- forgets to update.
SELECT
  '01_tenant_org_id'                                   AS check_name,
  c.relname                                            AS object_name,
  CASE
    WHEN a.attname IS NULL THEN 'no org_id column'
    WHEN NOT a.attnotnull THEN 'org_id is nullable'
    ELSE 'org_id is not uuid'
  END                                                  AS detail
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_attribute a
       ON a.attrelid = c.oid
      AND a.attname = 'org_id'
      AND a.attnum > 0
      AND NOT a.attisdropped
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND c.relispartition = false
  AND c.relname <> ALL (public.mv_non_tenant_tables())
  AND (
    a.attname IS NULL
    OR NOT a.attnotnull
    OR a.atttypid <> 'uuid'::regtype
  )
ORDER BY c.relname;
