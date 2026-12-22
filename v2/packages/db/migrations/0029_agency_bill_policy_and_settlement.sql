-- Agency master bill: per-folio SC/GST/TDS policy + atomic bulk TA settlement.
-- Additive and idempotent. Policy changes post append-only `tax_policy` folio
-- lines; settlements post payments + folio lines in one transaction.

CREATE TABLE IF NOT EXISTS v2.folio_tax_policies (
  folio_id uuid PRIMARY KEY REFERENCES v2.folios(id),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  sc_exempt boolean NOT NULL DEFAULT false,
  gst_exempt boolean NOT NULL DEFAULT false,
  tds_applies boolean NOT NULL DEFAULT false,
  reason text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  version int NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_folio_tax_policies_prop
  ON v2.folio_tax_policies (property_id);

CREATE TABLE IF NOT EXISTS v2.folio_tax_policy_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  idempotency_key uuid NOT NULL,
  folio_ids uuid[] NOT NULL,
  sc_exempt boolean NOT NULL,
  gst_exempt boolean NOT NULL,
  tds_applies boolean NOT NULL,
  reason text NOT NULL,
  result jsonb NOT NULL,
  actor text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, idempotency_key)
);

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

ALTER TABLE v2.ta_bulk_settlements
  ADD COLUMN IF NOT EXISTS idempotency_key uuid,
  ADD COLUMN IF NOT EXISTS result jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS ux_ta_bulk_settlements_idem
  ON v2.ta_bulk_settlements (property_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE v2.ta_bulk_settlement_lines
  ADD COLUMN IF NOT EXISTS cash_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tds_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_id uuid,
  ADD COLUMN IF NOT EXISTS tds_payment_id uuid;

CREATE INDEX IF NOT EXISTS idx_ta_bulk_lines_settlement
  ON v2.ta_bulk_settlement_lines (settlement_id);
