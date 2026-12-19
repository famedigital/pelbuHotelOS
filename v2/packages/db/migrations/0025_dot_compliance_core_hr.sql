-- Phase 3: DOT & Compliance (HCS 2024, Vault, ISR, BAFRA logs) + Core Staff/HR in clean v2.* schema.
-- Ported from Pelbu Suites / v1 public.* schema with strict property_id + RLS isolation.
-- Recruitment, vacancies, careers, LMS, and sales claims are intentionally deferred.

CREATE SCHEMA IF NOT EXISTS v2;

-- === A. DOT HCS 2024 Self-Assessment ===
CREATE TABLE IF NOT EXISTS v2.dot_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  title text NOT NULL,
  star_rating int NOT NULL CHECK (star_rating IN (3, 4)),
  status text NOT NULL DEFAULT 'draft', -- draft | in_progress | submitted | archived
  inspector_name text,
  assessment_date date,
  notes text,
  created_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.dot_assessment_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  assessment_id uuid NOT NULL REFERENCES v2.dot_assessments(id) ON DELETE CASCADE,
  criterion_code text NOT NULL,
  met boolean,
  quality_score int CHECK (quality_score BETWEEN 1 AND 5),
  points_awarded numeric(6,2),
  remarks text,
  updated_by_staff_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (assessment_id, criterion_code)
);

CREATE TABLE IF NOT EXISTS v2.dot_assessment_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  assessment_id uuid NOT NULL REFERENCES v2.dot_assessments(id) ON DELETE CASCADE,
  criterion_code text NOT NULL,
  file_url text NOT NULL,
  label text,
  mime_type text,
  uploaded_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- === B. Compliance Document Vault ===
CREATE TABLE IF NOT EXISTS v2.property_compliance_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  name text NOT NULL,
  department text NOT NULL DEFAULT 'management',
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, name)
);

CREATE TABLE IF NOT EXISTS v2.property_compliance_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  category_id uuid REFERENCES v2.property_compliance_categories(id) ON DELETE SET NULL,
  title text NOT NULL,
  reference_no text,
  issuing_authority text,
  issued_date date,
  expiry_date date,
  file_url text NOT NULL,
  status text NOT NULL DEFAULT 'active', -- active | expiring_soon | expired | archived
  notes text,
  uploaded_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- === C. MoLHR Internal Service Rules (ISR) ===
CREATE TABLE IF NOT EXISTS v2.hr_internal_service_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  version_label text NOT NULL,
  status text NOT NULL DEFAULT 'draft', -- draft | submitted | approved | active | superseded
  content_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  submitted_at timestamptz,
  approved_at timestamptz,
  signed_pdf_url text,
  activated_at timestamptz,
  created_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, version_label)
);

-- === D. Kitchen / BAFRA Digital Logs ===
CREATE TABLE IF NOT EXISTS v2.fnb_waste_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  log_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Thimphu')::date,
  item_name text NOT NULL,
  qty numeric(10,3) NOT NULL,
  uom text NOT NULL DEFAULT 'kg',
  reason text,
  estimated_cost numeric(12,2) DEFAULT 0,
  logged_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.fnb_temp_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  equipment_name text NOT NULL,
  temp_c numeric(5,2) NOT NULL,
  in_range boolean NOT NULL DEFAULT true,
  corrective_action text,
  logged_by_staff_id uuid
);

CREATE TABLE IF NOT EXISTS v2.fnb_cleaning_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  log_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Thimphu')::date,
  area text NOT NULL,
  frequency text NOT NULL DEFAULT 'daily', -- daily | weekly | monthly
  completed boolean NOT NULL DEFAULT true,
  notes text,
  logged_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.fnb_gas_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  log_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Thimphu')::date,
  cylinders_opened int NOT NULL DEFAULT 0,
  cylinders_full int NOT NULL DEFAULT 0,
  leak_check_ok boolean NOT NULL DEFAULT true,
  notes text,
  logged_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- === E. Core Staff / HR ===
ALTER TABLE v2.staff
  ADD COLUMN IF NOT EXISTS department text,
  ADD COLUMN IF NOT EXISTS designation text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS join_date date,
  ADD COLUMN IF NOT EXISTS employment_status text NOT NULL DEFAULT 'active', -- active | probation | suspended | exited
  ADD COLUMN IF NOT EXISTS pf_pct numeric(5,2) NOT NULL DEFAULT 5.00,
  ADD COLUMN IF NOT EXISTS health_contrib_pct numeric(5,2) NOT NULL DEFAULT 1.00,
  ADD COLUMN IF NOT EXISTS module_access jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS restrict_to_shift boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS v2.staff_private_profiles (
  staff_id uuid PRIMARY KEY REFERENCES v2.staff(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  cid_number text,
  dob date,
  gender text,
  permanent_address text,
  emergency_contact_name text,
  emergency_contact_phone text,
  bank_name text,
  bank_account_no text,
  tpn text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.staff_employment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  staff_id uuid NOT NULL REFERENCES v2.staff(id) ON DELETE CASCADE,
  event_type text NOT NULL, -- hired | confirmed | promoted | transferred | warning | exited
  effective_date date NOT NULL,
  summary text NOT NULL,
  created_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.staff_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  staff_id uuid NOT NULL REFERENCES v2.staff(id) ON DELETE CASCADE,
  doc_type text NOT NULL, -- cid | medical | security_clearance | contract | certificate | other
  title text NOT NULL,
  file_url text NOT NULL,
  expiry_date date,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.staff_pay_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  staff_id uuid NOT NULL REFERENCES v2.staff(id) ON DELETE CASCADE,
  component_name text NOT NULL, -- basic | housing | transport | food | allowance | deduction
  kind text NOT NULL DEFAULT 'earning', -- earning | deduction
  amount_btn numeric(12,2) NOT NULL,
  taxable boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.staff_conduct_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  staff_id uuid NOT NULL REFERENCES v2.staff(id) ON DELETE CASCADE,
  severity text NOT NULL DEFAULT 'note', -- praise | note | verbal_warning | written_warning | final_warning
  incident_date date NOT NULL,
  summary text NOT NULL,
  recorded_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Rota & Shifts
CREATE TABLE IF NOT EXISTS v2.staff_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  staff_id uuid NOT NULL REFERENCES v2.staff(id) ON DELETE CASCADE,
  shift_date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,
  outlet text,
  shift_label text,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, staff_id, shift_date, start_time)
);

CREATE TABLE IF NOT EXISTS v2.rota_cover_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  name text NOT NULL,
  department text NOT NULL,
  slots jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Attendance Devices (ZKTeco SN + vendor-neutral webhook Bearer secret hash -> property_id).
CREATE TABLE IF NOT EXISTS v2.attendance_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  device_sn text NOT NULL UNIQUE,
  label text NOT NULL,
  vendor text NOT NULL DEFAULT 'zkteco', -- zkteco | webhook | kiosk
  secret_sha256 text,
  active boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Leave Management
CREATE TABLE IF NOT EXISTS v2.hr_leave_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  leave_type text NOT NULL, -- annual | sick | casual | maternity | paternity | bereavement | unpaid
  annual_days numeric(5,2) NOT NULL DEFAULT 0,
  carry_forward_max numeric(5,2) NOT NULL DEFAULT 0,
  paid boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, leave_type)
);

CREATE TABLE IF NOT EXISTS v2.hr_holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  holiday_date date NOT NULL,
  name text NOT NULL,
  UNIQUE (property_id, holiday_date)
);

CREATE TABLE IF NOT EXISTS v2.hr_leave_blackouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason text NOT NULL
);

CREATE TABLE IF NOT EXISTS v2.staff_leave (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  staff_id uuid NOT NULL REFERENCES v2.staff(id) ON DELETE CASCADE,
  leave_type text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  days numeric(5,2) NOT NULL CHECK (days > 0),
  reason text,
  status text NOT NULL DEFAULT 'pending', -- pending | supervisor_approved | approved | rejected | cancelled
  reviewed_by_staff_id uuid,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.hr_leave_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  staff_id uuid NOT NULL REFERENCES v2.staff(id) ON DELETE CASCADE,
  leave_type text NOT NULL,
  delta_days numeric(5,2) NOT NULL,
  ref_type text,
  ref_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.hr_leave_balances (
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  staff_id uuid NOT NULL REFERENCES v2.staff(id) ON DELETE CASCADE,
  leave_type text NOT NULL,
  balance_days numeric(6,2) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (property_id, staff_id, leave_type)
);

CREATE OR REPLACE FUNCTION v2.update_leave_balance_from_ledger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = v2, public
AS $$
BEGIN
  INSERT INTO v2.hr_leave_balances (property_id, staff_id, leave_type, balance_days, updated_at)
  VALUES (NEW.property_id, NEW.staff_id, NEW.leave_type, NEW.delta_days, now())
  ON CONFLICT (property_id, staff_id, leave_type)
  DO UPDATE SET balance_days = v2.hr_leave_balances.balance_days + EXCLUDED.balance_days, updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_hr_leave_ledger_balance ON v2.hr_leave_ledger;
CREATE TRIGGER trg_hr_leave_ledger_balance
  AFTER INSERT ON v2.hr_leave_ledger
  FOR EACH ROW EXECUTE FUNCTION v2.update_leave_balance_from_ledger();

-- Enterprise Payroll (with finalized immutability guards)
CREATE TABLE IF NOT EXISTS v2.payroll_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  period_ym text NOT NULL, -- YYYY-MM
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'open', -- open | closed
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, period_ym)
);

CREATE TABLE IF NOT EXISTS v2.payroll_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  period_id uuid NOT NULL REFERENCES v2.payroll_periods(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft', -- draft | calculated | approved | finalized | cancelled
  total_gross numeric(14,2) NOT NULL DEFAULT 0,
  total_deductions numeric(14,2) NOT NULL DEFAULT 0,
  total_net numeric(14,2) NOT NULL DEFAULT 0,
  approved_by_staff_id uuid,
  approved_at timestamptz,
  finalized_by_staff_id uuid,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.payroll_run_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  run_id uuid NOT NULL REFERENCES v2.payroll_runs(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES v2.staff(id) ON DELETE RESTRICT,
  days_worked numeric(5,2) NOT NULL DEFAULT 0,
  gross_btn numeric(12,2) NOT NULL DEFAULT 0,
  pf_btn numeric(12,2) NOT NULL DEFAULT 0,
  health_btn numeric(12,2) NOT NULL DEFAULT 0,
  pit_btn numeric(12,2) NOT NULL DEFAULT 0,
  other_deductions_btn numeric(12,2) NOT NULL DEFAULT 0,
  net_btn numeric(12,2) NOT NULL DEFAULT 0,
  paid boolean NOT NULL DEFAULT false,
  paid_at timestamptz,
  breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (run_id, staff_id)
);

CREATE TABLE IF NOT EXISTS v2.payroll_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  run_id uuid NOT NULL REFERENCES v2.payroll_runs(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES v2.staff(id) ON DELETE RESTRICT,
  label text NOT NULL,
  kind text NOT NULL DEFAULT 'earning', -- earning | deduction
  amount_btn numeric(12,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION v2.payroll_guard_finalized_run()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'finalized' AND (NEW.total_gross <> OLD.total_gross OR NEW.total_net <> OLD.total_net OR NEW.status <> 'finalized') THEN
    RAISE EXCEPTION 'Finalized payroll run % is immutable', OLD.id USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payroll_guard_finalized_run ON v2.payroll_runs;
CREATE TRIGGER trg_payroll_guard_finalized_run
  BEFORE UPDATE ON v2.payroll_runs
  FOR EACH ROW EXECUTE FUNCTION v2.payroll_guard_finalized_run();

CREATE OR REPLACE FUNCTION v2.payroll_guard_finalized_item()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status FROM v2.payroll_runs WHERE id = COALESCE(OLD.run_id, NEW.run_id);
  IF v_status = 'finalized' AND (TG_OP = 'DELETE' OR NEW.net_btn <> OLD.net_btn OR NEW.gross_btn <> OLD.gross_btn) THEN
    RAISE EXCEPTION 'Cannot alter finalized payroll item' USING ERRCODE = 'P0001';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_payroll_guard_finalized_item ON v2.payroll_run_items;
CREATE TRIGGER trg_payroll_guard_finalized_item
  BEFORE UPDATE OR DELETE ON v2.payroll_run_items
  FOR EACH ROW EXECUTE FUNCTION v2.payroll_guard_finalized_item();

-- HR Announcements
CREATE TABLE IF NOT EXISTS v2.hr_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  title text NOT NULL,
  body text NOT NULL,
  require_ack boolean NOT NULL DEFAULT false,
  created_by_staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS v2.hr_announcement_recipients (
  announcement_id uuid NOT NULL REFERENCES v2.hr_announcements(id) ON DELETE CASCADE,
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  staff_id uuid NOT NULL REFERENCES v2.staff(id) ON DELETE CASCADE,
  read_at timestamptz,
  acknowledged_at timestamptz,
  PRIMARY KEY (announcement_id, staff_id)
);

-- Enable RLS across all Phase 3 tables.
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'dot_assessments','dot_assessment_responses','dot_assessment_evidence',
    'property_compliance_categories','property_compliance_documents',
    'hr_internal_service_rules','fnb_waste_log','fnb_temp_log','fnb_cleaning_log','fnb_gas_log',
    'staff_private_profiles','staff_employment_events','staff_documents','staff_pay_components',
    'staff_conduct_records','staff_shifts','rota_cover_templates','attendance_devices',
    'hr_leave_policies','hr_holidays','hr_leave_blackouts','staff_leave',
    'hr_leave_ledger','hr_leave_balances','payroll_periods','payroll_runs',
    'payroll_run_items','payroll_adjustments','hr_announcements','hr_announcement_recipients'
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
