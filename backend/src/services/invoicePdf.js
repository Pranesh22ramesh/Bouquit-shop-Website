const PDFDocument = require('pdfkit');
const { join } = require('node:path');

const assets = join(__dirname, '..', 'assets');
const money = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 2,
});
const cash = (paise) => money.format(paise / 100);
const date = (value) => value?.split('-').reverse().join('/') || '';
const cols = [34, 276, 348, 447, 561];

function invoicePdf(invoices, { original = false } = {}) {
  const document = new PDFDocument({ autoFirstPage: false, size: 'A4', margin: 0, info: { Title: 'Midhunya’s Petals invoices' } });
  document.registerFont('Invoice', join(assets, 'NotoSerif-Regular.ttf'));
  function write(value, x, y, width, options = {}) {
    document.font(options.font || 'Invoice').fontSize(options.size || 11)
      .text(value, x, y, { width, align: options.align || 'left', lineGap: 2 });
  }
  function line(x1, y1, x2, y2) {
    document.lineWidth(1).moveTo(x1, y1).lineTo(x2, y2).stroke();
  }
  function wrap(value, width) {
    document.font('Invoice').fontSize(11);
    const lines = [];
    let current = '';
    for (const word of value.trim().split(/\s+/u)) {
      const joined = current ? current + ' ' + word : word;
      if (document.widthOfString(joined) <= width) { current = joined; continue; }
      if (current) lines.push(current);
      current = '';
      for (const character of word) {
        if (current && document.widthOfString(current + character) > width) {
          lines.push(current);
          current = '';
        }
        current += character;
      }
    }
    if (current) lines.push(current);
    return lines;
  }
  function start(invoice, page) {
    document.addPage();
    document.image(join(assets, 'invoice-logo.png'), 35, 43, { fit: [145, 143] });
    write('MIDHUNYA’S PETALS', 182, 42, 379, { size: 28, align: 'center', font: 'Times-Bold' });
    write('KARUR FLOWERS AND BOUQUET SHOP', 182, 78, 379, { size: 14, align: 'center', font: 'Times-Bold' });
    write('SHOP No. 1, R.P. MUTHU PLAZA,\nNEAR THINNAPPA THEATER,\nKARUR Dt - 639 001.\nCell: 99420 71721, 94871 56701', 182, 100, 379, { size: 13, align: 'center' });
    write('No. ' + invoice.number + (page > 1 ? '  ·  Page ' + page : ''), 34, 191, 270, { size: 15 });
    write('Date: ' + date(invoice.billDate), 370, 191, 191, { size: 15, align: 'right' });
    write('M/S: ' + invoice.customerName + '  ·  ' + invoice.customerPhone, 34, 218, 527, { size: 13 });
    line(34, 251, 561, 251);
    ['Particulars', 'Quantity', 'Rate / Price', 'Amount (Rs.)'].forEach((label, index) => {
      write(label, cols[index] + 5, 258, cols[index + 1] - cols[index] - 10, { size: 13, align: 'center' });
    });
    line(34, 280, 561, 280);
    return 280;
  }
  const tableEnd = (bottom) => {
    for (const x of cols) line(x, 251, x, bottom);
    line(34, bottom, 561, bottom);
  };
  for (const invoice of [invoices].flat()) {
    let page = 1;
    let y = start(invoice, page);
    for (const item of invoice.lines) {
      const lines = [item.name, item.description].filter(Boolean).flatMap((value) => wrap(value, 224));
      lines.forEach((part, index) => {
        if (y + 22 > 670) {
          tableEnd(690);
          write('Continued on next page', 34, 701, 527, { align: 'right' });
          y = start(invoice, ++page);
        }
        write(part, 42, y + 5, 226);
        if (index === 0) {
          write(String(item.quantity), 280, y + 5, 64, { align: 'center' });
          write(cash(item.rate), 352, y + 5, 89, { align: 'right' });
          write(cash(item.amount), 451, y + 5, 102, { align: 'right' });
        }
        y += 17;
      });
      y += 6;
    }
    tableEnd(670);
    line(34, 700, 561, 700);
    for (const x of [34, 447, 561]) line(x, 670, x, 700);
    write('Total (Rs.)', 300, 677, 136, { size: 14, align: 'right' });
    write(cash(invoice.total), 452, 677, 102, { size: 13, align: 'right' });
    const received = original ? invoice.initialPayment : invoice.received;
    const balance = invoice.total - received;
    write((balance ? 'CREDIT' : 'PAID') + '  ·  Received: ' + cash(received) + '  ·  Balance: ' + cash(balance), 34, 709, 527);
    if (invoice.dueDate && balance) write('Payment due: ' + date(invoice.dueDate), 34, 730, 527);
    write('For MIDHUNYA’S PETALS', 340, 750, 221, { size: 13, align: 'right', font: 'Times-Bold' });
    write('Thank you!', 34, 747, 260, { size: 22, font: 'Times-BoldItalic' });
    write('Thanks for letting us be a part of your special moments. Visit Again!', 34, 782, 527, { size: 11 });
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
