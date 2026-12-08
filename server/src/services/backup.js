'use strict';
/** Per-business backups: data.json plus a copy of the uploaded files, kept in DATA_DIR/backups/<business>/. */
const fs = require('fs');
const path = require('path');
const db = require('../db');
const files = require('./files');
const settings = require('./settings');

// Insert order (parents first). txn_lines are selected through txns.
const TABLES = ['categories', 'parties', 'items', 'txns', 'txn_lines', 'payments', 'expenses', 'stock_adjustments', 'files', 'reminders', 'public_links', 'orders', 'counters'];

async function snapshot(c, bizId) {
  const data = {};
  for (const t of TABLES) {
    if (t === 'txn_lines') data[t] = await c.many('SELECT l.* FROM txn_lines l JOIN txns t ON t.id = l.txn_id WHERE t.business_id = $1 ORDER BY l.id', [bizId]);
    else data[t] = await c.many(`SELECT * FROM ${t} WHERE business_id = $1`, [bizId]);
  }
  data.business = await c.one('SELECT * FROM businesses WHERE id = $1', [bizId]);
  return data;
}

function copyFileSafe(from, to) {
  try { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); return true; } catch (e) { return false; }
}

async function create(bizId, kind, userId) {
  const data = await db.tx(async (c) => { await c.q('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ'); return snapshot(c, bizId); });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
  const name = `${stamp}-${kind}`;
  const rel = path.join('backups', String(bizId), name);
  const dir = files.abs(rel);
  fs.mkdirSync(dir, { recursive: true });
  let copied = 0;
  for (const f of data.files) {
    for (const p of [f.path, f.thumb_path]) if (p && copyFileSafe(files.abs(p), path.join(dir, 'files', p))) copied++;
  }
  const json = JSON.stringify({ format: 'seetaram-hisab-backup', version: 1, createdAt: new Date().toISOString(), businessId: bizId, data });
  fs.writeFileSync(path.join(dir, 'data.json'), json);
  const size = Buffer.byteLength(json);
  const row = await db.one(`INSERT INTO backups(business_id, kind, name, path, size, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [bizId, kind, name, rel, size, userId || null]);
  await prune(bizId);
  return { ...row, filesCopied: copied, counts: Object.fromEntries(TABLES.map((t) => [t, data[t].length])) };
}

async function prune(bizId) {
  const keep = Math.max(3, Number((await settings.get('features')).backupKeep) || 14);
  const old = await db.many(`SELECT id, path FROM backups WHERE business_id = $1 AND kind = 'auto' ORDER BY id DESC OFFSET $2`, [bizId, keep]);
  for (const b of old) {
    try { fs.rmSync(files.abs(b.path), { recursive: true, force: true }); } catch (e) { /* ignore */ }
    await db.q('DELETE FROM backups WHERE id = $1', [b.id]);
  }
}

async function restore(bizId, backupId) {
  const b = await db.one('SELECT * FROM backups WHERE id = $1 AND business_id = $2', [backupId, bizId]);
  if (!b) return null;
  const dir = files.abs(b.path);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'data.json'), 'utf8'));
  if (doc.format !== 'seetaram-hisab-backup' || Number(doc.businessId) !== Number(bizId)) throw new Error('This backup belongs to another business.');
  const data = doc.data;
  const oldFiles = await db.tx(async (c) => {
    const before = await c.many('SELECT path, thumb_path FROM files WHERE business_id = $1', [bizId]);
    for (const t of [...TABLES].reverse()) {
      if (t === 'txn_lines') await c.q('DELETE FROM txn_lines WHERE txn_id IN (SELECT id FROM txns WHERE business_id = $1)', [bizId]);
      else await c.q(`DELETE FROM ${t} WHERE business_id = $1`, [bizId]);
    }
    for (const t of TABLES) {
      const rows = data[t] || [];
      if (!rows.length) continue;
      for (let i = 0; i < rows.length; i += 500) {
        // only the columns in the backup, so columns added later (older backups) get their defaults
        const cols = (await c.many(`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1`, [t]))
          .map((x) => x.column_name).filter((col) => Object.prototype.hasOwnProperty.call(rows[0], col)).map((col) => `"${col}"`).join(', ');
        await c.q(`INSERT INTO ${t} (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::${t}, $1::jsonb)`, [JSON.stringify(rows.slice(i, i + 500))]);
      }
      if (t !== 'counters') await c.q(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), GREATEST((SELECT COALESCE(max(id), 1) FROM ${t}), 1))`);
    }
    return before;
  });
  // files: put back the copies; remove files that no longer belong to any row
  const keep = new Set();
  for (const f of data.files || []) for (const p of [f.path, f.thumb_path]) if (p) { keep.add(p); if (!fs.existsSync(files.abs(p))) copyFileSafe(path.join(dir, 'files', p), files.abs(p)); }
  for (const f of oldFiles) for (const p of [f.path, f.thumb_path]) if (p && !keep.has(p)) files.removeQuiet(p);
  return { restored: Object.fromEntries(TABLES.map((t) => [t, (data[t] || []).length])), backup: b.name };
}

async function remove(bizId, backupId) {
  const b = await db.one('DELETE FROM backups WHERE id = $1 AND business_id = $2 RETURNING path', [backupId, bizId]);
  if (b) { try { fs.rmSync(files.abs(b.path), { recursive: true, force: true }); } catch (e) { /* ignore */ } }
  return !!b;
}

module.exports = { create, restore, remove, prune, snapshot, TABLES };
