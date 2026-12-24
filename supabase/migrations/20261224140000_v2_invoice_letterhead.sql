-- GST TPN, bank QR, and per-property invoice design for hotel papers.
BEGIN;

ALTER TABLE v2.properties
  ADD COLUMN IF NOT EXISTS gst_tpn text,
  ADD COLUMN IF NOT EXISTS bank_qr_url text,
  ADD COLUMN IF NOT EXISTS invoice_design jsonb;

CREATE TABLE IF NOT EXISTS v2.property_bank_qrs (
  property_id uuid PRIMARY KEY REFERENCES v2.properties(id),
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size int NOT NULL CHECK (byte_size > 0 AND byte_size <= 1048576),
  sha256 text NOT NULL,
  content bytea NOT NULL,
  uploaded_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE v2.property_bank_qrs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON v2.property_bank_qrs TO v2_app;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'v2' AND tablename = 'property_bank_qrs' AND policyname = 'property_bank_qrs_v2_app'
    ) THEN
      CREATE POLICY property_bank_qrs_v2_app ON v2.property_bank_qrs
        FOR ALL TO v2_app USING (true) WITH CHECK (true);
    END IF;
  END IF;
END $$;

COMMIT;
