-- Apply before supabase/private-table-security.sql when the SEO tables are absent.
-- Keep existing metadata and administrator settings.
BEGIN;
CREATE TABLE IF NOT EXISTS public."SeoConfig" (
  "id" TEXT PRIMARY KEY,
  "businessName" TEXT NOT NULL DEFAULT 'MIDHUNYAS Petals',
  "businessSlogan" TEXT NOT NULL DEFAULT 'Karur''s Finest Flower Shop',
  "address" TEXT NOT NULL DEFAULT 'Karur, Tamil Nadu, India',
  "city" TEXT NOT NULL DEFAULT 'Karur',
  "state" TEXT NOT NULL DEFAULT 'Tamil Nadu',
  "country" TEXT NOT NULL DEFAULT 'India',
  "postalCode" TEXT NOT NULL DEFAULT '639001',
  "phone" TEXT NOT NULL DEFAULT '+91 9942071721',
  "whatsapp" TEXT NOT NULL DEFAULT '+91 9942071721',
  "email" TEXT NOT NULL DEFAULT 'miudhunyas2012karur@gmail.com',
  "latitude" TEXT NOT NULL DEFAULT '10.9601',
  "longitude" TEXT NOT NULL DEFAULT '78.0766',
  "googleMapsUrl" TEXT NOT NULL DEFAULT '',
  "businessHours" JSONB,
  "logoUrl" TEXT NOT NULL DEFAULT '',
  "faviconUrl" TEXT NOT NULL DEFAULT '',
  "defaultOgImage" TEXT NOT NULL DEFAULT '',
  "ga4MeasurementId" TEXT NOT NULL DEFAULT '',
  "gtmContainerId" TEXT NOT NULL DEFAULT '',
  "gscVerificationCode" TEXT NOT NULL DEFAULT '',
  "bingVerificationCode" TEXT NOT NULL DEFAULT '',
  "facebookAppId" TEXT NOT NULL DEFAULT '',
  "instagramUrl" TEXT NOT NULL DEFAULT '',
  "facebookUrl" TEXT NOT NULL DEFAULT '',
  "twitterHandle" TEXT NOT NULL DEFAULT '',
  "siteUrl" TEXT NOT NULL DEFAULT 'https://karurflowershop.vercel.app',
  "robotsCustomRules" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE IF NOT EXISTS public."SeoPage" (
  "id" TEXT PRIMARY KEY,
  "pageKey" TEXT NOT NULL,
  "pageTitle" TEXT NOT NULL,
  "metaTitle" TEXT NOT NULL,
  "metaDescription" TEXT NOT NULL,
  "keywords" TEXT NOT NULL DEFAULT '',
  "canonicalUrl" TEXT NOT NULL DEFAULT '',
  "robots" TEXT NOT NULL DEFAULT 'index, follow',
  "ogTitle" TEXT NOT NULL DEFAULT '',
  "ogDescription" TEXT NOT NULL DEFAULT '',
  "ogImage" TEXT NOT NULL DEFAULT '',
  "twitterTitle" TEXT NOT NULL DEFAULT '',
  "twitterDescription" TEXT NOT NULL DEFAULT '',
  "twitterImage" TEXT NOT NULL DEFAULT '',
  "schemaType" TEXT NOT NULL DEFAULT 'WebPage',
  "customJsonLd" TEXT NOT NULL DEFAULT '',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "SeoPage_pageKey_key" ON public."SeoPage"("pageKey");

ALTER TABLE public."SeoConfig" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SeoPage" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."SeoConfig", public."SeoPage" FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public."SeoConfig", public."SeoPage" FROM %I', role_name);
    END IF;
  END LOOP;
END $$;
COMMIT;
