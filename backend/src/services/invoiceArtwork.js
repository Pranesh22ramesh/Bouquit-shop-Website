const { join } = require('node:path');

const artwork = join(__dirname, '..', 'assets', 'invoice-original.jpg');
const reference = { width: 1076, height: 1600, columns: [61, 496, 627, 808, 1014], firstItemY: 560 };

function position(document, text, { x, y, width, size, align = 'left', font = 'Times-Roman' }) {
  if (!text) return;
  document.font(font).fontSize(size);
  const naturalWidth = document.widthOfString(text);
  if (naturalWidth > width) document.fontSize(size * width / naturalWidth);
  const actual = document.widthOfString(text);
  const offset = align === 'right' ? width - actual : align === 'center' ? (width - actual) / 2 : 0;
  document.text(text, x + offset, y, { lineBreak: false });
}

function begin(document) {
  document.addPage();
  const scale = Math.min(document.page.width / reference.width, document.page.height / reference.height);
  document.save().translate(
    (document.page.width - reference.width * scale) / 2,
    (document.page.height - reference.height * scale) / 2,
  ).scale(scale);

  // Keep the supplied JPEG unchanged and replace its sample line on the PDF page.
  document.image(artwork, 0, 0, { width: reference.width, height: reference.height });
  document.rect(86, 560, 282, 45).fill('white').fillColor('black');

  // The scan supplies the visible artwork. Key fields also remain searchable.
  document.save().fillOpacity(0);
  const labels = [
    ['Midhunya’s Petals', 364, 70, 630, 54],
    ['KARUR FLOWERS AND BOUQUET SHOP', 414, 151, 530, 27],
    ['SHOP No. : 1, R.P. MUTHU PLAZA,', 440, 190, 525, 29],
    ['NEAR THINNAPPA THEATER,', 474, 226, 493, 29],
    ['KARUR Dt - 639 001.', 539, 262, 405, 29],
    ['Cell : 99420 71721, 94871 56701', 440, 299, 484, 32],
    ['No.', 60, 360, 60, 34], ['Date :', 668, 361, 85, 34], ['M/S:', 60, 428, 71, 34],
    ['Particulars', 200, 487, 240, 34], ['Quantity', 502, 487, 120, 34],
    ['Rate / Price', 632, 487, 170, 34], ['Amount (Rs.)', 816, 487, 190, 34],
    ['Total(Rs.)', 553, 1365, 193, 34],
  ];
  for (const [text, x, y, width, size] of labels) position(document, text, { x, y, width, size });
  document.restore();
}

module.exports = { begin, position, reference };
