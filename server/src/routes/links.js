'use strict';
/** Public catalogue links: anyone with the link sees the chosen items (photos, name, price), nothing else. */
const express = require('express');
const fs = require('fs');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound } = require('../lib/errors');
const { requireBiz, limit } = require('../middleware');
const { randomToken } = require('../lib/security');
const activity = require('../services/activity');
const files = require('../services/files');

module.exports = function linkRoutes(cfg) {
  const r = express.Router();

  r.get('/', requireBiz('viewer'), h((req) => db.many(`SELECT id, token, title, array_length(item_ids, 1) AS items, show_price, show_stock, views, created_at, revoked_at
    FROM public_links WHERE business_id = $1 ORDER BY id DESC`, [req.biz.id]).then((rows) => rows.map((x) => ({ ...x, url: `${cfg.publicUrl}/p/${x.token}` })))));

  r.post('/', requireBiz('staff'), h(async (req) => {
    const ids = [...new Set((Array.isArray(req.body.itemIds) ? req.body.itemIds : []).map((x) => v.id(x)))].slice(0, 500);
    if (!ids.length) throw bad('Select at least one item.');
    const ok = await db.one('SELECT count(*)::int AS n FROM items WHERE business_id = $1 AND id = ANY($2)', [req.biz.id, ids]);
    if (ok.n !== ids.length) throw bad('Some items were not found.');
    const token = randomToken(16);
    const row = await db.one(`INSERT INTO public_links(business_id, token, title, item_ids, show_price, show_stock, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, token`,
      [req.biz.id, token, v.str(req.body.title, { max: 120 }) || req.biz.name, ids, v.bool(req.body.showPrice, true), v.bool(req.body.showStock, false), req.user.id]);
    await activity.log(req, 'link.create', String(row.id), `${ids.length} items`);
    return { id: row.id, token, url: `${cfg.publicUrl}/p/${token}` };
  }));

  r.delete('/:id', requireBiz('staff'), h(async (req) => {
    const row = await db.one('UPDATE public_links SET revoked_at = now() WHERE business_id = $1 AND id = $2 AND revoked_at IS NULL RETURNING id', [req.biz.id, v.id(req.params.id)]);
    if (!row) throw notFound();
    await activity.log(req, 'link.revoke', req.params.id, '');
    return { ok: true };
  }));

  return r;
};

/** Signed-out routes: /api/public/:token and its photos. */
module.exports.publicRoutes = function publicRoutes() {
  const r = express.Router();
  async function link(token) {
    if (!/^[a-f0-9]{32}$/.test(String(token))) throw notFound('This link is not valid.');
    const l = await db.one(`SELECT l.*, b.name AS business, b.whatsapp, b.phone, b.address, b.currency FROM public_links l JOIN businesses b ON b.id = l.business_id
      WHERE l.token = $1 AND l.revoked_at IS NULL`, [token]);
    if (!l) throw notFound('This link has been turned off by the owner.');
    return l;
  }
  r.get('/:token', h(async (req) => {
    limit(req, 'pub:' + req.ip, 120, 60e3);
    const l = await link(req.params.token);
    await db.q('UPDATE public_links SET views = views + 1 WHERE id = $1', [l.id]);
    const items = await db.many(`SELECT i.id, i.name, i.code, i.description, i.sale_price, i.stock, i.unit, c.name AS category,
        COALESCE((SELECT json_agg(f.id ORDER BY f.position, f.id) FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo'), '[]') AS photos
      FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE i.business_id = $1 AND i.id = ANY($2) AND i.active ORDER BY lower(i.name)`, [l.business_id, l.item_ids]);
    return {
      title: l.title, business: l.business, whatsapp: l.whatsapp, phone: l.phone, address: l.address, currency: l.currency,
      items: items.map((i) => ({ id: i.id, name: i.name, code: i.code, description: i.description, category: i.category, unit: i.unit, photos: i.photos,
        price: l.show_price ? i.sale_price : null, inStock: l.show_stock ? Number(i.stock) > 0 : null, stock: l.show_stock ? i.stock : null }))
    };
  }));
  r.get('/:token/photo/:fileId', h(async (req, res) => {
    limit(req, 'pubimg:' + req.ip, 600, 60e3);
    const l = await link(req.params.token);
    const f = await db.one(`SELECT * FROM files WHERE id = $1 AND business_id = $2 AND owner_type = 'item' AND kind = 'photo' AND owner_id = ANY($3)`, [v.id(req.params.fileId), l.business_id, l.item_ids]);
    if (!f) throw notFound();
    const p = files.abs(req.query.full === '1' || !f.thumb_path ? f.path : f.thumb_path);
    if (!fs.existsSync(p)) throw notFound();
    const full = req.query.full === '1' || !f.thumb_path;
    res.setHeader('Content-Type', full ? f.mime : ({ '.png': 'image/png', '.webp': 'image/webp' }[require('path').extname(p)] || 'image/jpeg'));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    await new Promise((resolve, reject) => { const s = fs.createReadStream(p); s.on('error', reject); s.on('end', resolve); s.pipe(res); });
  }));
  return r;
};
