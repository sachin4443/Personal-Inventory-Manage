'use strict';
/** Per-business backups: data.json plus a copy of the uploaded files, kept in DATA_DIR/backups/<business>/. */
const fs = require('fs');
const path = require('path');
const db = require('../db');
const files = require('./files');
const crypto = require('crypto');
const settings = require('./settings');

// Insert order (parents first). txn_lines are selected through txns.
// Since Phase 1 also: item ID history, product history, reference library, grading guide, AI reads and suggestions.
const TABLES = ['categories', 'parties', 'places', 'items', 'place_runs', 'retired_codes', 'reid_runs', 'item_versions', 'txns', 'txn_lines', 'payments', 'expenses', 'stock_adjustments',
  'files', 'reminders', 'public_links', 'orders', 'order_holds', 'ref_entries', 'grade_guide', 'ai_runs', 'ai_proposals',
  'stocktakes', 'stocktake_expected', 'stocktake_scans', 'stocktake_lines', 'documents', 'offer_proposals', 'leads', 'lead_events', 'chat_threads', 'chat_messages', 'market_prices', 'transfers', 'transfer_lines', 'counters'];
// tables without business_id: selected and emptied through their parent
const CHILD = { txn_lines: ['txn_id', 'txns'], stocktake_expected: ['stocktake_id', 'stocktakes'], stocktake_scans: ['stocktake_id', 'stocktakes'], stocktake_lines: ['stocktake_id', 'stocktakes'], lead_events: ['lead_id', 'leads'], chat_messages: ['thread_id', 'chat_threads'], transfer_lines: ['transfer_id', 'transfers'] };
const NO_ID = new Set(['counters', 'retired_codes', 'stocktake_expected']);
// tables that triggers on items also write to: emptied again just before their rows go back
const TRIGGER_FED = new Set(['retired_codes', 'item_versions']);
const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

async function snapshot(c, bizId) {
  const data = {};
  for (const t of TABLES) {
    if (CHILD[t]) data[t] = await c.many(`SELECT l.* FROM ${t} l JOIN ${CHILD[t][1]} t ON t.id = l.${CHILD[t][0]} WHERE t.business_id = $1`, [bizId]);
    // a place goes back after the place it is inside
    else if (t === 'places') data[t] = await c.many(`SELECT * FROM places WHERE business_id = $1 ORDER BY length(place_path(id)) - length(replace(place_path(id), ' › ', '')), id`, [bizId]);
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
  let copied = 0; const sums = {}; const missing = [];
  for (const f of data.files) {
    for (const p of [f.path, f.thumb_path]) {
      if (!p) continue;
      const to = path.join(dir, 'files', p);
      if (copyFileSafe(files.abs(p), to)) { copied++; sums[p] = sha256File(to); } else missing.push(p);
    }
  }
  const json = JSON.stringify({ format: 'seetaram-hisab-backup', version: 1, createdAt: new Date().toISOString(), businessId: bizId, data });
  fs.writeFileSync(path.join(dir, 'data.json'), json);
  const counts = Object.fromEntries(TABLES.map((t) => [t, data[t].length]));
  // manifest: what the restore test checks the backup against
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ format: 'seetaram-hisab-manifest', version: 1, dataSha256: crypto.createHash('sha256').update(json).digest('hex'),
    counts, files: sums, missingAtBackup: missing }, null, 1));
  const size = Buffer.byteLength(json);
  const row = await db.one(`INSERT INTO backups(business_id, kind, name, path, size, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [bizId, kind, name, rel, size, userId || null]);
  await copyOffsite(row, dir);
  await prune(bizId);
  return { ...row, filesCopied: copied, counts };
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
      if (CHILD[t]) await c.q(`DELETE FROM ${t} WHERE ${CHILD[t][0]} IN (SELECT id FROM ${CHILD[t][1]} WHERE business_id = $1)`, [bizId]);
      else await c.q(`DELETE FROM ${t} WHERE business_id = $1`, [bizId]);
    }
    for (const t of TABLES) {
      if (TRIGGER_FED.has(t)) await c.q(`DELETE FROM ${t} WHERE business_id = $1`, [bizId]);
      const rows = data[t] || [];
      if (!rows.length) continue;
      for (let i = 0; i < rows.length; i += 500) {
        // only the columns in the backup, so columns added later (older backups) get their defaults
        const cols = (await c.many(`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1`, [t]))
          .map((x) => x.column_name).filter((col) => Object.prototype.hasOwnProperty.call(rows[0], col)).map((col) => `"${col}"`).join(', ');
        await c.q(`INSERT INTO ${t} (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::${t}, $1::jsonb)`, [JSON.stringify(rows.slice(i, i + 500))]);
      }
      if (!NO_ID.has(t)) await c.q(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), GREATEST((SELECT COALESCE(max(id), 1) FROM ${t}), 1))`);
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

/** Optional second copy of every backup in a folder the admin chose (second disk, cloud-drive folder). */
let secretKey = '';
function init(cfg) { secretKey = cfg.secretKey; }
const backupKey = () => crypto.createHash('sha256').update('sh-backup:' + secretKey).digest();
/** "SHBK1" + iv(12) + tag(16) + ciphertext */
function sealBackup(buf) {
  if (!secretKey) throw new Error('SECRET_KEY is not set');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', backupKey(), iv);
  const enc = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([Buffer.from('SHBK1'), iv, c.getAuthTag(), enc]);
}
function openBackup(buf) {
  if (buf.subarray(0, 5).toString() !== 'SHBK1') throw new Error('not an encrypted backup');
  const d = crypto.createDecipheriv('aes-256-gcm', backupKey(), buf.subarray(5, 17));
  d.setAuthTag(buf.subarray(17, 33));
  return Buffer.concat([d.update(buf.subarray(33)), d.final()]);
}

async function copyOffsite(row, dir) {
  const to = String((await settings.get('features')).backupCopyDir || '').trim();
  if (!to) return;
  const dest = path.join(to, String(row.business_id), row.name);
  try {
    fs.mkdirSync(dest, { recursive: true });
    // the copy leaves this server (USB disk, network or cloud folder): data.json (names, phones, addresses, prices) goes
    // encrypted as data.json.enc (AES-256-GCM, key from SECRET_KEY in config.env); photos are copied as they are.
    // To restore from it: node src/cli.js decrypt-backup <folder>  (needs the same config.env)
    fs.cpSync(dir, dest, { recursive: true, filter: (src) => path.basename(src) !== 'data.json' });
    fs.writeFileSync(path.join(dest, 'data.json.enc'), sealBackup(fs.readFileSync(path.join(dir, 'data.json'))));
    await db.q(`UPDATE backups SET copied_to = $2, copy_error = '' WHERE id = $1`, [row.id, dest]);
  } catch (e) {
    console.error('[backup] off-site copy failed:', e.message);
    await db.q(`UPDATE backups SET copy_error = $2 WHERE id = $1`, [row.id, String(e.message).slice(0, 300)]);
  }
}

/**
 * Restore test: loads a backup into a separate, temporary schema of the database (never the live tables), with the
 * real column types, then compares row counts with the manifest and checks every file's SHA-256. The live data is not
 * touched. Returns { ok, summary, details } and records the result.
 */
async function restoreTest(bizId, { backupId, userId, trigger = 'manual' } = {}) {
  const t0 = Date.now();
  const b = backupId ? await db.one('SELECT * FROM backups WHERE id = $1 AND business_id = $2', [backupId, bizId])
    : await db.one('SELECT * FROM backups WHERE business_id = $1 ORDER BY id DESC LIMIT 1', [bizId]);
  const problems = []; const details = { tables: {}, files: { checked: 0, ok: 0 } };
  const fail = (m) => { if (problems.length < 50) problems.push(m); };
  if (!b) fail('There is no backup to test yet.');
  let doc = null; let manifest = null; let raw = '';
  const dir = b ? files.abs(b.path) : '';
  if (b) {
    try { raw = fs.readFileSync(path.join(dir, 'data.json'), 'utf8'); doc = JSON.parse(raw); } catch (e) { fail('data.json cannot be read: ' + e.message.slice(0, 120)); }
    try { manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch (e) { details.noManifest = true; } // older backups have none
    if (doc && (doc.format !== 'seetaram-hisab-backup' || Number(doc.businessId) !== Number(bizId))) fail('The backup is not for this business.');
    if (manifest && raw && manifest.dataSha256 !== crypto.createHash('sha256').update(raw).digest('hex')) fail('data.json was changed after the backup was made.');
  }
  if (doc && !problems.length) {
    const schema = 'restore_test_' + bizId + '_' + process.pid;
    try {
      await db.tx(async (c) => {
        await c.q(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
        await c.q(`CREATE SCHEMA ${schema}`);
        for (const t of TABLES) {
          const rows = doc.data[t] || [];
          await c.q(`CREATE TABLE ${schema}.${t} (LIKE public.${t} INCLUDING DEFAULTS)`);
          if (rows.length) {
            const cols = (await c.many(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`, [t]))
              .map((x) => x.column_name).filter((col) => Object.prototype.hasOwnProperty.call(rows[0], col)).map((col) => `"${col}"`).join(', ');
            for (let i = 0; i < rows.length; i += 500) {
              await c.q(`INSERT INTO ${schema}.${t} (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::public.${t}, $1::jsonb)`, [JSON.stringify(rows.slice(i, i + 500))]);
            }
          }
          const n = Number((await c.one(`SELECT count(*)::int AS n FROM ${schema}.${t}`)).n);
          const want = manifest && manifest.counts && manifest.counts[t] !== undefined ? Number(manifest.counts[t]) : rows.length;
          details.tables[t] = { restored: n, expected: want };
          if (n !== want) fail(`${t}: ${n} rows restored, ${want} expected.`);
        }
        // links between restored rows: lines → bills, items → categories, files → their owner
        const orphan = await c.one(`SELECT
            (SELECT count(*) FROM ${schema}.txn_lines l WHERE NOT EXISTS (SELECT 1 FROM ${schema}.txns t WHERE t.id = l.txn_id))::int AS lines,
            (SELECT count(*) FROM ${schema}.items i WHERE i.category_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${schema}.categories k WHERE k.id = i.category_id))::int AS cats,
            (SELECT count(*) FROM ${schema}.files f WHERE f.owner_type = 'item' AND NOT EXISTS (SELECT 1 FROM ${schema}.items i WHERE i.id = f.owner_id))::int AS photos`);
        if (orphan.lines) fail(`${orphan.lines} bill lines without their bill.`);
        if (orphan.cats) fail(`${orphan.cats} products with a missing category.`);
        if (orphan.photos) fail(`${orphan.photos} photos without their product.`);
        throw new Error('__rollback__'); // nothing of the test stays in the database
      });
    } catch (e) {
      if (e.message !== '__rollback__') fail('Restore failed: ' + e.message.slice(0, 200));
    } finally {
      await db.q(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
    }
    // files: every file of the backup is there and unchanged
    for (const f of doc.data.files || []) {
      for (const p of [f.path, f.thumb_path]) {
        if (!p) continue;
        if (manifest && (manifest.missingAtBackup || []).includes(p)) continue; // was already missing when backed up
        details.files.checked++;
        const at = path.join(dir, 'files', p);
        if (!fs.existsSync(at)) { fail(`File missing in the backup: ${path.basename(p)}`); continue; }
        if (manifest && manifest.files && manifest.files[p] && manifest.files[p] !== sha256File(at)) { fail(`File changed or damaged: ${path.basename(p)}`); continue; }
        details.files.ok++;
      }
    }
  }
  const ok = !problems.length;
  details.problems = problems;
  const summary = ok ? `Passed: ${Object.values(details.tables).reduce((a, x) => a + x.restored, 0)} rows in ${Object.keys(details.tables).length} tables and ${details.files.ok} files checked${details.noManifest ? ' (older backup without checksums: files only checked for presence)' : ''}.`
    : `Failed: ${problems[0]}${problems.length > 1 ? ` (+${problems.length - 1} more)` : ''}`;
  const row = await db.one(`INSERT INTO backup_tests(business_id, backup_id, backup_name, ok, trigger, summary, details, ms, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, created_at`,
    [bizId, b ? b.id : null, b ? b.name : '', ok, trigger, summary, JSON.stringify(details), Date.now() - t0, userId || null]);
  return { id: Number(row.id), ok, summary, details, backup: b ? b.name : null, at: row.created_at };
}

module.exports = { init, sealBackup, openBackup, create, restore, remove, prune, snapshot, restoreTest, copyOffsite, TABLES };
