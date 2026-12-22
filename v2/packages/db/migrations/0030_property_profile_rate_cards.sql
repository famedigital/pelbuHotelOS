-- Property profile (print/invoice header), server-backed rate cards with
-- agent links, and an idempotency ledger for the setup wizard commission.
-- Additive and idempotent.

ALTER TABLE v2.properties
  ADD COLUMN IF NOT EXISTS tpn text,
  ADD COLUMN IF NOT EXISTS trade_license text,
  ADD COLUMN IF NOT EXISTS dzongkhag text,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS invoice_footer text,
  ADD COLUMN IF NOT EXISTS bank_name text,
  ADD COLUMN IF NOT EXISTS bank_account text,
  ADD COLUMN IF NOT EXISTS mbob_account text,
  ADD COLUMN IF NOT EXISTS dot_stars int,
  ADD COLUMN IF NOT EXISTS check_in_time text,
  ADD COLUMN IF NOT EXISTS check_out_time text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS v2.rate_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  code text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('public', 'personal', 'agent', 'mou', 'custom')),
  active boolean NOT NULL DEFAULT true,
  -- Meal components per guest per night (NULL = use property per-pax plan rate).
  breakfast_adult numeric(12,2) CHECK (breakfast_adult >= 0),
  breakfast_child numeric(12,2) CHECK (breakfast_child >= 0),
  lunch_adult numeric(12,2) CHECK (lunch_adult >= 0),
  lunch_child numeric(12,2) CHECK (lunch_child >= 0),
  dinner_adult numeric(12,2) CHECK (dinner_adult >= 0),
  dinner_child numeric(12,2) CHECK (dinner_child >= 0),
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, code)
);

CREATE INDEX IF NOT EXISTS idx_rate_cards_property ON v2.rate_cards (property_id, active);

CREATE TABLE IF NOT EXISTS v2.rate_card_cells (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  rate_card_id uuid NOT NULL REFERENCES v2.rate_cards(id),
  room_type_id uuid NOT NULL REFERENCES v2.room_types(id),
  season text NOT NULL CHECK (season IN ('peak', 'lean')),
  meal_plan text NOT NULL CHECK (meal_plan IN ('EP', 'CP', 'MAP', 'AP')),
  double_net numeric(12,2) NOT NULL DEFAULT 0 CHECK (double_net >= 0),
  single_net numeric(12,2) NOT NULL DEFAULT 0 CHECK (single_net >= 0),
  extra_net numeric(12,2) NOT NULL DEFAULT 0 CHECK (extra_net >= 0),
  child_net numeric(12,2) NOT NULL DEFAULT 0 CHECK (child_net >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rate_card_id, room_type_id, season, meal_plan)
);

CREATE INDEX IF NOT EXISTS idx_rate_card_cells_property ON v2.rate_card_cells (property_id, rate_card_id);

CREATE TABLE IF NOT EXISTS v2.agent_rate_card_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  agent_id uuid NOT NULL REFERENCES v2.agents(id),
  rate_card_id uuid NOT NULL REFERENCES v2.rate_cards(id),
  valid_from date NOT NULL DEFAULT CURRENT_DATE,
  valid_to date,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);

-- One open (valid_to IS NULL) card per agent at a time.
CREATE UNIQUE INDEX IF NOT EXISTS ux_agent_rate_card_open
  ON v2.agent_rate_card_links (property_id, agent_id)
  WHERE valid_to IS NULL;

CREATE INDEX IF NOT EXISTS idx_agent_rate_card_links_card
  ON v2.agent_rate_card_links (property_id, rate_card_id);

CREATE TABLE IF NOT EXISTS v2.rate_card_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  idempotency_key uuid NOT NULL,
  command text NOT NULL,
  result jsonb NOT NULL,
  actor text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS v2.onboarding_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id),
  idempotency_key uuid NOT NULL,
  result jsonb NOT NULL,
  actor text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, idempotency_key)
);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'rate_cards', 'rate_card_cells', 'agent_rate_card_links', 'rate_card_events', 'onboarding_commissions'
  ]
  LOOP
    EXECUTE format('ALTER TABLE v2.%I ENABLE ROW LEVEL SECURITY', t);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = t AND policyname = 'v2_service_role_all'
    ) THEN
      EXECUTE format(
        'CREATE POLICY v2_service_role_all ON v2.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t
      );
    END IF;
    -- API connection role on the droplet (non-superuser); tenant scope is enforced in the API.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') AND NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = t AND policyname = 'v2_app_all'
    ) THEN
      EXECUTE format('CREATE POLICY v2_app_all ON v2.%I FOR ALL TO v2_app USING (true) WITH CHECK (true)', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON v2.%I TO v2_app', t);
    END IF;
    -- is_property_staff() ships in 0023; until it exists, authenticated stays default-denied.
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
