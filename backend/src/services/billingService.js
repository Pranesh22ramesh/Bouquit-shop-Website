const { Prisma } = require('@prisma/client');
const { prisma } = require('../config/prisma');
const { ApiError } = require('../utils/apiError');
const { hashToken } = require('../utils/token');
const { archiveInvoice } = require('./invoiceDocuments');

const maximum = 2_000_000_000;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const methods = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Other'];
const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short' });
const today = () => localDate.format(new Date());
const invalid = (message) => new ApiError(400, message);
const text = (value, label, max, required = true) => {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    throw invalid(label + ' is invalid.');
  }
  return value.trim();
};
const uuid = (value, label) => {
  if (typeof value !== 'string' || !uuidPattern.test(value)) throw invalid(label + ' is invalid.');
  return value.toLowerCase();
};
const date = (value, label) => {
  if (typeof value !== 'string' || !/^(?:19|20)\d\d-\d\d-\d\d$/.test(value)) throw invalid(label + ' is invalid.');
  const parsed = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== value) throw invalid(label + ' is invalid.');
  return value;
};
const money = (value, label) => {
  if (typeof value !== 'string' || !/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) throw invalid(label + ' must have at most two decimal places.');
  const [rupees, paise = ''] = value.split('.');
  const result = Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
  if (!Number.isSafeInteger(result) || result > maximum) throw invalid(label + ' is too large.');
  return result;
};
const phone = (value) => {
  const raw = text(value, 'Phone number', 30).replace(/[\s()-]/g, '');
  const number = /^[6-9]\d{9}$/.test(raw) ? '+91' + raw : raw;
  if (!/^\+[1-9]\d{9,14}$/.test(number)) throw invalid('Enter an Indian mobile number or a phone number with country code.');
  return number;
};
const paymentMethod = (method) => {
  if (!methods.includes(method)) throw invalid('Select a payment method.');
  return method;
};
const audit = (tx, actor, action, target) => tx.$executeRaw`
  INSERT INTO billing.audit (actor, action, target) VALUES (${actor}, ${action}, ${target}::uuid)`;
const lock = (tx, key) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
const invoiceFields = Prisma.sql`id, 'MP-' || lpad(number::text, greatest(6, length(number::text)), '0') AS number,
  customer_id AS "customerId", customer_name AS "customerName", customer_phone AS "customerPhone",
  bill_date::text AS "billDate", due_date::text AS "dueDate", kind, lines, notes, total, received,
  initial_payment AS "initialPayment", CASE WHEN voided_on IS NOT NULL THEN 0 ELSE total - received END AS balance,
  voided_on::text AS "voidedOn", replaces,
  CASE WHEN voided_on IS NOT NULL THEN 'Void' WHEN received = total THEN 'Paid' WHEN received > 0 THEN 'Partially paid' ELSE 'Pending' END AS status`;

const billedMovements = Prisma.sql`
  SELECT customer_id, kind, bill_date AS effective, total, total - initial_payment AS credit FROM billing.invoice
  UNION ALL
  SELECT customer_id, kind, voided_on, -total, -(total - initial_payment) FROM billing.invoice WHERE voided_on IS NOT NULL`;

async function insertCustomer(tx, { name, phone, confirmDuplicate, requestId = null }, actor) {
  if (requestId) {
    await lock(tx, 'customer:' + requestId);
    const [existing] = await tx.$queryRaw`SELECT id, name, phone FROM billing.customer WHERE id = ${requestId}::uuid`;
    if (existing) {
      if (existing.name !== name || existing.phone !== phone) throw new ApiError(409, 'This request ID was used for another customer.');
      return existing;
    }
  }
  await lock(tx, 'phone:' + phone);
  const [match] = await tx.$queryRaw`SELECT id FROM billing.customer WHERE phone = ${phone} LIMIT 1`;
  if (match && !confirmDuplicate) throw new ApiError(409, 'That phone number is already on a customer record. Select the customer or confirm this is a different person.');
  const [customer] = await tx.$queryRaw`INSERT INTO billing.customer (id, name, phone)
    VALUES (coalesce(${requestId}::uuid, gen_random_uuid()), ${name}, ${phone}) RETURNING id, name, phone`;
  await audit(tx, actor, 'customer.created', customer.id);
  return customer;
}

async function createCustomer(input, actor) {
  const customer = {
    name: text(input.name, 'Customer name', 100),
    phone: phone(input.phone),
    confirmDuplicate: input.confirmDuplicate === true,
    requestId: uuid(input.requestId, 'Request ID'),
  };
  return prisma.$transaction((tx) => insertCustomer(tx, customer, actor));
}

function normalizeInvoice(input) {
  const kind = input.kind;
  if (!['cash', 'credit'].includes(kind)) throw invalid('Select cash or credit.');
  const billDate = date(input.billDate, 'Bill date');
  if (billDate > today()) throw invalid('Bill date cannot be in the future.');
  const dueDate = kind === 'credit' ? date(input.dueDate, 'Due date') : null;
  if (dueDate && dueDate < billDate) throw invalid('Due date must be on or after the bill date.');
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 100) throw invalid('Enter between 1 and 100 lines.');
  const lines = input.lines.map((line) => {
    if (!line || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 1000) throw invalid('Quantity must be between 1 and 1000.');
    const rate = money(line.rate, 'Price');
    return {
      name: text(line.name, 'Particulars', 120),
      description: text(line.description, 'Description', 800, false),
      quantity: line.quantity,
      rate,
      amount: line.quantity * rate,
    };
  });
  const total = lines.reduce((sum, line) => sum + line.amount, 0);
  if (total <= 0 || total > maximum) throw invalid('Invoice total is outside the permitted range.');
  const initialPayment = kind === 'cash' ? total : money(input.initialPayment ?? '0', 'Initial payment');
  if (initialPayment > total) throw invalid('Payment exceeds the invoice total.');
  const customer = input.customerId
    ? { id: uuid(input.customerId, 'Customer') }
    : { name: text(input.customerName, 'Customer name', 100), phone: phone(input.customerPhone), confirmDuplicate: input.confirmDuplicate === true };
  return {
    kind, billDate, dueDate, lines, total, initialPayment, customer,
    replaces: input.replaces ? uuid(input.replaces, 'Original invoice') : null,
    method: initialPayment ? paymentMethod(input.method) : null,
    notes: text(input.notes, 'Notes', 800, false),
  };
}

async function createInvoice(input, actor) {
  const key = uuid(input.requestId, 'Request ID');
  const value = normalizeInvoice(input);
  const { replaces, ...legacyValue } = value;
  const fingerprint = hashToken(JSON.stringify(replaces ? value : legacyValue));
  return prisma.$transaction(async (tx) => {
    await lock(tx, 'invoice:' + key);
    const [existing] = await tx.$queryRaw`SELECT ${invoiceFields}, fingerprint FROM billing.invoice WHERE idem_key = ${key}::uuid`;
    if (existing) {
      const { fingerprint: prior, ...invoice } = existing;
      if (prior !== fingerprint) throw new ApiError(409, 'This request ID was already used for another invoice.');
      return invoice;
    }
    const [draft] = await tx.$queryRaw`SELECT version FROM billing.draft
      WHERE id = ${key}::uuid AND owner_id = ${actor} FOR UPDATE`;
    if ((draft && draft.version !== input.draftVersion) || (!draft && input.draftVersion)) {
      throw new ApiError(409, 'The saved draft has changed. Reopen it before finalizing.');
    }
    let customer;
    if (value.customer.id) {
      [customer] = await tx.$queryRaw`SELECT id, name, phone FROM billing.customer WHERE id = ${value.customer.id}::uuid`;
      if (!customer) throw new ApiError(404, 'Customer not found.');
    } else {
      customer = await insertCustomer(tx, value.customer, actor);
    }
    if (replaces) {
      const [old] = await tx.$queryRaw`SELECT customer_id AS "customerId", voided_on::text AS "voidDate"
        FROM billing.invoice WHERE id = ${replaces}::uuid FOR UPDATE`;
      const [replacement] = await tx.$queryRaw`SELECT 1 FROM billing.invoice WHERE replaces = ${replaces}::uuid`;
      if (!old?.voidDate || old.customerId !== customer.id || value.billDate < old.voidDate || replacement) {
        throw new ApiError(409, 'A replacement must use the same customer and be dated on or after the original bill was voided.');
      }
    }
    const [invoice] = await tx.$queryRaw`INSERT INTO billing.invoice
      (customer_id, customer_name, customer_phone, bill_date, due_date, kind, lines, notes, total,
       initial_payment, received, idem_key, fingerprint, created_by, replaces)
      VALUES (${customer.id}::uuid, ${customer.name}, ${customer.phone}, ${value.billDate}::date, ${value.dueDate}::date,
        ${value.kind}, ${JSON.stringify(value.lines)}::jsonb, ${value.notes}, ${value.total},
        ${value.initialPayment}, ${value.initialPayment}, ${key}::uuid, ${fingerprint}, ${actor}, ${replaces}::uuid)
      RETURNING ${invoiceFields}`;
    if (value.initialPayment) {
      await tx.$executeRaw`INSERT INTO billing.payment (invoice_id, amount, paid_on, method, created_by)
        VALUES (${invoice.id}::uuid, ${value.initialPayment}, ${value.billDate}::date, ${value.method}, ${actor})`;
    }
    await archiveInvoice(tx, invoice, 'original');
    await audit(tx, actor, replaces ? 'invoice.reissued' : 'invoice.finalized', invoice.id);
    if (draft) await tx.$executeRaw`DELETE FROM billing.draft WHERE id = ${key}::uuid AND owner_id = ${actor}`;
    return invoice;
  });
}

async function applyPayment(input, actor) {
  const key = uuid(input.requestId, 'Request ID');
  const customerId = uuid(input.customerId, 'Customer');
  const paidOn = date(input.paidOn, 'Payment date');
  if (paidOn > today()) throw invalid('Payment date cannot be in the future.');
  const method = paymentMethod(input.method);
  const notes = text(input.notes, 'Notes', 800, false);
  if (!Array.isArray(input.allocations) || !input.allocations.length || input.allocations.length > 100) {
    throw invalid('Select between 1 and 100 invoices.');
  }
  const allocations = input.allocations.map((entry) => {
    if (!entry) throw invalid('Invalid payment allocation.');
    return { id: uuid(entry.invoiceId, 'Invoice'), amount: money(entry.amount, 'Payment amount') };
  }).sort((a, b) => a.id.localeCompare(b.id));
  if (allocations.some(({ id, amount }, index) => !amount || id === allocations[index - 1]?.id)) {
    throw invalid('Enter one positive amount per invoice.');
  }
  const fingerprint = hashToken(JSON.stringify({ customerId, paidOn, method, notes, allocations }));
  return prisma.$transaction(async (tx) => {
    await lock(tx, 'payment:' + key);
    const [existing] = await tx.$queryRaw`SELECT id, fingerprint FROM billing.payment_batch WHERE idem_key = ${key}::uuid`;
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new ApiError(409, 'This request ID was already used for another payment.');
      return { id: existing.id };
    }
    const [batch] = await tx.$queryRaw`INSERT INTO billing.payment_batch (idem_key, fingerprint, created_by)
      VALUES (${key}::uuid, ${fingerprint}, ${actor}) RETURNING id`;
    const ids = Prisma.join(allocations.map(({ id }) => Prisma.sql`${id}::uuid`));
    const invoices = await tx.$queryRaw`SELECT id, bill_date::text AS "billDate", total - received AS balance
      FROM billing.invoice WHERE customer_id = ${customerId}::uuid AND voided_on IS NULL AND id IN (${ids}) ORDER BY id FOR UPDATE`;
    const byId = new Map(invoices.map((invoice) => [invoice.id, invoice]));
    for (const { id, amount } of allocations) {
      const invoice = byId.get(id);
      if (!invoice || paidOn < invoice.billDate || amount > invoice.balance) {
        throw new ApiError(409, 'Check the invoice, remaining balance and payment date.');
      }
      await tx.$executeRaw`INSERT INTO billing.payment (invoice_id, batch_id, amount, paid_on, method, notes, created_by)
        VALUES (${id}::uuid, ${batch.id}::uuid, ${amount}, ${paidOn}::date, ${method}, ${notes}, ${actor})`;
      const [updated] = await tx.$queryRaw`UPDATE billing.invoice SET received = received + ${amount}
        WHERE id = ${id}::uuid RETURNING ${invoiceFields}`;
      await archiveInvoice(tx, updated, updated.balance === 0 ? 'paid' : 'partial');
      await audit(tx, actor, 'payment.recorded', id);
    }
    return batch;
  }, { timeout: 30_000 });
}

async function getInvoice(id) {
  const invoiceId = uuid(id, 'Invoice');
  const [record] = await prisma.$queryRaw`SELECT ${invoiceFields} FROM billing.invoice WHERE id = ${invoiceId}::uuid`;
  if (!record) throw new ApiError(404, 'Invoice not found.');
  record.payments = await prisma.$queryRaw`SELECT p.id, p.amount, p.paid_on::text AS "paidOn", p.method, p.notes, p.batch_id IS NULL AS initial,
    r.reversed_on::text AS "reversedOn", r.reason AS "reversalReason"
    FROM billing.payment p LEFT JOIN billing.payment_reversal r ON r.payment_id = p.id
    WHERE p.invoice_id = ${invoiceId}::uuid ORDER BY p.paid_on, p.created_at, p.id`;
  const [details] = await prisma.$queryRaw`SELECT v.reason AS "voidReason", replaced.id AS "replacementId"
    FROM billing.invoice i LEFT JOIN billing.invoice_void v ON v.invoice_id = i.id
    LEFT JOIN billing.invoice replaced ON replaced.replaces = i.id WHERE i.id = ${invoiceId}::uuid`;
  Object.assign(record, details);
  return record;
}

async function customers(search = '', page = '1', outstanding) {
  const pattern = '%' + text(search, 'Search', 100, false).replace(/[\\%_]/g, '\\$&') + '%';
  const offset = pageOffset(page);
  const current = today();
  return prisma.$queryRaw`SELECT c.id, c.name, c.phone,
    count(i.id)::int AS invoices, count(i.id) FILTER (WHERE i.received = i.total AND i.voided_on IS NULL)::int AS paid,
    count(i.id) FILTER (WHERE i.received < i.total AND i.voided_on IS NULL)::int AS pending,
    coalesce(sum(i.total - i.received) FILTER (WHERE i.voided_on IS NULL), 0)::float8 AS balance,
    coalesce(sum(i.total - i.received) FILTER (WHERE i.voided_on IS NULL AND i.due_date < ${current}::date), 0)::float8 AS overdue
    FROM billing.customer c LEFT JOIN billing.invoice i ON i.customer_id = c.id
    WHERE c.name ILIKE ${pattern} OR c.phone ILIKE ${pattern}
    GROUP BY c.id HAVING ${outstanding !== 'true'} OR SUM(i.total - i.received) FILTER (WHERE i.voided_on IS NULL) > 0
    ORDER BY c.name, c.id LIMIT 50 OFFSET ${offset}`;
}

function pageOffset(page) {
  if (!/^\d{1,4}$/.test(page) || Number(page) < 1) throw invalid('Invalid page.');
  return (Number(page) - 1) * 50;
}

async function history({ search = '', customerId, page = '1', status, from, to, oldest } = {}, exportLimit = 50) {
  const pattern = '%' + text(search, 'Search', 100, false).replace(/[\\%_]/g, '\\$&') + '%';
  const where = [Prisma.sql`(customer_name ILIKE ${pattern} OR customer_phone ILIKE ${pattern}
    OR ('MP-' || lpad(number::text, greatest(6,length(number::text)), '0')) ILIKE ${pattern})`];
  if (customerId) where.push(Prisma.sql`customer_id = ${uuid(customerId, 'Customer')}::uuid`);
  if (status === 'paid') where.push(Prisma.sql`received = total AND voided_on IS NULL`);
  if (status === 'pending') where.push(Prisma.sql`received < total AND voided_on IS NULL`);
  if (status === 'partial') where.push(Prisma.sql`received > 0 AND received < total AND voided_on IS NULL`);
  if (status === 'void') where.push(Prisma.sql`voided_on IS NOT NULL`);
  if (status === 'cash' || status === 'credit') where.push(Prisma.sql`kind = ${status}`);
  if (from && to && from > to) throw invalid('Start date must be on or before the end date.');
  if (from) where.push(Prisma.sql`bill_date >= ${date(from, 'Start date')}::date`);
  if (to) where.push(Prisma.sql`bill_date <= ${date(to, 'End date')}::date`);
  const offset = pageOffset(page);
  const order = oldest === 'true' ? Prisma.sql`bill_date, number` : Prisma.sql`bill_date DESC, number DESC`;
  return prisma.$queryRaw`SELECT ${invoiceFields} FROM billing.invoice WHERE ${Prisma.join(where, ' AND ')}
    ORDER BY ${order} LIMIT ${exportLimit} OFFSET ${offset}`;
}

async function statement(customerId, from, to) {
  const id = uuid(customerId, 'Customer');
  date(from, 'Start date');
  date(to, 'End date');
  if (from > to) throw invalid('Start date must be on or before the end date.');
  return prisma.$transaction(async (tx) => {
    const [customer] = await tx.$queryRaw`SELECT id, name, phone FROM billing.customer WHERE id = ${id}::uuid`;
    if (!customer) throw new ApiError(404, 'Customer not found.');
    const [summary] = await tx.$queryRaw`WITH billed_events AS (${billedMovements}), invoices AS (
      SELECT sum(total) FILTER (WHERE effective < ${from}::date) AS prior,
        sum(total) FILTER (WHERE effective BETWEEN ${from}::date AND ${to}::date) AS billed
      FROM billed_events WHERE customer_id = ${id}::uuid
    ), collections AS (
      SELECT sum(p.amount) FILTER (WHERE p.paid_on < ${from}::date) AS prior,
        sum(p.amount) FILTER (WHERE p.paid_on BETWEEN ${from}::date AND ${to}::date) AS received
      FROM billing.cash_movement p JOIN billing.invoice i ON i.id = p.invoice_id WHERE i.customer_id = ${id}::uuid
    ) SELECT (coalesce(invoices.prior,0) - coalesce(collections.prior,0))::float8 AS opening,
      coalesce(billed,0)::float8 AS billed, coalesce(received,0)::float8 AS received FROM invoices, collections`;
    const pending = await tx.$queryRaw`SELECT 'MP-' || lpad(i.number::text, greatest(6,length(i.number::text)), '0') AS number,
      i.bill_date::text AS "billDate", i.due_date::text AS "dueDate", i.total,
      (i.total - coalesce(sum(p.amount),0))::int AS balance
      FROM billing.invoice i LEFT JOIN billing.cash_movement p ON p.invoice_id = i.id AND p.paid_on <= ${to}::date
      WHERE i.customer_id = ${id}::uuid AND i.bill_date <= ${to}::date AND (i.voided_on IS NULL OR i.voided_on > ${to}::date)
      GROUP BY i.id HAVING i.total > coalesce(sum(p.amount),0)
      ORDER BY i.bill_date, i.number LIMIT 501`;
    if (pending.length > 500) throw new ApiError(422, 'This statement has more than 500 open invoices.');
    return { customer, from, to, ...summary, closing: summary.opening + summary.billed - summary.received, pending };
  }, { isolationLevel: 'RepeatableRead' });
}

const reportRange = (from, to) => {
  date(from, 'Start date');
  date(to, 'End date');
  if (from > to || Date.parse(to) - Date.parse(from) > 366 * 86400000) throw invalid('Select a date range of up to 367 days.');
};

async function report(from = today(), to = from) {
  reportRange(from, to);
  const [result] = await prisma.$queryRaw`WITH billed_events AS (${billedMovements}), sales AS (
    SELECT coalesce(sum(total), 0)::float8 AS "sales",
      coalesce(sum(total) FILTER (WHERE kind = 'cash'), 0)::float8 AS "cashSales",
      coalesce(sum(total) FILTER (WHERE kind = 'credit'), 0)::float8 AS "creditSales",
      coalesce(sum(credit), 0)::float8 AS "creditCreated"
    FROM billed_events WHERE effective BETWEEN ${from}::date AND ${to}::date
  ), collections AS (
    SELECT coalesce(sum(amount), 0)::float8 AS "collections",
      coalesce(sum(amount) FILTER (WHERE batch_id IS NULL), 0)::float8 AS "immediateCollections",
      coalesce(sum(amount) FILTER (WHERE batch_id IS NOT NULL), 0)::float8 AS "creditCollections"
    FROM billing.cash_movement WHERE paid_on BETWEEN ${from}::date AND ${to}::date
  ), expenses AS (
    SELECT coalesce(sum(amount), 0)::float8 AS "expenses" FROM billing.expense
    WHERE spent_on BETWEEN ${from}::date AND ${to}::date
  ), balances AS (
    SELECT (coalesce((SELECT sum(total) FROM billed_events WHERE effective <= ${to}::date), 0)
      - coalesce((SELECT sum(amount) FROM billing.cash_movement WHERE paid_on <= ${to}::date), 0))::float8 AS "outstanding",
      coalesce((SELECT sum(total - received) FROM billing.invoice WHERE voided_on IS NULL AND due_date < ${today()}::date), 0)::float8 AS "overdueToday"
  ) SELECT *, collections."collections" - expenses."expenses" AS "netMovement" FROM sales, collections, expenses, balances`;
  return { from, to, ...result };
}

async function salesAnalytics(from = today(), to = from) {
  reportRange(from, to);
  const [result] = await prisma.$queryRaw`
    WITH billed_events AS (${billedMovements}),
    opening AS (
      SELECT coalesce((SELECT sum(total) FROM billed_events WHERE effective < ${from}::date), 0)
        - coalesce((SELECT sum(amount) FROM billing.cash_movement WHERE paid_on < ${from}::date), 0) AS balance
    ), sales AS (
      SELECT effective, sum(total) AS amount FROM billed_events
      WHERE effective BETWEEN ${from}::date AND ${to}::date GROUP BY effective
    ), collections AS (
      SELECT paid_on, sum(amount) AS amount FROM billing.cash_movement
      WHERE paid_on BETWEEN ${from}::date AND ${to}::date GROUP BY paid_on
    ), spending AS (
      SELECT spent_on, sum(amount) AS amount FROM billing.expense
      WHERE spent_on BETWEEN ${from}::date AND ${to}::date GROUP BY spent_on
    ), daily AS (
      SELECT (${from}::date + days.day_index)::text AS date,
        coalesce(sales.amount, 0) AS sales, coalesce(collections.amount, 0) AS collections,
        coalesce(spending.amount, 0) AS expenses,
        opening.balance + sum(coalesce(sales.amount, 0) - coalesce(collections.amount, 0))
          OVER (ORDER BY days.day_index ROWS UNBOUNDED PRECEDING) AS outstanding
      FROM generate_series(0, ${to}::date - ${from}::date) AS days(day_index)
      CROSS JOIN opening
      LEFT JOIN sales ON sales.effective = ${from}::date + days.day_index
      LEFT JOIN collections ON collections.paid_on = ${from}::date + days.day_index
      LEFT JOIN spending ON spending.spent_on = ${from}::date + days.day_index
    ), item_events AS (
      SELECT lines, 1 AS direction FROM billing.invoice WHERE bill_date BETWEEN ${from}::date AND ${to}::date
      UNION ALL
      SELECT lines, -1 FROM billing.invoice WHERE voided_on BETWEEN ${from}::date AND ${to}::date
    ), items AS (
      SELECT entry->>'name' AS name, sum((entry->>'quantity')::integer * direction) AS quantity,
        sum((entry->>'amount')::bigint * direction) AS sales
      FROM item_events CROSS JOIN LATERAL jsonb_array_elements(lines) AS entry GROUP BY entry->>'name'
      HAVING sum((entry->>'quantity')::integer * direction) <> 0 OR sum((entry->>'amount')::bigint * direction) <> 0
      ORDER BY sales DESC, name
    ), overdue_invoices AS (
      SELECT invoice.id, invoice.total
      FROM billing.invoice
      WHERE bill_date <= ${to}::date AND due_date < ${to}::date AND (voided_on IS NULL OR voided_on > ${to}::date)
    ), overdue AS (
      SELECT i.total - coalesce(sum(m.amount), 0) AS balance
      FROM overdue_invoices i LEFT JOIN billing.cash_movement m ON m.invoice_id = i.id AND m.paid_on <= ${to}::date
      GROUP BY i.id, i.total
    )
    SELECT (SELECT coalesce(jsonb_agg(to_jsonb(daily) ORDER BY date), '[]'::jsonb) FROM daily) AS daily,
      (SELECT coalesce(jsonb_agg(to_jsonb(items) ORDER BY sales DESC, name), '[]'::jsonb) FROM items) AS items,
      (SELECT coalesce(sum(balance), 0)::float8 FROM overdue) AS "overdueAtClose"`;
  return { from, to, ...result };
}

async function recordExpense(input, actor) {
  const spentOn = date(input.spentOn, 'Expense date');
  if (spentOn > today()) throw invalid('Expense date cannot be in the future.');
  const category = text(input.category, 'Category', 100);
  const amount = money(input.amount, 'Amount');
  if (!amount) throw invalid('Enter a positive amount.');
  const method = paymentMethod(input.method);
  const notes = text(input.notes, 'Notes', 800, false);
  const id = uuid(input.requestId, 'Request ID');
  return prisma.$transaction(async (tx) => {
    await lock(tx, 'expense:' + id);
    const [existing] = await tx.$queryRaw`SELECT spent_on::text AS "spentOn", category, amount, method, notes FROM billing.expense WHERE id = ${id}::uuid`;
    if (existing) {
      if (Object.keys(existing).some((key) => existing[key] !== { spentOn, category, amount, method, notes }[key])) {
        throw new ApiError(409, 'This request ID was already used for another expense.');
      }
      return { id };
    }
    await tx.$executeRaw`INSERT INTO billing.expense (id, spent_on, category, amount, method, notes, created_by)
      VALUES (${id}::uuid, ${spentOn}::date, ${category}, ${amount}, ${method}, ${notes}, ${actor})`;
    await audit(tx, actor, 'expense.recorded', id);
    return { id };
  });
}

const products = () => prisma.$queryRaw`SELECT id, name, category, archived FROM billing.product ORDER BY archived, category, name`;
async function saveProduct(id, input, actor) {
  const name = text(input.name, 'Product', 120);
  const category = text(input.category, 'Category', 100);
  if (input.archived !== undefined && typeof input.archived !== 'boolean') throw invalid('Archive status is invalid.');
  return prisma.$transaction(async (tx) => {
    const [product] = id
      ? await tx.$queryRaw`UPDATE billing.product SET name = ${name}, category = ${category}, archived = ${input.archived === true}
          WHERE id = ${uuid(id, 'Product')}::uuid RETURNING id, name, category, archived`
      : await tx.$queryRaw`INSERT INTO billing.product (name, category) VALUES (${name}, ${category}) RETURNING id, name, category, archived`;
    if (!product) throw new ApiError(404, 'Product not found.');
    await audit(tx, actor, id ? 'product.updated' : 'product.created', product.id);
    return product;
  });
}

const expenses = (page) => prisma.$queryRaw`SELECT id, spent_on::text AS "spentOn", category, amount, method, notes
  FROM billing.expense ORDER BY spent_on DESC, created_at DESC LIMIT 50 OFFSET ${pageOffset(page ?? '1')}`;
const auditHistory = (page) => prisma.$queryRaw`SELECT id::text, action, target, created_at AS "createdAt"
  FROM billing.audit ORDER BY id DESC LIMIT 50 OFFSET ${pageOffset(page ?? '1')}`;

module.exports = { applyPayment, audit, auditHistory, createCustomer, createInvoice, customers, date, expenses, getInvoice, history,
  invoiceFields, money, normalizeInvoice, products, recordExpense, report, salesAnalytics, saveProduct, statement, today, uuid };
