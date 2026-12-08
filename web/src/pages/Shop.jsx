import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Package, ShoppingCart, Plus, Minus, Trash2, MessageCircle, Phone, MapPin, Share2, ArrowLeft, Search, CheckCircle2, FileText, IndianRupee, Store, LogOut, User } from 'lucide-react';
import { get, post, getBlob } from '../api';
import { useApp } from '../store';
import { Spinner, Btn, Input, OtpInput, useToast, ErrorBox, useLoad } from '../ui';
import { share, saveFile, viewPdf, isApp } from '../native';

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

/* ---------------- shop home ---------------- */
export function ShopHome() {
  const { slug } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const cart = useCart(slug);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const d = useLoad(() => get(`/shop/${slug}`), [slug]);
  const list = useMemo(() => (d.data?.items || []).filter((i) => (!cat || i.category === cat) && (!q || [i.name, i.code, i.country, i.denomination, i.year_series, i.grade, i.serial_no].join(' ').toLowerCase().includes(q.toLowerCase()))), [d.data, q, cat]);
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
      <div className="shop-body">
        <div className="input-wrap"><Search size={18} /><input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes, coins, year, grade…" aria-label="Search" /></div>
        {d.data.categories.length > 1 && (
          <div className="chips mt">
            {[''].concat(d.data.categories).map((c) => <button key={c || 'all'} className={'chip ' + (cat === c ? 'on' : '')} onClick={() => setCat(c)}>{c || 'All'}</button>)}
          </div>
        )}
        <div className="pub-grid mt">
          {list.map((i) => (
            <div key={i.id} className="pub-card shop-card">
              <Link to={`/shop/${slug}/p/${i.id}`} className="img">{i.photos.length ? <img src={photoUrl(slug, i.photos[0])} alt={i.name} loading="lazy" /> : <Package size={40} />}</Link>
              <div className="body">
                <Link to={`/shop/${slug}/p/${i.id}`} className="small bold" style={{ color: 'var(--text)' }}>{i.name}</Link>
                <span className="tiny t-muted">{[i.grade, i.year_series].filter(Boolean).join(' · ') || i.category || ''}</span>
                <div className="flex" style={{ alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' }}>
                  <b style={{ color: 'var(--primary)' }}>{money(i.price, shop.currency)}</b>
                  {i.inStock ? <button className="btn small" aria-label={`Add ${i.name} to cart`} onClick={() => { cart.add(i); toast('Added to cart', 'ok'); }}><Plus size={16} /></button> : <span className="tiny t-red bold">Sold out</span>}
                </div>
              </div>
            </div>
          ))}
        </div>
        {!list.length && <div className="card pad center mt t-muted">No products found.</div>}
      </div>
      {cart.count > 0 && (
        <div className="shop-cartbar">
          <div className="grow"><b>{cart.count} item(s)</b><div className="small">{money(cart.cart.reduce((s, l) => s + l.qty * l.price, 0), shop.currency)}</div></div>
          <button className="btn" onClick={() => nav(`/shop/${slug}/cart`)}><ShoppingCart size={18} />View cart</button>
        </div>
      )}
    </div>
  );
}

/* ---------------- product page ---------------- */
export function ShopProduct() {
  const { slug, id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const cart = useCart(slug);
  const d = useLoad(() => get(`/shop/${slug}/items/${id}`), [slug, id]);
  const [qty, setQty] = useState(1);
  const [big, setBig] = useState(0);
  if (d.error && !d.data) return <Closed error={d.error} />;
  if (!d.data) return <Spinner />;
  const { shop, item: i } = d.data;
  const url = `${location.origin}/shop/${slug}/p/${i.id}`;
  const details = [['Code', i.code], ['Category', i.category], ['Country', i.country], ['Denomination', i.denomination], ['Year / series', i.year_series], ['Governor', i.governor],
    ['Serial no.', i.serial_no], ['Fancy', i.fancy_type], ['Grade', i.grade]].filter(([, x]) => x);
  async function shareIt() {
    const text = `${i.name} – ${money(i.price, shop.currency)}\n${url}`;
    if (!isApp() && navigator.share) { try { await navigator.share({ title: i.name, text: `${i.name} – ${money(i.price, shop.currency)}`, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    await share({ text, target: 'whatsapp' });
  }
  const inCart = cart.cart.find((l) => l.id === i.id);
  return (
    <div className="shop">
      <ShopHeader shop={shop} slug={slug} count={cart.count} back={`/shop/${slug}`} />
      <div className="shop-body narrow">
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="shop-photo">{i.photos.length ? <img src={photoUrl(slug, i.photos[big], true)} alt={i.name} /> : <Package size={64} />}</div>
          {i.photos.length > 1 && <div className="shop-thumbs">{i.photos.map((p, k) => <button key={p} className={k === big ? 'on' : ''} onClick={() => setBig(k)} aria-label={`Photo ${k + 1}`}><img src={photoUrl(slug, p)} alt="" /></button>)}</div>}
          <div className="pad">
            <h1 style={{ fontSize: 21, margin: '4px 0' }}>{i.name}</h1>
            <div className="flex gap" style={{ alignItems: 'center' }}>
              <b style={{ fontSize: 24, color: 'var(--primary)' }}>{money(i.price, shop.currency)}</b>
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
          </div>
        </div>
        <div className="grid two mt">
          <button className="btn secondary" onClick={shareIt}><Share2 size={18} />Share</button>
          {shop.whatsapp ? <a className="btn wa" href={`https://wa.me/${shop.whatsapp}?text=${encodeURIComponent(`Namaste, I am interested in ${i.name} (${i.code})\n${url}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={18} />Ask on WhatsApp</a> : <span />}
        </div>
      </div>
      {i.inStock && (
        <div className="shop-cartbar">
          <button className="btn secondary" style={{ flex: 1 }} onClick={() => { cart.add(i, qty); toast(inCart ? 'Cart updated' : 'Added to cart', 'ok'); }}><ShoppingCart size={18} />Add to cart</button>
          <button className="btn" style={{ flex: 1 }} onClick={() => { if (!inCart) cart.add(i, qty); nav(`/shop/${slug}/cart`); }}>Buy now</button>
        </div>
      )}
    </div>
  );
}

/* ---------------- sign in / register as a customer (email code) ---------------- */
export function CustomerAuth({ title = 'Sign in to order' }) {
  const { acceptMe } = useApp();
  const toast = useToast();
  const [step, setStep] = useState('email'); // email | details | code
  const [email, setEmail] = useState(() => { try { return localStorage.getItem('sh_last_email') || ''; } catch (e) { return ''; } });
  const [purpose, setPurpose] = useState('login');
  const [name, setName] = useState(''); const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { toast(e, 'err'); } finally { setBusy(false); } };
  const send = (p) => run(async () => {
    try {
      await post('/auth/otp/send', { email, purpose: p, name, phone, accountType: 'customer' });
      setPurpose(p); setStep('code'); setCode(''); toast(`Code sent to ${email}`, 'ok');
    } catch (e) {
      if (p === 'login' && e.status === 404) { setPurpose('register'); setStep('details'); return; }
      throw e;
    }
  });
  const verify = (c = code) => run(async () => acceptMe(await post('/auth/otp/verify', { email, purpose, code: c })));
  return (
    <div className="card pad">
      <h3 style={{ marginTop: 0 }}><User size={18} /> {title}</h3>
      {step === 'email' && (
        <form onSubmit={(e) => { e.preventDefault(); send('login'); }}>
          <Input label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} required placeholder="you@gmail.com" />
          <Btn className="block" busy={busy} type="submit" disabled={!/^\S+@\S+\.\S+$/.test(email)}>Continue</Btn>
          <p className="tiny t-muted">New here? We will create your account. You get a 6-digit code by email — no password needed.</p>
        </form>
      )}
      {step === 'details' && (
        <form onSubmit={(e) => { e.preventDefault(); send('register'); }}>
          <div className="muted-box small mb">New customer — please tell us your name.</div>
          <Input label="Your name *" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoFocus />
          <Input label="Mobile number" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} />
          <Btn className="block" busy={busy} type="submit" disabled={!name.trim()}>Register &amp; send code</Btn>
          <button type="button" className="btn ghost block mt" onClick={() => setStep('email')}>Change email</button>
        </form>
      )}
      {step === 'code' && (
        <div>
          <p className="small">Enter the code sent to <b>{email}</b>.</p>
          <OtpInput value={code} onChange={setCode} onComplete={verify} autoFocus />
          <Btn className="block mt" busy={busy} disabled={code.length !== 6} onClick={() => verify()}>Verify</Btn>
          <button type="button" className="btn ghost block mt" onClick={() => setStep('email')}>Change email</button>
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
                  <p className="tiny t-muted">You get the invoice by email. The shop will contact you for payment and delivery{shop.upi ? ' (UPI accepted)' : ''}.</p>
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
  const toast = useToast();
  const upi = shop.upi ? `upi://pay?pa=${encodeURIComponent(shop.upi)}&pn=${encodeURIComponent(shop.name)}&am=${Number(order.total).toFixed(2)}&cu=INR&tn=${encodeURIComponent(order.number)}` : null;
  async function invoice() { try { const { blob, name } = await getBlob(`/shop/my/orders/${order.id}/pdf`); await viewPdf(blob, name); } catch (e) { toast(e, 'err'); } }
  return (
    <div className="shop">
      <ShopHeader shop={shop} slug={slug} count={0} />
      <div className="shop-body narrow center">
        <CheckCircle2 size={64} className="t-green" style={{ marginTop: 20 }} />
        <h2>Thank you! Order {order.number} placed.</h2>
        <p>Total <b>{money(order.total, shop.currency)}</b> · Invoice {order.invoice}</p>
        <p className="small t-muted">{order.emailed ? 'The invoice has been emailed to you.' : 'You can download the invoice below.'} {shop.name} has been notified.</p>
        <div className="grid two mt">
          <button className="btn secondary" onClick={invoice}><FileText size={18} />Invoice PDF</button>
          {upi ? <a className="btn green" href={upi}><IndianRupee size={18} />Pay by UPI</a> : <Link className="btn" to="/orders">My orders</Link>}
        </div>
        {upi && <p className="small t-muted">UPI ID: <b>{shop.upi}</b></p>}
        <div className={upi ? 'grid two mt' : 'mt'}>
          {upi && <Link className="btn ghost" to="/orders">My orders</Link>}
          <Link className="btn ghost" to={`/shop/${slug}`}>Continue shopping</Link>
        </div>
      </div>
    </div>
  );
}

/* ---------------- my orders (customer) ---------------- */
const STATUS = { new: ['Placed', 'blue'], confirmed: ['Confirmed', 'purple'], shipped: ['Shipped', 'orange'], delivered: ['Delivered', 'green'], cancelled: ['Cancelled', 'red'] };
export function StatusBadge({ s }) { const [t, c] = STATUS[s] || [s, '']; return <span className={'pill ' + c}>{t}</span>; }

export function MyOrders({ embedded }) {
  const toast = useToast();
  const list = useLoad(() => get('/shop/my/orders'), []);
  async function invoice(o) { try { const { blob, name } = await getBlob(`/shop/my/orders/${o.id}/pdf`); await viewPdf(blob, name); } catch (e) { toast(e, 'err'); } }
  async function download(o) { try { const { blob, name } = await getBlob(`/shop/my/orders/${o.id}/pdf?download=1`); await saveFile(blob, name); } catch (e) { toast(e, 'err'); } }
  return (
    <div>
      <ErrorBox error={list.error} onRetry={list.reload} />
      {!list.data ? <Spinner /> : !list.data.length ? <div className="card pad center t-muted">No orders yet.</div> : list.data.map((o) => (
        <div key={o.id} className="card pad mb">
          <div className="flex gap" style={{ alignItems: 'center' }}>
            <div className="grow" style={{ flex: 1 }}><b>{o.number}</b> · {o.shop}<div className="tiny t-muted">{new Date(o.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</div></div>
            <StatusBadge s={o.status} />
          </div>
          <div className="small mt">{o.lines.map((l) => <div key={l.item_id + l.item_name}>{l.item_name} × {Number(l.qty)} — {money(l.amount, o.currency)}</div>)}</div>
          <div className="flex gap mt" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <b style={{ flex: 1 }}>{money(o.total, o.currency)}{o.status !== 'cancelled' && o.due > 0.004 ? <span className="tiny t-orange"> · {money(o.due, o.currency)} to pay</span> : ''}</b>
            {o.txn_id && <button className="btn secondary small" onClick={() => invoice(o)}><FileText size={14} />Invoice</button>}
            {o.txn_id && !embedded && <button className="btn ghost small" onClick={() => download(o)}>Save</button>}
            {o.upi_id && o.status !== 'cancelled' && o.due > 0.004 && <a className="btn green small" href={`upi://pay?pa=${encodeURIComponent(o.upi_id)}&pn=${encodeURIComponent(o.shop)}&am=${Number(o.due).toFixed(2)}&cu=INR&tn=${encodeURIComponent(o.number)}`}><IndianRupee size={14} />Pay</a>}
            <Link className="btn ghost small" to={`/shop/${o.shop_slug}`}>Shop</Link>
          </div>
        </div>
      ))}
    </div>
  );
}
