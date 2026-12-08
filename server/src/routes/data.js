'use strict';
/** Clear data (selective), backups / restore, CSV import and export. Owner only (except export). */
const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, AppError } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');
const files = require('../services/files');
const backup = require('../services/backup');
const { createItem } = require('./items');

const PARTS = ['items', 'sales', 'purchases', 'payments', 'expenses', 'parties', 'files', 'reminders', 'links', 'activity'];
const DEPENDS = { items: ['sales', 'purchases', 'files', 'links'], parties: ['payments'] };

function resolveParts(list) {
  const set = new Set((Array.isArray(list) ? list : []).filter((p) => PARTS.includes(p)));
  const auto = {};
  for (const [p, deps] of Object.entries(DEPENDS)) if (set.has(p)) for (const d of deps) if (!set.has(d)) { set.add(d); auto[d] = p; }
  return { parts: PARTS.filter((p) => set.has(p)), auto };
}

async function counts(B) {
  const one = async (sql) => (await db.one(sql, [B])).n;
  return {
    items: await one('SELECT count(*)::int AS n FROM items WHERE business_id = $1'),
    sales: await one(`SELECT count(*)::int AS n FROM txns WHERE business_id = $1 AND type = 'sale'`),
    purchases: await one(`SELECT count(*)::int AS n FROM txns WHERE business_id = $1 AND type = 'purchase'`),
    payments: await one('SELECT count(*)::int AS n FROM payments WHERE business_id = $1'),
    expenses: await one('SELECT count(*)::int AS n FROM expenses WHERE business_id = $1'),
    parties: await one('SELECT count(*)::int AS n FROM parties WHERE business_id = $1'),
    files: await one('SELECT count(*)::int AS n FROM files WHERE business_id = $1'),
    reminders: await one('SELECT count(*)::int AS n FROM reminders WHERE business_id = $1'),
    links: await one('SELECT count(*)::int AS n FROM public_links WHERE business_id = $1'),
    activity: await one('SELECT count(*)::int AS n FROM activity_log WHERE business_id = $1')
  };
}

function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === ';' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim()));
}

module.exports = function dataRoutes() {
  const r = express.Router();

  r.get('/preview', requireBiz('owner'), h(async (req) => ({ counts: await counts(req.biz.id), parts: PARTS, depends: DEPENDS })));

  r.post('/clear', requireBiz('owner'), h(async (req) => {
    if (String(req.body.confirm || '') !== 'DELETE') throw bad('Type DELETE to confirm.');
    const { parts, auto } = resolveParts(req.body.parts);
    if (!parts.length) throw bad('Choose at least one kind of data to remove.');
    const B = req.biz.id;
    const has = (p) => parts.includes(p);
    let bk = null;
    if (req.body.backupFirst !== false) {
      try { bk = await backup.create(B, 'pre-clear', req.user.id); } catch (e) { throw new AppError(500, 'BACKUP_FAILED', 'Safety backup failed, nothing was deleted: ' + e.message); }
    }
    const before = await counts(B);
    const removedFiles = await db.tx(async (c) => {
      let fileRows = [];
      // put stock back for the bills being removed (when items stay)
      for (const t of ['sale', 'purchase']) {
        if (!has(t === 'sale' ? 'sales' : 'purchases') || has('items')) continue;
        await c.q(`UPDATE items i SET stock = i.stock + x.qty FROM (
            SELECT l.item_id, sum(l.qty) * ${t === 'sale' ? 1 : -1} AS qty FROM txn_lines l JOIN txns t ON t.id = l.txn_id
            WHERE t.business_id = $1 AND t.type = $2 AND l.item_id IS NOT NULL GROUP BY l.item_id) x
          WHERE i.id = x.item_id AND i.business_id = $1`, [B, t]);
      }
      if (has('files')) fileRows = await files.deleteWhere(c, 'business_id = $1', [B]);
      else if (has('sales') || has('purchases')) {
        const types = [has('sales') && 'sale', has('purchases') && 'purchase'].filter(Boolean);
        fileRows = await files.deleteWhere(c, `business_id = $1 AND owner_type = 'txn' AND owner_id IN (SELECT id FROM txns WHERE business_id = $1 AND type = ANY($2))`, [B, types]);
      }
      if (has('sales')) { await c.q(`DELETE FROM txns WHERE business_id = $1 AND type = 'sale'`, [B]); await c.q(`DELETE FROM counters WHERE business_id = $1 AND key = 'sale'`, [B]); }
      if (has('purchases')) { await c.q(`DELETE FROM txns WHERE business_id = $1 AND type = 'purchase'`, [B]); await c.q(`DELETE FROM counters WHERE business_id = $1 AND key = 'purchase'`, [B]); }
      if (has('links')) await c.q('DELETE FROM public_links WHERE business_id = $1', [B]);
      if (has('items')) { await c.q('DELETE FROM items WHERE business_id = $1', [B]); await c.q(`DELETE FROM counters WHERE business_id = $1 AND key = 'item'`, [B]); }
      if (has('payments')) await c.q('DELETE FROM payments WHERE business_id = $1', [B]);
      if (has('expenses')) await c.q('DELETE FROM expenses WHERE business_id = $1', [B]);
      if (has('parties')) await c.q('DELETE FROM parties WHERE business_id = $1', [B]);
      if (has('reminders')) await c.q('DELETE FROM reminders WHERE business_id = $1', [B]);
      if (has('activity')) await c.q('DELETE FROM activity_log WHERE business_id = $1', [B]);
      return fileRows;
    });
    files.unlinkRows(removedFiles);
    const removed = Object.fromEntries(parts.map((p) => [p, before[p]]));
    await activity.log(req, 'data.clear', parts.join(','), Object.entries(removed).map(([k, n]) => `${k} ${n}`).join(', ') + (bk ? `; backup ${bk.name}` : '; NO backup'));
    return { parts, auto, removed, backup: bk ? { id: bk.id, name: bk.name } : null };
  }));

  /* ---------------- backups ---------------- */
  r.get('/backups', requireBiz('owner'), h((req) => db.many('SELECT id, kind, name, size, created_at FROM backups WHERE business_id = $1 ORDER BY id DESC LIMIT 100', [req.biz.id])));
  r.post('/backups', requireBiz('owner'), h(async (req) => {
    const b = await backup.create(req.biz.id, 'manual', req.user.id);
    await activity.log(req, 'backup.create', b.name, '');
    return { id: b.id, name: b.name, size: b.size, counts: b.counts };
  }));
  r.get('/backups/:id/download', requireBiz('owner'), h(async (req, res) => {
    const b = await db.one('SELECT * FROM backups WHERE business_id = $1 AND id = $2', [req.biz.id, v.id(req.params.id)]);
    if (!b) throw notFound();
    const p = path.join(files.abs(b.path), 'data.json');
    if (!fs.existsSync(p)) throw notFound('The backup file is missing.');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="SeetaramHisab-backup-${b.name}.json"`);
    await new Promise((resolve, reject) => { const s = fs.createReadStream(p); s.on('error', reject); s.on('end', resolve); s.pipe(res); });
  }));
  r.post('/backups/:id/restore', requireBiz('owner'), h(async (req) => {
    if (String(req.body.confirm || '') !== 'RESTORE') throw bad('Type RESTORE to confirm.');
    const id = v.id(req.params.id);
    if (!await db.one('SELECT 1 FROM backups WHERE business_id = $1 AND id = $2', [req.biz.id, id])) throw notFound();
    const safety = await backup.create(req.biz.id, 'pre-restore', req.user.id);
    const out = await backup.restore(req.biz.id, id);
    await activity.log(req, 'backup.restore', out.backup, `safety copy ${safety.name}`);
    return { ...out, safetyBackup: safety.name };
  }));
  r.delete('/backups/:id', requireBiz('owner'), h(async (req) => {
    if (!await backup.remove(req.biz.id, v.id(req.params.id))) throw notFound();
    return { ok: true };
  }));

  /* ---------------- import / export ---------------- */
  r.get('/export/items.csv', requireBiz('viewer'), h(async (req, res) => {
    const rows = await db.many(`SELECT i.code, i.name, COALESCE(c.name,'') AS category, i.unit, i.cost_price, i.sale_price, i.stock, i.min_stock, i.location, i.description
      FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE i.business_id = $1 ORDER BY lower(i.name)`, [req.biz.id]);
    const head = ['code', 'name', 'category', 'unit', 'cost_price', 'sale_price', 'stock', 'min_stock', 'location', 'description'];
    const esc = (s) => { const t = String(s == null ? '' : s); return /[",\n\r]/.test(t) || /^[=+\-@]/.test(t) ? '"' + t.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"' : t; };
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="items.csv"');
    res.end('﻿' + [head.join(','), ...rows.map((r0) => head.map((k) => esc(r0[k])).join(','))].join('\r\n'));
  }));

  r.post('/import/items', requireBiz('manager'), express.text({ type: '*/*', limit: '5mb' }), h(async (req) => {
    const text = typeof req.body === 'string' ? req.body : String((req.body && req.body.csv) || '');
    const rows = parseCsv(text);
    if (rows.length < 2) throw bad('The file has no rows. The first row must be the column names (name, code, category, unit, cost_price, sale_price, stock, min_stock).');
    const head = rows[0].map((x) => String(x).trim().toLowerCase().replace(/[\s-]+/g, '_'));
    const col = (names) => head.findIndex((x) => names.includes(x));
    const ix = {
      name: col(['name', 'item', 'item_name']), code: col(['code', 'item_code', 'sku', 'id']), category: col(['category']), unit: col(['unit']),
      cost: col(['cost_price', 'cost', 'purchase_price']), sale: col(['sale_price', 'price', 'selling_price', 'mrp']),
      stock: col(['stock', 'qty', 'quantity', 'opening_stock']), min: col(['min_stock', 'low_stock', 'reorder_level']), location: col(['location']), description: col(['description', 'details'])
    };
    if (ix.name < 0) throw bad('Column "name" was not found in the first row.');
    const get = (r0, k) => (ix[k] >= 0 ? String(r0[ix[k]] == null ? '' : r0[ix[k]]).trim() : '');
    const numOr0 = (s) => { const n = Number(String(s).replace(/[₹,\s]/g, '')); return Number.isFinite(n) && n >= 0 ? n : 0; };
    let created = 0; let skipped = 0; const errors = [];
    await db.tx(async (c) => {
      const cats = new Map((await c.many('SELECT id, lower(name) AS n FROM categories WHERE business_id = $1', [req.biz.id])).map((x) => [x.n, x.id]));
      for (const [i, r0] of rows.slice(1, 5001).entries()) {
        const name = get(r0, 'name');
        if (!name) { skipped++; continue; }
        const code = get(r0, 'code');
        if (code && await c.one('SELECT 1 FROM items WHERE business_id = $1 AND lower(code) = lower($2)', [req.biz.id, code])) { skipped++; errors.push(`Row ${i + 2}: code ${code} already exists`); continue; }
        if (!code && await c.one('SELECT 1 FROM items WHERE business_id = $1 AND lower(name) = lower($2)', [req.biz.id, name])) { skipped++; errors.push(`Row ${i + 2}: "${name}" already exists`); continue; }
        let catId = null;
        const cat = get(r0, 'category');
        if (cat) {
          catId = cats.get(cat.toLowerCase());
          if (!catId) { catId = (await c.one('INSERT INTO categories(business_id, name) VALUES ($1,$2) RETURNING id', [req.biz.id, cat.slice(0, 60)])).id; cats.set(cat.toLowerCase(), catId); }
        }
        await createItem(c, req.biz.id, req.user.id, { name, code, categoryId: catId, unit: get(r0, 'unit') || 'pcs', costPrice: numOr0(get(r0, 'cost')), salePrice: numOr0(get(r0, 'sale')),
          openingStock: numOr0(get(r0, 'stock')), minStock: numOr0(get(r0, 'min')), location: get(r0, 'location'), description: get(r0, 'description') });
        created++;
      }
    });
    await activity.log(req, 'items.import', '', `${created} created, ${skipped} skipped`);
    return { created, skipped, errors: errors.slice(0, 20) };
  }));

  return r;
};
module.exports.resolveParts = resolveParts;
module.exports.parseCsv = parseCsv;
