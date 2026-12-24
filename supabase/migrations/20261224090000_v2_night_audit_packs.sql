-- Night-audit pack frozen against the day-close snapshot.
-- Append-only: the pack a manager signed cannot be rewritten.

CREATE TABLE IF NOT EXISTS v2.night_audit_packs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  business_date date NOT NULL,
  snapshot_id uuid NOT NULL REFERENCES v2.day_close_snapshots(id) ON DELETE RESTRICT,
  payload jsonb NOT NULL,
  row_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, business_date)
);

ALTER TABLE v2.night_audit_packs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS night_audit_packs_v2_app_select ON v2.night_audit_packs;
CREATE POLICY night_audit_packs_v2_app_select ON v2.night_audit_packs
  FOR SELECT TO v2_app USING (true);
DROP POLICY IF EXISTS night_audit_packs_v2_app_insert ON v2.night_audit_packs;
CREATE POLICY night_audit_packs_v2_app_insert ON v2.night_audit_packs
  FOR INSERT TO v2_app WITH CHECK (true);
REVOKE UPDATE, DELETE, TRUNCATE ON v2.night_audit_packs FROM v2_app;
GRANT SELECT, INSERT ON v2.night_audit_packs TO v2_app;
