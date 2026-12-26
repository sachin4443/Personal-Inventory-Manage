'use strict';
const { requireStepUp } = require('../middleware');
const { who } = require('../services/aiusage');
const express = require('express');
const alerts = require('../services/alerts');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { AppError, bad, notFound, conflict, forbidden } = require('../lib/errors');
const offers = require('../services/offers');
const settings = require('../services/settings');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');
const files = require('../services/files');
const { nextNumber } = require('../services/business');
const numis = require('../lib/numis');
const itemids = require('../services/itemids');
const labels = require('../services/labels');

const ITEM_COLS = `i.id, i.code, i.legacy_code, i.name, i.category_id, c.name AS category, i.subcategory_id,
  (SELECT sc.name FROM categories sc WHERE sc.id = i.subcategory_id) AS subcategory, i.unit, i.description, i.cost_price, i.sale_price, i.discount_pct, i.mrp, i.gift,
  i.stock, i.min_stock, i.location, i.notes, i.created_at, i.updated_at, i.active, i.in_shop, i.featured,
  i.region, i.country, i.denomination, i.year_series, i.governor, i.serial_no, i.fancy_type, i.grade, i.image_ref,
  i.item_type, i.status, COALESCE(i.status, CASE WHEN i.stock <= 0 THEN 'sold'
    WHEN EXISTS (SELECT 1 FROM order_holds h WHERE h.item_id = i.id AND h.released_at IS NULL AND h.until > now()) THEN 'reserved'
    WHEN i.in_shop AND i.active THEN 'listed' ELSE 'incoming' END) AS status_now,
  (SELECT json_build_object('order_id', o.id, 'number', o.number, 'until', h.until) FROM order_holds h JOIN orders o ON o.id = h.order_id
    WHERE h.item_id = i.id AND h.released_at IS NULL AND h.until > now() ORDER BY h.until DESC LIMIT 1) AS hold,
  i.issuer, i.printer, i.prefix, i.inset_letter, i.signatory_title, i.ruler, i.mint_mark, i.metal, i.variety, i.weight_g, i.diameter_mm,
  i.highlights, i.summary, i.expert_flag, i.expert_note, i.catalog_ref, i.condition_note, i.provenance, i.genuine, i.one_of_a_kind, i.offers_ok, i.listed_at,
  i.seo_title, i.seo_description, i.alt_text, i.tags,
  i.place_id, place_path(i.place_id) AS place, i.acquired_from, i.acquired_on, i.consignor_party_id, (SELECT pa.name FROM parties pa WHERE pa.id = i.consignor_party_id) AS consignor, i.consign_terms, i.quantity_item, i.hsn,
  (SELECT count(*)::int FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo') AS photo_count,
  (SELECT f.id FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo' ORDER BY f.position, f.id LIMIT 1) AS thumb_id`;

const PHOTO_COUNT = `(SELECT count(*) FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo')`;
const SORTS = {
  name: 'lower(i.name)', code: 'i.code', new: 'i.id DESC', old: 'i.id', updated: 'i.updated_at DESC',
  price: 'i.sale_price', price_desc: 'i.sale_price DESC', stock: 'i.stock', stock_desc: 'i.stock DESC', value: '(i.stock * i.cost_price) DESC',
  photos: `${PHOTO_COUNT}`, category: 'lower(c.name) NULLS LAST, lower(i.name)'
};

/** WHERE + ORDER BY for the item list from query parameters (every filter of the Items filter menu). */
const AI_MAX_PHOTOS = 6; // photos the AI reads in one go (the form keeps up to 10)
/** JPG, PNG or WebP from the first bytes, else null. */
function photoType(b) {
  if (b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'image/png';
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

function listFilter(bizId, q) {
  const where = ['i.business_id = $1']; const p = [bizId];
  const add = (sql, ...vals) => { let s2 = sql; for (const x of vals) { p.push(x); s2 = s2.replace('?', '$' + p.length); } where.push(s2); };
  const num = (x, field) => (x === undefined || x === '' ? null : v.num(x, { field, min: 0 }));
  if (q.q) {
    const t = '%' + String(q.q).trim().toLowerCase() + '%';
    p.push(t); const k = '$' + p.length;
    where.push(`(lower(i.name) LIKE ${k} OR lower(i.code) LIKE ${k} OR lower(i.legacy_code) LIKE ${k} OR lower(i.description) LIKE ${k} OR lower(i.serial_no) LIKE ${k} OR lower(i.country) LIKE ${k} OR lower(i.denomination) LIKE ${k} OR lower(i.year_series) LIKE ${k} OR lower(i.notes) LIKE ${k})`);
  }
  if (q.active === '1') where.push('i.active');
  if (q.active === '0') where.push('NOT i.active');
  if (q.shop === '0') where.push('NOT i.in_shop');
  if (q.shop === '1') where.push('i.in_shop');
  if (q.status === 'under_review') where.push("i.status = 'under_review'"); // AI Smart Listing drafts waiting for the seller's review
  // photos: 0 = none, 1 = exactly one, many = two or more, has = at least one
  if (q.photo === '0') where.push(`${PHOTO_COUNT} = 0`);
  if (q.photo === '1') where.push(`${PHOTO_COUNT} = 1`);
  if (q.photo === 'many') where.push(`${PHOTO_COUNT} >= 2`);
  if (q.photo === 'has') where.push(`${PHOTO_COUNT} >= 1`);
  // price: none = no sale price; or a range
  if (q.price === 'none') where.push('i.sale_price = 0');
  if (q.price === 'has') where.push('i.sale_price > 0');
  if (q.price === 'nocost') where.push('i.cost_price = 0');
  if (q.price === 'loss') where.push('i.sale_price > 0 AND i.sale_price < i.cost_price');
  const pmin = num(q.minPrice, 'Minimum price'); const pmax = num(q.maxPrice, 'Maximum price');
  if (pmin !== null) add('i.sale_price >= ?', pmin);
  if (pmax !== null) add('i.sale_price <= ?', pmax);
  // category / sub category ('none' = without one)
  if (q.category === 'none') where.push('i.category_id IS NULL');
  else if (q.category) add('i.category_id = ?', v.id(q.category, 'category'));
  if (q.subcategory === 'none') where.push('i.subcategory_id IS NULL');
  else if (q.subcategory) add('i.subcategory_id = ?', v.id(q.subcategory, 'sub category'));
  for (const [k, col] of [['region', 'region'], ['country', 'country'], ['grade', 'grade'], ['year', 'year_series'], ['unit', 'unit']]) {
    if (q[k] === 'none') where.push(`i.${col} = ''`);
    else if (q[k]) add(`lower(i.${col}) = lower(?)`, String(q[k]).slice(0, 80));
  }
  // place: one place and everything inside it ('none' = no place yet)
  if (q.place === 'none') where.push('i.place_id IS NULL');
  else if (q.place) add(`i.place_id IN (WITH RECURSIVE dn(id) AS (SELECT id FROM places WHERE business_id = $1 AND id = ? UNION ALL SELECT p.id FROM places p JOIN dn ON p.parent_id = dn.id) SELECT id FROM dn)`, v.id(q.place, 'place'));
  if (q.stock === 'low') where.push('i.stock <= i.min_stock AND i.min_stock > 0');
  if (q.stock === 'out') where.push('i.stock <= 0');
  if (q.stock === 'in') where.push('i.stock > 0');
  // date added (YYYY-MM-DD, both inclusive)
  if (q.from) add('i.created_at >= ?::date', v.date(q.from));
  if (q.to) add(`i.created_at < (?::date + interval '1 day')`, v.date(q.to));
  if (q.ids) add('i.id = ANY(?::bigint[])', String(q.ids).split(',').map((x) => v.id(x)).slice(0, 5000));
  return { where, p, order: SORTS[q.sort] || SORTS.name };
}

function itemInput(b, partial) {
  const o = {};
  if (!partial || b.name !== undefined) o.name = v.str(b.name, { field: 'Item name', max: 150, required: !b.denomination });
  if (!partial || b.categoryId !== undefined) o.category_id = v.optId(b.categoryId, 'category');
  if (!partial || b.subcategoryId !== undefined) o.subcategory_id = v.optId(b.subcategoryId, 'sub category');
  if (!partial || b.unit !== undefined) o.unit = v.str(b.unit, { field: 'Unit', max: 20, def: 'pcs' }) || 'pcs';
  if (!partial || b.description !== undefined) o.description = v.str(b.description, { field: 'Description', max: 2000 });
  if (!partial || b.costPrice !== undefined) o.cost_price = v.round2(v.num(b.costPrice, { field: 'Cost price', min: 0 }));
  if (!partial || b.salePrice !== undefined) o.sale_price = v.round2(v.num(b.salePrice, { field: 'Sale price', min: 0 }));
  if (!partial || b.discountPct !== undefined) o.discount_pct = v.round2(v.num(b.discountPct === '' || b.discountPct === null ? 0 : b.discountPct, { field: 'Offer %', min: 0, max: 90 }));
  if (!partial || b.minStock !== undefined) o.min_stock = v.round3(v.num(b.minStock, { field: 'Low-stock alert', min: 0 }));
  if (!partial || b.location !== undefined) o.location = v.str(b.location, { field: 'Location', max: 120 });
  if (!partial || b.notes !== undefined) o.notes = v.str(b.notes, { field: 'Notes', max: 2000 });
  if (!partial || b.active !== undefined) o.active = v.bool(b.active, true);
  if (!partial || b.inShop !== undefined) o.in_shop = v.bool(b.inShop, true);
  const lists = { region: numis.REGIONS, governor: numis.GOVERNORS, fancy_type: numis.FANCY, grade: numis.GRADES };
  for (const [k, src, max] of [['region', 'region', 40], ['country', 'country', 60], ['denomination', 'denomination', 60], ['year_series', 'yearSeries', 60],
    ['governor', 'governor', 60], ['serial_no', 'serialNo', 60], ['fancy_type', 'fancyType', 40], ['grade', 'grade', 30], ['image_ref', 'imageRef', 150]]) {
    if (!partial || b[src] !== undefined) o[k] = lists[k] ? numis.canon(lists[k], v.str(b[src], { field: k, max })) : v.str(b[src], { field: k, max });
  }
  catalogInput(b, partial, o);
  return o;
}

/* Phase 1 step 4: banknote and coin details. On a new product only the fields given are stored (the rest keep their defaults). */
const ITEM_TYPES = ['banknote', 'coin', 'set', 'other'];
const STATUSES = ['incoming', 'under_review', 'reserved', 'returned'];
const HIGHLIGHTS = ['star', 'error', 'fancy_serial', 'rare_signature', 'rare_variety', 'commemorative'];
const EXPERT = ['doubtful', 'sent', 'cleared'];
const CATALOG_TEXT = [['issuer', 'issuer', 120], ['printer', 'printer', 120], ['prefix', 'prefix', 20], ['inset_letter', 'insetLetter', 10],
  ['signatory_title', 'signatoryTitle', 80], ['ruler', 'ruler', 120], ['mint_mark', 'mintMark', 40], ['metal', 'metal', 60], ['variety', 'variety', 120],
  ['summary', 'summary', 600], ['expert_note', 'expertNote', 500],
  ['catalog_ref', 'catalogRef', 160], ['condition_note', 'conditionNote', 400], ['provenance', 'provenance', 400],
  ['seo_title', 'seoTitle', 70], ['seo_description', 'seoDescription', 170], ['alt_text', 'altText', 150]];
const oneOf = (x, list, field) => {
  const s = String(x == null ? '' : x).trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (s && !list.includes(s)) throw bad(`${field}: choose one of ${list.join(', ')}.`);
  return s;
};
const optNum = (x, field, max) => (x === '' || x === null || x === undefined ? null : v.round3(v.num(x, { field, min: 0, max })));
function catalogInput(b, partial, o) {
  for (const [k, src, max] of CATALOG_TEXT) if (b[src] !== undefined) o[k] = v.str(b[src], { field: k.replace(/_/g, ' '), max });
  if (b.itemType !== undefined) o.item_type = oneOf(b.itemType, ITEM_TYPES, 'Type');
  for (const [k, src] of [['genuine', 'genuine'], ['one_of_a_kind', 'oneOfAKind'], ['offers_ok', 'offersOk']]) if (b[src] !== undefined) o[k] = v.bool(b[src], false);
  if (b.status !== undefined) o.status = oneOf(b.status, STATUSES, 'Status') || null;
  if (b.expertFlag !== undefined) o.expert_flag = oneOf(b.expertFlag, EXPERT, 'Expert check');
  if (b.weightG !== undefined) o.weight_g = optNum(b.weightG, 'Weight (g)', 100000);
  if (b.diameterMm !== undefined) o.diameter_mm = optNum(b.diameterMm, 'Diameter (mm)', 10000);
  if (b.highlights !== undefined) {
    const arr = Array.isArray(b.highlights) ? b.highlights : String(b.highlights || '').split(',');
    o.highlights = [...new Set(arr.map((x) => oneOf(x, HIGHLIGHTS, 'Highlight')).filter(Boolean))];
  }
  // Phase 2 step 1: inventory
  if (b.placeId !== undefined) o.place_id = v.optId(b.placeId, 'place');
  if (b.hsn !== undefined) o.hsn = v.str(b.hsn, { field: 'HSN code', max: 12 });
  if (b.acquiredFrom !== undefined) o.acquired_from = v.str(b.acquiredFrom, { field: 'Acquired from', max: 150 });
  if (b.acquiredOn !== undefined) o.acquired_on = b.acquiredOn ? v.date(b.acquiredOn, { field: 'Acquired on' }) : null;
  if (b.consignorPartyId !== undefined) o.consignor_party_id = v.optId(b.consignorPartyId, 'consignor');
  if (b.consignTerms !== undefined) o.consign_terms = v.str(b.consignTerms, { field: 'Consignment terms', max: 500 });
  if (b.quantityItem !== undefined) o.quantity_item = v.bool(b.quantityItem, false);
  // list price (MRP) shown struck through on the shop; empty = none. Gift: shows in "Gifts for your well-wishers"
  if (b.mrp !== undefined) o.mrp = b.mrp === '' || b.mrp === null ? null : v.round2(v.num(b.mrp, { field: 'MRP (list price)', min: 0 }));
  if (b.gift !== undefined) o.gift = v.bool(b.gift, false);
  // search tags: short words, at most 15 (shop search and agents; never shown as claims)
  if (b.tags !== undefined) {
    const arr = Array.isArray(b.tags) ? b.tags : String(b.tags || '').split(',');
    o.tags = [...new Set(arr.map((x) => String(x || '').replace(/[\u0000-\u001F<>]/g, '').trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 15);
  }
  return o;
}
/** The place and the consignor must belong to this business. */
async function checkRefs(c, bizId, o) {
  if (o.place_id && !await c.one('SELECT 1 FROM places WHERE business_id = $1 AND id = $2', [bizId, o.place_id])) throw bad('Unknown place.');
  if (o.consignor_party_id && !await c.one('SELECT 1 FROM parties WHERE business_id = $1 AND id = $2', [bizId, o.consignor_party_id])) throw bad('Unknown consignor.');
}
const CATALOG_COLS = ['catalog_ref', 'condition_note', 'provenance', 'genuine', 'one_of_a_kind', 'offers_ok', 'item_type', 'status', 'issuer', 'printer', 'prefix', 'inset_letter', 'signatory_title', 'ruler', 'mint_mark', 'metal', 'variety',
  'weight_g', 'diameter_mm', 'highlights', 'summary', 'expert_flag', 'expert_note',
  'place_id', 'acquired_from', 'acquired_on', 'consignor_party_id', 'consign_terms', 'quantity_item', 'hsn', 'mrp', 'gift',
  'seo_title', 'seo_description', 'alt_text', 'tags'];
/** banknote / coin / set / other from the category name, when it is one of those. */
const typeFromCategory = (name) => { const t = String(name || '').trim().toLowerCase(); return ITEM_TYPES.includes(t) ? t : ''; };

/** Checks category + sub category of an item input (o) and keeps them consistent. cur = the item as it is now (for edits). */
async function checkCategories(c, bizId, o, cur) {
  if (o.category_id) {
    const cat = await c.one('SELECT id, parent_id FROM categories WHERE id = $1 AND business_id = $2', [o.category_id, bizId]);
    if (!cat) throw bad('Unknown category.');
    if (cat.parent_id) { // a sub category was given as the category: use its parent
      if (o.subcategory_id === undefined || o.subcategory_id === null) o.subcategory_id = cat.id;
      o.category_id = Number(cat.parent_id);
    }
  }
  if (o.subcategory_id) {
    const sub = await c.one('SELECT id, parent_id FROM categories WHERE id = $1 AND business_id = $2', [o.subcategory_id, bizId]);
    if (!sub || !sub.parent_id) throw bad('Unknown sub category.');
    const catId = o.category_id !== undefined ? o.category_id : (cur ? cur.category_id : null);
    if (catId && Number(catId) !== Number(sub.parent_id)) throw bad('This sub category belongs to another category.');
    if (!catId) o.category_id = Number(sub.parent_id);
  } else if (o.category_id !== undefined && o.subcategory_id === undefined && cur && cur.subcategory_id) {
    // category changed: drop a sub category of the old category
    const sub = await c.one('SELECT parent_id FROM categories WHERE id = $1', [cur.subcategory_id]);
    if (!sub || Number(sub.parent_id) !== Number(o.category_id)) o.subcategory_id = null;
  }
}

/** Next free code: PREFIX-000001 by category + region (template rule), else ITM-0001. */
async function newCode(c, bizId, categoryName, region, prefixes) {
  const prefix = (prefixes && prefixes[`${numis.canon(numis.CATEGORIES, categoryName)}|${numis.canon(numis.REGIONS, region)}`]) || numis.prefixFor(categoryName, region);
  for (let i = 0; i < 1000; i++) {
    const code = prefix ? `${prefix}-${String(await nextNumber(c, bizId, 'code:' + prefix)).padStart(6, '0')}` : 'ITM-' + String(await nextNumber(c, bizId, 'item')).padStart(4, '0');
    if (!await c.one('SELECT 1 FROM items WHERE business_id = $1 AND lower(code) = lower($2)', [bizId, code]) && !await itemids.isRetired(c, bizId, code)) return code;
  }
  throw conflict('Could not make a new item code.');
}

async function createItem(c, bizId, userId, b, opts = {}) {
  await require('../services/plans').checkLimit(c, bizId, 1);
  const o = itemInput(b, false);
  await checkCategories(c, bizId, o, null);
  await checkRefs(c, bizId, o);
  const catName = o.category_id ? ((await c.one('SELECT name FROM categories WHERE id = $1', [o.category_id])) || {}).name : '';
  if (!o.name) o.name = numis.autoName({ ...o, category: catName });
  if (!o.name) throw bad('Item name is required.');
  if (!o.item_type) o.item_type = typeFromCategory(catName);
  let code = v.str(b.code, { field: 'Item code', max: 40 });
  if (!code) code = await newCode(c, bizId, catName, o.region, opts.prefixes);
  if (await c.one('SELECT 1 FROM items WHERE business_id = $1 AND lower(code) = lower($2)', [bizId, code])) throw conflict(`Item code "${code}" is already used.`);
  await itemids.assertUsable(c, bizId, code);
  const opening = v.round3(v.num(b.openingStock, { field: 'Opening stock', min: 0 }));
  if (opts.clientKey) o.client_key = opts.clientKey;
  // opening with more than one (or a part) means it is counted by quantity
  if (o.quantity_item === undefined && (opening > 1 || opening !== Math.trunc(opening))) o.quantity_item = true;
  const extra = [...CATALOG_COLS.filter((k) => o[k] !== undefined), ...(opts.clientKey ? ['client_key'] : [])];
  const item = await c.one(`INSERT INTO items(business_id, code, name, category_id, unit, description, cost_price, sale_price, stock, min_stock, location, notes,
      active, in_shop, region, country, denomination, year_series, governor, serial_no, fancy_type, grade, image_ref, subcategory_id, discount_pct${extra.map((k) => ', ' + k).join('')})
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25${extra.map((k, n) => `,$${26 + n}`).join('')}) RETURNING id`,
  [bizId, code, o.name, o.category_id, o.unit, o.description, o.cost_price, o.sale_price, opening, o.min_stock, o.location, o.notes,
    o.active, o.in_shop, o.region, o.country, o.denomination, o.year_series, o.governor, o.serial_no, o.fancy_type, o.grade, o.image_ref, o.subcategory_id, o.discount_pct,
    ...extra.map((k) => o[k])]);
  if (opening) await c.q(`INSERT INTO stock_adjustments(business_id, item_id, qty, reason, date, created_by) VALUES ($1,$2,$3,'Opening stock', CURRENT_DATE, $4)`, [bizId, item.id, opening, userId]);
  return item.id;
}

async function getItem(bizId, id) {
  const it = await db.one(`SELECT ${ITEM_COLS} FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE i.business_id = $1 AND i.id = $2`, [bizId, id]);
  if (!it) throw notFound('Item not found.');
  return it;
}

module.exports = function itemRoutes(cfg = {}) {
  const r = express.Router();

  /** QR labels as a PDF: { ids: [...], layout: 'a4-65' | 'roll-50', skip: labels already used on the sheet, copies }. */
  r.post('/labels', requireBiz('staff'), h(async (req, res) => {
    const b = req.body || {};
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map((x) => v.id(x, 'item')))];
    if (!ids.length) throw bad('Choose the products to print labels for.');
    if (ids.length > 2000) throw bad('At most 2,000 products at a time.');
    const layout = v.oneOf(b.layout || 'a4-65', Object.keys(labels.LAYOUTS), { field: 'Label size' });
    const skip = v.num(b.skip ?? 0, { field: 'Labels already used', min: 0, max: 64, int: true });
    const copies = v.num(b.copies ?? 1, { field: 'Copies', min: 1, max: 20, int: true });
    const rows = await db.many('SELECT id, code, name, qr_token FROM items WHERE business_id = $1 AND id = ANY($2::bigint[])', [req.biz.id, ids]);
    if (rows.length !== ids.length) throw bad('Some of these products no longer exist. Reload the list and try again.');
    const order = new Map(ids.map((id, k) => [id, k]));
    rows.sort((x, y) => order.get(Number(x.id)) - order.get(Number(y.id)));
    const url = String(cfg.publicUrl || '').replace(/\/+$/, '');
    const buf = await labels.labelsPdf(rows, { layout, skip, copies, url, title: `Labels – ${req.biz.name}` });
    await activity.log(req, 'item.labels', `${rows.length} products`, `${layout} × ${copies}`);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="labels-${rows.length}.pdf"`);
    res.end(buf);
  }));
  r.get('/labels/layouts', requireBiz('staff'), h(() => Object.entries(labels.LAYOUTS).map(([id, l]) => ({ id, label: l.label, perPage: l.cols * l.rows }))));

  // AI read of a product + review queue (Phase 1 step 5). Reading: staff and up. Deciding: catalog editor, manager, owner.
  r.get('/ai-review', requireBiz('manager'), h((req) => require('../services/airead').queue(req.biz.id)));
  r.post('/ai-proposals/:pid', requireBiz('manager'), h(async (req) => {
    const out = await require('../services/airead').decide(req.biz.id, v.id(req.params.pid), req.user.id, String(req.body.action || ''), req.body.value);
    await activity.log(req, 'item.ai_' + out.status, `proposal ${req.params.pid}`, '');
    return out;
  }));
  r.post('/:id/ai-read', require('../middleware').requireAi, requireBiz('staff'), h(async (req) => {
    require('../middleware').limit(req, 'ai-read:' + req.biz.id, 120, 60 * 60e3, 'Too many AI requests. Please wait a while.');
    const agent = require('../services/agent');
    try {
      const out = await agent.withDeadline(90_000, () => require('../services/airead').readItem(req.biz.id, v.id(req.params.id), req.user.id), who(req));
      await activity.log(req, 'item.ai_read', `item ${req.params.id}`, `${out.proposals} suggestions · ${out.by}`);
      return out;
    } catch (e) {
      if (e.status) throw e;
      throw bad(e.transient ? e.message + ' – the AI is slow or busy right now, please try again in a minute.' : e.message, { transient: !!e.transient });
    }
  }));
  // Whole-stock scan (Phase 1 step 6)
  r.get('/ai-scan', requireBiz('manager'), h((req) => require('../services/aibatch').list(req.biz.id)));
  r.post('/ai-scan/estimate', requireBiz('manager'), h((req) => require('../services/aibatch').estimate(req.biz.id, req.body.scope || {})));
  r.post('/ai-scan', require('../middleware').requireAi, requireBiz('manager'), h(async (req) => {
    const out = await require('../services/aibatch').create(req.biz.id, req.user.id, req.body.scope || {});
    await activity.log(req, 'item.ai_scan', `scan ${out.id}`, `${out.total} products`);
    return out;
  }));
  r.post('/ai-scan/:bid/:action', requireBiz('manager'), h(async (req) => {
    const out = await require('../services/aibatch').control(req.biz.id, v.id(req.params.bid), req.params.action);
    await activity.log(req, 'item.ai_scan_' + req.params.action, `scan ${req.params.bid}`, '');
    return out;
  }));
  r.get('/:id/ai-review', requireBiz('viewer'), h((req) => require('../services/airead').review(req.biz.id, v.id(req.params.id))));
  r.post('/:id/ai-accept-high', requireBiz('manager'), h(async (req) => {
    const out = await require('../services/airead').acceptHigh(req.biz.id, v.id(req.params.id), req.user.id);
    await activity.log(req, 'item.ai_accept_high', `item ${req.params.id}`, `${out.accepted} accepted`);
    return out;
  }));

  // "Change item IDs to the new format": preview, run (owner, confirm it's you), undo
  r.get('/re-id/preview', requireBiz('owner'), h(async (req) => {
    const p = await itemids.plan(db, req.biz.id);
    return { ...p, changes: p.changes.slice(0, 2000), total: p.changes.length };
  }));
  r.get('/re-id/runs', requireBiz('owner'), h((req) => itemids.runs(db, req.biz.id)));
  r.post('/re-id/run', requireBiz('owner'), requireStepUp, h(async (req) => {
    const out = await db.tx((c) => itemids.run(c, req.biz.id, req.user.id, v.str(req.body.hash, { field: 'Preview', max: 64, required: true })));
    await activity.log(req, 'item.re_id', `run ${out.runId}`, `${out.changed} changed`);
    return out;
  }));
  r.post('/re-id/:runId/undo', requireBiz('owner'), requireStepUp, h(async (req) => {
    const out = await db.tx((c) => itemids.undo(c, req.biz.id, v.id(req.params.runId), req.user.id));
    await activity.log(req, 'item.re_id_undo', `run ${req.params.runId}`, `${out.restored} restored`);
    return out;
  }));

  // sale-price history: every change of the listed price, and the price of each sale
  r.get('/:id/prices', requireBiz('viewer'), h(async (req) => {
    const id = v.id(req.params.id);
    const vers = await db.many(`SELECT v.at, v.source, (v.data->>'sale_price')::numeric AS price, u.name AS by FROM item_versions v LEFT JOIN users u ON u.id = v.user_id
      WHERE v.business_id = $1 AND v.item_id = $2 ORDER BY v.version`, [req.biz.id, id]);
    if (!vers.length) throw notFound('Product not found.');
    const changes = [];
    let last = null;
    for (const x of vers) {
      const p = x.price === null ? null : Number(x.price);
      if (p !== last) changes.push({ at: x.at, price: p, from: last, source: x.source, by: x.by });
      last = p;
    }
    const sales = await db.many(`SELECT t.id AS txn_id, t.number, t.date, t.party_name, l.qty, l.rate FROM txn_lines l JOIN txns t ON t.id = l.txn_id
      WHERE t.business_id = $1 AND t.type = 'sale' AND l.item_id = $2 ORDER BY t.date DESC, t.id DESC LIMIT 200`, [req.biz.id, id]);
    return { changes, sales };
  }));

  // provenance PDF: internal (all details, cost, source) or for the buyer (no cost, supplier, consignor or place)
  r.get('/:id/provenance', requireBiz('viewer'), h(async (req, res) => {
    const id = v.id(req.params.id);
    const version = req.query.version === 'buyer' ? 'buyer' : 'internal';
    if (version === 'internal' && !require('../lib/roles').seesCost(req.role)) throw forbidden('Your role can only make the buyer version.');
    const s = await settings.all();
    const buf = await require('../services/provenance').provenancePdf({ biz: req.biz, bizId: req.biz.id, itemId: id, version,
      brand: s.branding.appName, logoPath: await require('../services/branding').brandPath('icon-192.png'), primary: s.theme.primary });
    if (!buf) throw notFound('Product not found.');
    const code = (await db.one('SELECT code FROM items WHERE id = $1', [id])).code;
    await activity.log(req, 'item.provenance', code, version);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${String(code).replace(/[^A-Za-z0-9_-]+/g, '_')}-provenance${version === 'buyer' ? '' : '-internal'}.pdf"`);
    res.end(buf);
  }));

  // history of a product record: every saved version with who, when, how (staff / import / AI) and what changed
  r.get('/:id/versions', requireBiz('viewer'), h(async (req) => {
    const id = v.id(req.params.id);
    const rows = await db.many(`SELECT v.version, v.source, v.at, v.data, u.name AS by_name FROM item_versions v LEFT JOIN users u ON u.id = v.user_id
      WHERE v.business_id = $1 AND v.item_id = $2 ORDER BY v.version`, [req.biz.id, id]);
    if (!rows.length) throw notFound('No history for this product.');
    const hide = new Set(['id', 'business_id', ...(require('../lib/roles').seesCost(req.role) ? [] : ['cost_price'])]);
    const out = rows.map((r, n) => {
      if (!n) return { version: r.version, source: r.source, at: r.at, by: r.by_name || '', changes: null };
      const a = rows[n - 1].data; const b = r.data;
      const changes = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !hide.has(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]))
        .map((k) => ({ field: k, from: a[k] === undefined ? null : a[k], to: b[k] === undefined ? null : b[k] }));
      return { version: r.version, source: r.source, at: r.at, by: r.by_name || '', changes };
    });
    return out.reverse();
  }));

  r.get('/', requireBiz('viewer'), h(async (req) => {
    const { where, p, order } = listFilter(req.biz.id, req.query);
    if (req.query.alert) {
      if (!alerts.KINDS.includes(req.query.alert)) throw bad('Unknown alert.');
      where.push(alerts.where(req.query.alert, await alerts.bizRow(req.biz.id)));
    }
    return db.many(`SELECT ${ITEM_COLS} FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE ${where.join(' AND ')} ORDER BY ${order}, i.id LIMIT ${Math.max(1, Math.min(Number(req.query.limit) || 5000, 5000))}`, p);
  }));

  // inventory CSV: every field, with the filters of the Items list (cost and supplier only for roles that see cost)
  r.get('/export.csv', requireBiz('viewer'), h(async (req, res) => {
    const { where, p, order } = listFilter(req.biz.id, req.query);
    if (req.query.alert && alerts.KINDS.includes(req.query.alert)) where.push(alerts.where(req.query.alert, await alerts.bizRow(req.biz.id)));
    const cost = require('../lib/roles').seesCost(req.role);
    const rows = await db.many(`SELECT i.*, c.name AS category, (SELECT sc.name FROM categories sc WHERE sc.id = i.subcategory_id) AS subcategory,
        place_path(i.place_id) AS place_path, pa.name AS consignor
      FROM items i LEFT JOIN categories c ON c.id = i.category_id LEFT JOIN parties pa ON pa.id = i.consignor_party_id
      WHERE ${where.join(' AND ')} ORDER BY ${order}, i.id`, p);
    const cols = [['code', 'item_id'], ['legacy_code', 'old_id'], ['name', 'name'], ['item_type', 'item_type'], ['category', 'category'], ['subcategory', 'sub_category'],
      ['region', 'region'], ['country', 'country'], ['issuer', 'issuer'], ['denomination', 'denomination'], ['year_series', 'year_or_series'], ['governor', 'governor'],
      ['signatory_title', 'signatory_title'], ['printer', 'printer'], ['prefix', 'prefix'], ['inset_letter', 'inset_letter'], ['serial_no', 'serial_no'],
      ['fancy_type', 'fancy_type'], ['ruler', 'ruler'], ['mint_mark', 'mint_mark'], ['metal', 'metal'], ['variety', 'variety'], ['weight_g', 'weight_g'],
      ['diameter_mm', 'diameter_mm'], ['grade', 'grade'], ['highlights', 'highlights'], ['summary', 'summary'], ['description', 'description'],
      ['stock', 'qty'], ['unit', 'unit'], ['min_stock', 'min_stock'], ...(cost ? [['cost_price', 'cost_price']] : []), ['sale_price', 'selling_price'], ['discount_pct', 'offer_pct'],
      ['place_path', 'place_path'], ['location', 'location'], ['quantity_item', 'quantity_item'], ['active', 'active'], ['in_shop', 'in_shop'], ['status', 'status'],
      ['expert_flag', 'expert_check'], ...(cost ? [['acquired_from', 'acquired_from'], ['acquired_on', 'acquired_on'], ['consignor', 'consigned_by'], ['consign_terms', 'consign_terms']] : []),
      ['listed_on', 'listed_on'], ['created_at', 'added_on'], ['notes', 'notes']];
    const cell = (x) => (x === null || x === undefined ? '' : x instanceof Date ? x.toISOString().slice(0, 10) : Array.isArray(x) ? x.join('; ') : typeof x === 'boolean' ? (x ? 'yes' : 'no') : x);
    await activity.log(req, 'items.export_csv', '', `${rows.length} rows`);
    require('../lib/csv').send(res, 'inventory.csv', cols.map((c) => c[1]), rows.map((x) => cols.map(([k]) => cell(x[k]))));
  }));

  // inventory alerts: counts and settings (Phase 2 step 7)
  r.get('/alerts', requireBiz('viewer'), h((req) => alerts.counts(req.biz.id)));
  r.put('/alerts', requireBiz('manager'), h(async (req) => {
    const b = req.body || {};
    const ageing = v.num(b.ageingDays, { field: 'Ageing (days)', min: 1, max: 3650, int: true, required: true });
    const unlisted = v.num(b.unlistedDays, { field: 'Unlisted (days)', min: 1, max: 365, int: true, required: true });
    await db.q('UPDATE businesses SET alert_ageing_days = $2, alert_unlisted_days = $3, alert_daily = $4 WHERE id = $1', [req.biz.id, ageing, unlisted, v.bool(b.daily, true)]);
    await activity.log(req, 'alerts.settings', '', `${ageing}/${unlisted}`);
    return alerts.counts(req.biz.id);
  }));

  // values for the filter menu: what exists in this business
  r.get('/facets', requireBiz('viewer'), h(async (req) => {
    const B = req.biz.id;
    const distinct = (col) => db.many(`SELECT ${col} AS v, count(*)::int AS n FROM items WHERE business_id = $1 AND ${col} <> '' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 200`, [B]);
    const [regions, countries, grades, years, units, stats] = await Promise.all([
      distinct('region'), distinct('country'), distinct('grade'), distinct('year_series'), distinct('unit'),
      db.one(`SELECT count(*)::int AS total, COALESCE(min(sale_price) FILTER (WHERE sale_price > 0), 0) AS min_price, COALESCE(max(sale_price), 0) AS max_price,
          count(*) FILTER (WHERE sale_price = 0)::int AS no_price, count(*) FILTER (WHERE category_id IS NULL)::int AS no_category,
          min(created_at)::date AS first_added FROM items WHERE business_id = $1`, [B])
    ]);
    const photos = await db.one(`SELECT count(*) FILTER (WHERE n = 0)::int AS none, count(*) FILTER (WHERE n = 1)::int AS one, count(*) FILTER (WHERE n >= 2)::int AS many
      FROM (SELECT (SELECT count(*) FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo') AS n FROM items i WHERE i.business_id = $1) x`, [B]);
    return { regions, countries, grades, years, units, photos, ...stats, min_price: Number(stats.min_price), max_price: Number(stats.max_price) };
  }));

  r.get('/meta', requireBiz('viewer'), h(() => numis.meta()));

  // AI Smart Listing: price suggestion from similar items (your sales, your listings, other 369numis sellers) – never invented
  // the AI Smart Listing settings the product form needs (watermark, photo limit, which AI steps are on)
  r.get('/ai-listing-config', requireBiz('staff'), h(async () => { const settings = require('../services/settings'); return settings.listingView(await settings.get('aiListing')); }));

  r.get('/price-suggest', requireBiz('staff'), h(async (req) => {
    const settings = require('../services/settings');
    if (!settings.listingView(await settings.get('aiListing')).pricing) return { count: 0, sources: [], off: true, note: 'Price suggestions are turned off by the admin.' };
    return require('../services/smartlisting').priceSuggest(req.biz.id, req.query);
  }));

  // AI Smart Listing: is this item already in stock? (same serial, or same denomination + year)
  r.get('/dup-check', requireBiz('staff'), h(async (req) => require('../services/smartlisting').dupCheck(req.biz.id, req.query)));

  r.get('/:id', requireBiz('viewer'), h(async (req) => {
    const id = v.id(req.params.id);
    const item = await getItem(req.biz.id, id);
    const [photos, ledger] = await Promise.all([
      files.filesFor(req.biz.id, 'item', id),
      db.many(`SELECT * FROM (
          SELECT t.date, t.type AS kind, t.id AS ref_id, t.number AS ref, t.party_name AS party, l.qty * CASE WHEN t.type = 'sale' THEN -1 ELSE 1 END AS qty, l.rate, t.created_at
            FROM txn_lines l JOIN txns t ON t.id = l.txn_id WHERE l.item_id = $1 AND t.business_id = $2
          UNION ALL
          SELECT a.date, 'adjust', a.id, '', a.reason, a.qty, NULL, a.created_at FROM stock_adjustments a WHERE a.item_id = $1 AND a.business_id = $2
        ) x ORDER BY date DESC, created_at DESC LIMIT 200`, [id, req.biz.id])
    ]);
    const used = await db.one('SELECT count(DISTINCT l.txn_id)::int AS n FROM txn_lines l JOIN txns t ON t.id = l.txn_id WHERE l.item_id = $1 AND t.business_id = $2', [id, req.biz.id]);
    return { ...item, files: photos, ledger, used_in_bills: used.n };
  }));

  // AI check of the item being edited (the form's current values, nothing is saved): description + details that do not fit
  r.post('/ai-check', require('../middleware').requireAi, requireBiz('staff'), h(async (req) => {
    require('../middleware').limit(req, 'ai-check:' + req.biz.id, 120, 60 * 60e3, 'Too many AI requests. Please wait a while.');
    const b = req.body || {};
    const s = (x, n = 300) => String(x == null ? '' : x).slice(0, n);
    const catName = async (id) => (id ? ((await db.one('SELECT name FROM categories WHERE business_id = $1 AND id = $2', [req.biz.id, Number(id) || 0])) || {}).name || '' : '');
    const item = {
      name: s(b.name), code: s(b.code, 40), category: await catName(b.categoryId), subcategory: await catName(b.subcategoryId),
      denomination: s(b.denomination), country: s(b.country), year_series: s(b.yearSeries), grade: s(b.grade), fancy_type: s(b.fancyType),
      serial_no: s(b.serialNo), governor: s(b.governor), sale_price: Number(b.salePrice) || 0, stock: 1, notes: s(b.notes, 500), description: s(b.description, 4000)
    };
    if (!item.name && !item.description) throw bad('Write the item name (or a description) first.');
    const agent = require('../services/agent');
    const biz = await db.one('SELECT * FROM businesses WHERE id = $1', [req.biz.id]);
    try { return await agent.withDeadline(80_000, () => agent.checkOneItem(biz, item), who(req)); } catch (e) {
      throw bad(e.transient ? e.message + ' – the AI is slow or busy right now, please try again in a minute.' : e.message, { transient: !!e.transient });
    }
  }));

  // 369numis AI Smart Listing: the details of a product from its photos (small JPEGs, base64). Settings: Admin → AI Smart Listing.
  // { images: [{ mime, image, role }] } (or one { mime, image }); optional regenerate: 'title' | 'description' | 'keywords' | 'seo' with context
  r.post('/ai-listing', require('../middleware').requireAi, requireBiz('staff'), h(async (req) => {
    const { limit } = require('../middleware');
    const settings = require('../services/settings');
    const smart = require('../services/smartlisting');
    const conf = settings.listingView(await settings.get('aiListing'));
    if (!conf.recognition) throw bad('AI recognition is turned off by the admin (Admin → AI Smart Listing). Fill in the details yourself.');
    limit(req, 'ai-listing:' + req.biz.id, 60, 60 * 60e3, 'Too many AI requests. Please wait a while.');
    // one photo ({ mime, image }) or a gallery ({ images: [{ mime, image, role }] }, up to 6: front, back, details)
    const list = Array.isArray(req.body.images) ? req.body.images : [{ mime: req.body.mime, image: req.body.image }];
    if (!list.length) throw bad('Add at least one photo.');
    const most = Math.min(AI_MAX_PHOTOS, conf.aiPhotos);
    if (list.length > most) throw bad(`The AI reads up to ${most} photos at a time.`);
    const images = list.map((x, n) => {
      const mime = String((x && x.mime) || 'image/jpeg');
      const base64 = String((x && x.image) || '').replace(/^data:[^,]*,/, '');
      const which = list.length > 1 ? `Photo ${n + 1}: ` : '';
      if (!/^image\/(jpeg|png|webp)$/.test(mime)) throw bad(which + 'Use a JPG, PNG or WebP photo.');
      if (base64.length < 2000 || base64.length > 1_800_000 || !/^[A-Za-z0-9+/=]+$/.test(base64)) throw bad(which + 'The photo could not be read. Try another one.');
      // what the file really is, not what it says it is (an SVG, script or other file named .jpg is refused)
      if (photoType(Buffer.from(base64.slice(0, 24), 'base64')) !== mime) throw bad(which + 'This is not a JPG, PNG or WebP photo.');
      const role = ['front', 'back', 'detail'].includes(x && x.role) ? x.role : '';
      return { mime, base64, role };
    });
    if (images.reduce((t, x) => t + x.base64.length, 0) > 7_000_000) throw bad('The photos are too large together. Try fewer photos.');
    const regen = smart.REGEN_KEYS.includes(req.body.regenerate) ? req.body.regenerate : '';
    const context = regen && req.body.context && typeof req.body.context === 'object' ? Object.fromEntries(Object.entries(req.body.context).slice(0, 30).map(([k, val]) => [String(k).slice(0, 30), String(val == null ? '' : val).slice(0, 300)])) : {};
    const rows = await db.many('SELECT id, name, parent_id FROM categories WHERE business_id = $1 ORDER BY name', [req.biz.id]);
    let tops = rows.filter((c) => !c.parent_id).map((c) => ({ id: c.id, name: c.name })); // sub categories are not used any more
    if (conf.categories.length) tops = tops.filter((c) => conf.categories.some((x) => x.toLowerCase() === c.name.toLowerCase()));
    const ck = smart.keyOf(images, JSON.stringify({ b: req.biz.id, c: tops.map((x) => x.id), t: conf.template, th: conf.threshold }));
    const hit = !regen && smart.cached(ck);
    let out;
    if (hit) out = hit;
    else {
      limit(req, 'ai-listing-day:' + req.user.id, conf.perUserDaily, 24 * 60 * 60e3, `You have used today's ${conf.perUserDaily} AI Smart Listing readings. Try again tomorrow, or ask the admin to raise the limit.`);
      try {
        const agent = require('../services/agent');
        // inside the website's 2-minute limit, so a slow AI gives a clear message instead of a broken page
        out = await agent.withDeadline(80_000, () => agent.analyzeItemPhoto(images.length === 1 ? images[0] : images,
          { categories: tops, regions: numis.REGIONS, grades: numis.GRADES, governors: numis.GOVERNORS.filter((g) => !/^Other/.test(g)) },
          { regenerate: regen ? agent.REGEN[regen] : null, context }), who(req));
      } catch (e) { throw bad(e.transient ? e.message + ' – the AI is slow or busy right now, please try again in a minute.' : e.message, { transient: !!e.transient }); }
      if (!regen) smart.remember(ck, out);
    }
    const built = smart.build(out.fields, { conf, tops, roles: images.map((x) => x.role) });
    if (!hit) await activity.log(req, regen ? 'item.ai_regenerate' : 'item.ai_listing', built.fields.name || out.fields.name, out.by + (regen ? ` (${regen})` : ''), null);
    if (regen) {
      const want = { title: ['name', 'seoTitle'], description: ['description', 'summary'], keywords: ['tags'], seo: ['seoTitle', 'seoDescription', 'altText'] }[regen];
      return { by: out.by, regenerate: regen, fields: Object.fromEntries(want.filter((k) => built.fields[k] !== undefined).map((k) => [k, built.fields[k]])) };
    }
    return { by: out.by, photos: images.length, cached: !!hit, ...built };
  }));

  // AI Smart Listing photo studio: "AI enhance" for a photo that is not saved yet (a copy is returned; the original stays on the phone untouched)
  r.post('/ai-enhance-photo', require('../middleware').requireAi, requireBiz('staff'), h(async (req) => {
    const settings = require('../services/settings');
    if (!settings.listingView(await settings.get('aiListing')).enhancement) throw bad('AI enhancement is turned off by the admin.');
    require('../middleware').limit(req, 'ai-hd:' + req.biz.id, 60, 60 * 60e3, 'Too many AI requests. Please wait a while.');
    const mime = String(req.body.mime || 'image/jpeg');
    const base64 = String(req.body.image || '').replace(/^data:[^,]*,/, '');
    if (!/^image\/(jpeg|png|webp)$/.test(mime) || base64.length < 2000 || base64.length > 4_000_000 || !/^[A-Za-z0-9+/=]+$/.test(base64)) throw bad('The photo could not be read. Try another one.');
    if (photoType(Buffer.from(base64.slice(0, 24), 'base64')) !== mime) throw bad('This is not a JPG, PNG or WebP photo.');
    const agent = require('../services/agent');
    let out;
    try { out = await agent.withDeadline(100_000, () => agent.enhancePhotoAI({ mime, base64 }), who(req)); } catch (e) { throw bad(e.message, { transient: !!e.transient }); }
    const got = photoType(out.buf.slice(0, 24));
    if (!got) throw bad('The AI did not return a picture. Try again.');
    await activity.log(req, 'item.ai_enhance_photo', '', out.by, null);
    return { mime: got, image: out.buf.toString('base64'), by: out.by };
  }));

  r.post('/', requireBiz('staff'), h(async (req) => {
    // offline drafts from the Android app send a clientKey: a retry returns the product made the first time
    const key = String((req.body && req.body.clientKey) || '').replace(/[^\w-]/g, '').slice(0, 64);
    if (key) {
      const again = await db.one('SELECT id FROM items WHERE business_id = $1 AND client_key = $2', [req.biz.id, key]);
      if (again) return { ...(await getItem(req.biz.id, again.id)), again: true };
    }
    if (Number(req.body && req.body.discountPct) > 0) {
      const why = offers.limitProblem(req.biz, { salePrice: req.body.salePrice, cost: req.body.costPrice, pct: Number(req.body.discountPct) });
      if (why) throw new AppError(400, 'OFFER_LIMIT', why);
    }
    let id;
    try {
      id = await db.tx((c) => createItem(c, req.biz.id, req.user.id, req.body, { clientKey: key || null }));
    } catch (e) {
      // two retries at the same moment: the second one loses the unique key race – give it the first one's product
      if (key && e.code === '23505' && /client_key/.test(e.constraint || e.message)) {
        const again = await db.one('SELECT id FROM items WHERE business_id = $1 AND client_key = $2', [req.biz.id, key]);
        if (again) return { ...(await getItem(req.biz.id, again.id)), again: true };
      }
      throw e;
    }
    await activity.log(req, 'item.create', String(id), req.body.name);
    return getItem(req.biz.id, id);
  }));

  // a partner's pick for the home page ("Partner picks"): limited by the plan's featured slots
  r.put('/:id/featured', requireBiz('manager'), h(async (req) => {
    const id = v.id(req.params.id);
    const on = v.bool((req.body || {}).featured);
    await db.tx(async (c) => {
      const it = await c.one('SELECT featured FROM items WHERE business_id = $1 AND id = $2 FOR UPDATE', [req.biz.id, id]);
      if (!it) throw notFound();
      if (on && !it.featured) await require('../services/plans').checkFeatured(c, req.biz.id);
      await c.q('UPDATE items SET featured = $3 WHERE business_id = $1 AND id = $2', [req.biz.id, id, on]);
    });
    await activity.log(req, on ? 'item.feature' : 'item.unfeature', String(id), '');
    return getItem(req.biz.id, id);
  }));

  r.put('/:id', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    const cur = await getItem(req.biz.id, id);
    const o = itemInput(req.body, true);
    await checkCategories(db, req.biz.id, o, cur);
    await checkRefs(db, req.biz.id, o);
    if (o.category_id !== undefined && o.category_id !== cur.category_id && req.body.itemType === undefined) {
      const cn = o.category_id ? ((await db.one('SELECT name FROM categories WHERE id = $1', [o.category_id])) || {}).name : '';
      const t = typeFromCategory(cn); if (t) o.item_type = t;
    }
    if (req.body.code !== undefined) {
      const code = v.str(req.body.code, { field: 'Item code', max: 40, required: true });
      if (await db.one('SELECT 1 FROM items WHERE business_id = $1 AND lower(code) = lower($2) AND id <> $3', [req.biz.id, code, id])) throw conflict(`Item code "${code}" is already used.`);
      await itemids.assertUsable(db, req.biz.id, code, id);
      o.code = code;
    }
    // offer limits hold whenever the discount, the price or the cost changes
    if (o.discount_pct !== undefined || o.sale_price !== undefined || o.cost_price !== undefined) {
      const pct = o.discount_pct !== undefined ? o.discount_pct : Number(cur.discount_pct);
      const why = offers.limitProblem(req.biz, { salePrice: o.sale_price !== undefined ? o.sale_price : cur.sale_price, cost: o.cost_price !== undefined ? o.cost_price : cur.cost_price, pct });
      if (why && (o.discount_pct !== undefined && Number(o.discount_pct) !== Number(cur.discount_pct) ? true : Number(pct) > 0)) throw new AppError(400, 'OFFER_LIMIT', why);
    }
    const keys = Object.keys(o);
    if (keys.length) {
      await db.q(`UPDATE items SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')}, updated_at = now() WHERE business_id = $1 AND id = $2`, [req.biz.id, id, ...keys.map((k) => o[k])]);
    }
    // a discount changed by hand ends the approved offer that set it
    if (o.discount_pct !== undefined && Number(o.discount_pct) !== Number(cur.discount_pct)) {
      await db.q(`UPDATE offer_proposals SET status = 'ended', ended_at = now(), decide_note = CASE WHEN decide_note = '' THEN 'Discount changed by hand' ELSE decide_note END
        WHERE business_id = $1 AND item_id = $2 AND status IN ('approved', 'review')`, [req.biz.id, id]);
    }
    // search visibility: keep a record of name (= product address) and description changes, so one that hurt can be undone
    for (const f of ['name', 'description']) {
      if (o[f] !== undefined && String(o[f] || '') !== String(cur[f] || '')) {
        await db.q('INSERT INTO seo_changes (business_id, item_id, field, old_value, new_value, user_id) VALUES ($1,$2,$3,$4,$5,$6)',
          [req.biz.id, id, f, String(cur[f] || '').slice(0, 4000), String(o[f] || '').slice(0, 4000), req.user ? req.user.id : null]).catch(() => {});
      }
    }
    if (keys.length) require('../services/seo').invalidate();
    await activity.log(req, 'item.update', String(id), keys.join(','));
    return getItem(req.biz.id, id);
  }));

  r.post('/:id/adjust', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    await getItem(req.biz.id, id);
    const qty = v.round3(v.num(req.body.qty, { field: 'Quantity', required: true }));
    if (!qty) throw bad('Quantity cannot be zero.');
    const reason = v.str(req.body.reason, { field: 'Reason', max: 200 }) || (qty > 0 ? 'Stock added' : 'Stock removed');
    const date = v.date(req.body.date || new Date().toISOString().slice(0, 10));
    await db.tx(async (c) => {
      await c.q('INSERT INTO stock_adjustments(business_id, item_id, qty, reason, date, created_by) VALUES ($1,$2,$3,$4,$5,$6)', [req.biz.id, id, qty, reason, date, req.user.id]);
      await c.q('UPDATE items SET stock = stock + $3, updated_at = now() WHERE business_id = $1 AND id = $2', [req.biz.id, id, qty]);
    });
    await activity.log(req, 'item.adjust', String(id), `${qty} ${reason}`);
    return getItem(req.biz.id, id);
  }));

  async function deleteItems(req, ids) {
    const used = await db.many(`SELECT DISTINCT i.id, i.name FROM items i JOIN txn_lines l ON l.item_id = i.id WHERE i.business_id = $1 AND i.id = ANY($2)`, [req.biz.id, ids]);
    // force may come in the query (?force=1): some proxies drop the body of a DELETE request
    const force = v.bool(req.body && req.body.force) || req.query.force === '1' || req.query.force === 'true';
    if (used.length && !force) throw conflict(`${used.length} item(s) have purchases or sales (${used.slice(0, 3).map((u) => u.name).join(', ')}). Delete anyway? Their bills will keep the item name.`);
    const rows = await db.tx(async (c) => {
      const f = await files.deleteWhere(c, `business_id = $1 AND owner_type = 'item' AND owner_id = ANY($2)`, [req.biz.id, ids]);
      const del = await c.many('DELETE FROM items WHERE business_id = $1 AND id = ANY($2) RETURNING id', [req.biz.id, ids]);
      return { f, del };
    });
    files.unlinkRows(rows.f);
    await activity.log(req, 'item.delete', ids.join(','), `${rows.del.length} deleted`);
    return { deleted: rows.del.length };
  }

  // one product: "not found" when it is not in this business (another shop's id deletes nothing)
  r.delete('/:id', requireBiz('manager'), h(async (req) => { const r = await deleteItems(req, [v.id(req.params.id)]); if (!r || !r.deleted) throw notFound(); return r; }));
  // same as DELETE, as a POST: some phones / proxies hold back DELETE requests
  r.post('/:id/delete', requireBiz('manager'), h(async (req) => { const r = await deleteItems(req, [v.id(req.params.id)]); if (!r || !r.deleted) throw notFound(); return r; }));
  r.post('/bulk-active', requireBiz('manager'), h(async (req) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map((x) => v.id(x)).slice(0, 5000);
    if (!ids.length) throw bad('Select at least one item.');
    const active = v.bool(req.body.active, true);
    const rows = await db.many('UPDATE items SET active = $3, updated_at = now() WHERE business_id = $1 AND id = ANY($2) RETURNING id', [req.biz.id, ids, active]);
    await activity.log(req, active ? 'item.activate' : 'item.deactivate', ids.join(',').slice(0, 200), `${rows.length}`);
    return { updated: rows.length };
  }));
  // published on the website (shop) or private
  r.post('/bulk-shop', requireBiz('manager'), h(async (req) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map((x) => v.id(x)).slice(0, 5000);
    if (!ids.length) throw bad('Select at least one item.');
    const inShop = v.bool(req.body.inShop, true);
    const rows = await db.many('UPDATE items SET in_shop = $3, updated_at = now() WHERE business_id = $1 AND id = ANY($2) RETURNING id', [req.biz.id, ids, inShop]);
    await activity.log(req, inShop ? 'item.publish' : 'item.private', ids.join(',').slice(0, 200), `${rows.length}`);
    return { updated: rows.length };
  }));
  /* change many items at once: category, sub category, prices, grade, region, … (only the fields that are sent) */
  r.post('/bulk-update', requireBiz('manager'), h(async (req) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map((x) => v.id(x)).slice(0, 5000);
    if (!ids.length) throw bad('Select at least one item.');
    const set = req.body.set || {};
    const allowed = ['categoryId', 'subcategoryId', 'salePrice', 'costPrice', 'minStock', 'grade', 'region', 'country', 'unit', 'location', 'active', 'inShop', 'discountPct', 'itemType', 'status', 'metal', 'expertFlag', 'placeId', 'quantityItem', 'gift', 'mrp'];
    const given = Object.fromEntries(Object.entries(set).filter(([k]) => allowed.includes(k)));
    const o = itemInput(given, true);
    await checkRefs(db, req.biz.id, o);
    // price change by percent (e.g. +10 or -5), rounded to the rupee
    const pct = set.pricePercent !== undefined && set.pricePercent !== '' ? v.num(set.pricePercent, { field: 'Price change %', min: -90, max: 1000 }) : null;
    if (!Object.keys(o).length && pct === null) throw bad('Nothing to change.');
    const n = await db.tx(async (c) => {
      let count = 0;
      const cats = o.category_id !== undefined || o.subcategory_id !== undefined;
      for (const id of ids) {
        const cur = await c.one('SELECT id, name, category_id, subcategory_id, sale_price, cost_price, discount_pct FROM items WHERE business_id = $1 AND id = $2', [req.biz.id, id]);
        if (!cur) continue;
        const row = { ...o };
        if (row.discount_pct !== undefined || row.sale_price !== undefined || row.cost_price !== undefined || pct !== null) {
          const sp = row.sale_price !== undefined ? row.sale_price : Math.round(Number(cur.sale_price) * (pct !== null ? 1 + pct / 100 : 1));
          const why = offers.limitProblem(req.biz, { salePrice: sp, cost: row.cost_price !== undefined ? row.cost_price : cur.cost_price, pct: row.discount_pct !== undefined ? row.discount_pct : Number(cur.discount_pct) });
          if (why) throw new AppError(400, 'OFFER_LIMIT', `"${cur.name}": ${why} Nothing was changed.`);
        }
        if (cats) await checkCategories(c, req.biz.id, row, cur);
        const keys = Object.keys(row);
        const sets = keys.map((k, i) => `${k} = $${i + 3}`);
        if (pct !== null) sets.push(`sale_price = round(sale_price * (1 + ${Number(pct)} / 100.0))`);
        await c.q(`UPDATE items SET ${sets.join(', ')}, updated_at = now() WHERE business_id = $1 AND id = $2`, [req.biz.id, id, ...keys.map((k) => row[k])]);
        count++;
      }
      return count;
    });
    await activity.log(req, 'item.bulk-update', ids.join(',').slice(0, 200), JSON.stringify(set).slice(0, 300));
    return { updated: n };
  }));

  r.post('/bulk-delete', requireBiz('manager'), requireStepUp, h((req) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map((x) => v.id(x)).slice(0, 2000);
    if (!ids.length) throw bad('Select at least one item.');
    return deleteItems(req, ids);
  }));

  return r;
};
module.exports.createItem = createItem;
module.exports.itemInput = itemInput;
module.exports.ITEM_COLS = ITEM_COLS;
module.exports.listFilter = listFilter;
