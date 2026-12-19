-- Fix catalog_rev bump: properties may not have updated_at; grant to app role when present.
ALTER TABLE v2.properties
  ADD COLUMN IF NOT EXISTS catalog_rev bigint NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION v2.bump_catalog_rev(p_property uuid)
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
SET search_path = v2, public
AS $$
  UPDATE v2.properties
  SET catalog_rev = COALESCE(catalog_rev, 1) + 1
  WHERE id = p_property
  RETURNING catalog_rev;
$$;

REVOKE ALL ON FUNCTION v2.bump_catalog_rev(uuid) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
    GRANT EXECUTE ON FUNCTION v2.bump_catalog_rev(uuid) TO v2_app;
  END IF;
END $$;
