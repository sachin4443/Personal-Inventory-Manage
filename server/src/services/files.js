'use strict';
const fs = require('fs');
const path = require('path');
const db = require('../db');

let dataDir = null;
function init(cfg) { dataDir = cfg.dataDir; for (const d of ['uploads', 'backups', 'brand', 'logs', 'tmp']) fs.mkdirSync(path.join(dataDir, d), { recursive: true }); }
const abs = (rel) => path.join(dataDir, rel);
const dir = (name) => path.join(dataDir, name);

function removeQuiet(rel) { if (!rel) return; try { fs.unlinkSync(abs(rel)); } catch (e) { /* already gone */ } }

/** Deletes file rows (and their disk files) matching a WHERE clause on table files. */
async function deleteWhere(c, where, params) {
  const rows = await c.many(`DELETE FROM files WHERE ${where} RETURNING path, thumb_path, original_id`, params);
  // the untouched original goes with its edited photo
  const orig = rows.map((r) => r.original_id).filter(Boolean);
  if (orig.length) rows.push(...await c.many('DELETE FROM files WHERE id = ANY($1::bigint[]) RETURNING path, thumb_path', [orig]));
  return rows; // caller removes from disk after commit
}
function unlinkRows(rows) { for (const r of rows) { removeQuiet(r.path); removeQuiet(r.thumb_path); } }

async function filesFor(businessId, ownerType, ownerId) {
  // originals are not listed on their own: their edited photo carries original_id
  return db.many(`SELECT id, kind, name, mime, size, caption, (thumb_path IS NOT NULL) AS has_thumb, created_at, original_id, meta FROM files
    WHERE business_id = $1 AND owner_type = $2 AND owner_id = $3 AND kind <> 'original' ORDER BY position, id`, [businessId, ownerType, ownerId]);
}

module.exports = { init, abs, dir, removeQuiet, deleteWhere, unlinkRows, filesFor, get dataDir() { return dataDir; } };
