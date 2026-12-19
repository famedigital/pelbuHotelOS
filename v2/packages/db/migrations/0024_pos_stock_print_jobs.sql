-- Phase 2: Hotel-compliant POS, Restaurant Profile, KOT, Print Jobs, Inventory & Suppliers.
-- Includes atomic catalog_rev bump RPC adapted from GoKora.
-- All tables are property_id-scoped and append-only where financial/inventory.

CREATE SCHEMA IF NOT EXISTS v2;

-- Atomic catalog_rev on properties for cheap client sync polling.
ALTER TABLE v2.properties
  ADD COLUMN IF NOT EXISTS catalog_rev bigint NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION v2.bump_catalog_rev(p_property uuid)
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
SET search_path = v2, public
AS $$
  UPDATE v2.properties
  SET catalog_rev = catalog_rev + 1, updated_at = now()
  WHERE id = p_property
  RETURNING catalog_rev;
$$;

REVOKE ALL ON FUNCTION v2.bump_catalog_rev(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION v2.bump_catalog_rev(uuid) TO service_role;

-- 1. Restaurant / Outlet Profile (replaces hardcoded REST_OUTLET / BAR_OUTLET).
CREATE TABLE IF NOT EXISTS v2.pos_outlets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  outlet_type text NOT NULL DEFAULT 'restaurant', -- restaurant | bar | cafe | room_service | banquet
  logo_url text,
  address text,
  phone text,
  tpn text,
  receipt_header text,
  receipt_footer text DEFAULT 'Thank you for dining with us.',
  tax_mode text NOT NULL DEFAULT 'gst_exclusive', -- gst_exclusive | gst_inclusive | exempt
  sc_rate numeric(6,4) NOT NULL DEFAULT 0.10,
  gst_rate numeric(6,4) NOT NULL DEFAULT 0.05,
  opening_hours text,
  printer_name text,
  printer_host text,
  printer_port int DEFAULT 9100,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, code)
);

CREATE INDEX IF NOT EXISTS idx_pos_outlets_prop ON v2.pos_outlets (property_id);

-- 2. Extend menu_items with product/POS metadata (additive).
ALTER TABLE v2.menu_items
  ADD COLUMN IF NOT EXISTS sku_code text,
  ADD COLUMN IF NOT EXISTS barcode text,
  ADD COLUMN IF NOT EXISTS cost_price numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gst_rate numeric(6,4) NOT NULL DEFAULT 0.05,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS dietary_tags jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 3. Extend pos_orders with outlet, business date, totals & audit fields.
ALTER TABLE v2.pos_orders
  ADD COLUMN IF NOT EXISTS outlet_id uuid REFERENCES v2.pos_outlets(id),
  ADD COLUMN IF NOT EXISTS shift_id uuid,
  ADD COLUMN IF NOT EXISTS business_date date,
  ADD COLUMN IF NOT EXISTS sale_path text NOT NULL DEFAULT 'counter', -- counter | table | room | qr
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
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_orders_prop_inv
  ON v2.pos_orders (property_id, invoice_no) WHERE invoice_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pos_orders_prop_bdate
  ON v2.pos_orders (property_id, business_date DESC, created_at DESC);

-- 4. POS order lines (append-only; voids mark voided=true with reversal audit).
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

-- 5. POS payments (supports true split tenders without rounding line qty).
CREATE TABLE IF NOT EXISTS v2.pos_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES v2.pos_orders(id) ON DELETE RESTRICT,
  tender text NOT NULL, -- cash | card | rma_qr | room_charge | city_ledger | agent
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

-- 6. KOT tickets (tracks fired-only lines per station).
CREATE TABLE IF NOT EXISTS v2.kot_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES v2.pos_orders(id) ON DELETE RESTRICT,
  kot_no text NOT NULL,
  station text NOT NULL DEFAULT 'kitchen',
  table_label text,
  status text NOT NULL DEFAULT 'queued', -- queued | preparing | ready | bumped | cancelled
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  bumped_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_kot_tickets_prop_status ON v2.kot_tickets (property_id, status, created_at);

-- 7. DB-backed print_jobs queue (adapted from GoKora 20261109170000_print_jobs.sql).
-- Claim via SELECT ... FOR UPDATE SKIP LOCKED.
CREATE TABLE IF NOT EXISTS v2.print_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  outlet_id uuid REFERENCES v2.pos_outlets(id),
  job_type text NOT NULL, -- kot | receipt | bill | standee | invoice
  printer_target text NOT NULL DEFAULT 'default',
  payload_escpos text,
  payload_html text,
  status text NOT NULL DEFAULT 'queued', -- queued | claimed | done | failed
  claimed_by text,
  claimed_at timestamptz,
  completed_at timestamptz,
  error_message text,
  attempts int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_jobs_queued
  ON v2.print_jobs (property_id, created_at) WHERE status = 'queued';

-- 8. Suppliers master.
CREATE TABLE IF NOT EXISTS v2.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  name text NOT NULL,
  phone text,
  email text,
  tpn text,
  address text,
  category text,
  payment_terms_days int NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_prop ON v2.suppliers (property_id, active);

-- 9. Inventory SKUs (general kitchen/HK + bar multi-UOM packs).
CREATE TABLE IF NOT EXISTS v2.inventory_skus (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  code text NOT NULL,
  barcode text,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'general', -- bar | kitchen | housekeeping | amenity | general
  base_uom text NOT NULL DEFAULT 'ea', -- ml | ea | g | kg | l
  pack_uom text, -- bottle | case | carton | pkt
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

-- 10. Append-only stock movements ledger (supports FEFO batch/expiry).
CREATE TABLE IF NOT EXISTS v2.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  sku_id uuid NOT NULL REFERENCES v2.inventory_skus(id) ON DELETE RESTRICT,
  kind text NOT NULL, -- opening | receive | sale | waste | adjust | count | transfer
  qty_delta numeric(14,3) NOT NULL, -- positive in, negative out (in base_uom)
  unit_cost numeric(12,4),
  batch_no text,
  expiry_date date,
  ref_type text, -- pos_order | procurement_bill | stock_count | manual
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

-- 11. Enable RLS on all newly added Phase 2 tables.
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'pos_outlets','pos_order_lines','pos_payments','kot_tickets',
    'print_jobs','suppliers','inventory_skus','stock_movements'
  ]
  LOOP
    EXECUTE format('ALTER TABLE v2.%I ENABLE ROW LEVEL SECURITY', tbl);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = tbl AND policyname = 'v2_service_role_all'
    ) THEN
      EXECUTE format('CREATE POLICY v2_service_role_all ON v2.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', tbl);
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = tbl AND policyname = 'v2_property_isolation'
    ) THEN
      EXECUTE format('CREATE POLICY v2_property_isolation ON v2.%I FOR ALL TO authenticated USING (v2.is_property_staff(property_id)) WITH CHECK (v2.is_property_staff(property_id))', tbl);
    END IF;
  END LOOP;
END;
$$;
