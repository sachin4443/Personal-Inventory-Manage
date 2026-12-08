import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Package, ShoppingCart, Plus, Minus, Trash2, MessageCircle, Phone, MapPin, Share2, ArrowLeft, Search, CheckCircle2, FileText, IndianRupee, Store, LogOut, User, Check, X, ChevronLeft, ChevronRight, Clock, KeyRound, Download, Truck } from 'lucide-react';
import { get, post, getBlob } from '../api';
import { useApp } from '../store';
import { Spinner, Btn, Input, OtpInput, useToast, ErrorBox, useLoad } from '../ui';
import { share, saveFile, viewPdf, isApp } from '../native';
import { PinSheet } from './Settings';

/* ---------------- cart (kept on this phone / browser, per shop) ---------------- */
const cartKey = (slug) => `sh_cart_${slug}`;
function readCart(slug) { try { return JSON.parse(localStorage.getItem(cartKey(slug)) || '[]'); } catch (e) { return []; } }
function useCart(slug) {
  const [cart, setCart] = useState(() => readCart(slug));
  useEffect(() => {
    const on = (e) => { if (e.key === cartKey(slug)) setCart(readCart(slug)); };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, [slug]);
  const save = (c) => { setCart(c); try { localStorage.setItem(cartKey(slug), JSON.stringify(c)); } catch (e) { /* ignore */ } };
  return {
    cart,
    count: cart.reduce((s, l) => s + l.qty, 0),
    add(item, qty = 1) {
      const c = [...cart]; const ex = c.find((l) => l.id === item.id);
      const max = Math.max(1, Math.floor(item.stock || 1));
      if (ex) ex.qty = Math.min(max, ex.qty + qty); else c.push({ id: item.id, qty: Math.min(max, qty), name: item.name, price: item.price, photo: item.photos?.[0] || null, code: item.code, stock: item.stock });
      save(c);
    },
    setQty(id, qty) { save(cart.map((l) => (l.id === id ? { ...l, qty: Math.max(1, Math.min(Math.floor(l.stock || qty), qty)) } : l))); },
    remove(id) { save(cart.filter((l) => l.id !== id)); },
    clear() { save([]); },
    replace: save
  };
}

const money = (n, cur = '₹') => cur + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const photoUrl = (slug, id, full) => `/api/shop/${slug}/photo/${id}${full ? '?full=1' : ''}`;

function ShopHeader({ shop, slug, count, back }) {
  const { settings } = useApp();
  return (
    <header className="shop-top">
      {back ? <Link to={back} className="icon-btn light" aria-label="Back"><ArrowLeft size={20} /></Link>
        : <img src={`/brand/icon-192.png?v=${settings?.branding?.logoVersion || 0}`} alt="" className="shop-logo" />}
      <Link to={`/shop/${slug}`} className="shop-name">{shop?.name || ''}</Link>
      <Link to={`/shop/${slug}/cart`} className="icon-btn light cart-btn" aria-label={`Cart, ${count} item(s)`}><ShoppingCart size={21} />{count > 0 && <span className="badge-dot">{count}</span>}</Link>
    </header>
  );
}

function Closed({ error }) {
  return <div className="auth"><div className="auth-card center"><img className="auth-logo" src="/brand/logo.png" alt="" /><div className="card"><Store size={28} /><p><b>{error?.message || 'This shop is not available.'}</b></p></div></div></div>;
}

/* ---------------- product cards with multi-select ---------------- */
function ProductGrid({ items, slug, shop, cart, selected, onToggle }) {
  const toast = useToast();
  return (
    <div className="pub-grid">
      {items.map((i) => {
        const on = selected.has(i.id);
        return (
          <div key={i.id} className={'pub-card shop-card' + (on ? ' picked' : '') + (i.inStock ? '' : ' soldout')}>
            <Link to={`/shop/${slug}/p/${i.id}`} className="img">
              {i.photos.length ? <img src={photoUrl(slug, i.photos[0])} alt={i.name} loading="lazy" /> : <Package size={40} />}
              {i.photos.length > 1 && <span className="photo-count">{i.photos.length} photos</span>}
              {!i.inStock && <span className="sold-tag">Sold out</span>}
            </Link>
            {i.inStock && (
              <button type="button" className={'pick' + (on ? ' on' : '')} aria-pressed={on} aria-label={`${on ? 'Unselect' : 'Select'} ${i.name}`} onClick={() => onToggle(i)}>
                {on ? <Check size={16} strokeWidth={3} /> : <Plus size={16} />}
              </button>
            )}
            <div className="body">
              <Link to={`/shop/${slug}/p/${i.id}`} className="small bold name" style={{ color: 'var(--text)' }}>{i.name}</Link>
              <span className="tiny t-muted">{[i.grade, i.year_series].filter(Boolean).join(' · ') || i.category || ''}</span>
              <div className="flex" style={{ alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' }}>
                <b style={{ color: 'var(--primary)' }}>{money(i.price, shop.currency)}</b>
                {i.inStock && <button className="btn small ghost cart-mini" aria-label={`Add ${i.name} to cart`} onClick={() => { cart.add(i); toast('Added to cart', 'ok'); }}><ShoppingCart size={15} /></button>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Bottom bar: the selected products (add all to the cart / buy), or the cart. */
function SelectBar({ slug, shop, cart, picked, clear, extra }) {
  const nav = useNavigate();
  const toast = useToast();
  const list = [...picked.values()];
  const total = list.reduce((s, i) => s + i.price, 0);
  const addAll = () => { for (const i of list) if (!cart.cart.find((l) => l.id === i.id)) cart.add(i); clear(); };
  return (
    <div className="shop-cartbar select-bar">
      <div className="grow"><b>{list.length} selected</b><div className="small">{money(total, shop.currency)}{extra ? ' ' + extra : ''}</div></div>
      <button className="btn ghost small" onClick={clear} aria-label="Clear selection"><X size={16} /></button>
      <button className="btn secondary" onClick={() => { addAll(); toast(`${list.length} added to cart`, 'ok'); }}><ShoppingCart size={17} />Add</button>
      <button className="btn" onClick={() => { addAll(); nav(`/shop/${slug}/cart`); }}>Buy all</button>
    </div>
  );
}
function CartBar({ slug, shop, cart }) {
  const nav = useNavigate();
  if (!cart.count) return null;
  return (
    <div className="shop-cartbar">
      <div className="grow"><b>{cart.count} item(s) in cart</b><div className="small">{money(cart.cart.reduce((s, l) => s + l.qty * l.price, 0), shop.currency)}</div></div>
      <button className="btn" onClick={() => nav(`/shop/${slug}/cart`)}><ShoppingCart size={18} />View cart</button>
    </div>
  );
}
function usePicked() {
  const [picked, setPicked] = useState(() => new Map());
  return {
    picked,
    has: (id) => picked.has(id),
    toggle: (i) => setPicked((m) => { const n = new Map(m); if (n.has(i.id)) n.delete(i.id); else n.set(i.id, i); return n; }),
    clear: () => setPicked(new Map())
  };
}
function filterItems(items, q, cat) {
  const t = q.trim().toLowerCase();
  return items.filter((i) => (!cat || i.category === cat) && (!t || [i.name, i.code, i.country, i.denomination, i.year_series, i.grade, i.serial_no].join(' ').toLowerCase().includes(t)));
}
function Filters({ q, setQ, cat, setCat, categories }) {
  return (
    <>
      <div className="input-wrap"><Search size={18} /><input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes, coins, year, grade…" aria-label="Search" /></div>
      {categories.length > 1 && (
        <div className="chips mt">
          {[''].concat(categories).map((c) => <button key={c || 'all'} className={'chip ' + (cat === c ? 'on' : '')} onClick={() => setCat(c)}>{c || 'All'}</button>)}
        </div>
      )}
    </>
  );
}

/* ---------------- shop home ---------------- */
export function ShopHome() {
  const { slug } = useParams();
  const cart = useCart(slug);
  const sel = usePicked();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const d = useLoad(() => get(`/shop/${slug}`), [slug]);
  const list = useMemo(() => filterItems(d.data?.items || [], q, cat), [d.data, q, cat]);
  if (d.error && !d.data) return <Closed error={d.error} />;
  if (!d.data) return <Spinner />;
  const { shop } = d.data;
  return (
    <div className="shop">
      <ShopHeader shop={shop} slug={slug} count={cart.count} />
      <div className="shop-hero">
        <h1>{shop.name}</h1>
        {shop.note && <p>{shop.note}</p>}
        <div className="flex gap wrap" style={{ justifyContent: 'center' }}>
          {shop.whatsapp && <a className="btn wa small" href={`https://wa.me/${shop.whatsapp}?text=${encodeURIComponent('Namaste, I saw your online shop.')}`} target="_blank" rel="noreferrer"><MessageCircle size={16} />WhatsApp</a>}
          {shop.phone && <a className="btn secondary small" href={`tel:${shop.phone}`}><Phone size={16} />Call</a>}
        </div>
        {shop.address && <div className="small" style={{ opacity: 0.85, marginTop: 8 }}><MapPin size={12} /> {shop.address}</div>}
      </div>
      <div className="shop-body with-bar">
        <Filters q={q} setQ={setQ} cat={cat} setCat={setCat} categories={d.data.categories} />
        <p className="tiny t-muted select-tip"><Plus size={12} /> Tap the round button on a product to select many, then buy them together.</p>
        <ProductGrid items={list} slug={slug} shop={shop} cart={cart} selected={sel.picked} onToggle={sel.toggle} />
        {!list.length && <div className="card pad center mt t-muted">No products found.</div>}
      </div>
      {sel.picked.size ? <SelectBar slug={slug} shop={shop} cart={cart} picked={sel.picked} clear={sel.clear} /> : <CartBar slug={slug} shop={shop} cart={cart} />}
    </div>
  );
}

/* ---------------- product page: the product on top, the rest of the shop below ---------------- */
function Gallery({ slug, photos, name }) {
  const ref = useRef(null);
  const [at, setAt] = useState(0);
  useEffect(() => { setAt(0); if (ref.current) ref.current.scrollLeft = 0; }, [photos.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (k) => { const el = ref.current; if (el) el.scrollTo({ left: k * el.clientWidth, behavior: 'smooth' }); };
  if (!photos.length) return <div className="shop-photo"><Package size={64} /></div>;
  return (
    <div className="gallery-wrap">
      <div className="gallery" ref={ref} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}>
        {photos.map((p, k) => <div key={p} className="slide"><img src={photoUrl(slug, p, true)} alt={`${name} – photo ${k + 1}`} loading={k ? 'lazy' : 'eager'} /></div>)}
      </div>
      {photos.length > 1 && (
        <>
          <div className="dots">{photos.map((p, k) => <button key={p} className={k === at ? 'on' : ''} onClick={() => go(k)} aria-label={`Photo ${k + 1}`} />)}</div>
          <span className="photo-count">{at + 1} / {photos.length}</span>
        </>
      )}
    </div>
  );
}

export function ShopProduct() {
  const { slug, id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const cart = useCart(slug);
  const sel = usePicked();
  const d = useLoad(() => get(`/shop/${slug}/items/${id}`), [slug, id]);
  const all = useLoad(() => get(`/shop/${slug}`), [slug]);
  const [qty, setQty] = useState(1);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const touch = useRef(null);
  useEffect(() => { setQty(1); window.scrollTo(0, 0); }, [id]);
  const others = useMemo(() => (all.data?.items || []).filter((x) => String(x.id) !== String(id)), [all.data, id]);
  const list = useMemo(() => filterItems(others, q, cat), [others, q, cat]);
  if (d.error && !d.data) return <Closed error={d.error} />;
  if (!d.data) return <Spinner />;
  const { shop, item: i } = d.data;
  const url = `${location.origin}/shop/${slug}/p/${i.id}`;
  const details = [['Code', i.code], ['Category', i.category], ['Country', i.country], ['Denomination', i.denomination], ['Year / series', i.year_series], ['Governor', i.governor],
    ['Serial no.', i.serial_no], ['Fancy', i.fancy_type], ['Grade', i.grade]].filter(([, x]) => x);
  // swipe left / right on the details to move to the next / previous product
  const seq = all.data?.items || [];
  const pos = seq.findIndex((x) => String(x.id) === String(i.id));
  const prev = pos > 0 ? seq[pos - 1] : null; const next = pos >= 0 && pos < seq.length - 1 ? seq[pos + 1] : null;
  const onTouchStart = (e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; };
  const onTouchEnd = (e) => {
    const s0 = touch.current; touch.current = null; if (!s0) return;
    const t = e.changedTouches[0]; const dx = t.clientX - s0.x; const dy = t.clientY - s0.y;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) { const to = dx < 0 ? next : prev; if (to) nav(`/shop/${slug}/p/${to.id}`, { replace: true }); }
  };
  async function shareIt() {
    const text = `${i.name} – ${money(i.price, shop.currency)}\n${url}`;
    if (!isApp() && navigator.share) { try { await navigator.share({ title: i.name, text: `${i.name} – ${money(i.price, shop.currency)}`, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    await share({ text, target: 'whatsapp' });
  }
  const inCart = cart.cart.find((l) => l.id === i.id);
  return (
    <div className="shop">
      <ShopHeader shop={shop} slug={slug} count={cart.count} back={`/shop/${slug}`} />
      <div className="shop-body narrow with-bar">
        <div className="card product-card" style={{ overflow: 'hidden' }}>
          <Gallery slug={slug} photos={i.photos} name={i.name} />
          <div className="pad" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            <div className="flex gap" style={{ alignItems: 'flex-start' }}>
              <h1 style={{ fontSize: 21, margin: '4px 0', flex: 1 }}>{i.name}</h1>
              <button className="icon-btn" onClick={shareIt} aria-label="Share"><Share2 size={19} /></button>
            </div>
            <div className="flex gap" style={{ alignItems: 'center' }}>
              <b style={{ fontSize: 26, color: 'var(--primary)' }}>{money(i.price, shop.currency)}</b>
              {i.inStock ? <span className="badge green">In stock{i.stock > 1 ? ` (${i.stock})` : ''}</span> : <span className="badge red">Sold out</span>}
            </div>
            {details.length > 0 && <dl className="details mt">{details.map(([k, x]) => <React.Fragment key={k}><dt>{k}</dt><dd>{x}</dd></React.Fragment>)}</dl>}
            {i.description && <p style={{ whiteSpace: 'pre-line' }}>{i.description}</p>}
            {i.inStock && i.stock > 1 && (
              <div className="flex gap mt" style={{ alignItems: 'center' }}>
                <span className="label" style={{ margin: 0 }}>Quantity</span>
                <div className="qty-box"><button onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Less"><Minus size={16} /></button><b>{qty}</b><button onClick={() => setQty(Math.min(i.stock, qty + 1))} aria-label="More"><Plus size={16} /></button></div>
              </div>
            )}
            {i.inStock && (
              <div className="grid two mt">
                <button className="btn secondary" onClick={() => { cart.add(i, qty); toast(inCart ? 'Cart updated' : 'Added to cart', 'ok'); }}><ShoppingCart size={18} />Add to cart</button>
                <button className="btn" onClick={() => { if (!inCart) cart.add(i, qty); nav(`/shop/${slug}/cart`); }}>Buy now</button>
              </div>
            )}
            {shop.whatsapp && <a className="btn wa block mt" href={`https://wa.me/${shop.whatsapp}?text=${encodeURIComponent(`Namaste, I am interested in ${i.name} (${i.code})\n${url}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={18} />Ask on WhatsApp</a>}
            {(prev || next) && (
              <div className="swipe-nav">
                {prev ? <Link to={`/shop/${slug}/p/${prev.id}`} replace><ChevronLeft size={16} />Previous</Link> : <span />}
                <span className="tiny t-muted">Swipe for more</span>
                {next ? <Link to={`/shop/${slug}/p/${next.id}`} replace>Next<ChevronRight size={16} /></Link> : <span />}
              </div>
            )}
          </div>
        </div>

        {others.length > 0 && (
          <div className="more-products">
            <div className="section-title"><h2>More from {shop.name}</h2><span className="tiny t-muted">{others.length} products</span></div>
            <div className="swipe-row" aria-label="Swipe through products">
              {others.slice(0, 12).map((x) => (
                <Link key={x.id} to={`/shop/${slug}/p/${x.id}`} className="swipe-card">
                  <div className="img">{x.photos.length ? <img src={photoUrl(slug, x.photos[0])} alt="" loading="lazy" /> : <Package size={30} />}</div>
                  <div className="tiny bold clamp2">{x.name}</div>
                  <b className="small" style={{ color: 'var(--primary)' }}>{money(x.price, shop.currency)}</b>
                </Link>
              ))}
            </div>
            <div className="mt"><Filters q={q} setQ={setQ} cat={cat} setCat={setCat} categories={all.data?.categories || []} /></div>
            <p className="tiny t-muted select-tip"><Plus size={12} /> Select many products with the round button and order them together.</p>
            <ProductGrid items={list} slug={slug} shop={shop} cart={cart} selected={sel.picked} onToggle={sel.toggle} />
            {!list.length && <div className="card pad center mt t-muted">No products found.</div>}
          </div>
        )}
      </div>
      {sel.picked.size ? <SelectBar slug={slug} shop={shop} cart={cart} picked={sel.picked} clear={sel.clear} /> : <CartBar slug={slug} shop={shop} cart={cart} />}
    </div>
  );
}

/* ---------------- customer sign-up (no email code) / sign in (PIN or email code) ---------------- */
export function CustomerAuth({ title = 'Your details' }) {
  const { acceptMe } = useApp();
  const toast = useToast();
  const last = (() => { try { return localStorage.getItem('sh_last_email') || ''; } catch (e) { return ''; } })();
  const [mode, setMode] = useState(last ? 'signin' : 'new'); // new | signin | code
  const [email, setEmail] = useState(last);
  const [name, setName] = useState(''); const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [code, setCode] = useState(''); const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { toast(e, 'err'); } finally { setBusy(false); } };
  const remember = () => { try { localStorage.setItem('sh_last_email', email); } catch (e) { /* ignore */ } };
  const okEmail = /^\S+@\S+\.\S+$/.test(email);
  const signUp = () => run(async () => {
    try { acceptMe(await post('/auth/customer/register', { name, phone, email })); remember(); }
    catch (e) { if (e.status === 409) { setMode('signin'); setNote('This email already has an account. Sign in with your PIN, or get a code by email.'); return; } throw e; }
  });
  const pinLogin = () => run(async () => {
    try { acceptMe(await post('/auth/pin/login', { email, pin })); remember(); }
    catch (e) { setPin(''); throw e; }
  });
  const sendCode = () => run(async () => { await post('/auth/otp/send', { email, purpose: 'login' }); setSent(true); setCode(''); toast(`Code sent to ${email}`, 'ok'); });
  const verify = (c = code) => run(async () => { acceptMe(await post('/auth/otp/verify', { email, purpose: 'login', code: c })); remember(); });
  return (
    <div className="card pad">
      <h3 style={{ marginTop: 0 }}><User size={18} /> {title}</h3>
      <div className="seg mb" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'on' : ''} onClick={() => { setMode('new'); setNote(''); }}>New customer</button>
        <button type="button" role="tab" aria-selected={mode !== 'new'} className={mode !== 'new' ? 'on' : ''} onClick={() => setMode('signin')}>I have an account</button>
      </div>
      {note && <div className="muted-box small mb">{note}</div>}
      {mode === 'new' && (
        <form onSubmit={(e) => { e.preventDefault(); signUp(); }}>
          <Input label="Your name *" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" />
          <Input label="Mobile number *" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} required autoComplete="tel" />
          <Input label="Email *" type="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} required autoComplete="email" placeholder="you@gmail.com" hint="Your order updates and invoice come here." />
          <Btn className="block" busy={busy} type="submit" disabled={!name.trim() || phone.replace(/\D/g, '').length < 7 || !okEmail}>Continue</Btn>
          <p className="tiny t-muted">No code or password needed now. Later you can set a PIN to sign in again.</p>
        </form>
      )}
      {mode === 'signin' && (
        <form onSubmit={(e) => { e.preventDefault(); pinLogin(); }}>
          <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} required autoComplete="email" />
          <Input label="PIN" type="password" inputMode="numeric" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <Btn className="block" busy={busy} type="submit" disabled={!okEmail || pin.length < 4}>Sign in</Btn>
          <button type="button" className="btn ghost block mt" disabled={!okEmail} onClick={() => { setMode('code'); sendCode(); }}>No PIN? Get a code by email</button>
        </form>
      )}
      {mode === 'code' && (
        <div>
          <p className="small">{sent ? <>Enter the code sent to <b>{email}</b>.</> : 'Sending a code…'}</p>
          <OtpInput value={code} onChange={setCode} onComplete={verify} autoFocus />
          <Btn className="block mt" busy={busy} disabled={code.length !== 6} onClick={() => verify()}>Verify</Btn>
          <button type="button" className="btn ghost block mt" onClick={() => setMode('signin')}>Back</button>
        </div>
      )}
    </div>
  );
}

/* ---------------- cart & checkout ---------------- */
export function ShopCart() {
  const { slug } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { me, ready, logout } = useApp();
  const cart = useCart(slug);
  const d = useLoad(() => get(`/shop/${slug}`), [slug]);
  const saved = (() => { try { return JSON.parse(localStorage.getItem('sh_ship') || '{}'); } catch (e) { return {}; } })();
  const [f, setF] = useState({ name: '', phone: '', address: saved.address || '', note: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  useEffect(() => { if (me?.user) setF((x) => ({ ...x, name: x.name || me.user.name || saved.name || '', phone: x.phone || me.user.phone || saved.phone || '' })); }, [me?.user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // refresh names / prices / stock from the shop
  useEffect(() => {
    if (!d.data) return;
    const byId = new Map(d.data.items.map((i) => [i.id, i]));
    const fresh = cart.cart.filter((l) => byId.has(l.id)).map((l) => { const i = byId.get(l.id); return { ...l, name: i.name, price: i.price, stock: i.stock, photo: i.photos[0] || null, qty: Math.min(l.qty, Math.max(1, Math.floor(i.stock))) }; });
    if (JSON.stringify(fresh) !== JSON.stringify(cart.cart)) cart.replace(fresh);
  }, [d.data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (d.error && !d.data) return <Closed error={d.error} />;
  if (!d.data || !ready) return <Spinner />;
  const { shop } = d.data;
  const total = cart.cart.reduce((s, l) => s + l.qty * l.price, 0);
  const soldOut = cart.cart.filter((l) => !(l.stock > 0));
  async function order() {
    setBusy(true);
    try {
      const r = await post(`/shop/${slug}/orders`, { lines: cart.cart.map((l) => ({ itemId: l.id, qty: l.qty })), ...f });
      try { localStorage.setItem('sh_ship', JSON.stringify({ name: f.name, phone: f.phone, address: f.address })); } catch (e) { /* ignore */ }
      cart.clear(); setDone(r); window.scrollTo(0, 0);
    } catch (e) { toast(e, 'err'); d.reload(); } finally { setBusy(false); }
  }
  if (done) return <OrderDone shop={shop} slug={slug} order={done} />;
  return (
    <div className="shop">
      <ShopHeader shop={shop} slug={slug} count={cart.count} back={`/shop/${slug}`} />
      <div className="shop-body narrow">
        <h2>Your cart</h2>
        {!cart.cart.length ? <div className="card pad center"><ShoppingCart size={36} className="t-muted" /><p>Your cart is empty.</p><Link className="btn" to={`/shop/${slug}`}>See products</Link></div> : (
          <>
            <div className="list">
              {cart.cart.map((l) => (
                <div key={l.id} className="row">
                  <Link to={`/shop/${slug}/p/${l.id}`} className="thumb">{l.photo ? <img src={photoUrl(slug, l.photo)} alt="" /> : <Package size={22} />}</Link>
                  <div className="grow">
                    <div className="title">{l.name}</div>
                    <div className="sub">{money(l.price, shop.currency)} {l.stock > 0 ? '' : <b className="t-red">· sold out</b>}</div>
                    <div className="qty-box mt" style={{ display: 'inline-flex' }}>
                      <button onClick={() => (l.qty > 1 ? cart.setQty(l.id, l.qty - 1) : cart.remove(l.id))} aria-label="Less"><Minus size={14} /></button><b>{l.qty}</b>
                      <button onClick={() => cart.setQty(l.id, l.qty + 1)} disabled={l.qty >= l.stock} aria-label="More"><Plus size={14} /></button>
                    </div>
                  </div>
                  <div className="end"><b>{money(l.qty * l.price, shop.currency)}</b><button className="icon-btn t-red" aria-label="Remove" onClick={() => cart.remove(l.id)}><Trash2 size={16} /></button></div>
                </div>
              ))}
            </div>
            <div className="card pad mt flex" style={{ justifyContent: 'space-between' }}><b>Total</b><b style={{ fontSize: 20 }}>{money(total, shop.currency)}</b></div>
            {soldOut.length > 0 && <div className="danger-box mt small">Please remove the sold out item(s) to continue.</div>}
            <div className="mt">
              {!me?.user ? <CustomerAuth /> : (
                <div className="card pad">
                  <div className="flex gap" style={{ alignItems: 'center' }}><h3 style={{ margin: 0, flex: 1 }}>Delivery details</h3><button className="btn ghost small" onClick={logout}><LogOut size={14} />{me.user.email}</button></div>
                  <Input label="Name *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} required />
                  <Input label="Mobile number *" type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={20} required />
                  <Input label="Full address with PIN code *" as="textarea" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={500} required />
                  <Input label="Note (optional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} />
                  <Btn className="block" busy={busy} disabled={!f.name.trim() || !f.phone.trim() || !f.address.trim() || soldOut.length > 0} onClick={order}>Place order · {money(total, shop.currency)}</Btn>
                  <p className="tiny t-muted">{shop.name} will confirm your order and send the invoice (with GST / delivery charges, if any) to your account and email. Pay after you get the invoice{shop.upi ? ' (UPI accepted)' : ''}.</p>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function OrderDone({ shop, slug, order }) {
  const { me } = useApp();
  return (
    <div className="shop">
      <ShopHeader shop={shop} slug={slug} count={0} />
      <div className="shop-body narrow">
        <div className="card pad center done-card">
          <div className="done-icon"><CheckCircle2 size={44} /></div>
          <h2 style={{ margin: '8px 0 2px' }}>Order {order.number} placed</h2>
          <p className="small t-muted" style={{ margin: 0 }}>Items total {money(order.total, shop.currency)}</p>
          <div className="mt"><StatusBadge s="new" /></div>
        </div>
        <OrderSteps status="new" published={false} />
        <div className="muted-box small mt">{shop.name} will check your order and make the invoice. You will see it in <b>My orders</b>{order.emailed ? ' and get it by email' : ''}. Please pay only after the invoice comes.</div>
        {me?.user && !me.user.has_pin && <SetPinCard />}
        <div className="grid two mt">
          <Link className="btn" to={`/my-orders/${order.id}`}><FileText size={18} />My orders</Link>
          <Link className="btn ghost" to={`/shop/${slug}`}>Continue shopping</Link>
        </div>
      </div>
    </div>
  );
}

/** "Set a PIN to sign in next time" for customers who signed up without one. */
function SetPinCard() {
  const { acceptMe } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <div className="card pad mt flex gap" style={{ alignItems: 'center' }}>
      <div className="icon-circle c-purple"><KeyRound size={20} /></div>
      <div style={{ flex: 1 }}><b>Set a PIN</b><div className="tiny t-muted">To see your orders on another phone or after signing out.</div></div>
      <button className="btn small" onClick={() => setOpen(true)}>Set PIN</button>
      {open && <PinSheet hasPin={false} onClose={() => setOpen(false)} onDone={async () => { setOpen(false); acceptMe(await get('/auth/me')); }} />}
    </div>
  );
}

/* ---------------- my orders (customer) ---------------- */
const STATUS = { new: ['Waiting for confirmation', 'orange'], confirmed: ['Confirmed', 'blue'], shipped: ['Shipped', 'purple'], delivered: ['Delivered', 'green'], cancelled: ['Cancelled', 'red'] };
export function StatusBadge({ s, business }) {
  const [t, c] = STATUS[s] || [s, ''];
  return <span className={'pill ' + c}>{s === 'new' ? (business ? 'New – needs invoice' : t) : t}</span>;
}

function OrderSteps({ status, published }) {
  if (status === 'cancelled') return null;
  const steps = [['Order placed', true, CheckCircle2], ['Shop confirms & sends invoice', published, FileText], ['Shipped', ['shipped', 'delivered'].includes(status), Truck], ['Delivered', status === 'delivered', Package]];
  return (
    <ol className="steps mt">
      {steps.map(([t, done, Icon], k) => <li key={t} className={done ? 'done' : (k && steps[k - 1][1] ? 'now' : '')}><span className="dot">{done ? <Check size={13} strokeWidth={3} /> : k === 1 && !done ? <Clock size={13} /> : <Icon size={13} />}</span>{t}</li>)}
    </ol>
  );
}

function OrderCard({ o, embedded }) {
  const toast = useToast();
  const inv = o.invoice;
  async function view() { try { const { blob, name } = await getBlob(`/shop/my/orders/${o.id}/pdf`); await viewPdf(blob, name); } catch (e) { toast(e, 'err'); } }
  async function download() { try { const { blob, name } = await getBlob(`/shop/my/orders/${o.id}/pdf?download=1`); await saveFile(blob, name); } catch (e) { toast(e, 'err'); } }
  const pay = inv && o.upi_id && o.status !== 'cancelled' && inv.due > 0.004
    ? `upi://pay?pa=${encodeURIComponent(o.upi_id)}&pn=${encodeURIComponent(o.shop)}&am=${Number(inv.due).toFixed(2)}&cu=INR&tn=${encodeURIComponent(o.number)}` : null;
  return (
    <div className="card pad mb order-card" id={`order-${o.id}`}>
      <div className="flex gap" style={{ alignItems: 'center' }}>
        <div style={{ flex: 1, minWidth: 0 }}><b>{o.number}</b> · {o.shop}<div className="tiny t-muted">{new Date(o.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</div></div>
        <StatusBadge s={o.status} />
      </div>
      <div className="order-lines mt">
        {o.lines.map((l) => (
          <div key={l.item_id + l.item_name} className="flex gap" style={{ alignItems: 'center' }}>
            <div className="thumb sm">{l.photo ? <img src={photoUrl(o.shop_slug, l.photo)} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <Package size={16} />}</div>
            <div style={{ flex: 1, minWidth: 0 }} className="small">{l.item_name} <span className="t-muted">× {Number(l.qty)}</span></div>
            <div className="small">{money(l.amount, o.currency)}</div>
          </div>
        ))}
      </div>
      {inv ? (
        <div className="bill-sum mt">
          <div><span>Items</span><span>{money(inv.subtotal, o.currency)}</span></div>
          {inv.discount > 0 && <div><span>Discount</span><span>− {money(inv.discount, o.currency)}</span></div>}
          {inv.taxes.map(([t, a]) => <div key={t}><span>{t}</span><span>{money(a, o.currency)}</span></div>)}
          {inv.delivery > 0 && <div><span>Delivery charges</span><span>{money(inv.delivery, o.currency)}</span></div>}
          <div className="total"><span>Total</span><span>{money(inv.total, o.currency)}</span></div>
          {inv.paid > 0.004 && <div><span>Paid</span><span>{money(inv.paid, o.currency)}</span></div>}
          {o.status !== 'cancelled' && inv.due > 0.004 && <div className="t-orange"><span>To pay</span><span>{money(inv.due, o.currency)}</span></div>}
        </div>
      ) : o.status !== 'cancelled' && (
        <div className="wait-box mt small"><Clock size={16} /> <span>Items total <b>{money(o.items_total, o.currency)}</b>. Waiting for {o.shop} to confirm and send the invoice.</span></div>
      )}
      {!embedded && <OrderSteps status={o.status} published={!!inv} />}
      <div className="flex gap mt" style={{ flexWrap: 'wrap' }}>
        {inv && <button className="btn secondary small" onClick={view}><FileText size={14} />Invoice {inv.number}</button>}
        {inv && <button className="btn ghost small" onClick={download}><Download size={14} />Download</button>}
        {pay && <a className="btn green small" href={pay}><IndianRupee size={14} />Pay {money(inv.due, o.currency)}</a>}
        {o.shop_whatsapp && <a className="btn ghost small" href={`https://wa.me/${o.shop_whatsapp}?text=${encodeURIComponent(`Namaste, about my order ${o.number}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} />Ask</a>}
        <Link className="btn ghost small" to={`/shop/${o.shop_slug}`}><Store size={14} />Shop</Link>
      </div>
    </div>
  );
}

export function MyOrders({ embedded, focus }) {
  const { me } = useApp();
  const list = useLoad(() => get('/shop/my/orders'), []);
  useEffect(() => { if (focus && list.data) document.getElementById(`order-${focus}`)?.scrollIntoView({ block: 'start' }); }, [focus, list.data]);
  return (
    <div>
      <ErrorBox error={list.error} onRetry={list.reload} />
      {!list.data ? <Spinner /> : !list.data.length ? <div className="card pad center t-muted">No orders yet.</div> : list.data.map((o) => <OrderCard key={o.id} o={o} embedded={embedded} />)}
      {!embedded && me?.user && !me.user.has_pin && me.user.account_type === 'customer' && <SetPinCard />}
    </div>
  );
}
