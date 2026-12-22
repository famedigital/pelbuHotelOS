-- 0028_pos_open_checks.sql
-- Multi-device live open checks & per-line kitchen/QR status for Restaurant Command Till.

CREATE TABLE IF NOT EXISTS v2.pos_open_checks (
  id uuid PRIMARY KEY,
  property_id uuid NOT NULL,
  table_id text,
  table_name text NOT NULL DEFAULT '',
  channel text NOT NULL DEFAULT 'dine-in',
  status text NOT NULL DEFAULT 'open',
  covers integer NOT NULL DEFAULT 1,
  service_pct numeric(5,2) NOT NULL DEFAULT 10,
  delivery_nu numeric(12,2) NOT NULL DEFAULT 0,
  delivery_on_bill boolean NOT NULL DEFAULT false,
  guest_phone text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pos_open_checks_prop_status
  ON v2.pos_open_checks (property_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS v2.pos_check_lines (
  id text PRIMARY KEY,
  check_id uuid NOT NULL REFERENCES v2.pos_open_checks(id) ON DELETE CASCADE,
  property_id uuid NOT NULL,
  menu_item_id text NOT NULL,
  name text NOT NULL,
  qty integer NOT NULL DEFAULT 1,
  price_nu numeric(12,2) NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT '',
  station text NOT NULL DEFAULT 'kitchen',
  line_status text NOT NULL DEFAULT 'approved',
  fired_qty integer NOT NULL DEFAULT 0,
  delivered_qty integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pos_check_lines_check
  ON v2.pos_check_lines (check_id);

CREATE INDEX IF NOT EXISTS idx_pos_check_lines_prop
  ON v2.pos_check_lines (property_id);
