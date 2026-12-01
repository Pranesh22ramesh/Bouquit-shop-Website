// Coordinates measured from the 1076 × 1600 reference shown in the brief.
// Keep the artwork and invoice values separate. Print proportions are uniform.
const { join } = require('node:path');
const assets = join(__dirname, '..', 'assets');
const reference = { width: 1076, height: 1600, columns: [61, 496, 627, 808, 1014] };
const table = { top: 465, headerEnd: 535, bodyEnd: 1340, bottom: 1417 };

function position(document, text, { x, y, width, size, align = 'left', font = 'Times-Roman' }) {
  if (!text) return;
  document.font(font).fontSize(size);
  const naturalWidth = document.widthOfString(text);
  if (naturalWidth > width) document.fontSize(size * width / naturalWidth);
  const actual = document.widthOfString(text);
  const offset = align === 'right' ? width - actual : align === 'center' ? (width - actual) / 2 : 0;
  document.text(text, x + offset, y, { lineBreak: false });
}

function rule(document, x1, y1, x2, y2, width = 2.65) {
  document.lineWidth(width).moveTo(x1, y1).lineTo(x2, y2).stroke();
}

function smallCaps(document, words, x, y, width, size) {
  const runs = words.match(/[A-Z]|[^A-Z]+/g).map((part) => ({
    text: part.toUpperCase(),
    size: /^[A-Z]$/.test(part) ? size : size * 0.72,
  }));
  const measure = (run) => document.font('Times-Bold').fontSize(run.size).widthOfString(run.text);
  const fullWidth = runs.reduce((sum, run) => sum + measure(run), 0);
  const stretch = Math.min(1, width / fullWidth);
  let offset = x + (width - fullWidth * stretch) / 2;
  for (const run of runs) {
    const fittedSize = run.size * stretch;
    document.font('Times-Bold').fontSize(fittedSize)
      .text(run.text, offset, y + (size * stretch - fittedSize) * 0.66, { lineBreak: false });
    offset += document.widthOfString(run.text);
  }
}

function sprig(document, x, y, scale = 1, flip = false) {
  document.save().translate(x, y).scale(flip ? -scale : scale, scale);
  document.lineWidth(1.65).path('M 1 15 C 12 14 26 13 46 8').stroke();
  document.path('M 21 13 C 13 12 10 8 9 1 C 17 3 22 7 21 13 Z').stroke();
  document.path('M 23 13 C 24 7 31 5 37 7 C 33 12 28 15 23 13 Z').stroke();
  document.path('M 18 14 C 16 19 13 23 6 24 C 7 18 12 15 18 14 Z').stroke();
  document.restore();
}

function begin(document) {
  document.addPage();
  const scale = Math.min(document.page.width / reference.width, document.page.height / reference.height);
  document.save().translate(
    (document.page.width - reference.width * scale) / 2,
    (document.page.height - reference.height * scale) / 2,
  ).scale(scale);
  document.fillColor('black').strokeColor('black');
  document.lineJoin('miter').lineCap('butt');
}

function fixedHeader(document) {
  document.image(join(assets, 'invoice-logo.png'), 67, 76, { fit: [276, 265] });
  smallCaps(document, 'Midhunya’s Petals', 364, 70, 630, 92);
  position(document, 'KARUR FLOWERS AND BOUQUET SHOP', {
    x: 414, y: 151, width: 530, size: 27, align: 'center', font: 'Times-Bold',
  });
  sprig(document, 366, 155);
  sprig(document, 991, 155, 1, true);
  [
    ['SHOP No. : 1, R.P. MUTHU PLAZA,', 190],
    ['NEAR THINNAPPA THEATER,', 226],
    ['KARUR Dt - 639 001.', 262],
  ].forEach(([text, y]) => position(document, text, {
    x: 365, y, width: 625, size: 31, align: 'center', font: 'Helvetica',
  }));
  position(document, 'Cell : 99420 71721, 94871 56701', {
    x: 437, y: 299, width: 484, size: 35, align: 'center',
  });
  sprig(document, 388, 303);
  sprig(document, 968, 303, 1, true);

  position(document, 'No.', { x: 60, y: 360, width: 60, size: 34 });
  position(document, 'Date :', { x: 668, y: 361, width: 85, size: 34 });
  rule(document, 751, 391, 1014, 391, 1.8);
  position(document, 'M/S:', { x: 60, y: 428, width: 71, size: 34 });
  rule(document, 129, 458, 1013, 458, 1.85);
}

function fixedGrid(document) {
  const [left, , , amount, right] = reference.columns;
  for (const x of reference.columns) rule(document, x, table.top, x,
    [left, amount, right].includes(x) ? table.bottom : table.bodyEnd);
  for (const y of [table.top, table.headerEnd, table.bodyEnd, table.bottom]) rule(document, left, y, right, y);
  ['Particulars', 'Quantity', 'Rate / Price', 'Amount (Rs.)'].forEach((text, col) => {
    const x = reference.columns[col];
    position(document, text, { x: x + 4, y: 487, width: reference.columns[col + 1] - x - 8, size: 34, align: 'center' });
  });
  position(document, 'Total(Rs.)', { x: 527, y: 1365, width: 193, size: 34, align: 'center' });
}

function fixedFooter(document) {
  sprig(document, 190, 1441, 1.12);
  sprig(document, 561, 1450, 1.12, true);
  position(document, 'Thank you!', { x: 245, y: 1420, width: 261, size: 54, font: 'InvoiceScript' });
  position(document, 'For', { x: 715, y: 1419, width: 52, size: 33, font: 'InvoiceScript' });
  smallCaps(document, 'Midhunya’s Petals', 768, 1422, 245, 33);
  position(document, 'Thanks for letting us be a part of your special moments. Visit Again!', {
    x: 61, y: 1502, width: 893, size: 25,
  });
}

module.exports = { begin, fixedFooter, fixedGrid, fixedHeader, position, reference, table };
