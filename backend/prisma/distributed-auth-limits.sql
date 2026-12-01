BEGIN;
CREATE TABLE public.auth_request_window (
  key_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts > 0)
);
CREATE INDEX ON public.auth_request_window(expires_at);
ALTER TABLE public.auth_request_window ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_request_window FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON public.auth_request_window FROM %I', role_name);
    END IF;
  END LOOP;
END $$;
COMMIT;
