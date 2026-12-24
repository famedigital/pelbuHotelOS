-- Live desk room holds: first tap reserves a room-night for 3 minutes.
-- Fails closed if two active assignments already share a room-night. Does not delete rows.

DO $$
DECLARE
  dup_groups integer;
BEGIN
  SELECT count(*) INTO dup_groups
    FROM (
      SELECT room_id, stay_date
        FROM v2.room_assignments
       WHERE active
       GROUP BY room_id, stay_date
      HAVING count(*) > 1
    ) d;
  IF dup_groups > 0 THEN
    RAISE EXCEPTION 'room_assignments has % duplicate active room-night group(s); unique index not created', dup_groups;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS room_assignments_one_active_night
  ON v2.room_assignments (room_id, stay_date)
  WHERE active;

CREATE TABLE IF NOT EXISTS v2.room_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties (id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES v2.rooms (id) ON DELETE CASCADE,
  stay_date date NOT NULL,
  staff_id text NOT NULL,
  hold_token uuid NOT NULL,
  booking_line_id uuid REFERENCES v2.booking_lines (id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  released_at timestamptz,
  idempotency_key uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS room_holds_one_open_night
  ON v2.room_holds (room_id, stay_date)
  WHERE released_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS room_holds_idem_night
  ON v2.room_holds (property_id, idempotency_key, stay_date);

CREATE INDEX IF NOT EXISTS room_holds_property_open
  ON v2.room_holds (property_id, expires_at)
  WHERE released_at IS NULL;

ALTER TABLE v2.room_holds ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
    GRANT SELECT, INSERT, UPDATE ON v2.room_holds TO v2_app;
    REVOKE DELETE, TRUNCATE ON v2.room_holds FROM v2_app;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
       WHERE schemaname = 'v2' AND tablename = 'room_holds' AND policyname = 'room_holds_v2_app'
    ) THEN
      CREATE POLICY room_holds_v2_app ON v2.room_holds
        FOR ALL TO v2_app USING (true) WITH CHECK (true);
    END IF;
  END IF;
END $$;
