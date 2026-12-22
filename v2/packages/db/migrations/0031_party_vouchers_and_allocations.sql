-- Bill-wise party vouchers (GoKora port): agent receipts against agency folios
-- and supplier payments against procurement bills. A voucher's unapplied
-- remainder is kept as an on-account balance for that party. Additive.

ALTER TABLE v2.procurement_bills
  ADD COLUMN IF NOT EXISTS supplier_id uuid,
  ADD COLUMN IF NOT EXISTS due_date date;

-- v2.suppliers ships in 0024; link the FK once that table exists.
DO $$
BEGIN
  IF to_regclass('v2.suppliers') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'procurement_bills_supplier_id_fkey'
  ) THEN
    ALTER TABLE v2.procurement_bills
      ADD CONSTRAINT procurement_bills_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES v2.suppliers(id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_procurement_bills_supplier
  ON v2.procurement_bills (property_id, supplier_id, bill_date);

CREATE TABLE IF NOT EXISTS v2.party_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  party_type text NOT NULL CHECK (party_type IN ('agent', 'supplier')),
  party_id uuid NOT NULL,
  direction text NOT NULL CHECK (direction IN ('receipt', 'payment')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  tds_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (tds_amount >= 0),
  allocated_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (allocated_amount >= 0),
  on_account_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (on_account_amount >= 0),
  method text NOT NULL,
  reference_no text,
  voucher_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  settlement_id uuid REFERENCES v2.ta_bulk_settlements(id),
  idempotency_key uuid NOT NULL,
  result jsonb,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, idempotency_key),
  CHECK (
    (party_type = 'agent' AND direction = 'receipt')
    OR (party_type = 'supplier' AND direction = 'payment')
  )
);

CREATE INDEX IF NOT EXISTS idx_party_vouchers_party
  ON v2.party_vouchers (property_id, party_type, party_id, voucher_date DESC);

CREATE TABLE IF NOT EXISTS v2.party_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  voucher_id uuid NOT NULL REFERENCES v2.party_vouchers(id),
  target_type text NOT NULL CHECK (target_type IN ('folio', 'procurement_bill')),
  target_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_party_allocations_target
  ON v2.party_allocations (property_id, target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_party_allocations_voucher
  ON v2.party_allocations (voucher_id);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['party_vouchers', 'party_allocations']
  LOOP
    EXECUTE format('ALTER TABLE v2.%I ENABLE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = t AND policyname = 'v2_service_role_all'
    ) THEN
      EXECUTE format(
        'CREATE POLICY v2_service_role_all ON v2.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t
      );
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') AND NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = t AND policyname = 'v2_app_all'
    ) THEN
      EXECUTE format('CREATE POLICY v2_app_all ON v2.%I FOR ALL TO v2_app USING (true) WITH CHECK (true)', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON v2.%I TO v2_app', t);
    END IF;
    IF to_regprocedure('v2.is_property_staff(uuid)') IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = t AND policyname = 'v2_property_isolation'
    ) THEN
      EXECUTE format(
        'CREATE POLICY v2_property_isolation ON v2.%I FOR ALL TO authenticated USING (v2.is_property_staff(property_id)) WITH CHECK (v2.is_property_staff(property_id))',
        t
      );
    END IF;
  END LOOP;
END $$;
