'use strict';
/**
 * QR labels (Phase 2 step 4): a PDF of labels with the product's QR code, product ID and a short name – no price.
 * The QR code holds `<public url>/q/<token>`; the token is random, so a label tells nothing about the stock.
 * Layouts:
 *   a4-65    A4 sheet, 5 × 13 labels of 38.1 × 21.2 mm (the common "65 per sheet" stock, e.g. L7651)
 *   roll-50  label printer, one 50 × 25 mm label per page
 * "skip" leaves the first labels of a partly used sheet empty.
 */
const path = require('path');
const PDFDocument = require('pdfkit');
const qrcode = require('qrcode-generator');

const MM = 72 / 25.4;
const FONT = path.join(__dirname, '..', '..', 'assets', 'fonts', 'DejaVuSans.ttf');
const FONT_BOLD = path.join(__dirname, '..', '..', 'assets', 'fonts', 'DejaVuSans-Bold.ttf');

const LAYOUTS = {
  'a4-65': { label: 'A4 sheet – 65 labels (38 × 21 mm)', page: [210 * MM, 297 * MM], cols: 5, rows: 13, w: 38.1 * MM, h: 21.2 * MM,
    left: 4.75 * MM, top: 10.7 * MM, pitchX: 40.64 * MM, pitchY: 21.2 * MM },
  'roll-50': { label: 'Label printer – 50 × 25 mm', page: [50 * MM, 25 * MM], cols: 1, rows: 1, w: 50 * MM, h: 25 * MM, left: 0, top: 0, pitchX: 0, pitchY: 0 }
};

function qrMatrix(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  return { n, dark: (r, c) => q.isDark(r, c) };
}

/** Draw a QR code at x,y with side s (points), as filled squares (sharp at any printer resolution). */
function drawQr(doc, text, x, y, s) {
  const { n, dark } = qrMatrix(text);
  const m = s / n;
  doc.save().fillColor('#000');
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!dark(r, c)) continue;
      let run = 1; // join dark modules in a row into one rectangle
      while (c + run < n && dark(r, c + run)) run++;
      doc.rect(x + c * m, y + r * m, m * run + 0.01, m + 0.01).fill();
      c += run - 1;
    }
  }
  doc.restore();
}

/** Text cut to fit maxLines lines of width w at the current font, with "…" when cut. */
function fit(doc, text, w, maxLines) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ');
  const lines = [];
  let cur = '';
  for (const word of words) {
    const t = cur ? cur + ' ' + word : word;
    if (doc.widthOfString(t) <= w) { cur = t; continue; }
    if (cur) lines.push(cur);
    cur = word;
    while (doc.widthOfString(cur) > w && cur.length > 1) { // a word longer than the line
      let k = cur.length - 1;
      while (k > 1 && doc.widthOfString(cur.slice(0, k)) > w) k--;
      lines.push(cur.slice(0, k)); cur = cur.slice(k);
    }
    if (lines.length >= maxLines) break;
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  const all = lines.slice(0, maxLines);
  const used = all.join(' ').length;
  if (used < words.join(' ').length && all.length) {
    let last = all[all.length - 1];
    while (last.length > 1 && doc.widthOfString(last + '…') > w) last = last.slice(0, -1);
    all[all.length - 1] = last + '…';
  }
  return all;
}

function drawLabel(doc, L, x, y, item, url) {
  const pad = 1.6 * MM;
  const qs = L.h - 2 * pad;
  drawQr(doc, `${url}/q/${item.qr_token}`, x + pad, y + pad, qs);
  const tx = x + pad + qs + 1.5 * MM;
  const tw = L.w - (tx - x) - pad;
  const big = L.h > 22 * MM;
  // the product ID is never cut: the font gets smaller until it fits
  let size = big ? 8.5 : 7;
  doc.font('B').fontSize(size);
  while (size > 4.5 && doc.widthOfString(item.code) > tw) { size -= 0.25; doc.fontSize(size); }
  let ty = y + pad;
  doc.text(item.code, tx, ty, { lineBreak: false, width: tw + 2 * MM });
  ty += doc.currentLineHeight();
  doc.font('R').fontSize(big ? 7 : 5.8);
  ty += 0.4 * MM;
  const room = Math.max(1, Math.floor((y + L.h - pad - ty) / doc.currentLineHeight()));
  for (const line of fit(doc, item.name, tw, Math.min(room, 3))) { doc.text(line, tx, ty, { lineBreak: false }); ty += doc.currentLineHeight(); }
}

/**
 * items: [{ code, name, qr_token }], each printed `copies` times. Returns a PDF Buffer.
 */
function labelsPdf(items, { layout = 'a4-65', skip = 0, copies = 1, url, title = 'Labels' }) {
  const L = LAYOUTS[layout];
  if (!L) throw new Error('unknown layout');
  const per = L.cols * L.rows;
  const doc = new PDFDocument({ size: L.page, margin: 0, autoFirstPage: false, info: { Title: title, Producer: '369numis' } });
  doc.registerFont('R', FONT); doc.registerFont('B', FONT_BOLD);
  const list = [];
  for (const it of items) for (let k = 0; k < copies; k++) list.push(it);
  let slot = per > 1 ? skip % per : 0;
  doc.addPage({ size: L.page, margin: 0 });
  for (const [k, it] of list.entries()) {
    if (slot >= per) { doc.addPage({ size: L.page, margin: 0 }); slot = 0; }
    const c = slot % L.cols; const r = Math.floor(slot / L.cols);
    drawLabel(doc, L, L.left + c * L.pitchX, L.top + r * L.pitchY, it, url);
    slot++;
    if (k === list.length - 1) break;
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.end();
  });
}

module.exports = { labelsPdf, LAYOUTS, qrMatrix };
