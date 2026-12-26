import { t as tx } from '../lib/i18n';
import { catalogRows, HIGHLIGHT_LABEL } from '../lib/catalogFields';
import React, { Suspense, lazy, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Package, ShoppingCart, Menu, Plus, Minus, MessageCircle, Phone, MapPin, Share2, Search, Check, X, ChevronLeft, ChevronRight,
  ZoomIn, ZoomOut, LogIn, User, LayoutDashboard, Copy, ShieldCheck, Truck, BadgeCheck, SlidersHorizontal, ArrowLeft, Handshake, Store, Filter, Percent, Gift, Sparkles, HelpCircle, FileText, Heart
, Mail, Smartphone, UserRound, Users, History, Clock3, BookOpen, Gem, ChevronUp, Star, TrendingUp, Home, LayoutGrid, Tag, Languages, UserPlus, LogOut } from 'lucide-react';
import { ScrollRow } from '../lib/ScrollRow';
import { TrustBox } from '../lib/TrustBox';
import { LangSwitch } from '../lib/LangSwitch';
import { get, put } from '../api';
import { useApp, hasLooks } from '../store';
import { COLLECTIONS as CATALOG_COLLECTIONS, search as searchItems, closeMatches, FACETS, noFilters, matchFilters, facetOptions, yearSpan, filterCount, filtersToParams, filtersFromParams, cardTitle } from '../lib/catalog';
import { Spinner, useLoad, useToast, useDialogKeys, Btn, useDone, SkelGrid, SkelProduct } from '../ui';
import { categoryIcon, collectionIcon, ALL_ICON } from '../lib/icons';
import { share, isApp, copyText } from '../native';
import { buildRails, loadForYou, noteView } from '../lib/forYou';
import { AppBar } from './AppBar';
import BrandWordmark from '../lib/BrandWordmark';
import { SiteFooter, SocialIcons } from '../lib/SiteFooter';
import { useMedia, DESKTOP } from '../lib/useMedia';
import { CompactHero, TrustStrip, SignupBar } from '../lib/Hero';
import SearchSuggest, { rememberSearch } from '../lib/SearchSuggest';
import { TileGrid } from '../lib/Tiles';
import { ProductReviews } from '../lib/Reviews';
import { CollectorFacts, CollectorActions, ProductQuestions, SaveSearchButton } from '../lib/Collector';
import { bucketBySlug, bucketCtx, bucketItems, bucketWords } from '../lib/buckets';
import { LookPicker } from '../components';
import { useConfirm } from '../ui';
import { useCart, useAllCarts, money, photoUrl, cardSrcSet, CARD_SIZES, Closed, deliveryLine } from './shopCore';
// the festival offer pop-up: its own small file, loaded after the page (it appears after a moment anyway)
const FestivalOffer = lazy(() => import('./Offers').then((m) => ({ default: m.FestivalOffer })));
const ShopChat = lazy(() => import('./ShopChat'));

/* ======================================================================
   Online storefront: the website's home page and every shop / product link.
   A product link opens the product over the store, with every photo shown
   whole (nothing cropped, no swiping needed).
   ====================================================================== */

const SPECS = [['Code', 'code'], ['Category', 'category'], ['Country', 'country'], ['Denomination', 'denomination'], ['Year / series', 'year_series'],
  ['Governor', 'governor'], ['Serial no.', 'serial_no'], ['Fancy number', 'fancy_type'], ['Grade', 'grade']];
const PAGE = 40;
const NEW_DAYS = 7;
const isNew = (i) => { const t = i.created_at ? Date.parse(i.created_at) : NaN; return Number.isFinite(t) && Date.now() - t < NEW_DAYS * 864e5; };
// "New arrival" means something only when most products are not new (not right after a big import)
let newLabels = true;

/* Recently viewed: kept on this device, newest first. */
// recently viewed is a members-only benefit kept on the account (lib/forYou.js); the old on-device list is removed
function dropDeviceRecent() { try { localStorage.removeItem('sh_recent'); } catch (e) { /* blocked */ } }

/* Featured collections: built from the products' own details; a collection shows only when it has products. */
/** Home page styles with the luxury sections (welcome band, trust row, rails, collections, Collector's Corner). */
const RB_SKINS = new Set(['royalblack', 'glass']);
// the rules live in lib/catalog.js (the server uses the same ones for the collection pages): country, year and type fields only
// icons per collection: lib/icons.js
const COLLECTIONS = CATALOG_COLLECTIONS.map((c) => [c.key, c.name, collectionIcon(c.key, c.name), c.test, c]);

/* The address of a product: /shop/<shop>/p/<id>-<words from the name> (the server sends old links here with a 301). */
export const slugWords = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
export const productHref = (shop, id, name) => { const w = slugWords(name); return `/shop/${shop}/p/${id}${w ? '-' + w : ''}`; };
/* Collections have their own page for search engines: /collection/<slug> */
export const COLL_SLUG = { british: 'british-india', fancy: 'fancy-number-notes', coins: 'rare-coins', notes: 'old-banknotes', foreign: 'foreign-coins-banknotes', proof: 'proof-and-unc-sets' };

/* Wishlist: saved on this device (browser / app), no account needed. */
const WISH_KEY = 'sh_wish';
const wishKey = (i) => `${i.shop}:${i.id}`;
function readWish() { try { const a = JSON.parse(localStorage.getItem(WISH_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
let wishSynced = '';
/** A signed-in customer's wishlist is also kept on the server, so back-in-stock and price-drop alerts can reach them. */
function syncWish(me, list) {
  if (!me || me.account_type !== 'customer') return;
  const key = me.id + '|' + list.join(',');
  if (key === wishSynced) return;
  wishSynced = key;
  put('/shop/my/wishlist', { keys: list }).catch(() => { wishSynced = ''; });
}
export function useWish() {
  const { me } = useApp();
  const [list, setList] = useState(readWish);
  useEffect(() => { syncWish(me, list); }, [me, list]);
  useEffect(() => {
    const on = () => setList(readWish());
    window.addEventListener('sh-wish', on); window.addEventListener('storage', on);
    return () => { window.removeEventListener('sh-wish', on); window.removeEventListener('storage', on); };
  }, []);
  const has = (i) => list.includes(wishKey(i));
  const toggle = (i) => {
    const k = wishKey(i); const now = readWish(); const next = now.includes(k) ? now.filter((x) => x !== k) : [k, ...now].slice(0, 500);
    try { localStorage.setItem(WISH_KEY, JSON.stringify(next)); } catch (e) { /* storage full or blocked */ }
    window.dispatchEvent(new Event('sh-wish'));
    return !now.includes(k);
  };
  return { list, count: list.length, has, toggle };
}
function WishButton({ i, className = 'p-wish', size = 18, label }) {
  const wish = useWish();
  const toast = useToast();
  const on = wish.has(i);
  return (
    <button type="button" className={className + (on ? ' on' : '')} aria-pressed={on} aria-label={on ? `Remove ${i.name} from wishlist` : `Save ${i.name} to wishlist`} title={on ? 'In your wishlist' : 'Save to wishlist'}
      onClick={(e) => { e.stopPropagation(); const added = wish.toggle(i); toast(tx(added ? 'Saved to your wishlist' : 'Removed from wishlist'), added ? 'ok' : 'info', { label: tx('Undo'), onClick: () => wish.toggle(i) }); }}>
      <Heart size={size} fill={on ? 'currentColor' : 'none'} />{label && <span>{on ? 'Saved' : 'Wishlist'}</span>}
    </button>
  );
}
/** Labels on the product page, from the product's own data only. */
function labelsFor(i) {
  const out = [];
  if (i.inStock && i.one_of_a_kind) out.push(['unique', 'One of a kind']);
  else if (i.inStock && Number(i.stock) === 1) out.push(['one', 'Single piece']);
  if (i.genuine) out.push(['genuine', 'Genuine – seller guarantee']);
  if (i.inStock && newLabels && isNew(i)) out.push(['new', 'New arrival']);
  return out;
}
/** The one badge on a product card, from the product's own data only (most important first). */
function badgeFor(i) {
  if (i.reserved) return ['red', 'Reserved'];
  if (!i.inStock) return ['red', 'Sold out'];
  if (i.off > 0) return ['off', `${i.off}% OFF`];
  if (i.fancy_type) return ['gold', i.fancy_type];
  if (i.one_of_a_kind) return ['gold', 'One of a kind'];
  if (Number(i.stock) === 1) return ['one', 'Single piece'];
  if (newLabels && isNew(i)) return ['new', 'New arrival'];
  return null;
}

/** Price with the old price struck through and the % off, when there is an offer. */
export function Price({ i, cur, big }) {
  return (
    <span className={'price-wrap' + (big ? ' big' : '')}>
      <b className={big ? 'pv-price' : 'p-price'}>{money(i.price, cur)}</b>
      {i.mrp ? <><s>{money(i.mrp, cur)}</s><em className="off">{i.off}% OFF</em></> : null}
    </span>
  );
}
const offerText = (o) => `${o.label ? o.label + ': ' : ''}${o.pct}% off on every product${o.until ? ` · till ${new Date(o.until + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}`;

function useScrollLock(on) {
  useEffect(() => {
    if (!on) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [on]);
}

/** Loads the home page (every partner's products). Shows the single shop instead when the admin turned that off. */
// kept for a minute, so going from a product back to the home page is instant
let marketCache = null;
// a shopper opening the home page: the products start loading at once, together with the sign-in check (not after it)
let marketEarly = null;
let shopEarly = null;
try {
  const p = window.location.pathname;
  if ((p === '/' || p === '/wishlist' || /^\/(shop|deals|collection|series)\//.test(p)) && localStorage.getItem('sh_role') !== 'biz') {
    marketEarly = get('/market').then((data) => { marketCache = { at: Date.now(), data }; return data; }).catch(() => null);
    // the home, deal and collection pages also need the home shop: asked at once too, not after the page appears
    if (!p.startsWith('/shop/')) shopEarly = get('/shop').catch(() => null);
  }
} catch (e) { /* no storage */ }
function useMarket() {
  return useLoad(() => {
    if (marketEarly) { const e = marketEarly; marketEarly = null; return e.then((d) => d || get('/market')).catch(() => ({ enabled: false })); }
    if (marketCache && Date.now() - marketCache.at < 60e3) return Promise.resolve(marketCache.data);
    return get('/market').then((data) => { marketCache = { at: Date.now(), data }; return data; }).catch(() => ({ enabled: false }));
  }, []);
}
const marketOn = (m) => m && m.enabled !== false && (m.shops || []).length > 0;

/** "/" — every partner's products (or the one home shop when the admin turned the marketplace off). */
let homeShop = null; // which shop is the home page: kept, so signing in does not show a blank page while it is asked again
export function StoreHome({ fallback, collection, bucket }) {
  const m = useMarket();
  const h0 = useLoad(() => { const e = shopEarly; shopEarly = null; return (e ? e.then((r) => r || get('/shop')) : get('/shop')).then((r) => { homeShop = r; return r; }); }, []);
  const h = { loading: h0.loading, data: h0.data || homeShop };
  if ((m.loading && !m.data) || (h.loading && !h.data)) return <div className="boot-skel"><div className="skel" style={{ height: 168, borderRadius: 0 }} aria-hidden="true" /><SkelGrid n={6} /></div>;
  if (marketOn(m.data)) return <Storefront market initial={m.data} collection={collection} bucket={bucket} />;
  if (m.data && m.data.enabled !== false && (m.data.shops || []).length === 0 && !h.data?.slug) return fallback;
  if (!h.data || !h.data.slug) return fallback;
  return <Storefront slug={h.data.slug} home collection={collection} bucket={bucket} />;
}

/** /shop/:slug and /shop/:slug/p/:id — the partner's products on the home page (or their own shop when they are not on it). */
export function ShopOrMarket({ slug, productId }) {
  const m = useMarket();
  if (m.loading && !m.data) return <SkelGrid n={8} />;
  if (marketOn(m.data) && m.data.shops.some((s) => s.slug === slug)) {
    return <Storefront market initial={m.data} focusShop={productId ? '' : slug} productId={productId} productShop={slug} />;
  }
  return <Storefront slug={slug} productId={productId} />;
}

const PRICE_RANGES = [['', 'Any price'], ['0-500', 'Under ₹500'], ['500-2000', '₹500 – 2,000'], ['2000-10000', '₹2,000 – 10,000'], ['10000-', 'Above ₹10,000']];

export function Storefront({ slug, productId, productShop, home, market, initial, focusShop = '', collection = '', bucket = '' }) {
  const nav = useNavigate();
  // opened straight at a product (a shared link): the page behind the product layer skips the big banner, so the
  // product's own photo is not slowed down by a picture nobody can see; it appears as soon as the product is closed
  const landedOnProduct = useRef(!!productId);
  if (!productId) landedOnProduct.current = false;
  const loc = useLocation();
  const { me, settings } = useApp();
  const one = useCart(slug || '_market');
  const all = useAllCarts();
  const d = useLoad(() => (market ? (initial ? Promise.resolve(initial) : get('/market')) : get(`/shop/${slug}`)), [slug, market]);
  const homeSlug = useLoad(() => (market || home ? Promise.resolve({ slug }) : get('/shop')), [slug, home, market]);
  // search, filters and sort live in the address too (?q=…&cat=…&grade=UNC|XF&y=1940-1970), so Back and a shared link keep them
  const [sp0] = useState(() => new URLSearchParams(window.location.search));
  const [q, setQ] = useState(() => sp0.get('q') || '');
  const [coll, setColl] = useState(() => Object.keys(COLL_SLUG).find((k) => COLL_SLUG[k] === collection) || '');
  // signed-in shoppers only: recently viewed, recommended and great-value rails (nothing for signed-out visitors)
  const fy = useLoad(() => loadForYou(me), [me?.user?.id]);
  useEffect(dropDeviceRecent, []);
  const [cat, setCat] = useState(() => sp0.get('cat') || '');
  const [sort, setSort] = useState(() => (['new', 'latest', 'low', 'high'].includes(sp0.get('sort')) ? sp0.get('sort') : 'new'));
  const [inStock, setInStock] = useState(() => sp0.get('stock') === '1');
  const [sub, setSub] = useState(''); // sub categories are not used any more (old ?sub= links are ignored)
  const [shopSel, setShopSel] = useState(() => focusShop || sp0.get('shop') || '');
  const [price, setPrice] = useState(() => { const m = /^(\d*)-(\d*)$/.exec(sp0.get('p') || ''); return m ? [m[1], m[2]] : ['', '']; });
  const [nf, setNf] = useState(() => filtersFromParams(sp0)); // grade, country, denomination, signatory, fancy, years
  const [showFilters, setShowFilters] = useState(false);
  const latest = useRef(null); // set below, before the grid is drawn
  const cardActs = useMemo(() => ({ cart: { add: (i, n) => latest.current.cart.add(i, n), snapshot: () => latest.current.cart.snapshot(), restore: (x) => latest.current.cart.restore(x) }, open: (i) => latest.current.open(i), shop: (x) => latest.current.pickShop(x) }), []);
  const [shown, setShown] = useState(PAGE);
  const wish = useWish();
  const wishPage = loc.pathname === '/wishlist';
  const more = useRef(null);
  useEffect(() => { setShopSel(focusShop); }, [focusShop]);
  // back from a product: the same filters, the same number of products shown, and the list where it was
  const restoreY = useRef(0);
  useEffect(() => {
    if (!d.data || productId) return;
    try {
      const raw0 = sessionStorage.getItem('sh_scroll:' + loc.pathname);
      if (!raw0) return;
      sessionStorage.removeItem('sh_scroll:' + loc.pathname);
      const v = JSON.parse(raw0);
      firstList.current = true; // the filters below must not reset the number shown
      setQ(v.q || ''); setCat(v.cat || ''); setSub(v.sub || ''); setSort(v.sort || 'new'); setColl(v.coll || ''); setInStock(!!v.inStock); setPrice(v.price || ['', '']); setNf({ ...noFilters(), ...(v.nf || {}) });
      if (v.shopSel !== undefined && !focusShop) setShopSel(v.shopSel);
      setShown((n) => Math.max(n, v.shown || PAGE));
      restoreY.current = v.y || 0;
    } catch (e) { /* ignore */ }
  }, [!!d.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!restoreY.current) return undefined;
    const y = restoreY.current;
    // after the restored list is drawn (card heights are fixed by the 1:1 / 4:3 image box, so the place is exact)
    const t = requestAnimationFrame(() => requestAnimationFrame(() => { window.scrollTo(0, y); restoreY.current = 0; }));
    return () => cancelAnimationFrame(t);
  });

  const raw = d.data;
  const shops = useMemo(() => (market ? raw?.shops || [] : raw ? [{ ...raw.shop, products: raw.items.length }] : []), [raw, market]);
  const shopBy = useMemo(() => new Map(shops.map((x) => [x.slug, x])), [shops]);
  const items = useMemo(() => (market ? raw?.items || [] : (raw?.items || []).map((i) => ({ ...i, shop: slug }))), [raw, market, slug]);
  const many = market && shops.length > 1;
  // a seller or admin looking at the website: its home is /store ("/" is their dashboard)
  const siteHome = me?.business ? '/store' : '/';
  const base = market ? siteHome : homeSlug.data?.slug === slug && !me?.business ? '/' : `/shop/${slug}`;

  // one cart per shop: each shop gets its own order
  const cart = market ? all : { count: one.count, cart: one.cart.map((l) => ({ ...l, shop: slug })), carts: one.cart.length ? [{ slug, lines: one.cart }] : [], add: (i, n) => one.add(i, n), has: (i) => one.cart.some((l) => l.id === i.id), snapshot: () => one.snapshot(), restore: (x) => one.restore(x) };
  const cartLink = market ? (cart.carts.length === 1 ? `/shop/${cart.carts[0].slug}/cart` : '/cart') : `/shop/${slug}/cart`;

  const [pMin, pMax] = price.map((x) => (x === '' ? null : Number(x)));
  // a deal page (/deals/<slug>): the bucket's products (the same rules as the server's /deals page)
  const bk = bucket ? bucketBySlug(bucket) : null;
  const showAll = new URLSearchParams(loc.search).get('view') === 'all';
  const recommendedFor = useMemo(() => (me?.user && fy.data && items.length ? buildRails(items, fy.data).recommended : []), [me?.user, fy.data, items]);
  const bkCtx = useMemo(() => bucketCtx(settings, shopBy, me?.user ? fy.data : null, recommendedFor), [settings, shopBy, me?.user, fy.data, recommendedFor]);
  const bkPos = useMemo(() => (bk && !(bk.personal && !me?.user) ? new Map(bucketItems(bk, items, bkCtx).map((i, n) => [`${i.shop}:${i.id}`, n])) : bk ? new Map() : null), [bk, items, bkCtx, me?.user]);
  const shopNameOf = useCallback((i) => (many ? shopBy.get(i.shop)?.name || '' : ''), [many, shopBy]);
  // the page's own choices (wishlist, collection, partner, category, stock, price): the base for the filter counts
  const based = useMemo(() => items.filter((i) => (!wishPage || wish.list.includes(wishKey(i))) && (!coll || COLLECTIONS.find((c) => c[0] === coll)[3](i)) && (!bkPos || bkPos.has(`${i.shop}:${i.id}`)) && (!shopSel || i.shop === shopSel) && (!cat || i.category === cat) && (!sub || i.subcategory === sub) && (!inStock || i.inStock)
      && (pMin === null || i.price >= pMin) && (pMax === null || i.price <= pMax)),
  [items, cat, sub, inStock, shopSel, pMin, pMax, wishPage, wish.list, coll, bkPos]);
  // filtered by everything except the search words (the "no result" help looks here for close matches)
  const filtered = useMemo(() => based.filter((i) => matchFilters(i, nf)), [based, nf]);
  // counts in the filter sheet: among the products that pass the search and every other filter
  const facetBase = useMemo(() => (q.trim() ? searchItems(based, q, shopNameOf) : based), [based, q, shopNameOf]);
  const list = useMemo(() => {
    // every word, in any order, small typos allowed (not in numbers); best matches first unless a sort is chosen
    const out = q.trim() ? searchItems(filtered, q, shopNameOf) : [...filtered];
    if (sort === 'low') out.sort((a, b) => a.price - b.price);
    if (sort === 'high') out.sort((a, b) => b.price - a.price);
    if (sort === 'latest') out.sort((a, b) => Number(b.id) - Number(a.id));
    if (bkPos && sort === 'new' && !q.trim()) out.sort((a, b) => bkPos.get(`${a.shop}:${a.id}`) - bkPos.get(`${b.shop}:${b.id}`));
    return out;
  }, [filtered, q, sort, shopNameOf, bkPos]);
  const suggestions = useMemo(() => (q.trim() && !list.length ? closeMatches(items, q, shopNameOf) : []), [q, list.length, items, shopNameOf]);
  const cats = useMemo(() => (shopSel ? [...new Set(items.filter((i) => i.shop === shopSel).map((i) => i.category).filter(Boolean))].sort() : raw?.categories || []), [items, shopSel, raw]);
  const filtersOn = [shopSel && !focusShop, cat, inStock, price[0] !== '' || price[1] !== ''].filter(Boolean).length + filterCount(nf);
  const clearAll = () => { setQ(''); if (!collection) setColl(''); setCat(''); setSub(''); setInStock(false); setPrice(['', '']); setNf(noFilters()); if (!focusShop) setShopSel(''); };
  const firstList = useRef(true);
  useEffect(() => { if (firstList.current) { firstList.current = false; return; } setShown(PAGE); }, [q, cat, sub, sort, inStock, shopSel, price, coll, nf]);
  // keep the address in step (replace, not a new history step; the search words after a short pause)
  useEffect(() => {
    if (productId) return undefined;
    const t = setTimeout(() => {
      const sp = new URLSearchParams(window.location.search);
      const put = (k, v) => (v ? sp.set(k, v) : sp.delete(k));
      put('q', q.trim()); put('cat', cat); put('sub', sub); put('stock', inStock ? '1' : ''); put('sort', sort === 'new' ? '' : sort);
      put('p', price[0] !== '' || price[1] !== '' ? `${price[0]}-${price[1]}` : ''); put('shop', !focusShop && market ? shopSel : '');
      filtersToParams(nf, sp);
      const s = sp.toString();
      const want = s ? `?${s}` : '';
      if (want !== window.location.search) nav({ pathname: loc.pathname, search: want, hash: loc.hash }, { replace: true, state: loc.state });
    }, q.trim() ? 400 : 0);
    return () => clearTimeout(t);
  }, [q, cat, sub, inStock, sort, price, shopSel, nf, productId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = more.current;
    if (!el || shown >= list.length) return undefined;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) setShown((n) => n + PAGE); }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [shown, list.length]);
  newLabels = items.length > 0 && items.filter(isNew).length <= items.length / 3;
  const focus = shopSel ? shopBy.get(shopSel) : null;
  const siteName = settings?.branding?.appName || raw?.name || '';
  const collInfo = coll ? CATALOG_COLLECTIONS.find((c) => c.key === coll) : null;
  const collTotal = collInfo ? items.filter(collInfo.test).length : 0;
  useEffect(() => {
    if (!raw || productId) return undefined;
    if (bk && !focus) {
      document.title = `${bucketWords(bk.title, bkCtx)} | ${siteName}`;
      return undefined;
    }
    if (collInfo && !focus) {
      // the same title and description as the server sends for /collection/<slug>
      document.title = `${collInfo.title} | ${siteName}`;
      const el = document.querySelector('meta[name="description"]');
      const before = el ? el.getAttribute('content') : null;
      if (el) el.setAttribute('content', collInfo.intro.replace(/\{site\}/g, siteName) + (collTotal ? ` ${collTotal} piece${collTotal === 1 ? '' : 's'} now.` : ''));
      return () => { if (el && before !== null) el.setAttribute('content', before); };
    }
    document.title = market ? (focus ? `${focus.name} – ${siteName}` : siteName) : raw.shop.name;
    return undefined;
  }, [raw, productId, market, focus, siteName, collInfo, collTotal, bk, bkCtx]);

  if (d.error && !d.data) return <Closed error={d.error} />;
  if (!d.data) return <SkelGrid n={8} />;
  const pShop = productShop || slug;
  /** A "Shop by category" chip: filter and bring the first product into view, or (Admin setting) open the first product. */
  const pickCat = (name) => {
    setCat(name); setSub('');
    if (!name) return;
    const list = items.filter((x) => x.category === name).sort((a, b) => Number(!!b.inStock) - Number(!!a.inStock));
    if (settings?.site?.catClick === 'open' && list[0]) { open(list[0]); return; }
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // after the list has re-rendered for the new category
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const first = document.querySelector('#product-grid .p-card') || document.getElementById('products');
      if (first) first.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }));
  };
  const open = (i) => { try { sessionStorage.setItem('sh_scroll:' + loc.pathname, JSON.stringify({ y: window.scrollY, shown, q, cat, sub, sort, coll, inStock, price, shopSel, nf })); } catch (e) { /* ignore */ } nav(productHref(i.shop, i.id, i.name), { state: { fromStore: true } }); };
  // a tile: its deal page, collection, product – or, on this same page, the full catalogue with a category or a search
  const goTile = (href, item) => {
    if (item) { open(item); return; }
    const u = new URL(href, window.location.origin);
    if (u.pathname === loc.pathname && u.searchParams.get('view') === 'all') {
      // the list renders in a transition: the tap paints at once (INP), the products follow a moment later
      startTransition(() => { setQ(u.searchParams.get('q') || ''); setCat(u.searchParams.get('cat') || ''); setSub(''); nav(u.pathname + u.search); });
      requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('products')?.scrollIntoView({ block: 'start' })));
      return;
    }
    window.scrollTo(0, 0);
    startTransition(() => nav(u.pathname + u.search));
  };
  const pickShop = (x) => { setShopSel(x); setCat(''); setSub(''); if (market && focusShop && x !== focusShop) nav(x ? `/shop/${x}` : '/', { replace: true }); };
  // the grid's cards get the same actions on every draw (they call the latest ones), so opening Filters or typing does not redraw every card
  latest.current = { cart, open, pickShop };
  const heroShop = market ? focus : raw.shop;
  const cur = (heroShop || shops[0] || {}).currency || '₹';
  const offerShops = (heroShop ? [heroShop] : shops).filter((x) => x && x.offer);
  // the site's own shop (Admin → Home page) answers WhatsApp questions on the home page
  const siteShop = heroShop || shopBy.get(settings?.site?.homeShop) || shops.find((x) => x.whatsapp) || shops[0] || null;
  const catCards = !wishPage && !heroShop && !q && !coll && !bk && cats.length > 0 ? cats.map((c) => {
    const count = items.reduce((n, i) => n + (i.category === c ? 1 : 0), 0);
    return { name: c, count, Icon: categoryIcon(c) };
  }) : [];
  const homeView = !wishPage && !heroShop && !q && !cat && !coll && !bk;
  // the home page as tiles (Admin → Home page → Layout); "Explore collection" (?view=all) shows the full catalogue
  const tilesOn = homeView && !showAll && (market || home) && settings?.site?.homeLayout !== 'list';
  const byKey = new Map(items.map((i) => [wishKey(i), i]));
  const rails = me?.user && fy.data && homeView && market ? buildRails(items, fy.data) : null;
  const recentItems = rails ? rails.recent : [];
  // the marketplace sends fairly mixed sections (quality-checked, a cap per seller, a fresh draw each visit); a single shop keeps "Newly listed"
  const byId = new Map(items.map((i) => [String(i.id), i]));
  const curated = homeView && Array.isArray(d.data?.sections) ? d.data.sections.map((x) => ({ ...x, list: x.items.map((id) => byId.get(String(id))).filter(Boolean) })).filter((x) => x.list.length >= 2) : [];
  const curOf = (k) => curated.find((x) => x.key === k);
  const newest = curated.length ? [] : homeView && items.length > 8 ? [...items].sort((a, b) => Number(b.id) - Number(a.id)).filter((i) => i.inStock).slice(0, 12) : [];
  // products for the tiles that fill holes in the grid: the fair, mixed sections first, then the newest
  const tilePool = tilesOn ? [...curated.flatMap((x) => x.list), ...[...items].sort((a, b) => Number(b.id) - Number(a.id))] : [];
  const collections = homeView ? COLLECTIONS.map(([k, t, Icon, f]) => ({ k, t, Icon, n: items.filter(f).length })).filter((c) => c.n > 0 && c.n < items.length) : [];
  const goProducts = () => setTimeout(() => document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' }), 30);
  // home page style (Admin → Home page); ?skin=… tries one without saving
  let skinPick = new URLSearchParams(window.location.search).get('skin');
  try { skinPick = skinPick || sessionStorage.getItem('sh_skin_preview'); } catch (e) { /* ignore */ }
  skinPick = skinPick || settings?.site?.homeSkin || 'glass';
  // 369Numis Luxury Editorial: the Glass shop layout and engine, dressed by editorial.css (+ a phone bottom bar)
  const ed = skinPick === 'editorial';
  const skin = ed ? 'glass' : skinPick;
  // the home hero's button already opens the full catalogue: no second "Explore collection" tile under it
  const heroAll = RB_SKINS.has(skin) && !heroShop && !wishPage && !q && !cat && !coll && !(settings?.hero?.promo && settings?.hero?.link && settings.hero.link !== '/?view=all');
  const bnav = (ed || isApp()) && !productId; // phone bottom bar: Luxury Editorial, and always in the Android app

  return (
    <div className={'store' + (skin && skin !== 'classic' ? ' sk-' + skin : '') + (ed ? ' sk-editorial' : '') + (bnav ? ' has-bnav' : '')}>
      <Suspense fallback={null}><ShopChat shop={market ? siteShop : raw.shop} market={!!market} /></Suspense>
      <StoreHeader bnav={bnav} market={market} shop={market ? null : raw.shop} base={base} count={cart.count} cartLink={cartLink} q={q} setQ={setQ} wa={siteShop?.whatsapp} wishCount={wish.count}
        items={items} cats={cats} onOpen={open} onCat={(c) => { setQ(''); setColl(''); setCat(c); setSub(''); setTimeout(() => document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' }), 60); }} />
      {heroShop && !wishPage && !home && <section className="store-hero">
        <div className="store-hero-in">
          <div className="hero-text">
            {heroShop ? (
              <>
                <span className="hero-kicker"><BadgeCheck size={15} /> {market ? 'Partner shop' : 'Genuine notes & coins'}</span>
                <div className="hero-shop">
                  {market && <ShopLogo shop={heroShop} size={56} />}
                  <h1>{heroShop.name}</h1>
                </div>
                {heroShop.note && <p>{heroShop.note}</p>}
              </>
            ) : (
              <>
                <span className="hero-kicker"><Sparkles size={14} /> {items.length} products · {shops.length} trusted partner{shops.length === 1 ? '' : 's'}{cats.length ? ` · ${cats.length} categories` : ''}</span>
                <h1>{siteName}</h1>
                <p>{settings?.branding?.tagline || raw.tagline || 'Genuine notes and coins from trusted dealers.'}</p>

              </>
            )}
            <div className="hero-actions">
              {heroShop?.whatsapp && <a className="btn wa" href={`https://wa.me/${heroShop.whatsapp}?text=${encodeURIComponent('Namaste, I saw your website.')}`} target="_blank" rel="noreferrer"><MessageCircle size={17} />{tx('WhatsApp')}</a>}
              {heroShop?.phone && <a className="btn hero-ghost" href={`tel:${heroShop.phone}`}><Phone size={17} />{tx('Call')}</a>}
              {market && heroShop && many && <button className="btn hero-ghost" onClick={() => pickShop('')}><Store size={17} />{tx('All partners')}</button>}
            </div>
          </div>
        </div>
      </section>}

      {RB_SKINS.has(skin) && !heroShop && !wishPage && !q && !cat && !coll && !(productId && landedOnProduct.current) && <CompactHero hero={settings?.hero} market={market} seller={!!me?.business} />}
      {RB_SKINS.has(skin) && homeView && <TrustStrip many={many} />}
      {homeView && !RB_SKINS.has(skin) && !me?.user && settings?.auth?.registrationOpen !== false && !settings?.setup && <SignupBar />}

      {wishPage && (
        <section className="wish-head">
          <div className="wish-head-in">
            <h1><Heart size={22} /> Your wishlist</h1>
            <p className="small t-muted">Saved on this device. {list.length ? `${list.length} product${list.length === 1 ? '' : 's'}.` : 'Tap the heart on any product to save it here.'}</p>
          </div>
        </section>
      )}

      {/* opened straight at a product: the home page behind the product layer is drawn once the product is closed */}
      {!(productId && landedOnProduct.current) && <>
      {offerShops.length > 0 && !wishPage && !coll && (
        <section className="offer-ribbon" aria-label="Offers">
          <div className="offer-ribbon-in">
            {offerShops.map((x) => (
              <button key={x.slug || 'shop'} className="offer-pill" onClick={() => { if (market && x.slug) pickShop(x.slug); document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' }); }}>
                <Percent size={16} /><span>{market && !heroShop ? <b>{x.name}: </b> : null}{offerText(x.offer)}</span>
              </button>
            ))}
          </div>
        </section>
      )}


      {catCards.length > 0 && (
        <section className="cat-icons" id="categories" aria-label={tx('Shop by category')}>
          <div className="cat-icons-in">
            <h2 className="cat-icons-title">{tx('Shop by category')}</h2>
            <ScrollRow className="cat-icons-row" label="categories">
              <button type="button" className={'cat-ico' + (!cat ? ' on' : '')} aria-pressed={!cat} onClick={() => { setCat(''); setSub(''); }}>
                <span className="cat-ico-pic" aria-hidden="true"><ALL_ICON size={24} strokeWidth={1.8} /></span>
                <span className="cat-ico-name">{tx('All')}</span>
              </button>
              {catCards.map(({ name, count, Icon }, n) => (
                <button type="button" key={name} className={'cat-ico' + (cat === name ? ' on' : '')} aria-pressed={cat === name} title={`${name} (${count})`} style={{ '--i': n + 1 }}
                  onClick={() => pickCat(cat === name ? '' : name)}>
                  <span className="cat-ico-pic" aria-hidden="true"><Icon size={24} strokeWidth={1.8} /></span>
                  <span className="cat-ico-name">{name}</span>
                </button>
              ))}
            </ScrollRow>
          </div>
        </section>
      )}

      {tilesOn && (
        <TileGrid tiles={settings?.tiles || []} items={items} ctx={bkCtx} me={me?.user || null} inApp={isApp()} pool={tilePool}
          collections={COLLECTIONS.map(([k, t, Icon, f]) => ({ k, t, n: items.filter((i) => i.inStock && f(i)).length })).filter((c) => c.n > 0)}
          photoUrl={photoUrl} money={(v) => money(v, cur)} onGo={goTile}
          skip={[heroAll && 'all', market && 'partner'].filter(Boolean)} />
      )}
      {!tilesOn && (
        <>
      {!ed && recentItems.length > 0 && <Rail title={tx('Recently viewed')} icon={History} list={recentItems} shopBy={shopBy} onOpen={open} />}
      {!ed && rails && rails.recommended.length >= 2 && <Rail title={tx('Recommended for you')} icon={Sparkles} list={rails.recommended} shopBy={shopBy} onOpen={open} />}
      {newest.length > 0 && <Rail title={tx('Newly listed')} icon={Clock3} list={newest} shopBy={shopBy} onOpen={open} />}
      {curOf('editors') && <Rail title={tx(curOf('editors').title)} icon={Star} list={curOf('editors').list} shopBy={shopBy} onOpen={open} />}
      {curOf('fresh') && <Rail title={tx(curOf('fresh').title)} icon={Clock3} list={curOf('fresh').list} shopBy={shopBy} onOpen={open} />}

      {collections.length > 0 && (
        <section className="rb-coll" aria-label={tx('Featured collections')}>
          <div className="rb-sec-in">
            <h2 className="rb-sec-title">{tx('Featured collections')}</h2>
            <ScrollRow className="coll-orbs" label="collections">
              {collections.map((c, n) => (
                <a key={c.k} href={`/collection/${COLL_SLUG[c.k]}`} className="coll-orb" style={{ '--i': n }} aria-label={`${c.t}, ${c.n} piece${c.n === 1 ? '' : 's'}`}
                  onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); nav(`/collection/${COLL_SLUG[c.k]}`); window.scrollTo(0, 0); }}>
                  <span className="coll-orb-ico" aria-hidden="true"><c.Icon size={28} strokeWidth={1.7} /></span>
                  <span className="coll-orb-name">{c.t}</span>
                  <small className="coll-orb-n">{c.n} piece{c.n === 1 ? '' : 's'}</small>
                </a>
              ))}
            </ScrollRow>
          </div>
        </section>
      )}

      {curOf('trending') && <Rail title={tx(curOf('trending').title)} icon={TrendingUp} list={curOf('trending').list} shopBy={shopBy} onOpen={open} />}
      {curOf('verified') && <Rail title={tx(curOf('verified').title)} icon={BadgeCheck} list={curOf('verified').list} shopBy={shopBy} onOpen={open} />}
      {ed && recentItems.length > 0 && <Rail title={tx('Recently viewed')} icon={History} list={recentItems} shopBy={shopBy} onOpen={open} />}
      {ed && rails && rails.recommended.length >= 2 && <Rail title={tx('Recommended for you')} icon={Sparkles} list={rails.recommended} shopBy={shopBy} onOpen={open} />}
      {rails && rails.value.length >= 2 && <Rail title={tx('Great value')} icon={Tag} list={rails.value} shopBy={shopBy} onOpen={open} />}
        </>
      )}

      {collInfo && (
        <section className="coll-head" aria-labelledby="coll-h1">
          <div className="rb-sec-in">
            <nav className="crumbs" aria-label="Breadcrumb">
              <ol>
                <li><Link to={siteHome}>{tx('Home')}</Link></li>
                <li aria-current="page">{collInfo.name}</li>
              </ol>
            </nav>
            <h1 id="coll-h1">{collInfo.title}</h1>
            <p className="coll-line">{collInfo.line}</p>
            <p className="coll-count">{list.length === collTotal ? `${collTotal} piece${collTotal === 1 ? '' : 's'}` : `${list.length} of ${collTotal} pieces`}</p>
          </div>
        </section>
      )}

      {bk && (
        <section className="coll-head" aria-labelledby="bk-h1">
          <div className="rb-sec-in">
            <nav className="crumbs" aria-label="Breadcrumb">
              <ol>
                <li><Link to={siteHome}>{tx('Home')}</Link></li>
                <li aria-current="page">{bucketWords(bk.name, bkCtx)}</li>
              </ol>
            </nav>
            <h1 id="bk-h1">{bucketWords(bk.title, bkCtx)}</h1>
            <p className="coll-line">{bucketWords(bk.sub, bkCtx)}</p>
            {bk.personal && !me?.user
              ? <p className="coll-count"><Link to="/login">{tx('Sign in')}</Link> {tx('to see the pieces you looked at.')}</p>
              : <p className="coll-count">{tx(list.length === 1 ? '{n} piece' : '{n} pieces', { n: list.length })}</p>}
          </div>
        </section>
      )}

      {!tilesOn && (
        <>
      <div className="store-tools" id="products">
        <div className="store-tools-in">
          {catCards.length === 0 && !coll && <div className="cat-row">
            {[''].concat(cats).map((c) => <button key={c || 'all'} className={'cat-chip' + (cat === c ? ' on' : '')} onClick={() => { setCat(c); setSub(''); }}>{c || 'All'}</button>)}
          </div>}
          <div className="tool-row">
            <span className="small t-muted">{tx(list.length === 1 ? '{n} product' : '{n} products', { n: list.length })}</span>
            <button className={'filter-btn' + (filtersOn ? ' on' : '')} onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters}><Filter size={15} />Filters{filtersOn ? ` · ${filtersOn}` : ''}</button>
            <label className="sort-box"><SlidersHorizontal size={15} /><select value={sort} onChange={(e) => setSort(e.target.value)} aria-label={tx('Sort')}>
              <option value="new">{many ? tx('Recommended') : tx('Newest')}</option>{many && <option value="latest">{tx('Newest')}</option>}<option value="low">{tx('Price: low → high')}</option><option value="high">{tx('Price: high → low')}</option>
            </select></label>
          </div>
          <ActiveChips nf={nf} setNf={setNf} cat={cat} sub={sub} setCat={setCat} setSub={setSub} inStock={inStock} setInStock={setInStock} price={price} setPrice={setPrice}
            shop={!focusShop && shopSel ? shopBy.get(shopSel)?.name || shopSel : ''} clearShop={() => pickShop('')} onClear={clearAll} />
          {!wishPage && <div className="save-search-row"><SaveSearchButton query={{ q: q.trim(), category: sub || cat, country: nf.country[0], denomination: nf.denom[0], governor: nf.sign[0], ruler: nf.ruler[0], metal: nf.metal[0], itemType: nf.type[0], grade: nf.grade, yearFrom: nf.yMin, yearTo: nf.yMax, minPrice: price[0], maxPrice: price[1] }} /></div>}
          {showFilters && (
            <FilterSheet onClose={() => setShowFilters(false)} count={list.length} onClear={clearAll} items={facetBase} nf={nf} setNf={setNf}>
              {cats.length > 1 && (
                <label className="sf-field"><span>{tx('Category')}</span>
                  <select value={cat} onChange={(e) => { setCat(e.target.value); setSub(''); }}>
                    <option value="">{tx('All categories')}</option>
                    {cats.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              )}
              {many && (
                <label className="sf-field"><span>{tx('Partner')}</span>
                  <select value={shopSel} onChange={(e) => pickShop(e.target.value)}>
                    <option value="">{tx('All partners')}</option>
                    {shops.map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}
                  </select>
                </label>
              )}
              <div className="sf-field"><span>{tx('Price')}</span>
                <div className="price-chips">
                  {PRICE_RANGES.map(([v, t]) => { const on = (price.join('-') === v) || (!v && price[0] === '' && price[1] === ''); return <button type="button" key={t} aria-pressed={on} className={'cat-chip sm' + (on ? ' on' : '')} onClick={() => setPrice(v ? v.split('-') : ['', ''])}>{t}</button>; })}
                </div>
                <div className="price-range">
                  <input type="number" inputMode="numeric" min="0" placeholder="Min ₹" value={price[0]} onChange={(e) => setPrice([e.target.value, price[1]])} aria-label={tx('Lowest price')} />
                  <span>–</span>
                  <input type="number" inputMode="numeric" min="0" placeholder="Max ₹" value={price[1]} onChange={(e) => setPrice([price[0], e.target.value])} aria-label={tx('Highest price')} />
                </div>
              </div>
              <label className="stock-toggle"><input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> {tx('In stock only')}</label>
            </FilterSheet>
          )}
        </div>
      </div>

      <main className="store-main">
        {list.length ? (
          <div className="store-grid" id="product-grid">
            {list.slice(0, shown).map((i, k) => <GridCard key={`${i.shop}:${i.id}`} first={k < 2} i={i} shop={shopBy.get(i.shop) || NO_SHOP} showShop={many && !shopSel} cart={cardActs.cart} onOpen={cardActs.open} onShop={cardActs.shop} />)}
          </div>
        ) : q.trim() && !wishPage ? (
          <NoResults q={q} suggestions={suggestions} cats={cats} wa={siteShop?.whatsapp} shopBy={shopBy} cart={cart} many={many} onOpen={open}
            onCat={(c) => { setQ(''); setCat(c); setSub(''); }} onClear={clearAll} />
        ) : <div className="store-empty">{wishPage ? <Heart size={40} /> : <Package size={40} />}<p>{wishPage ? 'Your wishlist is empty.' : 'No products found.'}</p>{wishPage && <Link className="btn" to="/">{tx('Browse products')}</Link>}{!!(q || cat || inStock || filtersOn) && <button className="btn secondary" onClick={clearAll}>{tx('Show all products')}</button>}</div>}
        {shown < list.length && <div ref={more} className="center mt"><button className="btn secondary" onClick={() => setShown(shown + PAGE)}>{tx('Show more')}</button></div>}
      </main>
        </>
      )}

      {!wishPage && !RB_SKINS.has(skin) && (
        <section className="store-trust" aria-label={tx('How buying works')}>
          <div className="store-trust-in">
            <div className="hero-perks">
              <div data-t="Checked items"><ShieldCheck size={20} /><span><b>{tx('Checked items')}</b>{tx('Clear photos of every piece')}</span></div>
              <div data-t="Safe delivery"><Truck size={20} /><span><b>{tx('Safe delivery')}</b>{tx('Packed with care')}</span></div>
              <div data-t="Pay after invoice"><BadgeCheck size={20} /><span><b>{tx('Pay after invoice')}</b>{tx('We confirm first, then you pay')}</span></div>
            </div>
          </div>
        </section>
      )}

      {RB_SKINS.has(skin) && homeView && !tilesOn && (
        <section className="rb-corner" aria-label="Collector's corner">
          <div className="rb-sec-in">
            <Link to="/corner" className="rb-corner-card">
              <BookOpen size={26} />
              <span><b>{tx("Collector's Corner")}</b><small>How grades work, what makes a fancy number, caring for notes and coins, reading a banknote</small></span>
              <ChevronRight size={20} />
            </Link>
          </div>
        </section>
      )}

      </>}
      <HashScroll ready={!!list.length || !items.length} />
      {!isApp() && <SiteFooter shop={heroShop || siteShop} name={heroShop ? heroShop.name : siteName} tagline={heroShop ? '' : settings?.branding?.tagline} market={market} slim={!!productId} home={heroAll && !productId} />}

      {!productId && <FastScroll />}
      {bnav && <EdBottomNav app={isApp()} cats={catCards} collections={collections} cat={cat} me={me} wishCount={wish.count}
        onCat={(name) => pickCat(name)}
        onColl={(k) => { nav(`/collection/${COLL_SLUG[k]}`); window.scrollTo(0, 0); }} />}

      {!productId && <Suspense fallback={null}><FestivalOffer /></Suspense>}
      {cart.count > 0 && !productId && <CartFloat cart={cart} cur={cur} link={cartLink} />}

      {productId && <ProductView key={`${pShop}:${productId}`} slug={pShop} shop={shopBy.get(pShop) || (market ? null : raw.shop)} id={productId} items={list.some((x) => String(x.id) === String(productId) && x.shop === pShop) ? list : items}
        cart={cart} cartLink={cartLink} market={market}
        onClose={() => (loc.state?.fromStore ? nav(-1) : nav(market && focusShop === '' && !loc.state ? siteHome : base, { replace: true }))} />}
    </div>
  );
}

/* Plain-language grades (the usual collector scale); the seller gives the grade, the photos show the piece. */
const GRADE_TEXT = [
  [/^(gem\s*unc|gem\s*uncirculated|gunc)$/, 'Gem UNC', 'Perfect uncirculated: as issued, sharp corners and full original look, no marks to see.'],
  [/^(unc|uncirculated|ms\s*\d*)$/, 'UNC – Uncirculated', 'Never used: no wear or folds. A coin may show tiny marks from bags or handling at the mint.'],
  [/^(a\.?\s*unc|au|about\s*unc(irculated)?)$/, 'AU – About Uncirculated', 'Almost new: only the slightest traces of handling, such as one light fold or a bent corner on a note.'],
  [/^(xf|ef|extremely\s*fine)$/, 'XF / EF – Extremely Fine', 'Very light use: nearly all detail sharp; a note may have up to three light folds.'],
  [/^(vf|very\s*fine)$/, 'VF – Very Fine', 'Light, even wear: details still clear; a note has a few folds but is still fairly crisp.'],
  [/^(f|fine)$/, 'F – Fine', 'Moderate wear: the main design is clear, finer details are worn.'],
  [/^(vg|very\s*good)$/, 'VG – Very Good', 'Well used: the design is visible but worn flat in places.'],
  [/^(g|good)$/, 'G – Good', 'Heavily used: the main outline and date are visible.'],
  [/^(proof|pr|pf)(\s*\d+)?$/, 'Proof', 'Made specially for collectors: struck twice with polished dies, mirror-like background.']
];
const gradeText = (g) => { const k = String(g || '').toLowerCase().replace(/[^a-z0-9. ]/g, ' ').replace(/\s+/g, ' ').trim(); return GRADE_TEXT.find(([rx]) => rx.test(k)) || null; };

/** On the product page: what the grade means, the seller, returns and how paying works (only real terms; no guarantee unless one is set). */
function ProductTrust({ i, shop, slug, market }) {
  const g = gradeText(i.grade);
  return (
    <div className="pv-assure">
      {g && (
        <details className="pv-t-item" open>
          <summary><BadgeCheck size={17} aria-hidden="true" /><span>Grade: <b>{g[1]}</b></span></summary>
          <p>{g[2]} <span className="t-muted">The seller gives the grade – please check the photos.</span></p>
        </details>
      )}
      {i.grade && !g && <div className="pv-t-item pv-t-flat"><BadgeCheck size={17} aria-hidden="true" /><span>Grade: <b>{i.grade}</b> <span className="t-muted">(given by the seller)</span></span></div>}
      <details className="pv-t-item">
        <summary><Store size={17} aria-hidden="true" /><span>Seller: <b>{shop.name}</b></span></summary>
        <p>{shop.name} confirms your order and sends its own invoice; you pay after that{shop.upiOk || shop.upi ? ' (UPI accepted)' : ''}. {market && slug ? <Link to={`/shop/${slug}`} replace>{tx('See all items from this seller')}</Link> : null}</p>
      </details>
      <TrustBox shop={shop} />
    </div>
  );
}

/** The filter panel: a bottom sheet on phones, a panel under the tools on bigger screens. Esc and the backdrop close it. */
function FilterSheet({ onClose, count, onClear, items, nf, setNf, children }) {
  const box = useRef(null);
  const phone = typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;
  useScrollLock(phone);
  useEffect(() => {
    const el = box.current;
    const prev = document.activeElement;
    if (phone) el?.querySelector('button, input, select')?.focus();
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      if (e.key === 'Tab' && phone && el) { // keep the keyboard inside the sheet
        const f = [...el.querySelectorAll('button, input, select, a[href]')].filter((x) => !x.disabled && x.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); if (phone && prev && prev.focus) prev.focus(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const span = yearSpan(items, nf);
  const toggle = (key, v) => setNf((f) => { const has = f[key].some((x) => x.toLowerCase() === v.toLowerCase()); return { ...f, [key]: has ? f[key].filter((x) => x.toLowerCase() !== v.toLowerCase()) : [...f[key], v] }; });
  const body = (
    <>
      {phone && <div className="sf-backdrop" onClick={onClose} aria-hidden="true" />}
      <div ref={box} className={'store-filters sf-sheet' + (phone ? ' sf-phone' : '')} role={phone ? 'dialog' : 'region'} aria-modal={phone ? 'true' : undefined} aria-label={tx('Filters')}>
        <div className="sf-head"><b>{tx('Filters')}</b><button type="button" className="icon-btn" onClick={onClose} aria-label="Close filters"><X size={20} /></button></div>
        <div className="sf-scroll">
          {children}
          {FACETS.map((fc) => <FacetGroup key={fc.key} fc={fc} options={facetOptions(items, nf, fc.key)} chosen={nf[fc.key]} onToggle={(v) => toggle(fc.key, v)} />)}
          {span && (
            <div className="sf-field"><span>{tx('Year')}</span>
              <div className="price-range">
                <input type="number" inputMode="numeric" min="1500" max="2100" placeholder={`From ${span.min}`} value={nf.yMin} onChange={(e) => setNf({ ...nf, yMin: e.target.value.slice(0, 4) })} aria-label="From year" />
                <span>–</span>
                <input type="number" inputMode="numeric" min="1500" max="2100" placeholder={`To ${span.max}`} value={nf.yMax} onChange={(e) => setNf({ ...nf, yMax: e.target.value.slice(0, 4) })} aria-label="To year" />
              </div>
              {nf.yMin !== '' && nf.yMax !== '' && Number(nf.yMin) > Number(nf.yMax) && <div className="field-err" role="alert">“From” is after “To”.</div>}
            </div>
          )}
        </div>
        <div className="sf-actions"><button type="button" className="btn ghost small" onClick={onClear}>{tx('Clear all')}</button><button type="button" className="btn small" onClick={onClose}>Show {count} product{count === 1 ? '' : 's'}</button></div>
      </div>
    </>
  );
  // on phones the sheet sits on the page itself, so no glass header around it can move it off the bottom edge
  return phone ? createPortal(body, document.body) : body;
}

/** One facet: chips with counts; long lists show the 8 most common first. Empty options are not shown. */
function FacetGroup({ fc, options, chosen, onToggle }) {
  const [all, setAll] = useState(false);
  if (!options.length) return null;
  const isOn = (v) => chosen.some((x) => x.toLowerCase() === v.toLowerCase());
  const shown = all ? options : options.filter((o, k) => k < 8 || isOn(o.value));
  return (
    <div className="sf-field" role="group" aria-label={fc.label}><span>{fc.label}</span>
      <div className="price-chips">
        {shown.map((o) => <button type="button" key={o.value} aria-pressed={isOn(o.value)} className={'cat-chip sm' + (isOn(o.value) ? ' on' : '')} onClick={() => onToggle(o.value)}>{o.label} <em className="sf-n">{o.count}</em></button>)}
        {options.length > shown.length && <button type="button" className="cat-chip sm ghost" onClick={() => setAll(true)}>Show all {options.length}</button>}
      </div>
    </div>
  );
}

/** The filters that are on, as chips with ✕ to remove each one. */
function ActiveChips({ nf, setNf, cat, sub, setCat, setSub, inStock, setInStock, price, setPrice, shop, clearShop, onClear }) {
  const chips = [];
  if (shop) chips.push([`shop`, shop, clearShop]);
  if (cat) chips.push(['cat', cat, () => { setCat(''); setSub(''); }]);
  for (const fc of FACETS) for (const v of nf[fc.key]) chips.push([`${fc.key}:${v}`, `${fc.label === 'Fancy number' ? 'Fancy: ' : ''}${fc.name ? fc.name(v) : v}`, () => setNf((f) => ({ ...f, [fc.key]: f[fc.key].filter((x) => x !== v) }))]);
  if (nf.yMin !== '' || nf.yMax !== '') chips.push(['year', `Year ${nf.yMin || '…'}–${nf.yMax || '…'}`, () => setNf((f) => ({ ...f, yMin: '', yMax: '' }))]);
  if (price[0] !== '' || price[1] !== '') chips.push(['price', price[1] === '' ? `Above ₹${Number(price[0]).toLocaleString('en-IN')}` : `₹${Number(price[0] || 0).toLocaleString('en-IN')}–${Number(price[1]).toLocaleString('en-IN')}`, () => setPrice(['', ''])]);
  if (inStock) chips.push(['stock', 'In stock', () => setInStock(false)]);
  if (!chips.length) return null;
  return (
    <div className="active-chips" aria-label="Filters on">
      {chips.map(([k, t, rm]) => <button type="button" key={k} className="act-chip" onClick={rm} aria-label={`Remove filter ${t}`}>{t}<X size={14} aria-hidden="true" /></button>)}
      {chips.length > 1 && <button type="button" className="act-clear" onClick={onClear}>{tx('Clear all')}</button>}
    </div>
  );
}

/** A search with no result: close matches, the categories and WhatsApp – never a dead end. */
function NoResults({ q, suggestions, cats, wa, shopBy, cart, many, onOpen, onCat, onClear }) {
  return (
    <div className="no-results" role="status">
      <div className="store-empty"><Search size={36} /><p>No products match “{q.trim()}”.</p>
        <p className="small t-muted">Check the spelling, use fewer words, or try the year or the value (for example “1943 anna”).</p>
        <button className="btn secondary small" onClick={onClear}>{tx('Show all products')}</button>
      </div>
      {suggestions.length > 0 && (
        <section className="nr-block">
          <h2 className="rb-sec-title">{tx('Close matches')}</h2>
          <div className="store-grid">{suggestions.map((i) => <ProductCard key={`${i.shop}:${i.id}`} i={i} shop={shopBy.get(i.shop) || {}} showShop={many} cart={cart} onOpen={onOpen} onShop={() => {}} />)}</div>
        </section>
      )}
      {cats.length > 0 && (
        <section className="nr-block">
          <h2 className="rb-sec-title">{tx('Browse a category')}</h2>
          <div className="nr-cats">{cats.slice(0, 12).map((c) => <button key={c} type="button" className="cat-chip" onClick={() => onCat(c)}>{c}</button>)}</div>
        </section>
      )}
      {wa && (
        <section className="nr-block nr-wa">
          <p>Looking for a particular note or coin? Ask us – we may have it or can find it.</p>
          <a className="btn" href={`https://wa.me/${wa}?text=${encodeURIComponent(`Namaste, I am looking for: ${q.trim()}`)}`} target="_blank" rel="noreferrer"><WhatsAppIcon /> {tx('Ask on WhatsApp')}</a>
        </section>
      )}
    </div>
  );
}

/** Phones: a slim scrollbar on the right with a handle to drag (44 px to touch) – shown while scrolling, then it fades –
    and a "Back to top" button after two screens. Long product lists only. */
/** Luxury Editorial on phones: Home · Categories · Search · Wishlist · Account. Cart stays in the header.
    Categories opens a drawer with the shop's categories, collections and the partner page. */
function EdBottomNav({ app, cats, collections, cat, me, wishCount, onCat, onColl }) {
  const nav = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const panel = useRef(null);
  useDialogKeys(panel, { onClose: () => setOpen(false), escape: true, active: open });
  // no Search button here: the search box is always at the top of the screen (one entry, not two)
  const siteHome = me?.business ? '/store' : '/';
  const here = loc.pathname === siteHome && !open;
  useEffect(() => { const r = document.documentElement; r.setAttribute('data-bnav', ''); return () => r.removeAttribute('data-bnav'); }, []); // the chat button and "to top" move above the bar
  return (
    <>
      <nav className="ed-bnav" aria-label="Shop menu">
        <button type="button" className={here ? 'on' : ''} aria-current={here ? 'page' : undefined} onClick={() => { if (loc.pathname !== siteHome) nav(siteHome); onCat(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><Home size={21} aria-hidden="true" /><span>{tx('Home')}</span></button>
        <button type="button" className={open ? 'on' : ''} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(true)}><LayoutGrid size={21} aria-hidden="true" /><span>{tx('Categories')}</span></button>
        <Link to="/wishlist" className={loc.pathname === '/wishlist' ? 'on' : ''}><span className="ed-bnav-ico"><Heart size={21} aria-hidden="true" />{wishCount > 0 && <b className="ed-bnav-n">{wishCount}</b>}</span><span>{tx('Wishlist')}</span></Link>
        {/* Login / Account and Logout are in the header on every screen, so the last slot is the full menu (web and app) */}
        <Link to="/menu" className={loc.pathname === '/menu' ? 'on' : ''}><Menu size={21} aria-hidden="true" /><span>{tx('Menu')}</span></Link>
      </nav>
      {open && createPortal(
        <div className="ed-drawer-back" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="ed-drawer" role="dialog" aria-modal="true" aria-label={tx('Categories')} ref={panel}>
            <div className="ed-drawer-head"><h2>{tx('Categories')}</h2><button type="button" className="icon-btn" aria-label="Close" onClick={() => setOpen(false)}><X size={20} /></button></div>
            <ul className="ed-drawer-list">
              <li><button type="button" className={!cat ? 'on' : ''} onClick={() => { onCat(''); setOpen(false); }}><ALL_ICON size={18} aria-hidden="true" /><span>{tx('All')}</span></button></li>
              {cats.map(({ name, count, Icon }) => (
                <li key={name}><button type="button" className={cat === name ? 'on' : ''} onClick={() => { onCat(name); setOpen(false); }}><Icon size={18} aria-hidden="true" /><span>{name}</span><small>{count}</small></button></li>
              ))}
            </ul>
            {collections.length > 0 && <>
              <h3>{tx('Featured collections')}</h3>
              <ul className="ed-drawer-list">
                {collections.map((c) => <li key={c.k}><button type="button" onClick={() => { setOpen(false); onColl(c.k); }}><c.Icon size={18} aria-hidden="true" /><span>{c.t}</span><small>{c.n}</small></button></li>)}
              </ul>
            </>}
            <ul className="ed-drawer-list ed-drawer-more">
              <li><Link to="/partner" onClick={() => setOpen(false)}><Handshake size={18} aria-hidden="true" /><span>{tx('Sell with us')}</span></Link></li>
              <li><Link to="/corner" onClick={() => setOpen(false)}><BookOpen size={18} aria-hidden="true" /><span>{tx("Collector's Corner")}</span></Link></li>
              <li><Link to="/help" onClick={() => setOpen(false)}><HelpCircle size={18} aria-hidden="true" /><span>{tx('Help & FAQ')}</span></Link></li>
            </ul>
          </div>
        </div>, document.body)}
    </>
  );
}

function FastScroll() {
  const [st, setSt] = useState({ show: false, top: 0, long: false, far: false });
  const drag = useRef(null);
  const hideT = useRef(0);
  const trackEl = useRef(null);
  const HANDLE = 56;
  const trackLen = () => Math.max(40, (trackEl.current ? trackEl.current.clientHeight : window.innerHeight - 160) - HANDLE);
  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const long = max > window.innerHeight * 3;
      setSt((s) => ({ ...s, long, far: window.scrollY > window.innerHeight * 2, end: max - window.scrollY < 260, top: max > 0 ? Math.round((window.scrollY / max) * trackLen()) : 0 }));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
      setSt((s) => (s.show ? s : { ...s, show: true }));
      clearTimeout(hideT.current);
      hideT.current = setTimeout(() => { if (!drag.current) setSt((s) => ({ ...s, show: false })); }, 1200);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    measure();
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); clearTimeout(hideT.current); if (raf) cancelAnimationFrame(raf); };
  }, []);
  const toY = (clientY) => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const t0 = trackEl.current ? trackEl.current.getBoundingClientRect().top : 0;
    const f = Math.max(0, Math.min(1, (clientY - t0 - drag.current.off) / trackLen()));
    window.scrollTo(0, f * max);
  };
  const down = (e) => {
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    drag.current = { off: e.clientY - r.top };
    e.currentTarget.setPointerCapture(e.pointerId);
    setSt((s) => ({ ...s, show: true, dragging: true }));
  };
  const move = (e) => { if (drag.current) toY(e.clientY); };
  const up = () => {
    drag.current = null;
    setSt((s) => ({ ...s, dragging: false }));
    clearTimeout(hideT.current);
    hideT.current = setTimeout(() => setSt((s) => ({ ...s, show: false })), 1200);
  };
  return (
    <>
      {st.long && (
        <div ref={trackEl} className={'fs-track' + (st.show ? ' on' : '') + (st.dragging ? ' drag' : '')} aria-hidden="true">
          <div className="fs-handle" style={{ transform: `translateY(${st.top}px)` }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            <i />
          </div>
        </div>
      )}
      {st.far && <button type="button" className={'to-top' + (st.end ? ' compact' : '')} aria-label={tx('Back to top')} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}><ChevronUp size={18} aria-hidden="true" /><span className="tt-label"> {tx('Back to top')}</span></button>}
    </>
  );
}

/** A partner's logo; their first letters when they have none. */
export function ShopLogo({ shop, size = 40 }) {
  const [bad, setBad] = useState(false);
  const letters = String(shop?.name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const hue = [...String(shop?.slug || shop?.name || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return shop?.logo && !bad
    ? <img className="shop-logo" src={shop.logo} alt="" width={size} height={size} style={{ width: size, height: size }} onError={() => setBad(true)} />
    : <span className="shop-logo letters" style={{ width: size, height: size, fontSize: size * 0.38, background: `hsl(${hue} 55% 45%)` }} aria-hidden="true">{letters}</span>;
}

/** The site name next to the logo: "369numis" is written as a gold 369 and spaced NUMIS. */
function BrandWord({ name, site = true }) {
  // the site's own name: always the one shared wordmark; a seller's shop name stays as the seller wrote it
  return site ? <BrandWordmark name={name} /> : <span className="shop-word">{name}</span>;
}

/** The WhatsApp mark (official green, any theme). */
function WhatsAppIcon({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill="#25D366" />
      <path fill="#fff" d="M23.2 18.9c-.4-.2-2.3-1.1-2.6-1.2-.4-.1-.6-.2-.9.2-.3.4-1 1.2-1.2 1.5-.2.2-.4.3-.8.1-.4-.2-1.6-.6-3.1-1.9-1.1-1-1.9-2.3-2.1-2.7-.2-.4 0-.6.2-.8l.6-.7c.2-.2.3-.4.4-.6.1-.3.1-.5 0-.7l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.4-1.2 1.2-1.2 2.9s1.2 3.4 1.4 3.6c.2.2 2.4 3.6 5.8 5.1.8.3 1.4.6 1.9.7.8.3 1.5.2 2.1.1.6-.1 2-.8 2.2-1.6.3-.8.3-1.4.2-1.6-.1-.1-.3-.2-.7-.4zM16 26.7c-1.9 0-3.8-.5-5.4-1.5l-.4-.2-4 1.1 1.1-3.9-.3-.4A10.6 10.6 0 1 1 16 26.7zm0-23.3A12.6 12.6 0 0 0 5.2 22.4L3.4 28.6l6.4-1.7A12.6 12.6 0 1 0 16 3.4z" />
    </svg>
  );
}

/** A row of small product tiles that scrolls sideways (recently viewed, newly listed). */
function Rail({ title, icon: Icon, list, shopBy, onOpen }) {
  return (
    <section className="rb-rail" aria-label={title}>
      <div className="rb-sec-in">
        <h2 className="rb-sec-title"><Icon size={17} /> {title}</h2>
        <ScrollRow className="rb-rail-row" label={title}>
          {list.map((i) => (
            <button key={wishKey(i)} type="button" className="rb-tile" onClick={() => onOpen(i)}>
              <span className="rb-tile-img">{i.photos.length ? <img src={photoUrl(i.shop, i.photos[0], 320)} alt="" loading="lazy" /> : <Package size={26} />}</span>
              <span className="rb-tile-name" title={i.name}>{cardTitle(i).title}</span>
              <span className="rb-tile-price">{money(i.price, shopBy.get(i.shop)?.currency)}</span>
            </button>
          ))}
        </ScrollRow>
      </div>
    </section>
  );
}

/** The small number on the cart / wishlist: a short bump when it goes up (still under reduced motion). */
function Count({ n }) {
  const prev = useRef(n); const [bump, setBump] = useState(0);
  useEffect(() => { if (n > prev.current) setBump((b) => b + 1); prev.current = n; }, [n]);
  if (!(n > 0)) return null;
  return <span key={bump} className={'cart-count' + (bump ? ' bump' : '')}>{n}</span>;
}

/* phones (the website): language and theme behind one small button in the header, since the top strip is hidden there
   (the app has them on its Menu screen). A plain disclosure: Esc or a tap outside closes it, focus goes back. */
function DisplayMenu() {
  const [open, setOpen] = useState(false);
  const btn = useRef(null);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const key = (e) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    const down = (e) => { if (box.current && !box.current.contains(e.target) && !btn.current.contains(e.target)) setOpen(false); };
    document.addEventListener('keydown', key); document.addEventListener('pointerdown', down);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', down); };
  }, [open]);
  return (
    <div className="disp-menu">
      <button ref={btn} type="button" className="store-cart disp-btn" aria-expanded={open} aria-controls="disp-pop" aria-label={tx('Language and theme')} title={tx('Language and theme')} onClick={() => setOpen((x) => !x)}><Languages size={20} aria-hidden="true" /></button>
      {open && (
        <div id="disp-pop" className="disp-pop" ref={box} role="group" aria-label={tx('Language and theme')}>
          <span className="disp-h">{tx('Language')}</span>
          <LangSwitch />
          <span className="disp-h">{tx('Theme')}</span>
          <LookPicker className="disp-look" />
        </div>
      )}
    </div>
  );
}

function StoreHeader({ market, shop, base, count, cartLink, q, setQ, wa, wishCount = 0, items = [], cats = [], onOpen, onCat, bnav = false }) {
  // one search box and one Login per screen: the desktop and phone versions are never both in the page
  const desktop = useMedia(DESKTOP, true);
  const narrow = useMedia('(max-width: 899px)', false);
  const phone = useMedia('(max-width: 767px)', false); // the top strip is hidden: language and theme sit behind one button
  const phoneBar = bnav && narrow; // the phone bottom menu is showing

  // the suggestions panel under the search box ('d' computer box, 'm' phone box, '' closed)
  const [sugg, setSugg] = useState('');
  const toList = () => { const g = document.getElementById('products'); if (g) g.scrollIntoView({ behavior: 'smooth' }); };
  const sgProps = (where) => ({
    'aria-controls': 'ssg-' + where, 'aria-expanded': sugg === where, 'aria-autocomplete': 'list', autoComplete: 'off',
    onFocus: () => setSugg(where),
    onBlur: () => { rememberSearch(q); setTimeout(() => setSugg((x) => (x === where ? '' : x)), 120); }
  });
  const panel = (where) => sugg === where && onOpen ? (
    <SearchSuggest id={'ssg-' + where} q={q} items={items} cats={cats} photoUrl={photoUrl} money={money}
      onTerm={(v) => { setQ(v); rememberSearch(v); setSugg(''); document.activeElement?.blur?.(); setTimeout(toList, 60); }}
      onCat={(c) => { setSugg(''); document.activeElement?.blur?.(); onCat(c); }}
      onOpen={(i) => { rememberSearch(q); setSugg(''); onOpen(i); }} onClose={() => { setSugg(''); document.activeElement?.blur?.(); }} />
  ) : null;
  const { me, settings, logout } = useApp();
  const confirm = useConfirm();
  // top-right account controls: signed out → Login + Sign up; signed in → My account (or Dashboard) + Logout.
  // Icon with a short label under it, so both fit on a phone beside the 369 NUMIS name.
  const regOpen = settings?.auth?.registrationOpen !== false && !settings?.setup;
  const doLogout = async () => { if (await confirm({ title: tx('Sign out?'), message: tx('You can sign in again with your email code, PIN or fingerprint.'), ok: tx('Sign out') })) logout(); };
  const account = !me?.user
    ? <span className="hd-acct">
        <Link to="/login" className="hd-ic" aria-label={tx('Login')}><UserRound size={20} aria-hidden="true" /><small>{tx('Login')}</small></Link>
        {regOpen && <Link to="/login?signup=1" className="hd-ic hd-ic-gold" aria-label={tx('Sign up')}><UserPlus size={20} aria-hidden="true" /><small>{tx('Sign up')}</small></Link>}
      </span>
    : <span className="hd-acct">
        {me.business
          ? <Link to="/" className="hd-ic" aria-label={tx('Dashboard')}><LayoutDashboard size={20} aria-hidden="true" /><small>{tx('Dashboard')}</small></Link>
          : <Link to="/account" className="hd-ic" aria-label={tx('My account')}><User size={20} aria-hidden="true" /><small>{tx('Account')}</small></Link>}
        <button type="button" className="hd-ic" onClick={doLogout} aria-label={tx('Sign out')}><LogOut size={20} aria-hidden="true" /><small>{tx('Logout')}</small></button>
      </span>;
  // the filter bar sticks just under this header: tell it the header's height (it changes with the width and the search row)
  const head = useRef(null);
  useEffect(() => {
    const el = head.current; if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const set = () => document.documentElement.style.setProperty('--store-head', `${Math.round(el.getBoundingClientRect().height)}px`);
    const ro = new ResizeObserver(set); ro.observe(el); set();
    return () => ro.disconnect();
  }, []);
  // condenses once the page scrolls: the logo and name shrink (transform only, so nothing below moves); search and cart stay
  useEffect(() => {
    const el = head.current; if (!el) return undefined;
    let raf = 0;
    const on = () => { raf = 0; el.classList.toggle('condensed', window.scrollY > 24); };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(on); };
    window.addEventListener('scroll', onScroll, { passive: true }); on();
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return (
    <header className="store-top" ref={head}>
      <AppBar />
      <div className="store-util">
        <div className="store-util-in">
          <span className="store-util-msg">{market ? `Discover rare collectibles · Join the ${settings?.branding?.appName || ''} collector community` : settings?.branding?.tagline || ''}</span>
          {desktop && !isApp() && market && <SocialIcons settings={settings} className="store-util-social" />}
          <LangSwitch compact className="store-util-lang" />
          <LookPicker />
        </div>
      </div>
      <div className="store-top-in">
        <Link to={base} className="store-brand" onClick={() => window.scrollTo(0, 0)}>
          {shop?.logo ? <img src={shop.logo} alt="" /> : <img src={`/brand/icon-192.png?v=${settings?.branding?.logoVersion || 0}`} alt="" />}
          {market && settings?.site?.byline
            ? <div className="brand-lock"><BrandWord name={settings?.branding?.appName || ''} /><small className="brand-byline">{settings.site.byline}</small></div>
            : <BrandWord name={market ? settings?.branding?.appName || '' : shop?.name} site={market} />}
        </Link>
        {setQ && desktop && <div className="store-search desktop-only"><Search size={18} /><input type="search" value={q} {...sgProps('d')} onChange={(e) => { setQ(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') { rememberSearch(q); setSugg(''); e.currentTarget.blur(); toList(); } }} placeholder={tx('Search notes, coins, year, serial…')} aria-label={tx('Search')} />{panel('d')}</div>}
        <nav className="store-nav">
          {market && !me?.business && <Link to="/partner" className="store-login sell hide-phone" title="Sell your notes & coins on this site" aria-label={tx('Sell with us')}><Handshake size={17} /><span className="sell-long">{tx('Sell with us')}</span><span className="sell-short">Sell</span></Link>}
          {/* phones with the bottom menu: Login / Account and Wishlist are there, so not here as well (the app keeps
              the account here: its bottom menu has Menu instead) */}
          {account}
          {!phoneBar && <Link to="/wishlist" className="store-cart store-wish" aria-label={`Wishlist, ${wishCount} item(s)`} title={tx('Wishlist')}><Heart size={20} /><Count n={wishCount} /></Link>}
          <Link to={cartLink} className="store-cart" aria-label={`Cart, ${count} item(s)`}><ShoppingCart size={21} /><Count n={count} /></Link>
          {wa && <a className="store-wa" href={`https://wa.me/${wa}?text=${encodeURIComponent('Namaste, I saw your website.')}`} target="_blank" rel="noreferrer" title="Chat with us on WhatsApp" aria-label="Chat with us on WhatsApp"><WhatsAppIcon /></a>}
        </nav>
      </div>
      {setQ && !desktop && (
        <div className="store-search-m">
          <div className="store-search"><Search size={18} aria-hidden="true" />
            <input type="search" enterKeyHint="search" value={q} aria-label={tx('Search')} placeholder={tx('Search notes, coins, year, serial…')} {...sgProps('m')}
              onChange={(e) => { setQ(e.target.value); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { rememberSearch(q); setSugg(''); e.currentTarget.blur(); toList(); } }} />
            {q && <button type="button" className="ss-clear" aria-label={tx('Clear search')} onMouseDown={(e) => e.preventDefault()} onClick={() => setQ('')}><X size={16} /></button>}
            {panel('m')}
          </div>
          {phone && !isApp() && <DisplayMenu />}
        </div>
      )}
    </header>
  );
}

function ProductCard({ i, shop, showShop, cart, onOpen, onShop, first }) {
  const toast = useToast();
  // short title "Country Denomination · Year · Key feature" + serial line (the full name stays on the product page)
  const t = cardTitle(i);
  const meta = t.short ? [i.grade, i.governor && `Sign. ${i.governor}`].filter(Boolean).join(' · ') : [i.country, i.denomination, i.year_series, i.grade].filter(Boolean).join(' · ');
  const short = t.short ? String(i.grade || '') : [i.year_series, i.grade].filter(Boolean).join(' · '); // phone: condition (and year when the title has none)
  const badge = badgeFor(i);
  return (
    <article className={'p-card' + (i.inStock ? '' : ' soldout')}>
      <button type="button" className="p-img" onClick={() => onOpen(i)} aria-label={`Open ${i.name}`}>
        {i.photos.length ? (
          <>
            <img src={photoUrl(i.shop, i.photos[0], 480)} srcSet={cardSrcSet(i.shop, i.photos[0])} sizes={CARD_SIZES} alt={`${i.name} – front`} loading={first ? 'eager' : 'lazy'} fetchpriority={first ? 'high' : undefined} decoding="async" width="360" height="270" onLoad={loaded} onError={loaded} />
            {i.photos[1] && <img className="alt" src={photoUrl(i.shop, i.photos[1], 480)} srcSet={cardSrcSet(i.shop, i.photos[1])} sizes={CARD_SIZES} alt="" loading="lazy" decoding="async" width="360" height="270" onLoad={loaded} onError={loaded} />}
          </>
        ) : <Package size={42} />}
        {badge && <span className={'p-tag one-badge ' + badge[0]}>{badge[1]}</span>}
        {i.photos.length > 1 && <span className="p-count">{i.photos.length === 2 ? 'Front & back' : `${i.photos.length} photos`}</span>}
      </button>
      <WishButton i={i} />
      <div className="p-body">
        {showShop && <button type="button" className="p-shop" onClick={() => onShop(i.shop)} title={`More from ${shop.name}`}><ShopLogo shop={shop} size={20} /><span>{shop.name}</span></button>}
        {i.category && <span className="p-cat">{i.category}</span>}
        <a className="p-name" data-pkey={`${i.shop}:${i.id}`} href={productHref(i.shop, i.id, i.name)} onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); onOpen(i); }} title={t.title !== i.name ? i.name : undefined}>{t.title}</a>
        {t.second && <span className="p-meta p-serial">{t.second}</span>}
        {meta && <span className="p-meta p-meta-full">{meta}</span>}
        {short && <span className="p-meta p-meta-short">{short}</span>}
        {i.rating && i.rating.n > 0 && <span className="p-stars" aria-label={`${i.rating.avg} out of 5, ${i.rating.n} review${i.rating.n === 1 ? '' : 's'}`}><Star size={12} fill="currentColor" aria-hidden="true" />{Number(i.rating.avg).toFixed(1)}<small>({i.rating.n})</small></span>}
        <div className="p-foot">
          <Price i={i} cur={shop.currency} />
          {i.inStock && <AddButton i={i} cart={cart} toast={toast} />}
        </div>
      </div>
    </article>
  );
}

/** Photo arrived: fade it in over the placeholder (no empty box, no jump: the box has a fixed ratio). */
export const loaded = (e) => e.currentTarget.classList.add('ok');

/** Add to cart on a card: icon button with a short tick when done (same width). */
function AddButton({ i, cart, toast }) {
  const [done, flash] = useDone();
  return (
    <button type="button" className={'p-add' + (done ? ' is-done' : '')} aria-label={`Add ${i.name} to cart`} onClick={() => { const snap = cart.snapshot ? cart.snapshot() : null; cart.add(i); flash(); toast(tx('Added to cart'), 'ok', snap ? { label: tx('Undo'), onClick: () => { cart.restore(snap); toast(tx('Removed from cart'), 'info'); } } : undefined); }}>
      <span className="btn-in"><ShoppingCart size={16} aria-hidden="true" /><span className="add-short">{tx('Add')}</span><span className="add-long">{tx('Add to cart')}</span></span>
      {done && <span className="btn-state" aria-hidden="true"><Check size={17} strokeWidth={3} /></span>}
    </button>
  );
}

const NO_SHOP = {};
const GridCard = React.memo(ProductCard); // props are the item, its shop and stable actions: redrawn only when those change

function CartFloat({ cart, cur, link }) {
  return (
    <Link to={link} className="cart-float">
      <ShoppingCart size={19} /><span><b>{cart.count}</b> in cart · {money(cart.cart.reduce((s, l) => s + l.qty * l.price, 0), cur)}{cart.carts.length > 1 ? ` · ${cart.carts.length} shops` : ''}</span><ChevronRight size={18} />
    </Link>
  );
}

/* ---------------- product view (over the store) ---------------- */
function ProductView({ slug, shop: shop0, id, items, cart, cartLink, market, onClose }) {
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const same = (x) => String(x.id) === String(id) && x.shop === slug;
  const fromList = items.find(same);
  const d = useLoad(() => get(`/shop/${slug}/items/${id}`), [slug, id]);
  const { me } = useApp();
  useEffect(() => { noteView(me, slug, id); }, [slug, id, me?.user?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- also once the account has loaded
  const shop = { currency: '₹', name: '', ...(shop0 || {}), ...(d.data?.shop || {}) };
  const i = d.data?.item ? { ...d.data.item, shop: slug } : fromList;
  const [qty, setQty] = useState(1);
  const [zoom, setZoom] = useState(null);
  const touch = useRef(null);
  const box = useRef(null);
  useScrollLock(true);
  useDialogKeys(box, { returnTo: () => document.querySelector(`.p-name[data-pkey="${CSS.escape(`${slug}:${id}`)}"]`) });
  useEffect(() => { if (box.current) box.current.scrollTop = 0; }, [id]);
  useEffect(() => { if (i) document.title = `${i.name} – ${shop.name}`; }, [i, shop.name]);
  const pos = items.findIndex(same);
  const prev = pos > 0 ? items[pos - 1] : null;
  const next = pos >= 0 && pos < items.length - 1 ? items[pos + 1] : null;
  const go = (x) => x && nav(productHref(x.shop, x.id, x.name), { replace: true, state: loc.state });
  useEffect(() => {
    const on = (e) => {
      if (zoom !== null) return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') go(next);
      if (e.key === 'ArrowLeft') go(prev);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  if (!i) {
    return (
      <div className="pv-backdrop" onClick={onClose}>
        <div className="pv pv-small" role="dialog" aria-modal="true" aria-label="Product" ref={box} onClick={(e) => e.stopPropagation()}>
          {d.error ? (
            <div className="pad center pv-gone" role="status">
              <Package size={40} className="t-muted" aria-hidden="true" />
              <h2>{d.error.status === 404 ? 'This item is no longer available' : 'Could not open this item'}</h2>
              <p className="small t-muted">{d.error.status === 404 ? 'It may have been sold or removed by the seller.' : d.error.message}</p>
              {d.error.status !== 404 && <button className="btn secondary" onClick={d.reload}>{tx('Try again')}</button>}
              {items.some((x) => x.inStock) && <>
                <h3 className="rb-sec-title">{tx('You may also like')}</h3>
                <div className="pv-gone-list">{items.filter((x) => x.inStock).slice(0, 6).map((x) => (
                  <Link key={`${x.shop}:${x.id}`} className="pv-gone-item" to={productHref(x.shop, x.id, x.name)} replace>
                    <span className="img">{x.photos?.[0] ? <img src={photoUrl(x.shop, x.photos[0], 320)} alt="" loading="lazy" width="160" height="160" /> : <Package size={22} />}</span>
                    <span className="clamp2">{x.name}</span><b>{money(x.price, shop.currency)}</b>
                  </Link>))}</div>
              </>}
              <button className="btn" onClick={onClose}>{tx('See all products')}</button>
            </div>
          ) : <SkelProduct />}
        </div>
      </div>
    );
  }
  const url = location.origin + productHref(slug, i.id, i.name);
  const specs = [...SPECS.map(([k, f]) => [k, i[f]]), ...catalogRows(i), ['Highlights', (i.highlights || []).map((h) => HIGHLIGHT_LABEL[h] || h).join(', ')]].filter(([, x]) => x);
  const inCart = cart.has(i);
  const similar = items.filter((x) => !(x.id === i.id && x.shop === slug) && x.inStock && (x.category === i.category || !i.category)).slice(0, 8);
  async function shareIt() {
    const text = `${i.name} – ${money(i.price, shop.currency)}`;
    // send the photo itself with the name, price and link (works without signing in: the shop photos are public)
    if (i.photos && i.photos[0]) {
      try {
        const r = await fetch(photoUrl(slug, i.photos[0], 1600));
        if (r.ok) {
          const blob = await r.blob();
          const how = await share({ text: `${text}\n${url}`, blob, name: `${(i.code || i.name).replace(/[^\w-]+/g, '_')}.jpg`, target: 'whatsapp' });
          if (how !== 'copied') return;
        }
      } catch { /* fall back to the link: its preview shows the photo */ }
    }
    if (!isApp() && navigator.share) { try { await navigator.share({ title: i.name, text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    await share({ text: `${text}\n${url}`, target: 'whatsapp' });
  }
  const onTouchStart = (e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; };
  const onTouchEnd = (e) => {
    const s0 = touch.current; touch.current = null; if (!s0) return;
    const t = e.changedTouches[0]; const dx = t.clientX - s0.x; const dy = t.clientY - s0.y;
    if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 1.8) go(dx < 0 ? next : prev);
  };
  const [added, flashAdded] = useDone();
  const add = () => { const snap = cart.snapshot ? cart.snapshot() : null; cart.add(i, qty); flashAdded(); toast(tx(inCart ? 'Cart updated' : 'Added to cart'), 'ok', snap ? { label: tx('Undo'), onClick: () => { cart.restore(snap); toast(tx('Cart restored'), 'info'); } } : undefined); };
  const buy = () => { if (!inCart) cart.add(i, qty); nav(`/shop/${slug}/cart`); };

  return (
    <div className="pv-backdrop" onClick={onClose}>
      {prev && <button className="pv-arrow left desktop-only" onClick={(e) => { e.stopPropagation(); go(prev); }} aria-label="Previous product"><ChevronLeft size={28} /></button>}
      {next && <button className="pv-arrow right desktop-only" onClick={(e) => { e.stopPropagation(); go(next); }} aria-label="Next product"><ChevronRight size={28} /></button>}
      <div className="pv" role="dialog" aria-modal="true" aria-label={i.name} onClick={(e) => e.stopPropagation()} ref={box}>
        <div className="pv-top">
          <button className="pv-icon" onClick={onClose} aria-label="Back to all products"><ArrowLeft size={21} /></button>
          <span className="pv-top-title">{shop.name}</span>
          <button className="pv-icon" onClick={shareIt} aria-label={tx('Share')}><Share2 size={19} /></button>
          <Link className="pv-icon cart" to={cartLink} aria-label={tx('Cart')}><ShoppingCart size={20} />{cart.count > 0 && <span className="cart-count">{cart.count}</span>}</Link>
          <button className="pv-icon desktop-only" onClick={onClose} aria-label="Close"><X size={22} /></button>
        </div>
        <div className="pv-body">
          <div className="pv-media"><PhotoBoard slug={slug} photos={i.photos} name={[i.name, i.country, i.year_series].filter((x, n) => n === 0 || (x && !String(i.name).toLowerCase().includes(String(x).toLowerCase()))).join(', ')} onZoom={setZoom} /></div>
          <div className="pv-info" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            <div className="pv-crumbs">{[i.category, i.code].filter(Boolean).join(' · ')}</div>
            <h1 className="pv-name">{i.name}</h1>
            {market && shop.name && (shop.platform
              ? <div className="pv-seller"><ShopLogo shop={shop} size={26} /><span>{tx('Sold by')} <b>{location.host}</b></span></div>
              : <Link className="pv-seller" to={`/shop/${slug}`} replace><ShopLogo shop={shop} size={26} /><span>Listed on <b>{location.host}</b> · Sold by <b>{shop.name}</b></span><ChevronRight size={16} /></Link>)}
            <div className="pv-price-row">
              <Price i={i} cur={shop.currency} big />
              {i.inStock ? <span className="pv-stock in"><Check size={14} /> In stock{i.stock > 1 ? ` · ${i.stock} available` : ''}</span> : <span className="pv-stock out">{i.reserved ? 'Reserved – on hold for another order' : 'Sold out'}</span>}
            </div>
            <p className="pv-delivery"><Truck size={16} aria-hidden="true" /><span>{deliveryLine(shop.delivery, shop.currency) || 'Delivery charge: confirmed by the seller on the invoice, before you pay.'}</span></p>
            {labelsFor(i).length > 0 && <div className="p-labels pv-labels">{labelsFor(i).map(([k, t]) => <em key={k} className={'p-label ' + k}>{t}</em>)}</div>}
            {specs.length > 0 && <dl className="pv-specs">{specs.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>}
            {i.summary && <p className="pv-summary">{i.summary}</p>}
            {i.description && <p className="pv-desc">{i.description}</p>}
            <CollectorFacts i={i} />
            <ProductTrust i={i} shop={shop} slug={slug} market={market} />
            {i.inStock && (
              <div className="pv-buy">
                {i.stock > 1 && (
                  <div className="qty-box"><button onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Less"><Minus size={16} /></button><b>{qty}</b><button onClick={() => setQty(Math.min(i.stock, qty + 1))} aria-label="More"><Plus size={16} /></button></div>
                )}
                <Btn variant="secondary" className="grow" done={added} onClick={add}><ShoppingCart size={18} aria-hidden="true" />{tx('Add to cart')}</Btn>
                <Btn className="grow" onClick={buy}>{tx('Buy now')}</Btn>
              </div>
            )}
            <div className="pv-links">
              {shop.whatsapp && <a className="btn wa small" href={`https://wa.me/${shop.whatsapp}?text=${encodeURIComponent(`Namaste, I am interested in ${i.name} (${i.code})\n${url}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} />{tx('Ask on WhatsApp')}</a>}
              <WishButton i={i} className="btn ghost small pv-wish" size={16} label />
              <button className="btn ghost small" onClick={shareIt}><Share2 size={16} />{tx('Share')}</button>
              <button className="btn ghost small" onClick={async () => { await copyText(url); toast('Link copied', 'ok'); }}><Copy size={16} />{tx('Copy link')}</button>
            </div>
            <CollectorActions i={i} slug={slug} price={i.price} />
            <div className="pv-trust"><ShieldCheck size={16} /> Order now — {shop.name} confirms it and sends the invoice. You pay after that.</div>
            {(prev || next) && (
              <div className="pv-step">
                {prev ? <button onClick={() => go(prev)}><ChevronLeft size={16} />{tx('Previous')}</button> : <span />}
                <span className="tiny t-muted">{pos + 1} of {items.length}</span>
                {next ? <button onClick={() => go(next)}>{tx('Next')}<ChevronRight size={16} /></button> : <span />}
              </div>
            )}
          </div>
        </div>
        <ProductReviews slug={slug} id={i.id} />
        <ProductQuestions slug={slug} id={i.id} />
        {similar.length > 0 && (
          <div className="pv-similar">
            <div className="pv-similar-head"><h2>{tx('You may also like')}</h2><button className="btn ghost small" onClick={onClose}>{tx('See all')}</button></div>
            <div className="pv-similar-row">
              {similar.map((x) => (
                <button key={x.id} className="sim-card" onClick={() => go(x)}>
                  <span className="img">{x.photos.length ? <img src={photoUrl(x.shop, x.photos[0], 240)} alt="" loading="lazy" decoding="async" width="120" height="120" onLoad={loaded} onError={loaded} /> : <Package size={28} />}</span>
                  <span className="tiny bold clamp2">{x.name}</span>
                  <b className="small">{money(x.price, shop.currency)}{x.off ? <em className="off sm">{x.off}%</em> : null}</b>
                </button>
              ))}
            </div>
          </div>
        )}
        {i.inStock && (
          <div className="pv-buybar mobile-only">
            <div><div className="tiny t-muted">{tx('Price')}</div><b>{money(i.price * qty, shop.currency)}</b></div>
            <Btn variant="secondary" className="icon" done={added} onClick={add} aria-label={inCart ? 'Update cart' : 'Add to cart'} title={inCart ? 'Update cart' : 'Add to cart'}><ShoppingCart size={18} aria-hidden="true" /></Btn>
            <Btn onClick={buy}>{tx('Buy now')}</Btn>
          </div>
        )}
      </div>
      {zoom !== null && <Lightbox slug={slug} photos={i.photos} at={zoom} name={i.name} onClose={() => setZoom(null)} />}
    </div>
  );
}

/* High-resolution copy used for the magnifier and the zoom view: loaded as soon as the gallery shows, so zoom never waits. */
const HI = 1600;
const hiUrl = (slug, id) => photoUrl(slug, id, HI);
const warmed = new Set();
function warm(url) {
  if (warmed.has(url)) return;
  warmed.add(url);
  const im = new Image(); im.decoding = 'async'; im.src = url;
}
const canHover = () => typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const ZOOM = 2.6;

/** One photo at a time, always shown whole (never cut, no page scroll needed); swipe / arrows / dots / thumbnails for the next one.
 *  Mouse: a lens follows the cursor at 2.6×. Tap / Enter: the zoom view. */
function PhotoBoard({ slug, photos, name, onZoom }) {
  const [at, setAt] = useState(0);
  const track = useRef(null);
  const lens = useRef(null);
  const raf = useRef(0);
  const n = photos.length;
  useEffect(() => { setAt(0); if (track.current) track.current.scrollLeft = 0; }, [photos.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  // zoom copies (full size, large files): only once the photo on screen has loaded, so they never slow it down;
  // the shown photo first, the others when the browser is idle (a tap on zoom loads its copy at once anyway)
  const [shown, setShown] = useState(false);
  useEffect(() => { const t = setTimeout(() => setShown(true), 6000); return () => clearTimeout(t); }, []); // a photo that never reports loading
  useEffect(() => {
    if (!n || !shown) return undefined;
    warm(hiUrl(slug, photos[at]));
    // phones, data saver and slow connections: only the photo on screen (each zoom copy is large); the next one when
    // it is swiped to (this effect runs again for it)
    const c = navigator.connection || {};
    const thrifty = c.saveData || /(^|-)(2g|3g)$/.test(c.effectiveType || '') || (window.matchMedia && matchMedia('(pointer: coarse)').matches);
    const rest = () => { if (!thrifty) photos.forEach((p) => warm(hiUrl(slug, p))); };
    const id = window.requestIdleCallback ? window.requestIdleCallback(rest, { timeout: 1500 }) : setTimeout(rest, 400);
    return () => (window.cancelIdleCallback ? window.cancelIdleCallback(id) : clearTimeout(id));
  }, [slug, at, shown, photos.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  if (!n) return <div className="pb-empty"><Package size={64} /><span className="small">{tx('No photo yet')}</span></div>;
  const go = (k) => {
    const t = track.current; const to = (k + n) % n;
    if (t) t.scrollTo({ left: to * t.clientWidth, behavior: 'smooth' });
    setAt(to);
  };
  const onScroll = () => { const t = track.current; if (t && t.clientWidth) { const k = Math.round(t.scrollLeft / t.clientWidth); if (k !== at) setAt(k); } };
  const label = (k) => (k === 0 ? 'front' : k === 1 ? 'back' : `photo ${k + 1}`);
  // the lens: moved with transform and background-position only (no React redraw while the mouse moves)
  const hide = () => { cancelAnimationFrame(raf.current); lens.current?.classList.remove('on'); };
  const move = (e, k) => {
    if (e.pointerType !== 'mouse' || !canHover()) return;
    const img = e.currentTarget.querySelector('img'); const L = lens.current; const wrap = L && L.parentElement;
    if (!img || !L || !wrap) return;
    const x0 = e.clientX; const y0 = e.clientY;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const r = img.getBoundingClientRect(); const w = wrap.getBoundingClientRect();
      const x = x0 - r.left; const y = y0 - r.top;
      if (x < 0 || y < 0 || x > r.width || y > r.height) { L.classList.remove('on'); return; }
      const size = L.offsetWidth || 180;
      const url = hiUrl(slug, photos[k]);
      if (L.dataset.src !== url) { L.dataset.src = url; L.style.backgroundImage = `url("${url}")`; }
      L.style.backgroundSize = `${r.width * ZOOM}px ${r.height * ZOOM}px`;
      L.style.backgroundPosition = `${-(x * ZOOM - size / 2)}px ${-(y * ZOOM - size / 2)}px`;
      L.style.transform = `translate3d(${x0 - w.left - size / 2}px, ${y0 - w.top - size / 2}px, 0)`;
      L.classList.add('on');
    });
  };
  return (
    <div className="pb-slider-wrap">
      <div className="pb-slider" ref={track} onScroll={onScroll} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
        {photos.map((p, k) => (
          <button type="button" key={p} className="pb-slide" onClick={() => { hide(); onZoom(k); }} aria-label={`Zoom ${label(k)}`}
            onPointerMove={(e) => move(e, k)} onPointerLeave={hide}>
            <img src={photoUrl(slug, p, 720)} srcSet={[480, 720, 1080, 1600].map((w) => `${photoUrl(slug, p, w)} ${w}w`).join(', ')} sizes="(max-width: 900px) 92vw, 55vw"
              alt={`${name} – ${label(k)}`} loading={k ? 'lazy' : 'eager'} fetchpriority={k ? 'low' : 'high'} decoding="async" draggable={false} onLoad={(e) => { loaded(e); if (k === 0) setShown(true); }} onError={loaded} />
          </button>
        ))}
      </div>
      <span className="pb-lens" ref={lens} aria-hidden="true" />
      <span className="pb-zoom"><ZoomIn size={15} aria-hidden="true" /><span className="pb-zoom-hint">{canHover() ? 'Hover to magnify · click to zoom' : 'Tap to zoom'}</span>{n > 1 ? ` ${at + 1}/${n}` : ''}</span>
      {n === 2 && (
        <div className="pb-side-seg" role="group" aria-label="Side">
          <button className={at === 0 ? 'on' : ''} aria-pressed={at === 0} onClick={() => go(0)}>{tx('Front')}</button>
          <button className={at === 1 ? 'on' : ''} aria-pressed={at === 1} onClick={() => go(1)}>{tx('Back')}</button>
        </div>
      )}
      {n > 1 && (
        <>
          <button className="pb-nav left" onClick={() => go(at - 1)} aria-label="Previous photo"><ChevronLeft size={22} /></button>
          <button className="pb-nav right" onClick={() => go(at + 1)} aria-label="Next photo"><ChevronRight size={22} /></button>
          <div className="pb-dots">{photos.map((p, k) => <i key={p} className={k === at ? 'on' : ''} />)}</div>
          <div className="pb-thumbs">
            {photos.map((p, k) => (
              <button key={p} className={k === at ? 'on' : ''} onClick={() => go(k)} aria-label={`Show ${label(k)}`}>
                <img src={photoUrl(slug, p, 160)} alt="" width="64" height="64" loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Zoom view. Opens with the already-loaded high-res copy (instant). Pinch, double-tap / double-click, wheel and +/− keys zoom;
 *  drag pans when zoomed; swipe / arrows change photo; Esc closes. The photo as uploaded replaces it once zoomed far in. */
function Lightbox({ slug, photos, at, name, onClose }) {
  const [k, setK] = useState(at);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [orig, setOrig] = useState(false); // the photo as uploaded has arrived
  const img = useRef(null);
  const lb = useRef(null);
  const pts = useRef(new Map());
  const g = useRef(null); // gesture: start values
  const lastTap = useRef(0);
  useDialogKeys(lb);
  const n = photos.length;
  const MAX = 5;
  const clamp = (v) => {
    const el = img.current; const s = Math.min(MAX, Math.max(1, v.s));
    if (!el || s === 1) return { s: 1, x: 0, y: 0 };
    const w = el.offsetWidth; const h = el.offsetHeight;
    const mx = Math.max(0, (w * s - window.innerWidth) / 2 + 40); const my = Math.max(0, (h * s - window.innerHeight) / 2 + 40);
    return { s, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
  };
  // zoom to scale s keeping the point (cx, cy) on screen where it is
  const zoomAt = (s, cx, cy, from = view) => {
    const el = img.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const ox = r.left + r.width / 2; const oy = r.top + r.height / 2; // centre now
    const f = s / from.s;
    setView(clamp({ s, x: from.x + (cx - ox) * (1 - f), y: from.y + (cy - oy) * (1 - f) }));
  };
  useEffect(() => { setView({ s: 1, x: 0, y: 0 }); setOrig(false); }, [k]);
  useEffect(() => { // nearby photos ready for swiping
    photos.forEach((p) => warm(hiUrl(slug, p)));
  }, [slug, photos.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // far in: fetch the photo as uploaded and swap when it is there
    if (view.s < 2.4 || orig) return undefined;
    const im = new Image(); let on = true;
    im.onload = () => { if (on) setOrig(true); };
    im.src = photoUrl(slug, photos[k], true);
    return () => { on = false; };
  }, [view.s > 2.4, orig, k]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      else if (e.key === 'ArrowRight' && view.s === 1) setK((x) => (x + 1) % n);
      else if (e.key === 'ArrowLeft' && view.s === 1) setK((x) => (x - 1 + n) % n);
      else if (e.key === '+' || e.key === '=') setView((v) => clamp({ ...v, s: v.s * 1.5 }));
      else if (e.key === '-') setView((v) => clamp({ ...v, s: v.s / 1.5 }));
      else if (e.key === '0') setView({ s: 1, x: 0, y: 0 });
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [n, onClose, view.s]); // eslint-disable-line react-hooks/exhaustive-deps

  const down = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()];
    if (p.length === 2) g.current = { pinch: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), cx: (p[0].x + p[1].x) / 2, cy: (p[0].y + p[1].y) / 2, v: view };
    else g.current = { x: e.clientX, y: e.clientY, v: view, moved: false, t: Date.now(), bg: e.target === e.currentTarget };
  };
  const moveP = (e) => {
    if (!pts.current.has(e.pointerId) || !g.current) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()]; const s0 = g.current;
    if (p.length === 2 && s0.pinch) {
      const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      zoomAt(Math.min(MAX, Math.max(1, s0.v.s * (d / s0.pinch))), s0.cx, s0.cy, s0.v);
    } else if (p.length === 1 && s0.v) {
      const dx = e.clientX - s0.x; const dy = e.clientY - s0.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) s0.moved = true;
      if (s0.v.s > 1) setView(clamp({ s: s0.v.s, x: s0.v.x + dx, y: s0.v.y + dy }));
    }
  };
  const up = (e) => {
    const s0 = g.current; pts.current.delete(e.pointerId);
    if (pts.current.size) { const q = [...pts.current.values()][0]; g.current = { x: q.x, y: q.y, v: view, moved: true }; return; }
    g.current = null;
    if (!s0 || s0.pinch) return;
    const dx = e.clientX - (s0.x ?? e.clientX);
    if (s0.v.s === 1 && s0.moved && Math.abs(dx) > 60 && n > 1) { setK((x) => (x + (dx < 0 ? 1 : -1) + n) % n); return; }
    if (s0.moved) return;
    if (s0.bg && s0.v.s === 1) { onClose(); return; } // a tap on the dark background closes
    const now = Date.now();
    if (now - lastTap.current < 300) { lastTap.current = 0; view.s > 1 ? setView({ s: 1, x: 0, y: 0 }) : zoomAt(2.5, e.clientX, e.clientY); }
    else lastTap.current = now;
  };
  const wheel = (e) => { e.preventDefault(); zoomAt(Math.min(MAX, Math.max(1, view.s * (e.deltaY < 0 ? 1.25 : 0.8))), e.clientX, e.clientY); };
  useEffect(() => { // wheel needs a non-passive listener
    const el = lb.current; if (!el) return undefined;
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });
  const src = orig ? photoUrl(slug, photos[k], true) : hiUrl(slug, photos[k]);
  return (
    <div className="lightbox" ref={lb} role="dialog" aria-modal="true" aria-label={`${name} – photos`}>
      <div className="lb-stage" onPointerDown={down} onPointerMove={moveP} onPointerUp={up} onPointerCancel={up} onClick={(e) => e.stopPropagation()}>
        <img ref={img} className={'lb-img' + (view.s > 1 ? ' zoomed' : '')} src={src} alt={`${name} – photo ${k + 1}`} draggable={false} decoding="sync"
          style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.s})` }} />
      </div>
      <span className="lb-hint">{view.s > 1 ? (orig ? 'Full detail · double-tap to zoom out' : 'Double-tap to zoom out · drag to look around') : canHover() ? 'Double-click or scroll to zoom' : 'Double-tap or pinch to zoom'}</span>
      <div className="lb-zoombar">
        <button type="button" onClick={() => setView((v) => clamp({ ...v, s: v.s / 1.5 }))} aria-label="Zoom out" disabled={view.s === 1}><ZoomOut size={20} /></button>
        <button type="button" onClick={() => setView((v) => clamp({ ...v, s: v.s * 1.5 }))} aria-label="Zoom in" disabled={view.s >= MAX}><ZoomIn size={20} /></button>
      </div>
      <button className="lb-close" onClick={(e) => { e.stopPropagation(); onClose(); }} aria-label="Close"><X size={26} /></button>
      {n > 1 && (
        <>
          <button className="lb-nav left" onClick={(e) => { e.stopPropagation(); setK((k - 1 + n) % n); }} aria-label="Previous photo"><ChevronLeft size={30} /></button>
          <button className="lb-nav right" onClick={(e) => { e.stopPropagation(); setK((k + 1) % n); }} aria-label="Next photo"><ChevronRight size={30} /></button>
          <span className="lb-count">{k + 1} / {n}</span>
        </>
      )}
    </div>
  );
}

/** A link to a part of the shop (/?view=all#categories from the footer): go there once it is drawn; the products if that part is not shown. */
function HashScroll({ ready }) {
  const loc = useLocation();
  useEffect(() => {
    const id = decodeURIComponent((loc.hash || '').slice(1));
    if (!id || !ready) return undefined;
    const t = setTimeout(() => { const el = document.getElementById(id) || document.getElementById('products'); if (el) el.scrollIntoView({ block: 'start' }); }, 60);
    return () => clearTimeout(t);
  }, [loc.hash, loc.search, ready]);
  return null;
}
