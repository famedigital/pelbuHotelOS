-- Restaurant Counter (GoKora HospitalityTouchTill parity): durable open checks.
-- Open checks live in v2.pos_orders / v2.pos_order_lines (same fiscal tables used at settle),
-- so a redeploy or API restart never loses a running table. Additive only.
--
-- Self-contained for the droplet, whose v2 ledger stops at 0021: the POS order/line/payment/KOT
-- shapes match v2/packages/db/migrations/0024 so 0024 later is a no-op for them.
-- The API connects as v2_app (no BYPASSRLS, not owner). Tables here keep RLS off like the rest
-- of live v2 (tenant isolation is enforced by property_id in every API query); any table that
-- has RLS on must carry a v2_app policy or the live API sees zero rows.

-- pos-menu-hydrate selects barcode; without it the v2 catalog load fails over to public.menu_items ids.
ALTER TABLE v2.menu_items
  ADD COLUMN IF NOT EXISTS barcode text;

ALTER TABLE v2.pos_orders
  ADD COLUMN IF NOT EXISTS business_date date,
  ADD COLUMN IF NOT EXISTS sale_path text NOT NULL DEFAULT 'counter',
  ADD COLUMN IF NOT EXISTS table_label text,
  ADD COLUMN IF NOT EXISTS covers int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS invoice_no text,
  ADD COLUMN IF NOT EXISTS net_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sc_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gst_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_amount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS opened_by_staff_id uuid,
  ADD COLUMN IF NOT EXISTS settled_by_staff_id uuid,
  ADD COLUMN IF NOT EXISTS settled_at timestamptz,
  ADD COLUMN IF NOT EXISTS void_reason text,
  ADD COLUMN IF NOT EXISTS voided_by_staff_id uuid,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS hosp_check boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'dine-in',
  ADD COLUMN IF NOT EXISTS delivery_nu numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_orders_prop_inv
  ON v2.pos_orders (property_id, invoice_no) WHERE invoice_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pos_orders_prop_bdate
  ON v2.pos_orders (property_id, business_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS v2.pos_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES v2.pos_orders(id) ON DELETE RESTRICT,
  menu_item_id uuid,
  item_name text NOT NULL,
  sell_size text,
  station text NOT NULL DEFAULT 'kitchen',
  qty numeric(10,3) NOT NULL CHECK (qty > 0),
  net_unit numeric(12,2) NOT NULL CHECK (net_unit >= 0),
  line_net numeric(12,2) NOT NULL,
  note text,
  modifiers jsonb NOT NULL DEFAULT '[]'::jsonb,
  kot_fired_at timestamptz,
  kot_ticket_id uuid,
  voided boolean NOT NULL DEFAULT false,
  void_reason text,
  voided_by_staff_id uuid,
  voided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pos_order_lines_order ON v2.pos_order_lines (order_id);
CREATE INDEX IF NOT EXISTS idx_pos_order_lines_prop ON v2.pos_order_lines (property_id);

ALTER TABLE v2.pos_order_lines
  ADD COLUMN IF NOT EXISTS fired_qty numeric(10,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS line_status text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'counter',
  ADD COLUMN IF NOT EXISTS guest_phone text,
  ADD COLUMN IF NOT EXISTS replaced_by_line_id uuid,
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE TABLE IF NOT EXISTS v2.pos_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES v2.pos_orders(id) ON DELETE RESTRICT,
  tender text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  cash_given numeric(12,2),
  change_given numeric(12,2),
  external_ref text,
  folio_id uuid,
  folio_line_id uuid,
  idempotency_key text NOT NULL,
  created_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_pos_payments_order ON v2.pos_payments (order_id);

CREATE TABLE IF NOT EXISTS v2.kot_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES v2.pos_orders(id) ON DELETE RESTRICT,
  kot_no text NOT NULL,
  station text NOT NULL DEFAULT 'kitchen',
  table_label text,
  status text NOT NULL DEFAULT 'queued',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  bumped_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_kot_tickets_prop_status ON v2.kot_tickets (property_id, status, created_at);

ALTER TABLE v2.dining_tables
  ADD COLUMN IF NOT EXISTS area text NOT NULL DEFAULT 'Floor',
  ADD COLUMN IF NOT EXISTS service_call_kind text,
  ADD COLUMN IF NOT EXISTS service_call_at timestamptz,
  ADD COLUMN IF NOT EXISTS bill_requested_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'pos_order_lines_line_status_chk'
  ) THEN
    ALTER TABLE v2.pos_order_lines
      ADD CONSTRAINT pos_order_lines_line_status_chk
      CHECK (line_status IN ('pending', 'approved', 'rejected', 'cancelled', 'voided', 'changed'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'pos_order_lines_fired_qty_chk'
  ) THEN
    ALTER TABLE v2.pos_order_lines
      ADD CONSTRAINT pos_order_lines_fired_qty_chk CHECK (fired_qty >= 0 AND fired_qty <= qty);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app')
     AND NOT EXISTS (
       SELECT 1 FROM pg_policy WHERE polrelid = 'v2.dining_tables'::regclass AND polname = 'dining_tables_v2_app'
     ) THEN
    CREATE POLICY dining_tables_v2_app ON v2.dining_tables FOR ALL TO v2_app USING (true) WITH CHECK (true);
  END IF;
END;
$$;

-- One running check per table per property.
CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_orders_hosp_open_table
  ON v2.pos_orders (property_id, table_id)
  WHERE hosp_check AND table_id IS NOT NULL AND status IN ('open', 'fired');

CREATE INDEX IF NOT EXISTS idx_pos_orders_hosp_open
  ON v2.pos_orders (property_id, updated_at DESC)
  WHERE hosp_check AND status IN ('open', 'fired');

-- Add-line retries (double tap / network replay) never duplicate a dish.
CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_order_lines_idem
  ON v2.pos_order_lines (property_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_orders_prop_idem
  ON v2.pos_orders (property_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
