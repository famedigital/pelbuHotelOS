-- Finance books, purchase chart of accounts, stock lots, GST + bank recon columns (GoKora port).
-- Additive only. Creates the 0022 GST tables and 0024 inventory tables where the droplet never
-- received them, with the same v2_app/service_role policy pattern as 0031 (no is_property_staff
-- dependency). Posted money rows are append-only: corrections are void columns, never DELETE.

-- 1. GST filing tables (0022 copy, IF NOT EXISTS).
ALTER TABLE v2.bank_statement_lines
  ADD COLUMN IF NOT EXISTS gst_match_status text NOT NULL DEFAULT 'unmatched',
  ADD COLUMN IF NOT EXISTS gst_match_ref text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS gst_remark_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS gst_remark_note text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS v2.gst_filings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  period_ym text NOT NULL,
  from_day date NOT NULL,
  to_day date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reconciled', 'filed')),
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
CREATE INDEX IF NOT EXISTS gst_remittances_property_ym_idx ON v2.gst_remittances (property_id, period_ym);

-- 2. Inventory SKUs + movement ledger (0024 copy, IF NOT EXISTS).
CREATE TABLE IF NOT EXISTS v2.inventory_skus (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  code text NOT NULL,
  barcode text,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'general',
  base_uom text NOT NULL DEFAULT 'ea',
  pack_uom text,
  pack_size numeric(12,3),
  case_size numeric(12,3),
  pour_ml numeric(10,2),
  opening_qty numeric(14,3) NOT NULL DEFAULT 0,
  on_hand_qty numeric(14,3) NOT NULL DEFAULT 0,
  reorder_level numeric(14,3) NOT NULL DEFAULT 0,
  cost_per_base numeric(12,4) NOT NULL DEFAULT 0,
  gst_rate numeric(6,4) NOT NULL DEFAULT 0.05,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, code)
);
CREATE INDEX IF NOT EXISTS idx_inventory_skus_prop ON v2.inventory_skus (property_id, active);

ALTER TABLE v2.inventory_skus
  ADD COLUMN IF NOT EXISTS department text,
  ADD COLUMN IF NOT EXISTS head_id uuid,
  ADD COLUMN IF NOT EXISTS sell_price numeric(12,2),
  ADD COLUMN IF NOT EXISTS peg_price numeric(12,2),
  ADD COLUMN IF NOT EXISTS pkt_size numeric(12,3),
  ADD COLUMN IF NOT EXISTS lot_policy text NOT NULL DEFAULT 'fefo';

CREATE TABLE IF NOT EXISTS v2.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  sku_id uuid NOT NULL REFERENCES v2.inventory_skus(id) ON DELETE RESTRICT,
  kind text NOT NULL,
  qty_delta numeric(14,3) NOT NULL,
  unit_cost numeric(12,4),
  batch_no text,
  expiry_date date,
  ref_type text,
  ref_id uuid,
  note text,
  idempotency_key text,
  created_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_movements_idem
  ON v2.stock_movements (property_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stock_movements_sku_at
  ON v2.stock_movements (property_id, sku_id, created_at DESC);

-- 3. Stock lots (shelf truth; sum of a lot's moves = lot qty).
CREATE TABLE IF NOT EXISTS v2.stock_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  sku_id uuid NOT NULL REFERENCES v2.inventory_skus(id) ON DELETE RESTRICT,
  batch_no text NOT NULL DEFAULT 'OPEN' CHECK (length(trim(batch_no)) > 0 AND lower(trim(batch_no)) <> 'batch'),
  expiry_date date,
  location text NOT NULL DEFAULT 'store',
  qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (qty >= 0),
  unit_cost numeric(12,4) NOT NULL DEFAULT 0,
  stocked_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, sku_id, batch_no, location)
);
CREATE INDEX IF NOT EXISTS idx_stock_lots_sku ON v2.stock_lots (property_id, sku_id, expiry_date NULLS LAST, stocked_at);

ALTER TABLE v2.stock_movements ADD COLUMN IF NOT EXISTS lot_id uuid REFERENCES v2.stock_lots(id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_lot ON v2.stock_movements (lot_id);

-- Existing on-hand (if any) becomes one OPEN lot per SKU.
INSERT INTO v2.stock_lots (property_id, sku_id, batch_no, location, qty, unit_cost)
SELECT s.property_id, s.id, 'OPEN', 'store', s.on_hand_qty, s.cost_per_base
  FROM v2.inventory_skus s
 WHERE s.on_hand_qty > 0
   AND NOT EXISTS (SELECT 1 FROM v2.stock_lots l WHERE l.sku_id = s.id)
ON CONFLICT DO NOTHING;

-- 4. Chart of accounts heads (purchase + expense), shared by Purchases, Expenses and P&L.
CREATE TABLE IF NOT EXISTS v2.finance_account_heads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  department text NOT NULL,
  name text NOT NULL,
  account_group text NOT NULL DEFAULT 'direct_expense'
    CHECK (account_group IN ('direct_expense', 'indirect_expense', 'stock')),
  gst_hint_pct numeric(5,2) NOT NULL DEFAULT 0,
  sort_order int NOT NULL DEFAULT 100,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS finance_account_heads_name_uq
  ON v2.finance_account_heads (property_id, lower(department), lower(name));

-- 5. Expenses (non-purchase spend). Corrections = void + new row.
CREATE TABLE IF NOT EXISTS v2.finance_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  occurred_on date NOT NULL,
  head_id uuid NOT NULL REFERENCES v2.finance_account_heads(id),
  amount_btn numeric(14,2) NOT NULL CHECK (amount_btn > 0),
  tds_btn numeric(14,2) NOT NULL DEFAULT 0 CHECK (tds_btn >= 0),
  payee text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  payment_mode text NOT NULL CHECK (payment_mode IN ('cash', 'bank', 'credit')),
  journal_no text,
  idempotency_key uuid NOT NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  void_reason text,
  voided_by text,
  UNIQUE (property_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_finance_expenses_prop_day ON v2.finance_expenses (property_id, occurred_on);

-- 6. Double-entry vouchers (receipt / payment / contra / journal).
CREATE TABLE IF NOT EXISTS v2.finance_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  voucher_no text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('receipt', 'payment', 'contra', 'journal')),
  voucher_date date NOT NULL,
  particulars text NOT NULL,
  amount_btn numeric(14,2) NOT NULL CHECK (amount_btn > 0),
  ref_type text,
  ref_id uuid,
  idempotency_key uuid NOT NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  void_reason text,
  UNIQUE (property_id, voucher_no),
  UNIQUE (property_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_finance_vouchers_prop_day ON v2.finance_vouchers (property_id, voucher_date);

CREATE TABLE IF NOT EXISTS v2.finance_voucher_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  voucher_id uuid NOT NULL REFERENCES v2.finance_vouchers(id),
  ledger text NOT NULL,
  debit_btn numeric(14,2) NOT NULL DEFAULT 0 CHECK (debit_btn >= 0),
  credit_btn numeric(14,2) NOT NULL DEFAULT 0 CHECK (credit_btn >= 0),
  CHECK ((debit_btn > 0) <> (credit_btn > 0))
);
CREATE INDEX IF NOT EXISTS idx_finance_voucher_lines_voucher ON v2.finance_voucher_lines (voucher_id);

-- 7. Purchases: department/head, quick vs itemized, void columns; item lines link to SKU + lot.
ALTER TABLE v2.procurement_bills
  ADD COLUMN IF NOT EXISTS entry_mode text NOT NULL DEFAULT 'itemized',
  ADD COLUMN IF NOT EXISTS items_status text NOT NULL DEFAULT 'itemized',
  ADD COLUMN IF NOT EXISTS department text,
  ADD COLUMN IF NOT EXISTS head_id uuid REFERENCES v2.finance_account_heads(id),
  ADD COLUMN IF NOT EXISTS supplier_tpn text,
  ADD COLUMN IF NOT EXISTS gst_mode text NOT NULL DEFAULT 'inclusive',
  ADD COLUMN IF NOT EXISTS other_charges jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_by text,
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS void_reason text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'procurement_bills_entry_mode_chk') THEN
    ALTER TABLE v2.procurement_bills
      ADD CONSTRAINT procurement_bills_entry_mode_chk CHECK (entry_mode IN ('quick', 'itemized')),
      ADD CONSTRAINT procurement_bills_items_status_chk CHECK (items_status IN ('needs_items', 'itemized'));
  END IF;
END $$;

ALTER TABLE v2.procurement_bill_items
  ADD COLUMN IF NOT EXISTS head_id uuid REFERENCES v2.finance_account_heads(id),
  ADD COLUMN IF NOT EXISTS sku_id uuid REFERENCES v2.inventory_skus(id),
  ADD COLUMN IF NOT EXISTS lot_id uuid REFERENCES v2.stock_lots(id),
  ADD COLUMN IF NOT EXISTS pcs_per_unit numeric(12,3) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS received_qty numeric(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sell_price numeric(12,2),
  ADD COLUMN IF NOT EXISTS batch_no text,
  ADD COLUMN IF NOT EXISTS expiry_date date,
  ADD COLUMN IF NOT EXISTS gst_btn numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS landed_cost_btn numeric(14,4),
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS idx_procurement_bill_items_bill ON v2.procurement_bill_items (bill_id);

-- 8. Bank recon: category/bucket/payee, statement month + holder.
ALTER TABLE v2.bank_statement_lines
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bucket text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS payee text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ref_code text NOT NULL DEFAULT '';
ALTER TABLE v2.bank_statements
  ADD COLUMN IF NOT EXISTS period_ym text,
  ADD COLUMN IF NOT EXISTS account_holder text,
  ADD COLUMN IF NOT EXISTS line_count int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'v2' AND indexname = 'bank_statement_lines_fp_uq')
     AND NOT EXISTS (
       SELECT 1 FROM v2.bank_statement_lines WHERE fingerprint IS NOT NULL
        GROUP BY property_id, fingerprint HAVING count(*) > 1
     ) THEN
    CREATE UNIQUE INDEX bank_statement_lines_fp_uq
      ON v2.bank_statement_lines (property_id, fingerprint) WHERE fingerprint IS NOT NULL;
  END IF;
END $$;

ALTER TABLE v2.reconciliation_matches
  ADD COLUMN IF NOT EXISTS reversed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reversed_by text;

-- 9. RLS + grants (0031 pattern). Money/stock history: no DELETE for v2_app.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'gst_filings', 'gst_remittances', 'inventory_skus', 'stock_movements', 'stock_lots',
    'finance_account_heads', 'finance_expenses', 'finance_vouchers', 'finance_voucher_lines'
  ]
  LOOP
    EXECUTE format('ALTER TABLE v2.%I ENABLE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = t AND policyname = 'v2_service_role_all'
    ) THEN
      EXECUTE format('CREATE POLICY v2_service_role_all ON v2.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = t AND policyname = 'v2_app_all'
      ) THEN
        EXECUTE format('CREATE POLICY v2_app_all ON v2.%I FOR ALL TO v2_app USING (true) WITH CHECK (true)', t);
      END IF;
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON v2.%I TO v2_app', t);
      EXECUTE format('REVOKE DELETE, TRUNCATE ON v2.%I FROM v2_app', t);
    END IF;
  END LOOP;
END $$;
