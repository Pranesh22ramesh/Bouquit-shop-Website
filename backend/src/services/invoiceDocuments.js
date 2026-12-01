const { createHash } = require('node:crypto');
const { prisma } = require('../config/prisma');
const { invoicePdf } = require('./invoicePdf');

async function renderInvoiceBytes(invoice, original = false) {
  const pdf = invoicePdf(invoice, { original });
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    pdf.on('data', (chunk) => chunks.push(chunk));
    pdf.once('end', resolve);
    pdf.once('error', reject);
  });
  pdf.end();
  await done;
  return Buffer.concat(chunks);
}

// The caller inserts or locks the invoice in the same transaction.
async function archiveInvoice(tx, invoice, kind) {
  const bytes = await renderInvoiceBytes(invoice, kind === 'original');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  await tx.$executeRaw`INSERT INTO billing.invoice_document (invoice_id, revision, kind, bytes, sha256)
    SELECT ${invoice.id}::uuid, COALESCE(MAX(revision), 0) + 1, ${kind}, ${bytes}, ${sha256}
    FROM billing.invoice_document WHERE invoice_id = ${invoice.id}::uuid`;
}

const listInvoiceDocuments = (id) => prisma.$queryRaw`SELECT revision, kind, sha256, created_at AS "createdAt"
  FROM billing.invoice_document WHERE invoice_id = ${id}::uuid ORDER BY revision DESC`;

async function loadInvoiceDocument(id, { kind = null, revision = null } = {}) {
  const [document] = await prisma.$queryRaw`SELECT bytes FROM billing.invoice_document
    WHERE invoice_id = ${id}::uuid AND (${kind}::text IS NULL OR kind = ${kind})
      AND (${revision}::integer IS NULL OR revision = ${revision}::integer)
    ORDER BY revision DESC LIMIT 1`;
  return document && Buffer.from(document.bytes);
}

module.exports = { archiveInvoice, listInvoiceDocuments, loadInvoiceDocument, renderInvoiceBytes };
