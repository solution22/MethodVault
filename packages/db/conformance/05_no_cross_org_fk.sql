-- Conformance 05 — no foreign key crosses an organisation boundary, except
-- the two permitted targets: `users` and `organisation_memberships`.
--
-- Two rules, both required:
--
--   (a) Every FK whose TARGET is a tenant table must map `org_id -> org_id`.
--       `organisation_memberships` is a tenant table, so FKs to it are covered
--       by this rule and satisfy it via `(org_id, user_id)` — which is what
--       "permitted" means for it: permitted as a target, still composite.
--
--   (b) Every FK whose target is NOT a tenant table may only point at the
--       declared non-tenant allowlist. `users` is the genuine
--       cross-organisation exception: one human, many organisations.
--
-- Cross-organisation grants therefore do not exist and are not representable.
-- The authorisation matrix asserts this as an FK VIOLATION, not as an
-- application-layer rejection (plan §10) — the two are very different claims.
WITH fk AS (
  SELECT con.oid,
         con.conname,
         con.conrelid,
         con.confrelid,
         con.conkey,
         con.confkey,
         src.relname AS src_table,
         tgt.relname AS tgt_table
  FROM pg_constraint con
  JOIN pg_class src ON src.oid = con.conrelid
  JOIN pg_class tgt ON tgt.oid = con.confrelid
  JOIN pg_namespace n ON n.oid = src.relnamespace
  WHERE con.contype = 'f' AND n.nspname = 'public'
),
mapped AS (
  SELECT fk.oid,
         fk.conname,
         fk.src_table,
         fk.tgt_table,
         bool_or(sa.attname = 'org_id' AND ta.attname = 'org_id') AS maps_org_id
  FROM fk
  CROSS JOIN LATERAL generate_subscripts(fk.conkey, 1) AS i
  JOIN pg_attribute sa ON sa.attrelid = fk.conrelid  AND sa.attnum = fk.conkey[i]
  JOIN pg_attribute ta ON ta.attrelid = fk.confrelid AND ta.attnum = fk.confkey[i]
  GROUP BY fk.oid, fk.conname, fk.src_table, fk.tgt_table
)
-- (a) tenant target without an org_id -> org_id mapping
SELECT
  '05_no_cross_org_fk'                                             AS check_name,
  format('%s.%s', m.src_table, m.conname)                          AS object_name,
  format('FK to tenant table %s does not map org_id to org_id', m.tgt_table) AS detail
FROM mapped m
WHERE m.tgt_table <> ALL (public.mv_non_tenant_tables())
  AND NOT m.maps_org_id

UNION ALL

-- (b) non-tenant target outside the declared allowlist
SELECT
  '05_no_cross_org_fk'                                             AS check_name,
  format('%s.%s', m.src_table, m.conname)                          AS object_name,
  format('FK targets non-tenant table %s, which is not on the allowlist', m.tgt_table) AS detail
FROM mapped m
WHERE m.tgt_table = ANY (public.mv_non_tenant_tables())
  AND m.tgt_table <> ALL (ARRAY['organisations', 'users', 'policy_versions']::text[])

ORDER BY object_name;
