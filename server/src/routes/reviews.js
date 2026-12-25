'use strict';
/* Star ratings and reviews. Mounted at /api/reviews.
   - Shoppers: read a product's visible reviews; signed-in shoppers write one review per product, edit or delete it.
     A shopper who bought the piece gets the "Verified purchase" badge and the review shows at once; any other review
     waits for the seller (or the site admin) to approve it – so nobody can flood a product with made-up reviews.
   - Sellers (staff and up): list their reviews with filters, sort and pages; approve, hide or flag; reply as the shop.
   - Site admin: the same over every shop (?scope=all).
   Reviews feed the "Top rated" bucket and the home page mix (curation "rating" signal). */
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, forbidden } = require('../lib/errors');
const { requireAuth, requireBiz, limit } = require('../middleware');

const STATUSES = ['visible', 'pending', 'hidden', 'flagged'];
// "Mohan Lal" → "Mohan L." – enough to feel real, not enough to find the person
const authorOf = (name, email) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return String(email || 'Customer').split('@')[0].slice(0, 1).toUpperCase() + '.';
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
};
const pub = (r) => ({ id: Number(r.id), rating: Number(r.rating), body: r.body, author: r.author, verified: !!r.verified, reply: r.reply || '',
  replyAt: r.reply_at, at: r.created_at, edited: r.updated_at && r.created_at && new Date(r.updated_at) - new Date(r.created_at) > 60000 });

async function itemOf(slug, id) {
  if (!/^[a-z0-9-]{4,40}$/.test(String(slug))) throw notFound('This shop link is not valid.');
  const it = await db.one(`SELECT i.id, i.business_id, i.name FROM items i JOIN businesses b ON b.id = i.business_id
    WHERE b.shop_slug = $1 AND b.shop_enabled AND i.id = $2 AND i.active AND i.in_shop`, [slug, v.id(id)]);
  if (!it) throw notFound('Product not found.');
  return it;
}
/** Bought it: an order of theirs for this piece that the shop confirmed (not cancelled). */
async function bought(userId, it) {
  return !!await db.one(`SELECT 1 FROM orders o WHERE o.user_id = $1 AND o.business_id = $2 AND o.status NOT IN ('cancelled', 'rejected')
    AND (o.invoiced_at IS NOT NULL OR o.status IN ('confirmed', 'shipped', 'delivered')) AND o.lines @> $3::jsonb LIMIT 1`,
  [userId, it.business_id, JSON.stringify([{ item_id: Number(it.id) }])]);
}
async function summary(itemId) {
  const rows = await db.many(`SELECT rating, count(*)::int AS n FROM product_reviews WHERE item_id = $1 AND status = 'visible' GROUP BY rating`, [itemId]);
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let n = 0; let sum = 0;
  for (const r of rows) { dist[r.rating] = r.n; n += r.n; sum += r.n * Number(r.rating); }
  return { n, avg: n ? Math.round((sum / n) * 10) / 10 : null, dist };
}

module.exports = function reviewRoutes() {
  const r = express.Router();

  /* ---------------- shoppers ---------------- */
  r.get('/item/:slug/:id', h(async (req) => {
    const it = await itemOf(req.params.slug, req.params.id);
    const sort = req.query.sort === 'low' ? 'rating ASC, created_at DESC' : req.query.sort === 'high' ? 'rating DESC, created_at DESC' : 'created_at DESC';
    const list = await db.many(`SELECT * FROM product_reviews WHERE item_id = $1 AND status = 'visible' ORDER BY verified DESC, ${sort} LIMIT 100`, [it.id]);
    let mine = null; let canVerify = false;
    if (req.user) {
      const m = await db.one('SELECT * FROM product_reviews WHERE item_id = $1 AND user_id = $2', [it.id, req.user.id]);
      if (m) mine = { ...pub(m), status: m.status };
      canVerify = await bought(req.user.id, it);
    }
    return { summary: await summary(it.id), list: list.map(pub), mine, bought: canVerify };
  }));

  r.post('/item/:slug/:id', requireAuth, h(async (req) => {
    limit(req, 'review:' + req.user.id, 20, 3600e3, 'Too many reviews in a short time. Please try again later.');
    const it = await itemOf(req.params.slug, req.params.id);
    const b = req.body || {};
    const rating = v.num(b.rating, { field: 'Stars', min: 1, max: 5, int: true, required: true });
    const body = v.str(b.body, { field: 'Review', max: 1500 });
    if (/https?:\/\/|www\./i.test(body)) throw bad('Please leave out web links in a review.');
    const verified = await bought(req.user.id, it);
    // a verified review shows at once; others wait for approval. Editing a review the shop hid sends it back for a look.
    const status = verified ? 'visible' : 'pending';
    const u = await db.one('SELECT name, email FROM users WHERE id = $1', [req.user.id]);
    const row = await db.one(`INSERT INTO product_reviews (business_id, item_id, user_id, author, rating, body, verified, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (item_id, user_id) WHERE user_id IS NOT NULL DO UPDATE SET rating = EXCLUDED.rating, body = EXCLUDED.body, verified = EXCLUDED.verified,
        author = EXCLUDED.author, status = CASE WHEN product_reviews.status = 'flagged' THEN 'flagged' ELSE EXCLUDED.status END, updated_at = now()
      RETURNING *`, [it.business_id, it.id, req.user.id, authorOf(u.name, u.email), rating, body, verified, status]);
    if (row.status === 'pending') {
      // tell the shop's owner and managers there is a review to look at
      await db.q(`INSERT INTO notifications(user_id, business_id, title, body, link)
        SELECT m.user_id, $1, 'New review to approve', $2, '/reviews?status=pending' FROM memberships m WHERE m.business_id = $1 AND m.role IN ('owner', 'manager')`,
      [it.business_id, `${rating}★ on ${it.name}`.slice(0, 200)]);
    }
    return { mine: { ...pub(row), status: row.status }, summary: await summary(it.id) };
  }));

  r.delete('/mine/:id', requireAuth, h(async (req) => {
    const row = await db.one('DELETE FROM product_reviews WHERE id = $1 AND user_id = $2 RETURNING item_id', [v.id(req.params.id), req.user.id]);
    if (!row) throw notFound('Review not found.');
    return { ok: true, summary: await summary(row.item_id) };
  }));

  /* ---------------- sellers and the site admin ---------------- */
  // ?scope=all (site admin) lists every shop; otherwise the current business
  const scope = (req) => (req.query.scope === 'all' || (req.body && req.body.scope === 'all') ? (req.user && req.user.is_admin ? 'all' : null) : 'biz');
  const bizIfNeeded = (min) => (req, res, next) => (scope(req) === 'all' ? next() : requireBiz(min)(req, res, next));

  r.get('/manage', requireAuth, bizIfNeeded('staff'), h(async (req) => {
    const q = req.query;
    if (scope(req) === null) throw forbidden('Only the site admin can see every shop.');
    const where = []; const p = [];
    const add = (sql, val) => { p.push(val); where.push(sql.replace('?', '$' + p.length)); };
    if (scope(req) === 'biz') add('r.business_id = ?', req.biz.id);
    if (q.status && STATUSES.includes(q.status)) add('r.status = ?', q.status);
    if (q.rating) add('r.rating = ?', v.num(q.rating, { field: 'Stars', min: 1, max: 5, int: true }));
    if (q.verified === '1') where.push('r.verified');
    if (q.q) add(`(r.body ILIKE ? OR i.name ILIKE $${p.length} OR r.author ILIKE $${p.length} OR i.code ILIKE $${p.length})`, `%${String(q.q).slice(0, 80)}%`);
    const SORTS = { new: 'r.created_at DESC', old: 'r.created_at ASC', low: 'r.rating ASC, r.created_at DESC', high: 'r.rating DESC, r.created_at DESC' };
    const per = Math.max(10, Math.min(Number(q.per) || 25, 100));
    const page = Math.max(1, Number(q.page) || 1);
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = Number((await db.one(`SELECT count(*)::int AS n FROM product_reviews r JOIN items i ON i.id = r.item_id ${w}`, p)).n);
    const rows = await db.many(`SELECT r.*, i.name AS item_name, i.code AS item_code, b.name AS shop_name, b.shop_slug FROM product_reviews r
      JOIN items i ON i.id = r.item_id JOIN businesses b ON b.id = r.business_id ${w} ORDER BY ${SORTS[q.sort] || SORTS.new} LIMIT ${per} OFFSET ${(page - 1) * per}`, p);
    const counts = await db.many(`SELECT status, count(*)::int AS n FROM product_reviews r ${scope(req) === 'biz' ? 'WHERE r.business_id = $1' : ''} GROUP BY status`, scope(req) === 'biz' ? [req.biz.id] : []);
    return { total, page, per, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
      list: rows.map((x) => ({ ...pub(x), status: x.status, itemId: Number(x.item_id), itemName: x.item_name, itemCode: x.item_code, shop: x.shop_name, slug: x.shop_slug })) };
  }));

  r.put('/manage/:id', requireAuth, bizIfNeeded('staff'), h(async (req) => {
    if (scope(req) === null) throw forbidden('Only the site admin can change reviews of every shop.');
    const id = v.id(req.params.id);
    const b = req.body || {};
    const row = await db.one('SELECT * FROM product_reviews WHERE id = $1', [id]);
    if (!row || (scope(req) === 'biz' && Number(row.business_id) !== Number(req.biz.id))) throw notFound('Review not found.');
    const sets = []; const p = [id];
    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) throw bad('Choose visible, pending, hidden or flagged.');
      if (scope(req) === 'biz' && !['owner', 'manager'].includes(req.biz.role)) throw forbidden('Only the owner or a manager can approve or hide reviews.');
      p.push(b.status); sets.push(`status = $${p.length}`);
    }
    if (b.reply !== undefined) {
      const reply = v.str(b.reply, { field: 'Reply', max: 1000 });
      p.push(reply); sets.push(`reply = $${p.length}`, `reply_at = ${reply ? 'now()' : 'NULL'}`);
    }
    if (!sets.length) throw bad('Nothing to change.');
    const out = await db.one(`UPDATE product_reviews SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, p);
    return { ...pub(out), status: out.status };
  }));

  return r;
};
module.exports.authorOf = authorOf;
