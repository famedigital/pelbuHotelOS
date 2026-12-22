-- Supplier master for payables. 0024 declared it, but live databases that skipped
-- 0024 never got the table, so suppliers.* commands failed. Additive / idempotent.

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
CREATE UNIQUE INDEX IF NOT EXISTS ux_suppliers_prop_name
  ON v2.suppliers (property_id, lower(name)) WHERE active;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'procurement_bills_supplier_id_fkey') THEN
    ALTER TABLE v2.procurement_bills
      ADD CONSTRAINT procurement_bills_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES v2.suppliers(id);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
    GRANT SELECT, INSERT, UPDATE ON v2.suppliers TO v2_app;
  END IF;
END $$;
