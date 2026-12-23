-- Server-backed rate sheet share links (short code, frozen sheet as quoted, MoU gate)
-- and one uploaded logo per property (served publicly for link previews and print).
BEGIN;

CREATE TABLE IF NOT EXISTS v2.rate_share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9]{8,16}$'),
  audience text NOT NULL CHECK (audience IN ('public_b2b', 'selected', 'mou')),
  title text NOT NULL,
  season text NOT NULL CHECK (season IN ('peak', 'lean')),
  meal_plan text NOT NULL CHECK (meal_plan IN ('EP', 'CP', 'MAP', 'AP')),
  agent_id uuid REFERENCES v2.agents(id),
  pack jsonb NOT NULL,
  mou_code_hash text,
  mou_contact text,
  mou_failed_attempts int NOT NULL DEFAULT 0,
  accepted_signer text,
  accepted_contact text,
  accepted_at timestamptz,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  idempotency_key uuid NOT NULL,
  UNIQUE (property_id, idempotency_key),
  CHECK (audience <> 'mou' OR (agent_id IS NOT NULL AND mou_code_hash IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS rate_share_links_property_idx
  ON v2.rate_share_links (property_id, created_at DESC);

CREATE TABLE IF NOT EXISTS v2.property_logos (
  property_id uuid PRIMARY KEY REFERENCES v2.properties(id),
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size int NOT NULL CHECK (byte_size > 0 AND byte_size <= 1048576),
  sha256 text NOT NULL,
  content bytea NOT NULL,
  uploaded_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rate_share_links', 'property_logos'] LOOP
    EXECUTE format('ALTER TABLE v2.%I ENABLE ROW LEVEL SECURITY', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON v2.%I TO v2_app', t);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = t AND policyname = t || '_v2_app'
      ) THEN
        EXECUTE format('CREATE POLICY %I ON v2.%I FOR ALL TO v2_app USING (true) WITH CHECK (true)', t || '_v2_app', t);
      END IF;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
    GRANT DELETE ON v2.property_logos TO v2_app;
  END IF;
END $$;

COMMIT;
