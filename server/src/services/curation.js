'use strict';
/* Home page curation: a fair, quality-gated, rotating mix across all sellers.
   - Hard gates: a product is never shown in a section when it is out of stock / on hold, or its listing is incomplete
     (no photo, no price, no grade or no year).
   - Every product that passes gets a score from weighted signals (listing quality, seller trust, freshness, engagement,
     plan tier, admin pin). The plan tier is a CAPPED boost: it can lift a product, never guarantee a place.
   - Sections are filled by a weighted random draw (so a refresh gives a different mix within the same hour's pool),
     with at most `perSeller` products of one seller per section, and a slot kept for sellers in their first weeks.
   - The admin sets weights, caps, pins, editor's picks and exclusions (settings key "curation"), and can see why a
     product ranks where it does (explain()). Nothing here is hard-coded that the admin cannot change. */
const db = require('../db');
const settings = require('./settings');

const DEFAULTS = {
  enabled: true,
  weights: { quality: 30, trust: 25, freshness: 20, engagement: 15, rating: 10, plan: 10 },
  planCap: 0.15,        // the plan tier adds at most this share of the maximum score
  perSeller: 2,         // products of one seller per section
  newSellerDays: 30,    // sellers whose first listing is this recent get one guaranteed slot per section
  freshDays: 21,        // freshness halves every this many days
  sectionSize: 12,
  rotationMinutes: 60,  // the pool is reshuffled at least this often; each visit also draws its own mix
  sections: { fresh: true, trending: true, verified: true, editors: true },
  pins: [],             // item ids always first in "Editor's picks"
  editors: [],          // item ids chosen by the admin for "Editor's picks"
  excludeItems: [],
  excludeSellers: []
};

async function config() {
  const c = (await settings.all()).curation || {};
  return { ...DEFAULTS, ...c, weights: { ...DEFAULTS.weights, ...(c.weights || {}) }, sections: { ...DEFAULTS.sections, ...(c.sections || {}) } };
}

const clamp01 = (x) => Math.max(0, Math.min(1, Number(x) || 0));

/** Why a product cannot be shown in a curated section (null = it can). */
function gate(i) {
  if (!i.inStock) return i.reserved ? 'on hold for an order' : 'out of stock';
  if (!i.photos || !i.photos.length) return 'no photo';
  if (!(Number(i.price) > 0)) return 'no price';
  if (!String(i.grade || '').trim()) return 'no grade';
  if (!String(i.year_series || '').trim()) return 'no year';
  return null;
}

/** Signals per seller and per product that the item list itself does not carry (views, wishlists, order handling). */
async function signals(itemIds, bizIds) {
  if (!itemIds.length) return { views: new Map(), wish: new Map(), sellers: new Map() };
  const [views, wish, sellers] = await Promise.all([
    db.many(`SELECT item_id, count(DISTINCT visitor)::int AS n FROM page_views WHERE item_id = ANY($1::bigint[]) AND day >= CURRENT_DATE - 30 GROUP BY item_id`, [itemIds]),
    db.many('SELECT item_id, count(*)::int AS n FROM wishlists WHERE item_id = ANY($1::bigint[]) GROUP BY item_id', [itemIds]),
    // order handling in the last 180 days: how many were confirmed with an invoice, how many cancelled, how fast
    db.many(`SELECT business_id, count(*)::int AS orders,
        count(*) FILTER (WHERE invoiced_at IS NOT NULL)::int AS invoiced,
        count(*) FILTER (WHERE status IN ('cancelled', 'rejected'))::int AS cancelled,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (invoiced_at - created_at)) / 3600) FILTER (WHERE invoiced_at IS NOT NULL) AS hours
      FROM orders WHERE business_id = ANY($1::bigint[]) AND created_at > now() - interval '180 days' GROUP BY business_id`, [bizIds])
  ]);
  return {
    views: new Map(views.map((r) => [Number(r.item_id), r.n])),
    wish: new Map(wish.map((r) => [Number(r.item_id), r.n])),
    sellers: new Map(sellers.map((r) => [Number(r.business_id), r]))
  };
}

/** Scores 0–100 with the part each signal added, so the admin can see why. */
function score(i, shop, sig, cfg, now = Date.now()) {
  const w = cfg.weights;
  const total = Object.values(w).reduce((a, b) => a + (Number(b) || 0), 0) || 1;
  // listing quality: front and back photos, the catalogue fields, a description
  const filled = ['country', 'denomination', 'governor', 'year_series', 'grade'].filter((k) => String(i[k] || '').trim()).length / 5;
  const quality = clamp01(0.45 * Math.min(i.photos.length, 2) / 2 + 0.35 * filled + 0.2 * Math.min(i._descLen || 0, 200) / 200);
  // seller trust: verified, and how orders are handled (neutral 0.5 when a seller has had no orders yet)
  const o = sig.sellers.get(i._biz);
  let perf = 0.5;
  if (o && o.orders >= 3) {
    const done = o.invoiced / o.orders;
    const cancel = o.cancelled / o.orders;
    const speed = o.hours === null || o.hours === undefined ? 0.5 : clamp01(1 - Number(o.hours) / 72); // invoiced within 3 days = good
    perf = clamp01(0.45 * done + 0.25 * (1 - cancel) + 0.3 * speed);
  }
  const trust = clamp01(0.4 * (shop && shop.verified ? 1 : 0) + 0.6 * perf);
  // freshness: halves every freshDays
  const ageDays = Math.max(0, (now - new Date(i.created_at).getTime()) / 864e5);
  const freshness = Math.pow(0.5, ageDays / Math.max(1, cfg.freshDays));
  // engagement: views and wishlists in the last 30 days (log scale, so one viral item cannot dominate)
  const v = sig.views.get(Number(i.id)) || 0;
  const wl = sig.wish.get(Number(i.id)) || 0;
  const engagement = clamp01(Math.log1p(v + 4 * wl) / Math.log1p(200));
  // reviews: the average pulled towards 3.5 stars while there are few, so one 5-star review cannot jump the queue;
  // no reviews = neutral (0.625), so new pieces are not pushed down
  const rt = i.rating && i.rating.n ? i.rating : null;
  const rating = clamp01(((rt ? rt.avg * rt.n : 0) + 3.5 * 3) / ((rt ? rt.n : 0) + 3) / 4 - 0.25);
  // plan tier: the plan's boost (0–100), then capped
  const boost = shop && shop.perks ? clamp01(Number(shop.perks.boost) / 100) : 0;
  const parts = {
    quality: (Number(w.quality) || 0) * quality,
    trust: (Number(w.trust) || 0) * trust,
    freshness: (Number(w.freshness) || 0) * freshness,
    engagement: (Number(w.engagement) || 0) * engagement,
    rating: (Number(w.rating) || 0) * rating
  };
  const base = Object.values(parts).reduce((a, b) => a + b, 0);
  parts.plan = Math.min((Number(w.plan) || 0) * boost, cfg.planCap * total);
  const s = (100 * (base + parts.plan)) / total;
  for (const k of Object.keys(parts)) parts[k] = Math.round((1000 * parts[k]) / total) / 10;
  return { score: Math.round(s * 10) / 10, parts, raw: { quality, trust, freshness, engagement, rating, reviews: rt ? rt.n : 0, boost, views: v, wishlists: wl, ageDays: Math.round(ageDays) } };
}

/* deterministic pseudo-random numbers: the same seed gives the same draw (tests, explain view) */
function rng(seed) {
  let x = (seed >>> 0) || 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 1e9) / 1e9; };
}

/** Weighted draw without replacement (higher score = more likely, never certain), with a per-seller cap
    and one slot for a new seller when there is one. */
function draw(pool, n, cfg, rand, { newSellers = new Set(), used = new Set() } = {}) {
  const keyed = pool.filter((p) => !used.has(p.item.id))
    .map((p) => ({ p, k: Math.pow(rand() || 1e-9, 1 / Math.max(0.5, p.s.score)) }))
    .sort((a, b) => b.k - a.k).map((x) => x.p);
  const out = [];
  const per = new Map();
  const take = (p) => { out.push(p); per.set(p.item._biz, (per.get(p.item._biz) || 0) + 1); used.add(p.item.id); };
  const fresh = keyed.find((p) => newSellers.has(p.item._biz));
  if (fresh && n > 0) take(fresh);
  for (const p of keyed) {
    if (out.length >= n) break;
    if (used.has(p.item.id) && !out.includes(p)) continue;
    if (out.includes(p)) continue;
    if ((per.get(p.item._biz) || 0) >= cfg.perSeller) continue;
    take(p);
  }
  return out;
}

/** The curated home page sections for these products and shops. */
async function sections(items, shops, { seed = null, explain = false } = {}) {
  const cfg = await config();
  if (!cfg.enabled || !items.length) return { sections: [], config: cfg };
  const shopOf = new Map(shops.map((b) => [Number(b.id), b]));
  const exI = new Set((cfg.excludeItems || []).map(Number));
  const exS = new Set((cfg.excludeSellers || []).map(Number));
  const sig = await signals(items.map((i) => Number(i.id)), shops.map((b) => Number(b.id)));
  const now = Date.now();
  const all = items.map((item) => {
    const shop = shopOf.get(item._biz);
    const why = exI.has(Number(item.id)) ? 'excluded by the admin' : exS.has(item._biz) ? 'seller excluded by the admin' : gate(item);
    return { item, shop, why, s: why ? null : score(item, shopOf.get(item._biz) && { ...shopOf.get(item._biz), verified: shopCardVerified(shop) }, sig, cfg, now) };
  });
  const pool = all.filter((x) => !x.why);
  const newSellers = new Set(shops.filter((b) => b.first_listed && now - new Date(b.first_listed).getTime() < cfg.newSellerDays * 864e5 && !b.owner_admin).map((b) => Number(b.id)));
  // the pool changes every rotationMinutes; each visit draws its own mix from it
  const bucket = Math.floor(now / (Math.max(5, cfg.rotationMinutes) * 60e3));
  const rand = rng(seed === null ? (bucket * 7919) ^ Math.floor(Math.random() * 1e9) : seed);
  const n = Math.max(4, Math.min(24, Number(cfg.sectionSize) || 12));
  const used = new Set();
  const out = [];
  const byId = new Map(pool.map((p) => [Number(p.item.id), p]));
  const pack = (key, title, picked) => { if (picked.length >= 2) out.push({ key, title, items: picked.map((p) => p.item.id) }); };
  if (cfg.sections.editors) {
    const ids = [...new Set([...(cfg.pins || []), ...(cfg.editors || [])].map(Number))];
    const picked = ids.map((id) => byId.get(id)).filter(Boolean).slice(0, n);
    picked.forEach((p) => used.add(p.item.id));
    pack('editors', "Editor's picks", picked);
  }
  if (cfg.sections.fresh) {
    // newly listed (last 30 days, else the newest), weighted by score, one seller at most perSeller times
    const recent = pool.filter((p) => p.s.raw.ageDays <= 30);
    pack('fresh', 'Newly listed', draw(recent.length >= 4 ? recent : [...pool].sort((a, b) => a.s.raw.ageDays - b.s.raw.ageDays).slice(0, 60), n, cfg, rand, { newSellers, used }));
  }
  if (cfg.sections.trending) {
    const hot = pool.filter((p) => p.s.raw.views + p.s.raw.wishlists > 0);
    pack('trending', 'Trending now', draw(hot.length >= 4 ? hot : pool, n, cfg, rand, { used }));
  }
  if (cfg.sections.verified) {
    // partner picks: what verified sellers featured themselves, then the rest of their best
    const ver = pool.filter((p) => p.shop && shopCardVerified(p.shop));
    const featured = ver.filter((p) => p.item._featured);
    const picked = draw(featured, n, cfg, rand, { used });
    if (picked.length < n) picked.push(...draw(ver, n - picked.length, cfg, rand, { used }));
    pack('verified', 'Verified partner picks', picked);
  }
  const res = { sections: out, config: cfg };
  if (explain) {
    res.explain = all.map((x) => ({ id: x.item.id, name: x.item.name, code: x.item.code, shop: x.shop ? x.shop.name : '', why: x.why, score: x.s ? x.s.score : null, parts: x.s ? x.s.parts : null, raw: x.s ? x.s.raw : null,
      in: out.filter((sct) => sct.items.includes(x.item.id)).map((sct) => sct.key) }))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  }
  return res;
}

const shopCardVerified = (b) => !!(b && (b.verified || b.owner_admin || (b.perks && b.perks.verified_badge)));

module.exports = { DEFAULTS, config, gate, score, draw, rng, sections, shopCardVerified };
