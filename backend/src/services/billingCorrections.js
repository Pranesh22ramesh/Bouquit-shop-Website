const { prisma } = require('../config/prisma');
const { ApiError } = require('../utils/apiError');
const { audit, invoiceFields, today, uuid } = require('./billingService');
const { archiveInvoice } = require('./invoiceDocuments');

function inputFor(input) {
  const requestId = uuid(input.requestId, 'Request ID');
  if (typeof input.reason !== 'string' || input.reason.trim().length < 3 || input.reason.length > 500) {
    throw new ApiError(400, 'Enter a reason between three and 500 characters.');
  }
  return { requestId, reason: input.reason.trim(), effective: today() };
}

function confirmReplay(previous, target, reason) {
  if (previous.target !== target || previous.reason !== reason) {
    throw new ApiError(409, 'The request ID was already used for another correction.');
  }
  return { id: previous.target };
}

async function reversePayment(id, input, actor, authorize) {
  const paymentId = uuid(id, 'Payment');
  const { requestId, reason, effective } = inputFor(input);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'reverse:' + requestId}, 0))`;
    const [previous] = await tx.$queryRaw`SELECT payment_id AS target, reason FROM billing.payment_reversal
      WHERE request_id = ${requestId}::uuid`;
    if (previous) return confirmReplay(previous, paymentId, reason);
    const [row] = await tx.$queryRaw`SELECT p.amount, p.paid_on::text AS "paidOn", i.id AS "invoiceId", i.received, i.voided_on AS "voidedOn"
      FROM billing.payment p JOIN billing.invoice i ON p.invoice_id = i.id
      WHERE p.id = ${paymentId}::uuid FOR UPDATE OF i`;
    if (!row) throw new ApiError(404, 'Payment not found.');
    const [reversed] = await tx.$queryRaw`SELECT 1 FROM billing.payment_reversal WHERE payment_id = ${paymentId}::uuid`;
    if (reversed || row.voidedOn || row.received < row.amount || effective < row.paidOn) {
      throw new ApiError(409, 'This payment cannot be reversed.');
    }
    await authorize(tx);
    await tx.$executeRaw`INSERT INTO billing.payment_reversal (payment_id, request_id, reversed_on, reason, actor)
      VALUES (${paymentId}::uuid, ${requestId}::uuid, ${effective}::date, ${reason}, ${actor})`;
    const [updated] = await tx.$queryRaw`UPDATE billing.invoice SET received = received - ${row.amount}
      WHERE id = ${row.invoiceId}::uuid RETURNING ${invoiceFields}`;
    await archiveInvoice(tx, updated, 'reversed');
    await audit(tx, actor, 'payment.reversed', paymentId);
    return { id: paymentId };
  });
}

async function voidInvoice(id, input, actor, authorize) {
  const invoiceId = uuid(id, 'Invoice');
  const { requestId, reason, effective } = inputFor(input);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'void:' + requestId}, 0))`;
    const [previous] = await tx.$queryRaw`SELECT invoice_id AS target, reason FROM billing.invoice_void
      WHERE request_id = ${requestId}::uuid`;
    if (previous) return confirmReplay(previous, invoiceId, reason);
    const [row] = await tx.$queryRaw`SELECT received, voided_on AS "voidedOn" FROM billing.invoice WHERE id = ${invoiceId}::uuid FOR UPDATE`;
    if (!row) throw new ApiError(404, 'Invoice not found.');
    if (row.voidedOn) throw new ApiError(409, 'This invoice has already been voided.');
    if (row.received !== 0) throw new ApiError(409, 'Reverse recorded payments before voiding this invoice.');
    await authorize(tx);
    await tx.$executeRaw`INSERT INTO billing.invoice_void (invoice_id, request_id, voided_on, reason, actor)
      VALUES (${invoiceId}::uuid, ${requestId}::uuid, ${effective}::date, ${reason}, ${actor})`;
    const [updated] = await tx.$queryRaw`UPDATE billing.invoice SET voided_on = ${effective}::date
      WHERE id = ${invoiceId}::uuid RETURNING ${invoiceFields}`;
    await archiveInvoice(tx, updated, 'voided');
    await audit(tx, actor, 'invoice.voided', invoiceId);
    return { id: invoiceId };
  });
}

module.exports = { reversePayment, voidInvoice };
