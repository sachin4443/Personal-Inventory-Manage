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
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 2 } });

  r.post('/', requireBiz('staff'), upload.fields([{ name: 'file', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]), h(async (req) => {
    const f = req.files && req.files.file && req.files.file[0];
    if (!f) throw bad('Choose a file.');
    const ownerType = v.oneOf(req.body.ownerType, Object.keys(OWNER_TABLE), { field: 'ownerType' });
    const ownerId = v.id(req.body.ownerId, 'owner');
    const kind = v.oneOf(req.body.kind, ['photo', 'bill', 'doc'], { field: 'kind', def: 'photo' });
    if (!await db.one(`SELECT 1 FROM ${OWNER_TABLE[ownerType]} WHERE business_id = $1 AND id = $2`, [req.biz.id, ownerId])) throw notFound();
    const mime = sniff(f.buffer);
    if (!mime || !ALLOWED[mime]) throw bad('Only photos (JPG, PNG, WebP) and PDF files can be uploaded.');
    const count = await db.one('SELECT count(*)::int AS n FROM files WHERE business_id = $1 AND owner_type = $2 AND owner_id = $3', [req.biz.id, ownerType, ownerId]);
    if (count.n >= 30) throw bad('This record already has 30 files.');
    const rel = store(req.biz.id, f.buffer, ALLOWED[mime]);
    let thumbRel = null;
    const t = req.files.thumb && req.files.thumb[0];
    const tm = t ? sniff(t.buffer) : null;
    if (t && ['image/jpeg', 'image/png', 'image/webp'].includes(tm) && t.size < 600 * 1024) thumbRel = store(req.biz.id, t.buffer, ALLOWED[tm]);
    const name = v.str(req.body.name || f.originalname, { max: 150 }).replace(/[\\/:*?"<>|]+/g, '_') || 'file.' + ALLOWED[mime];
    const row = await db.one(`INSERT INTO files(business_id, owner_type, owner_id, kind, name, mime, size, path, thumb_path, caption, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id, kind, name, mime, size, caption, (thumb_path IS NOT NULL) AS has_thumb, created_at`,
    [req.biz.id, ownerType, ownerId, kind, name, mime, f.size, rel, thumbRel, v.str(req.body.caption, { max: 200 }), req.user.id]);
    await activity.log(req, 'file.upload', `${ownerType}:${ownerId}`, name);
    return row;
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
