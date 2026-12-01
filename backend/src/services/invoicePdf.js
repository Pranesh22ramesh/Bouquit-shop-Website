const PDFDocument = require('pdfkit');
const { join } = require('node:path');
const { begin, fixedFooter, fixedGrid, fixedHeader, position, reference, table } = require('./invoiceArtwork');

const assets = join(__dirname, '..', 'assets');
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 });
const cash = (paise) => money.format(paise / 100);
const date = (value) => value?.split('-').reverse().join('/') || '';
const columnWidth = reference.columns[1] - 90 - 14;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function bodyFont(text) {
  return /\p{Script=Tamil}/u.test(text) ? 'InvoiceTamil' : 'Invoice';
}

function wrap(document, value, width, size) {
  document.font(bodyFont(value)).fontSize(size);
  const lines = [];
  let current = '';
  for (const word of value.trim().split(/\s+/u)) {
    const joined = current ? current + ' ' + word : word;
    if (document.widthOfString(joined) <= width) { current = joined; continue; }
    if (current) lines.push(current);
    current = '';
    for (const { segment } of graphemes.segment(word)) {
      if (current && document.widthOfString(current + segment) > width) {
        lines.push(current);
        current = '';
      }
      current += segment;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function invoicePdf(invoices, { original = false, paper = 'A4' } = {}) {
  const size = paper === 'reference-ratio' ? [595.28, 595.28 * reference.height / reference.width] : 'A4';
  const document = new PDFDocument({ autoFirstPage: false, size, margin: 0, info: { Title: 'Midhunya’s Petals invoices' } });
  document.registerFont('Invoice', join(assets, 'NotoSerif-Regular.ttf'));
  document.registerFont('InvoiceTamil', join(assets, 'NotoSerifTamil-Regular.ttf'));
  document.registerFont('InvoiceScript', join(assets, 'KaushanScript-Regular.ttf'));
  const write = (text, options) => position(document, text, { font: bodyFont(text), ...options });

  function start(invoice, page) {
    begin(document);
    fixedHeader(document);
    fixedGrid(document);
    const number = [invoice.number, page > 1 ? 'Page ' + page : ''].filter(Boolean).join('  ·  ');
    write(number, { x: 126, y: 362, width: 505, size: 28 });
    write(date(invoice.billDate), { x: 761, y: 354, width: 251, size: 28, align: 'center' });
    const customer = [invoice.customerName, invoice.customerPhone].filter(Boolean).join('  ·  ');
    write(customer, { x: 137, y: 421, width: 871, size: 27 });
    return table.headerEnd + 25;
  }

  function endPage() {
    fixedFooter(document);
    document.restore();
  }

  for (const invoice of [invoices].flat()) {
    let page = 1;
    let y = start(invoice, page);
    for (const item of invoice.lines) {
      const title = wrap(document, item.name, columnWidth, 29).map((text) => ({ text, size: 29, baseline: 40 }));
      const detail = item.description ? wrap(document, item.description, columnWidth, 23)
        .map((text) => ({ text, size: 23, baseline: 31 })) : [];
      [...title, ...detail].forEach(({ text, size, baseline }, index) => {
        if (y + 37 > 1266) {
          write('Continued on next page', { x: 640, y: 1292, width: 355, size: 25, align: 'right' });
          endPage();
          y = start(invoice, ++page);
        }
        write(text, { x: 90, y, width: columnWidth, size });
        if (index === 0) {
          write(String(item.quantity), { x: 502, y, width: 119, size: 29, align: 'center' });
          write(cash(item.rate), { x: 632, y, width: 167, size: 29, align: 'right' });
          write(cash(item.amount), { x: 816, y, width: 183, size: 29, align: 'right' });
        }
        y += baseline;
      });
      y += 10;
    }
    write(cash(invoice.total), { x: 822, y: 1364, width: 174, size: 30, align: 'right' });
    const received = original ? invoice.initialPayment : invoice.received;
    const balance = invoice.total - received;
    const label = !original && invoice.voidedOn ? 'VOID · ' + date(invoice.voidedOn)
      : balance === 0 ? 'PAID — Balance: ₹0' : received > 0
      ? 'PARTIALLY PAID · Balance: ' + cash(balance) : 'CREDIT · Balance: ' + cash(balance);
    write(label, { x: 90, y: 1271, width: columnWidth, size: 25 });
    write('Received: ' + cash(received), { x: 90, y: 1301, width: 495, size: 23 });
    if (invoice.dueDate && balance && (original || !invoice.voidedOn)) {
      write('Due: ' + date(invoice.dueDate), { x: 816, y: 1301, width: 180, size: 23, align: 'right' });
    }
    endPage();
  }
  return document;
}

function statementPdf(statement) {
  const document = new PDFDocument({ size: 'A4', margin: 44, info: { Title: 'Midhunya’s Petals customer statement' } });
  document.font(join(assets, 'NotoSerif-Regular.ttf'));
  document.fontSize(24).text('Midhunya’s Petals');
  document.fontSize(16).text('Customer payment statement');
  document.moveDown().fontSize(11).text(statement.customer.name + '  ·  ' + statement.customer.phone);
  document.text(date(statement.from) + ' to ' + date(statement.to));
  document.moveDown();
  for (const [field, label] of Object.entries({
    opening: 'Opening outstanding', billed: 'Billed in period', received: 'Payments received', closing: 'Closing outstanding',
  })) document.text(label + ': ' + cash(statement[field]));
  document.moveDown().fontSize(14).text('Pending credit at end of period');
  document.fontSize(11).moveDown();
  if (!statement.pending.length) document.text('No outstanding invoices.');
  for (const invoice of statement.pending) document.text(
    invoice.number + '  ·  ' + date(invoice.billDate) + '  ·  Due ' + date(invoice.dueDate) + '  ·  balance ' + cash(invoice.balance),
    { lineGap: 5 },
  );
  return document;
}

module.exports = { invoicePdf, statementPdf };
