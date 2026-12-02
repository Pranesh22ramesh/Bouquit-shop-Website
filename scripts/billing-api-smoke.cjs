const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');

const base = 'http://127.0.0.1:5000';
const origin = 'http://127.0.0.1:4184';
const artifacts = join(tmpdir(), 'petals-upgrade', 'pdf');
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short' }).format(new Date());
const amount = '25.05';
let ownerCookie, customer, creditInvoice, payment;

async function request(path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(10000),
    headers: { Origin: origin, 'X-Requested-With': 'petals-billing',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = response.headers.get('content-type');
  return { status: response.status, headers: response.headers, cookie: response.headers.get('set-cookie')?.split(';')[0],
    body: type?.includes('application/pdf') ? Buffer.from(await response.arrayBuffer())
      : type?.includes('text/csv') ? await response.text() : await response.json() };
}

test('billing uses the shop owner identity and a separate, protected session', async () => {
  const fixtures = JSON.parse(await readFile(join(tmpdir(), 'shop-web-security-fixtures.json'), 'utf8'));
  assert.equal(fixtures.base, base);
  const login = (body, headers) => request('/api/billing/session', { method: 'POST', body, headers });
  assert.equal((await request('/api/billing/customers')).status, 401);
  assert.equal((await login({ email: fixtures.email, password: fixtures.password, code: fixtures.billingCode })).status, 403);
  assert.equal((await login({ email: fixtures.adminEmail, password: fixtures.adminPassword })).status, 401);
  assert.equal((await login({ email: fixtures.adminEmail, password: fixtures.adminPassword, code: fixtures.billingCode }, { Origin: 'http://127.0.0.1:4183' })).status, 403);
  const result = await login({ email: fixtures.adminEmail, password: fixtures.adminPassword, code: fixtures.billingCode });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.match(result.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  ownerCookie = result.cookie;
  assert.equal((await login({ email: fixtures.adminEmail, password: fixtures.adminPassword, code: fixtures.billingCode })).status, 401);
  assert.equal((await request('/api/billing/customers', { cookie: ownerCookie })).headers.get('cache-control'), 'private, no-store');
});

test('catalog paginates with deterministic totals and rejects invalid pages', async () => {
  const first = await request('/api/gallery/catalog?search=Security%20Test&limit=1');
  assert.equal(first.status, 200);
  assert.equal(first.body.products.length, 1);
  assert.ok(first.body.totalProducts >= 1);
  assert.equal(first.body.totalPages, first.body.totalProducts);
  assert.equal((await request('/api/gallery/catalog?page=0')).status, 400);
  assert.equal((await request('/api/gallery/catalog?limit=1000')).status, 400);
  const available = await request('/api/gallery/catalog?search=Security%20Test&budget=900&available=true&sort=price-low');
  assert.equal(available.status, 200);
  assert.ok(available.body.products.some(({ offerPrice }) => offerPrice === 900));
});

test('invoice amounts, customer searches and duplicate finalization use authoritative values', async () => {
  const create = (body) => request('/api/billing/invoices', { method: 'POST', body, cookie: ownerCookie });
  const phone = '+919' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  const draft = { requestId: randomUUID(), kind: 'credit', billDate: today, dueDate: today,
    customerName: 'Synthetic Billing Customer', customerPhone: phone, initialPayment: '50.00', method: 'UPI',
    lines: [{ name: 'Bridal flowers', quantity: 3, rate: amount, description: 'A synthetic print sample.' },
      { name: 'Delivery', quantity: 1, rate: '24.85' }],
  };
  const [first, retry] = await Promise.all([create(draft), create(draft)]);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(retry.status, 200, JSON.stringify(retry.body));
  assert.equal(first.body.id, retry.body.id);
  assert.equal(first.body.total, 10000);
  assert.equal(first.body.balance, 5000);
  assert.equal(first.body.status, 'Partially paid');
  assert.equal((await create({ ...draft, initialPayment: '51.00' })).status, 409);
  assert.equal((await create({ ...draft, requestId: randomUUID() })).status, 409);
  customer = first.body.customerId;
  creditInvoice = first.body.id;
  const customers = await request('/api/billing/customers?outstanding=true&search=' + encodeURIComponent(phone), { cookie: ownerCookie });
  assert.equal(customers.status, 200);
  assert.equal(customers.body[0].pending, 1);
  assert.equal(customers.body[0].balance, 5000);

  const cash = await create({ ...draft, customerName: undefined, customerPhone: undefined,
    requestId: randomUUID(), customerId: customer, kind: 'cash', method: 'Cash' });
  assert.equal(cash.status, 200);
  assert.equal(cash.body.status, 'Paid');
  assert.equal(cash.body.balance, 0);
  assert.equal(cash.body.received, 10000);
  assert.notEqual(cash.body.number, first.body.number);
});

test('concurrent payment attempts cannot overpay and the request can be retried', async () => {
  const pay = (body) => request('/api/billing/payments', { method: 'POST', body, cookie: ownerCookie });
  const first = { customerId: customer, paidOn: today, method: 'Cash',
    allocations: [{ invoiceId: creditInvoice, amount: '50.00' }], requestId: randomUUID() };
  const second = { ...first, requestId: randomUUID() };
  const result = await Promise.all([pay(first), pay(second)]);
  assert.deepEqual(result.map(({ status }) => status).sort(), [200, 409]);
  payment = result.findIndex(({ status }) => status === 200) === 0 ? first : second;
  assert.equal((await pay(payment)).status, 200);
  const record = await request('/api/billing/invoices/' + creditInvoice, { cookie: ownerCookie });
  assert.equal(record.body.status, 'Paid');
  assert.equal(record.body.payments.length, 2);
  assert.equal(record.body.received, 10000);
  assert.equal(record.body.balance, 0);
});

test('PDF originals and paid copies are flattened downloads and totals reconcile', async () => {
  await mkdir(artifacts, { recursive: true });
  const path = '/api/billing/invoices/' + creditInvoice;
  const owner = { cookie: ownerCookie };
  assert.equal((await request(path + '/documents')).status, 401);
  assert.equal((await request(path + '/pdf?revision=1')).status, 401);
  const versions = await request(path + '/documents', owner);
  assert.equal(versions.status, 200);
  assert.deepEqual(versions.body.map(({ revision, kind }) => [revision, kind]), [[2, 'paid'], [1, 'original']]);
  assert.equal((await request(path + '/pdf?revision=3', owner)).status, 404);
  for (const [name, suffix, revision] of [['credit-original', '?copy=original', 1], ['credit-paid', '', 2]]) {
    const pdf = await request(path + '/pdf' + suffix, owner);
    assert.equal(pdf.status, 200);
    assert.match(pdf.body.subarray(0, 10).toString(), /^%PDF/);
    assert.doesNotMatch(pdf.body.toString('latin1'), /\/AcroForm|\/Subtype \/Widget/);
    const stored = await request(path + '/pdf?revision=' + revision, owner);
    assert.equal(stored.status, 200);
    assert.deepEqual(stored.body, pdf.body);
    assert.equal(createHash('sha256').update(stored.body).digest('hex'),
      versions.body.find((version) => version.revision === revision).sha256);
    await writeFile(join(artifacts, name + '.pdf'), pdf.body);
  }
  const expense = await request('/api/billing/expenses', { cookie: ownerCookie, method: 'POST',
    body: { requestId: randomUUID(), spentOn: today, amount: '20.10', category: 'Synthetic supplies', method: 'Cash' },
  });
  assert.equal(expense.status, 200);
  const report = await request('/api/billing/report', { cookie: ownerCookie });
  assert.equal(report.status, 200);
  assert.equal(report.body.collections, report.body.immediateCollections + report.body.creditCollections);
  assert.equal(report.body.netMovement, report.body.collections - report.body.expenses);
  assert.ok(report.body.cashSales >= 10000);
  assert.ok(report.body.creditSales >= 10000);
  assert.ok(report.body.creditCollections >= 5000);
  assert.ok(report.body.expenses >= 2010);
});

test('customer statements and combined exports agree with the ledger', async () => {
  const range = '?' + new URLSearchParams({ from: today, to: today });
  const path = '/api/billing/customers/' + customer + '/statement';
  const statement = await request(path + range, { cookie: ownerCookie });
  assert.equal(statement.status, 200);
  assert.equal(statement.body.opening, 0);
  assert.equal(statement.body.billed, 20000);
  assert.equal(statement.body.received, 20000);
  assert.equal(statement.body.closing, 0);
  for (const [name, url] of [['customer-statement', path + '.pdf' + range],
    ['combined-invoices', '/api/billing/invoices/export.pdf?customerId=' + customer]]) {
    const pdf = await request(url, { cookie: ownerCookie });
    assert.equal(pdf.status, 200);
    assert.match(pdf.body.subarray(0, 10).toString(), /^%PDF/);
    await writeFile(join(artifacts, name + '.pdf'), pdf.body);
  }
  assert.equal((await request('/api/billing/messages', { cookie: ownerCookie })).body.enabled, false);
  assert.equal((await request('/api/billing-integration/jobs', { method: 'POST' })).status, 403);
});

test('draft saves are versioned, safe to retry and consumed when invoiced', async () => {
  const id = randomUUID();
  const endpoint = '/api/billing/drafts/' + id;
  const save = (version, body) => request(endpoint, { method: 'PUT', cookie: ownerCookie, body: { version, body } });
  const data = { kind: 'cash', customerId: customer, billDate: today, method: 'UPI',
    lines: [{ name: 'Draft bouquet', quantity: '1', rate: '75.00' }] };
  const first = await save(0, data);
  assert.equal(first.status, 200);
  assert.equal(first.body.version, 1);
  assert.equal((await save(0, data)).body.version, 1);
  assert.equal((await save(0, { ...data, notes: 'Different device' })).status, 409);
  const next = await save(1, { ...data, notes: 'Updated draft' });
  assert.equal(next.body.version, 2);
  const body = { ...data, requestId: id, draftVersion: 1, lines: [{ ...data.lines[0], quantity: 1 }] };
  const finalize = (payload) => request('/api/billing/invoices', { method: 'POST', body: payload, cookie: ownerCookie });
  assert.equal((await finalize(body)).status, 409);
  const bill = await finalize({ ...body, draftVersion: 2, notes: 'Updated draft' });
  assert.equal(bill.status, 200);
  assert.equal(bill.body.total, 7500);
  assert.ok(!(await request('/api/billing/drafts', { cookie: ownerCookie })).body.some((item) => item.id === id));
  assert.equal((await save(2, data)).status, 409);
});

test('customer registration preserves distinct records and handles retries', async () => {
  const create = (body) => request('/api/billing/customers', { method: 'POST', body, cookie: ownerCookie });
  const input = { name: 'Synthetic Contact', phone: '+918' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0'), requestId: randomUUID() };
  const [first, retry] = await Promise.all([create(input), create(input)]);
  assert.equal(first.status, 200);
  assert.equal(retry.body.id, first.body.id);
  assert.equal((await create({ ...input, name: 'Second Contact', requestId: randomUUID() })).status, 409);
  const separate = await create({ ...input, name: 'Second Contact', requestId: randomUUID(), confirmDuplicate: true });
  assert.equal(separate.status, 200);
  assert.notEqual(separate.body.id, first.body.id);
});

test('reversal, void and reissue preserve history and reconcile on the effective date', async () => {
  const { billingCorrectionCodes } = JSON.parse(await readFile(join(tmpdir(), 'shop-web-security-fixtures.json'), 'utf8'));
  const call = (path, body) => request('/api/billing' + path, { ...(body ? { method: 'POST', body } : {}), cookie: ownerCookie });
  const before = (await call('/report')).body;
  const input = { requestId: randomUUID(), customerId: customer, kind: 'cash', billDate: today, method: 'Cash',
    lines: [{ name: 'Synthetic corrected bouquet', quantity: 1, rate: '460.00' }] };
  const sale = await call('/invoices', input);
  assert.equal(sale.status, 200);
  const id = sale.body.id;
  const invoicePath = '/invoices/' + id;
  const original = (await call(invoicePath)).body;
  assert.equal(original.received, 46000);
  const originalPdf = (await call(invoicePath + '/pdf')).body;
  const reversal = '/payments/' + original.payments[0].id + '/reverse';
  const correction = { requestId: randomUUID(), reason: 'Synthetic payment was recorded incorrectly' };
  assert.equal((await call(reversal, { ...correction, code: 'not-a-code' })).status, 422);
  assert.equal((await call(reversal, { ...correction, code: billingCorrectionCodes[0] })).status, 200);
  assert.equal((await call(reversal, { ...correction, code: billingCorrectionCodes[0] })).status, 200);
  const reversed = (await call(invoicePath)).body;
  assert.equal(reversed.payments[0].amount, 46000);
  assert.equal(reversed.payments[0].reversedOn, today);
  assert.equal(reversed.received, 0);
  assert.equal((await call(invoicePath + '/void', {
    requestId: randomUUID(), reason: 'Synthetic correction approved', code: billingCorrectionCodes[1],
  })).status, 200);
  const voided = (await call(invoicePath)).body;
  assert.equal(voided.status, 'Void');
  assert.equal(voided.balance, 0);
  assert.equal(voided.total, 46000);
  assert.equal(voided.initialPayment, 46000);
  assert.equal(voided.voidReason, 'Synthetic correction approved');
  const documents = await call(invoicePath + '/documents');
  assert.deepEqual(documents.body.map(({ revision, kind }) => [revision, kind]), [[3, 'voided'], [2, 'reversed'], [1, 'original']]);
  assert.deepEqual((await call(invoicePath + '/pdf?copy=original')).body, originalPdf);
  const voidedPdf = (await call(invoicePath + '/pdf')).body;
  assert.notDeepEqual(voidedPdf, originalPdf);
  assert.deepEqual((await call(invoicePath + '/pdf?revision=3')).body, voidedPdf);
  await writeFile(join(artifacts, 'cash-voided.pdf'), voidedPdf);
  const replacement = await call('/invoices', { ...input, requestId: randomUUID(), replaces: id, kind: 'credit',
    dueDate: today, lines: [{ name: 'Replacement bouquet', quantity: 1, rate: '470.00' }] });
  assert.equal(replacement.status, 200);
  assert.equal(replacement.body.replaces, id);
  assert.equal((await call(invoicePath)).body.replacementId, replacement.body.id);
  const after = (await call('/report')).body;
  assert.equal(after.sales - before.sales, 47000);
  assert.equal(after.collections, before.collections);
  assert.equal(after.outstanding - before.outstanding, 47000);
});

test('owner sales analytics reconcile day and item totals, voids and safe CSV exports', async () => {
  const owner = { cookie: ownerCookie };
  const end = new Date(today + 'T00:00:00Z');
  end.setUTCDate(end.getUTCDate() + 1);
  const followingDay = end.toISOString().slice(0, 10);
  const range = '?' + new URLSearchParams({ from: today, to: followingDay });
  assert.equal((await request('/api/billing/analytics' + range)).status, 401);
  assert.equal((await request('/api/billing/analytics?from=2000-01-01&to=' + today, owner)).status, 400);
  const special = await request('/api/billing/invoices', { ...owner, method: 'POST', body: {
    requestId: randomUUID(), customerId: customer, kind: 'credit', billDate: today, dueDate: today,
    lines: [{ name: '=1+1', quantity: 2, rate: '31.25' }],
  } });
  assert.equal(special.status, 200, JSON.stringify(special.body));
  const summary = await request('/api/billing/report', owner);
  const result = await request('/api/billing/analytics' + range, owner);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.daily.length, 2);
  assert.equal(result.body.daily[0].date, today);
  for (const key of ['sales', 'collections', 'expenses', 'outstanding']) {
    assert.equal(result.body.daily[0][key], summary.body[key]);
  }
  assert.equal(result.body.daily[1].outstanding, summary.body.outstanding);
  assert.ok(result.body.overdueAtClose >= 6250);
  assert.ok(result.body.items.some(({ name, quantity, sales }) => name === '=1+1' && quantity >= 2 && sales >= 6250));
  assert.equal(result.body.items.reduce((sum, row) => sum + row.sales, 0), summary.body.sales);
  const csv = await request('/api/billing/analytics.csv' + range, owner);
  assert.equal(csv.status, 200);
  assert.match(csv.body, /"'=1\+1",\d+,\d+\.\d{2}/);
});

test('cash closing records physical counts and preserves the original ledger snapshot', async () => {
  const owner = { cookie: ownerCookie };
  const path = '/api/billing/cash-closing';
  const closing = { day: today, opening: '100.50', counted: '230.75', note: 'Synthetic cash count', requestId: randomUUID() };
  const save = (data) => request(path, { ...owner, method: 'POST', body: data });
  assert.equal((await request(path)).status, 401);
  const before = (await request(path, owner)).body;
  const [first, retry] = await Promise.all([save(closing), save(closing)]);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(retry.body.id, first.body.id);
  assert.equal((await save({ ...closing, counted: '1.00' })).status, 409);
  assert.equal((await save({ ...closing, requestId: randomUUID(), day: '2099-11-01' })).status, 400);

  const extra = await request('/api/billing/invoices', { ...owner, method: 'POST', body: {
    requestId: randomUUID(), customerId: customer, kind: 'cash', billDate: today, method: 'Cash',
    lines: [{ name: 'Late synthetic cash sale', quantity: 1, rate: '30.00' }],
  } });
  assert.equal(extra.status, 200);
  const upi = await request('/api/billing/expenses', { ...owner, method: 'POST', body: {
    requestId: randomUUID(), spentOn: today, amount: '10.00', category: 'Synthetic bank expense', method: 'UPI',
  } });
  assert.equal(upi.status, 200);
  const result = (await request(path, owner)).body;
  assert.equal(result.receipts - before.receipts, 3000);
  assert.equal(result.expenses, before.expenses);
  const matching = result.records.filter(({ id }) => id === first.body.id);
  assert.equal(matching.length, 1);
  assert.equal(matching[0].receipts, before.receipts);
  assert.equal(matching[0].difference, 23075 - 10050 - before.receipts + before.expenses);
});

test('logout revokes the billing session immediately', async () => {
  assert.equal((await request('/api/billing/session', { method: 'DELETE', cookie: ownerCookie })).status, 200);
  assert.equal((await request('/api/billing/invoices', { cookie: ownerCookie })).status, 401);
});
