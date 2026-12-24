-- Payment inserts were failing with: record "new" has no field "service_date".
-- PL/pgSQL does not short-circuit AND, so the payments trigger evaluated
-- NEW.service_date even when TG_TABLE_NAME was payments. Nest the folio_lines
-- check so payment rows only stamp business_date.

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
