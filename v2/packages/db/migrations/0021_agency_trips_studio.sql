-- T1 Trips studio — dual-source stays, catalog hotels, templates, day fields

-- Catalog hotels (off-network + optional Innora match)
CREATE TABLE IF NOT EXISTS v2.agency_catalog_hotels (
  id uuid PRIMARY KEY,
  kind text NOT NULL DEFAULT 'hotel'
    CHECK (kind IN ('hotel', 'homestay')),
  name text NOT NULL,
  dzongkhag text NOT NULL,
  city text NOT NULL,
  phone text,
  email text,
  url text,
  subtype text,
  innora_property_id uuid REFERENCES v2.properties(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agency_catalog_hotels_dzongkhag_idx
  ON v2.agency_catalog_hotels (dzongkhag, name);

-- Platform + org templates
CREATE TABLE IF NOT EXISTS v2.agency_trip_templates (
  id uuid PRIMARY KEY,
  agency_org_id uuid REFERENCES v2.agency_orgs(id) ON DELETE CASCADE,
  slug text NOT NULL,
  name text NOT NULL,
  subtype text NOT NULL DEFAULT '',
  route text NOT NULL DEFAULT '',
  day_count int NOT NULL CHECK (day_count >= 1 AND day_count <= 30),
  nights int NOT NULL DEFAULT 0,
  vehicle_label text,
  meals text,
  entry_gateway text,
  days_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  stays_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  guest_price_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  internal_cost_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_platform boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS agency_trip_templates_platform_slug_uidx
  ON v2.agency_trip_templates (slug)
  WHERE agency_org_id IS NULL AND is_platform = true;

CREATE INDEX IF NOT EXISTS agency_trip_templates_org_idx
  ON v2.agency_trip_templates (agency_org_id, slug);

-- Trip header studio fields
ALTER TABLE v2.agency_trips
  ADD COLUMN IF NOT EXISTS template_id uuid REFERENCES v2.agency_trip_templates(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS content_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS land_sell_chh bigint,
  ADD COLUMN IF NOT EXISTS sdf_sell_chh bigint,
  ADD COLUMN IF NOT EXISTS vehicle_label text,
  ADD COLUMN IF NOT EXISTS entry_gateway text,
  ADD COLUMN IF NOT EXISTS brand_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Day builder fields
ALTER TABLE v2.agency_trip_days
  ADD COLUMN IF NOT EXISTS move text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sights text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS meals text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS drive_hours_hint numeric(4,1),
  ADD COLUMN IF NOT EXISTS activity_ids text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS stay_id uuid,
  ADD COLUMN IF NOT EXISTS overnight_catalog_hotel_id uuid REFERENCES v2.agency_catalog_hotels(id) ON DELETE SET NULL;

-- Dual-source stays
ALTER TABLE v2.agency_trip_stays
  ALTER COLUMN property_id DROP NOT NULL;

ALTER TABLE v2.agency_trip_stays
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'innora',
  ADD COLUMN IF NOT EXISTS catalog_hotel_id uuid REFERENCES v2.agency_catalog_hotels(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS dzongkhag text,
  ADD COLUMN IF NOT EXISTS voucher_html text;

-- Expand hold_status for off-network
ALTER TABLE v2.agency_trip_stays DROP CONSTRAINT IF EXISTS agency_trip_stays_hold_status_check;
ALTER TABLE v2.agency_trip_stays
  ADD CONSTRAINT agency_trip_stays_hold_status_check
  CHECK (hold_status IN ('planned', 'held', 'confirmed', 'cancelled', 'failed', 'external'));

ALTER TABLE v2.agency_trip_stays DROP CONSTRAINT IF EXISTS agency_trip_stays_source_check;
ALTER TABLE v2.agency_trip_stays
  ADD CONSTRAINT agency_trip_stays_source_check
  CHECK (source IN ('innora', 'catalog', 'manual'));

-- FK day → stay (after stays exist)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'agency_trip_days_stay_id_fkey'
  ) THEN
    ALTER TABLE v2.agency_trip_days
      ADD CONSTRAINT agency_trip_days_stay_id_fkey
      FOREIGN KEY (stay_id) REFERENCES v2.agency_trip_stays(id) ON DELETE SET NULL;
  END IF;
END $$;

-- Doc kinds already free text; comment packs
COMMENT ON TABLE v2.agency_catalog_hotels IS 'T1 off-network + matched Innora hotel catalog for Trips studio';
COMMENT ON TABLE v2.agency_trip_templates IS 'T1 itinerary templates (platform seed + org copies)';

GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_catalog_hotels TO v2_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_trip_templates TO v2_app;
