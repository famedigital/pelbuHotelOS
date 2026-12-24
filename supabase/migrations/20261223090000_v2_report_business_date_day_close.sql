-- Reporting money truth (additive).
-- 1. folio_lines / payments carry the hotel business date they were posted on
--    (properties.current_business_date at insert) and folio_lines carry the stay
--    night the charge belongs to (service_date). Revenue/occupancy reports use
--    service_date; ledgers and cashier reports use business_date.
-- 2. posted_by_staff_id for cashier audit.
-- 3. day_close_snapshots: append-only frozen figures written by night audit in the
--    same transaction that rolls the business date.
-- Amounts on posted lines are never touched; only the new metadata columns are filled.

ALTER TABLE v2.folio_lines
  ADD COLUMN IF NOT EXISTS business_date date,
  ADD COLUMN IF NOT EXISTS service_date date,
  ADD COLUMN IF NOT EXISTS date_source text NOT NULL DEFAULT 'posted',
  ADD COLUMN IF NOT EXISTS posted_by_staff_id uuid;

ALTER TABLE v2.payments
  ADD COLUMN IF NOT EXISTS business_date date,
  ADD COLUMN IF NOT EXISTS date_source text NOT NULL DEFAULT 'posted',
  ADD COLUMN IF NOT EXISTS posted_by_staff_id uuid;

CREATE OR REPLACE FUNCTION v2.try_iso_date(p text)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p IS NULL OR p !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RETURN NULL;
  END IF;
  RETURN p::date;
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$$;

-- Backfill history. Night-audit room lines name their night; catch-up audits
-- posted many nights on one wall-clock day, so trust the description there.
UPDATE v2.folio_lines l
SET business_date = COALESCE(
      CASE WHEN l.description LIKE 'Night audit room · %'
           THEN v2.try_iso_date(substring(l.description from '\d{4}-\d{2}-\d{2}'))
      END,
      (l.created_at AT TIME ZONE p.timezone)::date),
    date_source = 'backfill'
FROM v2.properties p
WHERE p.id = l.property_id
  AND l.business_date IS NULL;

UPDATE v2.folio_lines
SET service_date = COALESCE(
      v2.try_iso_date(substring(description from '\d{4}-\d{2}-\d{2}')),
      business_date)
WHERE service_date IS NULL;

UPDATE v2.payments pay
SET business_date = (pay.created_at AT TIME ZONE p.timezone)::date,
    date_source = 'backfill'
FROM v2.properties p
WHERE p.id = pay.property_id
  AND pay.business_date IS NULL;

CREATE OR REPLACE FUNCTION v2.stamp_posting_dates()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.business_date IS NULL THEN
    SELECT current_business_date INTO NEW.business_date
    FROM v2.properties
    WHERE id = NEW.property_id;
    IF NEW.business_date IS NULL THEN
      RAISE EXCEPTION 'property % has no business date', NEW.property_id;
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'folio_lines' THEN
    IF NEW.service_date IS NULL THEN
      NEW.service_date := COALESCE(
        v2.try_iso_date(substring(NEW.description from '\d{4}-\d{2}-\d{2}')),
        NEW.business_date);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS folio_lines_stamp_dates ON v2.folio_lines;
CREATE TRIGGER folio_lines_stamp_dates
  BEFORE INSERT ON v2.folio_lines
  FOR EACH ROW EXECUTE FUNCTION v2.stamp_posting_dates();

DROP TRIGGER IF EXISTS payments_stamp_dates ON v2.payments;
CREATE TRIGGER payments_stamp_dates
  BEFORE INSERT ON v2.payments
  FOR EACH ROW EXECUTE FUNCTION v2.stamp_posting_dates();

ALTER TABLE v2.folio_lines ALTER COLUMN business_date SET NOT NULL;
ALTER TABLE v2.folio_lines ALTER COLUMN service_date SET NOT NULL;
ALTER TABLE v2.payments ALTER COLUMN business_date SET NOT NULL;

CREATE INDEX IF NOT EXISTS folio_lines_property_business_date_idx
  ON v2.folio_lines (property_id, business_date);
CREATE INDEX IF NOT EXISTS folio_lines_property_service_date_idx
  ON v2.folio_lines (property_id, service_date);
CREATE INDEX IF NOT EXISTS payments_property_business_date_idx
  ON v2.payments (property_id, business_date);

-- Frozen day figures.
CREATE TABLE IF NOT EXISTS v2.day_close_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES v2.properties(id) ON DELETE RESTRICT,
  business_date date NOT NULL,
  payload jsonb NOT NULL,
  row_hash text NOT NULL,
  closed_by_staff_id uuid,
  closed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, business_date)
);

ALTER TABLE v2.day_close_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS day_close_snapshots_v2_app_select ON v2.day_close_snapshots;
CREATE POLICY day_close_snapshots_v2_app_select ON v2.day_close_snapshots
  FOR SELECT TO v2_app USING (true);
DROP POLICY IF EXISTS day_close_snapshots_v2_app_insert ON v2.day_close_snapshots;
CREATE POLICY day_close_snapshots_v2_app_insert ON v2.day_close_snapshots
  FOR INSERT TO v2_app WITH CHECK (true);
REVOKE UPDATE, DELETE, TRUNCATE ON v2.day_close_snapshots FROM v2_app;
GRANT SELECT, INSERT ON v2.day_close_snapshots TO v2_app;

-- Figures for one business date, computed from posted rows.
-- Ledger segment uses the booking's state at close: agent folio = city ledger,
-- not-yet-arrived = deposit ledger, in house = guest ledger, otherwise departed.
CREATE OR REPLACE FUNCTION v2.day_close_payload(p_property_id uuid, p_date date)
RETURNS jsonb
LANGUAGE sql
STABLE
AS $$
WITH lines AS (
  SELECT l.kind, l.description, l.net_amount, l.sc_amount, l.gst_amount, l.total_amount,
         l.business_date, l.service_date,
         CASE
           WHEN f.payer_type = 'agent' THEN 'city'
           WHEN b.status IN ('confirmed', 'held') THEN 'deposit'
           WHEN b.status = 'checked_in' THEN 'guest_in_house'
           ELSE 'guest_departed'
         END AS segment
  FROM v2.folio_lines l
  JOIN v2.folios f ON f.id = l.folio_id
  LEFT JOIN v2.bookings b ON b.id = f.booking_id
  WHERE l.property_id = p_property_id
    AND l.business_date <= p_date
),
ledger AS (
  SELECT segment,
         COALESCE(SUM(total_amount) FILTER (WHERE business_date < p_date), 0) AS opening,
         COALESCE(SUM(total_amount) FILTER (WHERE business_date = p_date AND kind <> 'payment'), 0) AS charges,
         COALESCE(-SUM(total_amount) FILTER (WHERE business_date = p_date AND kind = 'payment'), 0) AS payments,
         COALESCE(SUM(total_amount), 0) AS closing
  FROM lines
  GROUP BY segment
),
revenue AS (
  SELECT kind,
         COUNT(*) AS lines,
         SUM(net_amount) AS net, SUM(sc_amount) AS sc,
         SUM(gst_amount) AS gst, SUM(total_amount) AS total
  FROM lines
  WHERE business_date = p_date AND kind <> 'payment'
  GROUP BY kind
),
tenders AS (
  SELECT method, COUNT(*) AS count, SUM(amount) AS amount
  FROM v2.payments
  WHERE property_id = p_property_id AND business_date = p_date
  GROUP BY method
),
occupied AS (
  SELECT COUNT(DISTINCT ra.room_id) AS rooms
  FROM v2.room_assignments ra
  JOIN v2.booking_lines bl ON bl.id = ra.booking_line_id
  JOIN v2.bookings b ON b.id = bl.booking_id
  WHERE ra.property_id = p_property_id
    AND ra.active
    AND ra.stay_date = p_date
    AND b.status IN ('checked_in', 'checked_out')
),
room_rev AS (
  SELECT COALESCE(SUM(l.net_amount), 0) AS net
  FROM v2.folio_lines l
  WHERE l.property_id = p_property_id AND l.kind = 'room' AND l.service_date = p_date
),
movement AS (
  SELECT
    COUNT(*) FILTER (WHERE check_in = p_date AND status IN ('checked_in', 'checked_out')) AS arrivals,
    COUNT(*) FILTER (WHERE check_out = p_date AND status = 'checked_out') AS departures,
    COUNT(*) FILTER (WHERE check_in <= p_date AND p_date < check_out AND status IN ('checked_in', 'checked_out')) AS in_house,
    COUNT(*) FILTER (WHERE check_in = p_date AND status = 'no_show') AS no_shows,
    COUNT(*) FILTER (WHERE check_in = p_date AND status = 'cancelled') AS cancellations
  FROM v2.bookings
  WHERE property_id = p_property_id
),
reversals AS (
  SELECT COUNT(*) AS count, COALESCE(SUM(total_amount), 0) AS total
  FROM lines
  WHERE business_date = p_date AND kind = 'adjustment' AND description LIKE 'Reversal · %'
),
inventory AS (
  SELECT COUNT(*) AS rooms FROM v2.rooms WHERE property_id = p_property_id
)
SELECT jsonb_build_object(
  'version', 1,
  'business_date', p_date,
  'rooms', jsonb_build_object(
    'total', (SELECT rooms FROM inventory),
    'occupied', (SELECT rooms FROM occupied),
    'room_revenue_net', (SELECT net FROM room_rev)
  ),
  'movement', (SELECT to_jsonb(movement) FROM movement),
  'revenue', COALESCE((SELECT jsonb_agg(to_jsonb(revenue) ORDER BY kind) FROM revenue), '[]'::jsonb),
  'tenders', COALESCE((SELECT jsonb_agg(to_jsonb(tenders) ORDER BY method) FROM tenders), '[]'::jsonb),
  'reversals', (SELECT to_jsonb(reversals) FROM reversals),
  'ledger', jsonb_build_object(
    'segments', COALESCE((SELECT jsonb_agg(to_jsonb(ledger) ORDER BY segment) FROM ledger), '[]'::jsonb),
    'opening_total', COALESCE((SELECT SUM(opening) FROM ledger), 0),
    'charges_total', COALESCE((SELECT SUM(charges) FROM ledger), 0),
    'payments_total', COALESCE((SELECT SUM(payments) FROM ledger), 0),
    'closing_total', COALESCE((SELECT SUM(closing) FROM ledger), 0)
  )
);
$$;

-- Atomic close: lock the property, freeze the day, roll the date.
CREATE OR REPLACE FUNCTION v2.close_business_day(
  p_property_id uuid,
  p_business_date date,
  p_actor_staff_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_current date;
  v_payload jsonb;
  v_prev_closing numeric;
  v_opening numeric;
  v_id uuid;
  v_next date;
BEGIN
  SELECT current_business_date INTO v_current
  FROM v2.properties
  WHERE id = p_property_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  IF v_current <> p_business_date THEN
    IF EXISTS (
      SELECT 1 FROM v2.day_close_snapshots
      WHERE property_id = p_property_id AND business_date = p_business_date
    ) THEN
      RETURN jsonb_build_object('ok', true, 'alreadyClosed', true, 'nextDate', v_current);
    END IF;
    RETURN jsonb_build_object('ok', false, 'code', 'DATE_MISMATCH', 'currentBusinessDate', v_current);
  END IF;

  v_payload := v2.day_close_payload(p_property_id, p_business_date);

  SELECT (payload -> 'ledger' ->> 'closing_total')::numeric INTO v_prev_closing
  FROM v2.day_close_snapshots
  WHERE property_id = p_property_id AND business_date < p_business_date
  ORDER BY business_date DESC
  LIMIT 1;

  v_opening := (v_payload -> 'ledger' ->> 'opening_total')::numeric;
  v_payload := v_payload || jsonb_build_object(
    'ledger_check', jsonb_build_object(
      'previous_closing', v_prev_closing,
      'opening', v_opening,
      'variance', CASE WHEN v_prev_closing IS NULL THEN NULL ELSE v_opening - v_prev_closing END
    )
  );

  INSERT INTO v2.day_close_snapshots (property_id, business_date, payload, row_hash, closed_by_staff_id)
  VALUES (
    p_property_id,
    p_business_date,
    v_payload,
    encode(sha256(convert_to(v_payload::text, 'UTF8')), 'hex'),
    p_actor_staff_id
  )
  RETURNING id INTO v_id;

  v_next := p_business_date + 1;
  UPDATE v2.properties
  SET current_business_date = v_next,
      version = version + 1
  WHERE id = p_property_id;

  RETURN jsonb_build_object('ok', true, 'snapshotId', v_id, 'nextDate', v_next, 'payload', v_payload);
END;
$$;

GRANT EXECUTE ON FUNCTION v2.try_iso_date(text) TO v2_app;
GRANT EXECUTE ON FUNCTION v2.day_close_payload(uuid, date) TO v2_app;
GRANT EXECUTE ON FUNCTION v2.close_business_day(uuid, date, uuid) TO v2_app;
