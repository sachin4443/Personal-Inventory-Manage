'use strict';
/* Phase 2 step 1: places and the one-time "free-text locations → places" step (preview → approve → run → undo). */
const crypto = require('crypto');
const { bad, conflict, notFound } = require('../lib/errors');

const KINDS = ['branch', 'vault', 'shelf', 'box', 'album', 'page', 'drawer', 'consignment', 'other'];
const KIND_WORDS = { vault: 'vault', locker: 'vault', safe: 'vault', shelf: 'shelf', rack: 'shelf', box: 'box', tray: 'box', album: 'album', folder: 'album',
  binder: 'album', page: 'page', pg: 'page', drawer: 'drawer', consignment: 'consignment', branch: 'branch', store: 'branch', shop: 'branch' };
const kindOf = (name) => KIND_WORDS[String(name).trim().toLowerCase().split(/[\s\d#-]+/)[0]] || 'other';
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
/** "Album 3, Page 2" / "Vault A > Box 1" / "Shelf 2 / Tray 4" → ['Album 3', 'Page 2'] */
const split = (text) => clean(text).split(/\s*(?:›|>|\/|,|\|)\s*/).map(clean).filter(Boolean).slice(0, 6).map((x) => x.slice(0, 80));

async function all(c, bizId) {
  return (await c.many(`SELECT p.id, p.parent_id, p.name, p.kind, p.notes, p.active, place_path(p.id) AS path,
      (SELECT count(*)::int FROM items i WHERE i.place_id = p.id) AS items,
      (SELECT count(*)::int FROM items i WHERE i.place_id = p.id AND i.stock > 0) AS in_stock,
      (SELECT count(*)::int FROM places k WHERE k.parent_id = p.id) AS children
    FROM places p WHERE p.business_id = $1 ORDER BY place_path(p.id)`, [bizId]))
    .map((p) => ({ ...p, id: Number(p.id), parent_id: p.parent_id ? Number(p.parent_id) : null }));
}

async function input(c, bizId, b, id) {
  const name = clean(b.name).slice(0, 80);
  if (!name) throw bad('Name is required.');
  if (/[›>]/.test(name)) throw bad('A name cannot contain › or >. Choose the place it is inside instead.');
  const kind = KINDS.includes(b.kind) ? b.kind : kindOf(name);
  let parent = b.parentId ? Number(b.parentId) : null;
  if (parent) {
    const p = await c.one('SELECT id FROM places WHERE business_id = $1 AND id = $2', [bizId, parent]);
    if (!p) throw bad('Unknown place to put it in.');
    if (id) { // no loops: the new parent may not be this place or inside it
      const loop = await c.one(`WITH RECURSIVE up(id, parent_id) AS (SELECT id, parent_id FROM places WHERE id = $1
        UNION ALL SELECT p.id, p.parent_id FROM places p JOIN up ON p.id = up.parent_id) SELECT 1 FROM up WHERE id = $2`, [parent, id]);
      if (loop) throw bad('A place cannot be put inside itself.');
    }
  } else parent = null;
  return { name, kind, parent, notes: clean(b.notes).slice(0, 300), active: b.active === undefined ? true : !!b.active };
}

async function create(c, bizId, userId, b) {
  const o = await input(c, bizId, b, null);
  const dup = await c.one('SELECT id FROM places WHERE business_id = $1 AND COALESCE(parent_id, 0) = COALESCE($2::bigint, 0) AND lower(name) = lower($3)', [bizId, o.parent, o.name]);
  if (dup) throw conflict(`"${o.name}" already exists there.`);
  const r = await c.one('INSERT INTO places(business_id, parent_id, name, kind, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [bizId, o.parent, o.name, o.kind, o.notes, userId]);
  return Number(r.id);
}

async function update(c, bizId, id, b) {
  if (!await c.one('SELECT 1 FROM places WHERE business_id = $1 AND id = $2', [bizId, id])) throw notFound('Place not found.');
  const o = await input(c, bizId, b, id);
  const dup = await c.one('SELECT id FROM places WHERE business_id = $1 AND COALESCE(parent_id, 0) = COALESCE($2::bigint, 0) AND lower(name) = lower($3) AND id <> $4', [bizId, o.parent, o.name, id]);
  if (dup) throw conflict(`"${o.name}" already exists there.`);
  await c.q('UPDATE places SET name = $3, kind = $4, parent_id = $5, notes = $6, active = $7 WHERE business_id = $1 AND id = $2', [bizId, id, o.name, o.kind, o.parent, o.notes, o.active]);
}

/** Only an empty place can be deleted; otherwise hide it (active = false). */
async function remove(c, bizId, id) {
  const p = await c.one(`SELECT (SELECT count(*)::int FROM items WHERE place_id = $2) AS items, (SELECT count(*)::int FROM places WHERE parent_id = $2) AS children
    FROM places WHERE business_id = $1 AND id = $2`, [bizId, id]);
  if (!p) throw notFound('Place not found.');
  if (p.items || p.children) throw conflict(`This place still has ${p.items ? p.items + ' product(s)' : ''}${p.items && p.children ? ' and ' : ''}${p.children ? p.children + ' place(s) inside' : ''}. Move them first, or hide the place instead.`);
  await c.q('DELETE FROM places WHERE business_id = $1 AND id = $2', [bizId, id]);
}

/** Finds the place at this path, or says which parts would be new. */
async function resolvePath(c, bizId, parts, made) {
  let parent = null; const missing = [];
  for (const [n, name] of parts.entries()) {
    const key = parts.slice(0, n + 1).join(' › ').toLowerCase();
    if (made && made.has(key)) { parent = made.get(key); continue; }
    const row = parent === undefined ? null : await c.one('SELECT id FROM places WHERE business_id = $1 AND COALESCE(parent_id, 0) = COALESCE($2::bigint, 0) AND lower(name) = lower($3)', [bizId, parent, name]);
    if (row) parent = Number(row.id); else { missing.push(parts.slice(0, n + 1).join(' › ')); parent = undefined; }
  }
  return { id: parent === undefined ? null : parent, missing };
}

/** What the "locations → places" step would do. Only products without a place and with location text. */
async function plan(c, bizId) {
  const rows = await c.many(`SELECT id, location FROM items WHERE business_id = $1 AND place_id IS NULL AND btrim(location) <> '' ORDER BY id`, [bizId]);
  const groups = new Map();
  for (const r of rows) {
    const parts = split(r.location);
    if (!parts.length) continue;
    const path = parts.join(' › ');
    const key = path.toLowerCase();
    if (!groups.has(key)) groups.set(key, { path, parts, texts: new Set(), items: [] });
    groups.get(key).texts.add(clean(r.location)); groups.get(key).items.push(Number(r.id));
  }
  const lines = []; const newPlaces = new Set();
  for (const g of [...groups.values()].sort((a, b) => a.path.localeCompare(b.path))) {
    const { missing } = await resolvePath(c, bizId, g.parts);
    missing.forEach((m) => newPlaces.add(m));
    lines.push({ path: g.path, texts: [...g.texts].slice(0, 5), count: g.items.length, isNew: missing.length > 0, items: g.items });
  }
  const hash = crypto.createHash('sha256').update(JSON.stringify(lines.map((l) => [l.path, l.items]))).digest('hex').slice(0, 24);
  return { lines: lines.map(({ items, ...l }) => l), newPlaces: [...newPlaces].sort(), products: rows.length, hash, _lines: lines };
}

async function run(c, bizId, userId, hash) {
  await c.q('SELECT pg_advisory_xact_lock(hashtext($1))', ['places:' + bizId]);
  await c.q('SELECT id FROM items WHERE business_id = $1 FOR UPDATE', [bizId]);
  const p = await plan(c, bizId);
  if (p.hash !== hash) throw conflict('Products or places changed since the preview. Please look at the new preview and run it again.');
  if (!p._lines.length) throw conflict('Nothing to change.');
  const made = new Map(); const created = []; const items = [];
  for (const l of p._lines) {
    const parts = split(l.path);
    let parent = null;
    for (const [n, name] of parts.entries()) {
      const key = parts.slice(0, n + 1).join(' › ').toLowerCase();
      if (made.has(key)) { parent = made.get(key); continue; }
      const row = await c.one('SELECT id FROM places WHERE business_id = $1 AND COALESCE(parent_id, 0) = COALESCE($2::bigint, 0) AND lower(name) = lower($3)', [bizId, parent, name]);
      if (row) parent = Number(row.id);
      else {
        parent = Number((await c.one('INSERT INTO places(business_id, parent_id, name, kind, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [bizId, parent, name, kindOf(name), userId])).id);
        created.push(parent);
      }
      made.set(key, parent);
    }
    await c.q('UPDATE items SET place_id = $3, updated_at = now() WHERE business_id = $1 AND id = ANY($2::bigint[]) AND place_id IS NULL', [bizId, l.items, parent]);
    for (const id of l.items) items.push({ id, place: parent });
  }
  const r = await c.one('INSERT INTO place_runs(business_id, created_by, items, created) VALUES ($1,$2,$3,$4) RETURNING id', [bizId, userId, JSON.stringify(items), JSON.stringify(created)]);
  return { runId: Number(r.id), products: items.length, newPlaces: created.length };
}

/** Takes the places away again from products that still have the place this run gave them; removes the places it made
    when they are empty. Products moved by hand since are left alone and listed. */
async function undo(c, bizId, runId, userId) {
  await c.q('SELECT pg_advisory_xact_lock(hashtext($1))', ['places:' + bizId]);
  const r = await c.one('SELECT * FROM place_runs WHERE business_id = $1 AND id = $2 FOR UPDATE', [bizId, runId]);
  if (!r) throw notFound('Run not found.');
  if (r.undone_at) throw conflict('This run was already undone.');
  let restored = 0; let moved = 0;
  for (const x of r.items) {
    const u = await c.q('UPDATE items SET place_id = NULL, updated_at = now() WHERE business_id = $1 AND id = $2 AND place_id = $3', [bizId, x.id, x.place]);
    if (u.rowCount) restored++; else moved++;
  }
  let removed = 0; let kept = 0;
  for (const id of [...r.created].reverse()) {
    const busy = await c.one('SELECT (SELECT count(*) FROM items WHERE place_id = $1) + (SELECT count(*) FROM places WHERE parent_id = $1) AS n', [id]);
    if (Number(busy.n)) { kept++; continue; }
    await c.q('DELETE FROM places WHERE business_id = $1 AND id = $2', [bizId, id]); removed++;
  }
  await c.q('UPDATE place_runs SET undone_at = now(), undone_by = $3 WHERE business_id = $1 AND id = $2', [bizId, runId, userId]);
  return { restored, moved, removed, kept };
}

async function runs(c, bizId) {
  return (await c.many(`SELECT r.id, r.created_at, r.undone_at, jsonb_array_length(r.items) AS products, jsonb_array_length(r.created) AS places, u.name AS by_name
    FROM place_runs r LEFT JOIN users u ON u.id = r.created_by WHERE r.business_id = $1 ORDER BY r.id DESC LIMIT 20`, [bizId]))
    .map((x) => ({ ...x, id: Number(x.id), products: Number(x.products), places: Number(x.places) }));
}

module.exports = { KINDS, kindOf, split, all, create, update, remove, plan, run, undo, runs };
