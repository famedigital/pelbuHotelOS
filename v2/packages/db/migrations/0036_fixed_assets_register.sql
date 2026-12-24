-- 0036_fixed_assets_register.sql
-- In-depth Fixed Assets & Depreciation Register (Bhutan DRC / BIT working papers).

CREATE TABLE IF NOT EXISTS v2.fixed_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL,
  asset_code text NOT NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'furniture',
  location text NOT NULL DEFAULT '',
  room_id uuid,
  purchase_date date NOT NULL,
  cost_nu numeric(14,2) NOT NULL DEFAULT 0,
  salvage_nu numeric(14,2) NOT NULL DEFAULT 0,
  depreciation_method text NOT NULL DEFAULT 'wdv',
  depreciation_rate_pct numeric(5,2) NOT NULL DEFAULT 15,
  serial_no text NOT NULL DEFAULT '',
  invoice_ref text NOT NULL DEFAULT '',
  supplier text NOT NULL DEFAULT '',
  warranty_expiry date,
  condition text NOT NULL DEFAULT 'good',
  status text NOT NULL DEFAULT 'active',
  disposed_date date,
  disposed_value_nu numeric(14,2),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, asset_code)
);

CREATE INDEX IF NOT EXISTS idx_fixed_assets_property_status
  ON v2.fixed_assets (property_id, status, category);
