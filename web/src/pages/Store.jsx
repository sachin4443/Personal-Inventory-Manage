import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Package, ShoppingCart, Plus, Minus, MessageCircle, Phone, MapPin, Share2, Search, Check, X, ChevronLeft, ChevronRight,
  ZoomIn, LogIn, User, LayoutDashboard, Copy, ShieldCheck, Truck, BadgeCheck, SlidersHorizontal, ArrowLeft, Handshake, Store, Filter, Percent, Gift, Sparkles, HelpCircle, FileText, Heart
, Mail, Smartphone, UserRound, Users, History, Clock3, BookOpen, LayoutGrid, Coins, Banknote, Gem, Medal, Stamp, Globe2, Landmark, Crown, Hash, Layers } from 'lucide-react';
import { FestivalOffer } from './Offers';
import { get } from '../api';
import { useApp } from '../store';
import { Spinner, useLoad, useToast } from '../ui';
import { share, isApp, copyText } from '../native';
import { AppBar } from './GetApp';
import { LookPicker } from '../components';
import { useCart, useAllCarts, money, photoUrl, cardSrcSet, CARD_SIZES, Closed } from './Shop';

/* ======================================================================
   Online storefront: the website's home page and every shop / product link.
   A product link opens the product over the store, with every photo shown
   whole (nothing cropped, no swiping needed).
   ====================================================================== */

const SPECS = [['Code', 'code'], ['Category', 'category'], ['Type', 'subcategory'], ['Country', 'country'], ['Denomination', 'denomination'], ['Year / series', 'year_series'],
  ['Governor', 'governor'], ['Serial no.', 'serial_no'], ['Fancy number', 'fancy_type'], ['Grade', 'grade']];
const PAGE = 40;
const NEW_DAYS = 7;
const isNew = (i) => { const t = i.created_at ? Date.parse(i.created_at) : NaN; return Number.isFinite(t) && Date.now() - t < NEW_DAYS * 864e5; };
// "New arrival" means something only when most products are not new (not right after a big import)
let newLabels = true;

/* Recently viewed: kept on this device, newest first. */
const RECENT_KEY = 'sh_recent';
function readRecent() { try { const a = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function addRecent(k) { try { localStorage.setItem(RECENT_KEY, JSON.stringify([k, ...readRecent().filter((x) => x !== k)].slice(0, 20))); } catch (e) { /* blocked */ } }

/* Fancy Number Finder: patterns in a note's serial number (digits only). */
// the running number: the last group of digits (the prefix, like 5CD, is not part of the pattern)
const digitsOf = (i) => { const m = /(\d+)\D*$/.exec(String(i.serial_no || '')); return m ? m[1] : ''; };
const FANCY = [
  ['786', '786', (d) => d.includes('786')],
  ['solid', 'Solid (all same)', (d) => d.length >= 4 && /^(\d)\1+$/.test(d)],
  ['ladder', 'Ladder (123456)', (d) => d.length >= 4 && ('0123456789'.includes(d) || '9876543210'.includes(d))],
  ['radar', 'Radar (mirror)', (d) => d.length >= 4 && d === [...d].reverse().join('')],
  ['low', 'Low number', (d) => d.length >= 4 && Number(d) > 0 && Number(d) <= 100],
  ['round', 'Round (…000)', (d) => d.length >= 4 && /[1-9]0{3,}$/.test(d)],
  ['repeater', 'Repeater (123123)', (d) => d.length >= 6 && d.length % 2 === 0 && d.slice(0, d.length / 2) === d.slice(d.length / 2)]
];

/* Featured collections: built from the products' own details; a collection shows only when it has products. */
const low = (x) => String(x || '').toLowerCase();
/** Home page styles with the luxury sections (welcome band, trust row, rails, collections, Collector's Corner). */
const RB_SKINS = new Set(['royalblack', 'glass']);
const COLLECTIONS = [
  ['british', 'British India', Crown, (i) => /british|east india|king|queen|victoria|george|edward/.test(low([i.region, i.category, i.subcategory, i.name].join(' ')))],
  ['fancy', 'Fancy numbers', Hash, (i) => !!i.fancy_type || /fancy|786|holy/.test(low([i.category, i.subcategory, i.name].join(' ')))],
  ['coins', 'Rare coins', Coins, (i) => /coin|paisa|anna/.test(low([i.category, i.subcategory].join(' ')))],
  ['notes', 'Historical banknotes', Banknote, (i) => /note|bank|currency/.test(low([i.category, i.subcategory].join(' ')))],
  ['foreign', 'Foreign currency', Globe2, (i) => (i.country && !/india/.test(low(i.country))) || /foreign|world/.test(low([i.region, i.category, i.subcategory].join(' ')))],
  ['proof', 'Proof & UNC sets', Gem, (i) => /proof|set|unc set/.test(low([i.category, i.subcategory, i.name].join(' ')))]
];

/* The address of a product: /shop/<shop>/p/<id>-<words from the name> (the server sends old links here with a 301). */
export const slugWords = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
export const productHref = (shop, id, name) => { const w = slugWords(name); return `/shop/${shop}/p/${id}${w ? '-' + w : ''}`; };
/* Collections have their own page for search engines: /collection/<slug> */
export const COLL_SLUG = { british: 'british-india', fancy: 'fancy-number-notes', coins: 'rare-coins', notes: 'old-banknotes', foreign: 'foreign-coins-banknotes', proof: 'proof-and-unc-sets' };

/* Wishlist: saved on this device (browser / app), no account needed. */
const WISH_KEY = 'sh_wish';
const wishKey = (i) => `${i.shop}:${i.id}`;
function readWish() { try { const a = JSON.parse(localStorage.getItem(WISH_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
export function useWish() {
  const [list, setList] = useState(readWish);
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
      onClick={(e) => { e.stopPropagation(); const added = wish.toggle(i); toast(added ? 'Saved to your wishlist' : 'Removed from wishlist', 'ok'); }}>
      <Heart size={size} fill={on ? 'currentColor' : 'none'} />{label && <span>{on ? 'Saved' : 'Wishlist'}</span>}
    </button>
  );
}
/** Labels that come only from the product's own data. */
function labelsFor(i) {
  const out = [];
  if (i.inStock && Number(i.stock) === 1) out.push(['one', 'Only 1 available']);
  if (i.inStock && newLabels && isNew(i)) out.push(['new', 'New arrival']);
  return out;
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
try {
  const p = window.location.pathname;
  if ((p === '/' || p === '/wishlist' || p.startsWith('/shop/')) && localStorage.getItem('sh_role') !== 'biz') {
    marketEarly = get('/market').then((data) => { marketCache = { at: Date.now(), data }; return data; }).catch(() => null);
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
export function StoreHome({ fallback, collection }) {
  const m = useMarket();
  const h = useLoad(() => get('/shop'), []);
  if ((m.loading && !m.data) || (h.loading && !h.data)) return <div className="boot"><Spinner /></div>;
  if (marketOn(m.data)) return <Storefront market initial={m.data} collection={collection} />;
  if (m.data && m.data.enabled !== false && (m.data.shops || []).length === 0 && !h.data?.slug) return fallback;
  if (!h.data || !h.data.slug) return fallback;
  return <Storefront slug={h.data.slug} home collection={collection} />;
}

/** /shop/:slug and /shop/:slug/p/:id — the partner's products on the home page (or their own shop when they are not on it). */
export function ShopOrMarket({ slug, productId }) {
  const m = useMarket();
  if (m.loading && !m.data) return <div className="boot"><Spinner /></div>;
  if (marketOn(m.data) && m.data.shops.some((s) => s.slug === slug)) {
    return <Storefront market initial={m.data} focusShop={productId ? '' : slug} productId={productId} productShop={slug} />;
  }
  return <Storefront slug={slug} productId={productId} />;
}

const PRICE_RANGES = [['', 'Any price'], ['0-500', 'Under ₹500'], ['500-2000', '₹500 – 2,000'], ['2000-10000', '₹2,000 – 10,000'], ['10000-', 'Above ₹10,000']];

export function Storefront({ slug, productId, productShop, home, market, initial, focusShop = '', collection = '' }) {
  const nav = useNavigate();
  const loc = useLocation();
  const { me, settings } = useApp();
  const one = useCart(slug || '_market');
  const all = useAllCarts();
  const d = useLoad(() => (market ? (initial ? Promise.resolve(initial) : get('/market')) : get(`/shop/${slug}`)), [slug, market]);
  const homeSlug = useLoad(() => (market || home ? Promise.resolve({ slug }) : get('/shop')), [slug, home, market]);
  const [q, setQ] = useState('');
  const [coll, setColl] = useState(() => Object.keys(COLL_SLUG).find((k) => COLL_SLUG[k] === collection) || '');
  const [fancy, setFancy] = useState('');
  const [recent] = useState(readRecent);
  const [cat, setCat] = useState('');
  const [sort, setSort] = useState('new');
  const [inStock, setInStock] = useState(false);
  const [sub, setSub] = useState('');
  const [shopSel, setShopSel] = useState(focusShop);
  const [price, setPrice] = useState(['', '']);
  const [showFilters, setShowFilters] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const wish = useWish();
  const wishPage = loc.pathname === '/wishlist';
  const more = useRef(null);
  useEffect(() => { setShopSel(focusShop); }, [focusShop]);
  // back from a product: the list is where it was
  useEffect(() => {
    if (!d.data || productId) return;
    try { const y = Number(sessionStorage.getItem('sh_scroll:' + loc.pathname)); if (y) { sessionStorage.removeItem('sh_scroll:' + loc.pathname); setShown((n) => Math.max(n, 400)); requestAnimationFrame(() => window.scrollTo(0, y)); } } catch (e) { /* ignore */ }
  }, [!!d.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const raw = d.data;
  const shops = useMemo(() => (market ? raw?.shops || [] : raw ? [{ ...raw.shop, products: raw.items.length }] : []), [raw, market]);
  const shopBy = useMemo(() => new Map(shops.map((x) => [x.slug, x])), [shops]);
  const items = useMemo(() => (market ? raw?.items || [] : (raw?.items || []).map((i) => ({ ...i, shop: slug }))), [raw, market, slug]);
  const many = market && shops.length > 1;
  const base = market ? '/' : homeSlug.data?.slug === slug && !me?.business ? '/' : `/shop/${slug}`;

  // one cart per shop: each shop gets its own order
  const cart = market ? all : { count: one.count, cart: one.cart.map((l) => ({ ...l, shop: slug })), carts: one.cart.length ? [{ slug, lines: one.cart }] : [], add: (i, n) => one.add(i, n), has: (i) => one.cart.some((l) => l.id === i.id) };
  const cartLink = market ? (cart.carts.length === 1 ? `/shop/${cart.carts[0].slug}/cart` : '/cart') : `/shop/${slug}/cart`;

  const [pMin, pMax] = price.map((x) => (x === '' ? null : Number(x)));
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const out = items.filter((i) => (!wishPage || wish.list.includes(wishKey(i))) && (!coll || COLLECTIONS.find((c) => c[0] === coll)[3](i)) && (!fancy || FANCY.find((f) => f[0] === fancy)[2](digitsOf(i))) && (!shopSel || i.shop === shopSel) && (!cat || i.category === cat) && (!sub || i.subcategory === sub) && (!inStock || i.inStock)
      && (pMin === null || i.price >= pMin) && (pMax === null || i.price <= pMax)
      && (!t || [i.name, i.code, i.country, i.denomination, i.year_series, i.grade, i.serial_no, i.fancy_type, i.governor, many ? shopBy.get(i.shop)?.name : ''].join(' ').toLowerCase().includes(t)));
    if (sort === 'low') out.sort((a, b) => a.price - b.price);
    if (sort === 'high') out.sort((a, b) => b.price - a.price);
    if (sort === 'latest') out.sort((a, b) => Number(b.id) - Number(a.id));
    return out;
  }, [items, q, cat, sub, sort, inStock, shopSel, pMin, pMax, many, shopBy, wishPage, wish.list, coll, fancy]);
  const cats = useMemo(() => (shopSel ? [...new Set(items.filter((i) => i.shop === shopSel).map((i) => i.category).filter(Boolean))].sort() : raw?.categories || []), [items, shopSel, raw]);
  const subs = useMemo(() => (cat ? [...new Set(items.filter((i) => i.category === cat && (!shopSel || i.shop === shopSel)).map((i) => i.subcategory).filter(Boolean))].sort() : []), [items, cat, shopSel]);
  const filtersOn = [shopSel && !focusShop, cat, inStock, price[0] !== '' || price[1] !== ''].filter(Boolean).length;
  const clearAll = () => { setQ(''); setColl(''); setFancy(''); setCat(''); setSub(''); setInStock(false); setPrice(['', '']); if (!focusShop) setShopSel(''); };
  const firstList = useRef(true);
  useEffect(() => { if (firstList.current) { firstList.current = false; return; } setShown(PAGE); }, [q, cat, sub, sort, inStock, shopSel, price, coll, fancy]);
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
  useEffect(() => { if (raw && !productId) document.title = market ? (focus ? `${focus.name} – ${siteName}` : siteName) : raw.shop.name; }, [raw, productId, market, focus, siteName]);

  if (d.error && !d.data) return <Closed error={d.error} />;
  if (!d.data) return <div className="boot"><Spinner /></div>;
  const pShop = productShop || slug;
  const open = (i) => { try { sessionStorage.setItem('sh_scroll:' + loc.pathname, String(window.scrollY)); } catch (e) { /* ignore */ } nav(productHref(i.shop, i.id, i.name), { state: { fromStore: true } }); };
  const pickShop = (x) => { setShopSel(x); setCat(''); setSub(''); if (market && focusShop && x !== focusShop) nav(x ? `/shop/${x}` : '/', { replace: true }); };
  const heroShop = market ? focus : raw.shop;
  const cur = (heroShop || shops[0] || {}).currency || '₹';
  const offerShops = (heroShop ? [heroShop] : shops).filter((x) => x && x.offer);
  // the site's own shop (Admin → Home page) answers WhatsApp questions on the home page
  const siteShop = heroShop || shopBy.get(settings?.site?.homeShop) || shops.find((x) => x.whatsapp) || shops[0] || null;
  const catCards = !wishPage && !heroShop && !q && cats.length > 0 ? cats.map((c) => {
    const inCat = items.filter((i) => i.category === c);
    const pic = inCat.find((i) => i.photos.length);
    return { name: c, count: inCat.length, pic };
  }) : [];
  const homeView = !wishPage && !heroShop && !q && !cat && !coll && !fancy;
  const byKey = new Map(items.map((i) => [wishKey(i), i]));
  const recentItems = homeView ? recent.map((k) => byKey.get(k)).filter(Boolean).slice(0, 12) : [];
  const newest = homeView && items.length > 8 ? [...items].sort((a, b) => Number(b.id) - Number(a.id)).filter((i) => i.inStock).slice(0, 12) : [];
  const collections = homeView ? COLLECTIONS.map(([k, t, Icon, f]) => { const inC = items.filter(f); return { k, t, Icon, n: inC.length, pic: inC.find((i) => i.photos.length) }; }).filter((c) => c.n > 0 && c.n < items.length) : [];
  const withSerial = items.filter((i) => digitsOf(i).length >= 4);
  const fancyCounts = FANCY.map(([k, t, f]) => ({ k, t, n: withSerial.filter((i) => f(digitsOf(i))).length })).filter((x) => x.n > 0);
  const goProducts = () => setTimeout(() => document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' }), 30);
  // home page style (Admin → Home page); ?skin=… tries one without saving
  const skin = new URLSearchParams(window.location.search).get('skin') || settings?.site?.homeSkin || 'glass';

  return (
    <div className={'store' + (skin && skin !== 'classic' ? ' sk-' + skin : '')}>
      <StoreHeader market={market} shop={market ? null : raw.shop} base={base} count={cart.count} cartLink={cartLink} q={q} setQ={setQ} wa={siteShop?.whatsapp} wishCount={wish.count} />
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
              {heroShop?.whatsapp && <a className="btn wa" href={`https://wa.me/${heroShop.whatsapp}?text=${encodeURIComponent('Namaste, I saw your website.')}`} target="_blank" rel="noreferrer"><MessageCircle size={17} />WhatsApp</a>}
              {heroShop?.phone && <a className="btn hero-ghost" href={`tel:${heroShop.phone}`}><Phone size={17} />Call</a>}
              {market && !heroShop && <Link className="btn hero-ghost" to="/partner"><Handshake size={17} />Sell with us</Link>}
              {market && heroShop && many && <button className="btn hero-ghost" onClick={() => pickShop('')}><Store size={17} />All partners</button>}
            </div>
          </div>
        </div>
      </section>}

      {RB_SKINS.has(skin) && !heroShop && !wishPage && !q && !cat && (
        <section className="rb-hero">
          <div className="rb-hero-in">
            <span className="rb-kicker">Rare coins · Banknotes · Collectibles</span>
            <h1>Every note and coin holds a memory.</h1>
            <p>Discover rare banknotes, historic coins and exceptional collectibles from around the world.</p>
            <div className="rb-hero-actions">
              <button type="button" className="btn" onClick={() => document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' })}><Search size={16} />Explore collection</button>
              {market && !me?.business && <Link className="btn rb-ghost" to="/partner"><Handshake size={16} />Become a seller</Link>}
            </div>
          </div>
        </section>
      )}

      {RB_SKINS.has(skin) && homeView && (
        <section className="rb-trust" aria-label="Why buy here">
          <div className="rb-trust-in">
            {many && <div><BadgeCheck size={18} /><span><b>Approved sellers</b>Every partner is checked by us</span></div>}
            <div><ShieldCheck size={18} /><span><b>Pay after invoice</b>We confirm first, then you pay</span></div>
            <div><Users size={18} /><span><b>Collector community</b>For collectors, by collectors</span></div>
            <div><Truck size={18} /><span><b>Packed with care</b>Safe packing and tracked delivery</span></div>
          </div>
        </section>
      )}

      {wishPage && (
        <section className="wish-head">
          <div className="wish-head-in">
            <h1><Heart size={22} /> Your wishlist</h1>
            <p className="small t-muted">Saved on this device. {list.length ? `${list.length} product${list.length === 1 ? '' : 's'}.` : 'Tap the heart on any product to save it here.'}</p>
          </div>
        </section>
      )}

      {offerShops.length > 0 && !wishPage && (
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
        <section className="cat-icons" aria-label="Shop by category">
          <div className="cat-icons-in">
            <h2 className="cat-icons-title">Shop by category</h2>
            <div className="cat-icons-row">
              <button className={'cat-ico' + (!cat ? ' on' : '')} onClick={() => { setCat(''); setSub(''); }}>
                <span className="cat-ico-pic"><LayoutGrid size={22} /></span>
                <span className="cat-ico-name">All</span>
              </button>
              {catCards.map((c) => {
                const Icon = catIcon(c.name);
                return (
                  <button key={c.name} className={'cat-ico' + (cat === c.name ? ' on' : '')} title={`${c.name} (${c.count})`}
                    onClick={() => { setCat(cat === c.name ? '' : c.name); setSub(''); document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' }); }}>
                    <span className="cat-ico-pic">{c.pic ? <img src={photoUrl(c.pic.shop, c.pic.photos[0], 160)} alt="" loading="lazy" /> : <Icon size={22} />}</span>
                    <span className="cat-ico-name">{c.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {recentItems.length > 0 && <Rail title="Recently viewed" icon={History} list={recentItems} shopBy={shopBy} onOpen={open} />}
      {newest.length > 0 && <Rail title="Newly listed" icon={Clock3} list={newest} shopBy={shopBy} onOpen={open} />}

      {collections.length > 0 && (
        <section className="rb-coll" aria-label="Featured collections">
          <div className="rb-sec-in">
            <h2 className="rb-sec-title">Featured collections</h2>
            <div className="rb-coll-grid">
              {collections.map((c) => (
                <a key={c.k} href={`/collection/${COLL_SLUG[c.k]}`} className="rb-coll-card" onClick={(e) => { e.preventDefault(); setColl(c.k); setCat(''); setSub(''); goProducts(); }}>
                  <span className="rb-coll-pic">{c.pic ? <img src={photoUrl(c.pic.shop, c.pic.photos[0], 320)} alt="" loading="lazy" /> : <c.Icon size={30} />}</span>
                  <span className="rb-coll-txt"><b>{c.t}</b><small>{c.n} piece{c.n === 1 ? '' : 's'}</small></span>
                </a>
              ))}
            </div>
          </div>
        </section>
      )}

      {homeView && fancyCounts.length > 0 && (
        <section className="rb-fancy" aria-label="Fancy number finder">
          <div className="rb-sec-in">
            <h2 className="rb-sec-title"><Hash size={17} /> Fancy Number Finder</h2>
            <p className="rb-sec-sub">Notes by the pattern of their serial number</p>
            <div className="rb-fancy-row">
              {fancyCounts.map((f) => <button key={f.k} type="button" className="cat-chip" onClick={() => { setFancy(f.k); goProducts(); }}>{f.t} <em>{f.n}</em></button>)}
            </div>
          </div>
        </section>
      )}

      {(coll || fancy) && (
        <div className="rb-active">
          <div className="rb-sec-in">
            <span>{coll ? COLLECTIONS.find((c) => c[0] === coll)[1] : `Fancy numbers: ${FANCY.find((f) => f[0] === fancy)[1]}`}</span>
            <button type="button" className="btn small secondary" onClick={() => { setColl(''); setFancy(''); if (loc.pathname.startsWith('/collection/')) nav('/', { replace: true }); }}><X size={14} />Show all</button>
          </div>
        </div>
      )}

      <div className="store-tools" id="products">
        <div className="store-tools-in">
          <div className="store-search mobile-only"><Search size={18} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes, coins, year, serial…" aria-label="Search products" /></div>
          {catCards.length === 0 && <div className="cat-row">
            {[''].concat(cats).map((c) => <button key={c || 'all'} className={'cat-chip' + (cat === c ? ' on' : '')} onClick={() => { setCat(c); setSub(''); }}>{c || 'All'}</button>)}
          </div>}
          {cat && subs.length > 0 && (
            <div className="cat-row sub-row">
              {[''].concat(subs).map((c) => <button key={c || 'all'} className={'cat-chip sm' + (sub === c ? ' on' : '')} onClick={() => setSub(c)}>{c || `All ${cat}`}</button>)}
            </div>
          )}
          <div className="tool-row">
            <span className="small t-muted">{list.length} product{list.length === 1 ? '' : 's'}</span>
            <button className={'filter-btn' + (filtersOn ? ' on' : '')} onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters}><Filter size={15} />Filters{filtersOn ? ` · ${filtersOn}` : ''}</button>
            <label className="sort-box"><SlidersHorizontal size={15} /><select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
              <option value="new">{many ? 'Recommended' : 'Newest'}</option>{many && <option value="latest">Newest</option>}<option value="low">Price: low → high</option><option value="high">Price: high → low</option>
            </select></label>
          </div>
          {showFilters && (
            <div className="store-filters">
              {many && (
                <label className="sf-field"><span>Partner</span>
                  <select value={shopSel} onChange={(e) => pickShop(e.target.value)}>
                    <option value="">All partners</option>
                    {shops.map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}
                  </select>
                </label>
              )}
              <div className="sf-field"><span>Price</span>
                <div className="price-chips">
                  {PRICE_RANGES.map(([v, t]) => { const on = (price.join('-') === v) || (!v && price[0] === '' && price[1] === ''); return <button key={t} className={'cat-chip sm' + (on ? ' on' : '')} onClick={() => setPrice(v ? v.split('-') : ['', ''])}>{t}</button>; })}
                </div>
                <div className="price-range">
                  <input type="number" inputMode="numeric" min="0" placeholder="Min ₹" value={price[0]} onChange={(e) => setPrice([e.target.value, price[1]])} aria-label="Lowest price" />
                  <span>–</span>
                  <input type="number" inputMode="numeric" min="0" placeholder="Max ₹" value={price[1]} onChange={(e) => setPrice([price[0], e.target.value])} aria-label="Highest price" />
                </div>
              </div>
              <label className="stock-toggle"><input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> In stock only</label>
              <div className="sf-actions"><button className="btn ghost small" onClick={clearAll}>Clear all</button><button className="btn small" onClick={() => setShowFilters(false)}>Show {list.length}</button></div>
            </div>
          )}
        </div>
      </div>

      <main className="store-main">
        {list.length ? (
          <div className="store-grid">
            {list.slice(0, shown).map((i) => <ProductCard key={`${i.shop}:${i.id}`} i={i} shop={shopBy.get(i.shop) || {}} showShop={many && !shopSel} cart={cart} onOpen={open} onShop={pickShop} />)}
          </div>
        ) : <div className="store-empty">{wishPage ? <Heart size={40} /> : <Package size={40} />}<p>{wishPage ? 'Your wishlist is empty.' : 'No products found.'}</p>{wishPage && <Link className="btn" to="/">Browse products</Link>}{!!(q || cat || inStock || filtersOn) && <button className="btn secondary" onClick={clearAll}>Show all products</button>}</div>}
        {shown < list.length && <div ref={more} className="center mt"><button className="btn secondary" onClick={() => setShown(shown + PAGE)}>Show more</button></div>}
      </main>

      {!wishPage && !RB_SKINS.has(skin) && (
        <section className="store-trust" aria-label="How buying works">
          <div className="store-trust-in">
            <div className="hero-perks">
              <div data-t="Checked items"><ShieldCheck size={20} /><span><b>Checked items</b>Clear photos of every piece</span></div>
              <div data-t="Safe delivery"><Truck size={20} /><span><b>Safe delivery</b>Packed with care</span></div>
              <div data-t="Pay after invoice"><BadgeCheck size={20} /><span><b>Pay after invoice</b>We confirm first, then you pay</span></div>
            </div>
          </div>
        </section>
      )}

      {RB_SKINS.has(skin) && homeView && (
        <section className="rb-corner" aria-label="Collector's corner">
          <div className="rb-sec-in">
            <Link to="/corner" className="rb-corner-card">
              <BookOpen size={26} />
              <span><b>Collector's Corner</b><small>How grades work, what makes a fancy number, caring for notes and coins, reading a banknote</small></span>
              <ChevronRight size={20} />
            </Link>
          </div>
        </section>
      )}

      <footer className="store-foot">
        <div className="store-foot-in">
          {heroShop ? (
            <>
              <div><b>{heroShop.name}</b>{heroShop.address && <div><MapPin size={13} /> {heroShop.address}</div>}</div>
              <div className="flex gap wrap">
                {heroShop.phone && <a href={`tel:${heroShop.phone}`}><Phone size={14} /> {heroShop.phone}</a>}
                {heroShop.whatsapp && <a href={`https://wa.me/${heroShop.whatsapp}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a>}
                {heroShop.email && <a href={`mailto:${heroShop.email}`}>{heroShop.email}</a>}
                {market && <Link to="/partner">Sell with us</Link>}
              </div>
            </>
          ) : (
            <>
              <div><b>{siteName}</b>{settings?.branding?.tagline && <div>{settings.branding.tagline}</div>}</div>
              <div className="flex gap wrap">
                {siteShop?.whatsapp && <a href={`https://wa.me/${siteShop.whatsapp}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp support</a>}
                {siteShop?.phone && <a href={`tel:${siteShop.phone}`}><Phone size={14} /> {siteShop.phone}</a>}
                <Link to="/partner"><Handshake size={14} /> Become a partner</Link><Link to="/account">My orders</Link>
              </div>
            </>
          )}
        </div>
        <div className="store-foot-links">
          <Link to="/help"><HelpCircle size={14} /> Help &amp; FAQ</Link>
          <Link to="/corner"><BookOpen size={14} /> Collector's Corner</Link>
          <Link to="/learn"><BookOpen size={14} /> Learn</Link>
          <Link to="/contact"><Mail size={14} /> Contact us</Link>
          {!isApp() && <Link to="/app"><Smartphone size={14} /> Android app</Link>}
          <Link to="/terms"><FileText size={14} /> Terms, shipping, returns &amp; privacy</Link>
          <Link to="/wishlist"><Heart size={14} /> Wishlist</Link>
        </div>
      </footer>

      {!productId && <FestivalOffer />}
      {cart.count > 0 && !productId && <CartFloat cart={cart} cur={cur} link={cartLink} />}

      {productId && <ProductView key={`${pShop}:${productId}`} slug={pShop} shop={shopBy.get(pShop) || (market ? null : raw.shop)} id={productId} items={list.some((x) => String(x.id) === String(productId) && x.shop === pShop) ? list : items}
        cart={cart} cartLink={cartLink} market={market}
        onClose={() => (loc.state?.fromStore ? nav(-1) : nav(market && focusShop === '' && !loc.state ? '/' : base, { replace: true }))} />}
    </div>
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
function BrandWord({ name }) {
  const m = /^(\d+)\s*([A-Za-z].*)$/.exec(String(name || '').trim());
  if (!m) return <span>{name}</span>;
  return <span className="brand-word" aria-label={name}><b>{m[1]}</b><i>{m[2].toUpperCase()}</i></span>;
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
        <div className="rb-rail-row">
          {list.map((i) => (
            <button key={wishKey(i)} type="button" className="rb-tile" onClick={() => onOpen(i)}>
              <span className="rb-tile-img">{i.photos.length ? <img src={photoUrl(i.shop, i.photos[0], 320)} alt="" loading="lazy" /> : <Package size={26} />}</span>
              <span className="rb-tile-name">{i.name}</span>
              <span className="rb-tile-price">{money(i.price, shopBy.get(i.shop)?.currency)}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

/** A small icon for a category, from its name (the category's own photo is used when it has one). */
function catIcon(name) {
  const n = String(name || '').toLowerCase();
  if (/coin|paisa|anna|rupee coin|mint/.test(n)) return Coins;
  if (/note|bank|currency|paper/.test(n)) return Banknote;
  if (/fancy|serial|number|786|holy/.test(n)) return Hash;
  if (/stamp|postal|cover/.test(n)) return Stamp;
  if (/medal|token|badge/.test(n)) return Medal;
  if (/foreign|world|international|country/.test(n)) return Globe2;
  if (/british|king|queen|royal|princely|mughal/.test(n)) return Crown;
  if (/silver|gold|jewel|gem|proof/.test(n)) return Gem;
  if (/set|lot|bundle|album|collection/.test(n)) return Layers;
  if (/republic|india|ancient|antique|histor/.test(n)) return Landmark;
  return Package;
}

function StoreHeader({ market, shop, base, count, cartLink, q, setQ, wa, wishCount = 0 }) {
  const { me, settings } = useApp();
  const account = !me?.user ? <Link to="/login" className="store-login" aria-label="Login"><UserRound size={17} /><span>Login</span></Link>
    : me.business ? <Link to="/" className="store-login" aria-label="Dashboard"><LayoutDashboard size={17} /><span>Dashboard</span></Link>
      : <Link to="/account" className="store-login" aria-label="My account"><User size={17} /><span>My account</span></Link>;
  return (
    <header className="store-top">
      <AppBar />
      <div className="store-util">
        <div className="store-util-in">
          <span className="store-util-msg">{market ? `Discover rare collectibles · Join the ${settings?.branding?.appName || ''} collector community` : settings?.branding?.tagline || ''}</span>
          <LookPicker />
        </div>
      </div>
      <div className="store-top-in">
        <Link to={base} className="store-brand" onClick={() => window.scrollTo(0, 0)}>
          {shop?.logo ? <img src={shop.logo} alt="" /> : <img src={`/brand/icon-192.png?v=${settings?.branding?.logoVersion || 0}`} alt="" />}
          <BrandWord name={market ? settings?.branding?.appName || '' : shop?.name} />
        </Link>
        {setQ && <div className="store-search desktop-only"><Search size={18} /><input type="search" value={q} onChange={(e) => { setQ(e.target.value); document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' }); }} placeholder="Search notes, coins, year, serial…" aria-label="Search products" /></div>}
        <nav className="store-nav">
          {market && !me?.business && <Link to="/partner" className="store-login sell hide-phone" title="Sell your notes & coins on this site" aria-label="Sell with us"><Handshake size={17} /><span className="sell-long">Sell with us</span><span className="sell-short">Sell</span></Link>}
          {account}
          {wa && <a className="store-wa" href={`https://wa.me/${wa}?text=${encodeURIComponent('Namaste, I saw your website.')}`} target="_blank" rel="noreferrer" title="Chat with us on WhatsApp" aria-label="Chat with us on WhatsApp"><WhatsAppIcon /></a>}
          <Link to="/wishlist" className="store-cart store-wish" aria-label={`Wishlist, ${wishCount} item(s)`} title="Wishlist"><Heart size={20} />{wishCount > 0 && <span className="cart-count">{wishCount}</span>}</Link>
          <Link to={cartLink} className="store-cart" aria-label={`Cart, ${count} item(s)`}><ShoppingCart size={21} />{count > 0 && <span className="cart-count">{count}</span>}</Link>
        </nav>
      </div>
    </header>
  );
}

function ProductCard({ i, shop, showShop, cart, onOpen, onShop }) {
  const toast = useToast();
  const meta = [i.country, i.denomination, i.year_series, i.grade].filter(Boolean).join(' · ');
  return (
    <article className={'p-card' + (i.inStock ? '' : ' soldout')}>
      <button type="button" className="p-img" onClick={() => onOpen(i)} aria-label={`Open ${i.name}`}>
        {i.photos.length ? (
          <>
            <img src={photoUrl(i.shop, i.photos[0])} srcSet={cardSrcSet(i.shop, i.photos[0])} sizes={CARD_SIZES} alt={`${i.name} – front`} loading="lazy" decoding="async" />
            {i.photos[1] && <img className="alt" src={photoUrl(i.shop, i.photos[1])} srcSet={cardSrcSet(i.shop, i.photos[1])} sizes={CARD_SIZES} alt="" loading="lazy" decoding="async" />}
          </>
        ) : <Package size={42} />}
        {!i.inStock && <span className="p-tag red">Sold out</span>}
        {i.inStock && i.off > 0 && <span className="p-tag off">{i.off}% OFF</span>}
        {i.fancy_type && i.inStock && <span className="p-tag gold">{i.fancy_type}</span>}
        {i.photos.length > 1 && <span className="p-count">{i.photos.length === 2 ? 'Front & back' : `${i.photos.length} photos`}</span>}
      </button>
      <WishButton i={i} />
      <div className="p-body">
        {showShop && <button type="button" className="p-shop" onClick={() => onShop(i.shop)} title={`More from ${shop.name}`}><ShopLogo shop={shop} size={20} /><span>{shop.name}</span></button>}
        {i.category && <span className="p-cat">{i.subcategory ? `${i.category} › ${i.subcategory}` : i.category}</span>}
        <a className="p-name" href={productHref(i.shop, i.id, i.name)} onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); onOpen(i); }}>{i.name}</a>
        {meta && <span className="p-meta">{meta}</span>}
        {labelsFor(i).length > 0 && <span className="p-labels">{labelsFor(i).map(([k, t]) => <em key={k} className={'p-label ' + k}>{t}</em>)}</span>}
        <div className="p-foot">
          <Price i={i} cur={shop.currency} />
          {i.inStock && <button className="p-add" aria-label={`Add ${i.name} to cart`} onClick={() => { cart.add(i); toast('Added to cart', 'ok'); }}><ShoppingCart size={16} /><span>Add</span></button>}
        </div>
      </div>
    </article>
  );
}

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
  useEffect(() => { addRecent(`${slug}:${id}`); }, [slug, id]);
  const shop = { currency: '₹', name: '', ...(shop0 || {}), ...(d.data?.shop || {}) };
  const i = d.data?.item ? { ...d.data.item, shop: slug } : fromList;
  const [qty, setQty] = useState(1);
  const [zoom, setZoom] = useState(null);
  const touch = useRef(null);
  const box = useRef(null);
  useScrollLock(true);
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
        <div className="pv pv-small" onClick={(e) => e.stopPropagation()}>
          {d.error ? <div className="pad center"><Package size={40} className="t-muted" /><p><b>{d.error.message}</b></p><button className="btn" onClick={onClose}>See all products</button></div> : <Spinner />}
        </div>
      </div>
    );
  }
  const url = location.origin + productHref(slug, i.id, i.name);
  const specs = SPECS.map(([k, f]) => [k, i[f]]).filter(([, x]) => x);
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
  const add = () => { cart.add(i, qty); toast(inCart ? 'Cart updated' : 'Added to cart', 'ok'); };
  const buy = () => { if (!inCart) cart.add(i, qty); nav(`/shop/${slug}/cart`); };

  return (
    <div className="pv-backdrop" onClick={onClose}>
      {prev && <button className="pv-arrow left desktop-only" onClick={(e) => { e.stopPropagation(); go(prev); }} aria-label="Previous product"><ChevronLeft size={28} /></button>}
      {next && <button className="pv-arrow right desktop-only" onClick={(e) => { e.stopPropagation(); go(next); }} aria-label="Next product"><ChevronRight size={28} /></button>}
      <div className="pv" role="dialog" aria-modal="true" aria-label={i.name} onClick={(e) => e.stopPropagation()} ref={box}>
        <div className="pv-top">
          <button className="pv-icon" onClick={onClose} aria-label="Back to all products"><ArrowLeft size={21} /></button>
          <span className="pv-top-title">{shop.name}</span>
          <button className="pv-icon" onClick={shareIt} aria-label="Share"><Share2 size={19} /></button>
          <Link className="pv-icon cart" to={cartLink} aria-label="Cart"><ShoppingCart size={20} />{cart.count > 0 && <span className="cart-count">{cart.count}</span>}</Link>
          <button className="pv-icon desktop-only" onClick={onClose} aria-label="Close"><X size={22} /></button>
        </div>
        <div className="pv-body">
          <div className="pv-media"><PhotoBoard slug={slug} photos={i.photos} name={[i.name, i.country, i.year_series].filter((x, n) => n === 0 || (x && !String(i.name).toLowerCase().includes(String(x).toLowerCase()))).join(', ')} onZoom={setZoom} /></div>
          <div className="pv-info" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            <div className="pv-crumbs">{[i.category, i.subcategory, i.code].filter(Boolean).join(' · ')}</div>
            <h1 className="pv-name">{i.name}</h1>
            {market && shop.name && (shop.platform
              ? <div className="pv-seller"><ShopLogo shop={shop} size={26} /><span>Sold by <b>{location.host}</b></span></div>
              : <Link className="pv-seller" to={`/shop/${slug}`} replace><ShopLogo shop={shop} size={26} /><span>Listed on <b>{location.host}</b> · Sold by <b>{shop.name}</b></span><ChevronRight size={16} /></Link>)}
            <div className="pv-price-row">
              <Price i={i} cur={shop.currency} big />
              {i.inStock ? <span className="pv-stock in"><Check size={14} /> In stock{i.stock > 1 ? ` · ${i.stock} available` : ''}</span> : <span className="pv-stock out">Sold out</span>}
            </div>
            {labelsFor(i).length > 0 && <div className="p-labels pv-labels">{labelsFor(i).map(([k, t]) => <em key={k} className={'p-label ' + k}>{t}</em>)}</div>}
            {specs.length > 0 && <dl className="pv-specs">{specs.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl>}
            {i.description && <p className="pv-desc">{i.description}</p>}
            {i.inStock && (
              <div className="pv-buy">
                {i.stock > 1 && (
                  <div className="qty-box"><button onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Less"><Minus size={16} /></button><b>{qty}</b><button onClick={() => setQty(Math.min(i.stock, qty + 1))} aria-label="More"><Plus size={16} /></button></div>
                )}
                <button className="btn secondary grow" onClick={add}><ShoppingCart size={18} />Add to cart</button>
                <button className="btn grow" onClick={buy}>Buy now</button>
              </div>
            )}
            <div className="pv-links">
              {shop.whatsapp && <a className="btn wa small" href={`https://wa.me/${shop.whatsapp}?text=${encodeURIComponent(`Namaste, I am interested in ${i.name} (${i.code})\n${url}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} />Ask on WhatsApp</a>}
              <WishButton i={i} className="btn ghost small pv-wish" size={16} label />
              <button className="btn ghost small" onClick={shareIt}><Share2 size={16} />Share</button>
              <button className="btn ghost small" onClick={async () => { await copyText(url); toast('Link copied', 'ok'); }}><Copy size={16} />Copy link</button>
            </div>
            <div className="pv-trust"><ShieldCheck size={16} /> Order now — {shop.name} confirms it and sends the invoice. You pay after that.</div>
            {(prev || next) && (
              <div className="pv-step">
                {prev ? <button onClick={() => go(prev)}><ChevronLeft size={16} />Previous</button> : <span />}
                <span className="tiny t-muted">{pos + 1} of {items.length}</span>
                {next ? <button onClick={() => go(next)}>Next<ChevronRight size={16} /></button> : <span />}
              </div>
            )}
          </div>
        </div>
        {similar.length > 0 && (
          <div className="pv-similar">
            <div className="pv-similar-head"><h2>You may also like</h2><button className="btn ghost small" onClick={onClose}>See all</button></div>
            <div className="pv-similar-row">
              {similar.map((x) => (
                <button key={x.id} className="sim-card" onClick={() => go(x)}>
                  <span className="img">{x.photos.length ? <img src={photoUrl(x.shop, x.photos[0])} alt="" loading="lazy" /> : <Package size={28} />}</span>
                  <span className="tiny bold clamp2">{x.name}</span>
                  <b className="small">{money(x.price, shop.currency)}{x.off ? <em className="off sm">{x.off}%</em> : null}</b>
                </button>
              ))}
            </div>
          </div>
        )}
        {i.inStock && (
          <div className="pv-buybar mobile-only">
            <div><div className="tiny t-muted">Price</div><b>{money(i.price * qty, shop.currency)}</b></div>
            <button className="btn secondary" onClick={add}><ShoppingCart size={18} /></button>
            <button className="btn" onClick={buy}>Buy now</button>
          </div>
        )}
      </div>
      {zoom !== null && <Lightbox slug={slug} photos={i.photos} at={zoom} name={i.name} onClose={() => setZoom(null)} />}
    </div>
  );
}

/** Every photo shown whole. One or two photos (front and back of a note) are shown together; more get a main photo and all thumbnails. */
/** One photo at a time, always shown whole (never cut, no page scroll needed); swipe / arrows / dots / thumbnails for the next one. */
function PhotoBoard({ slug, photos, name, onZoom }) {
  const [at, setAt] = useState(0);
  const track = useRef(null);
  const n = photos.length;
  useEffect(() => { setAt(0); if (track.current) track.current.scrollLeft = 0; }, [photos.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!n) return <div className="pb-empty"><Package size={64} /><span className="small">No photo yet</span></div>;
  const go = (k) => {
    const t = track.current; const to = (k + n) % n;
    if (t) t.scrollTo({ left: to * t.clientWidth, behavior: 'smooth' });
    setAt(to);
  };
  const onScroll = () => { const t = track.current; if (t && t.clientWidth) { const k = Math.round(t.scrollLeft / t.clientWidth); if (k !== at) setAt(k); } };
  const label = (k) => (k === 0 ? 'front' : k === 1 ? 'back' : `photo ${k + 1}`);
  return (
    <div className="pb-slider-wrap">
      <div className="pb-slider" ref={track} onScroll={onScroll} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
        {photos.map((p, k) => (
          <button key={p} className="pb-slide" onClick={() => onZoom(k)} aria-label={`Zoom ${label(k)}`}>
            <img src={photoUrl(slug, p, 1080)} srcSet={`${photoUrl(slug, p, 1080)} 1080w, ${photoUrl(slug, p, 1600)} 1600w`} sizes="(max-width: 900px) 92vw, 55vw"
              alt={`${name} – ${label(k)}`} loading={k ? 'lazy' : 'eager'} fetchpriority={k ? 'low' : 'high'} decoding="async" draggable={false} />
          </button>
        ))}
      </div>
      <span className="pb-zoom"><ZoomIn size={15} />{n > 1 ? ` ${at + 1}/${n}` : ''}</span>
      {n === 2 && (
        <div className="pb-side-seg" role="group" aria-label="Side">
          <button className={at === 0 ? 'on' : ''} aria-pressed={at === 0} onClick={() => go(0)}>Front</button>
          <button className={at === 1 ? 'on' : ''} aria-pressed={at === 1} onClick={() => go(1)}>Back</button>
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
                <img src={photoUrl(slug, p)} alt="" />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Lightbox({ slug, photos, at, name, onClose }) {
  const [k, setK] = useState(at);
  const [big, setBig] = useState(null); // zoomed in: where it was tapped (0–1)
  const pane = useRef(null);
  const touch = useRef(null);
  const n = photos.length;
  const [hi, setHi] = useState(false); // the photo as uploaded has arrived (full detail for zoom)
  useEffect(() => { setBig(null); setHi(false); }, [k]);
  useEffect(() => {
    if (!big || hi) return undefined;
    const im = new Image(); let on = true;
    im.onload = () => { if (on) setHi(true); };
    im.src = photoUrl(slug, photos[k], true);
    return () => { on = false; };
  }, [big, hi, k]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = pane.current;
    if (!big || !el) return;
    requestAnimationFrame(() => { el.scrollLeft = big.x * el.scrollWidth - el.clientWidth / 2; el.scrollTop = big.y * el.scrollHeight - el.clientHeight / 2; });
  }, [big]);
  useEffect(() => {
    const on = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'ArrowRight') setK((x) => (x + 1) % n);
      if (e.key === 'ArrowLeft') setK((x) => (x - 1 + n) % n);
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [n, onClose]);
  return (
    <div className="lightbox" onClick={(e) => { e.stopPropagation(); onClose(); }}
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => { if (big) return; const dx = e.changedTouches[0].clientX - (touch.current ?? 0); if (Math.abs(dx) > 60 && n > 1) setK((x) => (x + (dx < 0 ? 1 : -1) + n) % n); }}>
      {big ? (
        <div className="lb-pane" ref={pane} onClick={(e) => { e.stopPropagation(); setBig(null); }}>
          <img className="lb-big" src={photoUrl(slug, photos[k], hi ? true : 1600)} decoding="async" alt={`${name} – photo ${k + 1}, zoomed in`} draggable={false} />
        </div>
      ) : (
        <img src={photoUrl(slug, photos[k], 1600)} alt={`${name} – photo ${k + 1}`} title="Tap to zoom in"
          onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setBig({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }); }} />
      )}
      <span className="lb-hint">{big ? (hi ? 'Full detail · tap to zoom out' : 'Loading full detail…') : 'Tap the photo to zoom in'}</span>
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
