BEGIN;
CREATE SCHEMA billing;
REVOKE ALL ON SCHEMA billing FROM PUBLIC;

CREATE TABLE billing.owner_factor (
  user_id text PRIMARY KEY REFERENCES public."User"("id") ON DELETE CASCADE,
  last_step bigint NOT NULL
);
CREATE TABLE billing.recovery_code (
  user_id text NOT NULL REFERENCES public."User"("id") ON DELETE CASCADE,
  digest text NOT NULL,
  used_at timestamptz,
  PRIMARY KEY (user_id, digest)
);
CREATE TABLE billing.login_attempts (
  user_id text PRIMARY KEY REFERENCES public."User"("id") ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts > 0)
);
CREATE TABLE billing.session (
  digest text PRIMARY KEY,
  user_id text NOT NULL REFERENCES public."User"("id") ON DELETE CASCADE,
  auth_version integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON billing.session(expires_at);

CREATE TABLE billing.customer (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{9,14}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON billing.customer(phone);

CREATE TABLE billing.product (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL,
  archived boolean NOT NULL DEFAULT false
);
INSERT INTO billing.product (category, name) VALUES
  ('Bouquets', 'Hand Bouquet'), ('Bouquets', 'Basket Bouquet'),
  ('Bouquets', 'Chocolate Bouquet'), ('Bouquets', 'Fruit Bouquet'),
  ('Flowers', 'Hairstyle Flowers'), ('Flowers', 'Bridal Flowers');

CREATE TABLE billing.invoice (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  customer_id uuid NOT NULL REFERENCES billing.customer(id),
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  bill_date date NOT NULL,
  due_date date,
  kind text NOT NULL CHECK (kind IN ('cash', 'credit')),
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array'),
  notes text NOT NULL DEFAULT '',
  total integer NOT NULL CHECK (total > 0),
  initial_payment integer NOT NULL CHECK (initial_payment >= 0 AND initial_payment <= total),
  received integer NOT NULL CHECK (received >= initial_payment AND received <= total),
  idem_key uuid NOT NULL UNIQUE,
  fingerprint text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'cash' AND due_date IS NULL AND initial_payment = total)
      OR (kind = 'credit' AND due_date IS NOT NULL AND due_date >= bill_date))
);
CREATE INDEX ON billing.invoice(customer_id, bill_date, number);
CREATE INDEX ON billing.invoice(bill_date);
CREATE INDEX ON billing.invoice(due_date) WHERE received < total;
CREATE TABLE billing.payment_batch (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idem_key uuid NOT NULL UNIQUE,
  fingerprint text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE billing.payment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES billing.invoice(id),
  batch_id uuid REFERENCES billing.payment_batch(id),
  paid_on date NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  method text NOT NULL CHECK (method IN ('Cash','UPI','Card','Bank transfer','Other')),
  notes text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, invoice_id)
);
CREATE UNIQUE INDEX ON billing.payment(invoice_id) WHERE batch_id IS NULL;
CREATE INDEX ON billing.payment(invoice_id, paid_on);
CREATE INDEX ON billing.payment(paid_on);

CREATE TABLE billing.expense (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spent_on date NOT NULL,
  category text NOT NULL,
  amount integer NOT NULL CHECK (amount > 0),
  method text NOT NULL CHECK (method IN ('Cash','UPI','Card','Bank transfer','Other')),
  notes text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE billing.audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor text NOT NULL,
  action text NOT NULL,
  target uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION billing.reject_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Billing history cannot be modified';
END;
$$;
CREATE TRIGGER payment_immutable BEFORE UPDATE OR DELETE ON billing.payment
FOR EACH ROW EXECUTE FUNCTION billing.reject_changes();
CREATE TRIGGER batch_immutable BEFORE UPDATE OR DELETE ON billing.payment_batch
FOR EACH ROW EXECUTE FUNCTION billing.reject_changes();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON billing.audit
FOR EACH ROW EXECUTE FUNCTION billing.reject_changes();
CREATE TRIGGER expense_immutable BEFORE UPDATE OR DELETE ON billing.expense
FOR EACH ROW EXECUTE FUNCTION billing.reject_changes();

DO $$
DECLARE entry record;
DECLARE role_name text;
BEGIN
  FOR entry IN SELECT tablename FROM pg_tables WHERE schemaname = 'billing' LOOP
    EXECUTE format('ALTER TABLE billing.%I ENABLE ROW LEVEL SECURITY', entry.tablename);
  END LOOP;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA billing FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA billing FROM %I', role_name);
    END IF;
  END LOOP;
END;
$$;
COMMIT;
