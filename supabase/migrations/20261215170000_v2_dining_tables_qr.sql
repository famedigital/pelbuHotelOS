-- Gokora-parity restaurant floor: tables + QR guest order tokens.
CREATE TABLE IF NOT EXISTS v2.dining_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL,
  outlet_id uuid,
  label text NOT NULL,
  seats int NOT NULL DEFAULT 2 CHECK (seats >= 1 AND seats <= 40),
  status text NOT NULL DEFAULT 'free'
    CHECK (status IN ('free', 'seated', 'dirty', 'held', 'billed')),
  qr_token text,
  sort_order int NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dining_tables_property_label_uidx UNIQUE (property_id, label)
);

CREATE UNIQUE INDEX IF NOT EXISTS dining_tables_qr_token_uidx
  ON v2.dining_tables (qr_token)
  WHERE qr_token IS NOT NULL;

CREATE INDEX IF NOT EXISTS dining_tables_property_active_idx
  ON v2.dining_tables (property_id, active, sort_order, label);

ALTER TABLE v2.menu_items
  ADD COLUMN IF NOT EXISTS sell_online boolean NOT NULL DEFAULT true;

COMMENT ON TABLE v2.dining_tables IS
  'Restaurant floor tables / Counter — qr_token powers guest /t/:token order page.';
COMMENT ON COLUMN v2.menu_items.sell_online IS
  'When true, dish appears on table QR guest menu.';

ALTER TABLE v2.dining_tables ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'v2' AND tablename = 'dining_tables'
      AND policyname = 'dining_tables_service_role'
  ) THEN
    CREATE POLICY dining_tables_service_role ON v2.dining_tables
      FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
END $$;
