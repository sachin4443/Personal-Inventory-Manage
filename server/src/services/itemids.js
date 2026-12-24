'use strict';
/* Item IDs (Phase 1 step 3): PREFIX-000001 by category + region, never reused.
   "Change item IDs to the new format": preview → owner runs it (only if nothing changed since the preview) → undo. */
const crypto = require('crypto');
const numis = require('../lib/numis');
const { conflict, notFound } = require('../lib/errors');

const RE_NEW = /^([A-Z]{2,5})-(\d{6})$/;

/** Is this code retired (it belonged to another product that was deleted or renamed)? */
async function isRetired(c, bizId, code, itemId) {
  const r = await c.one('SELECT item_id FROM retired_codes WHERE business_id = $1 AND lower(code) = lower($2)', [bizId, code]);
  return !!r && (!itemId || Number(r.item_id) !== Number(itemId));
}
async function assertUsable(c, bizId, code, itemId) {
  if (await isRetired(c, bizId, code, itemId)) throw conflict(`ID "${code}" belonged to a deleted or renamed product and is never used again.`);
}
const taken = async (c, bizId, code) => !!(await c.one(
  `SELECT 1 FROM items WHERE business_id = $1 AND lower(code) = lower($2)
   UNION ALL SELECT 1 FROM retired_codes WHERE business_id = $1 AND lower(code) = lower($2) LIMIT 1`, [bizId, code]));

/** The list of changes the re-ID run would make, in a fixed order, and a fingerprint of it. Reserves nothing. */
async function plan(c, bizId) {
  const rows = await c.many(`SELECT i.id, i.code, i.name, i.region, c.name AS category FROM items i
    LEFT JOIN categories c ON c.id = i.category_id WHERE i.business_id = $1 ORDER BY i.id`, [bizId]);
  const next = {}; const changes = []; const skipped = []; let ok = 0;
  for (const r of rows) {
    const prefix = numis.prefixFor(r.category, r.region);
    if (!prefix) { skipped.push({ id: Number(r.id), name: r.name, code: r.code, reason: !r.category ? 'No category' : !r.region ? 'No region' : `No ID prefix for ${r.category} · ${r.region}` }); continue; }
    const m = RE_NEW.exec(r.code || '');
    if (m && m[1] === prefix) { ok++; continue; }
    if (next[prefix] === undefined) {
      const ctr = await c.one('SELECT next_value FROM counters WHERE business_id = $1 AND key = $2', [bizId, 'code:' + prefix]);
      next[prefix] = Number(ctr ? ctr.next_value : 1);
    }
    let to;
    for (;;) { to = `${prefix}-${String(next[prefix]++).padStart(6, '0')}`; if (!await taken(c, bizId, to)) break; }
    changes.push({ id: Number(r.id), name: r.name, from: r.code, to });
  }
  const hash = crypto.createHash('sha256').update(JSON.stringify(changes.map((x) => [x.id, x.from, x.to]))).digest('hex').slice(0, 24);
  return { changes, skipped, ok, hash };
}

/** Runs the change exactly as previewed (hash must match), in one transaction. */
async function run(c, bizId, userId, hash) {
  await c.q('SELECT pg_advisory_xact_lock(hashtext($1))', ['reid:' + bizId]);
  await c.q('SELECT id FROM items WHERE business_id = $1 FOR UPDATE', [bizId]);
  const p = await plan(c, bizId);
  if (p.hash !== hash) throw conflict('Products changed since the preview. Please look at the new preview and run it again.');
  if (!p.changes.length) throw conflict('Nothing to change.');
  const changes = [];
  for (const x of p.changes) {
    const r = await c.one(`UPDATE items SET legacy_code = CASE WHEN legacy_code = '' THEN code ELSE legacy_code END, code = $3, updated_at = now()
      WHERE business_id = $1 AND id = $2 RETURNING legacy_code`, [bizId, x.id, x.to]);
    changes.push({ id: x.id, from: x.from, to: x.to, legacyBefore: r.legacy_code === x.from ? '' : r.legacy_code });
  }
  // counters move past every number used, so no later product gets one of them
  const top = {};
  for (const x of changes) { const m = RE_NEW.exec(x.to); top[m[1]] = Math.max(top[m[1]] || 0, Number(m[2])); }
  for (const [prefix, n] of Object.entries(top)) {
    await c.q(`INSERT INTO counters(business_id, key, next_value) VALUES ($1,$2,$3)
      ON CONFLICT (business_id, key) DO UPDATE SET next_value = GREATEST(counters.next_value, EXCLUDED.next_value)`, [bizId, 'code:' + prefix, n + 1]);
  }
  const runRow = await c.one('INSERT INTO reid_runs(business_id, created_by, changes) VALUES ($1,$2,$3) RETURNING id, created_at', [bizId, userId, JSON.stringify(changes)]);
  return { runId: Number(runRow.id), changed: changes.length, skipped: p.skipped.length };
}

/** Puts the old IDs back. A product whose ID was changed again by hand since the run is left alone and listed. The new IDs stay retired. */
async function undo(c, bizId, runId, userId) {
  await c.q('SELECT pg_advisory_xact_lock(hashtext($1))', ['reid:' + bizId]);
  const r = await c.one('SELECT * FROM reid_runs WHERE business_id = $1 AND id = $2 FOR UPDATE', [bizId, runId]);
  if (!r) throw notFound('Run not found.');
  if (r.undone_at) throw conflict('This run was already undone.');
  let restored = 0; const left = [];
  for (const x of r.changes) {
    const cur = await c.one('SELECT code FROM items WHERE business_id = $1 AND id = $2 FOR UPDATE', [bizId, x.id]);
    if (!cur) { left.push({ id: x.id, code: x.to, reason: 'Product deleted' }); continue; }
    if (cur.code !== x.to) { left.push({ id: x.id, code: cur.code, reason: 'ID changed again since' }); continue; }
    const clash = await c.one('SELECT 1 FROM items WHERE business_id = $1 AND lower(code) = lower($2) AND id <> $3', [bizId, x.from, x.id]);
    if (clash) { left.push({ id: x.id, code: cur.code, reason: `Old ID ${x.from} is used by another product` }); continue; }
    await c.q('UPDATE items SET code = $3, legacy_code = $4, updated_at = now() WHERE business_id = $1 AND id = $2', [bizId, x.id, x.from, x.legacyBefore || '']);
    restored++;
  }
  await c.q('UPDATE reid_runs SET undone_at = now(), undone_by = $3 WHERE business_id = $1 AND id = $2', [bizId, runId, userId]);
  return { restored, left };
}

async function runs(c, bizId) {
  return (await c.many(`SELECT r.id, r.created_at, r.undone_at, jsonb_array_length(r.changes) AS changed, u.name AS by_name
    FROM reid_runs r LEFT JOIN users u ON u.id = r.created_by WHERE r.business_id = $1 ORDER BY r.id DESC LIMIT 20`, [bizId]))
    .map((x) => ({ ...x, id: Number(x.id), changed: Number(x.changed) }));
}

module.exports = { isRetired, assertUsable, plan, run, undo, runs };
