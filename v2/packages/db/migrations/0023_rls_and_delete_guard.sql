-- Phase 0: Row-Level Security across all v2.* tables + archive-before-delete bulk-wipe guard.
-- Adapted from GoKora's proven 14-client multi-tenant safety patterns for Hotel OS Bhutan.
-- Idempotent: safe to re-run without dropping data.

CREATE SCHEMA IF NOT EXISTS v2;

-- 1. Session-context helpers (read-only, non-recursive).
CREATE OR REPLACE FUNCTION v2.current_property_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_property_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION v2.current_organization_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_organization_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION v2.current_agency_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_agency_org_id', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION v2.is_property_staff(p_property uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = v2, public
AS $$
  SELECT
    current_setting('app.bypass_rls', true) = '1'
    OR v2.current_property_id() = p_property
    OR EXISTS (
      SELECT 1
      FROM v2.staff s
      WHERE s.property_id = p_property
        AND s.active = true
        AND s.id = NULLIF(current_setting('app.current_staff_id', true), '')::uuid
    )
    OR EXISTS (
      SELECT 1
      FROM v2.properties p
      WHERE p.id = p_property
        AND p.organization_id = v2.current_organization_id()
    );
$$;

REVOKE ALL ON FUNCTION v2.is_property_staff(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION v2.is_property_staff(uuid) TO authenticated, service_role;

-- 2. Archive-before-delete table (snapshots deleted rows as JSONB).
CREATE TABLE IF NOT EXISTS v2.property_delete_archive (
  id bigserial PRIMARY KEY,
  table_name text NOT NULL,
  property_id uuid,
  row_data jsonb NOT NULL,
  deleted_by text,
  deleted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_property_delete_archive_prop_at
  ON v2.property_delete_archive (property_id, deleted_at DESC);

-- 3. Bulk-delete refusal trigger (adapted from GoKora refuse_bulk_shop_delete).
-- Allows deletes on demo/e2e properties or when hos.allow_property_wipe = exact slug in tx.
CREATE OR REPLACE FUNCTION v2.guard_bulk_property_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = v2, public
AS $$
DECLARE
  v_cap int := COALESCE(NULLIF(TG_ARGV[0], '')::int, 5);
  v_prop_id uuid := NULL;
  v_slug text := NULL;
  v_allow text := COALESCE(current_setting('hos.allow_property_wipe', true), '');
  v_key text;
  v_count int;
  v_row jsonb := to_jsonb(OLD);
BEGIN
  IF v_row ? 'property_id' AND NULLIF(v_row->>'property_id', '') IS NOT NULL THEN
    v_prop_id := (v_row->>'property_id')::uuid;
  END IF;

  INSERT INTO v2.property_delete_archive (table_name, property_id, row_data, deleted_by)
  VALUES (TG_TABLE_NAME, v_prop_id, v_row, current_user);

  IF v_prop_id IS NULL THEN
    RETURN OLD;
  END IF;

  SELECT slug INTO v_slug FROM v2.properties WHERE id = v_prop_id LIMIT 1;

  -- Demo/seed/e2e properties may be cleaned freely in tests.
  IF v_slug IN ('demo-hotel', 'e2e-hotel') OR v_slug LIKE 'e2e-%' OR v_slug LIKE '%-seed-%' THEN
    RETURN OLD;
  END IF;

  -- Explicit slug-matched wipe override inside a SECURITY DEFINER RPC.
  IF v_slug IS NOT NULL AND v_allow = v_slug THEN
    RETURN OLD;
  END IF;

  v_key := 'hos.del_cnt_' || TG_TABLE_NAME;
  v_count := COALESCE(NULLIF(current_setting(v_key, true), '')::int, 0) + 1;
  PERFORM set_config(v_key, v_count::text, true);

  IF v_count > v_cap THEN
    RAISE EXCEPTION
      'Bulk delete refused on v2.% for property % (% > cap %). Set hos.allow_property_wipe = % inside an approved archive RPC.',
      TG_TABLE_NAME, COALESCE(v_slug, v_prop_id::text), v_count, v_cap, COALESCE(v_slug, '<slug>')
      USING ERRCODE = 'P0001';
  END IF;

  RETURN OLD;
END;
$$;

-- Attach bulk-delete refusal trigger to high-value tables (when present).
DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT * FROM (VALUES
      ('bookings', 2),
      ('folio_lines', 2),
      ('payments', 2),
      ('fiscal_docs', 1),
      ('guests', 5),
      ('rooms', 5),
      ('staff', 3),
      ('pos_orders', 2),
      ('menu_items', 5),
      ('procurement_bills', 2)
    ) AS t(tbl, cap)
  LOOP
    IF to_regclass(format('v2.%I', rec.tbl)) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_guard_bulk_delete_%I ON v2.%I', rec.tbl, rec.tbl);
      EXECUTE format(
        'CREATE TRIGGER trg_guard_bulk_delete_%I BEFORE DELETE ON v2.%I FOR EACH ROW EXECUTE FUNCTION v2.guard_bulk_property_delete(%s)',
        rec.tbl, rec.tbl, rec.cap
      );
    END IF;
  END LOOP;
END;
$$;

-- 4. Enable RLS on every base table in schema v2 with tenant-scoped policies.
-- service_role retains access for trusted backend RPCs/migrations/cron.
DO $$
DECLARE
  r record;
  has_prop boolean;
  has_org boolean;
  has_agency boolean;
BEGIN
  FOR r IN
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'v2'
      AND table_type = 'BASE TABLE'
    ORDER BY table_name
  LOOP
    EXECUTE format('ALTER TABLE v2.%I ENABLE ROW LEVEL SECURITY', r.table_name);

    -- Service role full access policy (idempotent).
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'v2' AND tablename = r.table_name AND policyname = 'v2_service_role_all'
    ) THEN
      EXECUTE format(
        'CREATE POLICY v2_service_role_all ON v2.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
        r.table_name
      );
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'v2' AND table_name = r.table_name AND column_name = 'property_id'
    ) INTO has_prop;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'v2' AND table_name = r.table_name AND column_name = 'organization_id'
    ) INTO has_org;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'v2' AND table_name = r.table_name AND column_name = 'agency_org_id'
    ) INTO has_agency;

    IF has_prop THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'v2' AND tablename = r.table_name AND policyname = 'v2_property_isolation'
      ) THEN
        EXECUTE format(
          'CREATE POLICY v2_property_isolation ON v2.%I FOR ALL TO authenticated USING (v2.is_property_staff(property_id)) WITH CHECK (v2.is_property_staff(property_id))',
          r.table_name
        );
      END IF;
    ELSIF has_org THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'v2' AND tablename = r.table_name AND policyname = 'v2_org_isolation'
      ) THEN
        EXECUTE format(
          'CREATE POLICY v2_org_isolation ON v2.%I FOR ALL TO authenticated USING (organization_id = v2.current_organization_id()) WITH CHECK (organization_id = v2.current_organization_id())',
          r.table_name
        );
      END IF;
    ELSIF has_agency THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'v2' AND tablename = r.table_name AND policyname = 'v2_agency_isolation'
      ) THEN
        EXECUTE format(
          'CREATE POLICY v2_agency_isolation ON v2.%I FOR ALL TO authenticated USING (agency_org_id = v2.current_agency_org_id()) WITH CHECK (agency_org_id = v2.current_agency_org_id())',
          r.table_name
        );
      END IF;
    ELSE
      -- Global/ledger/control tables: deny authenticated directly (service_role only).
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'v2' AND tablename = r.table_name AND policyname = 'v2_deny_authenticated'
      ) THEN
        EXECUTE format(
          'CREATE POLICY v2_deny_authenticated ON v2.%I FOR ALL TO authenticated USING (false) WITH CHECK (false)',
          r.table_name
        );
      END IF;
    END IF;
  END LOOP;
END;
$$;
