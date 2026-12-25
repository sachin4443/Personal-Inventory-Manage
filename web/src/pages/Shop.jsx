import { t as tx } from '../lib/i18n';
import { TrustBox } from '../lib/TrustBox';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Package, ShoppingCart, Plus, Minus, Trash2, MessageCircle, Phone, MapPin, Share2, ArrowLeft, Search, CheckCircle2, FileText, IndianRupee, Store, LogOut, User, Check, X, ChevronLeft, ChevronRight, Clock, KeyRound, Download, Truck, Mail } from 'lucide-react';
import { get, post, put, getBlob } from '../api';
import { useApp } from '../store';
import { Spinner, Btn, Input, OtpInput, useToast, ErrorBox, useLoad, KeepSignedIn, SkelList, useConfirm } from '../ui';
import { share, saveFile, viewPdf, isApp } from '../native';
const PinSheet = React.lazy(() => import('./Settings').then((m) => ({ default: m.PinSheet })));
import { gaEvent } from '../ga';
import { OrderRating } from '../lib/Feedback';
import { cartTotals, orderStepsOf, STATES, emptyAddress, okPin, okMobile, joinAddress, splitAddress, addressErrors } from '../lib/catalog';

/* ---------------- cart (kept on this phone / browser, per shop) ---------------- */
const cartKey = (slug) => `sh_cart_${slug}`;
function readCart(slug) { try { return JSON.parse(localStorage.getItem(cartKey(slug)) || '[]'); } catch (e) { return []; } }
export function useCart(slug) {
  const [cart, setCart] = useState(() => readCart(slug));
  useEffect(() => {
    const on = (e) => { if (e.key === cartKey(slug)) setCart(readCart(slug)); };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, [slug]);
  // every change starts from the latest saved cart, so several changes in a row (add all selected) all count
  const latest = useRef(cart);
  latest.current = cart;
  const save = (c) => { latest.current = c; setCart(c); try { localStorage.setItem(cartKey(slug), JSON.stringify(c)); } catch (e) { /* ignore */ } };
  return {
    cart,
    count: cart.reduce((s, l) => s + l.qty, 0),
    add(item, qty = 1) {
      const c = latest.current.map((l) => ({ ...l })); const ex = c.find((l) => l.id === item.id);
      const max = Math.max(1, Math.floor(item.stock || 1));
      if (ex) ex.qty = Math.min(max, ex.qty + qty); else c.push({ id: item.id, qty: Math.min(max, qty), name: item.name, price: item.price, photo: item.photos?.[0] || null, code: item.code, stock: item.stock });
      save(c);
    },
    setQty(id, qty) { save(latest.current.map((l) => (l.id === id ? { ...l, qty: Math.max(1, Math.min(Math.floor(l.stock || qty), qty)) } : l))); },
    remove(id) { save(latest.current.filter((l) => l.id !== id)); },
    /** the cart as it is now, and putting it back (Undo after add / remove / clear) */
    snapshot() { return latest.current.map((l) => ({ ...l })); },
    restore(lines) { save((lines || []).map((l) => ({ ...l }))); },
    clear() { save([]); },
    replace: save
  };
}

/* every shop's cart together (home page with every partner): each item goes to its own shop's cart; each shop gets its own order */
const cartSlugs = () => { const out = []; try { for (let k = 0; k < localStorage.length; k++) { const key = localStorage.key(k); if (key && key.startsWith('sh_cart_')) out.push(key.slice(8)); } } catch (e) { /* ignore */ } return out.sort(); };
export function useAllCarts() {
  const [, setV] = useState(0);
  const bump = () => setV((x) => x + 1);
  useEffect(() => {
    const on = (e) => { if (!e.key || e.key.startsWith('sh_cart_')) bump(); };
    window.addEventListener('storage', on);
    return () => window.removeEventListener('storage', on);
  }, []);
  const carts = cartSlugs().map((slug) => ({ slug, lines: readCart(slug) })).filter((c) => c.lines.length);
  const lines = carts.flatMap((c) => c.lines.map((l) => ({ ...l, shop: c.slug })));
  const write = (slug, c) => { try { if (c.length) localStorage.setItem(cartKey(slug), JSON.stringify(c)); else localStorage.removeItem(cartKey(slug)); } catch (e) { /* ignore */ } bump(); };
  return {
    carts, cart: lines, count: lines.reduce((s, l) => s + l.qty, 0),
    has: (i) => lines.some((l) => l.id === i.id && l.shop === i.shop),
    add(item, qty = 1) {
      const c = readCart(item.shop); const ex = c.find((l) => l.id === item.id);
      const max = Math.max(1, Math.floor(item.stock || 1));
      if (ex) ex.qty = Math.min(max, ex.qty + qty); else c.push({ id: item.id, qty: Math.min(max, qty), name: item.name, price: item.price, photo: item.photos?.[0] || null, code: item.code, stock: item.stock });
      write(item.shop, c);
    },
    remove(slug, id) { write(slug, readCart(slug).filter((l) => l.id !== id)); },
    setQty(slug, id, qty) { write(slug, readCart(slug).map((l) => (l.id === id ? { ...l, qty: Math.max(1, Math.min(Math.floor(l.stock || qty), qty)) } : l))); },
    /** every shop's cart as it is now, and putting them back (Undo) */
    snapshot() { return Object.fromEntries(cartSlugs().map((slug) => [slug, readCart(slug)])); },
    restore(snap) { const s = snap || {}; for (const slug of new Set([...cartSlugs(), ...Object.keys(s)])) write(slug, s[slug] || []); }
  };
}

export const money = (n, cur = '₹') => cur + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
/** A shop photo: the small thumbnail; size = a number for a screen-size copy (w px); true for the photo as uploaded (zoom). */
// size: px of the copy (the server keeps 160 / 240 / 320 / 480 / 720 / 1080 / 1600, as AVIF / WebP / JPEG); true = the photo as uploaded (zoom)
export const photoUrl = (slug, id, size = 320) => `/api/shop/${slug}/photo/${id}${size === true ? '?full=1' : `?w=${size}`}`;
/** srcset for product cards: the browser picks the size the screen needs. */
export const cardSrcSet = (slug, id) => [160, 240, 320, 480, 720].map((w) => `${photoUrl(slug, id, w)} ${w}w`).join(', ');
export const CARD_SIZES = '(max-width: 640px) 48vw, (max-width: 1100px) 31vw, 240px';

function ShopHeader({ shop, slug, count, back }) {
  const { settings } = useApp();
  return (
    <header className="shop-top">
      {back ? <Link to={back} className="icon-btn light" aria-label={tx('Back')}><ArrowLeft size={20} /></Link>
        : <img src={`/brand/icon-192.png?v=${settings?.branding?.logoVersion || 0}`} alt="" className="shop-logo" />}
      <Link to={`/shop/${slug}`} className="shop-name">{shop?.name || ''}</Link>
      <Link to={`/shop/${slug}/cart`} className="icon-btn light cart-btn" aria-label={`Cart, ${count} item(s)`}><ShoppingCart size={21} />{count > 0 && <span className="badge-dot">{count}</span>}</Link>
    </header>
  );
}

export function Closed({ error }) {
  return <div className="auth"><div className="auth-card center"><img className="auth-logo" src="/brand/logo.png" alt="" /><div className="card"><Store size={28} /><p><b>{error?.message || 'This shop is not available.'}</b></p></div></div></div>;
}

/* ---------------- customer sign-up (no email code) / sign in (PIN or email code) ---------------- */
const lastEmail = () => { try { return localStorage.getItem('sh_last_email') || ''; } catch (e) { return ''; } };
const rememberEmail = (email) => { try { localStorage.setItem('sh_last_email', email); } catch (e) { /* ignore */ } };
const okEmail = (e) => /^\S+@\S+\.\S+$/.test(e);
const okPhone = (p) => p.replace(/\D/g, '').length >= 7;
const okLogin = (x) => okEmail(x) || /^[A-Za-z0-9._]{3,30}$/.test(x); // email or username

/** Sign in for an existing customer: email + PIN, or a code by email. */
export function CustomerSignIn({ note, startEmail }) {
  const { acceptMe } = useApp();
  const toast = useToast();
  const [email, setEmail] = useState(startEmail || lastEmail());
  const [pin, setPin] = useState('');
  const [mode, setMode] = useState('pin'); // pin | code
  const [code, setCode] = useState(''); const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (startEmail) setEmail(startEmail); }, [startEmail]);
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { toast(e, 'err'); } finally { setBusy(false); } };
  const pinLogin = () => run(async () => { try { const m = await post('/auth/pin/login', { email, pin }); acceptMe(m); } catch (e) { setPin(''); throw e; } });
  const [to, setTo] = useState('');
  const sendCode = () => run(async () => { const r = await post('/auth/otp/send', { email, purpose: 'login' }); setTo(r.to || email); setSent(true); setCode(''); toast(`Code sent to ${r.to || email}`, 'ok'); });
  const verify = (c = code) => run(async () => { const m = await post('/auth/otp/verify', { email, purpose: 'login', code: c }); if (m.user?.has_pin) { try { localStorage.setItem('sh_pin6', 'otp'); } catch { /* ignore */ } } acceptMe(m); });
  if (mode === 'code') {
    return (
      <div>
        {note && <div className="muted-box small mb">{note}</div>}
        <p className="small">{sent ? <>Enter the 6-digit code sent to <b>{to || email}</b>.</> : 'Sending a code…'}</p>
        <OtpInput value={code} onChange={setCode} onComplete={verify} autoFocus />
        <Btn className="block mt" busy={busy} disabled={code.length !== 6} onClick={() => verify()}>Verify & sign in</Btn>
        <button type="button" className="btn ghost block mt" onClick={() => setMode('pin')}>{tx('Back')}</button>
      </div>
    );
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); pinLogin(); }}>
      {note && <div className="muted-box small mb">{note}</div>}
      <Input label="Email or username" type="text" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value.trim())} required autoComplete="username" />
      <Input label="6-digit PIN" type="password" inputMode="numeric" maxLength={6} autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      <Btn className="block" busy={busy} type="submit" disabled={!okLogin(email) || pin.length !== 6}><KeyRound size={17} />Sign in</Btn>
      <button type="button" className="btn ghost block mt" disabled={!okLogin(email) || busy} onClick={() => { setMode('code'); sendCode(); }}><Mail size={16} />No PIN / old 4-digit PIN? Get a code by email</button>
    </form>
  );
}

/** The customer's details form (used at checkout and on the login page). Creates the account; details are saved for next time. */
function CustomerFields({ f, setF, withAddress, addressRequired }) {
  const set = (k) => (e) => setF({ ...f, [k]: k === 'email' ? e.target.value.trim() : k === 'pin' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value });
  return (
    <>
      <div className="grid two-sm">
        <Input label="Your name *" value={f.name} onChange={set('name')} required maxLength={80} autoComplete="name" />
        <Input label="Mobile number *" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} maxLength={20} required autoComplete="tel" />
      </div>
      <Input label="Email *" type="email" inputMode="email" value={f.email} onChange={set('email')} required autoComplete="email" placeholder="you@gmail.com" hint="Your account is made with this email. Order updates and invoices come here." />
      {withAddress && <Input label={`Full address with PIN code${addressRequired ? ' *' : ''}`} as="textarea" value={f.address} onChange={set('address')} maxLength={500} required={addressRequired} autoComplete="street-address" />}
      <Input label="Create a PIN (optional)" type="password" inputMode="numeric" autoComplete="new-password" value={f.pin} onChange={set('pin')} hint="6 digits, to sign in again on any phone. You can also set it later." />
      <label className="flex gap small mt" style={{ cursor: "pointer", alignItems: "flex-start" }}><input type="checkbox" checked={!!f.marketingConsent} onChange={(e) => setF({ ...f, marketingConsent: e.target.checked })} /><span>Tell me about new stock, price drops on my wishlist and offers (email or WhatsApp). You can turn this off any time in My account.</span></label>
    </>
  );
}
const fieldsOk = (f, needAddress) => f.name.trim() && okPhone(f.phone) && okEmail(f.email) && (!needAddress || f.address.trim()) && (!f.pin || f.pin.length === 6);

export function CustomerAuth({ title = 'Your details', startNew }) {
  const { acceptMe } = useApp();
  const toast = useToast();
  const [mode, setMode] = useState(startNew || !lastEmail() ? 'new' : 'signin');
  const [f, setF] = useState({ name: '', phone: '', email: '', address: '', pin: '' });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const signUp = async () => {
    setBusy(true);
    try { acceptMe(await post('/auth/customer/register', f)); rememberEmail(f.email); }
    catch (e) { if (e.status === 409) { setMode('signin'); setNote('This email already has an account. Sign in with your PIN, or get a code by email.'); } else toast(e, 'err'); }
    finally { setBusy(false); }
  };
  return (
    <div className="card pad">
      {title && <h3 style={{ marginTop: 0 }}><User size={18} /> {title}</h3>}
      <div className="seg mb" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'on' : ''} onClick={() => { setMode('new'); setNote(''); }}>New customer</button>
        <button type="button" role="tab" aria-selected={mode !== 'new'} className={mode !== 'new' ? 'on' : ''} onClick={() => setMode('signin')}>I have an account</button>
      </div>
      {mode === 'new' ? (
        <form onSubmit={(e) => { e.preventDefault(); signUp(); }}>
          <CustomerFields f={f} setF={setF} withAddress />
          <Btn className="block" busy={busy} type="submit" disabled={!fieldsOk(f, false)}>Create my account</Btn>
          <p className="tiny t-muted">No email code needed. Your details are saved for your next order.</p>
        </form>
      ) : <CustomerSignIn note={note} startEmail={f.email} />}
      <KeepSignedIn />
    </div>
  );
}

/* ---------------- cart & checkout ---------------- */
export function ShopCart() {
  const { slug } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { me, ready, logout } = useApp();
  const cart = useCart(slug);
  const d = useLoad(() => get(`/shop/${slug}`), [slug]);
  const saved = (() => { try { return JSON.parse(localStorage.getItem('sh_ship') || '{}'); } catch (e) { return {}; } })();
  const [f, setF] = useState({ name: '', phone: '', note: '' });
  const [gift, setGift] = useState({ on: false, msg: '' });
  const { settings: appSettings } = useApp();
  const [a, setA] = useState(emptyAddress());
  const [show, setShow] = useState({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  // saved details of the account fill the form (an older one-line address is split back into its boxes as far as it can be)
  useEffect(() => {
    if (!me?.user) return;
    setF((x) => ({ ...x, name: x.name || me.user.name || saved.name || '', phone: x.phone || me.user.phone || saved.phone || '' }));
    setA((x) => (x.line || x.pin ? x : saved.addr && (!me.user.address || saved.address === me.user.address) ? { ...emptyAddress(), ...saved.addr } : splitAddress(me.user.address || saved.address)));
  }, [me?.user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // refresh names / prices / stock from the shop
  useEffect(() => {
    if (!d.data) return;
    const byId = new Map(d.data.items.map((i) => [i.id, i]));
    const fresh = cart.cart.filter((l) => byId.has(l.id)).map((l) => { const i = byId.get(l.id); return { ...l, name: i.name, price: i.price, stock: i.stock, reserved: !!i.reserved, photo: i.photos[0] || null, qty: Math.min(l.qty, Math.max(1, Math.floor(i.stock))) }; });
    if (JSON.stringify(fresh) !== JSON.stringify(cart.cart)) cart.replace(fresh);
  }, [d.data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (d.error && !d.data) return <Closed error={d.error} />;
  if (!d.data || !ready) return <div className="page-pad"><SkelList n={3} /></div>;
  const { shop } = d.data;
  const sums = cartTotals(cart.cart, shop.delivery, shop.gst);
  const total = sums.total == null ? sums.subtotal : sums.total; // what the buyer pays before GST (if the seller adds it)
  const soldOut = cart.cart.filter((l) => !(l.stock > 0) || l.reserved);
  const errs = { ...contactErrors(f), ...addressErrors(a) };
  async function order(details) {
    if (!details && Object.keys(errs).length) { setShow(Object.fromEntries(Object.keys(FIRST_FIELD).map((k) => [k, true]))); focusFirst(errs); return; }
    setBusy(true);
    const address = joinAddress(a);
    try {
      const r = await post(`/shop/${slug}/orders`, { lines: cart.cart.map((l) => ({ itemId: l.id, qty: l.qty })), ...(details || { name: f.name, phone: f.phone, note: f.note, address }), note: withGift((details || f).note, gift) });
      if (!details) { try { localStorage.setItem('sh_ship', JSON.stringify({ name: f.name, phone: f.phone, address, addr: a })); } catch (e) { /* ignore */ } }
      gaEvent('generate_lead', { currency: 'INR', value: cart.cart.reduce((a, l) => a + (Number(l.price) || 0) * l.qty, 0) });
      cart.clear(); setDone(r); window.scrollTo(0, 0);
    } catch (e) { toast(e, 'err'); d.reload(); } finally { setBusy(false); }
  }
  // removing a piece is undoable for a few seconds (no hard confirm for something you can put back)
  const removeLine = (l) => { const snap = cart.snapshot(); cart.remove(l.id); toast(tx('{name} removed', { name: l.name }), 'info', { label: tx('Undo'), onClick: () => cart.restore(snap) }); };
  if (done) return <OrderDone shop={shop} slug={slug} order={done} />;
  return (
    <div className="shop">
      <ShopHeader shop={shop} slug={slug} count={cart.count} back={`/shop/${slug}`} />
      <div className="shop-body narrow">
        <div className="flex gap" style={{ alignItems: 'center' }}>
          <h2 style={{ flex: 1 }}>{tx('Your cart')}</h2>
          {cart.cart.length > 1 && <button type="button" className="btn ghost small" onClick={async () => {
            if (!(await confirm({ title: tx('Clear your cart?'), text: tx('All {n} pieces are taken out of the cart. You can undo this for a few seconds.', { n: cart.cart.length }), ok: tx('Clear cart'), danger: true }))) return;
            const snap = cart.snapshot(); cart.clear(); toast(tx('Cart cleared'), 'info', { label: tx('Undo'), onClick: () => cart.restore(snap) });
          }}><Trash2 size={14} />{tx('Clear cart')}</button>}
        </div>
        {cart.cart.length > 0 && <CheckoutSteps at={1} />}
        {!cart.cart.length ? (
          <div className="card pad center empty-warm">
            <ShoppingCart size={40} className="t-muted" aria-hidden="true" />
            <h3>{tx('Your cart is waiting for its first piece')}</h3>
            <p className="small t-muted">{tx('Every note and coin holds a memory. Find one that speaks to you.')}</p>
            <Link className="btn" to={appSettings?.site?.storefront ? '/?view=all' : `/shop/${slug}`}>{tx('Explore collection')}</Link>
          </div>
        ) : (
          <>
            <div className="list">
              {cart.cart.map((l) => (
                <div key={l.id} className="row">
                  <Link to={`/shop/${slug}/p/${l.id}`} className="thumb" aria-label={`Open ${l.name}`}>{l.photo ? <img src={photoUrl(slug, l.photo, 160)} alt="" width="64" height="64" /> : <Package size={22} />}</Link>
                  <div className="grow">
                    <div className="title">{l.name}</div>
                    <div className="sub">{money(l.price, shop.currency)} {l.reserved ? <b className="t-red">· reserved for another order</b> : l.stock > 0 ? '' : <b className="t-red">· sold out</b>}</div>
                    <div className="qty-box mt" style={{ display: 'inline-flex' }}>
                      <button onClick={() => (l.qty > 1 ? cart.setQty(l.id, l.qty - 1) : removeLine(l))} aria-label={tx('Less')}><Minus size={14} /></button><b aria-live="polite">{l.qty}</b>
                      <button onClick={() => cart.setQty(l.id, l.qty + 1)} disabled={l.qty >= l.stock} aria-label="More"><Plus size={14} /></button>
                    </div>
                  </div>
                  <div className="end"><b>{money(l.qty * l.price, shop.currency)}</b><button className="icon-btn t-red" aria-label={tx('Remove {name}', { name: l.name })} onClick={() => removeLine(l)}><Trash2 size={16} /></button></div>
                </div>
              ))}
            </div>
            <CartSummary sums={sums} shop={shop} />
            <TrustBox shop={shop} />
            <details className="card pad mt how-buy"><summary><b>{tx('How buying works')}</b> <span className="small t-muted">{tx('– you pay only after the invoice')}</span></summary><OrderSteps status="new" preview /></details>
            {soldOut.length > 0 && <div className="danger-box mt small">Please remove the sold out or reserved item(s) to continue.</div>}
            <div className="mt">
              {appSettings?.site?.giftNote !== false && <GiftBox gift={gift} setGift={setGift} />}
              {!me?.user ? <GuestCheckout total={total} shop={shop} blocked={soldOut.length > 0} onOrder={order} busy={busy} unknownDelivery={sums.total == null} /> : (
                <form className="card pad" noValidate onSubmit={(e) => { e.preventDefault(); order(); }}
                  onBlur={(e) => { const k = { 'co-name': 'name', 'co-phone': 'phone', 'addr-pin': 'pin', 'addr-city': 'city', 'addr-state': 'state', 'addr-line': 'line' }[e.target.id]; if (k) setShow((s) => ({ ...s, [k]: true })); }}>
                  <div className="flex gap" style={{ alignItems: 'center' }}><h3 style={{ margin: 0, flex: 1 }}>Delivery details</h3><button type="button" className="btn ghost small" onClick={logout}><LogOut size={14} />{me.user.email}</button></div>
                  <div className="grid two-sm">
                    <Input label="Name *" id="co-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} autoComplete="name" error={show.name && errs.name} valid={show.name && !errs.name} required />
                    <Input label="Mobile number *" id="co-phone" type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={16} autoComplete="tel" placeholder="+91 98765 43210" error={show.phone && errs.phone} valid={show.phone && !errs.phone} required />
                  </div>
                  <SavedAddressPick onPick={(x) => { setA(splitAddress(x.address)); setF((v) => ({ ...v, name: x.name || v.name, phone: x.phone || v.phone })); }} />
                  <AddressFields a={a} setA={setA} errs={errs} show={show} />
                  <Input label="Note for the seller (optional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} />
                  {Object.keys(errs).length > 0 && Object.keys(show).length > 3 && <div className="danger-box small mb" role="alert">Please check the boxes marked in red.</div>}
                  <Btn className="block" type="submit" busy={busy} disabled={soldOut.length > 0}>{placeLabel(total, shop.currency, sums.total == null)}</Btn>
                  <p className="tiny t-muted">{shop.name} confirms your order and sends the invoice to your account and email. You pay after you get the invoice{shop.upiOk || shop.upi ? ' (UPI accepted)' : ''}.</p>
                </form>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** "This is a gift": gift wrap and a short message, sent to the seller with the order note. */
export function withGift(note, gift) {
  const n = String(note || '').trim();
  if (!gift || !gift.on) return n;
  const g = `🎁 Gift – please gift-wrap.${gift.msg.trim() ? ` Message: "${gift.msg.trim()}"` : ''}`;
  return (n ? `${n}\n${g}` : g).slice(0, 500);
}
function GiftBox({ gift, setGift }) {
  return (
    <div className="gift-box">
      <label className="flex gap" style={{ alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={gift.on} onChange={(e) => setGift({ ...gift, on: e.target.checked })} /> <span><b>🎁 This is a gift</b> <span className="small t-muted">– ask the seller to gift-wrap it</span></span></label>
      {gift.on && <Input label="Gift message (optional)" value={gift.msg} maxLength={200} onChange={(e) => setGift({ ...gift, msg: e.target.value })} placeholder="Happy Diwali! With love…" />}
      {gift.on && <p className="tiny t-muted">The seller sees this with your order and confirms gift-wrap on the invoice.</p>}
    </div>
  );
}

/** Delivery terms of a seller in one line (the seller's own, or the site default); null when none are set. */
export function deliveryLine(d, cur) {
  if (!d || (d.charge == null && d.freeAbove == null && !d.time)) return null;
  const parts = [];
  if (d.charge != null) parts.push(Number(d.charge) === 0 ? 'Free delivery' : `Delivery & handling ${money(d.charge, cur)}`);
  if (d.freeAbove != null && Number(d.charge) !== 0) parts.push(`free above ${money(d.freeAbove, cur)}`);
  if (d.time) parts.push(d.time);
  return parts.join(' · ');
}

/** Saved addresses of a signed-in shopper as chips above the checkout boxes (the default one is already filled in). */
function SavedAddressPick({ onPick }) {
  const list = useLoad(() => get('/me/addresses').catch(() => []), []);
  const [on, setOn] = useState(null);
  const rows = list.data || [];
  if (rows.length < 2) return null;
  return (
    <div className="field">
      <span className="lbl">{tx('Saved addresses')}</span>
      <div className="chips" role="group" aria-label={tx('Saved addresses')}>
        {rows.map((x) => {
          const sel = on === x.id || (on == null && x.isDefault);
          return <button key={x.id} type="button" className={'chip' + (sel ? ' on' : '')} aria-pressed={sel} title={x.address} onClick={() => { setOn(x.id); onPick(x); }}><MapPin size={13} aria-hidden="true" /> {x.label || tx('Address')}</button>;
        })}
        <Link className="chip" to="/account/addresses">{tx('Manage')}</Link>
      </div>
    </div>
  );
}

/** "Spend ₹X more for free delivery" with a progress bar, and a success line once the threshold is met.
    The threshold is the seller's own, else the one site value (Admin → Marketplace) – the same everywhere. */
export function FreeDeliveryBar({ subtotal, d, cur, compact }) {
  const at = d && d.freeAbove != null ? Number(d.freeAbove) : null;
  if (at == null || !(at > 0) || (d.charge != null && Number(d.charge) === 0)) return null;
  const got = Number(subtotal) || 0;
  const done = got >= at;
  const pct = Math.max(4, Math.min(100, Math.round((got / at) * 100)));
  return (
    <div className={'fd-bar' + (done ? ' done' : '') + (compact ? ' compact' : '')} role="status">
      <div className="fd-text">{done ? <><b>{tx('You get free delivery')}</b> ✓</> : <>{(() => { const [x, y = ''] = tx('Spend {amount} more for free delivery').split('{amount}'); return <>{x}<b>{money(at - got, cur)}</b>{y}</>; })()}</>}</div>
      <div className="fd-track" aria-hidden="true"><i style={{ width: pct + '%' }} /></div>
    </div>
  );
}

/** Items, GST (only when the seller charges it) and delivery & handling rows of a cart. */
export function SumRows({ sums, cur, d = {} }) {
  const g = sums.gst || {};
  return (
    <>
      <div className="cs-row"><span>Items{g.included ? <span className="t-muted small"> (incl. {g.percent}% GST)</span> : ''}</span><span>{money(sums.subtotal, cur)}</span></div>
      {g.amount > 0 && <div className="cs-row"><span>GST {g.percent}%</span><span>{money(g.amount, cur)}</span></div>}
      <div className="cs-row"><span>Delivery &amp; handling</span>{sums.delivery == null ? <span className="t-muted small">confirmed on the invoice</span> : <span>{sums.free ? <b className="t-green">Free</b> : money(sums.delivery, cur)}</span>}</div>
      <FreeDeliveryBar subtotal={sums.subtotal} d={d} cur={cur} />
      {d && d.time && <div className="tiny t-muted">{d.time}</div>}
    </>
  );
}

/** One seller's money before any details are asked: items, GST, delivery and the amount to pay. */
export function CartSummary({ sums, shop, title }) {
  const cur = shop.currency;
  const d = shop.delivery || {};
  return (
    <div className="card pad mt cart-sum" aria-label={`Order summary${title ? ' for ' + title : ''}`}>
      {title && <div className="cart-sum-h">{title}</div>}
      <SumRows sums={sums} cur={cur} d={d} />
      <div className="cs-row cs-total"><b>{sums.total == null ? 'Total (without delivery)' : 'Total to pay'}</b><b>{money(sums.total == null ? sums.subtotal + sums.gst.amount : sums.total, cur)}</b></div>
      <div className="tiny t-muted">You pay after {shop.name} confirms and sends the invoice{shop.upiOk || shop.upi ? ' (UPI accepted)' : ''}.{!shop.gst ? ' No GST is charged.' : ''}</div>
    </div>
  );
}

/** Checkout without an account: the same form makes the account (email) and places the order. */
/* ---------------- checkout: delivery address with PIN-code autofill ---------------- */
let pinData = null;
/** The India Post PIN-code list (served by this site, loaded once, only at checkout). */
function loadPins() {
  if (!pinData) pinData = fetch('/data/pincodes.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('lookup')))).catch((e) => { pinData = null; throw e; });
  return pinData;
}
async function lookupPin(pin) {
  const d = await loadPins();
  const k = d.pins[pin];
  if (k == null) return null;
  const [district, s] = d.districts[k];
  const st = d.states[s].replace(/^The\s+/i, '');
  return { city: district, state: STATES.find((x) => x.toLowerCase() === st.toLowerCase()) || st };
}

/** PIN code first (fills city and state), then house/street and an optional landmark. Errors show under each box. */
export function AddressFields({ a, setA, errs, show }) {
  const [look, setLook] = useState(null); // null | 'busy' | 'found' | 'none' | 'fail'
  const auto = useRef({ city: '', state: '' });
  const err = (k) => (show[k] ? errs[k] : null);
  const setPin = async (v) => {
    const pin = v.replace(/\D/g, '').slice(0, 6);
    setA((x) => ({ ...x, pin }));
    if (!okPin(pin)) { setLook(null); return; }
    setLook('busy');
    try {
      const r = await lookupPin(pin);
      if (!r) { setLook('none'); return; }
      setLook('found');
      setA((x) => {
        if (x.pin !== pin) return x;
        // fill what is empty or was filled by an earlier PIN code; never overwrite what the buyer typed
        const city = !x.city || x.city === auto.current.city ? r.city : x.city;
        const state = !x.state || x.state === auto.current.state ? r.state : x.state;
        auto.current = { city: r.city, state: r.state };
        return { ...x, city, state };
      });
    } catch (e) { setLook('fail'); }
  };
  // an older saved address brings its PIN code but no city / state: look it up once
  useEffect(() => { if (okPin(a.pin) && (!a.city || !a.state)) setPin(a.pin); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pinHint = look === 'busy' ? 'Looking up…' : look === 'found' ? `✓ ${a.city || ''}${a.state ? ', ' + a.state : ''}` : look === 'none' ? 'PIN code not found in the India Post list – please type the city and choose the state.'
    : look === 'fail' ? 'Could not look up the PIN code – please type the city and choose the state.' : 'City and state fill in from the PIN code.';
  const set = (k) => (e) => setA((x) => ({ ...x, [k]: e.target.value }));
  return (
    <fieldset className="addr-fields">
      <legend>Delivery address</legend>
      <div className="grid two-sm">
        <Input label="PIN code *" id="addr-pin" value={a.pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" autoComplete="postal-code" maxLength={6} pattern="[1-8][0-9]{5}" placeholder="6 digits" error={err('pin')} hint={pinHint} valid={look === 'found' && !errs.pin} required />
        <Input label="City / district *" id="addr-city" value={a.city} onChange={set('city')} autoComplete="address-level2" maxLength={80} error={err('city')} valid={(show.city || look === 'found') && !!a.city && !errs.city} required />
      </div>
      <div className={'field' + (err('state') ? ' has-err' : '')}>
        <label htmlFor="addr-state">State *</label>
        <select id="addr-state" className="input" value={a.state} onChange={set('state')} autoComplete="address-level1" aria-invalid={err('state') ? true : undefined} aria-describedby={err('state') ? 'addr-state-msg' : undefined}>
          <option value="">Choose…</option>
          {(STATES.includes(a.state) || !a.state ? STATES : [a.state, ...STATES]).map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        {err('state') && <div className="hint t-red" id="addr-state-msg" role="alert">{err('state')}</div>}
      </div>
      <Input label="House / flat, street, area *" id="addr-line" value={a.line} onChange={set('line')} autoComplete="address-line1" maxLength={300} placeholder="e.g. 12, MG Road, Shastri Nagar" error={err('line')} valid={show.line && !errs.line} required />
      <Input label="Landmark (optional)" id="addr-landmark" value={a.landmark} onChange={set('landmark')} autoComplete="address-line2" maxLength={120} placeholder="e.g. near City Mall" />
    </fieldset>
  );
}

/** Name, mobile, (email) and address with their checks. Returns { field: message }. */
export function contactErrors(f, { email } = {}) {
  const e = {};
  if (!f.name.trim()) e.name = 'Enter your name.';
  if (!okMobile(f.phone)) e.phone = 'Enter a 10-digit mobile number (with or without +91).';
  if (email && !okEmail(f.email)) e.email = 'Enter a valid email address.';
  if (f.pin && f.pin.length !== 6) e.pinCode = 'The PIN for signing in has 6 digits (or leave it empty).';
  return e;
}
const FIRST_FIELD = { name: 'co-name', phone: 'co-phone', email: 'co-email', pinCode: 'co-pin', pin: 'addr-pin', city: 'addr-city', state: 'addr-state', line: 'addr-line' };
const focusFirst = (errs) => { const k = Object.keys(FIRST_FIELD).find((x) => errs[x]); if (k) setTimeout(() => document.getElementById(FIRST_FIELD[k])?.focus(), 0); };
const placeLabel = (total, cur, unknownDelivery) => `Place order · ${money(total, cur)}${unknownDelivery ? ' + delivery' : ''}`;

function GuestCheckout({ total, shop, blocked, onOrder, busy, unknownDelivery }) {
  const { acceptMe } = useApp();
  const toast = useToast();
  const [mode, setMode] = useState(lastEmail() ? 'signin' : 'new');
  const saved = (() => { try { return JSON.parse(localStorage.getItem('sh_ship') || '{}'); } catch (e) { return {}; } })();
  const [f, setF] = useState({ name: saved.name || '', phone: saved.phone || '', email: '', pin: '', note: '' });
  const [a, setA] = useState(() => (saved.addr ? { ...emptyAddress(), ...saved.addr } : splitAddress(saved.address)));
  const [show, setShow] = useState({}); // which errors to show: after leaving a box, or all after pressing Place order
  const [note, setNote] = useState('');
  const [working, setWorking] = useState(false);
  const errs = { ...contactErrors(f, { email: true }), ...addressErrors(a) };
  const blur = (k) => () => setShow((s) => ({ ...s, [k]: true }));
  async function go() {
    if (Object.keys(errs).length) { setShow(Object.fromEntries(Object.keys(FIRST_FIELD).map((k) => [k, true]))); focusFirst(errs); return; }
    setWorking(true);
    const address = joinAddress(a);
    try {
      try { localStorage.setItem('sh_ship', JSON.stringify({ name: f.name, phone: f.phone, address, addr: a })); } catch (e) { /* ignore */ }
      const m = await post('/auth/customer/register', { name: f.name, phone: f.phone, email: f.email, address, pin: f.pin, marketingConsent: !!f.marketingConsent });
      rememberEmail(f.email);
      acceptMe(m);
      await onOrder({ name: f.name, phone: f.phone, address, note: f.note });
    } catch (e) {
      if (e.status === 409) { setMode('signin'); setNote('This email already has an account. Sign in with your PIN or an email code – your cart stays as it is.'); } else toast(e, 'err');
    } finally { setWorking(false); }
  }
  return (
    <div className="card pad checkout-card">
      <h3 style={{ marginTop: 0 }}><User size={18} /> {tx('Checkout')}</h3>
      <div className="seg mb" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'on' : ''} onClick={() => { setMode('new'); setNote(''); }}>New customer</button>
        <button type="button" role="tab" aria-selected={mode !== 'new'} className={mode !== 'new' ? 'on' : ''} onClick={() => setMode('signin')}>I have an account</button>
      </div>
      {mode === 'new' ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); go(); }}>
          <div className="grid two-sm">
            <Input label="Your name *" id="co-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} onBlur={blur('name')} maxLength={80} autoComplete="name" error={show.name && errs.name} />
            <Input label="Mobile number *" id="co-phone" type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} onBlur={blur('phone')} maxLength={16} autoComplete="tel" placeholder="+91 98765 43210" error={show.phone && errs.phone} />
          </div>
          <Input label="Email *" id="co-email" type="email" inputMode="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value.trim() })} onBlur={blur('email')} autoComplete="email" placeholder="you@gmail.com" error={show.email && errs.email} hint="Order updates and the invoice come here." />
          <div onBlur={(e) => { const k = { 'addr-pin': 'pin', 'addr-city': 'city', 'addr-state': 'state', 'addr-line': 'line' }[e.target.id]; if (k) setShow((s) => ({ ...s, [k]: true })); }}>
            <AddressFields a={a} setA={setA} errs={errs} show={show} />
          </div>
          <Input label="Note for the seller (optional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} />
          <Input label="Create a PIN to sign in later (optional)" id="co-pin" type="password" inputMode="numeric" autoComplete="new-password" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })} onBlur={blur('pinCode')} error={show.pinCode && errs.pinCode} hint="6 digits. You can also set it later." />
          <label className="flex gap small mt" style={{ cursor: "pointer", alignItems: "flex-start" }}><input type="checkbox" checked={!!f.marketingConsent} onChange={(e) => setF({ ...f, marketingConsent: e.target.checked })} /><span>Tell me about new stock, price drops on my wishlist and offers (email or WhatsApp). You can turn this off any time in My account.</span></label>
          <KeepSignedIn />
          {Object.keys(errs).length > 0 && Object.keys(show).length > 3 && <div className="danger-box small mb" role="alert">Please check the boxes marked in red.</div>}
          <Btn className="block" type="submit" busy={working || busy} disabled={blocked}>{placeLabel(total, shop.currency, unknownDelivery)}</Btn>
          <p className="tiny t-muted">Placing the order also makes your free account with this email (no code needed), so you can follow the order and get the invoice. Your name, mobile and address are saved for next time. {shop.name} confirms the order and sends the invoice; you pay after that{shop.upiOk || shop.upi ? ' (UPI accepted)' : ''}.</p>
        </form>
      ) : <CustomerSignIn note={note} startEmail={f.email} />}
    </div>
  );
}

/** Where the buyer is in checkout: Cart → Delivery details → Order placed. */
export function CheckoutSteps({ at }) {
  const steps = [tx('Cart'), tx('Delivery details'), tx('Order placed')];
  return (
    <ol className="co-steps" aria-label={tx('Checkout steps')}>
      {steps.map((x, k) => <li key={x} className={k < at ? 'done' : k === at ? 'on' : ''} aria-current={k === at ? 'step' : undefined}><span>{x}</span></li>)}
    </ol>
  );
}

function OrderDone({ shop, slug, order }) {
  const { me } = useApp();
  return (
    <div className="shop">
      <ShopHeader shop={shop} slug={slug} count={0} />
      <div className="shop-body narrow">
        <CheckoutSteps at={3} />
        <div className="card pad center done-card">
          <div className="done-icon order-placed-mark"><CheckCircle2 size={44} /></div>
          <h2 style={{ margin: '8px 0 2px' }}>Order {order.number} placed</h2>
          <p className="small t-muted" style={{ margin: 0 }}>Items total {money(order.total, shop.currency)}</p>
          <div className="mt"><StatusBadge s="new" /></div>
        </div>
        <OrderSteps status="new" title="What happens next" />
        <div className="muted-box small mt">{shop.name} will check your order and make the invoice. You will see it in <b>{tx('My orders')}</b>{order.emailed ? ' and get it by email' : ''}. Please pay only after the invoice comes.</div>
        {me?.user && !me.user.has_pin && <SetPinCard />}
        <div className="grid two mt">
          <Link className="btn" to={`/account/orders/${order.id}`}><FileText size={18} />{tx('My orders')}</Link>
          <Link className="btn ghost" to={`/shop/${slug}`}>{tx('Continue shopping')}</Link>
        </div>
      </div>
    </div>
  );
}

/** "Set a PIN to sign in next time" for customers who signed up without one. */
export function SetPinCard() {
  const { acceptMe } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <div className="card pad mt flex gap" style={{ alignItems: 'center' }}>
      <div className="icon-circle c-purple"><KeyRound size={20} /></div>
      <div style={{ flex: 1 }}><b>Set a PIN</b><div className="tiny t-muted">To see your orders on another phone or after signing out.</div></div>
      <button className="btn small" onClick={() => setOpen(true)}>Set PIN</button>
      {open && <React.Suspense fallback={null}><PinSheet hasPin={false} onClose={() => setOpen(false)} onDone={async () => { setOpen(false); acceptMe(await get('/auth/me')); }} /></React.Suspense>}
    </div>
  );
}

/* ---------------- my orders (customer) ---------------- */
const STATUS = { new: ['Waiting for confirmation', 'orange'], confirmed: ['Confirmed', 'blue'], shipped: ['Shipped', 'purple'], delivered: ['Delivered', 'green'], cancelled: ['Cancelled', 'red'] };
export function StatusBadge({ s, business }) {
  const [t, c] = STATUS[s] || [s, ''];
  return <span className={'pill ' + c}>{s === 'new' ? (business ? 'New – needs invoice' : t) : t}</span>;
}

export function OrderSteps({ status, invoice, preview, title }) {
  if (status === 'cancelled') return <div className="danger-box small mt" role="status">This order was cancelled.</div>;
  const steps = orderStepsOf({ status, invoice, placed: !preview });
  const now = steps.findIndex((x) => !x[1]);
  return (
    <section className="order-steps mt" aria-label={title || 'Order progress'}>
      {title && <h3 className="os-title">{title}</h3>}
      <ol className="steps">
        {steps.map(([t, done, hint], k) => (
          <li key={t} className={done ? 'done' : k === now ? 'now' : ''} aria-current={k === now ? 'step' : undefined}>
            <span className="dot" aria-hidden="true">{done ? <Check size={13} strokeWidth={3} /> : k === now ? <Clock size={13} /> : k + 1}</span>
            <span className="st-txt"><span className="st-t">{t}{done ? <span className="sr-only"> – done</span> : k === now ? <span className="sr-only"> – next</span> : ''}</span>{(k === now || preview) && <span className="st-h">{hint}</span>}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function OrderCard({ o, embedded, rated }) {
  const toast = useToast();
  const nav = useNavigate();
  const carts = useAllCarts();
  const [again, setAgain] = useState(false);
  const inv = o.invoice;
  /** "Order again": the pieces of this order that the shop still has in stock go into the cart (prices as they are now). */
  async function reorder() {
    setAgain(true);
    try {
      let added = 0; const gone = [];
      for (const l of o.lines) {
        if (!l.item_id) { gone.push(l.item_name); continue; }
        try {
          const r = await get(`/shop/${o.shop_slug}/items/${l.item_id}`);
          const it = r && r.item;
          if (it && it.inStock && Number(it.price) > 0) { carts.add({ ...it, shop: o.shop_slug }, Math.max(1, Math.round(Number(l.qty) || 1))); added++; } else gone.push(l.item_name);
        } catch (e) { gone.push(l.item_name); }
      }
      if (!added) { toast(tx('These pieces are no longer available.'), 'err'); return; }
      toast(gone.length ? tx('{n} added to the cart. Not available now: {list}', { n: added, list: gone.join(', ') }) : tx('Added to the cart'), 'ok');
      nav('/cart');
    } finally { setAgain(false); }
  }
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
          {inv.delivery > 0 && <div><span>Delivery &amp; handling</span><span>{money(inv.delivery, o.currency)}</span></div>}
          <div className="total"><span>{tx('Total')}</span><span>{money(inv.total, o.currency)}</span></div>
          {inv.paid > 0.004 && <div><span>Paid</span><span>{money(inv.paid, o.currency)}</span></div>}
          {o.status !== 'cancelled' && inv.due > 0.004 && <div className="t-orange"><span>To pay</span><span>{money(inv.due, o.currency)}</span></div>}
        </div>
      ) : o.status !== 'cancelled' && (
        <div className="wait-box mt small"><Clock size={16} /> <span>Items total <b>{money(o.items_total, o.currency)}</b>. Waiting for {o.shop} to confirm and send the invoice.</span></div>
      )}
      {o.status === 'cancelled' && <div className="warn-box red mt small"><b>This order was cancelled by {o.shop}.</b>{o.cancel_reason ? <> Reason: {o.cancel_reason}</> : null}</div>}
      {(o.courier || o.tracking_no) && o.status !== 'cancelled' && <div className="muted-box mt small">Sent by <b>{o.courier || 'courier'}</b>{o.tracking_no ? <> · tracking number <b>{o.tracking_no}</b></> : null}{o.tracking_url ? <> · <a href={o.tracking_url} target="_blank" rel="noopener noreferrer">Track parcel</a></> : null}</div>}
      {o.invoice?.credit_notes?.length > 0 && <div className="muted-box mt small">Credit notes: {o.invoice.credit_notes.map((c) => `${c.number} (${money(c.total)})`).join(', ')}</div>}
      {!embedded && <OrderSteps status={o.status} invoice={inv} />}
      {o.status === 'delivered' && (
        <div className="order-feedback mt">
          <OrderRating orderId={o.id} initial={rated} />
          {o.shop_slug && o.lines.some((l) => l.item_id) && (
            <div className="small">{tx('Review the pieces')}: {o.lines.filter((l) => l.item_id).slice(0, 4).map((l, k) => <React.Fragment key={l.item_id}>{k ? ' · ' : ''}<Link to={`/shop/${o.shop_slug}/p/${l.item_id}#reviews`}>{l.item_name}</Link></React.Fragment>)}</div>
          )}
        </div>
      )}
      <div className="flex gap mt" style={{ flexWrap: 'wrap' }}>
        {inv && <button className="btn secondary small" onClick={view}><FileText size={14} />Invoice {inv.number}</button>}
        {inv && <button className="btn ghost small" onClick={download}><Download size={14} />Download</button>}
        {pay && <a className="btn green small" href={pay}><IndianRupee size={14} />Pay {money(inv.due, o.currency)}</a>}
        {o.shop_whatsapp && <a className="btn ghost small" href={`https://wa.me/${o.shop_whatsapp}?text=${encodeURIComponent(`Namaste, about my order ${o.number}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} />Ask</a>}
        {['delivered', 'cancelled'].includes(o.status) && o.shop_slug && <Btn variant="secondary" className="small" busy={again} onClick={reorder}><ShoppingCart size={14} />{tx('Order again')}</Btn>}
        <Link className="btn ghost small" to={`/shop/${o.shop_slug}`}><Store size={14} />Shop</Link>
      </div>
    </div>
  );
}

export function MyOrders({ embedded, focus, filter }) {
  const list = useLoad(() => get('/shop/my/orders'), []);
  const ratings = useLoad(() => get('/feedback/orders').catch(() => ({})), []);
  useEffect(() => { if (focus && list.data) document.getElementById(`order-${focus}`)?.scrollIntoView({ block: 'start' }); }, [focus, list.data]);
  const rows = (list.data || []).filter((o) => (filter === 'open' ? !['delivered', 'cancelled'].includes(o.status) : filter === 'past' ? ['delivered', 'cancelled'].includes(o.status) : true));
  return (
    <div>
      {!embedded && <MessagePrefs />}
      <ErrorBox error={list.error} onRetry={list.reload} />
      {!list.data ? <SkelList n={3} /> : !rows.length ? <EmptyOrders /> : rows.map((o) => <OrderCard key={o.id} o={o} embedded={embedded} rated={(ratings.data || {})[o.id]} />)}
    </div>
  );
}

/** The customer's own choice about offers and wishlist emails. */
export function MessagePrefs() {
  const toast = useToast();
  const p = useLoad(() => get('/shop/my/prefs'), []);
  if (!p.data) return null;
  return (
    <label className="card pad mb flex gap small" style={{ cursor: 'pointer', alignItems: 'flex-start' }}>
      <input type="checkbox" checked={p.data.marketingConsent} onChange={async (e) => { try { p.setData(await put('/shop/my/prefs', { marketingConsent: e.target.checked })); toast('Saved', 'ok'); } catch (err) { toast(err, 'err'); } }} />
      <span><b>Messages from shops</b><br />Tell me about new stock, price drops on my wishlist and offers by email or WhatsApp. Order updates always come, whatever you choose here.</span>
    </label>
  );
}

function EmptyOrders({ text = 'No orders yet.' }) {
  return <div className="card pad center t-muted empty-orders"><ShoppingCart size={34} /><p style={{ margin: '6px 0 10px' }}>{text}</p><Link className="btn small" to="/">Start shopping</Link></div>;
}

/** Published invoices of the customer, to view or download. */
export function MyInvoices() {
  const toast = useToast();
  const list = useLoad(() => get('/shop/my/orders'), []);
  const rows = (list.data || []).filter((o) => o.invoice);
  const open = async (o, dl) => { try { const { blob, name } = await getBlob(`/shop/my/orders/${o.id}/pdf${dl ? '?download=1' : ''}`); await (dl ? saveFile(blob, name) : viewPdf(blob, name)); } catch (e) { toast(e, 'err'); } };
  return (
    <div>
      <ErrorBox error={list.error} onRetry={list.reload} />
      {!list.data ? <SkelList n={3} /> : !rows.length ? <EmptyOrders text="No invoices yet. An invoice comes here when the shop confirms your order." /> : (
        <div className="list">
          {rows.map((o) => (
            <div key={o.id} className="row">
              <div className="icon-circle c-blue"><FileText size={18} /></div>
              <div className="grow">
                <div className="title">{o.invoice.number} · {money(o.invoice.total, o.currency)}</div>
                <div className="sub">{o.shop} · order {o.number} · {new Date(o.invoice.published_at || o.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}{o.status !== 'cancelled' && o.invoice.due > 0.004 ? <b className="t-orange"> · to pay {money(o.invoice.due, o.currency)}</b> : ''}</div>
              </div>
              <div className="end flex gap">
                <button className="btn secondary small" onClick={() => open(o)}>View</button>
                <button className="icon-btn" aria-label={`Download ${o.invoice.number}`} onClick={() => open(o, true)}><Download size={17} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
