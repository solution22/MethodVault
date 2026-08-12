-- ============================================================================
-- 0002 — vaults, vault keys, collections, items, versions, field envelopes,
--        key envelopes, and the recovery-envelope invariant.
--
-- The shape of this migration is dictated by three rulings:
--
--   L2  vault and collection NAMES are class-1 envelopes under that vault's
--       INDEX key, not under an organisation-wide metadata key. A member who
--       cannot open a vault cannot decrypt its name.
--   L3  each vault has TWO keys: an index key (classes 1–2) and a content key
--       (class 3). This makes per-field withholding cryptographic rather than
--       merely server-enforced.
--   §5.6 every vault key is additionally wrapped to the organisation's
--       recovery key AT CREATION, enforced by a deferred constraint trigger
--       that raises at COMMIT. Structural, not a code path anyone can forget.
--
-- `items` has no name, username or URL column. There is nowhere to put one.
-- ============================================================================

BEGIN;

-- ================================================================== vaults
CREATE TABLE public.vaults (
  id                 uuid        NOT NULL,
  org_id             uuid        NOT NULL REFERENCES public.organisations (id),
  kind               text        NOT NULL CHECK (kind IN ('internal','client_primary','client_secondary','handover','temporary')),
  -- Class-1 envelope under THIS vault's index key (adjudication L2).
  name_envelope      bytea       NOT NULL CHECK (octet_length(name_envelope) BETWEEN 45 AND 4124),
  -- Blind uniqueness token under the ORGANISATION DIRECTORY bidx key — not the
  -- vault index key. Uniqueness must be comparable across vaults, and vaults
  -- do not share an index key, so the token cannot be keyed per vault. The
  -- leak is equality of vault names within one organisation, to holders of the
  -- directory key (plan §7 leakage budget).
  name_bidx          bytea       NOT NULL CHECK (octet_length(name_bidx) = 32),
  directory_key_id   uuid        NOT NULL,
  status             text        NOT NULL CHECK (status IN ('active','archived')),
  created_at         timestamptz NOT NULL,
  updated_at         timestamptz NOT NULL,
  archived_at        timestamptz,
  created_by_user_id uuid        NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, name_bidx),
  FOREIGN KEY (directory_key_id, org_id) REFERENCES public.org_directory_keys (id, org_id)
);

COMMENT ON TABLE public.vaults IS
  'Vault names are ciphertext. Server-side name ordering is impossible by design; the ≤500 vaults per org are fetched whole and sorted client-side.';

-- ============================================================== vault_keys
-- No key material is stored here. A vault key exists as a row plus a set of
-- `key_envelopes` wrapping it to recipients; the unwrapped bytes exist only on
-- an authorised client.
CREATE TABLE public.vault_keys (
  id                 uuid        NOT NULL,
  org_id             uuid        NOT NULL,
  vault_id           uuid        NOT NULL,
  kind               text        NOT NULL CHECK (kind IN ('index','content')),
  key_version        integer     NOT NULL CHECK (key_version >= 1),
  status             text        NOT NULL CHECK (status IN ('active','retired','compromised')),
  created_at         timestamptz NOT NULL,
  retired_at         timestamptz,
  created_by_user_id uuid        NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, vault_id, kind, key_version),
  -- Needed as an FK target so envelope rows can pin (key, kind) together and a
  -- class-3 envelope cannot claim an index key.
  UNIQUE (id, org_id, kind),
  FOREIGN KEY (vault_id, org_id) REFERENCES public.vaults (id, org_id)
);

CREATE UNIQUE INDEX vault_keys_active_uidx
  ON public.vault_keys (org_id, vault_id, kind) WHERE status = 'active';

-- ============================================================= collections
CREATE TABLE public.collections (
  id                   uuid        NOT NULL,
  org_id               uuid        NOT NULL,
  vault_id             uuid        NOT NULL,
  parent_collection_id uuid,
  -- Class-1 envelope under the vault index key.
  name_envelope        bytea       NOT NULL CHECK (octet_length(name_envelope) BETWEEN 45 AND 4124),
  -- Blind uniqueness token under the vault index bidx key: uniqueness is only
  -- required within one vault, and that vault's members all hold the key.
  name_bidx            bytea       NOT NULL CHECK (octet_length(name_bidx) = 32),
  index_key_id         uuid        NOT NULL,
  -- Pins the referenced key's kind into the foreign key itself. A foreign key
  -- cannot contain a literal, so the literal becomes a CHECK-frozen column: a
  -- collection name can then only ever reference an INDEX key, structurally.
  index_key_kind       text        NOT NULL DEFAULT 'index' CHECK (index_key_kind = 'index'),
  -- Resolution ancestry is [org, vault, collection, item] with depth ≤ 4
  -- (plan §6), which caps collections at exactly one level in MVP. The column
  -- and the self-reference exist so nesting later is a CHECK change.
  depth                smallint    NOT NULL CHECK (depth = 1),
  status               text        NOT NULL CHECK (status IN ('active','deleted')),
  created_at           timestamptz NOT NULL,
  updated_at           timestamptz NOT NULL,
  deleted_at           timestamptz,
  created_by_user_id   uuid        NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, vault_id, name_bidx),
  FOREIGN KEY (vault_id, org_id) REFERENCES public.vaults (id, org_id),
  FOREIGN KEY (parent_collection_id, org_id) REFERENCES public.collections (id, org_id),
  FOREIGN KEY (index_key_id, org_id, index_key_kind) REFERENCES public.vault_keys (id, org_id, kind),
  CONSTRAINT collections_depth_one_has_no_parent CHECK (
    (depth = 1) = (parent_collection_id IS NULL)
  )
);

-- =================================================================== items
-- No name. No username. No URL. Those are class-2 fields inside the version's
-- index envelope, which the server cannot read.
CREATE TABLE public.items (
  id                 uuid        NOT NULL,
  org_id             uuid        NOT NULL,
  vault_id           uuid        NOT NULL,
  collection_id      uuid,
  type               text        NOT NULL CHECK (type IN ('login','api_key','secure_note','licence','server','database','recovery_code','totp')),
  ownership          text        NOT NULL CHECK (ownership IN ('client_owned','method_managed','method_owned','joint_operational','temporary')),
  sensitivity        text        NOT NULL CHECK (sensitivity IN ('standard','high','critical')),
  -- Forward compatibility for Stage 3 per-item keys. Unused in Slice 1; it
  -- exists from migration 0002 so that sharing a single credential to a portal
  -- user later is not a migration of a table holding millions of rows.
  content_key_id     uuid,
  content_key_kind   text        NOT NULL DEFAULT 'content' CHECK (content_key_kind = 'content'),
  revision           integer     NOT NULL CHECK (revision >= 1),
  current_version_id uuid,
  -- Expiry-bearing. No DEFAULT: rotation due dates come from the injectable
  -- clock, and a database default would make the expiry tests untestable.
  rotation_due_at    timestamptz,
  created_at         timestamptz NOT NULL,
  updated_at         timestamptz NOT NULL,
  deleted_at         timestamptz,
  created_by_user_id uuid        NOT NULL REFERENCES public.users (id),
  updated_by_user_id uuid        NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  FOREIGN KEY (vault_id, org_id) REFERENCES public.vaults (id, org_id),
  FOREIGN KEY (collection_id, org_id) REFERENCES public.collections (id, org_id),
  FOREIGN KEY (content_key_id, org_id, content_key_kind) REFERENCES public.vault_keys (id, org_id, kind)
);

CREATE INDEX items_vault_idx ON public.items (org_id, vault_id, deleted_at);
CREATE INDEX items_collection_idx ON public.items (org_id, collection_id) WHERE collection_id IS NOT NULL;
CREATE INDEX items_rotation_idx ON public.items (org_id, rotation_due_at) WHERE rotation_due_at IS NOT NULL;

-- ========================================================== item_versions
-- `id` IS the `version_id`: a client-generated UUIDv7, bound into every
-- envelope's AAD. The client cannot know a server-assigned ordinal before it
-- POSTs, so the server keeps `version_no` as a separate, non-AAD column and
-- `UNIQUE (org_id, item_id, id)` doubles as the replay guard.
CREATE TABLE public.item_versions (
  id                 uuid        NOT NULL,
  org_id             uuid        NOT NULL,
  item_id            uuid        NOT NULL,
  version_no         integer     NOT NULL CHECK (version_no >= 1),
  prev_version_id    uuid,
  -- The single class-1/2 index envelope, stored inline. Exactly one per
  -- version; the API rejects a version carrying none or more than one.
  index_envelope     bytea       NOT NULL CHECK (octet_length(index_envelope) BETWEEN 45 AND 65580),
  index_key_id       uuid        NOT NULL,
  index_key_kind     text        NOT NULL DEFAULT 'index' CHECK (index_key_kind = 'index'),
  -- Ed25519 detached signature over the domain-separated version struct
  -- (plan §5.4). `merkle_root` is a Merkle root over per-field leaves, NOT a
  -- flat digest, so a reader withheld class-3 fields can still verify the
  -- signature from supplied leaf hashes and a REMOVED field is detectable
  -- (adjudication L1).
  author_key_id      uuid        NOT NULL,
  signature          bytea       NOT NULL CHECK (octet_length(signature) = 64),
  merkle_root        bytea       NOT NULL CHECK (octet_length(merkle_root) = 32),
  client_ts_ms       bigint      NOT NULL CHECK (client_ts_ms >= 0),
  field_count        smallint    NOT NULL CHECK (field_count BETWEEN 0 AND 64),
  total_bytes        integer     NOT NULL CHECK (total_bytes BETWEEN 0 AND 1048576),
  created_at         timestamptz NOT NULL,
  created_by_user_id uuid        NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, item_id, version_no),
  UNIQUE (org_id, item_id, id),
  FOREIGN KEY (item_id, org_id) REFERENCES public.items (id, org_id),
  FOREIGN KEY (prev_version_id, org_id) REFERENCES public.item_versions (id, org_id),
  FOREIGN KEY (index_key_id, org_id, index_key_kind) REFERENCES public.vault_keys (id, org_id, kind),
  FOREIGN KEY (author_key_id, org_id) REFERENCES public.user_public_keys (id, org_id)
);

CREATE INDEX item_versions_item_idx ON public.item_versions (org_id, item_id, version_no DESC);

-- Circular by nature: an item points at its current version, a version points
-- at its item. Deferrable so both can be inserted in one transaction.
ALTER TABLE public.items
  ADD CONSTRAINT items_current_version_fk
  FOREIGN KEY (current_version_id, org_id)
  REFERENCES public.item_versions (id, org_id)
  DEFERRABLE INITIALLY DEFERRED;

-- =================================================== item_field_envelopes
-- One row per class-3/4 field of one version. Class 1/2 lives inline on the
-- version; putting it here too would give the server two places to look and
-- the client two things to reconcile.
CREATE TABLE public.item_field_envelopes (
  id                 uuid        NOT NULL,
  org_id             uuid        NOT NULL,
  item_version_id    uuid        NOT NULL,
  item_id            uuid        NOT NULL,
  -- A registry name for the item's type, or a UUID for a custom field. NEVER a
  -- label: a field_id of 'AWS root password' would be plaintext leakage in a
  -- column classified as operational metadata.
  field_id           text        NOT NULL CHECK (octet_length(field_id) BETWEEN 1 AND 64),
  field_class        smallint    NOT NULL CHECK (field_class IN (3, 4)),
  origin_field_class smallint    NOT NULL CHECK (origin_field_class IN (2, 3)),
  key_id             uuid        NOT NULL,
  envelope           bytea       NOT NULL CHECK (octet_length(envelope) BETWEEN 45 AND 65580),
  -- SHA-256(field_id ‖ envelope_bytes). Supplied to a reader who is withheld
  -- this field so they can still verify the version's Merkle root.
  leaf_hash          bytea       NOT NULL CHECK (octet_length(leaf_hash) = 32),
  byte_length        integer     NOT NULL CHECK (byte_length BETWEEN 45 AND 65580),
  created_at         timestamptz NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, item_version_id, field_id),
  FOREIGN KEY (item_version_id, org_id) REFERENCES public.item_versions (id, org_id),
  FOREIGN KEY (item_id, org_id) REFERENCES public.items (id, org_id),
  FOREIGN KEY (key_id, org_id) REFERENCES public.vault_keys (id, org_id)
);

CREATE INDEX item_field_envelopes_version_idx
  ON public.item_field_envelopes (org_id, item_version_id);

-- ======================================================= envelope_nonces
-- A CSPRNG-failure tripwire, not collision defence: 192-bit nonces make
-- collision moot, but a broken WASM `randombytes` is silent and catastrophic.
-- One row per encryption, unique on (key, nonce), across index and field
-- envelopes alike so a repeat under any key surfaces immediately.
CREATE TABLE public.envelope_nonces (
  id         uuid        NOT NULL,
  org_id     uuid        NOT NULL,
  key_id     uuid        NOT NULL,
  nonce      bytea       NOT NULL CHECK (octet_length(nonce) = 24),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  UNIQUE (org_id, key_id, nonce),
  FOREIGN KEY (key_id, org_id) REFERENCES public.vault_keys (id, org_id)
);

-- ========================================================== key_envelopes
-- Polymorphic on both sides, with typed nullable columns and a
-- num_nonnulls CHECK rather than a (kind, id) pair — a bare uuid column with a
-- discriminator cannot carry a foreign key, and an unreferenced id is exactly
-- how a cross-organisation pointer gets in.
CREATE TABLE public.key_envelopes (
  id                            uuid        NOT NULL,
  org_id                        uuid        NOT NULL REFERENCES public.organisations (id),
  protected_key_kind            text        NOT NULL CHECK (protected_key_kind IN ('vault_index','vault_content','item','group','account','org_directory')),
  protected_vault_key_id        uuid,
  protected_group_id            uuid,
  protected_user_public_key_id  uuid,
  protected_directory_key_id    uuid,
  protected_item_id             uuid,
  recipient_kind                text        NOT NULL CHECK (recipient_kind IN ('user','group','org_recovery')),
  recipient_user_id             uuid,
  recipient_public_key_id       uuid,
  recipient_group_id            uuid,
  recipient_org_recovery_key_id uuid,
  -- HPKE mode_auth: recipient binding AND sender authentication in one
  -- primitive, which is what makes "wrapped by a key not in the sender's
  -- key-log entry" an assertable test.
  sender_public_key_id          uuid        NOT NULL,
  wrap_algorithm                text        NOT NULL CHECK (wrap_algorithm = 'HPKE-X25519-HKDF-SHA256-CHACHA20POLY1305-AUTH'),
  -- Sized for a future ML-KEM-768 + X25519 hybrid so this column never
  -- migrates. Stored under a KMS second wrap; reads return the client's bytes.
  wrapped_key                   bytea       NOT NULL CHECK (octet_length(wrapped_key) BETWEEN 32 AND 4096),
  kms_key_arn                   text        CHECK (kms_key_arn IS NULL OR length(kms_key_arn) BETWEEN 20 AND 2048),
  kms_encryption_context_hash   bytea       CHECK (kms_encryption_context_hash IS NULL OR octet_length(kms_encryption_context_hash) = 32),
  created_at                    timestamptz NOT NULL,
  created_by_user_id            uuid        NOT NULL REFERENCES public.users (id),
  revoked_at                    timestamptz,
  revoked_reason_code           text        CHECK (revoked_reason_code IN ('offboarding','engagement_ended','policy_violation','access_review','least_privilege','client_request','security_incident','superseded','expired','administrative')),
  PRIMARY KEY (id),
  UNIQUE (id, org_id),
  FOREIGN KEY (protected_vault_key_id, org_id)       REFERENCES public.vault_keys (id, org_id),
  FOREIGN KEY (protected_group_id, org_id)           REFERENCES public.groups (id, org_id),
  FOREIGN KEY (protected_user_public_key_id, org_id) REFERENCES public.user_public_keys (id, org_id),
  FOREIGN KEY (protected_directory_key_id, org_id)   REFERENCES public.org_directory_keys (id, org_id),
  FOREIGN KEY (protected_item_id, org_id)            REFERENCES public.items (id, org_id),
  FOREIGN KEY (recipient_public_key_id, org_id)      REFERENCES public.user_public_keys (id, org_id),
  FOREIGN KEY (recipient_group_id, org_id)           REFERENCES public.groups (id, org_id),
  FOREIGN KEY (recipient_org_recovery_key_id, org_id) REFERENCES public.org_recovery_keys (id, org_id),
  FOREIGN KEY (sender_public_key_id, org_id)         REFERENCES public.user_public_keys (id, org_id),
  CONSTRAINT key_envelopes_one_protected_key CHECK (
    num_nonnulls(
      protected_vault_key_id,
      protected_group_id,
      protected_user_public_key_id,
      protected_directory_key_id,
      protected_item_id
    ) = 1
  ),
  CONSTRAINT key_envelopes_kind_matches_protected CHECK (
    (protected_key_kind IN ('vault_index','vault_content') AND protected_vault_key_id IS NOT NULL)
    OR (protected_key_kind = 'group'         AND protected_group_id IS NOT NULL)
    OR (protected_key_kind = 'account'       AND protected_user_public_key_id IS NOT NULL)
    OR (protected_key_kind = 'org_directory' AND protected_directory_key_id IS NOT NULL)
    OR (protected_key_kind = 'item'          AND protected_item_id IS NOT NULL)
  ),
  CONSTRAINT key_envelopes_one_recipient CHECK (
    num_nonnulls(recipient_user_id, recipient_group_id, recipient_org_recovery_key_id) = 1
  ),
  CONSTRAINT key_envelopes_recipient_kind_matches CHECK (
    (recipient_kind = 'user'         AND recipient_user_id IS NOT NULL AND recipient_public_key_id IS NOT NULL)
    OR (recipient_kind = 'group'     AND recipient_group_id IS NOT NULL AND recipient_public_key_id IS NULL)
    OR (recipient_kind = 'org_recovery' AND recipient_org_recovery_key_id IS NOT NULL AND recipient_public_key_id IS NULL)
  )
);

-- Double-wrapping prevention (plan §9). One live envelope per
-- (protected key, recipient); a second is a bug, not a share.
CREATE UNIQUE INDEX key_envelopes_vault_key_user_uidx
  ON public.key_envelopes (org_id, protected_vault_key_id, recipient_user_id)
  WHERE revoked_at IS NULL AND protected_vault_key_id IS NOT NULL AND recipient_user_id IS NOT NULL;

CREATE UNIQUE INDEX key_envelopes_vault_key_group_uidx
  ON public.key_envelopes (org_id, protected_vault_key_id, recipient_group_id)
  WHERE revoked_at IS NULL AND protected_vault_key_id IS NOT NULL AND recipient_group_id IS NOT NULL;

CREATE UNIQUE INDEX key_envelopes_vault_key_recovery_uidx
  ON public.key_envelopes (org_id, protected_vault_key_id, recipient_org_recovery_key_id)
  WHERE revoked_at IS NULL AND protected_vault_key_id IS NOT NULL AND recipient_org_recovery_key_id IS NOT NULL;

CREATE INDEX key_envelopes_recipient_idx
  ON public.key_envelopes (org_id, recipient_user_id, revoked_at)
  WHERE recipient_user_id IS NOT NULL;

-- ============================================= recovery-envelope invariant
-- Plan §5.6, Slice 1 criterion 19. A `vault_keys` row that reaches COMMIT
-- without a live `org_recovery` envelope raises. Deferred, because the key row
-- and its envelope are inserted in the same transaction and the envelope
-- necessarily comes second.
--
-- This fires per vault_keys row, so it covers BOTH the index and the content
-- key without special-casing either.
CREATE OR REPLACE FUNCTION public.mv_assert_vault_key_recovery_envelope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  live_recovery integer;
BEGIN
  SELECT count(*) INTO live_recovery
  FROM public.key_envelopes ke
  JOIN public.org_recovery_keys rk
    ON rk.id = ke.recipient_org_recovery_key_id
   AND rk.org_id = ke.org_id
  WHERE ke.org_id = NEW.org_id
    AND ke.protected_vault_key_id = NEW.id
    AND ke.recipient_kind = 'org_recovery'
    AND ke.revoked_at IS NULL
    AND rk.status = 'active';

  IF live_recovery = 0 THEN
    RAISE EXCEPTION
      'vault key %.% (kind %) has no live org_recovery key envelope',
      NEW.org_id, NEW.id, NEW.kind
      USING ERRCODE = '23514',
            HINT = 'Every vault key must be wrapped to the organisation recovery key at creation (plan §5.6).';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER mv_vault_keys_require_recovery_envelope
  AFTER INSERT ON public.vault_keys
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.mv_assert_vault_key_recovery_envelope();

-- The mirror case: revoking or deleting the last recovery envelope would
-- silently dissolve the invariant the insert trigger enforced.
CREATE OR REPLACE FUNCTION public.mv_assert_recovery_envelope_not_last()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  target_key uuid;
  target_org uuid;
  old_kind   text;
  live_recovery integer;
BEGIN
  -- NEW is unassigned in a DELETE trigger, so branch rather than COALESCE.
  target_key := OLD.protected_vault_key_id;
  target_org := OLD.org_id;
  old_kind   := OLD.recipient_kind;

  IF target_key IS NULL OR old_kind <> 'org_recovery' THEN
    RETURN NULL;
  END IF;

  -- If the vault key itself is gone, there is nothing left to protect.
  IF NOT EXISTS (
    SELECT 1 FROM public.vault_keys vk WHERE vk.id = target_key AND vk.org_id = target_org
  ) THEN
    RETURN NULL;
  END IF;

  SELECT count(*) INTO live_recovery
  FROM public.key_envelopes ke
  JOIN public.org_recovery_keys rk
    ON rk.id = ke.recipient_org_recovery_key_id
   AND rk.org_id = ke.org_id
  WHERE ke.org_id = target_org
    AND ke.protected_vault_key_id = target_key
    AND ke.recipient_kind = 'org_recovery'
    AND ke.revoked_at IS NULL
    AND rk.status = 'active';

  IF live_recovery = 0 THEN
    RAISE EXCEPTION
      'removing this envelope would leave vault key %.% with no live org_recovery envelope',
      target_org, target_key
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER mv_key_envelopes_keep_recovery
  AFTER UPDATE OR DELETE ON public.key_envelopes
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public.mv_assert_recovery_envelope_not_last();

-- ==================================================================== RLS
DO $rls$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'vaults','vault_keys','collections','items','item_versions',
    'item_field_envelopes','envelope_nonces','key_envelopes'
  ] LOOP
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
