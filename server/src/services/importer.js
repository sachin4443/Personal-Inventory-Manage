'use strict';
/**
 * Excel (.xlsx) / CSV import for items, customers & vendors (parties) and expenses.
 * Column names are matched loosely, so the NUMISPRO template, older exports and hand-made sheets all work.
 * A dry run does the whole import inside a transaction and rolls it back, so the preview is exact.
 */
const db = require('../db');
const v = require('../lib/validate');
const numis = require('../lib/numis');
const { bad, AppError } = require('../lib/errors');
const { readXlsx } = require('../lib/xlsx');
const { createItem, itemInput } = require('../routes/items');
const { partyInput } = require('../routes/parties');
const { expenseInput } = require('../routes/expenses');

const key = (s) => String(s == null ? '' : s).toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

const COLUMNS = {
  items: {
    code: ['item_id', 'code', 'item_code', 'sku', 'id'],
    name: ['name', 'item', 'item_name', 'title', 'item_title', 'item_title_description', 'product', 'product_name'],
    category: ['category', 'type'],
    subcategory: ['sub_category', 'subcategory', 'sub_cat', 'sub_type'],
    region: ['region'],
    country: ['country'],
    denomination: ['denomination', 'value'],
    yearSeries: ['year_or_series', 'year_series', 'year', 'series'],
    governor: ['governor', 'signature'],
    serialNo: ['serial_no', 'serial', 'serial_number', 'serial_no_catalogue_ref', 'catalogue_ref'],
    fancyType: ['fancy_type', 'fancy'],
    grade: ['grade', 'condition'],
    qty: ['qty', 'quantity', 'stock', 'opening_stock', 'stock_in_hand'],
    costPrice: ['cost_price', 'cost', 'purchase_price', 'avg_cost_unit', 'buy_price'],
    salePrice: ['selling_price', 'sale_price', 'price', 'mrp', 'selling_price_unit', 'rate'],
    minStock: ['min_stock', 'low_stock', 'reorder_level', 'low_stock_alert'],
    location: ['location', 'storage_location', 'place'],
    imageRef: ['image', 'image_ref', 'photo', 'image_name', 'photo_name'],
    notes: ['notes', 'note', 'remarks'],
    description: ['description', 'details'],
    unit: ['unit'],
    active: ['active']
  },
  parties: {
    name: ['name', 'party', 'party_name', 'customer', 'customer_name', 'vendor', 'vendor_name'],
    type: ['type', 'party_type'],
    phone: ['phone', 'mobile', 'phone_no', 'mobile_no', 'contact', 'whatsapp'],
    email: ['email', 'email_id'],
    address: ['address', 'city'],
    gstin: ['gstin', 'gst', 'gst_no'],
    openingBalance: ['opening_balance', 'balance', 'opening'],
    notes: ['notes', 'note', 'remarks'],
    active: ['active']
  },
  expenses: {
    date: ['date', 'expense_date'],
    category: ['category', 'head', 'type'],
    amount: ['amount', 'value', 'total'],
    mode: ['mode', 'payment_mode', 'paid_by'],
    note: ['note', 'notes', 'description', 'details', 'remarks']
  }
};
const REQUIRED = { items: ['name', 'denomination', 'code'], parties: ['name'], expenses: ['amount'] };

/** Reads an uploaded file (xlsx or csv/text) into { rows, sheet, prefixes }. */
function readTable(kind, buf, filename, parseCsv) {
  const isXlsx = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;
  let tables;
  if (isXlsx) tables = readXlsx(buf);
  else {
    if (/\.(xls)$/i.test(filename || '') || buf.subarray(0, 8).equals(Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]))) throw bad('Old .xls files are not supported. In Excel choose File → Save As → "Excel Workbook (.xlsx)" or CSV.');
    tables = [{ name: 'CSV', rows: parseCsv(buf.toString('utf8')) }];
  }
  const aliases = COLUMNS[kind];
  const all = new Set(Object.values(aliases).flat());
  const prefer = { items: ['inventory', 'items', 'products'], parties: ['parties', 'customers', 'vendors', 'khata'], expenses: ['expenses'] }[kind];
  const ranked = [...tables].sort((a, b) => (prefer.includes(key(b.name)) ? 1 : 0) - (prefer.includes(key(a.name)) ? 1 : 0));
  for (const t of ranked) {
    if (['example', 'guide', 'lists', 'dashboard'].includes(key(t.name)) && tables.length > 1) continue;
    for (let hr = 0; hr < Math.min(10, t.rows.length); hr++) {
      const head = (t.rows[hr] || []).map(key);
      if (head.filter((h) => all.has(h)).length >= (head.length === 1 ? 1 : 2)) {
        const ix = {};
        for (const [field, names] of Object.entries(aliases)) {
          let at = -1;
          for (const n of names) { at = head.indexOf(n); if (at >= 0) break; }
          if (at >= 0) ix[field] = at;
        }
        if (!REQUIRED[kind].some((f) => ix[f] !== undefined)) continue;
        return { sheet: t.name, headerRow: hr + 1, ix, rows: t.rows.slice(hr + 1), prefixes: listPrefixes(tables) };
      }
    }
  }
  const need = { items: 'name (or denomination)', parties: 'name', expenses: 'amount' }[kind];
  throw bad(`No column "${need}" was found. The first row of the sheet must have the column names. Download the template to see the format.`);
}

/** Prefixes edited on the template's Lists sheet (id_key | id_prefix). */
function listPrefixes(tables) {
  const t = tables.find((x) => key(x.name) === 'lists');
  if (!t || !t.rows.length) return null;
  const head = (t.rows[0] || []).map(key);
  const k = head.indexOf('id_key'); const p = head.findIndex((x) => x.startsWith('id_prefix'));
  if (k < 0 || p < 0) return null;
  const out = {};
  for (const r of t.rows.slice(1)) if (r[k] && r[p]) out[String(r[k]).trim()] = String(r[p]).trim().toUpperCase().slice(0, 10);
  return out;
}

const cell = (r, ix, f) => (ix[f] === undefined ? '' : r[ix[f]] === undefined || r[ix[f]] === null ? '' : r[ix[f]]);
const text = (x) => (typeof x === 'number' ? String(Math.round(x * 1e6) / 1e6) : String(x)).trim();
function number(x, field) {
  if (x === '' || x === null || x === undefined) return undefined;
  if (typeof x === 'number') return x;
  const s = String(x).replace(/[₹,\s]|rs\.?|inr/gi, '');
  if (!s) return undefined;
  const n = Number(s);
  if (!Number.isFinite(n)) throw bad(`${field} "${x}" is not a number.`);
  return n;
}
function toDate(x) {
  if (x === '' || x == null) return new Date().toISOString().slice(0, 10);
  if (typeof x === 'number' && x > 20000 && x < 80000) return new Date(Date.UTC(1899, 11, 30) + x * 86400000).toISOString().slice(0, 10);
  const s = String(x).trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return v.date(`${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return v.date(`${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`); }
  throw bad(`Date "${s}" is not valid (use DD-MM-YYYY).`);
}
const yes = (x) => (x === '' || x == null ? undefined : !/^(no|n|false|0|inactive|off)$/i.test(String(x).trim()));

class DryRun extends Error {}

/**
 * Imports rows. mode: 'skip' (existing records stay as they are) or 'update' (existing records are changed).
 * Returns { sheet, total, created, updated, skipped, errors: [{row, message}], warnings: [...], preview: [...] }.
 */
async function run(kind, req, table, { dryRun, mode }) {
  if (!COLUMNS[kind]) throw bad('Unknown import type.');
  const out = { kind, sheet: table.sheet, columns: Object.keys(table.ix), total: 0, created: 0, updated: 0, skipped: 0, errors: [], warnings: [], preview: [] };
  const B = req.biz.id;
  const note = (arr, row, message) => { if (arr.length < 200) arr.push({ row, message }); };
  const show = (row, status, label) => { if (out.preview.length < 100) out.preview.push({ row, status, label }); };
  try {
    await db.tx(async (c) => {
      // categories (and sub categories, keyed by parent) are made when missing
      const cats = new Map((await c.many('SELECT id, parent_id, lower(name) AS n FROM categories WHERE business_id = $1', [B])).map((x) => [`${x.parent_id || 0}|${x.n}`, x.id]));
      const catId = async (name, parentId) => {
        const n = String(name || '').trim().slice(0, 60);
        if (!n) return null;
        const key = `${parentId || 0}|${n.toLowerCase()}`;
        if (!cats.has(key)) cats.set(key, (await c.one('INSERT INTO categories(business_id, name, parent_id) VALUES ($1,$2,$3) RETURNING id', [B, n, parentId || null])).id);
        return cats.get(key);
      };
      for (const [i, r] of table.rows.entries()) {
        if (i >= 10000) { note(out.errors, 0, 'Only the first 10,000 rows were read.'); break; }
        const rowNo = table.headerRow + i + 1;
        const g = (f) => cell(r, table.ix, f);
        if (!Object.keys(table.ix).some((f) => text(g(f)))) continue; // blank row
        out.total++;
        await c.q('SAVEPOINT row');
        try {
          let res;
          if (kind === 'items') res = await db.actor.as('import', () => importItem(c, req, g, catId, mode, table.prefixes, (m) => note(out.warnings, rowNo, m)));
          else if (kind === 'parties') res = await importParty(c, req, g, mode);
          else res = await importExpense(c, req, g);
          out[res.status]++;
          show(rowNo, res.status, res.label);
          await c.q('RELEASE SAVEPOINT row');
        } catch (e) {
          await c.q('ROLLBACK TO SAVEPOINT row');
          if (!(e instanceof AppError)) console.error('[import]', e);
          out.skipped++;
          const msg = e instanceof AppError ? e.message : 'Could not be saved.';
          note(out.errors, rowNo, msg);
          show(rowNo, 'error', msg);
        }
      }
      if (dryRun) throw new DryRun();
    });
  } catch (e) { if (!(e instanceof DryRun)) throw e; }
  out.dryRun = !!dryRun;
  return out;
}

async function importItem(c, req, g, catId, mode, prefixes, warn) {
  const B = req.biz.id;
  const category = text(g('category'));
  const b = {
    name: text(g('name')), code: text(g('code')), categoryId: await catId(category ? numis.canon(numis.CATEGORIES, category) : ''),
    subcategoryId: undefined,
    region: text(g('region')), country: text(g('country')), denomination: text(g('denomination')), yearSeries: text(g('yearSeries')),
    governor: text(g('governor')), serialNo: text(g('serialNo')), fancyType: text(g('fancyType')), grade: text(g('grade')),
    costPrice: number(g('costPrice'), 'cost_price'), salePrice: number(g('salePrice'), 'selling_price'), minStock: number(g('minStock'), 'min_stock'),
    location: text(g('location')), imageRef: text(g('imageRef')), notes: text(g('notes')), description: text(g('description')), unit: text(g('unit')) || undefined,
    active: yes(g('active'))
  };
  const subName = text(g('subcategory'));
  if (subName) { if (!b.categoryId) throw bad('sub_category needs a category.'); b.subcategoryId = await catId(subName, b.categoryId); }
  const qty = number(g('qty'), 'qty');
  if (qty !== undefined && qty < 0) throw bad('qty cannot be negative.');
  if (/banknote|note/i.test(category) && !b.serialNo) warn('Banknote without serial_no.');
  if (b.fancyType === 'None') b.fancyType = '';
  if (!b.name) b.name = numis.autoName({ denomination: b.denomination, country: b.country, region: numis.canon(numis.REGIONS, b.region), year_series: b.yearSeries, category: category ? numis.canon(numis.CATEGORIES, category) : '' });
  // same code = same item; without a code, the same name + serial number counts as the same item
  // an old ID (before "change item IDs to the new format") still finds its product
  const existing = b.code ? await c.one(`SELECT id, stock, code FROM items WHERE business_id = $1 AND (lower(code) = lower($2) OR lower(legacy_code) = lower($2))
      ORDER BY (lower(code) = lower($2)) DESC, id LIMIT 1`, [B, b.code])
    : b.name ? await c.one(`SELECT id, stock, code FROM items WHERE business_id = $1 AND lower(name) = lower($2) AND lower(serial_no) = lower($3) ORDER BY id LIMIT 1`, [B, b.name, b.serialNo]) : null;
  if (existing && !b.code) b.code = existing.code;
  if (existing) {
    if (mode !== 'update') return { status: 'skipped', label: `${existing.code || b.code} already exists` };
    const given = Object.fromEntries(Object.entries(b).filter(([k, x]) => x !== undefined && x !== '' && k !== 'code'));
    const o = itemInput(given, true);
    const keys = Object.keys(o);
    if (keys.length) await c.q(`UPDATE items SET ${keys.map((k, n) => `${k} = $${n + 3}`).join(', ')}, updated_at = now() WHERE business_id = $1 AND id = $2`, [B, existing.id, ...keys.map((k) => o[k])]);
    if (qty !== undefined && Math.abs(qty - Number(existing.stock)) > 0.0005) {
      const diff = v.round3(qty - Number(existing.stock));
      await c.q(`INSERT INTO stock_adjustments(business_id, item_id, qty, reason, date, created_by) VALUES ($1,$2,$3,'Excel import', CURRENT_DATE, $4)`, [B, existing.id, diff, req.user.id]);
      await c.q('UPDATE items SET stock = $3 WHERE business_id = $1 AND id = $2', [B, existing.id, qty]);
    }
    return { status: 'updated', label: b.code };
  }
  if (!b.name && !b.denomination) throw bad('name (or denomination) is empty.');
  const id = await createItem(c, B, req.user.id, { ...b, openingStock: qty || 0 }, { prefixes });
  const row = await c.one('SELECT code, name FROM items WHERE id = $1', [id]);
  return { status: 'created', label: `${row.code} · ${row.name}` };
}

async function importParty(c, req, g, mode) {
  const B = req.biz.id;
  const typeRaw = text(g('type')).toLowerCase();
  const b = {
    name: text(g('name')), type: /vend|supp|seller/.test(typeRaw) ? 'vendor' : /both/.test(typeRaw) ? 'both' : 'customer',
    phone: text(g('phone')), email: text(g('email')), address: text(g('address')), gstin: text(g('gstin')).toUpperCase(),
    openingBalance: number(g('openingBalance'), 'opening_balance'), notes: text(g('notes')), active: yes(g('active'))
  };
  if (!b.name) throw bad('name is empty.');
  const existing = await c.one(`SELECT id FROM parties WHERE business_id = $1 AND lower(name) = lower($2) AND ($3 = '' OR phone = '' OR phone = $3) ORDER BY id LIMIT 1`, [B, b.name, b.phone]);
  if (existing) {
    if (mode !== 'update') return { status: 'skipped', label: `${b.name} already exists` };
    const given = Object.fromEntries(Object.entries(b).filter(([k, x]) => x !== undefined && x !== '' && (k !== 'type' || typeRaw)));
    const o = partyInput(given, true);
    const keys = Object.keys(o);
    if (keys.length) await c.q(`UPDATE parties SET ${keys.map((k, n) => `${k} = $${n + 3}`).join(', ')}, updated_at = now() WHERE business_id = $1 AND id = $2`, [B, existing.id, ...keys.map((k) => o[k])]);
    return { status: 'updated', label: b.name };
  }
  const o = partyInput(b, false);
  await c.q(`INSERT INTO parties(business_id, type, name, phone, email, address, gstin, opening_balance, notes, active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [B, o.type, o.name, o.phone, o.email, o.address, o.gstin, o.opening_balance, o.notes, o.active]);
  return { status: 'created', label: o.name };
}

async function importExpense(c, req, g) {
  const o = expenseInput({ date: toDate(g('date')), category: text(g('category')), amount: number(g('amount'), 'amount'), mode: text(g('mode')).toLowerCase(), note: text(g('note')) });
  await c.q('INSERT INTO expenses(business_id, category, amount, date, mode, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)', [req.biz.id, o.category, o.amount, o.date, o.mode, o.note, req.user.id]);
  return { status: 'created', label: `${o.date} · ${o.category} · ${o.amount}` };
}

module.exports = { readTable, run, COLUMNS, key };
