BEGIN;
CREATE TABLE billing.draft (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES public."User"("id") ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON billing.draft(owner_id, updated_at);
ALTER TABLE billing.draft ENABLE ROW LEVEL SECURITY;
COMMIT;
