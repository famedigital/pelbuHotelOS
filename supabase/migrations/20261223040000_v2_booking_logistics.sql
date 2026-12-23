-- Stay logistics captured by FO / reservations in StayHub and read by Print Studio
-- (kitchen diet, guide/driver beds, arrivals board, HK priority). One row per booking.
-- Names are snapshotted next to the registry id so paper still prints if a profile is renamed.
-- Additive only.

BEGIN;

CREATE TABLE IF NOT EXISTS v2.booking_logistics (
  booking_id uuid PRIMARY KEY REFERENCES v2.bookings(id) ON DELETE RESTRICT,
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  guide_registry_id uuid REFERENCES v2.registry_profiles(id) ON DELETE SET NULL,
  guide_name text CHECK (guide_name IS NULL OR length(guide_name) <= 120),
  guide_phone text CHECK (guide_phone IS NULL OR length(guide_phone) <= 40),
  guide_license text CHECK (guide_license IS NULL OR length(guide_license) <= 60),
  driver_registry_id uuid REFERENCES v2.registry_profiles(id) ON DELETE SET NULL,
  driver_name text CHECK (driver_name IS NULL OR length(driver_name) <= 120),
  driver_phone text CHECK (driver_phone IS NULL OR length(driver_phone) <= 40),
  vehicle_registry_id uuid REFERENCES v2.registry_profiles(id) ON DELETE SET NULL,
  vehicle_plate text CHECK (vehicle_plate IS NULL OR length(vehicle_plate) <= 30),
  arrival_time text CHECK (arrival_time IS NULL OR arrival_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  arrival_flight text CHECK (arrival_flight IS NULL OR length(arrival_flight) <= 30),
  pickup_point text CHECK (pickup_point IS NULL OR length(pickup_point) <= 120),
  departure_time text CHECK (departure_time IS NULL OR departure_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  departure_flight text CHECK (departure_flight IS NULL OR length(departure_flight) <= 30),
  diet_tags text[] NOT NULL DEFAULT '{}'::text[],
  allergy_note text CHECK (allergy_note IS NULL OR length(allergy_note) <= 300),
  agent_id uuid REFERENCES v2.agents(id) ON DELETE SET NULL,
  agency_name text CHECK (agency_name IS NULL OR length(agency_name) <= 160),
  version int NOT NULL DEFAULT 1,
  last_idempotency_key uuid,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS booking_logistics_property_idx
  ON v2.booking_logistics (property_id);

-- StayHub "F&B consumed" looks POS orders up by booking and by folio.
DO $$
BEGIN
  IF to_regclass('v2.pos_orders') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS pos_orders_booking_idx
      ON v2.pos_orders (property_id, booking_id) WHERE booking_id IS NOT NULL;
  END IF;
  IF to_regclass('v2.pos_payments') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS pos_payments_folio_idx
      ON v2.pos_payments (property_id, folio_id) WHERE folio_id IS NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
    GRANT SELECT, INSERT, UPDATE ON v2.booking_logistics TO v2_app;
    ALTER TABLE v2.booking_logistics ENABLE ROW LEVEL SECURITY;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'v2' AND tablename = 'booking_logistics' AND policyname = 'booking_logistics_v2_app'
    ) THEN
      CREATE POLICY booking_logistics_v2_app ON v2.booking_logistics FOR ALL TO v2_app USING (true) WITH CHECK (true);
    END IF;
  ELSE
    ALTER TABLE v2.booking_logistics ENABLE ROW LEVEL SECURITY;
  END IF;
END $$;

COMMIT;
