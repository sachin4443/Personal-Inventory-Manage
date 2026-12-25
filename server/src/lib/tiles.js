'use strict';
/* Home page tiles (Admin → Marketing → Home tiles). The home page is a grid of tiles; each tile opens its products.
   Stored in settings key "tiles" as { list: [...] }. An empty list means "use the standard tiles" (built in the browser
   from the shop's own data), so a new site never shows an empty home page.

   A tile: { id, on, variant, size, title, sub, subs: [{ en, hi, hl }] (≤ 3, take turns), icon, badge, target: { type, value }, start, end }
     variant  offer | bucket | collection | spotlight | info
     size     s (1×1) | w (2×1, wide) | t (1×2, tall) | xl (2×2, feature)
     target   bucket (deal, off50, under, free, gifts, continue, newest, toprated, fresh, following, completeset) | collection (catalog key) |
              category (name) | search (words) | product (shop/id) | all (the full catalogue) | app | partner | link (/path)
     start/end  dates (YYYY-MM-DD, India time) between which it shows; empty = always
     visual   auto (photos of the tile's own products, changing slowly) | custom (pictures uploaded in Admin, art: ids) |
              icon (no photos: the icon with its small animation)
     interval seconds per picture (2–15, default 4); rotate: change pictures (default on); animate: the small icon
              animation and the slow zoom (default on). Visitors who ask for less motion always get one still picture. */
const v = require('./validate');
const { bad } = require('./errors');

const VARIANTS = ['offer', 'bucket', 'collection', 'spotlight', 'info'];
const SIZES = ['s', 'w', 't', 'xl'];
const BUCKETS = ['deal', 'off50', 'under', 'free', 'gifts', 'continue', 'newest', 'toprated', 'fresh', 'following', 'completeset'];
const TARGETS = ['bucket', 'collection', 'category', 'search', 'product', 'all', 'app', 'partner', 'link'];
// lucide icon names the browser knows (lib/icons.js TILE_ICONS); anything else falls back to the variant's icon
const ICONS = ['Sparkles', 'BadgePercent', 'Percent', 'IndianRupee', 'Truck', 'Gift', 'History', 'Clock3', 'Star', 'Crown', 'Hash', 'Gem',
  'Globe', 'Award', 'Coins', 'Banknote', 'LayoutGrid', 'Smartphone', 'ShieldCheck', 'Handshake', 'Tag', 'Flame', 'Heart', 'BookOpen', 'Search'];
const MAX = 40;
const VISUALS = ['auto', 'custom', 'icon'];
const ART_ID = /^[a-f0-9]{16}$/;

const dateOrEmpty = (x, field) => (x ? v.date(x, { field }) : '');

function clean(list) {
  if (!Array.isArray(list)) throw bad('Tiles must be a list.');
  if (list.length > MAX) throw bad(`At most ${MAX} tiles.`);
  const seen = new Set();
  return list.map((t, k) => {
    const id = String(t.id || `t${k + 1}`).replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || `t${k + 1}`;
    if (seen.has(id)) throw bad(`Two tiles have the id "${id}".`);
    seen.add(id);
    const variant = VARIANTS.includes(t.variant) ? t.variant : 'bucket';
    const size = SIZES.includes(t.size) ? t.size : variant === 'offer' ? 'xl' : 's';
    const tg = t.target || {};
    const type = TARGETS.includes(tg.type) ? tg.type : 'all';
    let value = v.str(tg.value, { field: 'Tile target', max: 120 });
    if (type === 'bucket' && !BUCKETS.includes(value)) throw bad(`Tile "${t.title || id}": choose a bucket (${BUCKETS.join(', ')}).`);
    if (type === 'link' && !/^\/[^\s]*$/.test(value)) throw bad(`Tile "${t.title || id}": a link must start with / (a page of this site).`);
    if (type === 'product' && !/^[a-z0-9-]{4,40}\/\d+$/.test(value)) throw bad(`Tile "${t.title || id}": a product is written shop/number, e.g. seetaram/12.`);
    if (['all', 'app', 'partner'].includes(type)) value = '';
    const start = dateOrEmpty(t.start, 'Start date');
    const end = dateOrEmpty(t.end, 'End date');
    if (start && end && end < start) throw bad(`Tile "${t.title || id}": the end date is before the start date.`);
    const visual = VISUALS.includes(t.visual) ? t.visual : 'auto';
    const art = (Array.isArray(t.art) ? t.art : []).map(String).filter((x) => ART_ID.test(x)).slice(0, 6);
    if (visual === 'custom' && !art.length) throw bad(`Tile "${t.title || id}": upload at least one picture, or choose "Product photos".`);
    return {
      id, on: t.on !== false, variant, size,
      title: v.str(t.title, { field: 'Tile title', max: 60, required: true }),
      sub: v.str(t.sub, { field: 'Tile text', max: 120 }),
      // up to 3 subtitle lines that take turns, each in English, Hindi and Hinglish (empty = the standard line for this tile)
      subs: (Array.isArray(t.subs) ? t.subs : []).slice(0, 3).map((x) => ({
        en: v.str(x && x.en, { field: 'Subtitle (English)', max: 60 }), hi: v.str(x && x.hi, { field: 'Subtitle (Hindi)', max: 60 }), hl: v.str(x && x.hl, { field: 'Subtitle (Hinglish)', max: 60 })
      })).filter((x) => x.en || x.hi || x.hl),
      icon: ICONS.includes(t.icon) ? t.icon : '',
      badge: v.str(t.badge, { field: 'Badge', max: 24 }),
      target: { type, value }, start, end,
      visual, art, interval: Math.min(15, Math.max(2, Math.round(Number(t.interval)) || 4)),
      rotate: t.rotate !== false, animate: t.animate !== false
    };
  });
}

/** India date (the shop's day), so a tile ending "25 Dec" still shows all of 25 Dec. */
const indiaDay = (now = Date.now()) => new Date(now + 5.5 * 3600e3).toISOString().slice(0, 10);
/** The tiles a visitor sees now: switched on and inside their dates. */
function live(list, now = Date.now()) {
  const d = indiaDay(now);
  return (Array.isArray(list) ? list : []).filter((t) => t.on !== false && (!t.start || t.start <= d) && (!t.end || t.end >= d));
}

/** Picture ids used by any tile (to remove uploads no tile uses any more). */
const usedArt = (list) => new Set((Array.isArray(list) ? list : []).flatMap((t) => t.art || []));

module.exports = { clean, live, indiaDay, usedArt, VARIANTS, SIZES, BUCKETS, TARGETS, ICONS, VISUALS, ART_ID };
