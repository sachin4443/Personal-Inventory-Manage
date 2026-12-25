'use strict';
/* Collector features: saved searches / follows / wantlist and their alerts, "My Collection", badges / milestones /
   loyalty, the weekly "Fresh finds" digest. Everything here is for signed-in collectors and counts only real data
   (delivered orders, published reviews, the collector's own entries): no made-up numbers or scarcity. */
const db = require('../db');
const offers = require('./offers');
const mailer = require('./mailer');

const norm = (x) => String(x == null ? '' : x).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\u0900-\u097f₹]+/g, ' ').trim();
const yearOf = (s) => { const m = /\b(1[5-9]\d\d|20\d\d)\b/.exec(String(s || '')); return m ? Number(m[1]) : null; };
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const QUERY_KEYS = ['q', 'category', 'itemType', 'country', 'denomination', 'governor', 'ruler', 'metal', 'catalogRef', 'grade', 'yearFrom', 'yearTo', 'minPrice', 'maxPrice'];
/** A watch query, cleaned: only known keys, short strings, numbers where numbers belong. Empty = null. */
function cleanQuery(q) {
  const o = {};
  for (const k of QUERY_KEYS) {
    const v = q && q[k];
    if (v === undefined || v === null || v === '') continue;
    if (['yearFrom', 'yearTo', 'minPrice', 'maxPrice'].includes(k)) { const n = Number(v); if (Number.isFinite(n) && n >= 0 && n < 1e9) o[k] = Math.round(n); continue; }
    if (k === 'grade' && Array.isArray(v)) { const g = v.map((x) => String(x).trim().slice(0, 20)).filter(Boolean).slice(0, 10); if (g.length) o.grade = g; continue; }
    const s = String(v).trim().slice(0, k === 'q' ? 100 : 80);
    if (s) o[k] = s;
  }
  return Object.keys(o).length ? o : null;
}

/** Does a product (shop list shape: name, country, governor, price …) match a watch query? */
function matches(q, i) {
  if (!q) return false;
  const eq = (a, b) => norm(a) === norm(b);
  if (q.q) {
    const hay = norm([i.name, i.description, i.country, i.denomination, i.year_series, i.governor, i.ruler, i.metal, i.catalog_ref, i.grade, i.category, i.subcategory, i.serial_no, i.fancy_type].join(' '));
    for (const w of norm(q.q).split(' ').filter(Boolean)) if (!hay.includes(w)) return false;
  }
  if (q.category && !(eq(q.category, i.category) || eq(q.category, i.subcategory))) return false;
  if (q.itemType && !eq(q.itemType, i.item_type)) return false;
  if (q.country && !eq(q.country, i.country)) return false;
  if (q.denomination && !eq(q.denomination, i.denomination)) return false;
  if (q.governor && !eq(q.governor, i.governor)) return false;
  if (q.ruler && !eq(q.ruler, i.ruler)) return false;
  if (q.metal && !eq(q.metal, i.metal)) return false;
  if (q.catalogRef && !norm(i.catalog_ref).includes(norm(q.catalogRef))) return false;
  if (q.grade && q.grade.length && !q.grade.some((g) => eq(g, i.grade))) return false;
  if (q.yearFrom != null || q.yearTo != null) {
    const y = yearOf(i.year_series);
    if (y == null || (q.yearFrom != null && y < q.yearFrom) || (q.yearTo != null && y > q.yearTo)) return false;
  }
  const price = Number(i.price);
  if (q.minPrice != null && !(price >= q.minPrice)) return false;
  if (q.maxPrice != null && !(price <= q.maxPrice)) return false;
  return true;
}

/** A short name for a watch ("Signatory: C. D. Deshmukh · under ₹2,000"). */
function describe(q) {
  if (!q) return '';
  const p = [];
  if (q.q) p.push(`“${q.q}”`);
  for (const [k, l] of [['category', ''], ['itemType', ''], ['country', ''], ['denomination', ''], ['governor', 'Signatory: '], ['ruler', 'Ruler: '], ['metal', ''], ['catalogRef', ''], ['grade', 'Grade ']]) if (q[k]) p.push(l + (Array.isArray(q[k]) ? q[k].join('/') : q[k]));
  if (q.yearFrom != null || q.yearTo != null) p.push(q.yearFrom != null && q.yearTo != null ? `${q.yearFrom}–${q.yearTo}` : q.yearFrom != null ? `from ${q.yearFrom}` : `to ${q.yearTo}`);
  if (q.maxPrice != null) p.push(`under ${inr(q.maxPrice)}`);
  return p.join(' · ').slice(0, 120);
}

/** Products in the shops now (in stock, listed), shop list shape with the price after offers. */
async function listedItems({ since = null, ids = null } = {}) {
  const rows = await db.many(`SELECT i.id, i.name, i.description, i.country, i.denomination, i.year_series, i.governor, i.ruler, i.metal, i.catalog_ref, i.grade, i.item_type,
      i.serial_no, i.fancy_type, i.sale_price, i.discount_pct, i.mrp AS list_mrp, i.stock, i.listed_at, i.updated_at, c.name AS category,
      (SELECT sc.name FROM categories sc WHERE sc.id = i.subcategory_id) AS subcategory, ${offers.FLOOR_SQL},
      (SELECT f.id FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo' ORDER BY f.position, f.id LIMIT 1) AS photo,
      b.id AS business_id, b.shop_slug, b.name AS shop_name, b.offer_pct, b.offer_label, b.offer_until, b.offer_max_discount
    FROM items i JOIN businesses b ON b.id = i.business_id LEFT JOIN categories c ON c.id = i.category_id
    WHERE i.active AND i.in_shop AND i.stock > 0 AND b.shop_enabled AND b.shop_slug IS NOT NULL
      AND ($1::timestamptz IS NULL OR i.listed_at > $1 OR i.updated_at > $1) AND ($2::bigint[] IS NULL OR i.id = ANY($2::bigint[]))
    ORDER BY i.listed_at DESC NULLS LAST, i.id DESC LIMIT 3000`, [since, ids]);
  return rows.map((r) => ({ ...r, price: offers.priced(r.sale_price, r.discount_pct, r, r._floor, r.list_mrp).price, shop: r.shop_slug }));
}

/** Hourly: tell collectors about new pieces matching their watches, and price drops on pieces a watch already found.
 *  In the account always; by email when the watch's alert is on (the collector switched it on for this). */
async function watchAlerts(publicUrl = '') {
  const watches = await db.many(`SELECT w.*, u.email, u.name AS user_name FROM collector_watches w JOIN users u ON u.id = w.user_id
    WHERE w.alert AND u.status = 'active' ORDER BY w.last_check LIMIT 2000`);
  if (!watches.length) return { sent: 0 };
  const oldest = watches.reduce((m, w) => (new Date(w.last_check) < m ? new Date(w.last_check) : m), new Date());
  const fresh = await listedItems({ since: oldest });
  let sent = 0;
  for (const w of watches) {
    const q = w.query;
    const since = new Date(w.last_check);
    const hits = await db.many('SELECT item_id, seen_price FROM watch_hits WHERE watch_id = $1', [w.id]);
    const seen = new Map(hits.map((h) => [Number(h.item_id), h.seen_price == null ? null : Number(h.seen_price)]));
    const found = []; const cheaper = [];
    for (const i of fresh) {
      if (new Date(i.listed_at || 0) <= since && new Date(i.updated_at || 0) <= since) continue;
      if (!matches(q, i)) continue;
      if (!seen.has(Number(i.id))) found.push(i);
      else if (seen.get(Number(i.id)) != null && i.price < seen.get(Number(i.id)) * 0.99) cheaper.push(i);
    }
    for (const i of [...found, ...cheaper]) {
      await db.q(`INSERT INTO watch_hits(watch_id, item_id, seen_price) VALUES ($1,$2,$3) ON CONFLICT (watch_id, item_id) DO UPDATE SET seen_price = EXCLUDED.seen_price`, [w.id, i.id, i.price]);
    }
    if (found.length || cheaper.length) {
      const name = w.label || describe(q);
      const first = found[0] || cheaper[0];
      const title = found.length ? `${found.length === 1 ? 'New match' : found.length + ' new matches'} for ${name}` : `Price drop for ${name}`;
      const body = [...found.slice(0, 3).map((i) => `${i.name} – ${inr(i.price)} (${i.shop_name})`), ...cheaper.slice(0, 2).map((i) => `Now ${inr(i.price)}: ${i.name}`)].join('\n');
      const link = found.length + cheaper.length === 1 ? `/shop/${first.shop}/p/${first.id}` : '/collector/watches';
      await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1, NULL, $2, $3, $4)', [w.user_id, title.slice(0, 200), body.slice(0, 500), link]);
      if (w.email) {
        const rows = [...found, ...cheaper].slice(0, 8).map((i) => `<li><a href="${mailer.esc(publicUrl + '/shop/' + i.shop + '/p/' + i.id)}">${mailer.esc(i.name)}</a> – ${mailer.esc(inr(i.price))} <span style="color:#6b7280">(${mailer.esc(i.shop_name)})</span></li>`).join('');
        try {
          await mailer.send({ to: w.email, subject: title.slice(0, 120), text: body + `\n\nTurn this alert off in My account → Saved searches & wantlist: ${publicUrl}/collector/watches`,
            html: await mailer.layout(title, `<ul>${rows}</ul><p style="color:#6b7280;font-size:12px">You asked to be told about this. Turn the alert off in My account → Saved searches &amp; wantlist.</p>`),
            kind: 'alert', headers: { 'List-Unsubscribe': '<' + publicUrl + '/collector/watches>' } });
        } catch (e) { /* the alert is in the account anyway */ }
      }
      sent++;
    }
    await db.q('UPDATE collector_watches SET last_check = now(), last_hit = CASE WHEN $2 > 0 THEN now() ELSE last_hit END, hits = hits + $2 WHERE id = $1', [w.id, found.length + cheaper.length]);
  }
  return { sent };
}

/** Pieces from the collector's delivered orders go into My Collection (once each). */
async function syncPurchases(userId) {
  await db.q(`INSERT INTO my_collection (user_id, status, source, item_id, order_id, shop, photo_id, name, item_type, country, denomination, year_series, governor, ruler, catalog_ref, grade, paid, acquired_on)
    SELECT o.user_id, 'owned', 'purchase', i.id, o.id, b.shop_slug,
      (SELECT f.id FROM files f WHERE f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo' ORDER BY f.position, f.id LIMIT 1),
      COALESCE(i.name, l->>'item_name'), COALESCE(i.item_type, ''), COALESCE(i.country, ''), COALESCE(i.denomination, ''), COALESCE(i.year_series, ''), COALESCE(i.governor, ''),
      COALESCE(i.ruler, ''), COALESCE(i.catalog_ref, ''), COALESCE(i.grade, ''), (l->>'rate')::numeric, COALESCE(o.delivered_at, o.updated_at)::date
    FROM orders o JOIN businesses b ON b.id = o.business_id CROSS JOIN LATERAL jsonb_array_elements(o.lines) l
    LEFT JOIN items i ON i.id = (l->>'item_id')::bigint
    WHERE o.user_id = $1 AND o.status = 'delivered' AND (l->>'item_id') IS NOT NULL
    ON CONFLICT (user_id, order_id, item_id) WHERE source = 'purchase' DO NOTHING`, [userId]);
}

const TIERS = [
  { key: 'gold', name: 'Gold collector', orders: 10, spend: 25000 },
  { key: 'silver', name: 'Silver collector', orders: 3, spend: 5000 },
  { key: 'bronze', name: 'Collector', orders: 0, spend: 0 }
];

/** Badges, milestones and loyalty tier, from real activity only. */
async function status(userId) {
  const r = await db.one(`SELECT
      (SELECT count(*)::int FROM orders WHERE user_id = $1 AND status = 'delivered') AS orders,
      (SELECT COALESCE(sum(total), 0)::numeric FROM orders WHERE user_id = $1 AND status = 'delivered') AS spend,
      (SELECT COALESCE(sum((l->>'qty')::numeric), 0)::int FROM orders o CROSS JOIN LATERAL jsonb_array_elements(o.lines) l WHERE o.user_id = $1 AND o.status = 'delivered') AS pieces,
      (SELECT count(*)::int FROM product_reviews WHERE user_id = $1) AS reviews,
      (SELECT count(*)::int FROM my_collection WHERE user_id = $1 AND status = 'owned') AS owned,
      (SELECT count(*)::int FROM my_collection WHERE user_id = $1 AND status = 'wanted') AS wanted,
      (SELECT count(*)::int FROM collector_watches WHERE user_id = $1) AS watches,
      (SELECT min(delivered_at) FROM orders WHERE user_id = $1 AND status = 'delivered') AS first_at`, [userId]);
  const orders = Number(r.orders); const spend = Number(r.spend);
  const tier = TIERS.find((t) => orders >= t.orders && t.orders > 0 || spend >= t.spend && t.spend > 0) || TIERS[2];
  const next = TIERS[TIERS.indexOf(tier) - 1] || null;
  const m = (key, label, done) => ({ key, label, done: !!done });
  const milestones = [
    m('first', 'First purchase delivered', orders >= 1), m('p5', '5 pieces collected', r.pieces >= 5), m('p25', '25 pieces collected', r.pieces >= 25), m('p100', '100 pieces collected', r.pieces >= 100),
    m('review', 'First review written', r.reviews >= 1), m('tracker', '10 pieces in My Collection', r.owned >= 10), m('hunter', 'First saved search or wantlist', r.watches >= 1)
  ];
  return {
    verified: orders >= 1, tier: tier.key, tierName: tier.name, earlyAccess: tier.key !== 'bronze',
    next: next ? { name: next.name, orders: Math.max(0, next.orders - orders), spend: Math.max(0, next.spend - spend) } : null,
    counts: { orders, spend, pieces: Number(r.pieces), reviews: Number(r.reviews), owned: Number(r.owned), wanted: Number(r.wanted), watches: Number(r.watches) },
    memberSince: r.first_at, milestones
  };
}

/** Weekly "Fresh finds" email for collectors who asked for it: up to 8 pieces listed in the last 7 days. */
async function digest(publicUrl = '') {
  const users = await db.many(`SELECT id, email, name FROM users WHERE digest_optin AND status = 'active' AND email <> '' AND (digest_sent_at IS NULL OR digest_sent_at < now() - interval '7 days') LIMIT 500`);
  if (!users.length) return { sent: 0 };
  const items = (await listedItems({ since: new Date(Date.now() - 7 * 864e5) })).filter((i) => i.listed_at && new Date(i.listed_at) > new Date(Date.now() - 7 * 864e5));
  // fair: at most 2 per shop
  const per = new Map(); const pick = [];
  for (const i of items) { const n = per.get(i.shop) || 0; if (n < 2) { per.set(i.shop, n + 1); pick.push(i); } if (pick.length >= 8) break; }
  let sent = 0;
  for (const u of users) {
    if (pick.length) {
      const rows = pick.map((i) => `<li><a href="${mailer.esc(publicUrl + '/shop/' + i.shop + '/p/' + i.id)}">${mailer.esc(i.name)}</a> – ${mailer.esc(inr(i.price))}</li>`).join('');
      try {
        await mailer.send({ to: u.email, subject: 'Fresh finds this week', text: pick.map((i) => `${i.name} – ${inr(i.price)}`).join('\n') + `\n\nStop these emails: ${publicUrl}/collector/collection`,
          html: await mailer.layout('Fresh finds this week', `<p>New in the shops this week:</p><ul>${rows}</ul><p style="color:#6b7280;font-size:12px">You asked for this weekly email. Stop it in My account → My Collection.</p>`),
          kind: 'digest', headers: { 'List-Unsubscribe': '<' + publicUrl + '/collector/collection>' } });
        sent++;
      } catch (e) { /* next week */ }
    }
    await db.q('UPDATE users SET digest_sent_at = now() WHERE id = $1', [u.id]);
  }
  return { sent };
}

module.exports = { cleanQuery, matches, describe, listedItems, watchAlerts, syncPurchases, status, digest, TIERS, norm };
