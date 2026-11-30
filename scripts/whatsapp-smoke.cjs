const assert = require('node:assert/strict');
const { createHmac, randomBytes, randomUUID } = require('node:crypto');

const db = process.env.TEST_DATABASE_URL;
if (!db || !/^postgresql:\/\/[^/]+@127\.0\.0\.1:\d+\/security_test(?:_[a-z0-9]+)?(?:\?.*)?$/.test(db)) {
  throw new Error('Set TEST_DATABASE_URL to the isolated loopback security test database.');
}
const syntheticSecret = randomBytes(32).toString('hex');
const phoneId = '1234567890';
Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: db, DIRECT_URL: db, SUPABASE_STORAGE_ENABLED: 'false',
  WHATSAPP_ENABLED: 'true', WHATSAPP_GRAPH_VERSION: 'v27.0', WHATSAPP_PHONE_NUMBER_ID: phoneId,
  WHATSAPP_ACCESS_TOKEN: randomBytes(32).toString('hex'), WHATSAPP_APP_SECRET: syntheticSecret,
  WHATSAPP_VERIFY_TOKEN: randomBytes(32).toString('hex'), WHATSAPP_JOB_TOKEN: randomBytes(32).toString('hex'),
  WHATSAPP_INVOICE_TEMPLATE: 'test_invoice', WHATSAPP_REMINDER_TEMPLATE: 'test_reminder', WHATSAPP_PAID_TEMPLATE: 'test_paid',
});
const { prisma } = require('../backend/src/config/prisma');
const { applyPayment, createInvoice, today } = require('../backend/src/services/billingService');
const whatsapp = require('../backend/src/services/whatsappService');

async function main() {
  const phone = '+919' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  const [customer] = await prisma.$queryRaw`INSERT INTO billing.customer (name, phone, whatsapp_verified_at, whatsapp_consent_at)
    VALUES ('Synthetic WhatsApp Fixture', ${phone}, now(), now()) RETURNING id`;
  const invoice = await createInvoice({
    customerId: customer.id, requestId: randomUUID(), kind: 'credit', billDate: today(), dueDate: today(),
    lines: [{ name: 'Hand Bouquet', quantity: 1, rate: '99.05' }],
  }, 'synthetic-test');
  const sent = [];
  const mockFetch = async (url, options) => {
    assert.ok(url.startsWith('https://graph.facebook.com/v27.0/' + phoneId));
    const json = (value) => new Response(JSON.stringify(value), { status: 200 });
    if (url.endsWith('/media')) {
      assert.equal(options.body.get('file').type, 'application/pdf');
      return json({ id: 'synthetic-media' });
    }
    const message = JSON.parse(options.body);
    assert.equal(message.to, phone.slice(1));
    const id = randomUUID();
    sent.push({ ...message, id });
    return json({ messages: [{ id }] });
  };
  await Promise.all([whatsapp.runOutbox(mockFetch), whatsapp.runOutbox(mockFetch)]);
  assert.deepEqual(sent.map((message) => message.template.name).sort(), ['test_invoice', 'test_reminder']);
  const reminder = sent.find((message) => message.template.name === 'test_reminder');
  assert.equal(reminder.template.components[0].parameters[1].text, 'INR 99.05');
  assert.equal(sent.find((message) => message.template.name === 'test_invoice').template.components[0].type, 'header');
  assert.equal((await whatsapp.runOutbox(mockFetch)).processed, 0);

  await applyPayment({ customerId: customer.id, requestId: randomUUID(), paidOn: today(), method: 'Cash',
    allocations: [{ invoiceId: invoice.id, amount: '99.05' }],
  }, 'synthetic-test');
  assert.equal((await whatsapp.runOutbox(mockFetch)).processed, 1);
  const paid = sent.find((message) => message.template.name === 'test_paid');
  assert.ok(paid);
  const webhook = (payload) => ({ object: 'whatsapp_business_account',
    entry: [{ changes: [{ value: { metadata: { phone_number_id: phoneId }, ...payload } }] }],
  });
  const event = webhook({ statuses: [{ id: paid.id, status: 'delivered', biz_opaque_callback_data: paid.biz_opaque_callback_data }] });
  const raw = Buffer.from(JSON.stringify(event));
  assert.equal(whatsapp.signed(raw, 'sha256=' + createHmac('sha256', syntheticSecret).update(raw).digest('hex')), true);
  assert.equal(whatsapp.signed(raw, 'sha256=invalid'), false);
  await whatsapp.applyWebhook(event);
  await whatsapp.applyWebhook(webhook({ statuses: [{ id: paid.id, status: 'sent' }] }));
  const logs = await whatsapp.logs();
  assert.equal(logs.entries.find((row) => row.id === paid.biz_opaque_callback_data).status, 'delivered');
  await whatsapp.applyWebhook(webhook({ messages: [{ from: phone.slice(1), text: { body: 'STOP' } }] }));
  const afterOptOut = await createInvoice({
    customerId: customer.id, requestId: randomUUID(), kind: 'cash', method: 'Cash', billDate: today(),
    lines: [{ name: 'Hand Bouquet', quantity: 1, rate: '99.05' }],
  }, 'synthetic-test');
  assert.ok(!(await whatsapp.logs()).entries.some((row) => row.number === afterOptOut.number));
  console.log('Mock Cloud API verified document payloads, reminders, settlement, concurrent workers, webhooks and opt-out. No network sends.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
