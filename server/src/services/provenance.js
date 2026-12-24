'use strict';
/**
 * Provenance PDF of one product (Phase 2 step 8). Two versions:
 *  - internal: everything, also cost, acquired from / on, consignor, place;
 *  - buyer: no cost, no supplier or consignor names, no place, no internal notes – also not inside the change history.
 */
const fs = require('fs');
const sharp = require('sharp');
const db = require('../db');
const files = require('./files');
const pdf = require('./pdf');

// never shown in the buyer version (also not as changed fields in the history)
const PRIVATE = new Set(['cost_price', 'acquired_from', 'acquired_on', 'consignor_party_id', 'consign_terms', 'notes', 'location', 'place_id',
  'min_stock', 'expert_note', 'legacy_code', 'status']);

const DETAILS = [
  ['item_type', 'Type'], ['country', 'Country'], ['region', 'Region'], ['issuer', 'Issuer'], ['denomination', 'Denomination'],
  ['year_series', 'Year / series'], ['governor', 'Signatory'], ['signatory_title', 'Signatory title'], ['printer', 'Printer'],
  ['prefix', 'Prefix'], ['inset_letter', 'Inset letter'], ['serial_no', 'Serial number'], ['fancy_type', 'Fancy number'],
  ['ruler', 'Ruler'], ['mint_mark', 'Mint mark'], ['metal', 'Metal'], ['variety', 'Variety'], ['weight_g', 'Weight (g)'],
  ['diameter_mm', 'Diameter (mm)'], ['grade', 'Grade']
];
const FIELD_NAMES = Object.fromEntries([...DETAILS, ['name', 'Name'], ['description', 'Description'], ['summary', 'Summary'],
  ['sale_price', 'Sale price'], ['cost_price', 'Cost price'], ['highlights', 'Highlights'], ['in_shop', 'In the shop'], ['active', 'Active'],
  ['expert_flag', 'Expert check'], ['code', 'Product ID'], ['category_id', 'Category'], ['subcategory_id', 'Sub category'], ['discount_pct', 'Offer %'],
  ['acquired_from', 'Acquired from'], ['acquired_on', 'Acquired on'], ['consignor_party_id', 'Consigned by'], ['consign_terms', 'Consignment terms'],
  ['place_id', 'Place'], ['quantity_item', 'Quantity item']]);
const SOURCE = { staff: 'edited', import: 'Excel import', ai: 'AI suggestion (approved)', system: 'automatic', baseline: 'starting point', stocktake: 'stock-take', places: 'places' };
const EXPERT = { doubtful: 'Doubtful – check with an expert', sent: 'Sent to an expert', cleared: 'Cleared by an expert' };

async function load(bizId, itemId) {
  const it = await db.one(`SELECT i.*, c.name AS category, place_path(i.place_id) AS place_path, p.name AS consignor
    FROM items i LEFT JOIN categories c ON c.id = i.category_id LEFT JOIN parties p ON p.id = i.consignor_party_id
    WHERE i.business_id = $1 AND i.id = $2`, [bizId, itemId]);
  if (!it) return null;
  const photos = await db.many(`SELECT path, mime FROM files WHERE business_id = $1 AND owner_type = 'item' AND owner_id = $2
    AND kind NOT IN ('original', 'replaced') AND mime LIKE 'image/%' ORDER BY position, id LIMIT 2`, [bizId, itemId]);
  const guide = it.grade ? await db.one(`SELECT description FROM grade_guide WHERE business_id = $1 AND grade = $2 AND status = 'approved'
    AND (item_type = $3 OR $3 = '') ORDER BY item_type = $3 DESC LIMIT 1`, [bizId, it.grade, it.item_type || '']) : null;
  const ai = await db.many(`SELECT a.field, COALESCE(a.final_value, a.proposed) AS value, a.status, a.basis, a.decided_at, u.name AS by
    FROM ai_proposals a LEFT JOIN users u ON u.id = a.decided_by WHERE a.business_id = $1 AND a.item_id = $2 AND a.status IN ('accepted', 'edited') ORDER BY a.decided_at`, [bizId, itemId]);
  const versions = await db.many(`SELECT v.version, v.data, v.source, v.at, u.name AS by FROM item_versions v LEFT JOIN users u ON u.id = v.user_id
    WHERE v.business_id = $1 AND v.item_id = $2 ORDER BY v.version`, [bizId, itemId]);
  return { it, photos, guide, ai, versions };
}

const shown = (x) => (x === null || x === undefined ? '' : Array.isArray(x) ? x.join(', ') : String(x));

/** Changes between versions, as lines; the buyer version leaves private fields out. */
function history(versions, buyer) {
  const out = [];
  let prev = null;
  for (const v of versions) {
    let changed;
    if (!prev) changed = ['(first record)'];
    else {
      changed = Object.keys({ ...prev, ...v.data }).filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(v.data[k]))
        .filter((k) => !['updated_at', 'business_id', 'id', 'search', 'listed_on'].includes(k))
        .filter((k) => !(buyer && PRIVATE.has(k))).map((k) => FIELD_NAMES[k] || k);
    }
    prev = v.data;
    if (!changed.length) continue;
    out.push({ when: pdf.dateFmt(v.at.toISOString()), how: SOURCE[v.source] || v.source, by: buyer ? '' : (v.by || ''), what: changed.join(', ') });
  }
  return out;
}

async function imageBuffer(f) {
  try {
    const p = files.abs(f.path);
    if (!fs.existsSync(p)) return null;
    return await sharp(p).rotate().resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  } catch (e) { return null; }
}

async function provenancePdf({ biz, bizId, itemId, version = 'internal', brand, logoPath, primary = '#1F4FD8' }) {
  const d = await load(bizId, itemId);
  if (!d) return null;
  const buyer = version === 'buyer';
  const { it } = d;
  const doc = pdf.newDoc(`Provenance ${it.code}`);
  pdf.header(doc, { biz, brand, logoPath, primary, title: buyer ? 'PROVENANCE RECORD' : 'PROVENANCE (INTERNAL)',
    rightLines: [`Product ID: ${it.code}`, 'Date: ' + pdf.dateFmt(new Date().toISOString())] });
  const x0 = doc.page.margins.left; const w = doc.page.width - x0 - doc.page.margins.right;
  doc.font('B').fontSize(14).fillColor('#111827').text(it.name, x0, doc.y, { width: w });
  if (it.summary) doc.font('R').fontSize(9.5).fillColor('#374151').text(it.summary, { width: w });
  doc.moveDown(0.6);

  // photos, front and back, side by side – the stored photo, only scaled down for the PDF
  const imgs = (await Promise.all(d.photos.map(imageBuffer))).filter(Boolean);
  if (imgs.length) {
    const y = doc.y; const cw = (w - 10) / 2; const ch = 190;
    imgs.forEach((b, i) => {
      try { doc.image(b, x0 + i * (cw + 10), y, { fit: [cw, ch], align: 'center', valign: 'center' }); } catch (e) { /* unreadable image */ }
      doc.font('R').fontSize(8).fillColor('#6B7280').text(i ? 'Back' : 'Front', x0 + i * (cw + 10), y + ch + 2, { width: cw, align: 'center' });
    });
    doc.y = y + ch + 16; doc.x = x0;
  }

  const rows = DETAILS.map(([k, label]) => ({ label, value: shown(it[k]) })).filter((r) => r.value);
  if (it.highlights && it.highlights.length) rows.push({ label: 'Highlights', value: it.highlights.join(', ') });
  if (it.category) rows.push({ label: 'Category', value: it.category });
  if (it.expert_flag) rows.push({ label: 'Expert check', value: EXPERT[it.expert_flag] || it.expert_flag });
  if (!buyer) {
    if (it.place_path) rows.push({ label: 'Place', value: it.place_path + (it.location ? ' · ' + it.location : '') });
    rows.push({ label: 'Cost price', value: pdf.money(it.cost_price) });
    if (it.acquired_from) rows.push({ label: 'Acquired from', value: it.acquired_from });
    if (it.acquired_on) rows.push({ label: 'Acquired on', value: pdf.dateFmt(it.acquired_on instanceof Date ? it.acquired_on.toISOString() : String(it.acquired_on)) });
    if (it.consignor) rows.push({ label: 'Consigned by', value: it.consignor + (it.consign_terms ? ' · ' + it.consign_terms : '') });
    if (it.expert_note) rows.push({ label: 'Expert note', value: it.expert_note });
  }
  doc.font('B').fontSize(11).fillColor(primary).text('Details'); doc.moveDown(0.2);
  pdf.table(doc, [{ label: 'Field', key: 'label', width: 0.3 }, { label: 'Value', key: 'value', width: 0.7 }], rows, { primary });
  if (it.description) { doc.moveDown(0.5); doc.font('B').fontSize(11).fillColor(primary).text('Description'); doc.font('R').fontSize(9).fillColor('#111827').text(it.description, { width: w }); }
  if (it.grade) {
    doc.moveDown(0.5); doc.font('B').fontSize(11).fillColor(primary).text(`Grade: ${it.grade}`);
    doc.font('R').fontSize(9).fillColor('#374151').text(d.guide ? d.guide.description : 'Grade given by the seller after looking at the item in hand.', { width: w });
    doc.font('R').fontSize(8).fillColor('#6B7280').text('Grades from photos can miss small folds, cleaning or repairs. The grade is the seller\'s opinion, not a certification.', { width: w });
  }
  if (d.ai.length) {
    doc.moveDown(0.5); doc.font('B').fontSize(11).fillColor(primary).text('Details read by AI and checked by staff'); doc.moveDown(0.2);
    pdf.table(doc, [{ label: 'Field', key: 'field', width: 0.22 }, { label: 'Value', key: 'value', width: 0.38 }, { label: 'Approved by', key: 'by', width: 0.22 }, { label: 'On', key: 'on', width: 0.18 }],
      d.ai.filter((a) => !(buyer && PRIVATE.has(a.field))).map((a) => ({ field: FIELD_NAMES[a.field] || a.field, value: a.value + (a.status === 'edited' ? ' (corrected by staff)' : ''),
        by: a.by || '', on: a.decided_at ? pdf.dateFmt(a.decided_at.toISOString()) : '' })), { primary });
  }
  const hist = history(d.versions, buyer);
  if (hist.length) {
    doc.moveDown(0.5); doc.font('B').fontSize(11).fillColor(primary).text('History of the record'); doc.moveDown(0.2);
    const cols = buyer
      ? [{ label: 'Date', key: 'when', width: 0.16 }, { label: 'How', key: 'how', width: 0.24 }, { label: 'What changed', key: 'what', width: 0.6 }]
      : [{ label: 'Date', key: 'when', width: 0.14 }, { label: 'How', key: 'how', width: 0.2 }, { label: 'By', key: 'by', width: 0.16 }, { label: 'What changed', key: 'what', width: 0.5 }];
    pdf.table(doc, cols, hist, { primary });
  }
  doc.moveDown(0.6);
  doc.font('R').fontSize(7.5).fillColor('#6B7280').text('This record lists what the seller knows about this item. It is not a certificate of authenticity unless an expert check says so.', { width: w });
  pdf.footer(doc, `${brand} · ${it.code}${buyer ? '' : ' · internal'}`);
  return pdf.toBuffer(doc);
}

module.exports = { provenancePdf, PRIVATE, history };
