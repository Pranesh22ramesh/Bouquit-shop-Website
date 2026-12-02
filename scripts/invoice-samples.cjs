// Write synthetic PDFs outside the repository for print and visual QA.
const { createWriteStream } = require('node:fs');
const { mkdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { finished } = require('node:stream/promises');
const { invoicePdf } = require('../backend/src/services/invoicePdf');

async function main() {
  const output = process.argv[2] || join(tmpdir(), 'petals-final', 'pdf');
  await mkdir(output, { recursive: true });
  const basic = [
    { name: 'Flowers / Bouquet', description: 'Hand bouquet and ribbon', quantity: 2, rate: 37550, amount: 75100 },
    { name: 'Delivery', quantity: 1, rate: 4900, amount: 4900 },
  ];
  const long = Array.from({ length: 31 }, (_, index) => ({
    name: 'Arrangement ' + (index + 1),
    description: 'Flower, wrapping and colour notes for the synthetic proof. '.repeat(11),
    quantity: 1, rate: 2500, amount: 2500,
  }));
  const base = { number: 'MP-000042', billDate: '2026-12-01', dueDate: '2026-12-08',
    customerName: 'Synthetic Print Sample', lines: basic, total: 80000, received: 0, initialPayment: 0, kind: 'credit' };
  const samples = [
    ['cash', { ...base, dueDate: null, received: 80000, initialPayment: 80000, kind: 'cash' }],
    ['credit', base],
    ['partially-paid', { ...base, received: 31000 }],
    ['fully-paid', { ...base, received: 80000 }],
    ['reference-fit', { ...base, received: 31000 }, { paper: 'reference-ratio' }],
    ['multipage', { ...base, lines: long, total: 77500 }],
    ['tamil-text', { ...base, customerName: 'மாதிரி வாடிக்கையாளர்', lines: [
      { name: 'மல்லிகைப் பூ', description: 'திருமண மலர் அலங்காரம்', quantity: 1, rate: 80000, amount: 80000 },
    ] }],
  ];
  for (const [name, invoice, options] of samples) {
    const file = createWriteStream(join(output, name + '.pdf'));
    const document = invoicePdf(invoice, options);
    document.pipe(file);
    document.end();
    await finished(file);
  }
  console.log('Saved ' + samples.length + ' synthetic proofs to ' + output);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
