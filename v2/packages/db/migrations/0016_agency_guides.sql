-- M03 Travel Agent OS — agency-owned guide pool

CREATE TABLE IF NOT EXISTS v2.agency_guides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_org_id uuid NOT NULL REFERENCES v2.agency_orgs(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  license_no text,
  languages text[] NOT NULL DEFAULT '{}',
  phone text,
  preferred boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive')),
  national_guide_id uuid,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agency_guides_org_status_idx
  ON v2.agency_guides (agency_org_id, status);

CREATE INDEX IF NOT EXISTS agency_guides_org_preferred_idx
  ON v2.agency_guides (agency_org_id, preferred DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS agency_guides_license_lower_idx
  ON v2.agency_guides (agency_org_id, lower(license_no))
  WHERE license_no IS NOT NULL;

COMMENT ON TABLE v2.agency_guides IS
  'Travel Agent OS guide pool — agency_org scoped; not hotel v2.guides.';

GRANT SELECT, INSERT, UPDATE, DELETE ON v2.agency_guides TO v2_app;
