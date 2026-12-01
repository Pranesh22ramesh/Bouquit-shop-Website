const { createHmac, timingSafeEqual } = require('node:crypto');
const { prisma } = require('../config/prisma');
const { ApiError } = require('../utils/apiError');
const { getInvoice, today } = require('./billingService');
const { invoicePdf } = require('./invoicePdf');

const active = process.env.WHATSAPP_ENABLED === 'true';
const version = process.env.WHATSAPP_GRAPH_VERSION;
const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
const appSecret = process.env.WHATSAPP_APP_SECRET;
const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
const jobToken = process.env.WHATSAPP_JOB_TOKEN;
const locale = process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en';
const templates = {
  invoice: process.env.WHATSAPP_INVOICE_TEMPLATE,
  reminder: process.env.WHATSAPP_REMINDER_TEMPLATE,
  paid: process.env.WHATSAPP_PAID_TEMPLATE,
};
const enabled = active && /^v\d+\.0$/.test(version) && /^\d{5,25}$/.test(phoneId) && accessToken
  && [appSecret, verifyToken, jobToken].every((value) => value?.length >= 24)
  && Object.values(templates).every((value) => /^[a-z][a-z0-9_]{0,99}$/.test(value));
if (active && !enabled) throw new Error('WhatsApp is enabled but required Cloud API settings are missing or invalid.');

const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b)
  && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const authorizedJob = (header) => Boolean(enabled && equal(header, 'Bearer ' + jobToken));
const verifyChallenge = (mode, token) => Boolean(enabled && mode === 'subscribe' && equal(token, verifyToken));
const signed = (body, signature) => Boolean(enabled && Buffer.isBuffer(body) &&
  equal(signature, 'sha256=' + createHmac('sha256', appSecret).update(body).digest('hex')));
const rupees = (paise) => 'INR ' + (paise / 100).toFixed(2);

async function graph(path, body, fetcher) {
  const isJson = !(body instanceof FormData);
  const response = await fetcher('https://graph.facebook.com/' + version + '/' + phoneId + path, {
    method: 'POST', signal: AbortSignal.timeout(15_000), redirect: 'error',
    headers: { Authorization: 'Bearer ' + accessToken, ...(isJson ? { 'Content-Type': 'application/json' } : {}) },
    body: isJson ? JSON.stringify(body) : body,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error('Cloud API declined the request.'), {
    retry: response.status === 429, refused: response.status < 500, code: String(response.status),
  });
  return result;
}

async function uploadPdf(invoice, original, fetcher) {
  const pdf = invoicePdf(invoice, { original });
  const chunks = [];
  pdf.on('data', (chunk) => chunks.push(chunk));
  const done = new Promise((resolve, reject) => { pdf.once('end', resolve); pdf.once('error', reject); });
  pdf.end();
  await done;
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('file', new Blob(chunks, { type: 'application/pdf' }), invoice.number + '.pdf');
  const result = await graph('/media', form, fetcher);
  if (!result.id) throw new Error('No media identifier received.');
  return result.id;
}

function messageBody(job, invoice, mediaId) {
  const amount = job.kind === 'reminder' ? invoice.balance : invoice.total;
  const components = [];
  if (mediaId) components.push({
    type: 'header', parameters: [{ type: 'document', document: { id: mediaId, filename: invoice.number + '.pdf' } }],
  });
  components.push({ type: 'body', parameters: [invoice.number, rupees(amount)].map((text) => ({ type: 'text', text })) });
  return {
    messaging_product: 'whatsapp', to: invoice.customerPhone.slice(1), type: 'template',
    biz_opaque_callback_data: job.id,
    template: { name: templates[job.kind], language: { code: locale }, components },
  };
}

async function runOutbox(fetcher = fetch) {
  if (!enabled) return { enabled: false, processed: 0 };
  const day = today();
  await prisma.$executeRaw`INSERT INTO billing.message(invoice_id, kind)
    SELECT i.id, 'reminder' FROM billing.invoice i JOIN billing.customer c ON c.id = i.customer_id
    WHERE i.voided_on IS NULL AND i.due_date <= ${day}::date AND i.received < i.total
      AND c.whatsapp_verified_at IS NOT NULL AND c.whatsapp_consent_at IS NOT NULL AND c.whatsapp_opted_out_at IS NULL
    ON CONFLICT DO NOTHING`;
  // A process can stop after Meta accepts a message. Reconcile stale work with
  // delivery webhooks or an owner review instead of sending a second copy.
  await prisma.$executeRaw`UPDATE billing.message SET status = 'uncertain', failure = 'worker_interrupted', changed_at = now()
    WHERE status = 'processing' AND changed_at < now() - interval '10 minutes'`;
  let processed = 0;
  for (let index = 0; index < 5; index += 1) {
    const [job] = await prisma.$queryRaw`WITH picked AS (
      SELECT id FROM billing.message WHERE status = 'queued' AND next_at <= now()
      ORDER BY next_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
    ) UPDATE billing.message m SET status = 'processing', attempts = attempts + 1, changed_at = now()
      FROM picked WHERE m.id = picked.id RETURNING m.id, m.invoice_id, m.kind, m.attempts`;
    if (!job) break;
    await deliver(job, fetcher);
    processed += 1;
  }
  return { enabled: true, processed };
}

async function deliver(job, fetcher) {
  let sending = false;
  try {
    const invoice = await getInvoice(job.invoice_id);
    const [customer] = await prisma.$queryRaw`SELECT phone, whatsapp_verified_at, whatsapp_consent_at, whatsapp_opted_out_at
      FROM billing.customer WHERE id = ${invoice.customerId}::uuid`;
    const eligible = customer.phone === invoice.customerPhone && customer.whatsapp_verified_at &&
      customer.whatsapp_consent_at && !customer.whatsapp_opted_out_at;
    if (!eligible || invoice.voidedOn || (job.kind === 'reminder' && !invoice.balance) || (job.kind === 'paid' && invoice.balance)) {
      await mark(job, 'skipped', 'ineligible');
      return;
    }
    const mediaId = job.kind === 'reminder' ? null : await uploadPdf(invoice, job.kind === 'invoice', fetcher);
    const [stillEligible] = await prisma.$queryRaw`SELECT 1 FROM billing.invoice i JOIN billing.customer c ON c.id = i.customer_id
      WHERE i.id = ${invoice.id}::uuid AND i.voided_on IS NULL AND c.phone = i.customer_phone AND c.whatsapp_verified_at IS NOT NULL
        AND c.whatsapp_consent_at IS NOT NULL AND c.whatsapp_opted_out_at IS NULL
        AND (${job.kind} <> 'reminder' OR i.total - i.received = ${invoice.balance})
        AND (${job.kind} <> 'paid' OR i.total = i.received)`;
    if (!stillEligible) { await mark(job, 'skipped', 'eligibility_changed'); return; }
    sending = true;
    const response = await graph('/messages', messageBody(job, invoice, mediaId), fetcher);
    if (!response.messages?.[0]?.id) throw new Error('No message identifier received.');
    await prisma.$executeRaw`UPDATE billing.message
      SET status = CASE WHEN status = 'processing' THEN 'accepted' ELSE status END,
        provider_id = ${String(response.messages[0].id)}, changed_at = now()
      WHERE id = ${job.id}::uuid`;
  } catch (error) {
    if (job.attempts < 4 && (error.retry || (!sending && !error.refused))) {
      await mark(job, 'queued', 'retryable');
      return;
    }
    await mark(job, sending && !error.refused ? 'uncertain' : 'failed', error.code || 'processing_failed');
  }
}

async function mark(job, status, reason) {
  await prisma.$executeRaw`UPDATE billing.message SET status = ${status}, failure = ${reason}, changed_at = now(),
    next_at = now() + (attempts * attempts) * interval '5 minutes'
    WHERE id = ${job.id}::uuid AND status = 'processing'`;
}

async function applyWebhook(data) {
  if (data?.object !== 'whatsapp_business_account') return;
  for (const entry of data.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value;
      if (value?.metadata?.phone_number_id !== phoneId) continue;
      for (const event of value.statuses || []) {
        if (typeof event.id !== 'string' || !['sent','delivered','read','failed'].includes(event.status)) continue;
        const tag = typeof event.biz_opaque_callback_data === 'string'
          && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(event.biz_opaque_callback_data)
          ? event.biz_opaque_callback_data : null;
        await prisma.$executeRaw`UPDATE billing.message SET status = ${event.status}, provider_id = ${event.id}, changed_at = now(),
          failure = CASE WHEN ${event.status} = 'failed' THEN 'provider_failed' ELSE NULL END
          WHERE (provider_id = ${event.id} OR (id = ${tag}::uuid AND provider_id IS NULL))
            AND CASE status WHEN 'read' THEN 5 WHEN 'delivered' THEN 4 WHEN 'failed' THEN 3 WHEN 'sent' THEN 2 ELSE 1 END
              < CASE ${event.status} WHEN 'read' THEN 5 WHEN 'delivered' THEN 4 WHEN 'failed' THEN 3 ELSE 2 END`;
      }
      for (const event of value.messages || []) {
        if (typeof event.from !== 'string' || !/^[1-9]\d{9,14}$/.test(event.from)) continue;
        const text = event.text?.body?.trim().toLowerCase();
        if (['stop','unsubscribe','opt out','வேண்டாம்'].includes(text)) {
          await prisma.$executeRaw`UPDATE billing.customer SET whatsapp_opted_out_at = now() WHERE phone = ${'+' + event.from}`;
        }
      }
    }
  }
}

async function consent(customerId, decision, actor, factor) {
  if (!['opt-in', 'opt-out'].includes(decision)) throw new ApiError(400, 'Select an opt-in or opt-out decision.');
  await factor();
  const { uuid, audit } = require('./billingService');
  const id = uuid(customerId, 'Customer');
  return prisma.$transaction(async (tx) => {
    const count = decision === 'opt-in'
      ? await tx.$executeRaw`UPDATE billing.customer SET whatsapp_verified_at = now(), whatsapp_consent_at = now(),
          whatsapp_opted_out_at = NULL WHERE id = ${id}::uuid`
      : await tx.$executeRaw`UPDATE billing.customer SET whatsapp_opted_out_at = now() WHERE id = ${id}::uuid`;
    if (!count) throw new ApiError(404, 'Customer not found.');
    await audit(tx, actor, 'whatsapp.' + decision, id);
    return { ok: true };
  });
}

async function logs() {
  const entries = await prisma.$queryRaw`SELECT m.id, m.kind, m.status, m.attempts, m.changed_at AS "changedAt",
    m.failure, 'MP-' || lpad(i.number::text, greatest(6,length(i.number::text)), '0') AS number
    FROM billing.message m JOIN billing.invoice i ON i.id = m.invoice_id ORDER BY m.changed_at DESC LIMIT 100`;
  return { enabled: Boolean(enabled), entries };
}

module.exports = { applyWebhook, authorizedJob, consent, logs, messageBody, runOutbox, signed, verifyChallenge };
