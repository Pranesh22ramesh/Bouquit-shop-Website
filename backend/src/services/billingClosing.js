const { prisma } = require('../config/prisma');
const { ApiError } = require('../utils/apiError');
const { audit, date, money, today, uuid } = require('./billingService');

function closingDate(value) {
  const day = date(value, 'Closing date');
  if (day > today()) throw new ApiError(400, 'Cash can only be reconciled through today.');
  return day;
}

async function readCash(tx, day) {
  const [cash] = await tx.$queryRaw`
    WITH receipts AS (
      SELECT amount FROM billing.payment WHERE method = 'Cash' AND paid_on = ${day}::date
      UNION ALL
      SELECT -p.amount FROM billing.payment_reversal r JOIN billing.payment p ON p.id = r.payment_id
      WHERE p.method = 'Cash' AND r.reversed_on = ${day}::date
    )
    SELECT (SELECT coalesce(sum(amount), 0)::bigint FROM receipts) AS receipts,
      (SELECT coalesce(sum(amount), 0)::bigint FROM billing.expense WHERE method = 'Cash' AND spent_on = ${day}::date) AS expenses`;
  return cash;
}

async function cashClosing(input = today()) {
  const day = closingDate(input);
  return prisma.$transaction(async (tx) => {
    const { receipts, expenses } = await readCash(tx, day);
    const records = await tx.$queryRaw`SELECT id, opening, counted, receipts::float8, expenses::float8, note,
      created_at AS "createdAt", (counted - opening - receipts + expenses)::float8 AS difference
      FROM billing.cash_closing WHERE closed_on = ${day}::date ORDER BY created_at DESC, id DESC LIMIT 20`;
    return { day, receipts: Number(receipts), expenses: Number(expenses), records };
  }, { isolationLevel: 'RepeatableRead' });
}

async function recordCashClosing(input, actor) {
  const day = closingDate(input.day);
  const requestId = uuid(input.requestId, 'Request ID');
  const opening = money(input.opening, 'Opening cash');
  const counted = money(input.counted, 'Counted cash');
  const note = input.note === undefined ? '' : input.note;
  if (typeof note !== 'string' || note.length > 500) throw new ApiError(400, 'Enter a note under 501 characters.');
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'cash-closing:' + requestId}, 0))`;
    const [previous] = await tx.$queryRaw`SELECT id, closed_on::text AS day, opening, counted, note
      FROM billing.cash_closing WHERE request_id = ${requestId}::uuid`;
    if (previous) {
      if (previous.day !== day || previous.opening !== opening || previous.counted !== counted || previous.note !== note.trim()) {
        throw new ApiError(409, 'This request ID was already used for another cash count.');
      }
      return { id: previous.id };
    }
    const { receipts, expenses } = await readCash(tx, day);
    const [result] = await tx.$queryRaw`INSERT INTO billing.cash_closing (request_id, closed_on, opening, counted, receipts, expenses, note, actor)
      VALUES (${requestId}::uuid, ${day}::date, ${opening}, ${counted}, ${receipts}, ${expenses}, ${note.trim()}, ${actor}) RETURNING id`;
    await audit(tx, actor, 'cash.reconciled', result.id);
    return result;
  });
}

module.exports = { cashClosing, recordCashClosing };
