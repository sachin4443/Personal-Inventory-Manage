/* Home page buckets – the same rules as server/src/lib/buckets.js (the server draws /deals/<slug> for search engines).
   ctx = { under, bigOff, freeOf(item) → free-delivery amount or null, recent: [ids], recommended: [ids] }.
   Sold-out pieces never show. "Continue shopping" is only for signed-in shoppers. */
import { t } from './i18n';

export const BUCKETS = [
  { key: 'deal', slug: 'grab-the-deal', name: 'Deal for you', sub: 'Grab the deal', title: 'Deals on Coins & Banknotes', test: (i) => Number(i.mrp) > Number(i.price) },
  { key: 'off50', slug: 'big-discount', name: '{off}% off', sub: 'Big savings on the list price', title: '{off}% Off or More – Coins & Banknotes',
    test: (i, c) => Number(i.mrp) > 0 && (1 - Number(i.price) / Number(i.mrp)) * 100 >= c.bigOff - 0.05 },
  { key: 'under', slug: 'under-budget', name: 'Under ₹{under}', sub: 'Start a collection', title: 'Coins & Banknotes Under ₹{under}', test: (i, c) => Number(i.price) > 0 && Number(i.price) < c.under },
  { key: 'free', slug: 'free-delivery', name: 'Free delivery', sub: 'Ships free on its own', title: 'Free Delivery – Coins & Banknotes', test: (i, c) => { const f = c.freeOf(i); return f != null && Number(i.price) >= f; } },
  { key: 'gifts', slug: 'gifts', name: 'Gifts for your well-wishers', sub: 'Picked to give', title: 'Coin & Banknote Gifts', test: (i) => !!i.gift },
  { key: 'continue', slug: 'continue-shopping', name: 'Continue shopping', sub: 'Pick up where you left off', title: 'Continue shopping', personal: true, test: (i, c) => (c.recent || []).includes(`${i.shop}:${i.id}`) },
  { key: 'newest', slug: 'newly-added', name: 'Newly added', sub: 'Fresh in the shop', title: 'Newly Added Coins & Banknotes', test: () => true },
  { key: 'toprated', slug: 'top-rated', name: 'Top rated', sub: '4★ and above', title: 'Top Rated Coins & Banknotes', test: (i) => !!i.rating && i.rating.n > 0 && i.rating.avg >= 4 },
  { key: 'fresh', slug: 'fresh-finds', name: 'Fresh finds this week', sub: 'Listed in the last 7 days', title: 'Fresh Finds This Week', test: (i) => !!i.listed_at && Date.now() - new Date(i.listed_at).getTime() < 7 * 864e5 },
  { key: 'following', slug: 'following', name: 'New in what you follow', sub: 'From your saved searches and wantlist', title: 'New in what you follow', personal: true, test: (i, c) => (c.following || []).includes(`${i.shop}:${i.id}`) },
  { key: 'completeset', slug: 'complete-your-set', name: 'Complete your set', sub: 'Pieces missing from your series', title: 'Complete your set', personal: true, test: (i, c) => inSeries(i, c) }
];
const low = (x) => String(x || '').trim().toLowerCase();
/** A piece of a series (signatory / ruler) the collector owns, that they don't own yet. */
function inSeries(i, c) {
  const s = c.series || {};
  if (!(s.governors || []).length && !(s.rulers || []).length) return false;
  if ((c.owned || []).includes(`${i.shop}:${i.id}`)) return false;
  return (!!i.governor && (s.governors || []).includes(low(i.governor))) || (!!i.ruler && (s.rulers || []).includes(low(i.ruler)));
}
export const bucketBySlug = (s) => BUCKETS.find((b) => b.slug === s) || null;
export const bucketByKey = (k) => BUCKETS.find((b) => b.key === k) || null;

/** "{off}% off" → "50% off"; translated first, so the numbers stay. */
export const bucketWords = (s, c) => t(s, { off: c.bigOff, under: Number(c.under).toLocaleString('en-IN') }).replace(/\{off\}/g, c.bigOff).replace(/\{under\}/g, Number(c.under).toLocaleString('en-IN'));

/** The bucket's products: in stock and passing its rule. Newest first; "Newly added" keeps at most 3 per seller;
    "Deal for you" puts a signed-in shopper's recommendations first; "Continue shopping" keeps the viewing order. */
export function bucketItems(b, items, c) {
  let list = items.filter((i) => i.inStock && b.test(i, c));
  list.sort((x, y) => Number(y.id) - Number(x.id));
  if (b.key === 'newest') {
    const per = new Map();
    list = list.filter((i) => { const n = (per.get(i.shop) || 0) + 1; per.set(i.shop, n); return n <= 3; }).slice(0, 60);
  }
  if (b.key === 'fresh') list.sort((x, y) => new Date(y.listed_at) - new Date(x.listed_at));
  if (b.key === 'toprated') list.sort((x, y) => y.rating.avg - x.rating.avg || y.rating.n - x.rating.n);
  const key = (i) => `${i.shop}:${i.id}`;
  if (b.key === 'continue') { const pos = new Map((c.recent || []).map((k, n) => [k, n])); list.sort((x, y) => pos.get(key(x)) - pos.get(key(y))); }
  if (b.key === 'deal' && (c.recommended || []).length) { const rec = new Set(c.recommended); list.sort((x, y) => Number(rec.has(key(y))) - Number(rec.has(key(x)))); }
  return list;
}

/** Bucket context from the site settings and the shops. fy: the signed-in shopper's GET /me/for-you ("shop:id" keys); rec: recommended items. */
export function bucketCtx(settings, shopBy, fy, rec) {
  const site = (settings && settings.site) || {};
  const def = settings && settings.freeDelivery != null ? Number(settings.freeDelivery) : null;
  return {
    under: Number(site.underPrice) > 0 ? Number(site.underPrice) : 500,
    bigOff: Number(site.bigOff) > 0 ? Number(site.bigOff) : 50,
    freeOf: (i) => { const d = shopBy.get(i.shop)?.delivery; const f = d && d.freeAbove != null ? Number(d.freeAbove) : def; return f == null || !(f > 0) ? null : f; },
    recent: fy ? fy.recent || [] : [],
    following: fy ? fy.following || [] : [],
    owned: fy ? fy.owned || [] : [],
    series: fy ? fy.series || null : null,
    recommended: (rec || []).map((i) => `${i.shop}:${i.id}`)
  };
}
