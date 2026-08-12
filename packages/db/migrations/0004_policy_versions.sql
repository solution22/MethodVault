-- ============================================================================
-- 0004 — policy version registry.
--
-- Presets are NOT rows. `docs/05` proposed `roles` and `role_capabilities`
-- tables; those were dropped (plan R7) because a DB-writable
-- preset→capability map is a privilege-escalation surface: anyone with write
-- access silently redefines what every issued grant means.
--
-- What lives here is a REGISTRY, not a definition: which policy versions have
-- shipped, and the checksum of the frozen code constants each corresponds to.
-- The API refuses to start when `checksum` and `@mv/contracts` disagree, which
-- turns "someone edited a preset" into a boot failure rather than a quiet
-- reinterpretation of live grants.
--
-- Global, not tenant-scoped: a policy version is a property of the deployed
-- code, identical for every organisation. It is therefore also one of the four
-- declared non-tenant tables in the conformance runner.
-- ============================================================================

BEGIN;

CREATE TABLE public.policy_versions (
  version           integer     NOT NULL PRIMARY KEY CHECK (version >= 1),
  label             text        NOT NULL UNIQUE CHECK (label ~ '^mv-policy-v[0-9]+$'),
  -- Lowercase hex SHA-256 of canonicalPolicyDigestInput() in @mv/contracts.
  checksum          text        NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  capability_count  smallint    NOT NULL CHECK (capability_count >= 1),
  -- Bits that are permanently unavailable. Bit 2 is `autofill`, removed by
  -- decision D1 and RESERVED, so a future browser extension cannot collide
  -- with a capability number already baked into an issued grant.
  reserved_bitmask  bigint      NOT NULL CHECK (reserved_bitmask BETWEEN 0 AND 4294967295),
  -- Evidence copy of the 7 × 16 matrix as masks. The code is authoritative;
  -- this exists so an auditor reading only the database can see what a stamped
  -- grant meant at the time it was issued.
  preset_masks      jsonb       NOT NULL CHECK (jsonb_typeof(preset_masks) = 'object'),
  released_at       timestamptz NOT NULL,
  superseded_at     timestamptz,
  CONSTRAINT policy_versions_supersede_after_release CHECK (
    superseded_at IS NULL OR superseded_at >= released_at
  )
);

COMMENT ON TABLE public.policy_versions IS
  'Registry of shipped capability vocabularies. Never a definition: changing a preset ships a new row plus new code, never a row edit.';

-- Version 1 — must match @mv/contracts/presets exactly.
-- capability_count 16: `autofill` removed, bit 2 reserved (reserved_bitmask 4).
INSERT INTO public.policy_versions (
  version, label, checksum, capability_count, reserved_bitmask, preset_masks, released_at
) VALUES (
  1,
  'mv-policy-v1',
  '74f761bb04d2d91d6752c425c39948e716e09372109da9d4b10a33c4e503ea95',
  16,
  4,
  '{
     "no_access":   "0x00000000",
     "copy_only":   "0x0000005b",
     "view":        "0x0000017b",
     "edit":        "0x000001fb",
     "contributor": "0x00000ffb",
     "manager":     "0x0000dffb",
     "owner":       "0x0001fffb"
   }'::jsonb,
  timestamptz '2026-08-11T00:00:00Z'
);

-- Readable by everyone that can read anything; writable only by the migrator.
ALTER TABLE public.policy_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY mv_policy_versions_read ON public.policy_versions FOR SELECT USING (true);

COMMIT;
