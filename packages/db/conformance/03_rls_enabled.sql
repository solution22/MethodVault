-- Conformance 03 — RLS enabled, FORCED, and backed by a policy that fails
-- closed when `app.org_id` is unset.
--
-- ENABLE alone is not enough: without FORCE, the table owner bypasses every
-- policy, and the owner is exactly the role a migration or a maintenance
-- script runs as. A policy that omits WITH CHECK is also not enough: it would
-- let a row be written into another organisation while preventing it from
-- being read back, which is worse than no policy because it looks like one.
--
-- RLS is a TRIPWIRE, never the encryption boundary (CLAUDE.md §65). Its value
-- is that a forgotten `SET LOCAL app.org_id` raises instead of matching every
-- row.
SELECT
  '03_rls_enabled'  AS check_name,
  c.relname         AS object_name,
  CASE
    WHEN NOT c.relrowsecurity     THEN 'row level security is not enabled'
    WHEN NOT c.relforcerowsecurity THEN 'row level security is not FORCED (the owner bypasses it)'
    WHEN pol.polname IS NULL      THEN 'no isolation policy'
    WHEN pol.polwithcheck IS NULL THEN 'isolation policy has no WITH CHECK clause'
    ELSE 'isolation policy does not reference mv_current_org()'
  END               AS detail
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_policy pol
       ON pol.polrelid = c.oid
      AND pol.polname = 'mv_org_isolation'
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND c.relispartition = false
  AND c.relname <> ALL (public.mv_rls_exempt_tables())
  AND (
    NOT c.relrowsecurity
    OR NOT c.relforcerowsecurity
    OR pol.polname IS NULL
    OR pol.polwithcheck IS NULL
    OR pg_get_expr(pol.polqual, pol.polrelid) NOT LIKE '%mv_current_org%'
  )
ORDER BY c.relname;
