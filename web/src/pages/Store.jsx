import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Package, ShoppingCart, Plus, Minus, MessageCircle, Phone, MapPin, Share2, Search, Check, X, ChevronLeft, ChevronRight,
  ZoomIn, LogIn, User, LayoutDashboard, Copy, ShieldCheck, Truck, BadgeCheck, SlidersHorizontal, ArrowLeft
} from 'lucide-react';
import { get } from '../api';
import { useApp } from '../store';
import { Spinner, useLoad, useToast } from '../ui';
import { share, isApp, copyText } from '../native';
import { useCart, money, photoUrl, Closed } from './Shop';

/* ======================================================================
   Online storefront: the website's home page and every shop / product link.
   A product link opens the product over the store, with every photo shown
   whole (nothing cropped, no swiping needed).
   ====================================================================== */

const SPECS = [['Code', 'code'], ['Category', 'category'], ['Type', 'subcategory'], ['Country', 'country'], ['Denomination', 'denomination'], ['Year / series', 'year_series'],
  ['Governor', 'governor'], ['Serial no.', 'serial_no'], ['Fancy number', 'fancy_type'], ['Grade', 'grade']];
const PAGE = 40;

function useScrollLock(on) {
  useEffect(() => {
    if (!on) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [on]);
}

/** "/" — the home shop chosen by the admin (or the first open shop). */
export function StoreHome({ fallback }) {
  const h = useLoad(() => get('/shop'), []);
  if (h.loading && !h.data) return <div className="boot"><Spinner /></div>;
  if (!h.data || !h.data.slug) return fallback;
  return <Storefront slug={h.data.slug} home />;
}

export function Storefront({ slug, productId, home }) {
  const nav = useNavigate();
  const loc = useLocation();
  const { me } = useApp();
  const cart = useCart(slug);
  const d = useLoad(() => get(`/shop/${slug}`), [slug]);
  const homeSlug = useLoad(() => (home ? Promise.resolve({ slug }) : get('/shop')), [slug, home]);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [sort, setSort] = useState('new');
  const [inStock, setInStock] = useState(false);
  const [sub, setSub] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [picked, setPicked] = useState(() => new Map());
  const more = useRef(null);
  const base = homeSlug.data?.slug === slug && !me?.business ? '/' : `/shop/${slug}`;

  const items = d.data?.items || [];
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const out = items.filter((i) => (!cat || i.category === cat) && (!sub || i.subcategory === sub) && (!inStock || i.inStock)
      && (!t || [i.name, i.code, i.country, i.denomination, i.year_series, i.grade, i.serial_no, i.fancy_type, i.governor].join(' ').toLowerCase().includes(t)));
    if (sort === 'low') out.sort((a, b) => a.price - b.price);
    if (sort === 'high') out.sort((a, b) => b.price - a.price);
    return out;
  }, [items, q, cat, sub, sort, inStock]);
  useEffect(() => { setShown(PAGE); }, [q, cat, sub, sort, inStock]);
  useEffect(() => {
    const el = more.current;
    if (!el || shown >= list.length) return undefined;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) setShown((n) => n + PAGE); }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [shown, list.length]);
  useEffect(() => { if (d.data && !productId) document.title = d.data.shop.name; }, [d.data, productId]);

  if (d.error && !d.data) return <Closed error={d.error} />;
  if (!d.data) return <div className="boot"><Spinner /></div>;
  const { shop } = d.data;
  const open = (i) => nav(`/shop/${slug}/p/${i.id}`, { state: { fromStore: true } });
  const toggle = (i) => setPicked((m) => { const n = new Map(m); if (n.has(i.id)) n.delete(i.id); else n.set(i.id, i); return n; });
  const cats = d.data.categories;

  return (
    <div className="store">
      <StoreHeader shop={shop} slug={slug} base={base} count={cart.count} q={q} setQ={setQ} />
      <section className="store-hero">
        <div className="store-hero-in">
          <div className="hero-text">
            <span className="hero-kicker"><BadgeCheck size={15} /> Genuine notes &amp; coins</span>
            <h1>{shop.name}</h1>
            {shop.note && <p>{shop.note}</p>}
            <div className="hero-actions">
              <a href="#products" className="btn hero-btn">Shop now · {items.length} products</a>
              {shop.whatsapp && <a className="btn wa" href={`https://wa.me/${shop.whatsapp}?text=${encodeURIComponent('Namaste, I saw your website.')}`} target="_blank" rel="noreferrer"><MessageCircle size={17} />WhatsApp</a>}
              {shop.phone && <a className="btn hero-ghost" href={`tel:${shop.phone}`}><Phone size={17} />Call</a>}
            </div>
          </div>
          <div className="hero-perks">
            <div data-t="Checked items"><ShieldCheck size={20} /><span><b>Checked items</b>Clear photos of every piece</span></div>
            <div data-t="Safe delivery"><Truck size={20} /><span><b>Safe delivery</b>Packed with care</span></div>
            <div data-t="Pay after invoice"><BadgeCheck size={20} /><span><b>Pay after invoice</b>We confirm first, then you pay</span></div>
          </div>
        </div>
      </section>

      <div className="store-tools" id="products">
        <div className="store-tools-in">
          <div className="store-search mobile-only"><Search size={18} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes, coins, year, serial…" aria-label="Search products" /></div>
          <div className="cat-row">
            {[''].concat(cats).map((c) => <button key={c || 'all'} className={'cat-chip' + (cat === c ? ' on' : '')} onClick={() => { setCat(c); setSub(''); }}>{c || 'All'}</button>)}
          </div>
          {cat && (d.data.subcategories?.[cat] || []).length > 0 && (
            <div className="cat-row sub-row">
              {[''].concat(d.data.subcategories[cat]).map((c) => <button key={c || 'all'} className={'cat-chip sm' + (sub === c ? ' on' : '')} onClick={() => setSub(c)}>{c || `All ${cat}`}</button>)}
            </div>
          )}
          <div className="tool-row">
            <span className="small t-muted">{list.length} product{list.length === 1 ? '' : 's'}</span>
            <label className="stock-toggle"><input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} /> In stock only</label>
            <label className="sort-box"><SlidersHorizontal size={15} /><select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
              <option value="new">Newest</option><option value="low">Price: low → high</option><option value="high">Price: high → low</option>
            </select></label>
          </div>
        </div>
      </div>

      <main className="store-main">
        {list.length ? (
          <div className="store-grid">
            {list.slice(0, shown).map((i) => <ProductCard key={i.id} i={i} slug={slug} shop={shop} cart={cart} picked={picked.has(i.id)} onPick={toggle} onOpen={open} />)}
          </div>
        ) : <div className="store-empty"><Package size={40} /><p>No products found.</p>{(q || cat || inStock) && <button className="btn secondary" onClick={() => { setQ(''); setCat(''); setInStock(false); }}>Show all products</button>}</div>}
        {shown < list.length && <div ref={more} className="center mt"><button className="btn secondary" onClick={() => setShown(shown + PAGE)}>Show more</button></div>}
      </main>

      <footer className="store-foot">
        <div className="store-foot-in">
          <div><b>{shop.name}</b>{shop.address && <div><MapPin size={13} /> {shop.address}</div>}</div>
          <div className="flex gap wrap">
            {shop.phone && <a href={`tel:${shop.phone}`}><Phone size={14} /> {shop.phone}</a>}
            {shop.whatsapp && <a href={`https://wa.me/${shop.whatsapp}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a>}
            {shop.email && <a href={`mailto:${shop.email}`}>{shop.email}</a>}
          </div>
        </div>
      </footer>

      {picked.size > 0 ? <PickBar slug={slug} shop={shop} cart={cart} picked={picked} clear={() => setPicked(new Map())} />
        : cart.count > 0 && !productId && <CartFloat slug={slug} shop={shop} cart={cart} />}

      {productId && <ProductView key={productId} slug={slug} shop={shop} id={productId} items={items} cart={cart} base={base}
        onClose={() => (loc.state?.fromStore ? nav(-1) : nav(base, { replace: true }))} />}
    </div>
  );
}

function StoreHeader({ shop, slug, base, count, q, setQ }) {
  const { me, settings } = useApp();
  const account = !me?.user ? <Link to="/login" className="store-login"><LogIn size={17} /><span>Login</span></Link>
    : me.business ? <Link to="/" className="store-login"><LayoutDashboard size={17} /><span>Dashboard</span></Link>
      : <Link to="/account" className="store-login"><User size={17} /><span>My account</span></Link>;
  return (
    <header className="store-top">
      <div className="store-top-in">
        <Link to={base} className="store-brand" onClick={() => window.scrollTo(0, 0)}>
          <img src={`/brand/icon-192.png?v=${settings?.branding?.logoVersion || 0}`} alt="" />
          <span>{shop.name}</span>
        </Link>
        {setQ && <div className="store-search desktop-only"><Search size={18} /><input type="search" value={q} onChange={(e) => { setQ(e.target.value); document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' }); }} placeholder="Search notes, coins, year, serial…" aria-label="Search products" /></div>}
        <nav className="store-nav">
          {account}
          <Link to={`/shop/${slug}/cart`} className="store-cart" aria-label={`Cart, ${count} item(s)`}><ShoppingCart size={21} />{count > 0 && <span className="cart-count">{count}</span>}</Link>
        </nav>
      </div>
    </header>
  );
}

function ProductCard({ i, slug, shop, cart, picked, onPick, onOpen }) {
  const toast = useToast();
  const meta = [i.grade, i.year_series].filter(Boolean).join(' · ');
  return (
    <article className={'p-card' + (picked ? ' picked' : '') + (i.inStock ? '' : ' soldout')}>
      <button type="button" className="p-img" onClick={() => onOpen(i)} aria-label={`Open ${i.name}`}>
        {i.photos.length ? (
          <>
            <img src={photoUrl(slug, i.photos[0])} alt={i.name} loading="lazy" />
            {i.photos[1] && <img className="alt" src={photoUrl(slug, i.photos[1])} alt="" loading="lazy" />}
          </>
        ) : <Package size={42} />}
        {!i.inStock && <span className="p-tag red">Sold out</span>}
        {i.fancy_type && i.inStock && <span className="p-tag gold">{i.fancy_type}</span>}
        {i.photos.length > 1 && <span className="p-count">{i.photos.length} photos</span>}
      </button>
      {i.inStock && (
        <button type="button" className={'pick' + (picked ? ' on' : '')} aria-pressed={picked} aria-label={`${picked ? 'Unselect' : 'Select'} ${i.name}`} onClick={() => onPick(i)}>
          {picked ? <Check size={16} strokeWidth={3} /> : <Plus size={16} />}
        </button>
      )}
      <div className="p-body">
        {i.category && <span className="p-cat">{i.subcategory ? `${i.category} › ${i.subcategory}` : i.category}</span>}
        <button type="button" className="p-name" onClick={() => onOpen(i)}>{i.name}</button>
        {meta && <span className="p-meta">{meta}</span>}
        <div className="p-foot">
          <b className="p-price">{money(i.price, shop.currency)}</b>
          {i.inStock && <button className="p-add" aria-label={`Add ${i.name} to cart`} onClick={() => { cart.add(i); toast('Added to cart', 'ok'); }}><ShoppingCart size={16} /><span>Add</span></button>}
        </div>
      </div>
    </article>
  );
}

function PickBar({ slug, shop, cart, picked, clear }) {
  const nav = useNavigate();
  const toast = useToast();
  const list = [...picked.values()];
  const addAll = () => { for (const i of list) if (!cart.cart.find((l) => l.id === i.id)) cart.add(i); clear(); };
  return (
    <div className="store-bar pick-bar">
      <div className="store-bar-in">
        <div className="grow"><b>{list.length} selected</b><div className="small">{money(list.reduce((s, i) => s + i.price, 0), shop.currency)}</div></div>
        <button className="btn ghost small" onClick={clear} aria-label="Clear selection"><X size={16} /></button>
        <button className="btn secondary" onClick={() => { addAll(); toast(`${list.length} added to cart`, 'ok'); }}><ShoppingCart size={17} />Add</button>
        <button className="btn" onClick={() => { addAll(); nav(`/shop/${slug}/cart`); }}>Buy all</button>
      </div>
    </div>
  );
}
function CartFloat({ slug, shop, cart }) {
  return (
    <Link to={`/shop/${slug}/cart`} className="cart-float">
      <ShoppingCart size={19} /><span><b>{cart.count}</b> in cart · {money(cart.cart.reduce((s, l) => s + l.qty * l.price, 0), shop.currency)}</span><ChevronRight size={18} />
    </Link>
  );
}

/* ---------------- product view (over the store) ---------------- */
function ProductView({ slug, shop, id, items, cart, base, onClose }) {
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const fromList = items.find((x) => String(x.id) === String(id));
  const d = useLoad(() => get(`/shop/${slug}/items/${id}`), [slug, id]);
  const i = d.data?.item || fromList;
  const [qty, setQty] = useState(1);
  const [zoom, setZoom] = useState(null);
  const touch = useRef(null);
  const box = useRef(null);
  useScrollLock(true);
  useEffect(() => { if (box.current) box.current.scrollTop = 0; }, [id]);
  useEffect(() => { if (i) document.title = `${i.name} – ${shop.name}`; }, [i, shop.name]);
  const pos = items.findIndex((x) => String(x.id) === String(id));
  const prev = pos > 0 ? items[pos - 1] : null;
  const next = pos >= 0 && pos < items.length - 1 ? items[pos + 1] : null;
  const go = (x) => x && nav(`/shop/${slug}/p/${x.id}`, { replace: true, state: loc.state });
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
  const url = `${location.origin}/shop/${slug}/p/${i.id}`;
  const specs = SPECS.map(([k, f]) => [k, i[f]]).filter(([, x]) => x);
  const inCart = cart.cart.find((l) => l.id === i.id);
  const similar = items.filter((x) => x.id !== i.id && x.inStock && (x.category === i.category || !i.category)).slice(0, 8);
  async function shareIt() {
    const text = `${i.name} – ${money(i.price, shop.currency)}`;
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
          <Link className="pv-icon cart" to={`/shop/${slug}/cart`} aria-label="Cart"><ShoppingCart size={20} />{cart.count > 0 && <span className="cart-count">{cart.count}</span>}</Link>
          <button className="pv-icon desktop-only" onClick={onClose} aria-label="Close"><X size={22} /></button>
        </div>
        <div className="pv-body">
          <div className="pv-media"><PhotoBoard slug={slug} photos={i.photos} name={i.name} onZoom={setZoom} /></div>
          <div className="pv-info" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            <div className="pv-crumbs">{[i.category, i.subcategory, i.code].filter(Boolean).join(' · ')}</div>
            <h1 className="pv-name">{i.name}</h1>
            <div className="pv-price-row">
              <span className="pv-price">{money(i.price, shop.currency)}</span>
              {i.inStock ? <span className="pv-stock in"><Check size={14} /> In stock{i.stock > 1 ? ` · ${i.stock} available` : ''}</span> : <span className="pv-stock out">Sold out</span>}
            </div>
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
                  <span className="img">{x.photos.length ? <img src={photoUrl(slug, x.photos[0])} alt="" loading="lazy" /> : <Package size={28} />}</span>
                  <span className="tiny bold clamp2">{x.name}</span>
                  <b className="small">{money(x.price, shop.currency)}</b>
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
  const label = (k) => (n === 2 ? (k ? 'back' : 'front') : `photo ${k + 1}`);
  return (
    <div className="pb-slider-wrap">
      <div className="pb-slider" ref={track} onScroll={onScroll} onTouchStart={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
        {photos.map((p, k) => (
          <button key={p} className="pb-slide" onClick={() => onZoom(k)} aria-label={`Zoom ${label(k)}`}>
            <img src={photoUrl(slug, p, true)} alt={`${name} – ${label(k)}`} loading={k ? 'lazy' : 'eager'} draggable={false} />
          </button>
        ))}
      </div>
      <span className="pb-zoom"><ZoomIn size={15} />{n > 1 ? ` ${at + 1}/${n}` : ''}</span>
      {n === 2 && <span className="pb-side">{at ? 'Back' : 'Front'}</span>}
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
  const touch = useRef(null);
  const n = photos.length;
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
      onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - (touch.current ?? 0); if (Math.abs(dx) > 60 && n > 1) setK((x) => (x + (dx < 0 ? 1 : -1) + n) % n); }}>
      <img src={photoUrl(slug, photos[k], true)} alt={`${name} – photo ${k + 1}`} onClick={(e) => e.stopPropagation()} />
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
