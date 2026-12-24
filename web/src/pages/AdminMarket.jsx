import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowUp, ArrowDown, Eye, EyeOff, Crown, Plus, Pencil, Trash2, Package, Clock, CheckCircle2, AlertTriangle, BadgeIndianRupee, Save, Star, RotateCcw, Ban, Store
} from 'lucide-react';
import { get, post, put, del as apiDel } from '../api';
import { Btn, Input, Sheet, Seg, Switch, Spinner, ErrorBox, useLoad, useAction, useConfirm } from '../ui';
import { Layout, TopBar } from '../components';
import { ShopLogo } from './Store';
import { photoUrl } from './Shop';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const fmtDate = (d) => (d ? new Date(String(d).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }) : '—');
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const ORDER_OPTS = [{ value: 'partner', label: 'Partner order' }, { value: 'mixed', label: 'Mixed' }, { value: 'newest', label: 'Newest first' }];
const ORDER_HINT = {
  partner: 'All products of the first partner, then the next partner, and so on.',
  mixed: 'One product from each partner in turn, in your partner order — everybody gets seen on top.',
  newest: 'Newest products first, from any partner.'
};

/** Admin → Partners & plans: /admin/market, /admin/market/plans, /admin/market/report */
export function AdminMarket() {
  const { tab = 'home' } = useParams();
  const nav = useNavigate();
  return (
    <Layout>
      <TopBar title="Partners & plans" back="/admin" />
      <div className="page">
        <div className="mb"><Seg value={tab} onChange={(t) => nav(t === 'home' ? '/admin/market' : `/admin/market/${t}`, { replace: true })}
          options={[{ value: 'home', label: 'Home page' }, { value: 'plans', label: 'Plans' }, { value: 'report', label: 'Report' }]} /></div>
        {tab === 'plans' ? <PlansTab /> : tab === 'report' ? <ReportTab /> : <HomeTab />}
      </div>
    </Layout>
  );
}

function PlanBadge({ b }) {
  const p = b.plan;
  if (b.owner_admin) return <span className="pill blue">Admin</span>;
  if (!p) return <span className="pill gray">No plan</span>;
  if (!p.live) return <span className="pill red">{p.plan_name} · ended</span>;
  return <span className={'pill ' + (p.days_left <= 7 ? 'orange' : 'green')}>{p.plan_name} · {p.days_left + 1}d</span>;
}

/* ---------------- home page: order of partners, show / hide, live preview ---------------- */
function HomeTab() {
  const d = useLoad(() => get('/admin/market'), []);
  const [rows, setRows] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [plan, setPlan] = useState(null);
  const [busy, run] = useAction();
  useEffect(() => { if (d.data) { setRows(d.data.partners); setCfg({ ...d.data.settings }); } }, [d.data]);
  const ranks = rows ? rows.map((b) => b.id) : [];
  const hidden = rows ? rows.filter((b) => !b.market_visible).map((b) => b.id) : [];
  const dirty = !!(d.data && rows && cfg) && (JSON.stringify(ranks) !== JSON.stringify(d.data.partners.map((b) => b.id))
    || JSON.stringify(hidden) !== JSON.stringify(d.data.partners.filter((b) => !b.market_visible).map((b) => b.id))
    || ['order', 'defaultLimit', 'hideExpired', 'showPlans', 'enabled', 'deliveryDefault'].some((k) => String(cfg[k] ?? '') !== String(d.data.settings[k] ?? '')));
  const key = JSON.stringify([cfg?.order, cfg?.hideExpired, ranks, hidden]);
  const [pv, setPv] = useState(null);
  useEffect(() => {
    if (!rows || !cfg) return undefined;
    const t = setTimeout(() => { post('/admin/market/preview', { order: cfg.order, ranks, hidden, limit: 24 }).then(setPv).catch(() => {}); }, 250);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (d.error) return <ErrorBox error={d.error} onRetry={d.reload} />;
  if (!rows || !cfg) return <Spinner />;
  const move = (k, dir) => { const n = [...rows]; const [x] = n.splice(k, 1); n.splice(k + dir, 0, x); setRows(n); };
  const toggle = (k) => setRows(rows.map((b, j) => (j === k ? { ...b, market_visible: !b.market_visible } : b)));
  async function save() {
    const out = await run(() => put('/admin/market', { ...cfg, ranks, hidden }), 'Home page saved');
    if (out) d.reload();
  }
  const shopBy = new Map((pv?.shops || []).map((s) => [s.slug, s]));
  return (
    <div className="market-admin">
      <div className="ma-left">
        <section className="card pad mb">
          <Switch checked={cfg.enabled !== false} onChange={(x) => setCfg({ ...cfg, enabled: x })} label="Home page shows every partner’s products" hint="Off: the home page shows only the shop chosen in Admin → Website home page." />
          <h3 className="section-title" style={{ marginTop: 0 }}>How products are arranged</h3>
          <Seg value={cfg.order} onChange={(x) => setCfg({ ...cfg, order: x })} options={ORDER_OPTS} />
          <p className="small t-muted">{ORDER_HINT[cfg.order]}</p>
          <Switch checked={cfg.hideExpired} onChange={(x) => setCfg({ ...cfg, hideExpired: x })} label="Hide products when a partner’s plan ends" hint="Off: their products stay on the home page; you can still see who has ended in the list below." />
          <Switch checked={cfg.showPlans !== false} onChange={(x) => setCfg({ ...cfg, showPlans: x })} label="Show plans under “Become a partner”" />
          <Input label="Default delivery & handling (₹)" type="number" inputMode="decimal" min="0" value={cfg.deliveryDefault ?? ''} onChange={(e) => setCfg({ ...cfg, deliveryDefault: e.target.value === '' ? '' : Math.max(0, Number(e.target.value)) })} hint="Shown to buyers on products and in the cart for every seller who has not set their own charge (Business details). Empty = “confirmed on the invoice”." />
          <Input label="Products a partner without a plan can add" type="number" inputMode="numeric" min="0" value={cfg.defaultLimit} onChange={(e) => setCfg({ ...cfg, defaultLimit: e.target.value === '' ? '' : Math.max(0, Number(e.target.value)) })} hint="0 = no limit. A plan’s own limit applies while the plan is running. Your own business never has a limit." />
        </section>

        <section className="card mb">
          <div style={{ padding: '14px 16px 8px' }}><h3 className="section-title" style={{ margin: 0 }}>Partner order</h3><p className="small t-muted" style={{ margin: '4px 0 0' }}>Use ↑ ↓ to set who comes first. 👁 shows or hides a partner on the home page.</p></div>
          <div className="ma-list">
            {rows.map((b, k) => (
              <div key={b.id} className={'ma-row' + (b.market_visible ? '' : ' off')}>
                <span className="ma-rank">{k + 1}</span>
                <ShopLogo shop={{ name: b.name, slug: b.shop_slug, logo: b.logo }} size={38} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="bold ellipsis">{b.name}</div>
                  <div className="tiny t-muted ellipsis">{b.published} on website · {b.products}{b.limit ? ` / ${b.limit}` : ''} products{b.shop_enabled ? '' : ' · shop closed'}</div>
                  <div className="flex gap wrap" style={{ marginTop: 4 }}>
                    <PlanBadge b={b} />
                    {b.request && <span className="pill orange"><Clock size={11} /> wants {b.request.plan_name}</span>}
                    {b.over_limit && <span className="pill red">over limit</span>}
                  </div>
                </div>
                <div className="ma-actions">
                  <button className="icon-btn" disabled={k === 0} onClick={() => move(k, -1)} aria-label={`Move ${b.name} up`}><ArrowUp size={17} /></button>
                  <button className="icon-btn" disabled={k === rows.length - 1} onClick={() => move(k, 1)} aria-label={`Move ${b.name} down`}><ArrowDown size={17} /></button>
                  <button className={'icon-btn' + (b.market_visible ? '' : ' t-red')} onClick={() => toggle(k)} aria-label={b.market_visible ? `Hide ${b.name}` : `Show ${b.name}`} title={b.market_visible ? 'Shown on the home page' : 'Hidden from the home page'}>{b.market_visible ? <Eye size={17} /> : <EyeOff size={17} />}</button>
                  {!b.owner_admin && <button className="icon-btn" onClick={() => setPlan(b)} aria-label={`Plan of ${b.name}`} title="Plan"><Crown size={17} /></button>}
                </div>
              </div>
            ))}
          </div>
        </section>
        <div className="ma-save">
          {dirty && <span className="small t-muted">Not saved yet</span>}
          <button className="btn ghost" disabled={!dirty} onClick={() => { setRows(d.data.partners); setCfg({ ...d.data.settings }); }}><RotateCcw size={16} />Undo</button>
          <Btn busy={busy} disabled={!dirty} onClick={save}><Save size={17} />Save home page</Btn>
        </div>
      </div>

      <aside className="ma-right">
        <div className="card ma-preview">
          <div className="ma-preview-head"><Eye size={16} /><b>Preview</b><span className="tiny t-muted">first {pv?.items.length || 0} products, as customers will see them</span></div>
          {!pv ? <Spinner /> : !pv.items.length ? <div className="pad center t-muted small">No published products.</div> : (
            <div className="ma-grid">
              {pv.items.map((i, k) => {
                const s = shopBy.get(i.shop) || { name: '', slug: i.shop };
                return (
                  <div key={i.shop + i.id} className="ma-tile">
                    <span className="ma-img">{i.photos.length ? <img src={photoUrl(i.shop, i.photos[0])} alt="" loading="lazy" /> : <Package size={22} />}<i>{k + 1}</i></span>
                    <span className="ma-shop"><ShopLogo shop={s} size={16} /><span className="ellipsis">{s.name}</span></span>
                    <span className="tiny ellipsis">{i.name}</span>
                    <b className="tiny">{inr(i.price)}</b>
                  </div>
                );
              })}
            </div>
          )}
          <a className="btn ghost small block" href="/" target="_blank" rel="noreferrer"><Store size={15} />Open the website</a>
        </div>
      </aside>
      {plan && <AssignPlan b={plan} onClose={() => setPlan(null)} onDone={() => { setPlan(null); d.reload(); }} />}
    </div>
  );
}

/* ---------------- give a plan to a partner + history ---------------- */
export function AssignPlan({ b, onClose, onDone }) {
  const plans = useLoad(() => get('/admin/plans'), []);
  const hist = useLoad(() => get(`/admin/businesses/${b.id}/subscriptions`), [b.id]);
  const confirm = useConfirm();
  const [busy, run] = useAction();
  const live = b.plan && b.plan.live;
  const [f, setF] = useState({ planId: String(b.request?.plan_id || b.plan?.plan_id || ''), startsOn: '', days: '', maxProducts: '', price: '', paid: false, note: '', extend: !!live });
  const p = (plans.data || []).find((x) => String(x.id) === f.planId);
  useEffect(() => { if (!f.planId && plans.data?.length) setF((x) => ({ ...x, planId: String(plans.data.find((y) => y.active)?.id || '') })); }, [plans.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const days = Number(f.days || p?.days || 0);
  const start = f.startsOn || (f.extend && live && b.plan.ends_on >= today() ? new Date(new Date(b.plan.ends_on + 'T00:00:00Z').getTime() + 864e5).toISOString().slice(0, 10) : today());
  const end = days ? new Date(new Date(start + 'T00:00:00Z').getTime() + (days - 1) * 864e5).toISOString().slice(0, 10) : '';
  async function give() {
    const out = await run(() => post(`/admin/businesses/${b.id}/subscriptions`, {
      planId: Number(f.planId), startsOn: f.startsOn || undefined, days: f.days || undefined, maxProducts: f.maxProducts === '' ? undefined : f.maxProducts,
      price: f.price === '' ? undefined : f.price, paid: f.paid, note: f.note, extend: f.extend
    }), `${p?.name || 'Plan'} given to ${b.name}`);
    if (out) onDone();
  }
  async function change(s, body, msg) { if (await run(() => put(`/admin/subscriptions/${s.id}`, body), msg)) { hist.reload(); } }
  return (
    <Sheet title={`Plan · ${b.name}`} onClose={onClose} wide footer={<Btn className="block" busy={busy} disabled={!p} onClick={give}><Crown size={17} />Give plan{p ? ` · ${inr(f.price === '' ? p.price : f.price)}` : ''}</Btn>}>
      {b.request && <div className="muted-box small mb"><Clock size={14} /> {b.name} asked for <b>{b.request.plan_name}</b>{b.request.note ? ` — “${b.request.note}”` : ''}.</div>}
      {plans.data && !plans.data.some((x) => x.active) && <div className="warn-box small mb">Make a plan first in the Plans tab.</div>}
      <div className="field"><label htmlFor="ap-plan">Plan</label>
        <select id="ap-plan" className="input" value={f.planId} onChange={(e) => setF({ ...f, planId: e.target.value })}>
          <option value="">Choose…</option>
          {(plans.data || []).filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name} · {inr(x.price)} · {x.days} days · {x.max_products || 'no'} limit</option>)}
        </select>
      </div>
      {live && <Switch checked={f.extend} onChange={(x) => setF({ ...f, extend: x })} label={`Start after the current plan ends (${fmtDate(b.plan.ends_on)})`} hint="Off: the new plan starts today." />}
      <div className="grid two">
        <Input label="Start date" type="date" value={f.startsOn} onChange={(e) => setF({ ...f, startsOn: e.target.value })} hint={f.startsOn ? '' : fmtDate(start)} />
        <Input label="Days" type="number" inputMode="numeric" min="1" value={f.days} placeholder={String(p?.days || '')} onChange={(e) => setF({ ...f, days: e.target.value })} hint={end ? `Ends ${fmtDate(end)}` : ''} />
        <Input label="Product limit" type="number" inputMode="numeric" min="0" value={f.maxProducts} placeholder={p ? String(p.max_products || 0) : ''} onChange={(e) => setF({ ...f, maxProducts: e.target.value })} hint="0 = no limit" />
        <Input label="Price (₹)" type="number" inputMode="decimal" min="0" value={f.price} placeholder={p ? String(p.price) : ''} onChange={(e) => setF({ ...f, price: e.target.value })} hint="Discount? Change it here." />
      </div>
      <Switch checked={f.paid} onChange={(x) => setF({ ...f, paid: x })} label="Payment received" />
      <Input label="Note (optional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={300} placeholder="UPI ref, cash…" />

      <h4 className="section-title">History</h4>
      {!hist.data ? <Spinner /> : !hist.data.length ? <p className="small t-muted">No plans yet.</p> : (
        <div className="list">
          {hist.data.map((s) => {
            const on = s.status === 'active' && s.starts_on <= today() && s.ends_on >= today();
            return (
              <div key={s.id} className="row">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="title">{s.plan_name} · {inr(s.price)} {s.status === 'cancelled' ? <span className="pill gray">cancelled</span> : on ? <span className="pill green">running</span> : s.starts_on > today() ? <span className="pill blue">next</span> : <span className="pill gray">ended</span>}</div>
                  <div className="sub">{fmtDate(s.starts_on)} – {fmtDate(s.ends_on)} · {s.max_products || 'no'} limit{s.note ? ` · ${s.note}` : ''}</div>
                </div>
                {s.status === 'active' && (
                  <div className="flex gap">
                    <button className={'btn small ' + (s.paid ? 'ghost' : 'secondary')} onClick={() => change(s, { paid: !s.paid }, s.paid ? 'Marked unpaid' : 'Marked paid')} title="Payment">{s.paid ? <><CheckCircle2 size={14} />Paid</> : <><BadgeIndianRupee size={14} />Mark paid</>}</button>
                    <button className="icon-btn t-red" aria-label="Cancel this plan" onClick={async () => { if (await confirm({ title: `Cancel ${s.plan_name}?`, text: 'The partner goes back to the limit for partners without a plan.', ok: 'Cancel plan', danger: true })) change(s, { cancel: true }, 'Plan cancelled'); }}><Ban size={16} /></button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Sheet>
  );
}

/* ---------------- plans ---------------- */
function PlansTab() {
  const d = useLoad(() => get('/admin/plans'), []);
  const [edit, setEdit] = useState(null);
  const confirm = useConfirm();
  const [, run] = useAction();
  if (d.error) return <ErrorBox error={d.error} onRetry={d.reload} />;
  if (!d.data) return <Spinner />;
  return (
    <div className="narrow-wide">
      <div className="flex gap mb" style={{ alignItems: 'center' }}>
        <p className="small t-muted grow" style={{ margin: 0 }}>Plans show on the website under “Become a partner”. A partner can add products up to the plan’s limit while it runs.</p>
        <button className="btn" onClick={() => setEdit({})}><Plus size={17} />New plan</button>
      </div>
      {!d.data.length ? <div className="card pad center t-muted">No plans yet. Make your first plan, e.g. “Basic · ₹499 · 30 days · 100 products”.</div> : (
        <div className="plan-grid">
          {d.data.map((p) => (
            <article key={p.id} className={'plan-card' + (p.highlight ? ' hot' : '') + (p.active ? '' : ' off')}>
              {p.highlight && <span className="plan-ribbon"><Star size={13} />Popular</span>}
              {!p.active && <span className="plan-ribbon now">Hidden</span>}
              <h3>{p.name}</h3>
              <div className="plan-price"><b>{inr(p.price)}</b><span>/ {p.days} days</span></div>
              <ul>
                <li>{p.max_products ? `Up to ${p.max_products} products` : 'Unlimited products'}</li>
                {p.features.map((f) => <li key={f}>{f}</li>)}
              </ul>
              <div className="small t-muted">{p.partners} partner{p.partners === 1 ? '' : 's'} on this plan now</div>
              <div className="flex gap mt">
                <button className="btn secondary small grow" onClick={() => setEdit(p)}><Pencil size={15} />Edit</button>
                <button className="btn ghost small t-red" aria-label={`Delete ${p.name}`} onClick={async () => {
                  if (!await confirm({ title: `Delete ${p.name}?`, text: 'A plan that partners have had is only hidden, so their history keeps its name.', ok: 'Delete', danger: true })) return;
                  if (await run(() => apiDel(`/admin/plans/${p.id}`), 'Done')) d.reload();
                }}><Trash2 size={15} /></button>
              </div>
            </article>
          ))}
        </div>
      )}
      {edit && <PlanForm p={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); d.reload(); }} />}
    </div>
  );
}

function PlanForm({ p, onClose, onDone }) {
  const [f, setF] = useState({ name: p.name || '', description: p.description || '', price: p.price ?? '', days: p.days ?? 30, maxProducts: p.max_products ?? 100, features: (p.features || []).join('\n'), highlight: !!p.highlight, active: p.active !== false, sort: p.sort ?? 0 });
  const [busy, run] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title={p.id ? `Edit ${p.name}` : 'New plan'} onClose={onClose} footer={
      <Btn className="block" busy={busy} disabled={!f.name.trim() || !Number(f.days)} onClick={async () => { if (await run(() => (p.id ? put(`/admin/plans/${p.id}`, f) : post('/admin/plans', f)), 'Plan saved')) onDone(); }}>Save plan</Btn>}>
      <Input label="Plan name *" value={f.name} onChange={set('name')} maxLength={60} placeholder="Basic, Pro, Gold…" autoFocus />
      <div className="grid two">
        <Input label="Price (₹)" type="number" inputMode="decimal" min="0" value={f.price} onChange={set('price')} />
        <Input label="Days *" type="number" inputMode="numeric" min="1" value={f.days} onChange={set('days')} hint="30 = month, 365 = year" />
        <Input label="Product limit" type="number" inputMode="numeric" min="0" value={f.maxProducts} onChange={set('maxProducts')} hint="0 = no limit" />
        <Input label="Order on page" type="number" inputMode="numeric" value={f.sort} onChange={set('sort')} hint="Smaller comes first" />
      </div>
      <Input label="Short description" value={f.description} onChange={set('description')} maxLength={300} />
      <Input label="Services (one per line)" as="textarea" rows={5} value={f.features} onChange={set('features')} placeholder={'Own shop page with logo\nProducts on the home page\nAI posts on Facebook & Instagram\nWhatsApp support'} />
      <Switch checked={f.highlight} onChange={(x) => setF({ ...f, highlight: x })} label="Mark as “Popular”" />
      <Switch checked={f.active} onChange={(x) => setF({ ...f, active: x })} label="Show on the website" hint="Off: hidden from new partners; partners already on it keep it." />
    </Sheet>
  );
}

/* ---------------- report ---------------- */
function ReportTab() {
  const [range, setRange] = useState(() => { const t = today(); return { from: new Date(new Date(t + 'T00:00:00Z').getTime() - 29 * 864e5).toISOString().slice(0, 10), to: t }; });
  const d = useLoad(() => get(`/admin/partners-report?from=${range.from}&to=${range.to}`), [range.from, range.to]);
  const [plan, setPlan] = useState(null);
  const [sort, setSort] = useState('online_sales');
  const rows = useMemo(() => (d.data ? [...d.data.partners].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'ends' ? String(a.plan?.ends_on || '9999').localeCompare(String(b.plan?.ends_on || '9999')) : Number(b[sort] || 0) - Number(a[sort] || 0))) : []), [d.data, sort]);
  const t = d.data?.totals;
  return (
    <div>
      <div className="flex gap wrap mb" style={{ alignItems: 'flex-end' }}>
        <Input label="From" type="date" value={range.from} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} />
        <Input label="To" type="date" value={range.to} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} />
        <div className="field"><label htmlFor="rep-sort">Sort</label><select id="rep-sort" className="input" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="online_sales">Online sales</option><option value="orders">Orders</option><option value="products">Products</option><option value="ends">Plan ends</option><option value="name">Name</option>
        </select></div>
      </div>
      <ErrorBox error={d.error} onRetry={d.reload} />
      {!d.data ? <Spinner /> : (
        <>
          <div className="stat-tiles mb">
            <div className="stat-tile"><span>Partners</span><b>{t.partners}</b><small>{t.with_plan} with a running plan</small></div>
            <div className="stat-tile"><span>Plans ending in 7 days</span><b className={t.expiring ? 't-orange' : ''}>{t.expiring}</b><small>{t.expired} ended · {t.no_plan} never had one</small></div>
            <div className="stat-tile"><span>Plan payments</span><b>{inr(t.plan_paid)}</b><small>{t.unpaid ? `${inr(t.unpaid)} not paid yet` : 'all paid'}</small></div>
            <div className="stat-tile"><span>Online orders</span><b>{t.orders}</b><small>{t.cancelled} cancelled · {inr(t.online_sales)}</small></div>
            <div className="stat-tile"><span>Products</span><b>{t.products}</b><small>{t.published} on the website</small></div>
            <div className="stat-tile"><span>Plan requests</span><b className={t.requests ? 't-orange' : ''}>{t.requests}</b><small>waiting for you</small></div>
          </div>
          <div className="card table-wrap mb">
            <table className="table rep-table">
              <thead><tr><th>Partner</th><th>Plan</th><th>Ends</th><th className="num">Products</th><th className="num">Orders</th><th className="num">Online sales</th><th className="num">All sales</th><th className="num">Paid for plan</th><th /></tr></thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id} className={b.owner_admin ? 'muted' : ''}>
                    <td><div className="flex gap" style={{ alignItems: 'center' }}><ShopLogo shop={{ name: b.name, slug: b.shop_slug, logo: b.logo }} size={28} /><div style={{ minWidth: 0 }}><b>{b.name}</b><div className="tiny t-muted">{b.owner}</div></div></div></td>
                    <td><PlanBadge b={b} />{b.plan && !b.plan.paid && <div className="tiny t-red">unpaid</div>}{b.request && <div className="tiny t-orange">wants {b.request.plan_name}</div>}</td>
                    <td>{b.owner_admin ? '—' : fmtDate(b.plan?.ends_on)}</td>
                    <td className="num">{b.products}{b.limit ? <span className={b.over_limit ? 't-red' : 't-muted'}> / {b.limit}</span> : ''}<div className="tiny t-muted">{b.published} live</div></td>
                    <td className="num">{b.orders}{b.cancelled ? <div className="tiny t-muted">{b.cancelled} cancelled</div> : null}{b.waiting ? <div className="tiny t-orange">{b.waiting} waiting</div> : null}</td>
                    <td className="num">{inr(b.online_sales)}</td>
                    <td className="num">{inr(b.all_sales)}</td>
                    <td className="num">{inr(b.plan_paid)}</td>
                    <td>{!b.owner_admin && <button className="icon-btn" onClick={() => setPlan(b)} aria-label={`Plan of ${b.name}`}><Crown size={16} /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {d.data.months.length > 0 && (
            <div className="card pad">
              <h3 className="section-title" style={{ marginTop: 0 }}>Plans given, by month</h3>
              <div className="list">
                {d.data.months.map((m) => (
                  <div key={m.month} className="row"><div className="grow"><div className="title">{new Date(m.month + '-01').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</div><div className="sub">{m.plans} plan{m.plans === 1 ? '' : 's'}</div></div>
                    <div className="right"><b>{inr(m.paid)}</b>{m.unpaid ? <div className="tiny t-red">{inr(m.unpaid)} unpaid</div> : null}</div></div>
                ))}
              </div>
            </div>
          )}
          {t.expiring > 0 && <p className="small t-orange mt"><AlertTriangle size={14} /> Some plans end within a week — open a partner (👑) to extend.</p>}
        </>
      )}
      {plan && <AssignPlan b={plan} onClose={() => setPlan(null)} onDone={() => { setPlan(null); d.reload(); }} />}
    </div>
  );
}
