import React, { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ShoppingCart, Trash2, Minus, Plus, Package, Handshake, Check, Star, Store, Camera, Crown, Clock, Boxes, CalendarDays, Sparkles,
  BadgeIndianRupee, ChevronRight, ShieldCheck, Megaphone, FileText
} from 'lucide-react';
import { get, post, put, del as apiDel } from '../api';
import { useApp } from '../store';
import { Btn, Spinner, useLoad, useToast, useConfirm, ErrorBox, useAction } from '../ui';
import { Layout, TopBar } from '../components';
import { useAllCarts, money, photoUrl } from './Shop';
import { PartnerSheet } from './Account';
import { ShopLogo } from './Store';
import { cartTotals } from '../lib/catalog';

const fmtDate = (d) => (d ? new Date(String(d).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export function PlainTop({ title, back = '/' }) {
  const nav = useNavigate();
  return (
    <header className="shop-top">
      <button className="icon-btn light" aria-label="Back" onClick={() => (window.history.length > 1 ? nav(-1) : nav(back))}><ArrowLeft size={20} /></button>
      <span className="shop-name">{title}</span>
    </header>
  );
}

/* ---------------- /cart: carts of several partner shops (each shop gets its own order) ---------------- */
export function AllCartsPage() {
  const cart = useAllCarts();
  const m = useLoad(() => get('/market').catch(() => ({ shops: [] })), []);
  const shopBy = new Map((m.data?.shops || []).map((s) => [s.slug, s]));
  return (
    <div className="shop">
      <PlainTop title="Your cart" />
      <div className="shop-body narrow">
        {!cart.carts.length ? (
          <div className="card pad center"><ShoppingCart size={40} className="t-muted" /><p><b>Your cart is empty.</b></p><Link className="btn" to="/">Shop now</Link></div>
        ) : (
          <>
            {cart.carts.length > 1 && <div className="muted-box small mb">Your cart has products from <b>{cart.carts.length} shops</b>. Each shop confirms and sends its own invoice, so place one order per shop.</div>}
            {cart.carts.map((c) => {
              const s = shopBy.get(c.slug) || { slug: c.slug, name: 'Shop', currency: '₹' };
              const sums = cartTotals(c.lines, s.delivery);
              return (
                <section key={c.slug} className="card mb cart-shop">
                  <div className="cart-shop-head"><ShopLogo shop={s} size={36} /><b className="grow">{s.name}</b><span className="small t-muted">{c.lines.length} item{c.lines.length === 1 ? '' : 's'}</span></div>
                  {c.lines.map((l) => (
                    <div key={l.id} className="cart-line">
                      <span className="img">{l.photo ? <img src={photoUrl(c.slug, l.photo)} alt="" /> : <Package size={22} />}</span>
                      <div className="grow" style={{ minWidth: 0 }}><div className="bold clamp2">{l.name}</div><div className="small t-muted">{money(l.price, s.currency)}</div></div>
                      <div className="qty-box sm">
                        <button onClick={() => cart.setQty(c.slug, l.id, l.qty - 1)} disabled={l.qty <= 1} aria-label="Less"><Minus size={14} /></button><b>{l.qty}</b>
                        <button onClick={() => cart.setQty(c.slug, l.id, l.qty + 1)} disabled={l.qty >= (l.stock || 1)} aria-label="More"><Plus size={14} /></button>
                      </div>
                      <button className="icon-btn" onClick={() => cart.remove(c.slug, l.id)} aria-label={`Remove ${l.name}`}><Trash2 size={17} /></button>
                    </div>
                  ))}
                  <div className="cart-shop-sum">
                    <div className="cs-row"><span>Items</span><span>{money(sums.subtotal, s.currency)}</span></div>
                    <div className="cs-row"><span>Delivery</span>{sums.delivery == null ? <span className="t-muted small">confirmed on the invoice</span> : <span>{sums.free ? <b className="t-green">Free</b> : money(sums.delivery, s.currency)}</span>}</div>
                    {s.delivery?.time && <div className="tiny t-muted">{s.delivery.time}</div>}
                  </div>
                  <div className="cart-shop-foot"><span>{sums.total == null ? 'Total (without delivery)' : 'Total'} <b>{money(sums.total == null ? sums.subtotal : sums.total, s.currency)}</b></span><Link className="btn" to={`/shop/${c.slug}/cart`}>Checkout<ChevronRight size={17} /></Link></div>
                </section>
              );
            })}
            {cart.carts.length > 1 && (() => {
              const all = cart.carts.map((c) => { const s = shopBy.get(c.slug) || {}; return cartTotals(c.lines, s.delivery); });
              const unknown = all.some((x) => x.total == null);
              const sum = all.reduce((a, x) => a + (x.total == null ? x.subtotal : x.total), 0);
              const cur = (shopBy.get(cart.carts[0].slug) || {}).currency || '₹';
              return <div className="card pad mb cs-row cs-total" role="status"><b>{unknown ? 'All shops (without some delivery)' : 'All shops together'}</b><b>{money(sum, cur)}</b></div>;
            })()}
            <Link className="btn ghost block" to="/">Continue shopping</Link>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- /partner: become a partner, with the admin's plans ---------------- */
const PERKS = [
  [Store, 'Your own shop', 'Your logo and shop name on every product'],
  [Sparkles, 'On the home page', 'Customers see your products with everyone else’s'],
  [FileText, 'Orders & invoices', 'GST invoice, PDF, WhatsApp share'],
  [Boxes, 'Stock, bills, khata', 'Everything for the shop in one app'],
  [Megaphone, 'AI posts', 'Facebook & Instagram posts made for you']
];

export function PlanCard({ p, action, current }) {
  return (
    <article className={'plan-card' + (p.highlight ? ' hot' : '') + (current ? ' current' : '')}>
      {p.highlight && <span className="plan-ribbon"><Star size={13} />Popular</span>}
      {current && <span className="plan-ribbon now"><Check size={13} />Your plan</span>}
      <h3>{p.name}</h3>
      <div className="plan-price"><b>{inr(p.price)}</b><span>/ {p.days === 365 ? 'year' : p.days === 30 ? 'month' : `${p.days} days`}</span></div>
      {p.description && <p className="small t-muted">{p.description}</p>}
      <ul>
        <li><Boxes size={15} />{p.max_products ? <>Up to <b>{p.max_products}</b> products</> : <b>Unlimited products</b>}</li>
        <li><CalendarDays size={15} />{p.days} days</li>
        {(p.features || []).map((f) => <li key={f}><Check size={15} />{f}</li>)}
      </ul>
      {action}
    </article>
  );
}

export function BecomePartnerPage() {
  const { me, settings } = useApp();
  const toast = useToast();
  const nav = useNavigate();
  const d = useLoad(() => get('/market/plans'), []);
  const [sheet, setSheet] = useState(null);
  const plans = d.data?.plans || [];
  const name = settings?.branding?.appName || '';
  const pending = me?.partner?.status === 'pending' && !me?.business;
  function choose(p) {
    if (!me?.user) return nav(`/login?partner=1${p ? `&plan=${p.id}` : ''}`);
    if (me.business) return nav('/settings/plan');
    setSheet({ planId: p ? p.id : '' });
    return null;
  }
  return (
    <div className="shop">
      <PlainTop title="Become a partner" />
      <section className="partner-hero">
        <div className="partner-hero-in">
          <span className="hero-kicker"><Handshake size={15} /> Sell with {name}</span>
          <h1>Sell your notes &amp; coins to collectors across India</h1>
          <p>Open your shop on {name}. Your products show on the home page with your logo and shop name. We send you the orders; you confirm them and send the invoice.</p>
          {pending && <div className="partner-wait"><Clock size={16} /> Your request is waiting for the admin’s approval.</div>}
        </div>
      </section>
      <div className="shop-body">
        <div className="perk-grid">
          {PERKS.map(([I, t, x]) => <div key={t} className="perk"><span className="icon-circle c-blue"><I size={18} /></span><div><b>{t}</b><div className="small t-muted">{x}</div></div></div>)}
        </div>
        <h2 className="section-title">Plans</h2>
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!d.data ? <Spinner /> : plans.length ? (
          <div className="plan-grid">
            {plans.map((p) => (
              <PlanCard key={p.id} p={p} action={<button className={'btn block' + (p.highlight ? '' : ' secondary')} onClick={() => choose(p)}>{me?.business ? 'See my plan' : 'Choose ' + p.name}</button>} />
            ))}
          </div>
        ) : (
          <div className="card pad center"><p className="t-muted">Plans will be shared by the admin after you register.</p></div>
        )}
        <div className="card pad mt center">
          <p style={{ marginTop: 0 }}><b>Not sure which plan?</b><br /><span className="small t-muted">Register now; the admin will call you and start the right plan.</span></p>
          <button className="btn" onClick={() => choose(null)}><Handshake size={17} />{me?.business ? 'Open my plan' : 'Register as a partner'}</button>
        </div>
        <p className="tiny t-muted center mt"><ShieldCheck size={13} /> Your shop opens after the admin approves it. You pay for the plan to the admin directly.</p>
      </div>
      {sheet && <PartnerSheet planId={sheet.planId} onClose={() => setSheet(null)} />}
    </div>
  );
}

/* ---------------- More → My plan (partner) ---------------- */
export function MyPlanPage() {
  const { me } = useApp();
  const d = useLoad(() => get('/plan'), []);
  const [busy, run] = useAction();
  const owner = me?.role === 'owner';
  if (!d.data) return <Layout><TopBar title="My plan" back="/more" /><div className="page narrow"><ErrorBox error={d.error} onRetry={d.reload} />{!d.error && <Spinner />}</div></Layout>;
  const x = d.data;
  const s = x.subscription;
  const pct = x.limit ? Math.min(100, Math.round((x.used / x.limit) * 100)) : 0;
  return (
    <Layout>
      <TopBar title="My plan" back="/more" />
      <div className="page narrow">
        <div className={'card pad mb plan-now' + (s?.expired ? ' expired' : '')}>
          <div className="flex gap" style={{ alignItems: 'center' }}>
            <span className="icon-circle c-orange"><Crown size={20} /></span>
            <div className="grow">
              {x.unlimited ? <><b>Admin business</b><div className="small t-muted">No plan needed, no product limit.</div></>
                : s ? <><b>{s.plan_name}</b><div className="small t-muted">{fmtDate(s.starts_on)} – {fmtDate(s.ends_on)}</div></>
                  : <><b>No plan yet</b><div className="small t-muted">Choose a plan below; the admin starts it.</div></>}
            </div>
            {s && !x.unlimited && <span className={'pill ' + (s.expired ? 'red' : s.days_left <= 7 ? 'orange' : 'green')}>{s.expired ? 'Ended' : `${s.days_left + 1} day${s.days_left ? 's' : ''} left`}</span>}
          </div>
          {!x.unlimited && (
            <div className="mt">
              <div className="flex" style={{ justifyContent: 'space-between' }}><span className="small">Products</span><b className="small">{x.used}{x.limit ? ` / ${x.limit}` : ' · no limit'}</b></div>
              {x.limit > 0 && <div className="meter"><i style={{ width: pct + '%' }} className={pct >= 100 ? 'full' : pct >= 85 ? 'warn' : ''} /></div>}
              {x.limit > 0 && x.used >= x.limit && <div className="warn-box small mt">You have reached your product limit. Ask for a bigger plan below to add more.</div>}
            </div>
          )}
          {s?.expired && x.hiddenWhenExpired && <div className="warn-box small mt">Your plan has ended, so your products are not shown on the home page. Ask the admin to renew it.</div>}
          {s && !s.paid && !s.expired && <div className="muted-box small mt"><BadgeIndianRupee size={14} /> Payment of {inr(s.price)} is pending with the admin.</div>}
          {s && (s.features || []).length > 0 && <ul className="plan-feats">{s.features.map((f) => <li key={f}><Check size={14} />{f}</li>)}</ul>}
        </div>
        {x.request && <div className="muted-box mb"><Clock size={15} /> You asked for <b>{x.request.plan_name}</b> on {fmtDate(x.request.created_at)}. The admin will start it after payment.</div>}
        {!x.unlimited && (x.plans || []).length > 0 && (
          <>
            <h3 className="section-title">Plans</h3>
            <div className="plan-grid">
              {x.plans.map((p) => (
                <PlanCard key={p.id} p={p} current={s && !s.expired && s.plan_id === p.id} action={owner
                  ? <Btn className={'block' + (p.highlight ? '' : ' secondary')} busy={busy} disabled={x.request?.plan_id === p.id} onClick={async () => { const r = await run(() => post('/plan/request', { planId: p.id }), 'Request sent to the admin'); if (r) d.setData({ ...x, ...r }); }}>
                      {x.request?.plan_id === p.id ? 'Asked' : s && !s.expired && s.plan_id === p.id ? 'Renew' : 'Ask for this plan'}</Btn>
                  : null} />
              ))}
            </div>
            {!owner && <p className="small t-muted">Only the business owner can ask for a plan.</p>}
          </>
        )}
      </div>
    </Layout>
  );
}

/* ---------------- Business details → Shop logo ---------------- */
export function ShopLogoPicker({ biz, onChange }) {
  const toast = useToast();
  const confirm = useConfirm();
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const logo = biz.logo_version ? `/api/shop/${biz.shop_slug}/logo?v=${biz.logo_version}` : null;
  async function pick(file) {
    if (!file) return;
    setBusy(true);
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('This file is not a picture.')); i.src = url; });
      const c = document.createElement('canvas'); c.width = c.height = 320;
      const k = Math.min(320 / img.naturalWidth, 320 / img.naturalHeight);
      const w = img.naturalWidth * k; const h = img.naturalHeight * k;
      c.getContext('2d').drawImage(img, (320 - w) / 2, (320 - h) / 2, w, h); // whole logo, transparent around it
      URL.revokeObjectURL(url);
      onChange(await put('/business/logo', { image: c.toDataURL('image/png') }));
      toast('Logo saved', 'ok');
    } catch (e) { toast(e, 'err'); } finally { setBusy(false); if (ref.current) ref.current.value = ''; }
  }
  async function remove() {
    if (!await confirm({ title: 'Remove the shop logo?', ok: 'Remove', danger: true })) return;
    try { onChange(await apiDel('/business/logo')); } catch (e) { toast(e, 'err'); }
  }
  return (
    <div className="field">
      <label>Shop logo</label>
      <div className="logo-pick">
        <button type="button" className="logo-pick-btn" onClick={() => ref.current?.click()} disabled={busy} aria-label="Choose shop logo">
          <ShopLogo shop={{ name: biz.name, slug: biz.shop_slug, logo }} size={72} />
          <span className="avatar-cam">{busy ? <span className="spin" /> : <Camera size={15} />}</span>
        </button>
        <div>
          <div className="small t-muted">Shown with your products on the home page and on your shop page.</div>
          <div className="flex gap mt">
            <button type="button" className="btn ghost small" onClick={() => ref.current?.click()} disabled={busy}><Camera size={15} />{logo ? 'Change' : 'Add logo'}</button>
            {logo && <button type="button" className="btn ghost small t-red" onClick={remove}><Trash2 size={15} />Remove</button>}
          </div>
        </div>
      </div>
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
    </div>
  );
}
