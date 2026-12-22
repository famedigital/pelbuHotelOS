-- 0033_pos_open_checks_version.sql
-- Optimistic concurrency version column for multi-device POS open checks.

ALTER TABLE v2.pos_open_checks
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

-- 0028 created these without RLS. The API connects as v2_app (no BYPASSRLS), so it needs its own policy.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pos_open_checks', 'pos_check_lines']
  LOOP
    EXECUTE format('ALTER TABLE v2.%I ENABLE ROW LEVEL SECURITY', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON v2.%I TO v2_app', t);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'v2' AND tablename = t AND policyname = t || '_v2_app'
      ) THEN
        EXECUTE format('CREATE POLICY %I ON v2.%I FOR ALL TO v2_app USING (true) WITH CHECK (true)', t || '_v2_app', t);
      END IF;
    END IF;
  END LOOP;
END $$;
