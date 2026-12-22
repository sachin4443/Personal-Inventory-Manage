'use strict';
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const files = require('../services/files');
const activity = require('../services/activity');

const ALLOWED = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' };
const OWNER_TABLE = { item: 'items', txn: 'txns', party: 'parties', expense: 'expenses' };

/** Checks the first bytes so a renamed file cannot pretend to be an image/PDF. */
function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}

function store(bizId, buf, ext) {
  const month = new Date().toISOString().slice(0, 7);
  const rel = path.join('uploads', String(bizId), month, crypto.randomBytes(16).toString('hex') + '.' + ext);
  fs.mkdirSync(path.dirname(files.abs(rel)), { recursive: true });
  fs.writeFileSync(files.abs(rel), buf);
  return rel;
}

module.exports = function fileRoutes() {
  const r = express.Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 3 } });
  const FIELDS = upload.fields([{ name: 'file', maxCount: 1 }, { name: 'thumb', maxCount: 1 }, { name: 'original', maxCount: 1 }]);

  /**
   * One upload. With `original` (369numis AI Smart Photo): the untouched camera / gallery file is kept as its own
   * record next to the edited display photo. `uploadKey` makes retries safe: the same key never makes a second copy.
   */
  r.post('/', requireBiz('staff'), FIELDS, h(async (req) => {
    const f = req.files && req.files.file && req.files.file[0];
    if (!f) throw bad('Choose a file.');
    const ownerType = v.oneOf(req.body.ownerType, Object.keys(OWNER_TABLE), { field: 'ownerType' });
    const ownerId = v.id(req.body.ownerId, 'owner');
    const kind = v.oneOf(req.body.kind, ['photo', 'bill', 'doc'], { field: 'kind', def: 'photo' });
    const key = v.str(req.body.uploadKey, { max: 64 }).replace(/[^\w-]/g, '');
    const COLS = 'id, kind, name, mime, size, caption, (thumb_path IS NOT NULL) AS has_thumb, created_at, original_id, meta';
    if (key) { // a retry of an upload that already arrived
      const again = await db.one(`SELECT ${COLS} FROM files WHERE business_id = $1 AND upload_key = $2`, [req.biz.id, key]);
      if (again) return { ...again, duplicate: true };
    }
    if (!await db.one(`SELECT 1 FROM ${OWNER_TABLE[ownerType]} WHERE business_id = $1 AND id = $2`, [req.biz.id, ownerId])) throw notFound();
    const mime = sniff(f.buffer);
    if (!mime || !ALLOWED[mime]) throw bad('Only photos (JPG, PNG, WebP) and PDF files can be uploaded.');
    const o = req.files.original && req.files.original[0];
    const om = o ? sniff(o.buffer) : null;
    if (o && (!om || !/^image\//.test(om))) throw bad('The original photo is not a JPG, PNG or WebP file.');
    if (o && !/^image\//.test(mime)) throw bad('Only a photo can have an original.');
    const count = await db.one(`SELECT count(*)::int AS n FROM files WHERE business_id = $1 AND owner_type = $2 AND owner_id = $3 AND kind <> 'original'`, [req.biz.id, ownerType, ownerId]);
    if (count.n >= 30) throw bad('This record already has 30 files.');
    let meta = null;
    try { meta = req.body.meta ? JSON.parse(String(req.body.meta).slice(0, 4000)) : null; } catch (e) { meta = null; }
    if (meta && typeof meta !== 'object') meta = null;
    const name = v.str(req.body.name || f.originalname, { max: 150 }).replace(/[\\/:*?"<>|]+/g, '_') || 'file.' + ALLOWED[mime];
    const written = [];
    const keep = (buf, ext) => { const rel = store(req.biz.id, buf, ext); written.push(rel); return rel; };
    try {
      const rel = keep(f.buffer, ALLOWED[mime]);
      let thumbRel = null;
      const t = req.files.thumb && req.files.thumb[0];
      const tm = t ? sniff(t.buffer) : null;
      if (t && ['image/jpeg', 'image/png', 'image/webp'].includes(tm) && t.size < 600 * 1024) thumbRel = keep(t.buffer, ALLOWED[tm]);
      const origRel = o ? keep(o.buffer, ALLOWED[om]) : null; // byte for byte as it arrived: never re-encoded
      const row = await db.tx(async (c) => {
        let origId = null;
        if (o) {
          origId = (await c.one(`INSERT INTO files(business_id, owner_type, owner_id, kind, name, mime, size, path, created_by)
            VALUES ($1,$2,$3,'original',$4,$5,$6,$7,$8) RETURNING id`,
          [req.biz.id, ownerType, ownerId, v.str(req.body.originalName || o.originalname || 'original', { max: 150 }).replace(/[\\/:*?"<>|]+/g, '_') || 'original.' + ALLOWED[om], om, o.size, origRel, req.user.id])).id;
        }
        return c.one(`INSERT INTO files(business_id, owner_type, owner_id, kind, name, mime, size, path, thumb_path, caption, created_by, original_id, upload_key, meta)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING ${COLS}`,
        [req.biz.id, ownerType, ownerId, kind, name, mime, f.size, rel, thumbRel, v.str(req.body.caption, { max: 200 }), req.user.id, origId, key || null, meta]);
      });
      await activity.log(req, 'file.upload', `${ownerType}:${ownerId}`, name + (o ? ' (+ original)' : ''));
      return row;
    } catch (e) {
      for (const rel of written) files.removeQuiet(rel);
      if (e.code === '23505' && key) { // the same upload arrived twice at the same moment
        const again = await db.one(`SELECT ${COLS} FROM files WHERE business_id = $1 AND upload_key = $2`, [req.biz.id, key]);
        if (again) return { ...again, duplicate: true };
      }
      throw e;
    }
  }));

  /** Makes this photo the main (first) photo of its record. */
  r.post('/:id/primary', requireBiz('staff'), h(async (req) => {
    const row = await db.one(`UPDATE files f SET position = (SELECT COALESCE(min(position), 0) - 1 FROM files g
        WHERE g.business_id = f.business_id AND g.owner_type = f.owner_type AND g.owner_id = f.owner_id)
      WHERE f.business_id = $1 AND f.id = $2 AND f.kind = 'photo' RETURNING f.id`, [req.biz.id, v.id(req.params.id)]);
    if (!row) throw notFound();
    await activity.log(req, 'file.primary', req.params.id, '');
    return { primary: true };
  }));

  async function send(req, res, thumb) {
    const row = await db.one('SELECT * FROM files WHERE business_id = $1 AND id = $2', [req.biz.id, v.id(req.params.id)]);
    if (!row) throw notFound();
    const useThumb = thumb && row.thumb_path;
    const p = files.abs(useThumb ? row.thumb_path : row.path);
    if (!fs.existsSync(p)) throw notFound('The file is missing on the server.');
    const mime = useThumb ? ({ '.png': 'image/png', '.webp': 'image/webp' }[path.extname(p)] || 'image/jpeg') : row.mime;
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    const disp = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disp}; filename*=UTF-8''${encodeURIComponent(row.name)}`);
    await new Promise((resolve, reject) => { const s = fs.createReadStream(p); s.on('error', reject); s.on('end', resolve); s.pipe(res); });
  }

  r.get('/:id', requireBiz('viewer'), h((req, res) => send(req, res, false)));
  r.get('/:id/thumb', requireBiz('viewer'), h((req, res) => send(req, res, true)));

  r.put('/:id', requireBiz('staff'), h(async (req) => {
    const row = await db.one('UPDATE files SET caption = $3 WHERE business_id = $1 AND id = $2 RETURNING id, caption', [req.biz.id, v.id(req.params.id), v.str(req.body.caption, { max: 200 })]);
    if (!row) throw notFound();
    return row;
  }));

  r.delete('/:id', requireBiz('staff'), h(async (req) => {
    const rows = await db.tx((c) => files.deleteWhere(c, 'business_id = $1 AND id = $2', [req.biz.id, v.id(req.params.id)]));
    if (!rows.length) throw notFound();
    files.unlinkRows(rows);
    await activity.log(req, 'file.delete', req.params.id, '');
    return { deleted: true };
  }));

  return r;
};
module.exports.sniff = sniff;
module.exports.store = store;
