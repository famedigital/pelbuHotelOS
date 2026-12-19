-- Menu admin: station + bar sell pack + stock SKU code link (desk Stock / Purchase).
BEGIN;

ALTER TABLE v2.menu_items
  ADD COLUMN IF NOT EXISTS station text,
  ADD COLUMN IF NOT EXISTS sell_size text,
  ADD COLUMN IF NOT EXISTS inventory_sku_code text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'menu_items_sell_size_check'
      AND conrelid = 'v2.menu_items'::regclass
  ) THEN
    ALTER TABLE v2.menu_items
      ADD CONSTRAINT menu_items_sell_size_check
      CHECK (
        sell_size IS NULL
        OR sell_size = ANY (ARRAY['pek'::text, 'bottle'::text, 'single'::text, 'case'::text])
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS menu_items_property_active_idx
  ON v2.menu_items (property_id, active, category, name);

COMMENT ON COLUMN v2.menu_items.station IS
  'KDS station: kitchen|bar|pass|bakery';
COMMENT ON COLUMN v2.menu_items.sell_size IS
  'Bar pack sell unit: pek|bottle|single|case — drains linked stock SKU on POS settle';
COMMENT ON COLUMN v2.menu_items.inventory_sku_code IS
  'Desk Stock SKU code (e.g. BAR-RED-LABEL) for purchase receive + POS drain';

COMMIT;
