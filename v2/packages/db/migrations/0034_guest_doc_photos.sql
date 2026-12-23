-- 0034_guest_doc_photos.sql
-- Passport / CID / SDF photos stored on Cloudinary (type=authenticated, compressed on upload).
-- Append-only: one row per captured photo; the API never updates or deletes rows.

CREATE TABLE IF NOT EXISTS v2.guest_doc_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties (id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES v2.bookings (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('passport', 'sdf')),
  provider text NOT NULL DEFAULT 'cloudinary' CHECK (provider = 'cloudinary'),
  public_id text NOT NULL,
  asset_version bigint NOT NULL,
  format text NOT NULL,
  bytes integer NOT NULL CHECK (bytes >= 0),
  width integer,
  height integer,
  original_bytes integer CHECK (original_bytes IS NULL OR original_bytes >= 0),
  sdf_ref text,
  idempotency_key uuid NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guest_doc_photos_idem_uniq UNIQUE (property_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS guest_doc_photos_booking_idx
  ON v2.guest_doc_photos (property_id, booking_id, created_at DESC);

ALTER TABLE v2.guest_doc_photos ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
    GRANT SELECT, INSERT ON v2.guest_doc_photos TO v2_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON v2.guest_doc_photos FROM v2_app;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
       WHERE schemaname = 'v2' AND tablename = 'guest_doc_photos' AND policyname = 'guest_doc_photos_v2_app'
    ) THEN
      CREATE POLICY guest_doc_photos_v2_app ON v2.guest_doc_photos
        FOR ALL TO v2_app USING (true) WITH CHECK (true);
    END IF;
  END IF;
END $$;

COMMENT ON TABLE v2.guest_doc_photos IS 'Guest passport/SDF photos on Cloudinary (authenticated delivery, signed URLs from hos-v2-api)';
