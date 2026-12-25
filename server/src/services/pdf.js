'use strict';
/** PDF invoices and report tables (pdfkit, DejaVu Sans so ₹ prints correctly). */
const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');

const FONT = path.join(__dirname, '..', '..', 'assets', 'fonts', 'DejaVuSans.ttf');
const FONT_BOLD = path.join(__dirname, '..', '..', 'assets', 'fonts', 'DejaVuSans-Bold.ttf');
// the brand wordmark's font (SIL Open Font License, see assets/fonts/CORMORANT-OFL-LICENSE.txt)
const FONT_BRAND = path.join(__dirname, '..', '..', 'assets', 'fonts', 'CormorantGaramond-Bold.woff');
const wordmark = require('../lib/wordmark');

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function two(n) { return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''); }
function three(n) { const h = Math.floor(n / 100); const r = n % 100; return (h ? ONES[h] + ' Hundred' + (r ? ' ' : '') : '') + (r ? two(r) : ''); }
/** 125050.5 → "One Lakh Twenty Five Thousand Fifty Rupees and Fifty Paise Only" (Indian system). */
function amountInWords(amount) {
  const n = Math.round(Math.abs(Number(amount) || 0) * 100);
  let rupees = Math.floor(n / 100); const paise = n % 100;
  if (rupees === 0 && paise === 0) return 'Zero Rupees Only';
  const parts = [];
  const crore = Math.floor(rupees / 1e7); rupees %= 1e7;
  const lakh = Math.floor(rupees / 1e5); rupees %= 1e5;
  const thousand = Math.floor(rupees / 1e3); rupees %= 1e3;
  if (crore) parts.push((crore > 999 ? amountInWords(crore).replace(/ Rupees Only$/, '') : three(crore)) + ' Crore');
  if (lakh) parts.push(two(lakh) + ' Lakh');
  if (thousand) parts.push(two(thousand) + ' Thousand');
  if (rupees) parts.push(three(rupees));
  let s = parts.length ? parts.join(' ') + ' Rupees' : '';
  if (paise) s += (s ? ' and ' : '') + two(paise) + ' Paise';
  return s + ' Only';
}

function money(n, cur = '₹') {
  const v = Number(n) || 0;
  const s = Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (v < 0 ? '-' : '') + cur + s;
}
function qtyFmt(n) { return (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 }); }
function dateFmt(d) {
  if (!d) return '';
  const s = String(d).slice(0, 10);
  const [y, m, dd] = s.split('-');
  return `${dd}-${m}-${y}`;
}

function newDoc(title) {
  const doc = new PDFDocument({ size: 'A4', margin: 36, info: { Title: title, Producer: '369numis' }, bufferPages: true });
  doc.registerFont('R', FONT);
  doc.registerFont('B', FONT_BOLD);
  doc.registerFont('W', FONT_BRAND);
  doc.font('R');
  return doc;
}

function toBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function header(doc, { biz, brand, logoPath, primary, title, rightLines }) {
  const x0 = doc.page.margins.left; const w = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  let y = doc.page.margins.top;
  let textX = x0;
  if (logoPath && fs.existsSync(logoPath)) {
    try { doc.image(logoPath, x0, y, { fit: [54, 54] }); textX = x0 + 64; } catch (e) { /* unsupported image */ }
  }
  doc.font('B').fontSize(16).fillColor('#111827').text(biz.name || brand, textX, y, { width: w * 0.58 - (textX - x0) });
  doc.font('R').fontSize(8.5).fillColor('#4b5563');
  const lines = [biz.address, [biz.phone && 'Phone: ' + biz.phone, biz.email].filter(Boolean).join('  ·  '), biz.gstin && 'GSTIN: ' + biz.gstin].filter(Boolean);
  for (const l of lines) doc.text(l, textX, doc.y + 1, { width: w * 0.58 - (textX - x0) });
  const leftBottom = Math.max(doc.y, y + 56);
  doc.font('B').fontSize(15).fillColor(primary).text(title, x0 + w * 0.55, y, { width: w * 0.45, align: 'right' });
  doc.font('R').fontSize(9).fillColor('#374151');
  for (const l of rightLines || []) doc.text(l, x0 + w * 0.55, doc.y + 2, { width: w * 0.45, align: 'right' });
  y = Math.max(leftBottom, doc.y) + 8;
  doc.moveTo(x0, y).lineTo(x0 + w, y).lineWidth(2).strokeColor('#D4A537').stroke();
  doc.y = y + 10;
  doc.x = x0;
}

/**
 * Draws a table with a coloured header row that repeats on every page.
 * columns: [{ label, key, width (fraction), align, format(value,row) }]
 */
function table(doc, columns, rows, { primary, totalsRow }) {
  const x0 = doc.page.margins.left; const w = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const widths = columns.map((c) => c.width * w);
  const bottom = doc.page.height - doc.page.margins.bottom - 24;
  const pad = 4;
  function drawHead() {
    const y = doc.y;
    doc.rect(x0, y, w, 20).fill(primary);
    let x = x0;
    doc.font('B').fontSize(8.5).fillColor('#ffffff');
    columns.forEach((c, i) => { doc.text(c.label, x + pad, y + 6, { width: widths[i] - pad * 2, align: c.align || 'left', lineBreak: false }); x += widths[i]; });
    doc.y = y + 20;
  }
  function rowHeight(cells, bold) {
    doc.font(bold ? 'B' : 'R').fontSize(8.5);
    return Math.max(16, ...cells.map((t, i) => doc.heightOfString(t, { width: widths[i] - pad * 2 }) + 7));
  }
  function drawRow(cells, idx, bold) {
    const hgt = rowHeight(cells, bold);
    if (doc.y + hgt > bottom) { doc.addPage(); drawHead(); }
    const y = doc.y;
    if (bold) doc.rect(x0, y, w, hgt).fill('#EEF1F7');
    else if (idx % 2 === 1) doc.rect(x0, y, w, hgt).fill('#F7F8FB');
    let x = x0;
    doc.font(bold ? 'B' : 'R').fontSize(8.5).fillColor('#111827');
    cells.forEach((t, i) => { doc.text(t, x + pad, y + 4, { width: widths[i] - pad * 2, align: columns[i].align || 'left' }); x += widths[i]; });
    doc.moveTo(x0, y + hgt).lineTo(x0 + w, y + hgt).lineWidth(0.4).strokeColor('#E5E7EB').stroke();
    doc.y = y + hgt;
  }
  drawHead();
  rows.forEach((r, i) => drawRow(columns.map((c) => String(c.format ? c.format(r[c.key], r) : (r[c.key] == null ? '' : r[c.key]))), i, false));
  if (totalsRow) drawRow(columns.map((c) => String(totalsRow[c.key] == null ? '' : totalsRow[c.key])), 0, true);
  doc.x = x0;
}

/** Page footer: the brand wordmark on the left (same style as the website), the text and page number centred. */
function footer(doc, text, brand) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const y = doc.page.height - doc.page.margins.bottom - 10;
    const x = doc.page.margins.left; const w = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    if (brand) wordmark.pdf(doc, brand, x, y - 3, { size: 11 });
    doc.font('R').fontSize(7.5).fillColor('#9CA3AF');
    doc.text(`${text}  ·  Page ${i + 1} of ${range.count}`, x, y, { width: w, align: brand ? 'right' : 'center', lineBreak: false });
  }
}

/** Sale invoice or purchase voucher. */
async function invoicePdf({ biz, txn, brand, logoPath, primary = '#1F4FD8', draft = false, docTitle, mark, partyLabel, extraRight = [], hidePaid = false }) {
  const isSale = txn.type !== 'purchase';
  const title = docTitle || (isSale ? (txn.tax > 0 ? 'TAX INVOICE' : 'INVOICE') : 'PURCHASE BILL');
  const doc = newDoc(`${title} ${txn.number}`);
  const cur = biz.currency || '₹';
  const right = [`No: ${txn.number}`, `Date: ${dateFmt(txn.date)}`, txn.due_date ? `Due: ${dateFmt(txn.due_date instanceof Date ? txn.due_date.toISOString() : txn.due_date)}` : '',
    txn.place_of_supply ? `Place of supply: ${txn.place_of_supply}` : '', !docTitle && txn.payment_mode ? `Payment: ${txn.payment_mode}` : '', ...extraRight].filter(Boolean);
  const drawHeader = () => header(doc, { biz, brand, logoPath, primary, title, rightLines: right });
  drawHeader();
  // the seller's header repeats on every page of a long invoice
  doc.on('pageAdded', drawHeader);

  const x0 = doc.page.margins.left; const w = doc.page.width - x0 - doc.page.margins.right;
  const boxY = doc.y;
  doc.font('B').fontSize(9).fillColor('#6B7280').text(partyLabel || (isSale ? 'BILL TO' : 'SUPPLIER'), x0, boxY);
  doc.font('B').fontSize(11).fillColor('#111827').text(txn.party_name || (isSale ? 'Cash customer' : 'Cash purchase'), x0, doc.y + 2, { width: w * 0.6 });
  doc.font('R').fontSize(8.5).fillColor('#4B5563');
  for (const l of [txn.party_address, txn.party_state && 'State: ' + txn.party_state, txn.party_phone && 'Phone: ' + txn.party_phone, txn.party_gstin && 'GSTIN: ' + txn.party_gstin].filter(Boolean)) doc.text(l, x0, doc.y + 1, { width: w * 0.6 });
  doc.y += 10;

  const hasHsn = (txn.lines || []).some((l) => l.hsn);
  table(doc, [
    { label: '#', key: 'n', width: 0.06 },
    ...(hasHsn ? [{ label: 'Item', key: 'item_name', width: 0.32 }, { label: 'HSN', key: 'hsn', width: 0.12 }] : [{ label: 'Item', key: 'item_name', width: 0.44 }]),
    { label: 'Qty', key: 'qty', width: 0.14, align: 'right', format: (v, r) => qtyFmt(v) + (r.unit ? ' ' + r.unit : '') },
    { label: 'Rate', key: 'rate', width: 0.17, align: 'right', format: (v) => money(v, cur) },
    { label: 'Amount', key: 'amount', width: 0.19, align: 'right', format: (v) => money(v, cur) }
  ], txn.lines.map((l, i) => ({ ...l, n: i + 1 })), { primary });

  // Totals block
  const rows = [['Subtotal', money(txn.subtotal, cur)]];
  if (txn.discount > 0) rows.push([`Discount${txn.discount_type === 'percent' ? ` (${txn.discount_value}%)` : ''}`, '- ' + money(txn.discount, cur)]);
  for (const r of taxRows(txn)) rows.push([r[0], money(r[1], cur)]);
  if (Number(txn.delivery) > 0) rows.push(['Delivery & handling', money(txn.delivery, cur)]);
  rows.push(['TOTAL', money(txn.total, cur)]);
  if (!draft && !hidePaid) {
    if (Number(txn.credited) > 0) rows.push(['Credit notes', '- ' + money(txn.credited, cur)]);
    rows.push(['Paid', money(txn.paid, cur)]);
    const due = txn.total - txn.paid - (Number(txn.credited) || 0);
    if (due > 0.004) rows.push(['Balance due', money(due, cur)]);
    else if (due < -0.004) rows.push(['Refund due to you', money(-due, cur)]);
  }
  if (doc.y + rows.length * 18 + 80 > doc.page.height - doc.page.margins.bottom) doc.addPage();
  let y = doc.y + 8;
  const tx = x0 + w * 0.52; const tw = w * 0.48;
  for (const [label, val] of rows) {
    const strong = label === 'TOTAL' || label === 'Balance due';
    if (label === 'TOTAL') doc.rect(tx, y - 3, tw, 20).fill(primary);
    doc.font(strong ? 'B' : 'R').fontSize(label === 'TOTAL' ? 11 : 9.5).fillColor(label === 'TOTAL' ? '#ffffff' : label === 'Balance due' ? '#B91C1C' : '#111827');
    doc.text(label, tx + 6, y, { width: tw * 0.5 });
    doc.text(val, tx + tw * 0.4, y, { width: tw * 0.6 - 6, align: 'right' });
    y += label === 'TOTAL' ? 22 : 17;
  }
  doc.font('R').fontSize(8.5).fillColor('#374151').text('Amount in words: ' + amountInWords(txn.total), x0, doc.y + 4 > y ? doc.y + 4 : y + 4, { width: w * 0.5 });
  const after = Math.max(doc.y, y) + 12;
  doc.y = after;
  if (txn.notes) { doc.font('B').fontSize(9).fillColor('#111827').text('Notes', x0, doc.y); doc.font('R').fontSize(8.5).fillColor('#374151').text(txn.notes, { width: w }); doc.y += 6; }
  if (isSale && biz.invoice_terms) { doc.font('R').fontSize(8.5).fillColor('#6B7280').text(biz.invoice_terms, x0, doc.y + 6, { width: w, align: 'center' }); }
  doc.font('R').fontSize(8.5).fillColor('#374151').text(`For ${biz.name}`, x0 + w * 0.6, doc.y + 30, { width: w * 0.4, align: 'right' });
  doc.text('Authorised signatory', x0 + w * 0.6, doc.y + 22, { width: w * 0.4, align: 'right' });
  doc.removeListener('pageAdded', drawHeader);
  if (draft || mark) {
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.save().rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] });
      doc.font('B').fontSize(70).fillColor('#E8740C').opacity(0.12).text(mark || 'PREVIEW', 0, doc.page.height / 2 - 40, { width: doc.page.width, align: 'center', lineBreak: false });
      doc.restore().opacity(1);
    }
  }
  footer(doc, `${txn.number}${draft ? ' · preview, not sent' : ''}`, brand);
  return toBuffer(doc);
}

/** Tax lines of a bill: "Tax 5%", or GST split into CGST + SGST, or IGST. */
function taxRows(txn) {
  const tax = Number(txn.tax); const pct = Number(txn.tax_percent);
  if (!(tax > 0)) return [];
  if (txn.tax_type === 'gst') {
    const half = Math.round(tax * 50) / 100;
    return [[`CGST (${pct / 2}%)`, half], [`SGST (${pct / 2}%)`, Math.round((tax - half) * 100) / 100]];
  }
  if (txn.tax_type === 'igst') return [[`IGST (${pct}%)`, tax]];
  return [[`Tax (${pct}%)`, tax]];
}

/** Generic report: title, period, table and a totals row. */
async function reportPdf({ biz, brand, logoPath, primary = '#1F4FD8', title, subtitle, columns, rows, totalsRow, summary }) {
  const doc = newDoc(title);
  header(doc, { biz, brand, logoPath, primary, title: title.toUpperCase(), rightLines: [subtitle, 'Generated: ' + dateFmt(new Date().toISOString())].filter(Boolean) });
  if (summary && summary.length) {
    const x0 = doc.page.margins.left; const w = doc.page.width - x0 - doc.page.margins.right;
    const cw = w / Math.min(4, summary.length);
    let y = doc.y; let x = x0;
    summary.forEach((s, i) => {
      if (i && i % 4 === 0) { y += 44; x = x0; }
      doc.roundedRect(x + 2, y, cw - 4, 38, 6).fill('#F3F5FA');
      doc.font('R').fontSize(8).fillColor('#6B7280').text(s.label, x + 10, y + 6, { width: cw - 20 });
      doc.font('B').fontSize(11).fillColor(s.color || '#111827').text(s.value, x + 10, y + 19, { width: cw - 20 });
      x += cw;
    });
    doc.y = y + 50; doc.x = x0;
  }
  if (rows.length > 5000) rows = rows.slice(0, 5000);
  if (!rows.length) doc.font('R').fontSize(10).fillColor('#6B7280').text('No records for this period.', { align: 'center' });
  else table(doc, columns, rows, { primary, totalsRow });
  footer(doc, title, brand);
  return toBuffer(doc);
}

module.exports = { invoicePdf, taxRows, reportPdf, amountInWords, money, qtyFmt, dateFmt, newDoc, header, table, footer, toBuffer };
