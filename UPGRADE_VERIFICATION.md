# Storefront and billing upgrade

## Original invoice artwork

- New PDFs embed the supplied 1076 × 1600 JPEG unchanged. The renderer covers the printed sample item so the invoice can show its actual items and payments. Invoice values and key headings remain searchable. A4 printing fits the design proportionally and the reference-size proof preserves its exact aspect ratio. Previously archived PDFs retain their original bytes.
- The same-scale overlay measured 99.98% dark-pixel intersection over union in the fixed artwork, excluding fields populated by billing. The previous redraw measured 32.89% using the same method. The source resolution limits the sharpness of the fixed artwork.
- Rendered and inspected seven flattened samples, including cash, credit, partial settlement, full settlement, Tamil text, and a 31-page invoice. PDF extraction confirmed headers, totals, and the absence of form fields. The focused renderer test confirmed that the original JPEG is embedded once and reused across pages. Run `node scripts/invoice-samples.cjs` to regenerate the synthetic proofs.

## Sales reporting, Tamil storefront, and SEO recovery

- Added owner-only date presets, daily ledger trends, historical overdue balance, invoice-item sales and printable analytics. CSV item names are neutralized before spreadsheet import. Billing API checks reconciled billed sales, collections, expenses, and outstanding amounts with the daily report, including cash reversals and voids.
- Added Tamil and English selection to the public storefront. The preference applies after reload. Navigation, homepage, FAQs, catalog filters, both studios, gift finder, sign-in and recovery, and major cart and checkout fields have Tamil strings. Merchant-entered catalog text, some order and product details, admin tools, and billing still have English-only content.
- Checkout now uses the existing cart pricing rule to display customized item amounts. Shipping fields have programmatic labels and the earliest requested delivery date follows Asia/Kolkata.
- Public SEO metadata falls back to the shop defaults when PostgreSQL reports a missing table or column. Other failures and admin operations remain visible to operators. Added an additive SQL repair for missing SEO tables. The exact live cause remains unconfirmed without Render logs or the production schema.
- The authenticated Vercel CLI confirmed the public project root is `frontend` and the production API URL differs from `/api`. Billing is a separate project rooted at `.`. The live settings, deployment aliases, and production database were left unchanged while the backup gate remains blocked.
- Billing uses the storefront's WebAssembly Rollup package after Windows application control rejected the native module. Both toolchains retain their existing build entry points.
- Final local regression passed 16 backend tests, 11 billing API tests, PostgreSQL checkout, both Edge suites, and the WhatsApp mock. The SEO repair ran twice on a new isolated database. Prisma could write both tables and PostgreSQL reported RLS enabled. Frontend lint reported zero errors and five existing warnings.
- The local mobile Lighthouse run measured LCP at 2.41 seconds and CLS at 0. Performance was 98 and accessibility, best practices, and SEO were 100. The Tamil dictionary is loaded on demand. The HTML initializes the stored theme with the same fixed script under a CSP hash, avoiding a blocking request. Production performance still needs measurement.
- Daily Closing records the owner’s opening and counted cash against the cash ledger at the time of the count. The original difference and note remain in history. Later receipts or expense changes surface for review. UPI, cards and other non-cash methods do not contribute to the cash count.
- The targeted follow-up passed 12 billing API tests and the Edge cash-count workflow. An isolated PostgreSQL restore preserved both cash counts, both matching audit records, and 48 invoice PDFs. PDF checksums and invoice balances reconciled, RLS was enabled for cash closing, and browser database roles had no read access.

## Invoice archives and draft recovery

- A fresh PostgreSQL check reached the configured production runtime and session pools with TLS required. Both rejected the saved passwords. Render and Supabase displayed sign-in screens. Production backup, migration, live SEO diagnosis, and promotion remain blocked.
- Finalization, partial payments, settlement, reversal and void now store flattened PDF bytes and SHA-256 hashes in the same transaction as the ledger change. The owner can download each version from PDF History. Invoices issued before the migration can still be rendered from their ledger records. The archive holds versions from the first subsequent change onward.
- Offline draft recovery keeps one optional AES-GCM encrypted copy in the current browser for up to 24 hours. The owner must sign in and enter the separate draft passphrase to recover it. The existing draft ID and version checks protect sync, and finalization still requires connectivity.
- The isolated checkout suite, 15 backend tests, 10 billing API tests and mocked WhatsApp tests passed. Invoice PDF checks covered private access, published hashes, byte equality, unchanged originals after voiding, and flattened A4 output. Local credit-original, credit-paid, and cash-voided samples rendered and were visually checked.
- Edge passed 15 storefront viewport checks and the billing workflow, including tab closure, wrong-passphrase rejection, correct recovery, draft sync, ciphertext removal, finalization, and PDF download. Production builds for both apps passed.
- The isolated PostgreSQL restore recovered 31 invoices, 37 cash movements, and 12 archived PDFs. All PDF hashes and ledger totals reconciled. RLS was enabled, browser roles had no read access, and the history trigger rejected an attempted update. The Git history scan found zero secrets.

## 1 December follow-up

- Confirmed HTTP 200 on the correct Render service health and old catalog routes. The upgraded catalog and the live Vercel health proxy return 404. Fixed the Render hostname in both storefront configurations, the billing proxy, the Render blueprint and the reminder workflow. The existing storefront Vercel project uses the `frontend` root. Created the separate `karurflowershop-billing` project.
- Confirmed TCP reachability to the Supabase project direct host and both configured pooler ports. Native PostgreSQL TLS connection attempts rejected the saved password. Production backup, restored-data checks, migrations and release are blocked. The Windows browser tool stopped when it could not verify the active dashboard URL. Its session did not provide deployment logs or secret settings.
- Added an immutable payment reversal and invoice void ledger. Current invoices can be voided after reversing recorded payments, with a fresh owner factor, reason, and idempotency key. A replacement gets a new invoice number and links to the original. Report totals recognize reversals and voids on their effective dates, preserving the original history.
- Added opt-in customer email verification. Tokens expire after 30 minutes and are hashed and single use. New accounts subject to verification have checkout, review and reference upload gates. Existing accounts retain access. Production mail delivery has not been verified.
- Added private reference photo uploads to the website checkout. Photos are checked, decoded and re-encoded as WebP. PostgreSQL stores up to 300 KB per photo. Order checkout claims the upload atomically. An authenticated order owner or the shop owner can download it through the order API. Unattached photos expire after seven days and are pruned during later uploads.
- Added PostgreSQL auth rate limits alongside local backoff. The isolated database admitted exactly two of five concurrent requests for a two-request budget. Production proxy IP handling still needs verification.
- Rebuilt the fixed invoice artwork using the reference geometry, serif lettering, black shop mark and vector ornaments. Generated and rendered A4 cash, credit, partial and settled samples and a reference-ratio proof. The in-chat reference was visible at 1076 × 1600. It was not available as a file for a pixel overlay. The exact original font, logo source and physical paper size remain unverified.
- The final local mobile Lighthouse run scored 97 performance and 100 each for accessibility, best practices, and SEO. LCP was 2.6 seconds, above the 2.5 second target. CLS was 0.
- A real browser showed the live storefront uses a direct Render API URL. Catalog requests succeed, but the SEO config and gallery SEO endpoints return HTTP 500. The new Vercel build guard requires the same-origin `/api` proxy in production. The cause of the live SEO responses still needs backend log and schema access.
- Vercel promoted the new billing project's first build despite the explicit preview target. Both automatic aliases were removed and the intended billing URL again returned HTTP 404. The generated build URL redirected unauthenticated requests. No live billing API or production data was connected.

The latest local run passed 15 backend tests, 10 billing API tests, the PostgreSQL checkout suite, both Edge smoke suites, and the WhatsApp mock suite. The isolated restore recovered 23 invoices and 28 payment movements with zero ledger reconciliation errors. The [OWASP ASVS](https://asvs.owasp.org/) review remains partial. Tests covered owner MFA, session isolation, single-use verification, upload authorization, rate limits, SQL parameterization paths, financial immutability, and restoration. Production roles, secrets, ingress and recovery remain unverified.

## Progress

- [x] Read the production Git refs, existing launch gates, storefront, backend and database schema.
- [x] Capture the existing public and local homepage in Edge at 1440, 768 and 390 pixels.
- [x] Implement catalog pagination, budget filtering, search hints, bouquet and bridal quote forms, a gift finder, product photo enlargement, recently viewed designs and a missing page.
- [x] Preserve website orders when deleting a customer and scope private frontend requests to their account session.
- [x] Add owner MFA, a separate billing session and RLS on the private billing schema.
- [x] Implement manual cash and credit billing, payment allocation, expenses, statements, invoice PDFs, and report CSV download.
- [x] Save versioned billing drafts. Sync explicitly queued drafts when an open tab reconnects.
- [x] Verify the WhatsApp outbox with a mock provider and leave live delivery disabled.
- [x] Restore an isolated PostgreSQL backup and reconcile the restored invoices and payments.
- [ ] Verify production backup and database reachability, deploy Render and both Vercel projects, and smoke test the live release.
- [ ] Finish the business workflows and wider QA listed below.

## Evidence

| Check | Observed result |
| --- | --- |
| `npm test` | 15 passed, 0 failed. |
| `node backend/scripts/test-checkout.cjs --serve` | PostgreSQL checkout, refresh rotation, account recovery, admin TOTP and order retention assertions passed. |
| `node --test scripts/billing-api-smoke.cjs` | 9 passed, 0 failed. Covers owner and customer separation, duplicate submissions, distinct customer records, concurrent overpayment, saved payments, combined PDF and statements, versioned drafts, and logout. |
| `node scripts/whatsapp-smoke.cjs` | Mock media upload, invoice, reminder, settlement, concurrent workers, signed delivery events and opt-out passed. No live messages sent. |
| `npm run test:browser` | Edge passed 22 public page and viewport checks and the isolated store checkout flow. |
| `node scripts/upgrade-browser-smoke.cjs` | Edge passed 15 additional public viewport checks, bouquet request preview, owner sign-in, dashboard, offline draft sync, cash bill and PDF download. Fixed a tablet overflow discovered on the bouquet form. |
| Firefox and WebKit | Firefox passed mobile homepage and billing sign-in rendering. WebKit could not launch because its Playwright executable was not installed. |
| Local Lighthouse mobile homepage | Performance 95, accessibility 100, best practices 100, SEO 100. LCP 2.9 s, CLS 0, TBT 40 ms. LCP exceeded the 2.5 s target. Field INP and Render cold and warm performance were not measured. |
| PostgreSQL backup restore | Native `pg_dump` and `pg_restore` restored 7 synthetic invoices and 9 payments. The stored received totals matched the payment ledger for every invoice. |
| PDF rendering | Rendered original and paid credit invoices, combined invoices and customer statement. Checked A4 dimensions, extracted rupee symbols and confirmed zero interactive fields or widgets. A 22 page synthetic invoice preserved repeated headings and the final amount. The design is adapted from the reference using the shop's logo. The original typography and decorations have not been matched exactly. |
| Builds and lint | Public and billing builds passed. Frontend lint reports zero errors and five existing hook warnings. |
| Dependency audit and Git secret scan | Audits reported zero vulnerabilities across the four workspaces. The history scan reported zero findings. This does not establish that credentials disclosed outside Git have been rotated. |

All test names, invoices, phone numbers and payments were synthetic. Screenshots and PDFs are outside Git in the local temporary `petals-upgrade` directory.

## Competitor review

The catalog review compared occasion and price browsing from [FNP](https://www.fnp.com/flowers-lp) and [FlowerAura](https://www.floweraura.com/flowers), visual presentation and search cues from [UrbanStems](https://urbanstems.com/), and regional wedding and bouquet categories from [Nilla Blooms](https://www.nillablooms.com/product-category/flower-bouquet/) and [Nanban Pookkal](https://nanbanpookkal.in/product-category/flower-jadai/). The storefront uses the shop's own photographs and makes bridal and custom requests available alongside ordinary shopping. It asks the shop to confirm availability and prices for custom work. The full across-competitor checkout and accessibility benchmark remains open.

## Release and recovery

1. Verify that the production PostgreSQL URLs connect over TLS. Confirm the existing Render service and the hostname in both Vercel proxy configurations. Verify a production backup by restoring it into a separate database with its runtime grants and storage policies.
2. Run the database steps in the [launch checklist](LAUNCH_CHECKLIST.md). Keep private billing tables off the Supabase Data API. The shared backend currently uses its configured PostgreSQL connection to access both schemas. Review and restrict production database grants before going live.
3. In a private terminal, run `node backend/scripts/enroll-owner-factor.cjs --generate`. Enter the Base32 key in the owner's authenticator and set the hex key in Render's `OWNER_TOTP_SECRET`. After applying the billing migration, run `node backend/scripts/enroll-owner-factor.cjs --replace-recovery` from a trusted terminal pointed at the verified target. The command invalidates existing owner sessions and prints one-time recovery codes once. Keep them in the owner's password manager.
4. Rotate exposed credentials through the existing owner rotation procedure. Verify login and recovery in staging, using the same existing owner identity. Confirm the billing cookie is scoped to the billing host and that customer logins and public admin tokens cannot read the billing API.
5. Deploy the backend first, then preview both frontends against the compatible backend and independently validate the release. Keep website orders separate from manual invoices. Release the public site to the existing Vercel hostname and the billing frontend to its own project. Capture real production screenshots only after confirming the new revisions.
6. To roll back the frontend, promote the prior verified Vercel builds. Roll the backend back to the last compatible revision. The order ownership column can now contain nulls, so the prior backend must be checked against detached orders before rollback. Preserve the billing schema and any newly recorded ledger data. Restore to a separate database and reconcile before changing the production connection.

### WhatsApp activation

The Cloud API and scheduled workflow require owner approval of messaging costs, registered sender, templates, Render credentials and the GitHub scheduler secret. Leave `WHATSAPP_ENABLED` false and the repository workflow variable disabled until approval and a successful sandbox check. Invoice and paid templates need a document header and two body variables for invoice number and amount. The reminder uses the same body variables, with the remaining balance as the amount. Configure webhook verification and signature validation, then enable the workflow only after consent and opt-out tests. Ambiguous transport failures stay in the queue as uncertain for review so an invoice is not accidentally sent twice.

## Material limits

- Production Render and Supabase settings remain unverified. Render's direct health URL returns HTTP 200. The existing storefront proxy health URL returns HTTP 404. The existing legal and reset-email release checks still require evidence. There has been no production migration or billing deployment.
- In-memory offline draft saves remain queued in the open tab. Owners can keep an encrypted browser copy to recover a draft after closing the tab. The server issues invoice numbers and records financial changes only after reconnection.
- Billing still needs a dedicated backup UI. Reversals and cash counts are recorded in the ledger.
- Storefront work remains for full Tamil localization, verified delivery and pickup settings, and an inventory grounded assistant. The two studio forms prepare WhatsApp quote requests with colour swatches. They do not render a finished bouquet or quote a price.
- PDF exports are capped at 50 invoices and 1,200 items per download. Original copies reproduce the finalized invoice snapshot with its initial payment.
- The invoices do not calculate GST. Confirm whether the shop can issue this invoice format for its transactions before using it in production.
- Authentication has local backoff and PostgreSQL budgets. Perimeter traffic limits and event streams still have process local state. MFA and billing security work have not been independently certified against the full OWASP ASVS Level 2.
