BEGIN;

DO $$
DECLARE old_constraint text;
BEGIN
  SELECT conname INTO old_constraint FROM pg_constraint
    WHERE conrelid = 'billing.invoice'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%received >= initial_payment%';
  IF old_constraint IS NULL THEN RAISE EXCEPTION 'Expected invoice balance constraint is missing'; END IF;
  EXECUTE format('ALTER TABLE billing.invoice DROP CONSTRAINT %I', old_constraint);
END
$$;

ALTER TABLE billing.invoice
  ADD COLUMN voided_on date,
  ADD COLUMN replaces uuid UNIQUE REFERENCES billing.invoice(id),
  ADD CONSTRAINT invoice_net_received CHECK (received >= 0 AND received <= total),
  ADD CONSTRAINT invoice_valid_void CHECK (voided_on IS NULL OR (received = 0 AND voided_on >= bill_date));
CREATE INDEX ON billing.invoice(voided_on) WHERE voided_on IS NOT NULL;

CREATE TABLE billing.invoice_void (
  invoice_id uuid PRIMARY KEY REFERENCES billing.invoice(id),
  request_id uuid NOT NULL UNIQUE,
  voided_on date NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 500),
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE billing.payment_reversal (
  payment_id uuid PRIMARY KEY REFERENCES billing.payment(id),
  request_id uuid NOT NULL UNIQUE,
  reversed_on date NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 500),
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON billing.payment_reversal(reversed_on);

ALTER TABLE billing.invoice_void ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing.payment_reversal ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER invoice_void_immutable BEFORE UPDATE OR DELETE ON billing.invoice_void
FOR EACH ROW EXECUTE FUNCTION billing.reject_changes();
CREATE TRIGGER payment_reversal_immutable BEFORE UPDATE OR DELETE ON billing.payment_reversal
FOR EACH ROW EXECUTE FUNCTION billing.reject_changes();

CREATE FUNCTION billing.protect_invoice_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR
    (to_jsonb(OLD) - ARRAY['received','voided_on']) IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['received','voided_on']) OR
    (OLD.voided_on IS NOT NULL AND NEW IS DISTINCT FROM OLD) THEN
    RAISE EXCEPTION 'The invoice snapshot is immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invoice_snapshot_immutable BEFORE UPDATE OR DELETE ON billing.invoice
FOR EACH ROW EXECUTE FUNCTION billing.protect_invoice_snapshot();

-- The reversal is a new cash movement. Past reporting periods retain the
-- original payment and the reversal is recognized on its effective date.
CREATE VIEW billing.cash_movement WITH (security_invoker = true) AS
  SELECT invoice_id, batch_id, paid_on, amount FROM billing.payment
  UNION ALL
  SELECT p.invoice_id, p.batch_id, r.reversed_on, -p.amount
  FROM billing.payment_reversal r JOIN billing.payment p ON p.id = r.payment_id;

COMMIT;
