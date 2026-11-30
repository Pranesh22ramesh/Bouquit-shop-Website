BEGIN;
ALTER TABLE public."Order" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE public."Order" DROP CONSTRAINT "Order_userId_fkey";
ALTER TABLE public."Order" ADD CONSTRAINT "Order_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES public."User" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "Order_userId_createdAt_idx" ON public."Order" ("userId", "createdAt");
COMMIT;
