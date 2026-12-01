BEGIN;
ALTER TABLE public."User"
  ADD COLUMN IF NOT EXISTS "emailVerifiedAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "emailVerificationRequired" boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public."EmailVerificationToken" (
  "tokenHash" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES public."User"("id") ON DELETE CASCADE,
  "email" text NOT NULL,
  "expiresAt" timestamptz NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "EmailVerificationToken_userId_key" ON public."EmailVerificationToken"("userId");
ALTER TABLE public."EmailVerificationToken" ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','PUBLIC'] LOOP
    IF role_name = 'PUBLIC' THEN
      REVOKE ALL ON public."EmailVerificationToken" FROM PUBLIC;
    ELSIF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON public."EmailVerificationToken" FROM %I', role_name);
    END IF;
  END LOOP;
END $$;
COMMIT;
