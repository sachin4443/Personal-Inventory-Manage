import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ShoppingBag, FileText, User, ShieldCheck, Store, LogOut, KeyRound, Clock, XCircle, Handshake, Bell, ChevronRight, Download } from 'lucide-react';
import { get, post } from '../api';
import { useApp } from '../store';
import { Btn, Input, Sheet, useAction, useLoad, Seg, useConfirm } from '../ui';
import { MyOrders, MyInvoices, money, AddressFields } from './Shop';
import { joinAddress, splitAddress, addressErrors } from '../lib/catalog';
import { PinSheet, UsernameInput, QuickUnlockRow } from './Settings';
import { ConsentLetter } from './InfoPages';
import { UserAvatar, AvatarPicker, ThemeToggle } from '../components';

const TABS = [
  ['orders', 'Orders', ShoppingBag],
  ['invoices', 'Invoices', FileText],
  ['profile', 'Profile', User],
  ['security', 'Security', ShieldCheck]
];

/** The customer's own portal: orders, invoices, saved details, PIN, and a request to become a partner. */
export default function Account() {
  const { me, settings, logout, unread } = useApp();
  const confirm = useConfirm();
  const { tab = 'orders', id } = useParams();
  const nav = useNavigate();
  const stats = useLoad(() => get('/shop/my/orders'), []);
  const rows = stats.data || [];
  const waiting = rows.filter((o) => o.status === 'new').length;
  const due = rows.reduce((s, o) => s + (o.invoice && o.status !== 'cancelled' ? Math.max(0, o.invoice.due) : 0), 0);
  const u = me.user;
  const first = (u.name || u.email).split(' ')[0];
  return (
    <div className="portal">
      <header className="portal-top">
        <Link to="/" className="portal-brand"><img src={`/brand/icon-192.png?v=${settings?.branding?.logoVersion || 0}`} alt="" /><span>{settings?.branding?.appName}</span></Link>
        <div className="portal-actions">
          <ThemeToggle className="icon-btn light" />
          <Link to="/notifications" className="icon-btn light" aria-label="Notifications"><Bell size={19} />{unread > 0 && <span className="badge-dot">{unread}</span>}</Link>
          <Link to="/" className="btn small secondary"><Store size={15} />Shop</Link>
          <button type="button" className="icon-btn light" aria-label="Sign out" title="Sign out" onClick={async () => { if (await confirm({ title: 'Sign out?', ok: 'Sign out' })) { await logout(); nav('/', { replace: true }); } }}><LogOut size={19} /></button>
        </div>
      </header>
      <div className="portal-hero">
        <div className="portal-hero-in">
          <UserAvatar user={u} size={56} className="avatar-hero" />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="portal-hi">Namaste, {first}</div>
            <div className="portal-mail">{u.email}</div>
          </div>
        </div>
        <div className="portal-stats">
          <div><b>{rows.length}</b><span>Orders</span></div>
          <div><b>{waiting}</b><span>Waiting</span></div>
          <div><b>{money(due)}</b><span>To pay</span></div>
        </div>
      </div>
      <div className="portal-body">
        <PartnerBanner />
        <nav className="portal-tabs" role="tablist">
          {TABS.map(([k, t, Icon]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => nav(`/account/${k}`, { replace: true })}><Icon size={17} /><span>{t}</span></button>
          ))}
        </nav>
        {tab === 'orders' && <OrdersTab focus={id} />}
        {tab === 'invoices' && <MyInvoices />}
        {tab === 'profile' && <><ProfileTab /><div className="mt"><PartnerBanner invite /></div></>}
        {tab === 'security' && <SecurityTab onLogout={async () => { await logout(); nav('/', { replace: true }); }} />}
      </div>
    </div>
  );
}

function OrdersTab({ focus }) {
  const [f, setF] = useState('all');
  return (
    <>
      <div className="mb"><Seg value={f} onChange={setF} options={[{ value: 'all', label: 'All' }, { value: 'open', label: 'Active' }, { value: 'past', label: 'Completed' }]} /></div>
      <MyOrders focus={focus} filter={f} />
    </>
  );
}

function ProfileTab() {
  const { me, acceptMe } = useApp();
  const u = me.user;
  const [f, setF] = useState({ name: u.name || '', phone: u.phone || '', username: u.username || '' });
  // the same boxes as the checkout; saved as one line ("House, street, Near landmark, City, State - 123456")
  const [a, setA] = useState(() => splitAddress(u.address));
  const [show, setShow] = useState({});
  const [busy, run] = useAction();
  const empty = !a.pin && !a.line.trim() && !a.city.trim() && !a.state;
  const errs = empty ? {} : addressErrors(a);
  const address = empty ? '' : joinAddress(a);
  const changed = f.name !== (u.name || '') || f.phone !== (u.phone || '') || address !== (u.address || '') || f.username !== (u.username || '');
  const save = async () => {
    if (Object.keys(errs).length) { setShow({ pin: true, city: true, state: true, line: true }); return; }
    const m = await run(() => post('/auth/me', { ...f, address }), 'Saved');
    if (m) acceptMe(m);
  };
  return (
    <div className="card pad">
      <h3 style={{ marginTop: 0 }}>My details</h3>
      <p className="small t-muted" style={{ marginTop: 0 }}>These fill the checkout for your next order.</p>
      <div className="profile-head"><AvatarPicker size={76} /></div>
      <Input label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} autoComplete="name" />
      <Input label="Mobile number" type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={20} autoComplete="tel" />
      <UsernameInput value={f.username} onChange={(x) => setF({ ...f, username: x })} />
      <Input label="Email" value={u.email} readOnly disabled hint="Your account email cannot be changed." />
      <div onBlur={(e) => { const k = { 'addr-pin': 'pin', 'addr-city': 'city', 'addr-state': 'state', 'addr-line': 'line' }[e.target.id]; if (k && !empty) setShow((s) => ({ ...s, [k]: true })); }}>
        <AddressFields a={a} setA={setA} errs={errs} show={show} />
      </div>
      {u.address && !splitAddress(u.address).state && <p className="tiny t-muted">Your saved address: “{u.address}”. Please check the boxes above and save.</p>}
      <Btn className="block" busy={busy} disabled={!changed || !f.name.trim()} onClick={save}>Save</Btn>
    </div>
  );
}

function SecurityTab({ onLogout }) {
  const { me, acceptMe } = useApp();
  const [pin, setPin] = useState(false);
  const [busy, run] = useAction();
  return (
    <>
      <div className="list">
        <button className="row" onClick={() => setPin(true)}>
          <div className="icon-circle c-purple"><KeyRound size={18} /></div>
          <div className="grow"><div className="title">{me.user.has_pin ? 'Change PIN' : 'Set a PIN'}</div><div className="sub">{me.user.has_pin ? 'You sign in with your email and PIN.' : 'Set a PIN to sign in on any phone. Without it you sign in with an email code.'}</div></div>
          <ChevronRight size={18} className="t-muted" />
        </button>
        <QuickUnlockRow />
        <button className="row" disabled={busy} onClick={() => run(() => post('/auth/logout-all'), 'Signed out on other devices')}>
          <div className="icon-circle c-blue"><ShieldCheck size={18} /></div>
          <div className="grow"><div className="title">Sign out on other devices</div><div className="sub">Keeps only this device signed in.</div></div>
        </button>
        <Link className="row" to="/app">
          <div className="icon-circle c-green"><Download size={18} /></div>
          <div className="grow"><div className="title">Android app (APK)</div><div className="sub">Download and install 369numis on your phone</div></div>
          <ChevronRight size={18} className="t-muted" />
        </Link>
        <button className="row" onClick={onLogout}>
          <div className="icon-circle c-red"><LogOut size={18} /></div>
          <div className="grow"><div className="title t-red">Sign out</div></div>
        </button>
      </div>
      {pin && <PinSheet hasPin={me.user.has_pin} onClose={() => setPin(false)} onDone={async () => { setPin(false); acceptMe(await get('/auth/me')); }} />}
    </>
  );
}

/** Partner (business) request: waiting / not approved / ask. */
function PartnerBanner({ invite }) {
  const { me } = useApp();
  const [open, setOpen] = useState(false);
  const p = me.partner;
  if (me.business) return null;
  if (!invite && p?.status !== 'pending' && p?.status !== 'rejected') return null; // the plain invitation sits in Profile
  if (invite && (p?.status === 'pending' || p?.status === 'rejected')) return null;
  if (p?.status === 'pending') {
    return (
      <div className="partner-banner wait">
        <Clock size={20} />
        <div className="grow"><b>Partner request: waiting for approval</b><div className="small">“{p.business_name}” – sent {new Date(p.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}. The admin will check it; you will get an email. Till then you can shop as a customer.</div></div>
        <button className="btn ghost small" onClick={() => setOpen(true)}>Edit</button>
        {open && <PartnerSheet onClose={() => setOpen(false)} />}
      </div>
    );
  }
  return (
    <div className={'partner-banner' + (p?.status === 'rejected' ? ' no' : '')}>
      {p?.status === 'rejected' ? <XCircle size={20} /> : <Handshake size={20} />}
      <div className="grow">
        {p?.status === 'rejected'
          ? <><b>Partner request not approved</b><div className="small">{p.reason || 'Please contact the admin.'} You can ask again.</div></>
          : <><b>Sell with us</b><div className="small">Want your own stock, bills and khata? Ask to become a partner – the admin approves it.</div></>}
      </div>
      <button className="btn small" onClick={() => setOpen(true)}>{p?.status === 'rejected' ? 'Ask again' : 'Become a partner'}</button>
      {open && <PartnerSheet onClose={() => setOpen(false)} />}
    </div>
  );
}

export function PartnerSheet({ onClose, planId: plan0 = '', billing = 'custom' }) {
  const { me, acceptMe } = useApp();
  const p = me.partner?.status === 'pending' ? me.partner : null;
  const [f, setF] = useState({ name: p?.business_name || '', phone: p?.phone || me.user.phone || '', city: p?.city || '', note: p?.note || '', planId: String(plan0 || p?.plan_id || '') });
  const plans = useLoad(() => get('/market/plans'), []);
  const [busy, run] = useAction();
  return (
    <Sheet title="Become a partner" onClose={onClose} footer={
      <Btn className="block" busy={busy} disabled={!f.name.trim() || !f.consent} onClick={async () => { const m = await run(() => post('/auth/businesses', { ...f, planId: f.planId ? Number(f.planId) : undefined, billing: f.planId ? billing : undefined, consent: !!f.consent }), 'Request sent to the admin'); if (m) { acceptMe(m); onClose(); } }}>{p ? 'Update request' : 'Send request'}</Btn>}>
      <p className="small t-muted" style={{ marginTop: 0 }}>Your business opens after the main admin approves it. You will get an email.</p>
      <Input label="Business / shop name *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} autoFocus />
      <Input label="Mobile number" type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={20} />
      <Input label="City" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} maxLength={80} />
      <Input label="What do you sell? (optional)" as="textarea" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={300} />
      {(plans.data?.plans || []).length > 0 && (
        <div className="field"><label htmlFor="ps-plan">Plan</label>
          <select id="ps-plan" className="input" value={f.planId} onChange={(e) => setF({ ...f, planId: e.target.value })}>
            <option value="">Decide later</option>
            {plans.data.plans.map((x) => <option key={x.id} value={x.id}>{x.name} · ₹{Number(x.price).toLocaleString('en-IN')} / {x.days} days{x.max_products ? ` · ${x.max_products} products` : ''}</option>)}
          </select>
          <div className="hint">The admin starts the plan when your business is approved.</div>
        </div>
      )}
      <ConsentLetter name={me.user.name || me.user.email} business={f.name} checked={f.consent} onChange={(x) => setF({ ...f, consent: x })} />
    </Sheet>
  );
}
