-- Custom CP/MAP/AP rate card rows can be removed (plan falls back to EP room + meal costs).
-- The API only deletes meal_plan <> 'EP' rows inside rates.cardClearPlanCell.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'v2_app') THEN
    GRANT DELETE ON v2.rate_card_cells TO v2_app;
  END IF;
END $$;
