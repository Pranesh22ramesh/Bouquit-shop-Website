BEGIN;
ALTER TABLE billing.customer
  ADD COLUMN whatsapp_verified_at timestamptz,
  ADD COLUMN whatsapp_consent_at timestamptz,
  ADD COLUMN whatsapp_opted_out_at timestamptz;

CREATE TABLE billing.message (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES billing.invoice(id),
  kind text NOT NULL CHECK (kind IN ('invoice', 'reminder', 'paid')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','accepted','sent','delivered','read','failed','uncertain','skipped')),
  attempts integer NOT NULL DEFAULT 0,
  next_at timestamptz NOT NULL DEFAULT now(),
  changed_at timestamptz NOT NULL DEFAULT now(),
  provider_id text UNIQUE,
  failure text,
  UNIQUE (invoice_id, kind)
);
CREATE INDEX ON billing.message (next_at) WHERE status = 'queued';
ALTER TABLE billing.message ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION billing.queue_invoice_message() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_kind text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    event_kind := 'invoice';
  ELSIF OLD.received < OLD.total AND NEW.received = NEW.total THEN
    event_kind := 'paid';
  END IF;

  IF event_kind IS NOT NULL AND EXISTS (
    SELECT 1 FROM billing.customer c
    WHERE c.id = NEW.customer_id AND c.whatsapp_verified_at IS NOT NULL
      AND c.whatsapp_consent_at IS NOT NULL AND c.whatsapp_opted_out_at IS NULL
  ) THEN
    INSERT INTO billing.message(invoice_id, kind) VALUES (NEW.id, event_kind) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invoice_messages AFTER INSERT OR UPDATE OF received ON billing.invoice
FOR EACH ROW EXECUTE FUNCTION billing.queue_invoice_message();
COMMIT;
