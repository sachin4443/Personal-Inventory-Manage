'use strict';
/* Home page buckets: groups of products a tile opens at /deals/<slug>. Same rules as web/src/lib/buckets.js.
   The thresholds are site settings (Admin → Website home page): "under" price (default ₹500), "big discount" %
   (default 50) and the free-delivery amount (Admin → Marketplace, default ₹5,000; a seller's own amount wins).
   Sold-out pieces never show in a bucket. "Continue shopping" is personal (signed-in only), so it has no public page. */
const BUCKETS = [
  { key: 'deal', slug: 'grab-the-deal', name: 'Deal for you', title: 'Deals on Coins & Banknotes',
    intro: 'Coins and banknotes on offer right now on {site}.', test: (i) => Number(i.mrp) > Number(i.price) },
  { key: 'off50', slug: 'big-discount', name: '{off}% off', title: '{off}% Off or More – Coins & Banknotes',
    intro: 'Pieces at {off}% or more off the list price on {site}.', test: (i, c) => Number(i.mrp) > 0 && (1 - Number(i.price) / Number(i.mrp)) * 100 >= c.bigOff - 0.05 },
  { key: 'under', slug: 'under-budget', name: 'Under ₹{under}', title: 'Coins & Banknotes Under ₹{under}',
    intro: 'Collectible coins and banknotes priced under ₹{under} on {site}.', test: (i, c) => Number(i.price) > 0 && Number(i.price) < c.under },
  { key: 'free', slug: 'free-delivery', name: 'Free delivery', title: 'Free Delivery – Coins & Banknotes',
    intro: 'Pieces that ship free on their own on {site}.', test: (i, c) => { const f = c.freeOf(i); return f != null && Number(i.price) >= f; } },
  { key: 'gifts', slug: 'gifts', name: 'Gifts for your well-wishers', title: 'Coin & Banknote Gifts',
    intro: 'Gift-worthy coins and banknotes picked by sellers on {site}.', test: (i) => !!i.gift },
  { key: 'newest', slug: 'newly-added', name: 'Newly added', title: 'Newly Added Coins & Banknotes',
    intro: 'The latest coins and banknotes listed on {site}.', test: () => true },
  { key: 'toprated', slug: 'top-rated', name: 'Top rated', title: 'Top Rated Coins & Banknotes',
    intro: 'Pieces customers rated 4 stars or more on {site}.', test: (i) => !!i.rating && i.rating.n > 0 && i.rating.avg >= 4 },
  { key: 'fresh', slug: 'fresh-finds', name: 'Fresh finds this week', title: 'Fresh Finds This Week – Coins & Banknotes',
    intro: 'Coins and banknotes listed in the last 7 days on {site}.', test: (i) => !!i.listed_at && Date.now() - new Date(i.listed_at).getTime() < 7 * 864e5 },
  { key: 'continue', slug: 'continue-shopping', name: 'Continue shopping', personal: true, title: 'Continue shopping', intro: '', test: () => false },
  { key: 'following', slug: 'following', name: 'New in what you follow', personal: true, title: 'New in what you follow', intro: '', test: () => false },
  { key: 'completeset', slug: 'complete-your-set', name: 'Complete your set', personal: true, title: 'Complete your set', intro: '', test: () => false }
];

const words = (s, c) => String(s).replace(/\{off\}/g, c.bigOff).replace(/\{under\}/g, Number(c.under).toLocaleString('en-IN')).replace(/\{site\}/g, c.site || '');

/** The products of one bucket: in stock, passing its rule; newest first ("newly added" keeps at most 3 per seller). */
function pick(bucket, items, c) {
  let list = items.filter((i) => i.inStock && bucket.test(i, c));
  list.sort((a, b) => Number(b.id) - Number(a.id));
  if (bucket.key === 'newest') {
    const per = new Map();
    list = list.filter((i) => { const n = (per.get(i.shop) || 0) + 1; per.set(i.shop, n); return n <= 3; }).slice(0, 60);
  }
  if (bucket.key === 'fresh') list.sort((a, b) => new Date(b.listed_at) - new Date(a.listed_at));
  if (bucket.key === 'toprated') list.sort((a, b) => b.rating.avg - a.rating.avg || b.rating.n - a.rating.n);
  return list;
}

module.exports = { BUCKETS, pick, words, bySlug: (s) => BUCKETS.find((b) => b.slug === s) };
