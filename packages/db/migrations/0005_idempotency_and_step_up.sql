-- ============================================================================
-- 0005 — idempotency keys and step-up tokens.
--
-- Both tables are entirely about expiry, which is exactly why neither has a
-- single `DEFAULT now()`. Timestamps arrive from the application's injectable
-- clock. A database default here would make "prove the token is dead at
-- T+301s" untestable without actually waiting 301 seconds, so the tests would
-- be quietly deleted and the expiry would go unverified.
-- ============================================================================

BEGIN;

-- ======================================================= idempotency_keys
-- One key per USER INTENT, reused across automatic retries.
--
-- The fingerprint must be computed over bytes that are stable across retries.
-- The client must not re-encrypt on retry — a fresh nonce would change the
-- payload and every legitimate retry would falsely 409 (plan §9). This table
-- stores the fingerprint, not the request.
CREATE TABLE public.idempotency_keys (
  id                  uuid        NOT NULL,
  org_id              uuid        NOT NULL REFERENCES public.organisations (id),
  user_id             uuid        NOT NULL,
  idempotency_key     uuid        NOT NULL,
  -- The ROUTE TEMPLATE, e.g. 'POST /api/v1/vaults/{vaultId}/items'. Never the
  -- concrete URL: a URL carries ids and would put resource identity in a
  -- column nobody classified.
  endpoint            text        NOT NULL CHECK (length(endpoint) BETWEEN 1 AND 200),
  request_fingerprint bytea       NOT NULL CHECK (octet_length(request_fingerprint) = 32),
  state               text        NOT NULL CHECK (state IN ('in_progress','completed')),
  response_status     smallint    CHECK (response_status IS NULL OR response_status BETWEEN 100 AND 599),
  -- The replayed response body. It can contain ciphertext envelopes, so it is
  -- classified as encrypted secret content and is subject to the same
  -- retention and purge rules as an item version.
  response_body       bytea       CHECK (response_body IS NULL OR octet_length(response_body) <= 1048576),
  response_etag       text        CHECK (response_etag IS NULL OR length(response_etag) <= 64),
  created_at          timestamptz NOT NULL,
  completed_at        timestamptz,
  expires_at          timestamptz NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, user_id, idempotency_key),
  FOREIGN KEY (org_id, user_id) REFERENCES public.organisation_memberships (org_id, user_id),
  CONSTRAINT idempotency_completed_consistent CHECK (
    (state = 'completed') = (completed_at IS NOT NULL AND response_status IS NOT NULL)
  ),
  CONSTRAINT idempotency_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE INDEX idempotency_expiry_idx ON public.idempotency_keys (expires_at);

-- ========================================================== step_up_tokens
-- Two tiers (plan §9):
--   tier 1 — a 5-minute elevated session scoped to the organisation, hard
--            expiry, no sliding window, with a server-side operation budget.
--   tier 2 — a SINGLE-USE token bound to action + resource + request
--            fingerprint, 120 s, consumed atomically. No elevated session is
--            accepted for a tier-2 operation.
--
-- Elevated state lives server-side only. The client never holds an "I am
-- elevated" flag, which is why there is a token_hash column and no token
-- column.
CREATE TABLE public.step_up_tokens (
  id                  uuid        NOT NULL,
  org_id              uuid        NOT NULL,
  user_id             uuid        NOT NULL,
  session_id          uuid        NOT NULL,
  device_id           uuid        NOT NULL,
  tier                smallint    NOT NULL CHECK (tier IN (1, 2)),
  factor              text        NOT NULL CHECK (factor IN ('master_password','webauthn')),
  token_hash          bytea       NOT NULL CHECK (octet_length(token_hash) = 32),
  -- Tier 2 binding.
  bound_action        text        CHECK (bound_action IS NULL OR length(bound_action) BETWEEN 1 AND 64),
  bound_resource_kind text        CHECK (bound_resource_kind IN ('org','vault','collection','item')),
  bound_resource_id   uuid,
  request_fingerprint bytea       CHECK (request_fingerprint IS NULL OR octet_length(request_fingerprint) = 32),
  -- Tier 1 budget. Converts an unbounded time window into a bounded,
  -- individually audited set of operations, and produces the volume signal the
  -- threat model wants for exfiltration alerting for free.
  budget_total        smallint    CHECK (budget_total IS NULL OR budget_total BETWEEN 1 AND 100),
  budget_used         smallint    NOT NULL CHECK (budget_used >= 0),
  issued_at           timestamptz NOT NULL,
  expires_at          timestamptz NOT NULL,
  consumed_at         timestamptz,
  revoked_at          timestamptz,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (token_hash),
  FOREIGN KEY (org_id, user_id)   REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (session_id, org_id) REFERENCES public.auth_sessions (id, org_id),
  FOREIGN KEY (device_id, org_id)  REFERENCES public.devices (id, org_id),
  CONSTRAINT step_up_expiry_after_issue CHECK (expires_at > issued_at),
  CONSTRAINT step_up_budget_within_total CHECK (budget_total IS NULL OR budget_used <= budget_total),
  -- Tier 2 is single use and fully bound. Not "should be" — cannot be otherwise.
  CONSTRAINT step_up_tier2_single_use CHECK (
    tier <> 2 OR (
      budget_total = 1
      AND bound_action IS NOT NULL
      AND bound_resource_kind IS NOT NULL
      AND bound_resource_id IS NOT NULL
      AND request_fingerprint IS NOT NULL
    )
  ),
  CONSTRAINT step_up_tier1_unbound CHECK (
    tier <> 1 OR (bound_action IS NULL AND request_fingerprint IS NULL AND budget_total IS NOT NULL)
  )
);

CREATE INDEX step_up_active_idx ON public.step_up_tokens (org_id, user_id, expires_at)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;

-- Now that step_up_tokens exists, close the loop on exposure attribution: an
-- exposure that claims a step-up must point at a real, same-organisation token.
ALTER TABLE public.exposure_events
  ADD CONSTRAINT exposure_events_step_up_fk
  FOREIGN KEY (step_up_token_id, org_id) REFERENCES public.step_up_tokens (id, org_id);

-- ==================================================================== RLS
DO $rls$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['idempotency_keys','step_up_tokens'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY mv_org_isolation ON public.%I USING (org_id = public.mv_current_org()) WITH CHECK (org_id = public.mv_current_org())',
      t
    );
  END LOOP;
END
$rls$;

COMMIT;
