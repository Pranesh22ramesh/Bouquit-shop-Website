# Storefront and billing upgrade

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

- Production Render and Supabase remain unverified. Both the direct backend health URL and the existing storefront proxy health URL returned HTTP 404. The existing legal and reset-email release checks still require evidence. There has been no production migration or billing deployment.
- Offline draft saves stay in the open tab until reconnection. They do not survive a browser restart. The server issues invoice numbers and records financial changes only after reconnection.
- Billing still needs audited invoice corrections and reversals, versioned PDF byte storage, dedicated backup UI, a full reconciliation workflow, and richer sales trends and product reports.
- Storefront work remains for full Tamil localization, uploaded custom references, customer email verification, verified delivery and pickup settings, and an inventory grounded assistant. The two studio forms prepare WhatsApp quote requests with colour swatches. They do not render a finished bouquet or quote a price.
- PDF exports are capped at 50 invoices and 1,200 items per download. Original copies reproduce the finalized invoice snapshot with its initial payment.
- The invoices do not calculate GST. Confirm whether the shop can issue this invoice format for its transactions before using it in production.
- Existing customer authentication uses process local perimeter rate limits. MFA and billing security work have not been independently certified against the full OWASP ASVS Level 2.
