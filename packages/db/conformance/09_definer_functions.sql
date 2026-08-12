-- Conformance 09 — every SECURITY DEFINER function is pinned and correctly
-- owned.
--
-- A SECURITY DEFINER function without a pinned `search_path` is a privilege
-- escalation waiting for someone with CREATE on a schema: they shadow a table
-- or an operator the function calls and the function executes their code as
-- its owner.
--
-- The audit functions must additionally be owned by `mv_audit_writer`, because
-- the whole separation rests on the function's owner holding a privilege the
-- caller does not.
SELECT
  '09_definer_functions'                                              AS check_name,
  p.proname                                                           AS object_name,
  CASE
    WHEN p.proconfig IS NULL THEN 'SECURITY DEFINER function has no pinned search_path'
    ELSE format('search_path is %s, expected search_path=pg_catalog, public',
                array_to_string(p.proconfig, ' '))
  END                                                                 AS detail
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef
  AND (
    p.proconfig IS NULL
    OR NOT (p.proconfig @> ARRAY['search_path=pg_catalog, public'])
  )

UNION ALL

SELECT
  '09_definer_functions'                                              AS check_name,
  p.proname                                                           AS object_name,
  format('audit definer function is owned by %s, expected mv_audit_writer',
         pg_get_userbyid(p.proowner))                                 AS detail
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('mv_audit_append', 'mv_exposure_append')
  AND pg_get_userbyid(p.proowner) <> 'mv_audit_writer'

ORDER BY object_name;
