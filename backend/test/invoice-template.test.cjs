const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { renderInvoiceBytes } = require('../src/services/invoiceDocuments');

const artwork = readFileSync(join(__dirname, '../src/assets/invoice-original.jpg'));

test('invoice PDFs reuse the unchanged original artwork across flattened pages', async () => {
  const lines = Array.from({ length: 28 }, (_, index) => ({
    name: 'Print check ' + (index + 1), quantity: 1, rate: 2500, amount: 2500,
    description: 'Long descriptions stay inside the particulars column. '.repeat(8),
  }));
  const invoice = {
    number: 'MP-000001', billDate: '2026-12-01', dueDate: '2026-12-08',
    customerName: 'Synthetic print test', lines, total: 70000, received: 70000, initialPayment: 2500,
  };
  const bytes = await renderInvoiceBytes(invoice, true);
  const embedded = bytes.indexOf(artwork);
  assert.ok(embedded > 0);
  assert.equal(bytes.lastIndexOf(artwork), embedded);
  const pdf = bytes.toString('latin1');
  assert.ok([...pdf.matchAll(/\/Type \/Page\b/g)].length > 1);
  assert.doesNotMatch(pdf, /\/AcroForm|\/Subtype \/Widget/);
});
