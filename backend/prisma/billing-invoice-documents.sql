BEGIN;

CREATE TABLE billing.invoice_document (
  invoice_id uuid NOT NULL REFERENCES billing.invoice(id),
  revision integer NOT NULL CHECK (revision > 0),
  kind text NOT NULL CHECK (kind IN ('original', 'partial', 'paid', 'reversed', 'voided')),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 8388608),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (invoice_id, revision),
  CHECK (kind <> 'original' OR revision = 1)
);

ALTER TABLE billing.invoice_document ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON billing.invoice_document FROM PUBLIC;
CREATE TRIGGER invoice_document_immutable
BEFORE UPDATE OR DELETE ON billing.invoice_document
FOR EACH ROW EXECUTE FUNCTION billing.reject_changes();

COMMIT;
