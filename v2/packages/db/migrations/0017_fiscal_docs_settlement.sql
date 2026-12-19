-- RRCO sealed fiscal: settlement separate from lifecycle; RCP + payment refs.
-- Additive on v2.fiscal_docs / v2.payments; gapless seq via v2.property_sequences.

ALTER TABLE v2.fiscal_docs
  ADD COLUMN IF NOT EXISTS amount numeric(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS settlement_status text NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS party text,
  ADD COLUMN IF NOT EXISTS party_type text,
  ADD COLUMN IF NOT EXISTS guest_name text,
  ADD COLUMN IF NOT EXISTS stay_ref text,
  ADD COLUMN IF NOT EXISTS booking_id uuid,
  ADD COLUMN IF NOT EXISTS void_reason text,
  ADD COLUMN IF NOT EXISTS superseded_by uuid,
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS rcp_doc_no text,
  ADD COLUMN IF NOT EXISTS external_ref text,
  ADD COLUMN IF NOT EXISTS tender text,
  ADD COLUMN IF NOT EXISTS idempotency_key uuid;

CREATE UNIQUE INDEX IF NOT EXISTS fiscal_docs_idempotency
  ON v2.fiscal_docs (property_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE v2.payments
  ADD COLUMN IF NOT EXISTS fiscal_doc_id uuid REFERENCES v2.fiscal_docs(id),
  ADD COLUMN IF NOT EXISTS external_ref text,
  ADD COLUMN IF NOT EXISTS receipt_doc_no text;

COMMENT ON COLUMN v2.fiscal_docs.status IS 'Lifecycle: issued | void | superseded — never paid';
COMMENT ON COLUMN v2.fiscal_docs.settlement_status IS 'Collection: unpaid | partial | paid — independent of GST sales';
COMMENT ON COLUMN v2.fiscal_docs.amount IS 'Sealed taxable consideration; immutable after issue';
