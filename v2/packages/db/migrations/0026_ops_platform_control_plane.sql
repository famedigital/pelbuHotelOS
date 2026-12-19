-- Phase 4: Deny-all Platform Ops Control Plane + Hermes durability.
-- Adapted from GoKora 20260826120000_ops_platform.sql (14+ live clients).
-- All control-plane tables deny authenticated directly (service_role / super_admin OpsGate only).

CREATE SCHEMA IF NOT EXISTS v2;

CREATE TABLE IF NOT EXISTS v2.platform_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  display_name text NOT NULL,
  role text NOT NULL DEFAULT 'support', -- super_admin | support | billing
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.tenant_subscriptions (
  property_id uuid PRIMARY KEY REFERENCES v2.properties(id) ON DELETE RESTRICT,
  tier text NOT NULL DEFAULT 'standard', -- standard | pro | enterprise
  status text NOT NULL DEFAULT 'trial', -- trial | active | past_due | suspended | cancelled
  mrr_btn numeric(12,2) NOT NULL DEFAULT 0,
  billing_cycle text NOT NULL DEFAULT 'monthly', -- monthly | annual
  paid_through date,
  grace_until date,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.tenant_amc_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  invoice_no text NOT NULL UNIQUE,
  period_start date NOT NULL,
  period_end date NOT NULL,
  amount_btn numeric(12,2) NOT NULL,
  status text NOT NULL DEFAULT 'unpaid', -- unpaid | paid | void
  journal_ref text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.tenant_usage_monthly (
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  period_ym text NOT NULL,
  bookings_count int NOT NULL DEFAULT 0,
  pos_orders_count int NOT NULL DEFAULT 0,
  fiscal_docs_count int NOT NULL DEFAULT 0,
  active_staff_count int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (property_id, period_ym)
);

CREATE TABLE IF NOT EXISTS v2.platform_ai_config (
  id text PRIMARY KEY DEFAULT 'global',
  kill_switch boolean NOT NULL DEFAULT false,
  hop_order jsonb NOT NULL DEFAULT '["gemini-2.5-flash"]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'open', -- open | in_progress | resolved | closed
  priority text NOT NULL DEFAULT 'normal', -- low | normal | high | urgent
  assigned_to uuid REFERENCES v2.platform_staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.evidence_events (
  id bigserial PRIMARY KEY,
  property_id uuid REFERENCES v2.properties(id) ON DELETE SET NULL,
  actor_email text,
  event_type text NOT NULL, -- support_session_start | restore_confirmed | plan_changed | tenant_created
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.ops_metrics_daily (
  metric_date date PRIMARY KEY,
  active_properties int NOT NULL DEFAULT 0,
  total_mrr_btn numeric(14,2) NOT NULL DEFAULT 0,
  total_bookings int NOT NULL DEFAULT 0,
  total_pos_orders int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Persist Hermes webhook update deduplication + alert preferences across API restarts.
CREATE TABLE IF NOT EXISTS v2.hermes_seen_updates (
  update_id bigint PRIMARY KEY,
  seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.hermes_alert_prefs (
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE CASCADE,
  alert_key text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  send_at text, -- e.g. '06:30'
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (property_id, alert_key)
);

-- Deny-all RLS on platform ops tables (service_role only).
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'platform_staff','tenant_subscriptions','tenant_amc_invoices','tenant_usage_monthly',
    'platform_ai_config','support_tickets','evidence_events','ops_metrics_daily',
    'hermes_seen_updates'
  ]
  LOOP
    EXECUTE format('ALTER TABLE v2.%I ENABLE ROW LEVEL SECURITY', tbl);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = tbl AND policyname = 'v2_service_role_all'
    ) THEN
      EXECUTE format('CREATE POLICY v2_service_role_all ON v2.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', tbl);
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = tbl AND policyname = 'v2_deny_authenticated'
    ) THEN
      EXECUTE format('CREATE POLICY v2_deny_authenticated ON v2.%I FOR ALL TO authenticated USING (false) WITH CHECK (false)', tbl);
    END IF;
  END LOOP;
END;
$$;

ALTER TABLE v2.hermes_alert_prefs ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = 'hermes_alert_prefs' AND policyname = 'v2_service_role_all') THEN
    CREATE POLICY v2_service_role_all ON v2.hermes_alert_prefs FOR ALL TO service_role USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = 'hermes_alert_prefs' AND policyname = 'v2_property_isolation') THEN
    CREATE POLICY v2_property_isolation ON v2.hermes_alert_prefs FOR ALL TO authenticated USING (v2.is_property_staff(property_id)) WITH CHECK (v2.is_property_staff(property_id));
  END IF;
END;
$$;
