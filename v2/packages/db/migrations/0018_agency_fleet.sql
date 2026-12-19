-- M04 Travel Agent OS — agency-owned drivers + vehicles

CREATE TABLE IF NOT EXISTS v2.agency_drivers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_org_id uuid NOT NULL REFERENCES v2.agency_orgs(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  phone text,
  license_no text,
  preferred boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agency_drivers_org_status_idx
  ON v2.agency_drivers (agency_org_id, status);

CREATE INDEX IF NOT EXISTS agency_drivers_org_preferred_idx
  ON v2.agency_drivers (agency_org_id, preferred DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS agency_drivers_license_lower_idx
  ON v2.agency_drivers (agency_org_id, lower(license_no))
  WHERE license_no IS NOT NULL;

CREATE TABLE IF NOT EXISTS v2.agency_vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_org_id uuid NOT NULL REFERENCES v2.agency_orgs(id) ON DELETE CASCADE,
  plate text NOT NULL,
  vehicle_type text NOT NULL DEFAULT 'suv',
  seats int NOT NULL DEFAULT 7 CHECK (seats >= 1 AND seats <= 60),
  default_driver_id uuid REFERENCES v2.agency_drivers(id) ON DELETE SET NULL,
  preferred boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  rsta_expiry date,
  insurance_expiry date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agency_org_id, plate)
);

CREATE INDEX IF NOT EXISTS agency_vehicles_org_status_idx
  ON v2.agency_vehicles (agency_org_id, status);

CREATE INDEX IF NOT EXISTS agency_vehicles_org_preferred_idx
  ON v2.agency_vehicles (agency_org_id, preferred DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS agency_vehicles_plate_lower_idx
  ON v2.agency_vehicles (agency_org_id, lower(plate));

COMMENT ON TABLE v2.agency_drivers IS
  'Travel Agent OS driver pool — agency_org scoped; not hotel fleet dorm.';
COMMENT ON TABLE v2.agency_vehicles IS
  'Travel Agent OS vehicle pool — agency_org scoped; not v2.fleet_vehicles.';

GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_drivers TO v2_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_vehicles TO v2_app;
