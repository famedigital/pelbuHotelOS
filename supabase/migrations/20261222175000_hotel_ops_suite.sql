-- Additive tables for Hotel OS v2 operational suite (Phases 1-4)
-- Strictly idempotent, tenant-scoped by property_id.

CREATE TABLE IF NOT EXISTS v2.ta_bulk_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  agent_id uuid REFERENCES v2.agents(id),
  agent_name text NOT NULL,
  channel text NOT NULL,
  reference_no text,
  gross_amount numeric(14,2) NOT NULL CHECK (gross_amount >= 0),
  tds_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (tds_amount >= 0),
  net_received numeric(14,2) NOT NULL CHECK (net_received >= 0),
  received_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.ta_bulk_settlement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id uuid NOT NULL REFERENCES v2.ta_bulk_settlements(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  folio_id uuid REFERENCES v2.folios(id),
  booking_ref text,
  allocated_amount numeric(14,2) NOT NULL CHECK (allocated_amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.shift_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  business_date date NOT NULL DEFAULT CURRENT_DATE,
  window_code text NOT NULL CHECK (window_code IN ('morning_07_08', 'afternoon_15_16', 'evening_21_22')),
  cash_counted numeric(14,2) NOT NULL DEFAULT 0,
  expected_cash numeric(14,2),
  keys_handed_over integer NOT NULL DEFAULT 0,
  pending_checkouts integer NOT NULL DEFAULT 0,
  open_complaints text,
  notes text,
  outgoing_staff text NOT NULL,
  incoming_staff text,
  hod_reviewed_by text,
  hod_reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.bar_bottle_audits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  audit_date date NOT NULL DEFAULT CURRENT_DATE,
  item_name text NOT NULL,
  sku_code text,
  bottle_ml integer NOT NULL DEFAULT 750,
  expected_ml numeric(12,2) NOT NULL,
  physical_ml numeric(12,2) NOT NULL,
  variance_ml numeric(12,2) NOT NULL,
  audited_by text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.disciplinary_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  staff_id uuid REFERENCES v2.staff(id),
  staff_name text NOT NULL,
  department text NOT NULL,
  strike_level integer NOT NULL CHECK (strike_level BETWEEN 1 AND 3),
  incident_date date NOT NULL DEFAULT CURRENT_DATE,
  reason text NOT NULL,
  acknowledged boolean NOT NULL DEFAULT false,
  issued_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shift_handovers_prop_date ON v2.shift_handovers (property_id, business_date DESC);
CREATE INDEX IF NOT EXISTS idx_bar_audits_prop_date ON v2.bar_bottle_audits (property_id, audit_date DESC);
CREATE INDEX IF NOT EXISTS idx_discipline_prop_date ON v2.disciplinary_logs (property_id, incident_date DESC);
CREATE INDEX IF NOT EXISTS idx_ta_bulk_prop_date ON v2.ta_bulk_settlements (property_id, received_date DESC);
