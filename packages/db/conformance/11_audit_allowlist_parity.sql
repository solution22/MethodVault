-- Conformance 11 — the database audit allowlists match `@mv/contracts`.
--
-- The allowlist exists in two places for good reasons: the database enforces
-- it (so a direct SQL write still cannot store a vault name), and the contract
-- publishes it (so the API and the tests know what is permitted). Two copies
-- of a security control drift, and the drift direction that matters is the
-- database quietly widening.
--
-- The runner populates `mv_expected_allowlist(kind, value)` from
-- `@mv/contracts/enums` before executing this file.
WITH db_values AS (
  SELECT 'payload_key' AS kind, unnest(public.mv_audit_payload_allowlist()) AS value
  UNION ALL
  SELECT 'action', unnest(public.mv_audit_action_allowlist())
  UNION ALL
  SELECT 'target_kind', unnest(public.mv_audit_target_kind_allowlist())
)
SELECT
  '11_audit_allowlist_parity'                                        AS check_name,
  format('%s:%s', d.kind, d.value)                                   AS object_name,
  'value is in the database allowlist but not in @mv/contracts'      AS detail
FROM db_values d
WHERE NOT EXISTS (
  SELECT 1 FROM mv_expected_allowlist e WHERE e.kind = d.kind AND e.value = d.value
)

UNION ALL

SELECT
  '11_audit_allowlist_parity'                                        AS check_name,
  format('%s:%s', e.kind, e.value)                                   AS object_name,
  'value is in @mv/contracts but not in the database allowlist'      AS detail
FROM mv_expected_allowlist e
WHERE NOT EXISTS (
  SELECT 1 FROM db_values d WHERE d.kind = e.kind AND d.value = e.value
)

ORDER BY object_name;
