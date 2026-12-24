-- Bar stock control: sale/issue reasons on the movement ledger, bar SKU fields,
-- logged bar issues (staff drink / spill / comp …), and blind shift counts.
-- Additive only. History is append-only: count gaps are journalled as `count` movements.

-- 1. Movement ledger: reason code + oversold flag (manager PIN override at settle).
ALTER TABLE v2.stock_movements
  ADD COLUMN IF NOT EXISTS reason text,
  ADD COLUMN IF NOT EXISTS oversold boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_stock_movements_oversold
  ON v2.stock_movements (property_id, created_at DESC) WHERE oversold;

-- 2. Bar fields on SKUs.
ALTER TABLE v2.inventory_skus
  ADD COLUMN IF NOT EXISTS par_level numeric(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bar_group text,
  ADD COLUMN IF NOT EXISTS track_bar boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shelf_order int NOT NULL DEFAULT 100;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_skus_bar_group_chk') THEN
    ALTER TABLE v2.inventory_skus
      ADD CONSTRAINT inventory_skus_bar_group_chk CHECK (
        bar_group IS NULL OR bar_group IN ('whisky', 'rum', 'vodka', 'gin', 'beer', 'wine', 'local_ara', 'other')
      );
  END IF;
END $$;

-- Existing bar SKUs join the bar board.
UPDATE v2.inventory_skus SET track_bar = true WHERE category = 'bar' AND NOT track_bar;

-- 3. Logged bar issues (every non-sale reduction needs a reason).
CREATE TABLE IF NOT EXISTS v2.bar_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  sku_id uuid NOT NULL REFERENCES v2.inventory_skus(id) ON DELETE RESTRICT,
  qty_ml numeric(14,3) NOT NULL CHECK (qty_ml > 0),
  reason text NOT NULL CHECK (
    reason IN ('staff_drink', 'spillage', 'breakage', 'comp_guest', 'kitchen_use', 'transfer_out', 'expired')
  ),
  for_staff_id uuid,
  approved_by_staff_id uuid,
  logged_by_staff_id uuid,
  note text NOT NULL DEFAULT '',
  movement_id uuid REFERENCES v2.stock_movements(id),
  idempotency_key uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_bar_issues_prop_at ON v2.bar_issues (property_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bar_issues_sku ON v2.bar_issues (property_id, sku_id, created_at DESC);

-- 4. Blind shift counts.
CREATE TABLE IF NOT EXISTS v2.bar_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'accepted')),
  kind text NOT NULL DEFAULT 'shift' CHECK (kind IN ('shift', 'opening')),
  outgoing_staff_id uuid,
  incoming_staff_id uuid,
  shift_handover_id uuid,
  started_by_staff_id uuid,
  accepted_by_staff_id uuid,
  window_start timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  accepted_at timestamptz,
  variance_nu numeric(14,2),
  note text NOT NULL DEFAULT '',
  idempotency_key uuid NOT NULL,
  version int NOT NULL DEFAULT 1,
  UNIQUE (property_id, idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS bar_counts_one_open
  ON v2.bar_counts (property_id) WHERE status IN ('draft', 'submitted');
CREATE INDEX IF NOT EXISTS idx_bar_counts_prop_at ON v2.bar_counts (property_id, started_at DESC);

CREATE TABLE IF NOT EXISTS v2.bar_count_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  count_id uuid NOT NULL REFERENCES v2.bar_counts(id) ON DELETE RESTRICT,
  sku_id uuid NOT NULL REFERENCES v2.inventory_skus(id) ON DELETE RESTRICT,
  sealed_cartons int NOT NULL DEFAULT 0 CHECK (sealed_cartons >= 0),
  full_bottles int NOT NULL DEFAULT 0 CHECK (full_bottles >= 0),
  open_tenths smallint[] NOT NULL DEFAULT '{}'
    CHECK (open_tenths <@ ARRAY[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]::smallint[] AND cardinality(open_tenths) <= 12),
  counted_ml numeric(14,3) NOT NULL DEFAULT 0 CHECK (counted_ml >= 0),
  opening_ml numeric(14,3),
  received_ml numeric(14,3),
  sold_ml numeric(14,3),
  issued_ml numeric(14,3),
  expected_ml numeric(14,3),
  variance_ml numeric(14,3),
  variance_nu numeric(14,2),
  variance_cost_nu numeric(14,2),
  adjust_movement_id uuid REFERENCES v2.stock_movements(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (count_id, sku_id)
);
CREATE INDEX IF NOT EXISTS idx_bar_count_lines_sku ON v2.bar_count_lines (property_id, sku_id);

-- 5. RLS + grants (0035 pattern). No DELETE for v2_app on any bar history.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bar_issues', 'bar_counts', 'bar_count_lines']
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
