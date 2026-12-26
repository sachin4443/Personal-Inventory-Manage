/* The home page as a grid of tiles ("bento"). Each tile opens its products (a deal bucket, a collection, a category,
   a search, a product, the full catalogue, the app page or the seller page).
   - Admin → Marketing → Home tiles sets the tiles; with none set, the standard tiles below are built from the shop's data.
   - Sizes: s 1×1, w 2×1 (wide), t 1×2 (tall), xl 2×2 (feature). Columns: 2 on phones, 3 on tablets, 4 on wide screens
     (CSS container queries, so the grid is right on the first paint – no layout shift).
   - Packing: CSS grid "dense" fills holes with later tiles. The same packing is worked out here, and any holes that
     are left (often at the end) are filled with 1×1 product tiles from the fair curation pool (in stock, with a photo
     and a price, at most 2 per seller). It is worked out again when the width changes or a tile is hidden.
   - Colours come from the theme tokens; motion is transform/opacity only and stops under prefers-reduced-motion.
   - Pictures: each deal / collection / category tile shows photos of its own products (fair: at most 2 per seller,
     shuffled once per visit with a different order per tile) and changes slowly from one to the next with a cross-fade
     and a slow zoom. Only the next picture is loaded ahead. It stops when the tile is off-screen or the tab is hidden,
     at most a few tiles change at once on small phones, and under "reduce motion" there is one still picture.
     The admin can choose "my own pictures", "icon only", the seconds per picture, and switch the movement off per tile.
   - Each tile's icon has a small slow animation that matches it (a truck drives, a tag swings, a globe turns …). */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles, BadgePercent, Percent, IndianRupee, Truck, Gift, History, Clock3, Star, Crown, Hash, Gem, Globe, Award, Coins, Banknote,
  LayoutGrid, ChevronDown, Smartphone, ShieldCheck, Handshake, Tag, Flame, Heart, BookOpen, Search, ArrowRight
} from 'lucide-react';
import { t as tx, getLang } from './i18n';
import { tileSubs } from './tileCopy';
import { BUCKETS, bucketByKey, bucketItems, bucketWords } from './buckets';
import { COLLECTIONS as CATALOG_COLLECTIONS } from './catalog';
import { COLLECTION_ICONS, categoryIcon } from './icons';

/* ---------------- motion budget (shared by all tiles) ---------------- */
const reduceMotion = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const lowEnd = () => {
  if (typeof navigator === 'undefined') return false;
  const c = navigator.connection || {};
  return !!(c.saveData || (navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4));
};
/** How many tiles may change pictures at the same time (the first ones on screen get the turn). */
export const rotateCap = () => (lowEnd() ? 2 : 3);
const onScreen = new Map(); // tile id -> its place in the grid, while visible
const mayRotate = (id) => {
  const n = onScreen.get(id);
  if (n == null) return false;
  let before = 0;
  for (const m of onScreen.values()) if (m < n) before += 1;
  return before < rotateCap();
};
if (typeof document !== 'undefined') {
  // a hidden tab pauses every tile animation (CSS reads this flag)
  const flag = () => { if (document.hidden) document.documentElement.setAttribute('data-tab-hidden', ''); else document.documentElement.removeAttribute('data-tab-hidden'); };
  document.addEventListener('visibilitychange', flag);
}
/** One random order per visit, different per tile (so tiles never change in step, and the order stays put while scrolling). */
function visitSeed() {
  try {
    let s = sessionStorage.getItem('sh_tile_seed');
    if (!s) { s = String(Math.floor(Math.random() * 1e9)); sessionStorage.setItem('sh_tile_seed', s); }
    return Number(s);
  } catch (e) { return 1; }
}
function seeded(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 1e6) / 1e6; }; }
const hash = (str) => { let h = 2166136261; for (let k = 0; k < str.length; k++) { h ^= str.charCodeAt(k); h = Math.imul(h, 16777619); } return h >>> 0; };
/** Up to 6 product photos for a tile: in stock, with a photo, at most 2 per seller, shuffled for this visit. */
export function tilePictures(list, tileId, seed = visitSeed()) {
  const rnd = seeded(seed ^ hash(String(tileId)));
  const pool = (list || []).filter((i) => i.inStock !== false && i.photos && i.photos[0]);
  for (let k = pool.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [pool[k], pool[j]] = [pool[j], pool[k]]; }
  const per = new Map(); const out = [];
  for (const i of pool) {
    const c = per.get(i.shop) || 0;
    if (c >= 2) continue;
    per.set(i.shop, c + 1); out.push(i);
    if (out.length >= 6) break;
  }
  return out;
}
/* the small animation for each icon: what it means */
const ACCENT = { Truck: 'drive', Sparkles: 'twinkle', Star: 'twinkle', BadgePercent: 'swing', Percent: 'swing', Tag: 'swing', IndianRupee: 'flip', Coins: 'flip',
  Gift: 'pop', History: 'turn', Clock3: 'turn', Crown: 'bob', Hash: 'flip', Gem: 'shine', Globe: 'spin', Award: 'shine', Banknote: 'wave', Smartphone: 'bob', Flame: 'twinkle', Heart: 'pop' };
const COLL_ACCENT = { british: 'bob', fancy: 'flip', coins: 'shine', notes: 'wave', foreign: 'spin', proof: 'shine' };
const PREMIUM = new Set(['coins', 'proof', 'fancy']);

/** The changing pictures behind a tile's text. srcs: picture addresses (already shuffled). */
function TileVisual({ id, n, srcs, interval = 4, rotate = true, animate = true }) {
  const ref = useRef(null);
  const [cur, setCur] = useState(0);
  const [prev, setPrev] = useState(-1);
  const still = !rotate || srcs.length < 2 || reduceMotion();
  useEffect(() => {
    const tile = ref.current && ref.current.closest('.tile');
    if (!tile) return undefined;
    let visible = false; let timer = 0; let alive = true; let at = 0;
    // only the first few tiles on screen move at all (pictures and the small icon accent): calm, and light on the phone
    const play = (on) => { tile.setAttribute('data-play', on ? '1' : '0'); };
    const sync = () => play(visible && mayRotate(id));
    const syncer = setInterval(sync, 1500);
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) onScreen.set(id, n); else onScreen.delete(id);
      sync();
    }, { rootMargin: '60px' }) : null;
    if (io) io.observe(tile); else { visible = true; onScreen.set(id, n); sync(); }
    if (still) return () => { alive = false; clearInterval(syncer); if (io) io.disconnect(); onScreen.delete(id); };
    const ms = Math.max(2, Math.min(15, Number(interval) || 4)) * 1000;
    const tick = () => {
      if (!alive) return;
      if (!visible || document.hidden || !mayRotate(id)) { timer = setTimeout(tick, 1200); return; }
      const next = (at + 1) % srcs.length;
      const img = new Image();
      const go = () => { if (!alive) return; setPrev(at); setCur(next); at = next; timer = setTimeout(() => { if (alive) setPrev(-1); tick2(); }, 800); };
      img.onload = go; img.onerror = () => { at = next; timer = setTimeout(tick, ms); };
      img.src = srcs[next];
    };
    // a small, different wobble on every change (per tile), so two tiles with the same seconds never fall into step
    const jitter = () => ((hash(String(id)) + at * 977) % 700) - 350;
    const tick2 = () => { timer = setTimeout(tick, Math.max(1200, ms - 800 + jitter())); };
    // staggered start: tiles do not change together
    timer = setTimeout(tick, ms + Math.round(((n * 0.383 + (hash(String(id)) % 1000) / 1000) % 1) * ms));
    return () => { alive = false; clearTimeout(timer); clearInterval(syncer); if (io) io.disconnect(); onScreen.delete(id); };
  }, [id, n, srcs.join('|'), interval, still]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!srcs.length) return null;
  const shown = still ? [0] : [prev, cur].filter((k, x, a) => k >= 0 && a.indexOf(k) === x);
  return (
    <span ref={ref} className={`tile-vis${animate ? '' : ' still'}`} aria-hidden="true">
      {shown.map((k) => (
        <img key={k} src={srcs[k]} alt="" decoding="async" loading={n < 4 && k === 0 ? 'eager' : 'lazy'} fetchPriority={n === 0 && k === 0 ? 'high' : undefined}
          className={k === cur || still ? 'on' : 'off'} width="320" height="320" />
      ))}
    </span>
  );
}

export const TILE_ICONS = { Sparkles, BadgePercent, Percent, IndianRupee, Truck, Gift, History, Clock3, Star, Crown, Hash, Gem, Globe, Award, Coins, Banknote,
  LayoutGrid, Smartphone, ShieldCheck, Handshake, Tag, Flame, Heart, BookOpen, Search };
const BUCKET_ICON = { deal: 'Sparkles', off50: 'BadgePercent', under: 'IndianRupee', free: 'Truck', gifts: 'Gift', continue: 'History', newest: 'Clock3', toprated: 'Star', fresh: 'Flame', following: 'Heart', completeset: 'Award' };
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
  bucket('following', 'w');
  bucket('completeset', 's');
  bucket('fresh', 's');
  (collections || []).forEach((c) => out.push({ id: 'c-' + c.k, variant: 'collection', size: 's', title: c.t, icon: '', target: { type: 'collection', value: c.k } }));
  out.push({ id: 'd-all', variant: 'info', size: 'w', title: 'Explore collection', sub: 'Every coin and note, with filters', icon: 'LayoutGrid', target: { type: 'all', value: '' } });
  if (!inApp) out.push({ id: 'd-app', variant: 'info', size: 's', title: 'Get the app', sub: 'Android', icon: 'Smartphone', target: { type: 'app', value: '' } });
  out.push({ id: 'd-sell', variant: 'info', size: 's', title: 'Sell with us', sub: 'Open your shop', icon: 'Handshake', target: { type: 'partner', value: '' } });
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
export function Tile({ t, n, count, pics, item, photoUrl, money, onGo, ctx }) {
  // the admin's icon, else the deal group's own icon, the collection's, the category's, else a sparkle
  const autoName = t.target?.type === 'bucket' ? BUCKET_ICON[t.target.value] : t.target?.type === 'all' ? 'LayoutGrid' : t.target?.type === 'app' ? 'Smartphone' : t.target?.type === 'partner' ? 'Handshake' : '';
  const Icon = TILE_ICONS[t.icon] || TILE_ICONS[autoName] || (t.variant === 'collection' || t.target?.type === 'collection' ? COLLECTION_ICONS[t.target?.value] : null) || (t.target?.type === 'category' ? categoryIcon(t.target.value) : null) || Sparkles;
  const href = item ? `/shop/${item.shop}/p/${item.id}` : tileHref(t);
  const title = bucketWords(t.title || '', ctx);
  const subs = tileSubs(t, getLang(), tx).map((x) => bucketWords(x, ctx));
  const sub = subs[0] || '';
  const go = (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return; e.preventDefault(); onGo(href, item); };
  const big = t.size === 'xl' || t.size === 't';
  const iconName = TILE_ICONS[t.icon] ? t.icon : autoName;
  const accent = t.animate === false ? '' : (ACCENT[iconName] || (t.variant === 'collection' ? COLL_ACCENT[t.target?.value] : '') || ACCENT[Icon.displayName] || 'bob');
  const premium = t.variant === 'offer' || t.size === 'xl' || (t.variant === 'collection' && PREMIUM.has(t.target?.value));
  const w = t.size === 'xl' ? 720 : t.size === 's' ? 320 : 480;
  const srcs = t.visual === 'icon' ? [] : t.visual === 'custom' && (t.art || []).length
    ? t.art.map((a) => `/api/tile-art/${a}?w=${w}`)
    : (pics || []).map((i) => photoUrl(i.shop, i.photos[0], w));
  if (t.variant === 'spotlight' && item) {
    return (
      <a href={href} onClick={go} className={`tile tile-spot sz-${t.size}`} style={{ '--i': n }} aria-label={`${item.name}, ${money(item.price, item.cur)}`}>
        <span className="tile-pic"><img src={photoUrl(item.shop, item.photos[0], 320)} alt="" loading="lazy" decoding="async" width="240" height="240" /></span>
        <span className="tile-spot-txt"><b>{item.name}</b><span className="tile-spot-price">{money(item.price, item.cur)}{item.off ? <em className="off sm">{item.off}%</em> : null}</span><Stars r={item.rating} /></span>
      </a>
    );
  }
  return (
    <a href={href} onClick={go} className={`tile tile-${t.variant} sz-${t.size}${srcs.length ? ' has-vis' : ''}${premium ? ' premium' : ''}${t.animate === false ? ' no-anim' : ''}`} style={{ '--i': n }}
      aria-label={`${title}${sub ? ', ' + sub : ''}${count != null ? `, ${count} piece${count === 1 ? '' : 's'}` : ''}`}>
      {srcs.length > 0 && <TileVisual id={t.id} n={n} srcs={srcs} interval={t.interval} rotate={t.rotate !== false} animate={t.animate !== false} />}
      <span className={`tile-ico${accent ? ' acc-' + accent : ''}`} aria-hidden="true"><Icon size={big ? 26 : 22} strokeWidth={1.7} /></span>
      {t.badge && <span className="tile-badge">{bucketWords(t.badge, ctx)}</span>}
      <span className="tile-txt">
        <b className="tile-title">{tx(title) === title ? title : tx(title)}</b>
        {subs.length > 0 && <TileSub id={t.id} lines={subs} still={t.animate === false} />}
        {count != null && count > 0 && <small className="tile-n">{tx(count === 1 ? '{n} piece' : '{n} pieces', { n: count })}</small>}
      </span>
      <ArrowRight className="tile-go" size={18} aria-hidden="true" />
    </a>
  );
}

/* The small line under a tile's title. 2–3 lines take turns slowly (cross-fade, ~8 s, each tile at its own time); all lines
   share one grid cell, so the tile never changes size. Paused off-screen / hidden tab; one still line under reduced motion. */
function TileSub({ id, lines, still }) {
  const [k, setK] = useState(0);
  const ref = useRef(null);
  const key = lines.join('|');
  useEffect(() => {
    setK(0);
    if (lines.length < 2 || still || reduceMotion()) return undefined;
    let timer = 0;
    const ms = 8000 + (hash(String(id) + 'sub') % 2600);
    const tick = () => {
      const tile = ref.current && ref.current.closest('.tile');
      const paused = document.documentElement.hasAttribute('data-tab-hidden') || (tile && tile.getAttribute('data-play') === '0');
      if (!paused) setK((x) => (x + 1) % lines.length);
      timer = setTimeout(tick, paused ? 1500 : ms);
    };
    timer = setTimeout(tick, ms + (hash(String(id)) % 3000));
    return () => clearTimeout(timer);
  }, [key, still, id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (lines.length === 1) return <small className="tile-sub">{lines[0]}</small>;
  return (
    <small className="tile-sub tile-subs" ref={ref}>
      {lines.map((l, n) => <span key={n} className={n === k ? 'on' : ''} aria-hidden={n === k ? undefined : true}>{l}</span>)}
    </small>
  );
}

const FILLERS = [
  { id: 'f-corner', variant: 'info', size: 's', title: "Collector's Corner", sub: 'Grades, fancy numbers, care', icon: 'BookOpen', target: { type: 'link', value: '/corner' } },
  { id: 'f-learn', variant: 'info', size: 's', title: 'Learn', sub: 'Guides for collectors', icon: 'History', target: { type: 'link', value: '/learn' } },
  { id: 'f-help', variant: 'info', size: 's', title: 'Help & FAQ', sub: 'Orders, delivery, payment', icon: 'ShieldCheck', target: { type: 'link', value: '/help' } }
];

/** The grid. tiles: from the admin (settings.tiles) or [] for the standard ones; pool: products for the hole-filling tiles. */
export function TileGrid({ tiles, items, ctx, me, inApp, collections, pool, photoUrl, money, onGo, skip = [] }) {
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
      // shown elsewhere on this screen (the hero's "Explore collection", the header / footer "Sell with us"): once only
      if (skip.includes(t.target?.type)) continue;
      out.push({ t, count: list && t.target?.type !== 'product' ? list.length : null, pics: list && t.target?.type !== 'product' ? tilePictures(list, t.id) : [],
        item: t.variant === 'spotlight' && t.target?.type === 'product' ? list[0] : null });
      }
      return out;
    };
    const own = tiles && tiles.length ? pick(tiles) : [];
    // the admin's own tiles; if none of them has anything to show today, the standard tiles (never a blank home page)
    return own.length ? own : pick(std());
  }, [tiles, items, ctx, me, inApp, collections, skip.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  // calm home: the first few tiles (two rows of cells on a phone, three on a computer), the rest behind "See more"
  const [more, setMore] = useState(false);
  const firstN = cols >= 4 ? 8 : cols === 3 ? 7 : 6;
  const cut = useMemo(() => {
    if (more) return shown;
    let cells = 0; const out = [];
    const limit = firstN + (cols >= 4 ? 4 : 2);
    for (const x of shown) {
      const [w, h] = SPAN[x.t.size] || [1, 1];
      if (out.length >= firstN || cells + Math.min(w, cols) * h > limit) break;
      cells += Math.min(w, cols) * h; out.push(x);
    }
    if (out.length >= shown.length - 1) return shown;
    // gaps left by the packing: filled with the next tiles, shown small, so the first screen has no holes
    let holes = holesAfterPacking(out.map((x) => x.t), cols);
    for (const x of shown.slice(out.length)) { if (holes <= 0) break; out.push({ ...x, t: { ...x.t, size: 's' } }); holes -= 1; }
    return out;
  }, [shown, more, cols, firstN]);
  const hidden = more ? 0 : shown.length - cut.length;
  // fill the holes the packing leaves with product tiles (fair: at most 2 per seller, not already on a tile)
  const filled = useMemo(() => {
    const holes = holesAfterPacking(cut.map((x) => x.t), cols);
    if (!holes || hidden > 0) return cut;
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
    return cut.concat(extra);
  }, [cut, shown, cols, pool, hidden]);
  return (
    <section className="tiles-wrap" aria-label={tx('Shop')}>
      <div className="tiles" ref={ref}>
        {filled.map((x, n) => <Tile key={x.t.id} t={x.t} n={n} count={x.count} pics={x.pics} item={x.item} ctx={ctx} photoUrl={photoUrl} money={money} onGo={onGo} />)}
      </div>
      {hidden > 0 && (
        <div className="tiles-more">
          <button type="button" className="btn secondary" aria-expanded="false" onClick={() => setMore(true)}>{tx('See more')} <span className="t-muted">({hidden})</span><ChevronDown size={17} aria-hidden="true" /></button>
        </div>
      )}
    </section>
  );
}

export { BUCKETS };
