-- M05 Travel Agent OS — trip spine (header + days)

ALTER TABLE v2.agency_orgs
  ADD COLUMN IF NOT EXISTS trip_seq int NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS v2.agency_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_org_id uuid NOT NULL REFERENCES v2.agency_orgs(id) ON DELETE CASCADE,
  code text NOT NULL,
  client_name text NOT NULL,
  pax_adults int NOT NULL DEFAULT 1 CHECK (pax_adults >= 0),
  pax_children int NOT NULL DEFAULT 0 CHECK (pax_children >= 0),
  dietary_notes text,
  arrival_flight text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'confirmed', 'in_progress', 'completed', 'cancelled')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  client_gross_sell_chh bigint,
  sdf_total_chh bigint,
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  UNIQUE (agency_org_id, code)
);

CREATE INDEX IF NOT EXISTS agency_trips_org_status_start_idx
  ON v2.agency_trips (agency_org_id, status, start_date DESC);

CREATE TABLE IF NOT EXISTS v2.agency_trip_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES v2.agency_trips(id) ON DELETE CASCADE,
  day_index int NOT NULL CHECK (day_index >= 0),
  date date NOT NULL,
  title text NOT NULL DEFAULT '',
  narrative text NOT NULL DEFAULT '',
  overnight_dzongkhag text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id, day_index),
  UNIQUE (trip_id, date)
);

CREATE INDEX IF NOT EXISTS agency_trip_days_trip_idx
  ON v2.agency_trip_days (trip_id, day_index);

COMMENT ON TABLE v2.agency_trips IS
  'Travel Agent OS trip header — agency_org scoped spine.';
COMMENT ON TABLE v2.agency_trip_days IS
  'Travel Agent OS itinerary days — no stays/staff/money yet.';

GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_trips TO v2_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_trip_days TO v2_app;
