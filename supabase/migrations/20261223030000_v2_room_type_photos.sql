-- Room type photo library per hotel: rate sheets, agent packs and the public site read from here.
-- Additive only. Images live in Postgres (same pattern as v2.registry_files); removal archives, never deletes.

BEGIN;

CREATE TABLE IF NOT EXISTS v2.room_type_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  room_type_id uuid NOT NULL REFERENCES v2.room_types(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK (category IN ('room', 'bed', 'amenities', 'wash_basin', 'toilet', 'shower', 'view')),
  caption text CHECK (caption IS NULL OR length(caption) <= 120),
  is_cover boolean NOT NULL DEFAULT false,
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size int NOT NULL CHECK (byte_size > 0 AND byte_size <= 3145728),
  width int CHECK (width IS NULL OR width > 0),
  height int CHECK (height IS NULL OR height > 0),
  sha256 text NOT NULL,
  content bytea NOT NULL,
  uploaded_by text NOT NULL,
  idempotency_key uuid,
  archived_at timestamptz,
  archived_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS room_type_photos_property_idx
  ON v2.room_type_photos (property_id, room_type_id, category, created_at)
  WHERE archived_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS room_type_photos_dedupe_uidx
  ON v2.room_type_photos (room_type_id, category, sha256)
  WHERE archived_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS room_type_photos_one_cover_uidx
  ON v2.room_type_photos (room_type_id)
  WHERE is_cover AND archived_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS room_type_photos_idem_uidx
  ON v2.room_type_photos (property_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
    GRANT SELECT, INSERT, UPDATE ON v2.room_type_photos TO v2_app;
    ALTER TABLE v2.room_type_photos ENABLE ROW LEVEL SECURITY;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'v2' AND tablename = 'room_type_photos' AND policyname = 'room_type_photos_v2_app'
    ) THEN
      CREATE POLICY room_type_photos_v2_app ON v2.room_type_photos FOR ALL TO v2_app USING (true) WITH CHECK (true);
    END IF;
  ELSE
    ALTER TABLE v2.room_type_photos ENABLE ROW LEVEL SECURITY;
  END IF;
END $$;

COMMIT;
