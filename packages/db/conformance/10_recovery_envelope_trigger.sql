-- Conformance 10 — the recovery-envelope invariant is a DEFERRED CONSTRAINT
-- TRIGGER, not an ordinary one.
--
-- Plan §5.6 and Slice 1 criterion 19: a `vault_keys` row that reaches COMMIT
-- without a live `org_recovery` envelope must raise, for BOTH the index and
-- the content key.
--
-- The deferral is the substance, not a detail. A non-deferred trigger would
-- fire before the envelope row exists — the key must be inserted before it can
-- be wrapped — so it would either reject every legitimate vault creation or,
-- more likely, be quietly removed. Only a constraint trigger deferred to
-- COMMIT can express "by the end of this transaction".
--
-- This is the single rule that stops individual account loss from destroying a
-- client vault, so it is checked structurally rather than by trusting that a
-- test exercised it.
SELECT
  '10_recovery_envelope_trigger'  AS check_name,
  expected.trigger_name           AS object_name,
  CASE
    WHEN t.tgname IS NULL     THEN 'trigger is missing'
    WHEN t.tgconstraint = 0   THEN 'trigger is not a CONSTRAINT TRIGGER'
    WHEN NOT t.tgdeferrable   THEN 'constraint trigger is not DEFERRABLE'
    WHEN NOT t.tginitdeferred THEN 'constraint trigger is not INITIALLY DEFERRED'
    ELSE 'trigger is disabled'
  END                             AS detail
FROM (
  VALUES
    ('mv_vault_keys_require_recovery_envelope', 'vault_keys'),
    ('mv_key_envelopes_keep_recovery',          'key_envelopes')
) AS expected(trigger_name, table_name)
LEFT JOIN pg_class c
       ON c.relname = expected.table_name
LEFT JOIN pg_namespace n
       ON n.oid = c.relnamespace AND n.nspname = 'public'
LEFT JOIN pg_trigger t
       ON t.tgrelid = c.oid
      AND t.tgname = expected.trigger_name
      AND NOT t.tgisinternal
WHERE t.tgname IS NULL
   OR t.tgconstraint = 0
   OR NOT t.tgdeferrable
   OR NOT t.tginitdeferred
   OR t.tgenabled = 'D'
ORDER BY object_name;
