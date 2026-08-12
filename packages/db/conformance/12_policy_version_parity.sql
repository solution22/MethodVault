-- Conformance 12 — the `policy_versions` row matches the frozen code
-- constants in `@mv/contracts`.
--
-- Presets are code, not rows (plan R7). This table is a registry, and its only
-- job is to record which vocabulary a stamped grant was issued under. If the
-- registry and the code disagree, every grant carrying that `policy_version`
-- now means something the database cannot describe — so this is a boot-time
-- failure, not a warning.
--
-- The checksum covers the capability list, the bit assignment, the reserved
-- bits and all seven preset masks. Renumbering a capability changes it.
-- Removing `autofill`'s reservation changes it.
--
-- The runner populates `mv_expected_policy` from `@mv/contracts/presets`.
SELECT
  '12_policy_version_parity'                                       AS check_name,
  format('policy_versions:%s', e.version)                          AS object_name,
  'no policy_versions row for the version shipped in @mv/contracts' AS detail
FROM mv_expected_policy e
WHERE NOT EXISTS (SELECT 1 FROM public.policy_versions p WHERE p.version = e.version)

UNION ALL

SELECT
  '12_policy_version_parity'                                       AS check_name,
  format('policy_versions:%s', p.version)                          AS object_name,
  format('%s mismatch between the database and @mv/contracts',
         CASE
           WHEN p.label <> e.label                       THEN 'label'
           WHEN p.checksum <> e.checksum                 THEN 'checksum'
           WHEN p.capability_count <> e.capability_count THEN 'capability_count'
           ELSE 'reserved_bitmask'
         END)                                                      AS detail
FROM public.policy_versions p
JOIN mv_expected_policy e ON e.version = p.version
WHERE p.label <> e.label
   OR p.checksum <> e.checksum
   OR p.capability_count <> e.capability_count
   OR p.reserved_bitmask <> e.reserved_bitmask

ORDER BY object_name;
