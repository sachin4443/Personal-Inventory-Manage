/* The home page as a grid of tiles ("bento"). Each tile opens its products (a deal bucket, a collection, a category,
   a search, a product, the full catalogue, the app page or the seller page).
   - Admin → Marketing → Home tiles sets the tiles; with none set, the standard tiles below are built from the shop's data.
   - Sizes: s 1×1, w 2×1 (wide), t 1×2 (tall), xl 2×2 (feature). Columns: 2 on phones, 3 on tablets, 4 on wide screens
     (CSS container queries, so the grid is right on the first paint – no layout shift).
   - Packing: CSS grid "dense" fills holes with later tiles. The same packing is worked out here, and any holes that
     are left (often at the end) are filled with 1×1 product tiles from the fair curation pool (in stock, with a photo
     and a price, at most 2 per seller). It is worked out again when the width changes or a tile is hidden.
   - Colours come from the theme tokens; motion is transform/opacity only and stops under prefers-reduced-motion. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles, BadgePercent, Percent, IndianRupee, Truck, Gift, History, Clock3, Star, Crown, Hash, Gem, Globe, Award, Coins, Banknote,
  LayoutGrid, Smartphone, ShieldCheck, Handshake, Tag, Flame, Heart, BookOpen, Search, ArrowRight
} from 'lucide-react';
import { t as tx } from './i18n';
import { BUCKETS, bucketByKey, bucketItems, bucketWords } from './buckets';
import { COLLECTIONS as CATALOG_COLLECTIONS } from './catalog';
import { COLLECTION_ICONS, categoryIcon } from './icons';

export const TILE_ICONS = { Sparkles, BadgePercent, Percent, IndianRupee, Truck, Gift, History, Clock3, Star, Crown, Hash, Gem, Globe, Award, Coins, Banknote,
  LayoutGrid, Smartphone, ShieldCheck, Handshake, Tag, Flame, Heart, BookOpen, Search };
const BUCKET_ICON = { deal: 'Sparkles', off50: 'BadgePercent', under: 'IndianRupee', free: 'Truck', gifts: 'Gift', continue: 'History', newest: 'Clock3', toprated: 'Star' };
const SPAN = { s: [1, 1], w: [2, 1], t: [1, 2], xl: [2, 2] };

/** Where a tile goes. */
export function tileHref(t) {
  const g = t.target || {};
  const v = String(g.value || '');
  switch (g.type) {
    case 'bucket': { const b = bucketByKey(v); return b ? `/deals/${b.slug}` : '/'; }
    case 'collection': { const c = CATALOG_COLLECTIONS.find((x) => x.key === v); return c ? `/collection/${c.slug}` : '/'; }
    case 'category': return `/?view=all&cat=${encodeURIComponent(v)}`;
    case 'search': return `/?view=all&q=${encodeURIComponent(v)}`;
    case 'product': { const [s, id] = v.split('/'); return s && id ? `/shop/${s}/p/${id}` : '/'; }
    case 'app': return '/app';
    case 'partner': return '/partner';
    case 'link': return v.startsWith('/') ? v : '/';
    default: return '/?view=all';
  }
}

/** The products behind a tile (for its count and its picture), or null when it has none (app, partner, link). */
function tileItems(t, items, ctx, me) {
  const g = t.target || {};
  if (g.type === 'bucket') {
    const b = bucketByKey(g.value);
    if (!b || (b.personal && !me)) return [];
    return bucketItems(b, items, ctx);
  }
  if (g.type === 'collection') { const c = CATALOG_COLLECTIONS.find((x) => x.key === g.value); return c ? items.filter((i) => i.inStock && c.test(i)) : []; }
  if (g.type === 'category') return items.filter((i) => i.inStock && i.category === g.value);
  if (g.type === 'all') return items.filter((i) => i.inStock);
  if (g.type === 'product') { const [s, id] = String(g.value || '').split('/'); return items.filter((i) => i.shop === s && String(i.id) === id); }
  return null;
}

/** The standard tiles, built from what the shop has (used while Admin → Home tiles is empty). */
export function defaultTiles({ ctx, items, me, inApp, collections }) {
  const has = (key) => { const b = bucketByKey(key); return b && !(b.personal && !me) && bucketItems(b, items, ctx).length > 0; };
  const out = [];
  const bucket = (key, size, variant = 'bucket', extra = {}) => {
    if (!has(key)) return;
    const b = bucketByKey(key);
    out.push({ id: 'd-' + key, variant, size, title: b.name, sub: b.sub, icon: BUCKET_ICON[key], target: { type: 'bucket', value: key }, ...extra });
  };
  bucket('deal', 'xl', 'offer', { badge: 'Deals' });
  bucket('continue', 'w');
  bucket('off50', 'w', 'offer', { badge: '{off}%+' });
  bucket('under', 's');
  bucket('free', 's');
  bucket('newest', 'w');
  bucket('gifts', 's');
  bucket('toprated', 's');
  (collections || []).forEach((c) => out.push({ id: 'c-' + c.k, variant: 'collection', size: 's', title: c.t, icon: '', target: { type: 'collection', value: c.k } }));
  out.push({ id: 'd-all', variant: 'info', size: 'w', title: 'Explore collection', sub: 'Every coin and note, with filters', icon: 'LayoutGrid', target: { type: 'all', value: '' } });
  if (!inApp) out.push({ id: 'd-app', variant: 'info', size: 's', title: 'Get the app', sub: 'Android', icon: 'Smartphone', target: { type: 'app', value: '' } });
  out.push({ id: 'd-sell', variant: 'info', size: 's', title: 'Become a seller', sub: 'Open your shop', icon: 'Handshake', target: { type: 'partner', value: '' } });
  return out;
}

/** Dense packing (the same rule as CSS grid-auto-flow: dense): how many 1×1 holes remain. */
export function holesAfterPacking(tiles, cols) {
  const rows = [];
  const free = (r, c) => !(rows[r] && rows[r][c]);
  const fits = (r, c, w, h) => { if (c + w > cols) return false; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!free(r + y, c + x)) return false; return true; };
  let used = 0;
  for (const t of tiles) {
    const [w0, h] = SPAN[t.size] || SPAN.s;
    const w = Math.min(w0, cols);
    for (let r = 0; ; r++) {
      let placed = false;
      for (let c = 0; c + w <= cols; c++) {
        if (fits(r, c, w, h)) {
          for (let y = 0; y < h; y++) { rows[r + y] = rows[r + y] || []; for (let x = 0; x < w; x++) rows[r + y][c + x] = 1; }
          used += w * h; placed = true; break;
        }
      }
      if (placed) break;
    }
  }
  return rows.length * cols - used;
}

function useCols(ref, present) {
  const read = () => { const el = ref.current; if (!el) return 2; return Number(getComputedStyle(el).getPropertyValue('--cols')) || 2; };
  const [cols, setCols] = useState(2);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setCols(read());
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setCols(read()));
    ro.observe(el);
    return () => ro.disconnect();
  }, [present]); // eslint-disable-line react-hooks/exhaustive-deps -- again when the grid first appears (products load later)
  return cols;
}

function Stars({ r }) {
  if (!r || !r.n) return null;
  return <span className="tile-stars" aria-label={`${r.avg} out of 5, ${r.n} review${r.n === 1 ? '' : 's'}`}><Star size={12} fill="currentColor" aria-hidden="true" />{Number(r.avg).toFixed(1)}<small>({r.n})</small></span>;
}

/** One tile. */
export function Tile({ t, n, count, pic, item, photoUrl, money, onGo, ctx }) {
  const Icon = TILE_ICONS[t.icon] || (t.variant === 'collection' ? COLLECTION_ICONS[t.target?.value] : null) || (t.target?.type === 'category' ? categoryIcon(t.target.value) : null) || Sparkles;
  const href = item ? `/shop/${item.shop}/p/${item.id}` : tileHref(t);
  const title = bucketWords(t.title || '', ctx);
  const sub = t.sub ? bucketWords(t.sub, ctx) : '';
  const go = (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return; e.preventDefault(); onGo(href, item); };
  const big = t.size === 'xl' || t.size === 't';
  if (t.variant === 'spotlight' && item) {
    return (
      <a href={href} onClick={go} className={`tile tile-spot sz-${t.size}`} style={{ '--i': n }} aria-label={`${item.name}, ${money(item.price, item.cur)}`}>
        <span className="tile-pic"><img src={photoUrl(item.shop, item.photos[0], 320)} alt="" loading="lazy" decoding="async" width="240" height="240" /></span>
        <span className="tile-spot-txt"><b>{item.name}</b><span className="tile-spot-price">{money(item.price, item.cur)}{item.off ? <em className="off sm">{item.off}%</em> : null}</span><Stars r={item.rating} /></span>
      </a>
    );
  }
  return (
    <a href={href} onClick={go} className={`tile tile-${t.variant} sz-${t.size}`} style={{ '--i': n }}
      aria-label={`${title}${sub ? ', ' + sub : ''}${count != null ? `, ${count} piece${count === 1 ? '' : 's'}` : ''}`}>
      {pic && big && <span className="tile-bg" aria-hidden="true"><img src={photoUrl(pic.shop, pic.photos[0], 480)} alt="" loading="lazy" decoding="async" width="360" height="360" /></span>}
      <span className="tile-ico" aria-hidden="true"><Icon size={big ? 26 : 22} strokeWidth={1.7} /></span>
      {t.badge && <span className="tile-badge">{bucketWords(t.badge, ctx)}</span>}
      <span className="tile-txt">
        <b className="tile-title">{tx(title) === title ? title : tx(title)}</b>
        {sub && <small className="tile-sub">{tx(sub) === sub ? sub : tx(sub)}</small>}
        {count != null && count > 0 && <small className="tile-n">{tx(count === 1 ? '{n} piece' : '{n} pieces', { n: count })}</small>}
      </span>
      <ArrowRight className="tile-go" size={18} aria-hidden="true" />
    </a>
  );
}

const FILLERS = [
  { id: 'f-corner', variant: 'info', size: 's', title: "Collector's Corner", sub: 'Grades, fancy numbers, care', icon: 'BookOpen', target: { type: 'link', value: '/corner' } },
  { id: 'f-learn', variant: 'info', size: 's', title: 'Learn', sub: 'Guides for collectors', icon: 'History', target: { type: 'link', value: '/learn' } },
  { id: 'f-help', variant: 'info', size: 's', title: 'Help & FAQ', sub: 'Orders, delivery, payment', icon: 'ShieldCheck', target: { type: 'link', value: '/help' } }
];

/** The grid. tiles: from the admin (settings.tiles) or [] for the standard ones; pool: products for the hole-filling tiles. */
export function TileGrid({ tiles, items, ctx, me, inApp, collections, pool, photoUrl, money, onGo }) {
  const ref = useRef(null);
  const cols = useCols(ref);
  const shown = useMemo(() => {
    const std = () => defaultTiles({ ctx, items, me, inApp, collections });
    const pick = (src) => {
      const out = [];
      for (const t of src.filter((x) => x.on !== false)) {
      const list = tileItems(t, items, ctx, me);
      // a tile whose products are gone (or a personal tile when signed out) hides, and the grid packs again
      if (list && !list.length) continue;
      if (t.target?.type === 'app' && inApp) continue;
      const withPhoto = list ? list.find((i) => i.photos && i.photos[0]) : null;
      out.push({ t, count: list && t.target?.type !== 'product' ? list.length : null, pic: withPhoto,
        item: t.variant === 'spotlight' && t.target?.type === 'product' ? list[0] : null });
      }
      return out;
    };
    const own = tiles && tiles.length ? pick(tiles) : [];
    // the admin's own tiles; if none of them has anything to show today, the standard tiles (never a blank home page)
    return own.length ? own : pick(std());
  }, [tiles, items, ctx, me, inApp, collections]);
  // fill the holes the packing leaves with product tiles (fair: at most 2 per seller, not already on a tile)
  const filled = useMemo(() => {
    const holes = holesAfterPacking(shown.map((x) => x.t), cols);
    if (!holes) return shown;
    const used = new Set(shown.filter((x) => x.item).map((x) => `${x.item.shop}:${x.item.id}`));
    const per = new Map(); const extra = [];
    const ok = (i) => i.inStock && Number(i.price) > 0 && i.photos && i.photos[0];
    // first at most 2 per seller (fair); when no other seller has more, more from the same sellers
    for (const cap of [2, Infinity]) {
      for (const i of pool || []) {
        if (extra.length >= holes) break;
        const k = `${i.shop}:${i.id}`;
        if (used.has(k) || !ok(i)) continue;
        const c = per.get(i.shop) || 0;
        if (c >= cap) continue;
        per.set(i.shop, c + 1); used.add(k);
        extra.push({ t: { id: 'fill-' + k, variant: 'spotlight', size: 's', target: { type: 'product', value: `${i.shop}/${i.id}` } }, item: i, count: null });
      }
    }
    // still room (a small shop): the site's own guide pages
    for (const f of FILLERS) {
      if (extra.length >= holes) break;
      if (shown.some((x) => x.t.target?.value === f.target.value)) continue;
      extra.push({ t: f, count: null });
    }
    return shown.concat(extra);
  }, [shown, cols, pool]);
  return (
    <section className="tiles-wrap" aria-label={tx('Shop')}>
      <div className="tiles" ref={ref}>
        {filled.map((x, n) => <Tile key={x.t.id} t={x.t} n={n} count={x.count} pic={x.pic} item={x.item} ctx={ctx} photoUrl={photoUrl} money={money} onGo={onGo} />)}
      </div>
    </section>
  );
}

export { BUCKETS };
