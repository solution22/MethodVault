-- Conformance 06 — no column default produces a timestamp.
--
-- The rule the plan states is "no DEFAULT now() on any column participating in
-- expiry logic". This check is deliberately STRICTER: no timestamp-producing
-- default anywhere.
--
-- The reason is that "participating in expiry logic" is not a property the
-- database can see, and it changes. A `created_at` that nobody expires today
-- becomes the input to a retention sweep next quarter, and by then the default
-- is load-bearing and nobody remembers it bypasses the clock port. Timestamps
-- come from the application's injectable Clock, which is how "an expiring
-- membership and an expiring grant both deny at T+1s" is provable without
-- waiting a second (Slice 1 criterion 23).
--
-- The single exception is deliberate and lives in code, not in a default:
-- `mv_audit_append` calls clock_timestamp() itself, precisely so the
-- application CANNOT choose an audit timestamp.
SELECT
  '06_no_clock_defaults'                                    AS check_name,
  format('%s.%s', c.relname, a.attname)                     AS object_name,
  format('default %s bypasses the injectable clock', pg_get_expr(ad.adbin, ad.adrelid)) AS detail
FROM pg_attrdef ad
JOIN pg_class c ON c.oid = ad.adrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = ad.adrelid AND a.attnum = ad.adnum
WHERE n.nspname = 'public'
  AND pg_get_expr(ad.adbin, ad.adrelid) ~*
      '(now\(\)|current_timestamp|current_date|localtimestamp|transaction_timestamp|statement_timestamp|clock_timestamp)'
ORDER BY c.relname, a.attname;
