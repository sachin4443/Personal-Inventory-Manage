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
    clear() { save([]); },
    replace: save
  };
}

export const money = (n, cur = '₹') => cur + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const photoUrl = (slug, id, full) => `/api/shop/${slug}/photo/${id}${full ? '?full=1' : ''}`;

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

export function Closed({ error }) {
  return <div className="auth"><div className="auth-card center"><img className="auth-logo" src="/brand/logo.png" alt="" /><div className="card"><Store size={28} /><p><b>{error?.message || 'This shop is not available.'}</b></p></div></div></div>;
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
