/**
 * /api/tools – read-only data for AI agents (the WebMCP tools a page offers, see web/src/lib/webmcp.js): product search and the
 * collection list. Exactly what an anonymous visitor sees on the shop, live from the same queries – no sign-in, no
 * cost prices, no stock counts, no seller contact details. Rate-limited per address; every call is counted and logged
 * (see agentUsage in app.js) so misuse can be spotted.
 */
const express = require('express');
const { h } = require('../lib/http');
const settings = require('../services/settings');

const MAX = 20;
const clean = (x, n = 80) => String(x == null ? '' : x).replace(/[\u0000-\u001F]/g, ' ').trim().slice(0, n);
const words = (x) => clean(x, 120).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}₹]+/gu, ' ').split(' ').filter((w) => w.length > 1);

/** One product as an agent may see it (all of this is on the product page for anyone). */
function card(i, base) {
  const path = require('../services/seo').productPath(i.shop, i.id, i.name);
  return {
    id: Number(i.id), shop: i.shop, name: i.name, url: base + path,
    price: i.price > 0 ? Number(i.price) : null, mrp: i.mrp > i.price ? Number(i.mrp) : null, currency: 'INR',
    available: i.inStock ? 'in_stock' : i.reserved ? 'reserved' : 'sold_out',
    category: i.category || null, country: i.country || null, denomination: i.denomination || null, year: i.year_series || null,
    grade: i.grade || null, signature: i.governor || null, serial: i.serial_no || null, fancy_number: i.fancy_type || null,
    image: i.photos && i.photos[0] ? `${base}/api/shop/${encodeURIComponent(i.shop)}/photo/${Number(i.photos[0])}?w=480` : null
  };
}

async function live() {
  const plans = require('../services/plans');
  const m = await settings.get('market'); const site = await settings.get('site');
  if (site.storefront === false || m.enabled === false) return [];
  const shops = await plans.marketShops();
  return shops.length ? plans.marketItems(shops, m.order) : [];
}

module.exports = function agentRoutes(cfg) {
  const r = express.Router();
  const base = () => cfg.publicUrl.replace(/\/$/, '');

  // search_products: words (all must match) over name, category, country, denomination, year, grade, signature, serial
  r.get('/search', h(async (req) => {
    const q = req.query;
    const want = words(q.query || q.q);
    const cat = clean(q.category).toLowerCase(); const country = clean(q.country).toLowerCase();
    const min = Number(q.min_price); const max = Number(q.max_price);
    const onlyStock = String(q.in_stock) === 'true' || String(q.in_stock) === '1';
    const n = Math.min(MAX, Math.max(1, Number(q.limit) || 10));
    const hits = (await live()).filter((i) => {
      if (onlyStock && !i.inStock) return false;
      if (cat && String(i.category || '').toLowerCase() !== cat) return false;
      if (country && !String(i.country || '').toLowerCase().includes(country)) return false;
      if (Number.isFinite(min) && min > 0 && !(i.price >= min)) return false;
      if (Number.isFinite(max) && max > 0 && !(i.price <= max)) return false;
      if (!want.length) return true;
      const hay = words([i.name, i.category, i.country, i.denomination, i.year_series, i.grade, i.governor, i.serial_no, i.fancy_type, i.code].join(' ')).join(' ');
      return want.every((w) => hay.includes(w));
    });
    return { query: want.join(' '), total: hits.length, shown: Math.min(n, hits.length), results: hits.slice(0, n).map((i) => card(i, base())),
      note: 'Prices are in Indian rupees. Use get_product for the full description and the current price before telling a buyer.' };
  }));

  // list_collections: the themed collections and deal pages that have products right now
  r.get('/collections', h(async () => {
    const seo = require('../services/seo');
    const B = require('../lib/buckets');
    const cat = await seo.catalogue();
    const s = await settings.all();
    const ctx = { site: s.branding.appName || '', under: Number(s.site.underPrice) > 0 ? Number(s.site.underPrice) : 500, bigOff: Number(s.site.bigOff) > 0 ? Number(s.site.bigOff) : 50, freeOf: () => null };
    const out = [];
    for (const c of seo.COLLECTIONS) { const k = cat.items.filter(c.test).length; if (k && k < cat.items.length) out.push({ kind: 'collection', name: c.name, url: `${base()}/collection/${c.slug}`, products: k }); }
    for (const bk of B.BUCKETS) { if (bk.personal || bk.key === 'free') continue; const k = B.pick(bk, cat.items, ctx).length; if (k) out.push({ kind: 'deals', name: B.words(bk.name, ctx), url: `${base()}/deals/${bk.slug}`, products: k }); }
    const categories = [...new Set(cat.items.map((i) => i.category).filter(Boolean))].sort();
    return { collections: out, categories };
  }));
  return r;
};
module.exports.card = card;
