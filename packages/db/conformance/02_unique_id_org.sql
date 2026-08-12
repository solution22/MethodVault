-- Conformance 02 — every tenant table has UNIQUE (id, org_id).
--
-- This constraint is what makes composite foreign keys possible, and composite
-- foreign keys are what make a cross-organisation reference unrepresentable.
-- Without it the isolation argument collapses to "the application is careful".
--
-- Declared exemption: a partitioned table cannot have a unique constraint that
-- omits its partition key, so tables listed in mv_partitioned_tenant_tables()
-- must instead carry UNIQUE (id, org_id, <partition key columns>) — no more, no
-- less. The exemption is a different required shape, not a skip.
WITH tenant AS (
  SELECT c.oid, c.relname, c.relkind
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND c.relispartition = false
    AND c.relname <> ALL (public.mv_non_tenant_tables())
),
partition_cols AS (
  SELECT t.oid,
         COALESCE(
           (
             SELECT array_agg(a.attname ORDER BY a.attname)
             FROM pg_partitioned_table p
             CROSS JOIN LATERAL unnest(p.partattrs::smallint[]) AS pa(attnum)
             JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = pa.attnum
             WHERE p.partrelid = t.oid
           ),
           ARRAY[]::name[]
         ) AS cols
  FROM tenant t
),
required AS (
  SELECT t.oid,
         t.relname,
         (
           SELECT array_agg(x ORDER BY x)
           FROM unnest(ARRAY['id'::name, 'org_id'::name] || pc.cols) AS u(x)
         ) AS required_cols
  FROM tenant t
  JOIN partition_cols pc ON pc.oid = t.oid
),
actual AS (
  SELECT con.conrelid AS oid,
         (
           SELECT array_agg(a.attname ORDER BY a.attname)
           FROM pg_attribute a
           WHERE a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
         ) AS cols
  FROM pg_constraint con
  WHERE con.contype IN ('u', 'p')
)
SELECT
  '02_unique_id_org'                                            AS check_name,
  r.relname                                                     AS object_name,
  format('no UNIQUE constraint on (%s)', array_to_string(r.required_cols, ', ')) AS detail
FROM required r
WHERE NOT EXISTS (
  SELECT 1 FROM actual a WHERE a.oid = r.oid AND a.cols = r.required_cols
)
ORDER BY r.relname;
