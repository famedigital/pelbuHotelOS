-- Desk billing mode (standard / complementary FOC / no_bill) — must survive FO hydrate.
ALTER TABLE v2.bookings
  ADD COLUMN IF NOT EXISTS billing_mode text NOT NULL DEFAULT 'standard';

ALTER TABLE v2.bookings
  DROP CONSTRAINT IF EXISTS bookings_billing_mode_check;
ALTER TABLE v2.bookings
  ADD CONSTRAINT bookings_billing_mode_check
    CHECK (billing_mode IN ('standard', 'complementary', 'no_bill'));

COMMENT ON COLUMN v2.bookings.billing_mode IS
  'FO billing: standard (tax OK), complementary (FOC — no tax invoice), no_bill';

-- Backfill FOC from notes marker written by older desk builds.
UPDATE v2.bookings
SET billing_mode = 'complementary'
WHERE billing_mode = 'standard'
  AND (
    notes ILIKE '%FOC complementary%'
    OR notes ILIKE '%complementary — do not issue tax invoice%'
    OR notes ILIKE '%complementary - do not issue tax invoice%'
  );
