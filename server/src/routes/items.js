'use strict';
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, conflict } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');
const files = require('../services/files');
const { nextNumber } = require('../services/business');
const numis = require('../lib/numis');

const ITEM_COLS = `i.id, i.code, i.name, i.category_id, c.name AS category, i.unit, i.description, i.cost_price, i.sale_price,
  i.stock, i.min_stock, i.location, i.notes, i.created_at, i.updated_at, i.active, i.in_shop,
  i.region, i.country, i.denomination, i.year_series, i.governor, i.serial_no, i.fancy_type, i.grade, i.image_ref,
  (SELECT count(*)::int FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo') AS photo_count,
  (SELECT f.id FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo' ORDER BY f.id LIMIT 1) AS thumb_id`;

function itemInput(b, partial) {
  const o = {};
  if (!partial || b.name !== undefined) o.name = v.str(b.name, { field: 'Item name', max: 150, required: !b.denomination });
  if (!partial || b.categoryId !== undefined) o.category_id = v.optId(b.categoryId, 'category');
  if (!partial || b.unit !== undefined) o.unit = v.str(b.unit, { field: 'Unit', max: 20, def: 'pcs' }) || 'pcs';
  if (!partial || b.description !== undefined) o.description = v.str(b.description, { field: 'Description', max: 2000 });
  if (!partial || b.costPrice !== undefined) o.cost_price = v.round2(v.num(b.costPrice, { field: 'Cost price', min: 0 }));
  if (!partial || b.salePrice !== undefined) o.sale_price = v.round2(v.num(b.salePrice, { field: 'Sale price', min: 0 }));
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
  return o;
}

async function checkCategory(bizId, catId) {
  if (!catId) return;
  if (!await db.one('SELECT 1 FROM categories WHERE id = $1 AND business_id = $2', [catId, bizId])) throw bad('Unknown category.');
}

/** Next free code: PREFIX-000001 by category + region (template rule), else ITM-0001. */
async function newCode(c, bizId, categoryName, region, prefixes) {
  const prefix = (prefixes && prefixes[`${numis.canon(numis.CATEGORIES, categoryName)}|${numis.canon(numis.REGIONS, region)}`]) || numis.prefixFor(categoryName, region);
  for (let i = 0; i < 1000; i++) {
    const code = prefix ? `${prefix}-${String(await nextNumber(c, bizId, 'code:' + prefix)).padStart(6, '0')}` : 'ITM-' + String(await nextNumber(c, bizId, 'item')).padStart(4, '0');
    if (!await c.one('SELECT 1 FROM items WHERE business_id = $1 AND lower(code) = lower($2)', [bizId, code])) return code;
  }
  throw conflict('Could not make a new item code.');
}

async function createItem(c, bizId, userId, b, opts = {}) {
  const o = itemInput(b, false);
  const catName = o.category_id ? ((await c.one('SELECT name FROM categories WHERE id = $1', [o.category_id])) || {}).name : '';
  if (!o.name) o.name = numis.autoName({ ...o, category: catName });
  if (!o.name) throw bad('Item name is required.');
  let code = v.str(b.code, { field: 'Item code', max: 40 });
  if (!code) code = await newCode(c, bizId, catName, o.region, opts.prefixes);
  if (await c.one('SELECT 1 FROM items WHERE business_id = $1 AND lower(code) = lower($2)', [bizId, code])) throw conflict(`Item code "${code}" is already used.`);
  const opening = v.round3(v.num(b.openingStock, { field: 'Opening stock', min: 0 }));
  const item = await c.one(`INSERT INTO items(business_id, code, name, category_id, unit, description, cost_price, sale_price, stock, min_stock, location, notes,
      active, in_shop, region, country, denomination, year_series, governor, serial_no, fancy_type, grade, image_ref)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) RETURNING id`,
  [bizId, code, o.name, o.category_id, o.unit, o.description, o.cost_price, o.sale_price, opening, o.min_stock, o.location, o.notes,
    o.active, o.in_shop, o.region, o.country, o.denomination, o.year_series, o.governor, o.serial_no, o.fancy_type, o.grade, o.image_ref]);
  if (opening) await c.q(`INSERT INTO stock_adjustments(business_id, item_id, qty, reason, date, created_by) VALUES ($1,$2,$3,'Opening stock', CURRENT_DATE, $4)`, [bizId, item.id, opening, userId]);
  return item.id;
}

async function getItem(bizId, id) {
  const it = await db.one(`SELECT ${ITEM_COLS} FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE i.business_id = $1 AND i.id = $2`, [bizId, id]);
  if (!it) throw notFound('Item not found.');
  return it;
}

module.exports = function itemRoutes() {
  const r = express.Router();

  r.get('/', requireBiz('viewer'), h(async (req) => {
    const where = ['i.business_id = $1']; const p = [req.biz.id];
    if (req.query.q) { p.push('%' + String(req.query.q).trim().toLowerCase() + '%'); where.push(`(lower(i.name) LIKE $${p.length} OR lower(i.code) LIKE $${p.length} OR lower(i.description) LIKE $${p.length} OR lower(i.serial_no) LIKE $${p.length} OR lower(i.country) LIKE $${p.length})`); }
    if (req.query.active === '1') where.push('i.active');
    if (req.query.active === '0') where.push('NOT i.active');
    if (req.query.shop === '0') where.push('NOT i.in_shop');
    if (req.query.shop === '1') where.push('i.in_shop');
    if (req.query.photo === '0') where.push(`NOT EXISTS (SELECT 1 FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo')`);
    if (req.query.category) { p.push(v.id(req.query.category, 'category')); where.push(`i.category_id = $${p.length}`); }
    if (req.query.stock === 'low') where.push('i.stock <= i.min_stock AND i.min_stock > 0');
    if (req.query.stock === 'out') where.push('i.stock <= 0');
    if (req.query.stock === 'in') where.push('i.stock > 0');
    const sorts = { name: 'lower(i.name)', new: 'i.id DESC', stock: 'i.stock', value: '(i.stock * i.cost_price) DESC', code: 'i.code' };
    const order = sorts[req.query.sort] || sorts.name;
    return db.many(`SELECT ${ITEM_COLS} FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE ${where.join(' AND ')} ORDER BY ${order}, i.id LIMIT 5000`, p);
  }));

  r.get('/meta', requireBiz('viewer'), h(() => numis.meta()));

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
    return { ...item, files: photos, ledger };
  }));

  r.post('/', requireBiz('staff'), h(async (req) => {
    await checkCategory(req.biz.id, v.optId(req.body.categoryId));
    const id = await db.tx((c) => createItem(c, req.biz.id, req.user.id, req.body));
    await activity.log(req, 'item.create', String(id), req.body.name);
    return getItem(req.biz.id, id);
  }));

  r.put('/:id', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    await getItem(req.biz.id, id);
    const o = itemInput(req.body, true);
    if (o.category_id) await checkCategory(req.biz.id, o.category_id);
    if (req.body.code !== undefined) {
      const code = v.str(req.body.code, { field: 'Item code', max: 40, required: true });
      if (await db.one('SELECT 1 FROM items WHERE business_id = $1 AND lower(code) = lower($2) AND id <> $3', [req.biz.id, code, id])) throw conflict(`Item code "${code}" is already used.`);
      o.code = code;
    }
    const keys = Object.keys(o);
    if (keys.length) {
      await db.q(`UPDATE items SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')}, updated_at = now() WHERE business_id = $1 AND id = $2`, [req.biz.id, id, ...keys.map((k) => o[k])]);
    }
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
    const force = v.bool(req.body && req.body.force);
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

  r.delete('/:id', requireBiz('manager'), h((req) => deleteItems(req, [v.id(req.params.id)])));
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
  r.post('/bulk-delete', requireBiz('manager'), h((req) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map((x) => v.id(x)).slice(0, 2000);
    if (!ids.length) throw bad('Select at least one item.');
    return deleteItems(req, ids);
  }));

  return r;
};
module.exports.createItem = createItem;
module.exports.itemInput = itemInput;
module.exports.ITEM_COLS = ITEM_COLS;
