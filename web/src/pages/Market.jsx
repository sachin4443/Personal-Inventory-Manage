import { t as tx } from '../lib/i18n';
import React, { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ShoppingCart, Trash2, Minus, Plus, Package, Handshake, Check, Star, Store, Camera, Crown, Clock, Boxes, CalendarDays, Sparkles,
  BadgeIndianRupee, ChevronRight, ShieldCheck, Megaphone, FileText, AlertTriangle, RefreshCw, Download, History
} from 'lucide-react';
import { get, post, put, del as apiDel, getBlob } from '../api';
import { viewPdf, saveFile } from '../native';
import { useApp } from '../store';
import { Btn, Spinner, useLoad, useToast, useConfirm, ErrorBox, useAction } from '../ui';
import { Layout, TopBar } from '../components';
import { useAllCarts, money, photoUrl, SumRows } from './Shop';
import { PartnerSheet } from './Account';
import { ShopLogo } from './Store';
import { cartTotals } from '../lib/catalog';

const fmtDate = (d) => (d ? new Date(String(d).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

import { PlainTop } from '../components';
export { PlainTop };

/* ---------------- /cart: carts of several partner shops (each shop gets its own order) ---------------- */
export function AllCartsPage() {
  const cart = useAllCarts();
  const m = useLoad(() => get('/market').catch(() => ({ shops: [] })), []);
  const shopBy = new Map((m.data?.shops || []).map((s) => [s.slug, s]));
  return (
    <div className="shop">
      <PlainTop title={tx('Your cart')} />
      <div className="shop-body narrow">
        {!cart.carts.length ? (
          <div className="card pad center"><ShoppingCart size={40} className="t-muted" /><p><b>{tx('Your cart is empty.')}</b></p><Link className="btn" to="/">Shop now</Link></div>
        ) : (
          <>
            {cart.carts.length > 1 && <div className="muted-box small mb">Your cart has products from <b>{cart.carts.length} shops</b>. Each shop confirms and sends its own invoice, so place one order per shop.</div>}
            {cart.carts.map((c) => {
              const s = shopBy.get(c.slug) || { slug: c.slug, name: 'Shop', currency: '₹' };
              const sums = cartTotals(c.lines, s.delivery, s.gst);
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
                    <SumRows sums={sums} cur={s.currency} d={s.delivery} />
                  </div>
                  <div className="cart-shop-foot"><span>{sums.total == null ? 'Total (without delivery)' : 'Total'} <b>{money(sums.total == null ? sums.subtotal + sums.gst.amount : sums.total, s.currency)}</b></span><Link className="btn" to={`/shop/${c.slug}/cart`}>{tx('Checkout')}<ChevronRight size={17} /></Link></div>
                </section>
              );
            })}
            {cart.carts.length > 1 && (() => {
              const all = cart.carts.map((c) => { const s = shopBy.get(c.slug) || {}; return cartTotals(c.lines, s.delivery, s.gst); });
              const unknown = all.some((x) => x.total == null);
              const sum = all.reduce((a, x) => a + (x.total == null ? x.subtotal + x.gst.amount : x.total), 0);
              const cur = (shopBy.get(cart.carts[0].slug) || {}).currency || '₹';
              return <div className="card pad mb cs-row cs-total" role="status"><b>{unknown ? 'All shops (without some delivery)' : 'All shops together'}</b><b>{money(sum, cur)}</b></div>;
            })()}
            <Link className="btn ghost block" to="/">{tx('Continue shopping')}</Link>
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

/** Price shown for a plan in the chosen billing: yearly falls back to monthly when the plan has no yearly price. */
export function planPrice(p, billing) {
  if (billing === 'yearly' && Number(p.price_year) > 0) return { amount: Number(p.price_year), per: 'year', save: Math.max(0, Math.round(Number(p.price) * 12 - Number(p.price_year))) };
  return { amount: Number(p.price), per: p.days === 365 ? 'year' : p.days === 30 ? 'month' : `${p.days} days`, save: 0 };
}
const SUPPORT = { email: 'Email', chat: 'Chat', phone: 'Phone', dedicated: 'Dedicated manager' };
const ANALYTICS = { basic: 'Basic', standard: 'Standard', advanced: 'Advanced', full: 'Full' };

export function PlanCard({ p, action, current, billing = 'monthly' }) {
  const pr = planPrice(p, billing);
  return (
    <article className={'plan-card' + (p.highlight ? ' hot' : '') + (current ? ' current' : '')}>
      {p.highlight && <span className="plan-ribbon"><Star size={13} />Popular</span>}
      {current && <span className="plan-ribbon now"><Check size={13} />Your plan</span>}
      <h3>{p.name}</h3>
      <div className="plan-price"><b>{inr(pr.amount)}</b><span>/ {pr.per}</span></div>
      {pr.save > 0 && <div className="plan-save">Save {inr(pr.save)} a year</div>}
      {p.trial_days > 0 && <div className="tiny t-muted">{p.trial_days}-day free trial</div>}
      {p.description && <p className="small t-muted">{p.description}</p>}
      <ul>
        <li><Boxes size={15} />{p.max_products ? <>Up to <b>{p.max_products}</b> products</> : <b>Unlimited products</b>}</li>
        {(p.features || []).filter((f) => !/listings$/i.test(f)).map((f) => <li key={f}><Check size={15} />{f}</li>)}
      </ul>
      {action}
    </article>
  );
}

/** Side-by-side comparison of every plan (rows = what you get). Only shows rows where the plans differ or say something. */
export function PlanCompare({ plans, billing }) {
  if (plans.length < 2) return null;
  const yes = (x) => (x ? <Check size={16} className="t-green" aria-label="Yes" /> : <span className="t-muted" aria-label="No">—</span>);
  const rows = [
    ['Price', (p) => { const pr = planPrice(p, billing); return <b>{inr(pr.amount)}<span className="tiny t-muted"> / {pr.per}</span></b>; }],
    ['Active listings', (p) => (p.max_products ? p.max_products : 'Unlimited')],
    ['Photos per product', (p) => (p.photos_per_item ? p.photos_per_item : 'No limit')],
    ['Home page visibility', (p) => (p.boost ? `Boost ${p.boost}/100` : 'Standard')],
    ['Featured products', (p) => p.featured_slots || '—'],
    ...(plans.some((p) => p.commission_pct !== undefined) ? [['Commission', (p) => `${Number(p.commission_pct || 0)}%`]] : []),
    ['Shop report', (p) => ANALYTICS[p.analytics] || p.analytics || '—'],
    ['Verified badge', (p) => yes(p.verified_badge)],
    ['Shop customisation', (p) => yes(p.customization)],
    ['Support', (p) => SUPPORT[p.support] || p.support || '—'],
    ['Free trial', (p) => (p.trial_days ? `${p.trial_days} days` : '—')]
  ];
  return (
    <div className="table-wrap plan-compare-wrap mt">
      <table className="table plan-compare">
        <caption className="sr-only">Compare plans</caption>
        <thead><tr><th scope="col">What you get</th>{plans.map((p) => <th key={p.id} scope="col" className={p.highlight ? 'hot' : ''}>{p.name}</th>)}</tr></thead>
        <tbody>{rows.map(([label, f]) => <tr key={label}><th scope="row">{label}</th>{plans.map((p) => <td key={p.id} className={p.highlight ? 'hot' : ''}>{f(p)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Monthly / Yearly switch (only when at least one plan has a yearly price). */
export function BillingToggle({ plans, value, onChange }) {
  if (!plans.some((p) => Number(p.price_year) > 0)) return null;
  const save = Math.max(0, ...plans.filter((p) => Number(p.price_year) > 0).map((p) => Math.round(100 - (100 * Number(p.price_year)) / (Number(p.price) * 12))));
  return (
    <div className="bill-toggle" role="radiogroup" aria-label="Billing">
      {[['monthly', 'Monthly'], ['yearly', save > 0 ? `Yearly · save up to ${save}%` : 'Yearly']].map(([k, t]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{t}</button>
      ))}
    </div>
  );
}

export function BecomePartnerPage() {
  const { me, settings } = useApp();
  const toast = useToast();
  const nav = useNavigate();
  const d = useLoad(() => get('/market/plans'), []);
  const [sheet, setSheet] = useState(null);
  const [billing, setBilling] = useState('monthly');
  const plans = d.data?.plans || [];
  const name = settings?.branding?.appName || '';
  const pending = me?.partner?.status === 'pending' && !me?.business;
  function choose(p) {
    const bill = p && billing === 'yearly' && Number(p.price_year) > 0 ? 'yearly' : 'monthly';
    if (!me?.user) return nav(`/login?partner=1${p ? `&plan=${p.id}&billing=${bill}` : ''}`);
    if (me.business) return nav('/settings/plan');
    setSheet({ planId: p ? p.id : '', billing: bill });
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
          <>
            <BillingToggle plans={plans} value={billing} onChange={setBilling} />
            <div className="plan-grid">
              {plans.map((p) => (
                <PlanCard key={p.id} p={p} billing={billing} action={<button className={'btn block' + (p.highlight ? '' : ' secondary')} onClick={() => choose(p)}>{me?.business ? 'See my plan' : 'Choose ' + p.name}</button>} />
              ))}
            </div>
            <PlanCompare plans={plans} billing={billing} />
            {plans.some((p) => p.trial_days > 0) && <p className="small t-muted center mt">Free trial: the admin starts it when your shop is approved, once per partner. No payment details are asked for.</p>}
          </>
        ) : (
          <div className="card pad center"><p className="t-muted">Plans will be shared by the admin after you register.</p></div>
        )}
        <div className="card pad mt center">
          <p style={{ marginTop: 0 }}><b>Not sure which plan?</b><br /><span className="small t-muted">Register now; the admin will call you and start the right plan.</span></p>
          <button className="btn" onClick={() => choose(null)}><Handshake size={17} />{me?.business ? 'Open my plan' : 'Register as a partner'}</button>
        </div>
        <p className="tiny t-muted center mt"><ShieldCheck size={13} /> Your shop opens after the admin approves it. You pay for the plan to the admin directly.</p>
      </div>
      {sheet && <PartnerSheet planId={sheet.planId} billing={sheet.billing} onClose={() => setSheet(null)} />}
    </div>
  );
}

/* ---------------- More → My plan (partner) ---------------- */
export function MyPlanPage() {
  const { me } = useApp();
  const d = useLoad(() => get('/plan'), []);
  const [busy, run] = useAction();
  const owner = me?.role === 'owner';
  const [billing, setBilling] = useState(null);
  const hist = useLoad(() => get('/plan/history').catch(() => []), []);
  const toast = useToast();
  if (!d.data) return <Layout><TopBar title="My plan" back="/more" /><div className="page narrow"><ErrorBox error={d.error} onRetry={d.reload} />{!d.error && <Spinner />}</div></Layout>;
  const x = d.data;
  const s = x.subscription;
  const pct = x.limit ? Math.min(100, Math.round((x.used / x.limit) * 100)) : 0;
  const cycle = billing || (s && ['monthly', 'yearly'].includes(s.billing) ? s.billing : 'monthly');
  const ask = async (planId, b, label) => { const r = await run(() => post('/plan/request', { planId, billing: b }), label || 'Request sent to the admin'); if (r) d.setData({ ...x, ...r }); };
  const renewCycle = s && s.billing === 'yearly' ? 'yearly' : 'monthly';
  const ending = s && !x.unlimited && !s.expired && !s.in_grace && s.days_left != null && s.days_left <= 7;
  const pdf = async (id, download) => { try { const { blob, name } = await getBlob(`/plan/statement/${id}.pdf${download ? '?download=1' : ''}`); if (download) await saveFile(blob, name); else await viewPdf(blob, name); } catch (e) { toast(e, 'err'); } };
  return (
    <Layout>
      <TopBar title="My plan" back="/more" />
      <div className="page narrow">
        {s && !x.unlimited && (s.in_grace || ending || s.expired) && (
          <div className={'plan-alert mb ' + (s.expired ? 'red' : s.in_grace ? 'orange' : 'gold')} role="status">
            <AlertTriangle size={20} aria-hidden="true" />
            <div className="grow">
              <b>{s.expired ? 'Your plan has ended' : s.in_grace ? `Your plan ended on ${fmtDate(s.ends_on)}` : s.days_left === 0 ? 'Your plan ends today' : `Your plan ends on ${fmtDate(s.ends_on)} (${s.days_left + 1} days left)`}</b>
              <div className="small">{s.expired
                ? `Your shop now has the free limit${x.defaultLimit ? ` of ${x.defaultLimit} products` : ''}. Nothing was deleted – renew to get everything back.`
                : s.in_grace ? `You keep your plan until ${fmtDate(s.grace_ends_on)} (grace days). After that your shop moves to the free limit. Nothing is ever deleted.`
                  : 'Renew now so your shop keeps its limits and home-page place without a break.'}{x.renewOffer ? ` ${x.renewOffer}` : ''}</div>
            </div>
            {owner && s.plan_id && <Btn className="small" busy={busy} disabled={x.request?.plan_id === s.plan_id} onClick={() => ask(s.plan_id, renewCycle, 'Renewal request sent to the admin')}><RefreshCw size={14} />{x.request?.plan_id === s.plan_id ? 'Asked' : 'Renew'}</Btn>}
          </div>
        )}
        <div className={'card pad mb plan-now' + (s?.expired ? ' expired' : '')}>
          <div className="flex gap" style={{ alignItems: 'center' }}>
            <span className="icon-circle c-orange"><Crown size={20} /></span>
            <div className="grow">
              {x.unlimited ? <><b>Admin business</b><div className="small t-muted">No plan needed, no product limit.</div></>
                : s ? <><b>{s.plan_name}</b>{s.billing && s.billing !== 'custom' && <span className="pill gray" style={{ marginLeft: 6 }}>{s.billing === 'trial' ? 'Free trial' : s.billing === 'yearly' ? 'Yearly' : 'Monthly'}</span>}<div className="small t-muted">{fmtDate(s.starts_on)} – {fmtDate(s.ends_on)}</div></>
                  : <><b>No plan yet</b><div className="small t-muted">Choose a plan below; the admin starts it.</div></>}
            </div>
            {s && !x.unlimited && <span className={'pill ' + (s.expired ? 'red' : s.days_left <= 7 ? 'orange' : 'green')}>{s.expired ? 'Ended' : `${s.days_left + 1} day${s.days_left ? 's' : ''} left`}</span>}
          </div>
          {!x.unlimited && (
            <div className="mt">
              <div className="flex" style={{ justifyContent: 'space-between' }}><span className="small">Products</span><b className="small">{x.used}{x.limit ? ` / ${x.limit}` : ' · no limit'}</b></div>
              {x.limit > 0 && <div className="meter"><i style={{ width: pct + '%' }} className={pct >= 100 ? 'full' : pct >= 85 ? 'warn' : ''} /></div>}
              {x.limit > 0 && x.used >= x.limit && <div className="warn-box small mt">You have reached your product limit. Ask for a bigger plan below to add more.</div>}
              {x.limit > 0 && x.used < x.limit && pct >= 80 && <div className="muted-box small mt">You have used {x.used} of {x.limit} products. <a href="#plans">Upgrade</a> before you run out.</div>}
            </div>
          )}
          {s?.expired && x.hiddenWhenExpired && <div className="warn-box small mt">Your plan has ended, so your products are not shown on the home page. Ask the admin to renew it.</div>}
          {s && !s.paid && !s.expired && <div className="muted-box small mt"><BadgeIndianRupee size={14} /> Payment of {inr(s.price)} is pending with the admin.</div>}
          {s && s.perks && Object.keys(s.perks).length > 0 && !x.unlimited && (
            <div className="plan-perks mt">
              {s.perks.photos_per_item > 0 && <span className="pill gray">{s.perks.photos_per_item} photos per product</span>}
              {s.perks.featured_slots > 0 && <span className="pill gray">{s.perks.featured_slots} featured product{s.perks.featured_slots > 1 ? 's' : ''}</span>}
              {s.perks.verified_badge && <span className="pill green">Verified badge</span>}
              {s.perks.boost > 0 && <span className="pill gray">Home page boost {s.perks.boost}/100</span>}
            </div>
          )}
          {s && (s.features || []).length > 0 && <ul className="plan-feats">{s.features.map((f) => <li key={f}><Check size={14} />{f}</li>)}</ul>}
        </div>
        {x.request && <div className="muted-box mb"><Clock size={15} /> You asked for <b>{x.request.plan_name}</b> on {fmtDate(x.request.created_at)}. The admin will start it after payment.</div>}
        {!x.unlimited && (x.plans || []).length > 0 && (
          <>
            <h3 className="section-title" id="plans">Plans</h3>
            <BillingToggle plans={x.plans} value={cycle} onChange={setBilling} />
            <div className="plan-grid">
              {x.plans.map((p) => (
                <PlanCard key={p.id} p={p} billing={cycle} current={s && !s.expired && s.plan_id === p.id} action={owner
                  ? (() => {
                    const b = cycle === 'yearly' && Number(p.price_year) > 0 ? 'yearly' : 'monthly';
                    const mine = s && !s.expired && s.plan_id === p.id;
                    const rank = (q) => Number(q.price) || 0;
                    const curPlan = s && x.plans.find((q) => q.id === s.plan_id);
                    const label = x.request?.plan_id === p.id ? 'Asked'
                      : mine ? (s.billing && s.billing !== b && ['monthly', 'yearly'].includes(b) ? `Switch to ${b}` : 'Renew')
                        : curPlan && !s.expired ? (rank(p) > rank(curPlan) ? 'Upgrade' : 'Downgrade') : 'Ask for this plan';
                    return <Btn className={'block' + (p.highlight ? '' : ' secondary')} busy={busy} disabled={x.request?.plan_id === p.id} onClick={() => ask(p.id, b)}>{label}</Btn>;
                  })()
                  : null} />
              ))}
            </div>
            {!owner && <p className="small t-muted">Only the business owner can ask for a plan.</p>}
          </>
        )}
        {!x.unlimited && (hist.data || []).length > 0 && (
          <section className="mt" aria-labelledby="plan-hist-h">
            <h3 className="section-title" id="plan-hist-h"><span><History size={16} aria-hidden="true" /> Plan history</span></h3>
            <div className="list">
              {hist.data.map((h) => (
                <div key={h.id} className="row plan-hist">
                  <div className="grow">
                    <div className="title">{h.plan_name} <span className={'pill ' + ({ active: 'green', upcoming: 'gray', ended: 'gray', cancelled: 'red' }[h.state])}>{{ active: 'Current', upcoming: 'Starts later', ended: 'Ended', cancelled: 'Cancelled' }[h.state]}</span></div>
                    <div className="sub">{fmtDate(h.starts_on)} – {fmtDate(h.ends_on)} · {{ monthly: 'Monthly', yearly: 'Yearly', trial: 'Free trial' }[h.billing] || 'Custom'} · {inr(h.price)} · {h.paid ? 'Paid' : 'Payment pending'}</div>
                  </div>
                  {owner && <>
                    <button type="button" className="icon-btn" aria-label={`View statement for ${h.plan_name}, ${fmtDate(h.starts_on)}`} onClick={() => pdf(h.id)}><FileText size={17} /></button>
                    <button type="button" className="icon-btn" aria-label={`Download statement for ${h.plan_name}, ${fmtDate(h.starts_on)}`} onClick={() => pdf(h.id, true)}><Download size={17} /></button>
                  </>}
                </div>
              ))}
            </div>
            <p className="tiny t-muted">A plan statement is a record of your plan and payment. It is not a tax invoice.</p>
          </section>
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
            {logo && <button type="button" className="btn ghost small t-red" onClick={remove}><Trash2 size={15} />{tx('Remove')}</button>}
          </div>
        </div>
      </div>
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
    </div>
  );
}
