-- Menu admin + Bhutan menu library on live droplet Postgres.
-- Additive only: brings v2.menu_items / v2.properties up to the columns that
-- menu.list / menu.upsert / /v1/catalog/rev already read and write
-- (definitions match v2/packages/db/migrations/0024), plus catalog_sku so a
-- library item can only be added once per property.

ALTER TABLE v2.properties
  ADD COLUMN IF NOT EXISTS catalog_rev bigint NOT NULL DEFAULT 1;

ALTER TABLE v2.menu_items
  ADD COLUMN IF NOT EXISTS sku_code text,
  ADD COLUMN IF NOT EXISTS cost_price numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gst_rate numeric(6,4) NOT NULL DEFAULT 0.05,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS catalog_sku text;

COMMENT ON COLUMN v2.menu_items.catalog_sku IS
  'Bhutan menu library key (food sku, or liquor sku + :peg / :bottle) when added from the library.';

CREATE UNIQUE INDEX IF NOT EXISTS menu_items_property_catalog_sku_uniq
  ON v2.menu_items (property_id, catalog_sku)
  WHERE catalog_sku IS NOT NULL;
