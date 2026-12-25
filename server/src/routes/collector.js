'use strict';
/* Collector routes.
   /api/collector (signed in): status & badges, saved searches / follows / wantlist, My Collection (+ share link), offers made,
     questions asked, weekly digest opt-in, the "following" rail.
   /api/collector-public: a shared collection (by its link), a product's answered questions, a series' reference list.
   /api/bids (shop staff): offers received (accept / counter / decline) and questions (answer / hide). */
const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, conflict } = require('../lib/errors');
const { requireAuth, requireBiz, limit } = require('../middleware');
const C = require('../services/collector');
const offers = require('../services/offers');

const OFFER_DAYS = 2; // an accepted / countered price can be used for 2 days
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

async function notifyStaff(bizId, title, body, link) {
  const staff = await db.many(`SELECT u.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.business_id = $1 AND m.role IN ('owner','manager','staff') AND u.status = 'active'`, [bizId]);
  for (const u of staff) await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,$2,$3,$4,$5)', [u.id, bizId, title.slice(0, 200), body.slice(0, 500), link]);
}
const notifyUser = (userId, title, body, link) => db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1, NULL, $2, $3, $4)', [userId, title.slice(0, 200), body.slice(0, 500), link]);

/** A listed product of a shop, with the price the customer pays now. */
async function shopItem(slug, id) {
  const r = await db.one(`SELECT i.id, i.name, i.stock, i.offers_ok, i.sale_price, i.discount_pct, i.mrp AS list_mrp, i.business_id, ${offers.FLOOR_SQL},
      b.shop_slug, b.name AS shop_name, b.offer_pct, b.offer_label, b.offer_until, b.offer_max_discount
    FROM items i JOIN businesses b ON b.id = i.business_id WHERE b.shop_slug = $1 AND i.id = $2 AND i.active AND i.in_shop AND b.shop_enabled`, [String(slug), v.id(id, 'item')]);
  if (!r) throw notFound('This product is not in the shop any more.');
  return { ...r, price: offers.priced(r.sale_price, r.discount_pct, r, r._floor, r.list_mrp).price };
}

const offerOut = (o) => ({ id: Number(o.id), itemId: Number(o.item_id), shop: o.shop_slug, shopName: o.shop_name, item: o.item_name, photo: o.photo || null,
  amount: Number(o.amount), listPrice: Number(o.list_price), counter: o.counter == null ? null : Number(o.counter), message: o.message, reply: o.reply,
  status: o.status === 'accepted' || o.status === 'countered' ? (o.expires_at && new Date(o.expires_at) < new Date() ? 'expired' : o.status) : o.status,
  expiresAt: o.expires_at, createdAt: o.created_at, decidedAt: o.decided_at, buyer: o.buyer_name || undefined, buyerEmail: o.buyer_email || undefined });
const OFFER_SQL = `SELECT o.*, i.name AS item_name, b.shop_slug, b.name AS shop_name,
  (SELECT f.id FROM files f WHERE f.owner_type = 'item' AND f.owner_id = o.item_id AND f.kind = 'photo' ORDER BY f.position, f.id LIMIT 1) AS photo
  FROM item_offers o JOIN items i ON i.id = o.item_id JOIN businesses b ON b.id = o.business_id`;

const COLL_FIELDS = [['name', 'name', 160, true], ['item_type', 'itemType', 20], ['country', 'country', 80], ['denomination', 'denomination', 60], ['year_series', 'yearSeries', 40],
  ['governor', 'governor', 80], ['ruler', 'ruler', 80], ['catalog_ref', 'catalogRef', 160], ['grade', 'grade', 20], ['note', 'note', 400]];
function collInput(b, partial) {
  const o = {};
  for (const [k, src, max, req] of COLL_FIELDS) if (b[src] !== undefined || (!partial && req)) o[k] = v.str(b[src], { field: k.replace(/_/g, ' '), max, required: !!req && !partial });
  if (b.status !== undefined) { if (!['owned', 'wanted'].includes(b.status)) throw bad('Status: owned or wanted.'); o.status = b.status; }
  for (const [k, src] of [['paid', 'paid'], ['est_value', 'estValue']]) if (b[src] !== undefined) o[k] = b[src] === '' || b[src] === null ? null : v.round2(v.num(b[src], { field: k === 'paid' ? 'Paid' : 'Estimated value', min: 0, max: 1e9 }));
  if (b.acquiredOn !== undefined) { const d = String(b.acquiredOn || ''); if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw bad('Date: use a date.'); o.acquired_on = d || null; }
  return o;
}
const collOut = (r) => ({ id: Number(r.id), status: r.status, source: r.source, itemId: r.item_id == null ? null : Number(r.item_id), shop: r.shop, photo: r.photo_id == null ? null : Number(r.photo_id),
  name: r.name, itemType: r.item_type, country: r.country, denomination: r.denomination, yearSeries: r.year_series, governor: r.governor, ruler: r.ruler, catalogRef: r.catalog_ref, grade: r.grade,
  paid: r.paid == null ? null : Number(r.paid), estValue: r.est_value == null ? null : Number(r.est_value), note: r.note, acquiredOn: r.acquired_on, createdAt: r.created_at });

function collectorRoutes(cfg) {
  const r = express.Router();
  r.use(requireAuth);

  r.get('/me', h(async (req) => {
    const u = await db.one('SELECT digest_optin, showcase_token FROM users WHERE id = $1', [req.user.id]);
    return { ...(await C.status(req.user.id)), digest: !!u.digest_optin, showcase: u.showcase_token ? `/c/${u.showcase_token}` : null };
  }));

  /* ---- saved searches, follows, wantlist, "similar" ---- */
  r.get('/watches', h(async (req) => {
    const rows = await db.many('SELECT * FROM collector_watches WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
    return { list: rows.map((w) => ({ id: Number(w.id), kind: w.kind, label: w.label || C.describe(w.query), query: w.query, alert: w.alert, hits: w.hits, lastHit: w.last_hit, createdAt: w.created_at })) };
  }));
  r.post('/watches', h(async (req) => {
    limit(req, 'watch:' + req.user.id, 60, 60 * 60e3);
    const b = req.body || {};
    const kind = ['search', 'follow', 'want', 'similar'].includes(b.kind) ? b.kind : null;
    if (!kind) throw bad('Choose what to save.');
    const query = C.cleanQuery(b.query);
    if (!query) throw bad(kind === 'want' ? 'Describe the piece you want (a few words, or a country, year or signatory).' : 'There is nothing to save yet: search or choose a filter first.');
    const n = await db.one('SELECT count(*)::int AS n FROM collector_watches WHERE user_id = $1', [req.user.id]);
    if (n.n >= 50) throw bad('You have 50 saved searches and wantlist entries. Remove one first.');
    const label = v.str(b.label, { field: 'Name', max: 80 }) || C.describe(query);
    const row = await db.one(`INSERT INTO collector_watches (user_id, kind, label, query, alert) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (user_id, kind, md5(query::text)) DO UPDATE SET label = CASE WHEN $6 THEN EXCLUDED.label ELSE collector_watches.label END, alert = EXCLUDED.alert RETURNING *`, [req.user.id, kind, label, JSON.stringify(query), b.alert !== false, !!String(b.label || '').trim()]);
    // pieces already in the shops count as seen (only new ones are told), but are shown right away
    const now = (await C.listedItems()).filter((i) => C.matches(query, i));
    for (const i of now.slice(0, 500)) await db.q('INSERT INTO watch_hits(watch_id, item_id, seen_price) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [row.id, i.id, i.price]);
    return { id: Number(row.id), kind, label, query, alert: row.alert, matchesNow: now.length };
  }));
  r.put('/watches/:id', h(async (req) => {
    const b = req.body || {};
    const row = await db.one(`UPDATE collector_watches SET alert = COALESCE($3, alert), label = COALESCE($4, label) WHERE id = $1 AND user_id = $2 RETURNING id`,
      [v.id(req.params.id, 'watch'), req.user.id, b.alert === undefined ? null : !!b.alert, b.label === undefined ? null : v.str(b.label, { field: 'Name', max: 80 })]);
    if (!row) throw notFound('Not found.');
    return { ok: true };
  }));
  r.delete('/watches/:id', h(async (req) => {
    await db.q('DELETE FROM collector_watches WHERE id = $1 AND user_id = $2', [v.id(req.params.id, 'watch'), req.user.id]);
    return { ok: true };
  }));
  /** Pieces in the shops now that match the collector's follows / saved searches / wantlist (newest first) – the "New in what you follow" rail. */
  r.get('/following', h(async (req) => {
    const ws = await db.many('SELECT id, kind, query FROM collector_watches WHERE user_id = $1', [req.user.id]);
    if (!ws.length) return { keys: [], watches: 0 };
    const list = (await C.listedItems()).filter((i) => ws.some((w) => C.matches(w.query, i)));
    return { keys: list.slice(0, 48).map((i) => `${i.shop}:${i.id}`), watches: ws.length };
  }));

  /* ---- My Collection ---- */
  r.get('/collection', h(async (req) => {
    await C.syncPurchases(req.user.id);
    const rows = await db.many("SELECT * FROM my_collection WHERE user_id = $1 AND note NOT LIKE '[hidden]%' ORDER BY status, acquired_on DESC NULLS LAST, id DESC", [req.user.id]);
    const owned = rows.filter((x) => x.status === 'owned');
    const sum = (k) => owned.reduce((s, x) => s + (x[k] == null ? 0 : Number(x[k])), 0);
    const by = (k) => Object.entries(owned.reduce((m, x) => { const key = x[k] || '—'; m[key] = (m[key] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const u = await db.one('SELECT showcase_token, digest_optin FROM users WHERE id = $1', [req.user.id]);
    return { list: rows.map(collOut), stats: { owned: owned.length, wanted: rows.length - owned.length, paid: sum('paid'), estValue: owned.some((x) => x.est_value != null) ? sum('est_value') : null, byType: by('item_type'), byCountry: by('country') },
      showcase: u.showcase_token ? `/c/${u.showcase_token}` : null, digest: !!u.digest_optin };
  }));
  r.post('/collection', h(async (req) => {
    limit(req, 'coll:' + req.user.id, 120, 60 * 60e3);
    const n = await db.one('SELECT count(*)::int AS n FROM my_collection WHERE user_id = $1', [req.user.id]);
    if (n.n >= 5000) throw bad('My Collection holds up to 5,000 pieces.');
    const o = collInput(req.body || {}, false);
    const cols = Object.keys(o);
    const row = await db.one(`INSERT INTO my_collection (user_id, source, ${cols.join(', ')}) VALUES ($1, 'manual', ${cols.map((_, k) => '$' + (k + 2)).join(', ')}) RETURNING *`, [req.user.id, ...cols.map((k) => o[k])]);
    return collOut(row);
  }));
  r.put('/collection/share', h(async (req) => {
    const on = !!(req.body || {}).on;
    const token = on ? crypto.randomBytes(9).toString('base64url') : null;
    await db.q('UPDATE users SET showcase_token = $2 WHERE id = $1', [req.user.id, token]);
    return { showcase: token ? `/c/${token}` : null };
  }));
  r.put('/collection/:id', h(async (req) => {
    const o = collInput(req.body || {}, true);
    const cols = Object.keys(o);
    if (!cols.length) throw bad('Nothing to change.');
    const row = await db.one(`UPDATE my_collection SET ${cols.map((k, n) => `${k} = $${n + 3}`).join(', ')}, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING *`, [v.id(req.params.id, 'piece'), req.user.id, ...cols.map((k) => o[k])]);
    if (!row) throw notFound('Not found.');
    return collOut(row);
  }));
  r.delete('/collection/:id', h(async (req) => {
    // a bought piece is hidden, not deleted, so the next sync of delivered orders does not add it again
    const row = await db.one('SELECT source FROM my_collection WHERE id = $1 AND user_id = $2', [v.id(req.params.id, 'piece'), req.user.id]);
    if (!row) throw notFound('Not found.');
    if (row.source === 'purchase') await db.q("UPDATE my_collection SET status = 'owned', note = CASE WHEN note LIKE '[hidden]%' THEN note ELSE '[hidden] ' || note END WHERE id = $1", [req.params.id]);
    else await db.q('DELETE FROM my_collection WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    return { ok: true };
  }));
  r.put('/digest', h(async (req) => {
    const on = !!(req.body || {}).on;
    await db.q('UPDATE users SET digest_optin = $2, digest_optin_at = CASE WHEN $2 THEN now() ELSE digest_optin_at END WHERE id = $1', [req.user.id, on]);
    return { digest: on };
  }));

  /* ---- make an offer ---- */
  r.post('/offers', h(async (req) => {
    limit(req, 'offer:' + req.user.id, 20, 24 * 60 * 60e3, 'You have made many offers today. Please try again tomorrow.');
    const b = req.body || {};
    const it = await shopItem(b.shop, b.itemId);
    if (!it.offers_ok) throw bad('This seller does not take offers on this piece.');
    if (Number(it.stock) <= 0) throw bad('This piece is sold out.');
    const amount = v.round2(v.num(b.amount, { field: 'Your offer', min: 1, max: 1e9, required: true }));
    if (amount >= it.price) throw bad(`Your offer is the price or more – just add it to the cart (${inr(it.price)}).`);
    if (amount < it.price * 0.5) throw bad(`Offers start at half the price (${inr(Math.ceil(it.price * 0.5))}).`);
    if (await db.one(`SELECT 1 FROM item_offers WHERE user_id = $1 AND item_id = $2 AND status = 'pending'`, [req.user.id, it.id])) throw conflict('You already have an offer waiting on this piece.');
    const message = v.str(b.message, { field: 'Message', max: 300 });
    const o = await db.one(`INSERT INTO item_offers (business_id, item_id, user_id, amount, list_price, message) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [it.business_id, it.id, req.user.id, amount, it.price, message]);
    await notifyStaff(it.business_id, `💬 Offer ${inr(amount)} on ${it.name}`, `${req.user.name || req.user.email} offers ${inr(amount)} (price ${inr(it.price)}).${message ? ' “' + message + '”' : ''}`, '/bids');
    return { id: Number(o.id), status: 'pending' };
  }));
  r.get('/offers', h(async (req) => ({ list: (await db.many(`${OFFER_SQL} WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT 100`, [req.user.id])).map(offerOut) })));
  r.post('/offers/:id/:action', h(async (req) => {
    const act = req.params.action;
    if (!['withdraw', 'accept'].includes(act)) throw notFound('Not found.');
    const o = await db.one('SELECT * FROM item_offers WHERE id = $1 AND user_id = $2', [v.id(req.params.id, 'offer'), req.user.id]);
    if (!o) throw notFound('Not found.');
    if (act === 'withdraw') {
      if (!['pending', 'countered'].includes(o.status)) throw bad('This offer cannot be withdrawn now.');
      await db.q("UPDATE item_offers SET status = 'withdrawn', decided_at = now() WHERE id = $1", [o.id]);
    } else {
      // the buyer takes the seller's counter price: it becomes an accepted offer at that price
      if (o.status !== 'countered' || (o.expires_at && new Date(o.expires_at) < new Date())) throw bad('This counter offer is no longer open.');
      await db.q(`UPDATE item_offers SET status = 'accepted', amount = counter, expires_at = now() + make_interval(days => $2), decided_at = now() WHERE id = $1`, [o.id, OFFER_DAYS]);
      await notifyStaff(o.business_id, `✅ Counter offer accepted (${inr(o.counter)})`, 'The buyer accepted your counter price. It is used when they order.', '/bids');
    }
    return { ok: true };
  }));

  /* ---- questions ---- */
  r.post('/questions', h(async (req) => {
    limit(req, 'q:' + req.user.id, 10, 60 * 60e3, 'Many questions in a short time. Please try again later.');
    const b = req.body || {};
    const it = await shopItem(b.shop, b.itemId);
    const question = v.str(b.question, { field: 'Question', max: 500, required: true });
    if (question.length < 8) throw bad('Please write your question in a few more words.');
    await db.q('INSERT INTO product_questions (business_id, item_id, user_id, question) VALUES ($1,$2,$3,$4)', [it.business_id, it.id, req.user.id, question]);
    await notifyStaff(it.business_id, `❓ Question on ${it.name}`, question, '/bids');
    return { ok: true, status: 'pending' };
  }));

  return r;
}

function collectorPublicRoutes() {
  const r = express.Router();
  /** A collection its owner chose to share: names, years, grades and photos only (no prices, no personal details). */
  r.get('/showcase/:token', h(async (req) => {
    limit(req, 'showcase:' + req.ip, 120, 60e3);
    if (!/^[A-Za-z0-9_-]{8,20}$/.test(req.params.token)) throw notFound('This collection is not shared.');
    const u = await db.one('SELECT id, name FROM users WHERE showcase_token = $1 AND status = $2', [req.params.token, 'active']);
    if (!u) throw notFound('This collection is not shared.');
    const rows = await db.many(`SELECT name, item_type, country, denomination, year_series, governor, ruler, catalog_ref, grade, shop, photo_id, item_id FROM my_collection
      WHERE user_id = $1 AND status = 'owned' AND note NOT LIKE '[hidden]%' ORDER BY year_series, name LIMIT 1000`, [u.id]);
    const first = String(u.name || 'A collector').trim().split(/\s+/)[0];
    return { owner: first, count: rows.length, list: rows.map((x) => ({ name: x.name, itemType: x.item_type, country: x.country, denomination: x.denomination, yearSeries: x.year_series, governor: x.governor, ruler: x.ruler, catalogRef: x.catalog_ref, grade: x.grade,
      photo: x.photo_id && x.shop && x.item_id ? `/api/shop/${x.shop}/photo/${Number(x.photo_id)}?w=320` : null })) };
  }));
  /** Answered questions on a product. */
  r.get('/questions/:shop/:id', h(async (req) => {
    const rows = await db.many(`SELECT q.id, q.question, q.answer, q.answered_at, b.name AS shop_name FROM product_questions q JOIN items i ON i.id = q.item_id JOIN businesses b ON b.id = q.business_id
      WHERE b.shop_slug = $1 AND q.item_id = $2 AND q.status = 'published' ORDER BY q.answered_at DESC LIMIT 50`, [String(req.params.shop), v.id(req.params.id, 'item')]);
    return { list: rows.map((x) => ({ id: Number(x.id), question: x.question, answer: x.answer, answeredAt: x.answered_at, by: x.shop_name })) };
  }));
  /** A series' reference list (approved reference entries of every shop, by signatory, ruler or denomination). */
  r.get('/series', h(async (req) => {
    const by = ['governor', 'ruler', 'denomination'].includes(req.query.by) ? req.query.by : null;
    const value = String(req.query.value || '').trim().slice(0, 80);
    if (!by || !value) throw bad('Choose a series.');
    const rows = await db.many(`SELECT DISTINCT ON (lower(title)) title, country, denomination, year_from, year_to, details FROM ref_entries
      WHERE status = 'approved' AND kind IN ('note_type', 'coin_type') AND (CASE WHEN $1 = 'denomination' THEN lower(denomination) = lower($2) ELSE lower(details->>$1) = lower($2) END)
      ORDER BY lower(title), year_from NULLS LAST LIMIT 300`, [by, value]);
    return { by, value, reference: rows.map((x) => ({ title: x.title, country: x.country, denomination: x.denomination, yearFrom: x.year_from, yearTo: x.year_to, governor: (x.details || {}).governor || '', ruler: (x.details || {}).ruler || '' })) };
  }));
  return r;
}

/** Shop staff: offers received and product questions. */
function bidRoutes() {
  const r = express.Router();
  r.get('/', requireBiz('staff'), h(async (req) => {
    await db.q(`UPDATE item_offers SET status = 'expired' WHERE business_id = $1 AND status IN ('accepted', 'countered') AND expires_at < now()`, [req.biz.id]);
    const off = await db.many(`${OFFER_SQL.replace('FROM item_offers o', ', u.name AS buyer_name, u.email AS buyer_email FROM item_offers o JOIN users u ON u.id = o.user_id')} WHERE o.business_id = $1 ORDER BY (o.status = 'pending') DESC, o.created_at DESC LIMIT 200`, [req.biz.id]);
    const qs = await db.many(`SELECT q.*, i.name AS item_name, u.name AS asker FROM product_questions q JOIN items i ON i.id = q.item_id LEFT JOIN users u ON u.id = q.user_id
      WHERE q.business_id = $1 ORDER BY (q.status = 'pending') DESC, q.created_at DESC LIMIT 200`, [req.biz.id]);
    return { offers: off.map(offerOut), questions: qs.map((x) => ({ id: Number(x.id), itemId: Number(x.item_id), item: x.item_name, question: x.question, answer: x.answer, status: x.status, asker: x.asker || '', createdAt: x.created_at, answeredAt: x.answered_at })) };
  }));
  r.post('/offers/:id', requireBiz('staff'), h(async (req) => {
    const b = req.body || {};
    const o = await db.one(`SELECT o.*, i.name AS item_name, bz.shop_slug FROM item_offers o JOIN items i ON i.id = o.item_id JOIN businesses bz ON bz.id = o.business_id WHERE o.id = $1 AND o.business_id = $2`, [v.id(req.params.id, 'offer'), req.biz.id]);
    if (!o) throw notFound('Offer not found.');
    if (o.status !== 'pending') throw bad('This offer has been answered already.');
    const reply = v.str(b.reply, { field: 'Reply', max: 300 });
    const link = `/shop/${o.shop_slug}/p/${o.item_id}`;
    if (b.action === 'accept') {
      await db.q(`UPDATE item_offers SET status = 'accepted', reply = $2, expires_at = now() + make_interval(days => $3), decided_at = now() WHERE id = $1`, [o.id, reply, OFFER_DAYS]);
      await notifyUser(o.user_id, `✅ Offer accepted: ${o.item_name}`, `Your offer of ${inr(o.amount)} was accepted. Order within ${OFFER_DAYS} days to get this price.${reply ? ' “' + reply + '”' : ''}`, link);
    } else if (b.action === 'counter') {
      const counter = v.round2(v.num(b.counter, { field: 'Counter price', min: 1, max: 1e9, required: true }));
      if (counter <= Number(o.amount)) throw bad('A counter price is above the buyer’s offer (else accept it).');
      if (counter >= Number(o.list_price)) throw bad('A counter price is below the shop price.');
      await db.q(`UPDATE item_offers SET status = 'countered', counter = $2, reply = $3, expires_at = now() + make_interval(days => $4), decided_at = now() WHERE id = $1`, [o.id, counter, reply, OFFER_DAYS]);
      await notifyUser(o.user_id, `↔ Counter offer: ${o.item_name}`, `The seller can do ${inr(counter)}. Accept it in My account → Offers within ${OFFER_DAYS} days.${reply ? ' “' + reply + '”' : ''}`, '/collector/offers');
    } else if (b.action === 'decline') {
      await db.q(`UPDATE item_offers SET status = 'declined', reply = $2, decided_at = now() WHERE id = $1`, [o.id, reply]);
      await notifyUser(o.user_id, `Offer not accepted: ${o.item_name}`, reply || 'The seller could not accept this price.', link);
    } else throw bad('Choose accept, counter or decline.');
    await require('../services/activity').log(req, 'offer.' + b.action, o.item_name, inr(o.amount), null).catch(() => {});
    return { ok: true };
  }));
  r.post('/questions/:id', requireBiz('staff'), h(async (req) => {
    const b = req.body || {};
    const q = await db.one(`SELECT q.*, i.name AS item_name, bz.shop_slug FROM product_questions q JOIN items i ON i.id = q.item_id JOIN businesses bz ON bz.id = q.business_id WHERE q.id = $1 AND q.business_id = $2`, [v.id(req.params.id, 'question'), req.biz.id]);
    if (!q) throw notFound('Question not found.');
    if (b.hide) { await db.q("UPDATE product_questions SET status = 'hidden' WHERE id = $1", [q.id]); return { ok: true }; }
    const answer = v.str(b.answer, { field: 'Answer', max: 1000, required: true });
    await db.q("UPDATE product_questions SET answer = $2, status = 'published', answered_by = $3, answered_at = now() WHERE id = $1", [q.id, answer, req.user.id]);
    if (q.user_id) await notifyUser(q.user_id, `Answered: your question on ${q.item_name}`, answer, `/shop/${q.shop_slug}/p/${q.item_id}#questions`);
    return { ok: true };
  }));
  return r;
}

/** At checkout: an accepted, unexpired offer of this buyer on this piece (one piece at that price), or null. */
async function acceptedOffer(c, userId, itemId) {
  return c.one(`SELECT id, amount FROM item_offers WHERE user_id = $1 AND item_id = $2 AND status = 'accepted' AND expires_at > now() ORDER BY amount ASC LIMIT 1 FOR UPDATE`, [userId, itemId]);
}

module.exports = { collectorRoutes, collectorPublicRoutes, bidRoutes, acceptedOffer };
