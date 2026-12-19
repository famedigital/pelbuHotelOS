-- Bhutan DRC GST filing / remittance / bank-match (COPY from GoKora POS; property-scoped).
-- Additive. No Indian CGST/SGST columns.

ALTER TABLE v2.bank_statement_lines
  ADD COLUMN IF NOT EXISTS gst_match_status text NOT NULL DEFAULT 'unmatched';
ALTER TABLE v2.bank_statement_lines
  ADD COLUMN IF NOT EXISTS gst_match_ref text NOT NULL DEFAULT '';
ALTER TABLE v2.bank_statement_lines
  ADD COLUMN IF NOT EXISTS gst_remark_code text NOT NULL DEFAULT '';
ALTER TABLE v2.bank_statement_lines
  ADD COLUMN IF NOT EXISTS gst_remark_note text NOT NULL DEFAULT '';

COMMENT ON COLUMN v2.bank_statement_lines.gst_match_status IS
  'GST/bank recon: unmatched | matched | split | manual | other';
COMMENT ON COLUMN v2.bank_statement_lines.gst_match_ref IS
  'Linked folio/payment/purchase id or DRC hint';
COMMENT ON COLUMN v2.bank_statement_lines.gst_remark_code IS
  'Preset: sale_qr | cash_sale | credit_settlement | supplier_pay | drc_gst | transport | app_tools | personal | atm_transfer | split | other';

CREATE TABLE IF NOT EXISTS v2.gst_filings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  period_ym text NOT NULL,
  from_day date NOT NULL,
  to_day date NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'reconciled', 'filed')),
  output_sales_nu numeric(14,2) NOT NULL DEFAULT 0,
  output_gst_nu numeric(14,2) NOT NULL DEFAULT 0,
  output_exempt_nu numeric(14,2) NOT NULL DEFAULT 0,
  input_purchase_nu numeric(14,2) NOT NULL DEFAULT 0,
  input_gst_nu numeric(14,2) NOT NULL DEFAULT 0,
  input_exempt_nu numeric(14,2) NOT NULL DEFAULT 0,
  manual_adj_output_nu numeric(14,2) NOT NULL DEFAULT 0,
  manual_adj_input_nu numeric(14,2) NOT NULL DEFAULT 0,
  corrections jsonb NOT NULL DEFAULT '[]'::jsonb,
  net_payable_nu numeric(14,2) NOT NULL DEFAULT 0,
  rrno text,
  filed_at timestamptz,
  filed_by text,
  snapshot jsonb,
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, period_ym)
);

CREATE INDEX IF NOT EXISTS gst_filings_property_ym_idx
  ON v2.gst_filings (property_id, period_ym);

CREATE TABLE IF NOT EXISTS v2.gst_remittances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  period_ym text NOT NULL,
  amount_btn numeric(14,2) NOT NULL,
  paid_on date NOT NULL,
  rrno text,
  reference text,
  note text,
  bank_line_id uuid REFERENCES v2.bank_statement_lines(id),
  staff_id uuid REFERENCES v2.staff(id),
  idempotency_key uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  version int NOT NULL DEFAULT 1,
  UNIQUE (property_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS gst_remittances_property_ym_idx
  ON v2.gst_remittances (property_id, period_ym);

COMMENT ON TABLE v2.gst_filings IS
  'Monthly DRC GST filing archive — output from folio GST, input from procurement.';
COMMENT ON TABLE v2.gst_remittances IS
  'GST paid to DRC (Payment Advice / RRNO) — not supplier AP.';

GRANT SELECT, INSERT, UPDATE, DELETE ON v2.gst_filings TO v2_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON v2.gst_remittances TO v2_app;
