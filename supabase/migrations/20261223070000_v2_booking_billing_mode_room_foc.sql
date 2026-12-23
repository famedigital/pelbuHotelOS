-- Room FOC with meals charged: room nights post Nu 0, meal plan still posts (tax invoice allowed).
-- Additive: widens the CHECK only; existing rows are untouched.
ALTER TABLE v2.bookings
  DROP CONSTRAINT IF EXISTS bookings_billing_mode_check;
ALTER TABLE v2.bookings
  ADD CONSTRAINT bookings_billing_mode_check
    CHECK (billing_mode IN ('standard', 'complementary', 'room_foc', 'no_bill'));

COMMENT ON COLUMN v2.bookings.billing_mode IS
  'FO billing: standard (tax OK), complementary (FOC — no tax invoice), room_foc (room free, meals charged — tax OK), no_bill';
