const { randomBytes } = require('node:crypto');
const express = require('express');
const { env } = require('../config/env');
const { prisma } = require('../config/prisma');
const { ApiError } = require('../utils/apiError');
const { hashToken } = require('../utils/token');
const { asyncHandler } = require('../utils/asyncHandler');
const { validateRequest } = require('../middleware/validateRequest');
const { strictRequest } = require('../middleware/strictRequest');
const { authIpLimiter, authAccountLimiter, authenticatedLimiter } = require('../middleware/rateLimiter');
const { loginValidators } = require('../controllers/authController');
const { checkCredentials } = require('../services/authService');
const { countOwnerAttempt, hasOwnerFactor, ownerOnly, verifyOwnerFactor } = require('../services/ownerAuthService');
const billing = require('../services/billingService');
const corrections = require('../services/billingCorrections');
const { cashClosing, recordCashClosing } = require('../services/billingClosing');
const drafts = require('../services/billingDraftService');
const { invoicePdf, statementPdf } = require('../services/invoicePdf');
const { listInvoiceDocuments, loadInvoiceDocument } = require('../services/invoiceDocuments');
const whatsapp = require('../services/whatsappService');

const router = express.Router();
const origin = process.env.BILLING_ORIGIN || '';
if (origin && (new URL(origin).origin !== origin || (env.nodeEnv === 'production' && !origin.startsWith('https://')))) {
  throw new Error('BILLING_ORIGIN must be an exact origin and use HTTPS in production.');
}
if (origin && new URL(env.frontendUrl).origin === origin) throw new Error('Billing requires a separate origin.');

const lifetime = 45 * 60_000;
const cookieName = env.nodeEnv === 'production' ? '__Host-petals-billing' : 'petals-billing';
const cookie = { httpOnly: true, secure: env.nodeEnv === 'production', sameSite: 'strict', path: '/' };
const mutation = (req) => !['GET', 'HEAD'].includes(req.method);
const route = (work) => asyncHandler(async (req, res) => {
  res.json(await work(req));
});
const fields = (...body) => strictRequest({ body });
const query = (...keys) => strictRequest({ query: keys });
const id = (...body) => strictRequest({ params: ['id'], body });
async function checkFreshFactor(user, code, db) {
  try { await verifyOwnerFactor(user, code, db); }
  catch (error) {
    if (error.statusCode === 401) throw new ApiError(422, error.message);
    throw error;
  }
}

const correction = (handler) => route(async ({ params, body, user }) => {
  await countOwnerAttempt(user.email);
  return handler(params.id, body, user.id, (tx) => checkFreshFactor(user, body.code, tx));
});
function sendPdf(res, document, name) {
  res.type('application/pdf').attachment(name);
  document.on('error', (error) => res.destroy(error));
  document.pipe(res);
  document.end();
}

router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (!origin || !hasOwnerFactor) return next(new ApiError(503, 'Billing access is not configured.'));
  if (req.get('X-Requested-With') !== 'petals-billing'
      || (req.get('Origin') && req.get('Origin') !== origin)
      || (mutation(req) && req.get('Origin') !== origin)
      || (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site') !== 'same-origin')) {
    return next(new ApiError(403, 'Open the billing application to continue.'));
  }
  next();
});

router.post('/session', authIpLimiter, fields('email', 'password', 'code'), loginValidators, validateRequest,
  authAccountLimiter('login', (req) => req.body.email), asyncHandler(async (req, res) => {
    const user = await checkCredentials(req.body);
    await verifyOwnerFactor(user, req.body.code);
    const token = randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + lifetime);
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`DELETE FROM billing.session WHERE expires_at <= now() OR digest = ${hashToken(req.cookies[cookieName] || '')}`;
      await tx.$executeRaw`INSERT INTO billing.session (digest, user_id, auth_version, expires_at)
        VALUES (${hashToken(token)}, ${user.id}, ${user.authVersion}, ${expires})`;
      await billing.audit(tx, user.id, 'owner.signed_in', null);
    });
    res.cookie(cookieName, token, { ...cookie, maxAge: lifetime });
    res.json({ ownerId: user.id, name: user.fullName, expiresAt: expires });
  }));

router.use(asyncHandler(async (req, res, next) => {
  const token = req.cookies[cookieName];
  if (!/^[a-zA-Z\d_-]{43}$/.test(token || '')) throw new ApiError(401, 'Sign in to billing.');
  req.billingSession = hashToken(token);
  const [user] = await prisma.$queryRaw`SELECT u."id", u."email", u."role", u."isActive", u."fullName", s.expires_at AS "expiresAt"
    FROM billing.session s JOIN public."User" u ON s.user_id = u."id" AND s.auth_version = u."authVersion"
    WHERE s.digest = ${req.billingSession} AND s.expires_at > now()`;
  if (!ownerOnly(user)) throw new ApiError(401, 'Your billing session has ended.');
  req.user = user;
  next();
}), authenticatedLimiter);

router.get('/session', query(), route(({ user }) => ({ ownerId: user.id, name: user.fullName, expiresAt: user.expiresAt })));
router.delete('/session', query(), asyncHandler(async (req, res) => {
  await prisma.$executeRaw`DELETE FROM billing.session WHERE digest = ${req.billingSession}`;
  res.clearCookie(cookieName, cookie).json({ ok: true });
}));

router.get('/drafts', query(), route(({ user }) => drafts.listDrafts(user.id)));
router.put('/drafts/:id', id('version', 'body'), route(({ user, params, body }) =>
  drafts.saveDraft(user.id, params.id, body.version, body.body)));
router.delete('/drafts/:id', id('version'), route(({ user, params, body }) =>
  drafts.discardDraft(user.id, params.id, body.version)));

router.get('/customers', query('search', 'page', 'outstanding'), route(({ query }) => billing.customers(query.search, query.page, query.outstanding)));
router.post('/customers', fields('name', 'phone', 'confirmDuplicate', 'requestId'), route(({ body, user }) => billing.createCustomer(body, user.id)));
router.post('/customers/:id/whatsapp', authIpLimiter, id('decision', 'code'), route(({ params, body, user }) =>
  whatsapp.consent(params.id, body.decision, user.id, async () => {
    await countOwnerAttempt(user.email);
    await checkFreshFactor(user, body.code);
  })));
router.get('/customers/:id/statement', strictRequest({ params: ['id'], query: ['from', 'to'] }),
  route(({ params, query }) => billing.statement(params.id, query.from, query.to)));
router.get('/customers/:id/statement.pdf', strictRequest({ params: ['id'], query: ['from', 'to'] }),
  asyncHandler(async (req, res) => {
    const result = await billing.statement(req.params.id, req.query.from, req.query.to);
    await billing.audit(prisma, req.user.id, 'statement.downloaded', result.customer.id);
    sendPdf(res, statementPdf(result), 'customer-statement.pdf');
  }));
router.get('/invoices', query('search', 'customerId', 'page', 'status', 'from', 'to', 'oldest'), route(({ query }) => billing.history(query)));
router.get('/invoices/export.pdf', query('search', 'customerId', 'status', 'from', 'to', 'ids'),
  asyncHandler(async (req, res) => {
    const { ids, ...filters } = req.query;
    let invoices;
    if (ids) {
      const unique = [...new Set(ids.split(','))];
      if (unique.length > 50) throw new ApiError(422, 'Select at most 50 invoices.');
      invoices = await Promise.all(unique.map(billing.getInvoice));
    } else {
      invoices = await billing.history(filters, 51);
    }
    if (!invoices.length) throw new ApiError(404, 'No invoices were found for this download.');
    if (invoices.length > 50) throw new ApiError(422, 'Narrow the filters to download at most 50 invoices.');
    // Limit work for large descriptions and highly populated invoices.
    if (invoices.reduce((total, invoice) => total + invoice.lines.length, 0) > 1200) {
      throw new ApiError(422, 'This download contains too many items. Narrow the selection.');
    }
    await billing.audit(prisma, req.user.id, 'invoices.downloaded', null);
    sendPdf(res, invoicePdf(invoices), 'invoices.pdf');
  }));
router.post('/invoices', fields('requestId', 'customerId', 'customerName', 'customerPhone', 'confirmDuplicate',
  'billDate', 'dueDate', 'kind', 'lines', 'initialPayment', 'method', 'notes', 'draftVersion', 'replaces'),
route(({ body, user }) => billing.createInvoice(body, user.id)));
router.get('/invoices/:id', id(), route(({ params }) => billing.getInvoice(params.id)));
router.post('/invoices/:id/void', authIpLimiter, id('code', 'reason', 'requestId'), correction(corrections.voidInvoice));
router.post('/payments/:id/reverse', authIpLimiter, id('code', 'reason', 'requestId'), correction(corrections.reversePayment));
router.get('/invoices/:id/documents', id(), route(async ({ params }) => {
  const invoice = await billing.getInvoice(params.id);
  return listInvoiceDocuments(invoice.id);
}));
router.get('/invoices/:id/pdf', strictRequest({ params: ['id'], query: ['copy', 'revision'] }), asyncHandler(async (req, res) => {
  const { copy, revision } = req.query;
  if ((copy !== undefined && copy !== 'original') ||
      (revision !== undefined && (copy || !/^[1-9]\d{0,8}$/.test(revision)))) {
    throw new ApiError(400, 'Invalid invoice PDF copy.');
  }
  const invoice = await billing.getInvoice(req.params.id);
  const archived = await loadInvoiceDocument(invoice.id, {
    kind: copy ? 'original' : null, revision: revision ? Number(revision) : null,
  });
  if (!archived && revision) throw new ApiError(404, 'Invoice PDF revision not found.');
  await billing.audit(prisma, req.user.id, 'invoice.downloaded', invoice.id);
  const name = invoice.number + (revision ? '-r' + revision : copy ? '-original' : '') + '.pdf';
  if (archived) return res.type('application/pdf').attachment(name).send(archived);
  sendPdf(res, invoicePdf(invoice, { original: copy === 'original' }), name);
}));
router.post('/payments', fields('requestId', 'customerId', 'paidOn', 'method', 'notes', 'allocations'),
  route(({ body, user }) => billing.applyPayment(body, user.id)));
router.get('/report', query('from', 'to'), route(({ query }) => billing.report(query.from, query.to)));
router.get('/cash-closing', query('day'), route(({ query }) => cashClosing(query.day)));
router.post('/cash-closing', fields('day', 'requestId', 'opening', 'counted', 'note'),
  route(({ body, user }) => recordCashClosing(body, user.id)));
router.get('/analytics', query('from', 'to'), route(({ query }) => billing.salesAnalytics(query.from, query.to)));
router.get('/analytics.csv', query('from', 'to'), asyncHandler(async (req, res) => {
  const { from, to, daily, items, overdueAtClose } = await billing.salesAnalytics(req.query.from, req.query.to);
  const currency = (paise) => (paise / 100).toFixed(2);
  const cell = (value) => {
    const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(value) ? "'" + value : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  const rows = [
    'Date,Sales (INR),Collections (INR),Expenses (INR),Closing outstanding (INR)',
    ...daily.map((row) => [row.date, ...[row.sales, row.collections, row.expenses, row.outstanding].map(currency)].join(',')),
    '', 'Closing overdue (INR),' + currency(overdueAtClose), '',
    'Item,Net quantity,Sales (INR)',
    ...items.map(({ name, quantity, sales }) => [cell(name), quantity, currency(sales)].join(',')),
  ];
  await billing.audit(prisma, req.user.id, 'analytics.downloaded', null);
  res.attachment('analytics-' + from + '-to-' + to + '.csv').type('text/csv').send(rows.join('\r\n') + '\r\n');
}));
router.get('/report.csv', query('from', 'to'), asyncHandler(async (req, res) => {
  const result = await billing.report(req.query.from, req.query.to);
  const { from, to, ...amounts } = result;
  const rows = Object.entries(amounts).map(([key, value]) => key + ',' + (value / 100).toFixed(2));
  await billing.audit(prisma, req.user.id, 'report.downloaded', null);
  res.attachment('sales-' + from + '-to-' + to + '.csv').type('text/csv').send(
    ['Metric,Amount (INR)', ...rows].join('\r\n') + '\r\n'
  );
}));
router.get('/products', query(), route(() => billing.products()));
router.post('/products', fields('name', 'category'), route(({ body, user }) => billing.saveProduct(null, body, user.id)));
router.patch('/products/:id', id('name', 'category', 'archived'), route(({ params, body, user }) => billing.saveProduct(params.id, body, user.id)));
router.get('/expenses', query('page'), route(({ query }) => billing.expenses(query.page)));
router.post('/expenses', fields('requestId', 'spentOn', 'category', 'amount', 'method', 'notes'),
  route(({ body, user }) => billing.recordExpense(body, user.id)));
router.get('/audit', query('page'), route(({ query }) => billing.auditHistory(query.page)));
router.get('/messages', query(), route(() => whatsapp.logs()));

module.exports = router;
