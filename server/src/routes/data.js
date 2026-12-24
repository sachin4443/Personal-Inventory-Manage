'use strict';
/** Clear data (selective), backups / restore, CSV import and export. Owner only (except export). */
const { requireStepUp } = require('../middleware');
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
const multer = require('multer');
const importer = require('../services/importer');
const { BALANCE } = require('./parties');

const PARTS = ['items', 'sales', 'purchases', 'payments', 'expenses', 'parties', 'files', 'reminders', 'links', 'orders', 'activity'];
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
    orders: await one('SELECT count(*)::int AS n FROM orders WHERE business_id = $1'),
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

  r.post('/clear', requireBiz('owner'), requireStepUp, h(async (req) => {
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
      if (has('sales')) { await c.q(`DELETE FROM documents WHERE business_id = $1`, [B]); await c.q(`DELETE FROM counters WHERE business_id = $1 AND key LIKE 'doc_%'`, [B]); await c.q(`DELETE FROM txns WHERE business_id = $1 AND type = 'sale'`, [B]); await c.q(`DELETE FROM counters WHERE business_id = $1 AND key = 'sale'`, [B]); }
      if (has('purchases')) { await c.q(`DELETE FROM txns WHERE business_id = $1 AND type = 'purchase'`, [B]); await c.q(`DELETE FROM counters WHERE business_id = $1 AND key = 'purchase'`, [B]); }
      if (has('orders')) await c.q('DELETE FROM orders WHERE business_id = $1', [B]);
      if (has('links')) await c.q('DELETE FROM public_links WHERE business_id = $1', [B]);
      // clearing all products starts fresh: their IDs may be used again (e.g. re-importing the same sheet)
      if (has('items')) { await c.q('DELETE FROM items WHERE business_id = $1', [B]); await c.q(`DELETE FROM counters WHERE business_id = $1 AND key = 'item'`, [B]); await c.q('DELETE FROM retired_codes WHERE business_id = $1', [B]); await c.q('DELETE FROM reid_runs WHERE business_id = $1', [B]); await c.q('DELETE FROM item_versions WHERE business_id = $1', [B]); await c.q('DELETE FROM ai_batches WHERE business_id = $1', [B]); await c.q('DELETE FROM ai_proposals WHERE business_id = $1', [B]); await c.q('DELETE FROM ai_runs WHERE business_id = $1', [B]); await c.q('DELETE FROM stocktakes WHERE business_id = $1', [B]); await c.q(`DELETE FROM counters WHERE business_id = $1 AND key = 'stocktake'`, [B]); }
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
  r.get('/backups', requireBiz('owner'), h((req) => db.many('SELECT id, kind, name, size, created_at, copied_to <> \'\' AS copied, copy_error FROM backups WHERE business_id = $1 ORDER BY id DESC LIMIT 100', [req.biz.id])));
  // restore tests: load a backup into a separate test area and check it, without touching the live data
  r.get('/backups/tests', requireBiz('owner'), h((req) => db.many('SELECT id, backup_id, backup_name, ok, trigger, summary, details, ms, created_at FROM backup_tests WHERE business_id = $1 ORDER BY id DESC LIMIT 20', [req.biz.id])));
  r.post('/backups/test', requireBiz('owner'), h(async (req) => {
    const id = req.body && req.body.backupId ? v.id(req.body.backupId) : null;
    const out = await backup.restoreTest(req.biz.id, { backupId: id, userId: req.user.id });
    await activity.log(req, 'backup.test', out.backup || '', out.summary);
    return out;
  }));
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
    res.setHeader('Content-Disposition', `attachment; filename="369numis-backup-${b.name}.json"`);
    await new Promise((resolve, reject) => { const s = fs.createReadStream(p); s.on('error', reject); s.on('end', resolve); s.pipe(res); });
  }));
  r.post('/backups/:id/restore', requireBiz('owner'), requireStepUp, h(async (req) => {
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
  const ITEM_EXPORT = ['item_id', 'name', 'category', 'region', 'country', 'denomination', 'year_or_series', 'governor', 'serial_no', 'fancy_type', 'grade',
    'qty', 'cost_price', 'selling_price', 'location', 'image', 'notes', 'unit', 'min_stock', 'description', 'active', 'sub_category', 'place_path'];
  async function itemRows(bizId) {
    const rows = await db.many(`SELECT i.code, i.name, COALESCE(c.name,'') AS category, i.region, i.country, i.denomination, i.year_series, i.governor, i.serial_no,
        i.fancy_type, i.grade, i.stock, i.cost_price, i.sale_price, i.location, i.image_ref, i.notes, i.unit, i.min_stock, i.description, i.active,
        COALESCE((SELECT sc.name FROM categories sc WHERE sc.id = i.subcategory_id), '') AS subcategory, COALESCE(place_path(i.place_id), '') AS place
      FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE i.business_id = $1 ORDER BY i.code`, [bizId]);
    return rows.map((x) => [x.code, x.name, x.category, x.region, x.country, x.denomination, x.year_series, x.governor, x.serial_no, x.fancy_type, x.grade,
      Number(x.stock), Number(x.cost_price), Number(x.sale_price), x.location, x.image_ref, x.notes, x.unit, Number(x.min_stock), x.description, x.active ? 'yes' : 'no', x.subcategory, x.place]);
  }
  const csvEsc = (s) => { const t = String(s == null ? '' : s); return /[",\n\r]/.test(t) || /^[=+\-@]/.test(t) ? '"' + t.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"' : t; };
  const sendCsv = (res, name, head, rows) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.end('﻿' + [head.join(','), ...rows.map((r0) => r0.map(csvEsc).join(','))].join('\r\n'));
  };
  async function sendXlsx(res, name, sheets) {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    for (const s of sheets) {
      const ws = wb.addWorksheet(s.name);
      ws.addRow(s.head);
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4FD8' } };
      for (const r0 of s.rows) ws.addRow(r0.map((x) => (typeof x === 'string' && /^[=+\-@]/.test(x) ? "'" + x : x)));
      ws.columns.forEach((col, i) => { col.width = Math.min(40, Math.max(10, String(s.head[i]).length + 4)); });
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      for (const [col, list] of Object.entries(s.lists || {})) {
        for (let r0 = 2; r0 <= 1000; r0++) ws.getCell(`${col}${r0}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${list.join(',')}"`] };
      }
    }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.end(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  r.get('/export/items.csv', requireBiz('viewer'), h(async (req, res) => sendCsv(res, 'items.csv', ITEM_EXPORT, await itemRows(req.biz.id))));
  r.get('/export/items.xlsx', requireBiz('viewer'), h(async (req, res) => sendXlsx(res, 'items.xlsx', [{ name: 'Inventory', head: ITEM_EXPORT, rows: await itemRows(req.biz.id) }])));
  r.get('/export/parties.xlsx', requireBiz('viewer'), h(async (req, res) => {
    const rows = await db.many(`SELECT p.name, p.type, p.phone, p.email, p.address, p.gstin, ${BALANCE} AS balance, p.notes, p.active FROM parties p WHERE p.business_id = $1 ORDER BY lower(p.name)`, [req.biz.id]);
    await sendXlsx(res, 'parties.xlsx', [{ name: 'Parties', head: ['name', 'type', 'phone', 'email', 'address', 'gstin', 'balance', 'notes', 'active'],
      rows: rows.map((x) => [x.name, x.type, x.phone, x.email, x.address, x.gstin, Number(x.balance), x.notes, x.active ? 'yes' : 'no']) }]);
  }));
  r.get('/export/expenses.xlsx', requireBiz('viewer'), h(async (req, res) => {
    const rows = await db.many('SELECT date, category, amount, mode, note FROM expenses WHERE business_id = $1 ORDER BY date DESC, id DESC', [req.biz.id]);
    await sendXlsx(res, 'expenses.xlsx', [{ name: 'Expenses', head: ['date', 'category', 'amount', 'mode', 'note'], rows: rows.map((x) => [x.date, x.category, Number(x.amount), x.mode, x.note]) }]);
  }));

  const TEMPLATES = {
    parties: { name: 'Parties', head: ['name', 'type', 'phone', 'email', 'address', 'gstin', 'opening_balance', 'notes'],
      rows: [['Ramesh Kumar', 'customer', '9876543210', 'ramesh@example.com', 'Jaipur', '', 500, 'Sample - delete this row']], lists: { B: ['customer', 'vendor', 'both'] } },
    expenses: { name: 'Expenses', head: ['date', 'category', 'amount', 'mode', 'note'],
      rows: [['01-12-2026', 'Rent', 5000, 'cash', 'Sample - delete this row']], lists: { D: ['cash', 'upi', 'bank', 'card'] } }
  };
  r.get('/template/:file', requireBiz('viewer'), h(async (req, res) => {
    const m = /^(items|parties|expenses)\.(xlsx|csv)$/.exec(String(req.params.file));
    if (!m) throw notFound();
    const [, kind, ext] = m;
    if (kind === 'items' && ext === 'xlsx') {
      res.setHeader('Content-Disposition', 'attachment; filename="Items_Import_Template.xlsx"');
      res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.end(fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'templates', 'items-template.xlsx')));
      return;
    }
    const t = kind === 'items'
      ? { name: 'Inventory', head: ITEM_EXPORT.slice(0, 17), rows: [['', 'Sample - 10 Rupees note', 'Banknote', 'Indian', 'India', '10 Rupees', '1986-1990', 'R.N. Malhotra', '78A 000786', '786', 'UNC', 1, 120, 350, 'Album 3', 'IND-000001.jpg', 'delete this row']] }
      : TEMPLATES[kind];
    if (ext === 'csv') sendCsv(res, `${kind}_template.csv`, t.head, t.rows);
    else await sendXlsx(res, `${kind}_template.xlsx`, [t]);
  }));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
  async function doImport(req, kind) {
    let buf; let filename = '';
    if (req.file) { buf = req.file.buffer; filename = req.file.originalname; }
    else if (typeof req.body === 'string') buf = Buffer.from(req.body, 'utf8');
    else if (req.body && typeof req.body.csv === 'string') buf = Buffer.from(req.body.csv, 'utf8');
    if (!buf || !buf.length) throw bad('Choose an Excel (.xlsx) or CSV file.');
    const table = importer.readTable(kind, buf, filename, parseCsv);
    const dryRun = v.bool(req.query.dryRun || (req.body && req.body.dryRun));
    const mode = v.oneOf(req.query.mode || (req.body && req.body.mode), ['skip', 'update'], { field: 'mode', def: 'skip' });
    const dup = v.oneOf(req.query.dup || (req.body && req.body.dup), ['skip', 'import'], { field: 'dup', def: 'skip' });
    const out = await importer.run(kind, req, table, { dryRun, mode, dup });
    if (!dryRun) {
      await activity.log(req, `${kind}.import`, filename.slice(0, 100), `${out.created} new, ${out.updated} updated, ${out.skipped} skipped${out.duplicates.length ? `, ${out.duplicates.length} possible duplicates` : ''}`);
      // optional: the AI reads the new products that have photos (they go to the review queue, nothing changes until accepted)
      if (kind === 'items' && v.bool(req.query.aiCheck || (req.body && req.body.aiCheck)) && out.createdIds.length) {
        try { out.aiScan = await require('../services/aibatch').create(req.biz.id, req.user.id, { itemIds: out.createdIds }); } catch (e) { out.aiScanError = e.message; }
      }
    }
    delete out.createdIds;
    return out;
  }
  const bodyParsers = [upload.single('file'), express.text({ type: ['text/*', 'application/csv'], limit: '15mb' })];
  r.post('/import/:kind(items|parties|expenses)', (req, res, next) => requireBiz(req.params.kind === 'expenses' ? 'staff' : 'manager')(req, res, next), ...bodyParsers,
    h((req) => doImport(req, req.params.kind)));

  return r;
};
module.exports.resolveParts = resolveParts;
module.exports.parseCsv = parseCsv;
