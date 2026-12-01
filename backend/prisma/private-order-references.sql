BEGIN;
CREATE TABLE public.order_reference (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uploader_id text REFERENCES public."User"("id") ON DELETE SET NULL,
  order_id text REFERENCES public."Order"("id") ON DELETE CASCADE,
  image bytea NOT NULL CHECK (octet_length(image) BETWEEN 12 AND 300000),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days'
);
CREATE INDEX ON public.order_reference(uploader_id, created_at);
CREATE INDEX ON public.order_reference(order_id);
CREATE INDEX ON public.order_reference(expires_at) WHERE order_id IS NULL;
ALTER TABLE public.order_reference ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_reference FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON public.order_reference FROM %I', role_name);
    END IF;
  END LOOP;
END $$;
COMMIT;
