-- M06–M10 Travel Agent OS — trip stays, staff, budget, docs, share links

CREATE TABLE IF NOT EXISTS v2.agency_trip_stays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES v2.agency_trips(id) ON DELETE CASCADE,
  agency_org_id uuid NOT NULL REFERENCES v2.agency_orgs(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  agent_id uuid REFERENCES v2.agents(id),
  room_type_id uuid,
  room_type_name text NOT NULL DEFAULT 'TBD',
  property_name text NOT NULL DEFAULT '',
  check_in date NOT NULL,
  check_out date NOT NULL,
  meal_plan text NOT NULL DEFAULT 'MAP'
    CHECK (meal_plan IN ('EP', 'CP', 'MAP', 'AP')),
  rooms_count int NOT NULL DEFAULT 1 CHECK (rooms_count >= 1 AND rooms_count <= 40),
  nightly_net_chh bigint,
  booking_id uuid REFERENCES v2.bookings(id) ON DELETE SET NULL,
  hold_status text NOT NULL DEFAULT 'planned'
    CHECK (hold_status IN ('planned', 'held', 'confirmed', 'cancelled', 'failed')),
  confirmation_no text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (check_out > check_in)
);

CREATE INDEX IF NOT EXISTS agency_trip_stays_trip_idx
  ON v2.agency_trip_stays (trip_id, check_in);
CREATE INDEX IF NOT EXISTS agency_trip_stays_org_idx
  ON v2.agency_trip_stays (agency_org_id, hold_status);

CREATE TABLE IF NOT EXISTS v2.agency_trip_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES v2.agency_trips(id) ON DELETE CASCADE,
  agency_org_id uuid NOT NULL REFERENCES v2.agency_orgs(id) ON DELETE CASCADE,
  guide_id uuid REFERENCES v2.agency_guides(id) ON DELETE SET NULL,
  driver_id uuid REFERENCES v2.agency_drivers(id) ON DELETE SET NULL,
  vehicle_id uuid REFERENCES v2.agency_vehicles(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trip_id)
);

CREATE TABLE IF NOT EXISTS v2.agency_trip_budget_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES v2.agency_trips(id) ON DELETE CASCADE,
  agency_org_id uuid NOT NULL REFERENCES v2.agency_orgs(id) ON DELETE CASCADE,
  kind text NOT NULL
    CHECK (kind IN ('sdf', 'hotel', 'guide', 'vehicle', 'entry', 'misc', 'sell')),
  label text NOT NULL,
  qty int NOT NULL DEFAULT 1 CHECK (qty >= 0),
  unit_chh bigint NOT NULL DEFAULT 0,
  amount_chh bigint NOT NULL DEFAULT 0,
  is_client_visible boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agency_trip_budget_trip_idx
  ON v2.agency_trip_budget_lines (trip_id, sort_order);

CREATE TABLE IF NOT EXISTS v2.agency_trip_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES v2.agency_trips(id) ON DELETE CASCADE,
  agency_org_id uuid NOT NULL REFERENCES v2.agency_orgs(id) ON DELETE CASCADE,
  doc_kind text NOT NULL
    CHECK (doc_kind IN ('itinerary', 'voucher', 'permit', 'invoice_pack', 'other')),
  title text NOT NULL,
  content_html text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'final', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agency_trip_documents_trip_idx
  ON v2.agency_trip_documents (trip_id, created_at DESC);

CREATE TABLE IF NOT EXISTS v2.agency_share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL REFERENCES v2.agency_trips(id) ON DELETE CASCADE,
  agency_org_id uuid NOT NULL REFERENCES v2.agency_orgs(id) ON DELETE CASCADE,
  tier text NOT NULL
    CHECK (tier IN ('agency', 'guest', 'guide', 'driver', 'hotel')),
  token_hash text NOT NULL,
  label text,
  property_id_filter uuid REFERENCES v2.properties(id),
  hide_rates boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS agency_share_links_trip_idx
  ON v2.agency_share_links (trip_id, tier)
  WHERE revoked_at IS NULL;

COMMENT ON TABLE v2.agency_trip_stays IS 'M06 trip hotel stays + optional Innora booking hold link';
COMMENT ON TABLE v2.agency_trip_staff IS 'M07 guide/driver/vehicle assignment per trip';
COMMENT ON TABLE v2.agency_trip_budget_lines IS 'M08 budget lines in integer chhetrum';
COMMENT ON TABLE v2.agency_trip_documents IS 'M09 printable HTML document vault';
COMMENT ON TABLE v2.agency_share_links IS 'M10 privacy-tier share tokens (hashed)';

GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_trip_stays TO v2_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_trip_staff TO v2_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_trip_budget_lines TO v2_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_trip_documents TO v2_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_share_links TO v2_app;
