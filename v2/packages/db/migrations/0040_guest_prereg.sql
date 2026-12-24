-- Guest pre-registration tokens: capability URL for /prereg/:token.
-- Guest submits name / passport / nationality before arrival; desk roster stays the editor.

CREATE TABLE IF NOT EXISTS v2.guest_prereg (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties (id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES v2.bookings (id) ON DELETE CASCADE,
  token text NOT NULL,
  expires_at timestamptz NOT NULL,
  submitted_at timestamptz,
  submitted_idempotency_key uuid,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guest_prereg_token_uidx UNIQUE (token),
  CONSTRAINT guest_prereg_booking_uidx UNIQUE (booking_id)
);

CREATE INDEX IF NOT EXISTS guest_prereg_property_expires_idx
  ON v2.guest_prereg (property_id, expires_at DESC);

ALTER TABLE v2.guest_prereg ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
    GRANT SELECT, INSERT, UPDATE ON v2.guest_prereg TO v2_app;
    REVOKE DELETE, TRUNCATE ON v2.guest_prereg FROM v2_app;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
       WHERE schemaname = 'v2' AND tablename = 'guest_prereg' AND policyname = 'guest_prereg_v2_app'
    ) THEN
      CREATE POLICY guest_prereg_v2_app ON v2.guest_prereg
        FOR ALL TO v2_app USING (true) WITH CHECK (true);
    END IF;
  END IF;
END $$;

COMMENT ON TABLE v2.guest_prereg IS 'Guest pre-registration capability tokens for /prereg/:token';
