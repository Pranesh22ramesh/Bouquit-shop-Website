BEGIN;
CREATE TABLE billing.cash_closing (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  closed_on date NOT NULL,
  opening integer NOT NULL CHECK (opening >= 0),
  counted integer NOT NULL CHECK (counted >= 0),
  receipts bigint NOT NULL,
  expenses bigint NOT NULL CHECK (expenses >= 0),
  note text NOT NULL CHECK (length(note) <= 500),
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX cash_closing_by_date ON billing.cash_closing(closed_on, created_at DESC, id DESC);
ALTER TABLE billing.cash_closing ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE billing.cash_closing FROM PUBLIC;
CREATE TRIGGER cash_closing_immutable BEFORE UPDATE OR DELETE ON billing.cash_closing
FOR EACH ROW EXECUTE FUNCTION billing.reject_changes();
COMMIT;
