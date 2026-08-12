-- Conformance 07 — the classification manifest matches the schema BOTH WAYS.
--
-- Direction 1: every column in the schema appears in the manifest. A new
--              column arrives unclassified and the build fails, so nobody can
--              add a plaintext `username` column in a routine migration.
-- Direction 2: every manifest entry matches a real column. Without this, a
--              manifest slowly fills with entries for columns that were
--              renamed or dropped, and stops describing the database at all.
--
-- This two-way gate is the only thing that stops the classification decaying
-- on the first migration (plan §7).
--
-- The runner populates `mv_manifest` as a TEMP TABLE from
-- `@mv/contracts/classification` before executing this file.
SELECT
  '07_classification_two_way'                     AS check_name,
  format('%s.%s', c.relname, a.attname)           AS object_name,
  'column is not in the classification manifest'  AS detail
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND c.relispartition = false
  AND NOT EXISTS (
    SELECT 1 FROM mv_manifest m
    WHERE m.table_name = c.relname AND m.column_name = a.attname
  )

UNION ALL

SELECT
  '07_classification_two_way'                      AS check_name,
  format('%s.%s', m.table_name, m.column_name)     AS object_name,
  'manifest entry has no matching column'          AS detail
FROM mv_manifest m
WHERE NOT EXISTS (
  SELECT 1
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND c.relispartition = false
    AND c.relname = m.table_name
    AND a.attname = m.column_name
)

ORDER BY object_name;
