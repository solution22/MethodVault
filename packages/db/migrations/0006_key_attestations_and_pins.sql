-- ============================================================================
-- 0006 — key attestations and user key pins.
--
-- These two tables exist to answer the highest-severity previously-unaddressed
-- threat: **public-key substitution by the server** (plan §4 threat 1). If
-- sharing wraps to a recipient public key the server supplies, a malicious
-- server inserts its own and silently receives every future share.
--
-- The actual fix is key continuity, enforced in `user_public_keys` (0001):
-- publishing a key requires a signature from an existing active key of the
-- same user. These tables add the two detection layers around it —
-- attestation of where a key was generated, and client-side pinning of what a
-- user saw last time. Pinning and TOFU are detection after the fact; neither
-- is the control.
-- ============================================================================

BEGIN;

-- ======================================================= key_attestations
CREATE TABLE public.key_attestations (
  id                  uuid        NOT NULL,
  org_id              uuid        NOT NULL,
  user_id             uuid        NOT NULL,
  device_id           uuid        NOT NULL,
  public_key_id       uuid        NOT NULL,
  -- Slice 1 ships 'self_signed': the device key signs a statement over the new
  -- account key. WebAuthn packed attestation arrives with passkeys in 1.5.
  attestation_format  text        NOT NULL CHECK (attestation_format IN ('self_signed','webauthn_packed','none')),
  statement           bytea       NOT NULL CHECK (octet_length(statement) BETWEEN 32 AND 4096),
  signature           bytea       NOT NULL CHECK (octet_length(signature) BETWEEN 64 AND 256),
  verified            boolean     NOT NULL,
  verified_at         timestamptz,
  created_at          timestamptz NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, public_key_id, device_id),
  FOREIGN KEY (org_id, user_id)        REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (device_id, org_id)      REFERENCES public.devices (id, org_id),
  FOREIGN KEY (public_key_id, org_id)  REFERENCES public.user_public_keys (id, org_id),
  CONSTRAINT attestation_verified_has_time CHECK (verified = (verified_at IS NOT NULL))
);

-- ========================================================== user_key_pins
-- What a given user's client last accepted for a given counterparty. A change
-- without a valid continuity signature is an alertable event, not a silent
-- re-pin.
CREATE TABLE public.user_key_pins (
  id                     uuid        NOT NULL,
  org_id                 uuid        NOT NULL,
  pinning_user_id        uuid        NOT NULL,
  subject_user_id        uuid        NOT NULL,
  subject_public_key_id  uuid        NOT NULL,
  fingerprint            bytea       NOT NULL CHECK (octet_length(fingerprint) = 32),
  -- Position in the append-only organisation key log at the time of pinning.
  -- A client can detect a truncated or rewritten log by comparing this.
  key_log_seq            bigint      NOT NULL CHECK (key_log_seq >= 0),
  status                 text        NOT NULL CHECK (status IN ('active','superseded','rejected')),
  pinned_at              timestamptz NOT NULL,
  superseded_at          timestamptz,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, pinning_user_id, subject_public_key_id),
  FOREIGN KEY (org_id, pinning_user_id) REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (org_id, subject_user_id) REFERENCES public.organisation_memberships (org_id, user_id),
  FOREIGN KEY (subject_public_key_id, org_id) REFERENCES public.user_public_keys (id, org_id),
  CONSTRAINT pins_superseded_has_time CHECK ((status = 'superseded') = (superseded_at IS NOT NULL))
);

CREATE INDEX user_key_pins_subject_idx
  ON public.user_key_pins (org_id, subject_user_id, status);

-- ==================================================================== RLS
DO $rls$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['key_attestations','user_key_pins'] LOOP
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
