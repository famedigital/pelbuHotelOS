-- Per-property meal-plan & extra-bed rates + persistent per-night daily_plans on booking_lines
ALTER TABLE v2.properties
  ADD COLUMN IF NOT EXISTS cp_rate_per_pax numeric(12,2) NOT NULL DEFAULT 450,
  ADD COLUMN IF NOT EXISTS map_rate_per_pax numeric(12,2) NOT NULL DEFAULT 950,
  ADD COLUMN IF NOT EXISTS ap_rate_per_pax numeric(12,2) NOT NULL DEFAULT 1450,
  ADD COLUMN IF NOT EXISTS extra_bed_rate numeric(12,2) NOT NULL DEFAULT 1500;

ALTER TABLE v2.booking_lines
  ADD COLUMN IF NOT EXISTS daily_plans jsonb;
