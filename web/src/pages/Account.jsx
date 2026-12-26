import React, { useEffect, useState } from 'react';
import { PH } from '../lib/placeholders';
import BrandWordmark from '../lib/BrandWordmark';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ShoppingBag, FileText, User, ShieldCheck, Store, LogOut, KeyRound, Clock, XCircle, Handshake, Bell, ChevronRight, Download, Truck, Heart, History,
  MapPin, Trash2, BookOpen, HelpCircle, Map as MapIcon, ScrollText, Package, Sparkles, Tag, Clock3, ArrowLeft, Star, Plus, Pencil, CheckCircle2, AlertTriangle, Gem, HandCoins, MessageSquare
} from 'lucide-react';
import { get, post, put, del as apiDel } from '../api';
import { useApp } from '../store';
import { Btn, Input, Sheet, useAction, useLoad, Seg, useConfirm, useToast, Spinner, SkelList } from '../ui';
import { MyOrders, MyInvoices, money, AddressFields, FreeDeliveryBar, useAllCarts, photoUrl } from './Shop';
import { joinAddress, splitAddress, addressErrors, cartTotals } from '../lib/catalog';
import { PinSheet, UsernameInput, QuickUnlockRow } from './Settings';
import { ConsentLetter } from './InfoPages';
import { UserAvatar, AvatarPicker, ThemeToggle } from '../components';
import { buildRails, loadForYou } from '../lib/forYou';
import { t } from '../lib/i18n';
import { LangSwitch } from '../lib/LangSwitch';
import { openFeedback } from '../lib/Feedback';
import { useAppVersion } from './AppBar';

/* The shopper's account, grouped like a world-class store: Shopping / Account / Support.
   /account is the overview (prompt, free-delivery progress, personal rails); each screen has its own address. */
const MENU = [
  ['Shopping', [
    ['orders', 'My orders', ShoppingBag],
    ['tracking', 'Order tracking', Truck],
    ['invoices', 'Billing & invoices', FileText],
    ['/wishlist', 'Wishlist', Heart],
    ['recent', 'Recently viewed', History]
  ]],
  ['Collector', [
    ['/collector/collection', 'My Collection', Gem],
    ['/collector/watches', 'Saved searches & wantlist', Bell],
    ['/collector/offers', 'My offers', HandCoins],
    ['/library', 'Price guides', BookOpen]
  ]],
  ['Account', [
    ['profile', 'Profile', User],
    ['addresses', 'Addresses', MapPin],
    ['security', 'Security & sign-in', ShieldCheck],
    ['delete', 'Delete account', Trash2]
  ]],
  ['Support', [
    ['/corner', "Collector's Corner", BookOpen],
    ['/help', 'Help', HelpCircle],
    ['#feedback', 'Give feedback', MessageSquare],
    ['sitemap', 'Site map', MapIcon],
    ['/terms', 'Terms & Conditions', ScrollText]
  ]]
];
const TITLES = Object.fromEntries(MENU.flatMap(([, rows]) => rows.filter(([k]) => !/^[/#]/.test(k)).map(([k, l]) => [k, l])));
const hrefOf = (k) => (k.startsWith('/') ? k : `/account/${k}`);
const productLink = (i) => `/shop/${i.shop}/p/${i.id}`;

/** The customer's own portal. */
export default function Account() {
  const { me, settings, logout, unread } = useApp();
  const confirm = useConfirm();
  const { tab = 'overview', id } = useParams();
  const nav = useNavigate();
  const stats = useLoad(() => get('/shop/my/orders'), []);
  const rows = stats.data || [];
  const waiting = rows.filter((o) => o.status === 'new').length;
  const due = rows.reduce((s, o) => s + (o.invoice && o.status !== 'cancelled' ? Math.max(0, o.invoice.due) : 0), 0);
  const u = me.user;
  const first = (u.name || u.email).split(' ')[0];
  const known = tab === 'overview' || TITLES[tab];
  useEffect(() => { if (!known) nav('/account', { replace: true }); }, [known]); // eslint-disable-line react-hooks/exhaustive-deps
  const signOut = async () => { if (await confirm({ title: t('Sign out?'), ok: t('Sign out') })) { await logout(); nav('/', { replace: true }); } };
  return (
    <div className="portal">
      <header className="portal-top">
        <Link to="/" className="portal-brand"><img src={`/brand/icon-192.png?v=${settings?.branding?.logoVersion || 0}`} alt="" /><div className="brand-lock"><BrandWordmark name={settings?.branding?.appName} />{settings?.site?.byline && <small className="brand-byline">{settings.site.byline}</small>}</div></Link>
        <div className="portal-actions">
          <span className="portal-look-wide"><ThemeToggle className="icon-btn light" /></span>
          <Link to="/notifications" className="icon-btn light" aria-label={t('Notifications')}><Bell size={19} />{unread > 0 && <span className="badge-dot">{unread}</span>}</Link>
          <Link to="/" className="btn small secondary portal-shop" aria-label={t('Shop')}><Store size={15} /><span>{t('Shop')}</span></Link>
          <button type="button" className="icon-btn light" aria-label={t('Sign out')} title={t('Sign out')} onClick={signOut}><LogOut size={19} /></button>
        </div>
      </header>
      <div className="portal-hero">
        <div className="portal-hero-in">
          <Link to="/account/profile" aria-label={t('Change photo')}><UserAvatar user={u} size={56} className="avatar-hero" /></Link>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="portal-hi">{t('Namaste')}, {first}</div>
            <div className="portal-mail">{u.email}</div>
          </div>
          {/* phones: the theme picker lives here, so the brand keeps its room in the bar above */}
          <span className="portal-look-narrow"><ThemeToggle className="icon-btn light" /></span>
        </div>
        <div className="portal-stats">
          <Link to="/account/orders"><b>{rows.length}</b><span>{t('Orders')}</span></Link>
          <Link to="/account/tracking"><b>{waiting}</b><span>{t('Waiting')}</span></Link>
          <Link to="/account/invoices"><b>{money(due)}</b><span>{t('To pay')}</span></Link>
        </div>
      </div>
      <div className={'portal-body acct-wrap' + (tab === 'overview' ? ' is-home' : ' is-sub')}>
        <nav className="acct-menu acct-side" aria-label={t('Account menu')}><MenuGroups tab={tab} onSignOut={signOut} /></nav>
        <main className="acct-main">
          <PartnerBanner />
          {tab !== 'overview' && known && (
            <div className="acct-head">
              <Link to="/account" className="icon-btn acct-back" aria-label={t('My account')}><ArrowLeft size={19} /></Link>
              <h1>{t(TITLES[tab])}</h1>
            </div>
          )}
          {tab === 'overview' && <Overview onSignOut={signOut} />}
          {tab === 'orders' && <OrdersTab focus={id} />}
          {tab === 'tracking' && <TrackingTab />}
          {tab === 'invoices' && <MyInvoices />}
          {tab === 'recent' && <RecentTab />}
          {tab === 'profile' && <><ProfileTab /><div className="mt"><PartnerBanner invite /></div></>}
          {tab === 'addresses' && <AddressBook />}
          {tab === 'security' && <SecurityTab onLogout={async () => { await logout(); nav('/', { replace: true }); }} />}
          {tab === 'delete' && <DeleteTab />}
          {tab === 'sitemap' && <SiteMapTab />}
        </main>
      </div>
    </div>
  );
}

function MenuGroups({ tab, onSignOut }) {
  return (
    <>
      {MENU.map(([g, items]) => (
        <section key={g} className="acct-group" aria-labelledby={`acct-g-${g}`}>
          <h2 id={`acct-g-${g}`} className="acct-group-t">{t(g)}</h2>
          <div className="list">
            {items.map(([k, label, Icon]) => (k === '#feedback' ? (
              <button key={k} type="button" className="row" onClick={() => openFeedback('bug')}>
                <span className="acct-ico" aria-hidden="true"><Icon size={18} /></span>
                <span className="grow title">{t(label)}</span>
                <ChevronRight size={17} className="t-muted" aria-hidden="true" />
              </button>
            ) : (
              <Link key={k} to={hrefOf(k)} className={'row' + (tab === k ? ' on' : '') + (k === 'delete' ? ' danger' : '')} aria-current={tab === k ? 'page' : undefined}>
                <span className="acct-ico" aria-hidden="true"><Icon size={18} /></span>
                <span className="grow title">{t(label)}</span>
                <ChevronRight size={17} className="t-muted" aria-hidden="true" />
              </Link>
            )))}
          </div>
        </section>
      ))}
      <button type="button" className="row acct-signout" onClick={onSignOut}><span className="acct-ico" aria-hidden="true"><LogOut size={18} /></span><span className="grow title">{t('Sign out')}</span></button>
    </>
  );
}

/* ---------- overview ---------- */

function useMarketList() {
  return useLoad(() => get('/market').catch(() => ({ items: [], shops: [] })), []);
}

function Overview({ onSignOut }) {
  const { me } = useApp();
  const m = useMarketList();
  const fy = useLoad(() => loadForYou(me), [me.user.id]);
  const items = m.data?.items || [];
  const rails = fy.data ? buildRails(items, fy.data, 12) : null;
  const shops = new Map((m.data?.shops || []).map((s) => [s.slug, s]));
  return (
    <>
      <CompleteProfile />
      <CartNudges shops={shops} />
      {!rails && (m.loading || fy.loading) && <div className="acct-rail-skel" aria-hidden="true"><i /><i /><i /><i /></div>}
      {rails && <>
        <TileRail title={t('Recently viewed')} icon={History} list={rails.recent} shops={shops} more="/account/recent" />
        <TileRail title={t('Recommended for you')} icon={Sparkles} list={rails.recommended} shops={shops} />
      </>}
      <div className="acct-menu acct-inline"><MenuGroups tab="overview" onSignOut={onSignOut} /></div>
      {rails && <>
        <TileRail title={t('Newly added')} icon={Clock3} list={rails.newest} shops={shops} />
        <TileRail title={t('Great value')} icon={Tag} list={rails.value} shops={shops} />
      </>}
    </>
  );
}

function TileRail({ title, icon: Icon, list, shops, more }) {
  if (!list || list.length < 1) return null;
  return (
    <section className="acct-rail" aria-label={title}>
      <div className="acct-rail-h"><h2><Icon size={17} aria-hidden="true" /> {title}</h2>{more && <Link to={more} className="small">{t('See all')}</Link>}</div>
      <div className="acct-rail-row" role="list">
        {list.map((i) => (
          <Link key={`${i.shop}:${i.id}`} to={productLink(i)} className="acct-tile" role="listitem">
            <span className="acct-tile-img">{i.photos?.length ? <img src={photoUrl(i.shop, i.photos[0], 240)} alt="" loading="lazy" width="240" height="240" /> : <Package size={24} aria-hidden="true" />}</span>
            <span className="acct-tile-name">{i.name}</span>
            <span className="acct-tile-price">{money(i.price, shops.get(i.shop)?.currency)}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** "Complete your profile": what is still missing (name, mobile, address, photo), each a link to fix it. */
function CompleteProfile() {
  const { me } = useApp();
  const u = me.user;
  const steps = [
    ['name', t('Your name'), !!(u.name || '').trim(), '/account/profile'],
    ['phone', t('Mobile number'), !!(u.phone || '').trim(), '/account/profile'],
    ['address', t('Delivery address'), !!(u.address || '').trim(), '/account/addresses'],
    ['photo', t('Profile photo'), !!(u.avatar_url || u.avatar_version), '/account/profile']
  ];
  const done = steps.filter((s) => s[2]).length;
  if (done === steps.length) return null;
  return (
    <section className="card pad acct-complete" aria-labelledby="acct-complete-h">
      <div className="flex gap" style={{ alignItems: 'center' }}>
        <AlertTriangle size={20} className="t-orange" aria-hidden="true" />
        <h2 id="acct-complete-h" className="grow">{t('Complete your profile')}</h2>
        <b className="small">{done}/{steps.length}</b>
      </div>
      <div className="fd-track" aria-hidden="true"><i style={{ width: `${Math.round((done / steps.length) * 100)}%` }} /></div>
      <p className="small t-muted">{t('A complete profile makes checkout faster.')}</p>
      <div className="acct-steps">
        {steps.map(([k, label, ok, to]) => (ok
          ? <span key={k} className="acct-step ok"><CheckCircle2 size={15} aria-hidden="true" />{label}</span>
          : <Link key={k} to={to} className="acct-step"><Plus size={15} aria-hidden="true" />{label}</Link>))}
      </div>
    </section>
  );
}

/** The free-delivery progress for each cart that has something in it (each seller has its own threshold). */
function CartNudges({ shops }) {
  const all = useAllCarts();
  if (!all.carts.length) return null;
  return (
    <section className="card pad acct-carts" aria-labelledby="acct-carts-h">
      <div className="flex gap" style={{ alignItems: 'center' }}><h2 id="acct-carts-h" className="grow">{t('In your cart')}</h2><Link to="/cart" className="btn small">{t('Go to cart')}</Link></div>
      {all.carts.map((c) => {
        const s = shops.get(c.slug) || {};
        const sums = cartTotals(c.lines, s.delivery || {});
        return (
          <div key={c.slug} className="acct-cart">
            <div className="small"><b>{s.name || c.slug}</b> · {c.lines.reduce((n, l) => n + l.qty, 0)} {t('items')} · {money(sums.subtotal, s.currency)}</div>
            <FreeDeliveryBar subtotal={sums.subtotal} d={s.delivery} cur={s.currency} compact />
          </div>
        );
      })}
    </section>
  );
}

/* ---------- shopping ---------- */

function OrdersTab({ focus }) {
  const [f, setF] = useState('all');
  return (
    <>
      <div className="mb"><Seg value={f} onChange={setF} options={[{ value: 'all', label: t('All') }, { value: 'open', label: t('Active') }, { value: 'past', label: t('Completed') }]} /></div>
      <MyOrders focus={focus} filter={f} />
    </>
  );
}

function TrackingTab() {
  return (
    <>
      <p className="small t-muted" style={{ marginTop: 0 }}>{t('Orders on the way. When the shop sends your parcel, the courier and tracking number show here.')}</p>
      <MyOrders filter="open" embedded={false} />
    </>
  );
}

function RecentTab() {
  const { me } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const m = useMarketList();
  const r = useLoad(() => get('/me/recent'), [me.user.id]);
  const byKey = new Map((m.data?.items || []).map((i) => [`${i.shop}:${i.id}`, i]));
  const shops = new Map((m.data?.shops || []).map((s) => [s.slug, s]));
  const list = (r.data || []).map((x) => byKey.get(x.key)).filter(Boolean);
  if (!r.data || !m.data) return <SkelList n={4} />;
  return (
    <>
      <div className="flex gap mb" style={{ alignItems: 'center' }}>
        <p className="small t-muted grow" style={{ margin: 0 }}>{t('Only you can see this list. It is kept with your account, on every device.')}</p>
        {list.length > 0 && <button type="button" className="btn ghost small" onClick={async () => { if (!(await confirm({ title: t('Clear recently viewed?'), ok: t('Clear') }))) return; try { await apiDel('/me/recent'); r.setData([]); toast(t('Cleared'), 'ok'); } catch (e) { toast(e, 'err'); } }}><Trash2 size={14} />{t('Clear')}</button>}
      </div>
      {!list.length ? <div className="card pad center t-muted"><History size={30} /><p>{t('Products you open will show here.')}</p><Link className="btn small" to="/">{t('Start shopping')}</Link></div>
        : <div className="acct-grid">{list.map((i) => (
          <Link key={`${i.shop}:${i.id}`} to={productLink(i)} className="acct-tile">
            <span className="acct-tile-img">{i.photos?.length ? <img src={photoUrl(i.shop, i.photos[0], 240)} alt="" loading="lazy" width="240" height="240" /> : <Package size={24} aria-hidden="true" />}</span>
            <span className="acct-tile-name">{i.name}</span>
            <span className="acct-tile-price">{money(i.price, shops.get(i.shop)?.currency)}{!i.inStock && <small className="t-muted"> · {t('Sold out')}</small>}</span>
          </Link>
        ))}</div>}
    </>
  );
}

/* ---------- account ---------- */

function ProfileTab() {
  const { me, acceptMe } = useApp();
  const u = me.user;
  const [f, setF] = useState({ name: u.name || '', phone: u.phone || '', username: u.username || '' });
  const [busy, run] = useAction();
  const changed = f.name !== (u.name || '') || f.phone !== (u.phone || '') || f.username !== (u.username || '');
  const save = async () => { const m = await run(() => post('/auth/me', { ...f }), t('Saved')); if (m) acceptMe(m); };
  return (
    <div className="card pad">
      <p className="small t-muted" style={{ marginTop: 0 }}>{t('These fill the checkout for your next order.')}</p>
      <div className="profile-head"><AvatarPicker size={84} /></div>
      <p className="tiny t-muted center" style={{ marginTop: 4 }}>{t('JPG, PNG or WebP. We crop it to a square and keep it small. Without a photo your initials show.')}</p>
      <Input label={t('Name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} autoComplete="name" placeholder={PH.name()} />
      <Input label={t('Mobile number')} type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={20} autoComplete="tel" placeholder={PH.phone()} />
      <UsernameInput value={f.username} onChange={(x) => setF({ ...f, username: x })} />
      <Input label={t('Email')} value={u.email} readOnly disabled hint={t('Your account email cannot be changed.')} />
      <Link to="/account/addresses" className="row card mb"><MapPin size={18} aria-hidden="true" /><span className="grow">{u.address ? <><b>{t('Default address')}</b><br /><span className="small t-muted">{u.address}</span></> : <b>{t('Add a delivery address')}</b>}</span><ChevronRight size={17} aria-hidden="true" /></Link>
      <div className="field"><span className="lbl">{t('Language')}</span><LangSwitch /></div>
      <Btn className="block" busy={busy} disabled={!changed || !f.name.trim()} onClick={save}>{t('Save')}</Btn>
    </div>
  );
}

/** Several saved addresses; one is the default (it fills the checkout). PIN code fills city and state. */
function AddressBook() {
  const toast = useToast();
  const confirm = useConfirm();
  const { acceptMe } = useApp();
  const list = useLoad(() => get('/me/addresses'), []);
  const [edit, setEdit] = useState(null); // null | 'new' | address
  const refreshMe = async () => { try { acceptMe(await get('/auth/me')); } catch (e) { /* */ } };
  const act = async (fn, msg) => { try { list.setData(await fn()); toast(msg, 'ok'); refreshMe(); } catch (e) { toast(e, 'err'); } };
  const rows = list.data || [];
  return (
    <>
      <p className="small t-muted" style={{ marginTop: 0 }}>{t('Save home, office or a friend’s address. The default one fills the checkout.')}</p>
      {!list.data ? <Spinner /> : rows.map((a) => (
        <div key={a.id} className={'card pad mb acct-addr' + (a.isDefault ? ' def' : '')}>
          <div className="flex gap" style={{ alignItems: 'center' }}>
            <MapPin size={18} aria-hidden="true" />
            <b className="grow">{a.label || t('Address')}</b>
            {a.isDefault && <span className="badge green"><Star size={12} aria-hidden="true" /> {t('Default')}</span>}
          </div>
          {(a.name || a.phone) && <div className="small mt">{[a.name, a.phone].filter(Boolean).join(' · ')}</div>}
          <div className="small t-muted">{a.address}</div>
          <div className="flex gap mt" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn ghost small" onClick={() => setEdit(a)}><Pencil size={14} />{t('Edit')}</button>
            {!a.isDefault && <button type="button" className="btn ghost small" onClick={() => act(() => post(`/me/addresses/${a.id}/default`), t('Default address changed'))}><Star size={14} />{t('Make default')}</button>}
            <button type="button" className="btn ghost small t-red" onClick={async () => { if (await confirm({ title: t('Delete this address?'), ok: t('Delete'), danger: true })) act(() => apiDel(`/me/addresses/${a.id}`), t('Deleted')); }}><Trash2 size={14} />{t('Delete')}</button>
          </div>
        </div>
      ))}
      {list.data && rows.length < 10 && <Btn variant="secondary" className="block" onClick={() => setEdit('new')}><Plus size={16} />{t('Add an address')}</Btn>}
      {edit && <AddressSheet a={edit === 'new' ? null : edit} first={!rows.length} onClose={() => setEdit(null)} onSaved={(data) => { list.setData(data); setEdit(null); refreshMe(); }} />}
    </>
  );
}

function AddressSheet({ a, first, onClose, onSaved }) {
  const { me } = useApp();
  const toast = useToast();
  const [f, setF] = useState({ label: a?.label || (first ? 'Home' : ''), name: a?.name || me.user.name || '', phone: a?.phone || me.user.phone || '', isDefault: a ? a.isDefault : first });
  const [parts, setParts] = useState(() => splitAddress(a?.address || ''));
  const [show, setShow] = useState({});
  const [busy, setBusy] = useState(false);
  const errs = addressErrors(parts);
  async function save() {
    if (Object.keys(errs).length) { setShow({ pin: true, city: true, state: true, line: true }); return; }
    setBusy(true);
    try {
      const body = { ...f, parts };
      const saved = a ? await put(`/me/addresses/${a.id}`, body) : await post('/me/addresses', body);
      if (f.isDefault && !saved.isDefault) await post(`/me/addresses/${saved.id}/default`);
      onSaved(await get('/me/addresses'));
      toast(t('Saved'), 'ok');
    } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
  }
  return (
    <Sheet title={a ? t('Edit address') : t('Add an address')} onClose={onClose} footer={<Btn className="block" busy={busy} onClick={save}>{t('Save address')}</Btn>}>
      <div className="field"><span className="lbl">{t('Save as')}</span>
        <div className="chips">{['Home', 'Office', 'Other'].map((x) => <button key={x} type="button" className={'chip' + (f.label === x ? ' on' : '')} aria-pressed={f.label === x} onClick={() => setF({ ...f, label: x })}>{t(x)}</button>)}</div>
      </div>
      <Input label={t('Name of the person')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} autoComplete="name" placeholder={PH.name()} />
      <Input label={t('Mobile number')} type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={20} autoComplete="tel" placeholder={PH.phone()} />
      <div onBlur={(e) => { const k = { 'addr-pin': 'pin', 'addr-city': 'city', 'addr-state': 'state', 'addr-line': 'line' }[e.target.id]; if (k) setShow((s) => ({ ...s, [k]: true })); }}>
        <AddressFields a={parts} setA={setParts} errs={errs} show={show} />
      </div>
      <label className="flex gap small" style={{ alignItems: 'center', cursor: 'pointer' }}><input type="checkbox" checked={!!f.isDefault} disabled={a?.isDefault} onChange={(e) => setF({ ...f, isDefault: e.target.checked })} />{t('Use as my default address')}</label>
    </Sheet>
  );
}

function SecurityTab({ onLogout }) {
  const { me, acceptMe } = useApp();
  const [pin, setPin] = useState(false);
  const [busy, run] = useAction();
  const apkVer = useAppVersion();
  return (
    <>
      <div className="list">
        <button className="row" onClick={() => setPin(true)}>
          <div className="icon-circle c-purple"><KeyRound size={18} /></div>
          <div className="grow"><div className="title">{me.user.has_pin ? t('Change PIN') : t('Set a PIN')}</div><div className="sub">{me.user.has_pin ? t('You sign in with your email and PIN.') : t('Set a PIN to sign in on any phone. Without it you sign in with an email code.')}</div></div>
          <ChevronRight size={18} className="t-muted" />
        </button>
        <QuickUnlockRow />
        <button className="row" disabled={busy} onClick={() => run(() => post('/auth/logout-all'), t('Signed out on other devices'))}>
          <div className="icon-circle c-blue"><ShieldCheck size={18} /></div>
          <div className="grow"><div className="title">{t('Sign out on other devices')}</div><div className="sub">{t('Keeps only this device signed in.')}</div></div>
        </button>
        <Link className="row" to="/app">
          <div className="icon-circle c-green"><Download size={18} /></div>
          <div className="grow"><div className="title">{t('Android app (APK)')}</div><div className="sub">{t('Download and install 369numis on your phone')}{apkVer ? ` · ${apkVer}` : ''}</div></div>
          <ChevronRight size={18} className="t-muted" />
        </Link>
        <button className="row" onClick={onLogout}>
          <div className="icon-circle c-red"><LogOut size={18} /></div>
          <div className="grow"><div className="title t-red">{t('Sign out')}</div></div>
        </button>
      </div>
      {pin && <PinSheet hasPin={me.user.has_pin} onClose={() => setPin(false)} onDone={async () => { setPin(false); acceptMe(await get('/auth/me')); }} />}
    </>
  );
}

/** Account deletion: what happens to the data, what stops it, a typed "DELETE", and a fresh confirm that it is you. */
function DeleteTab() {
  const toast = useToast();
  const d = useLoad(() => get('/me/delete'), []);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const blockers = d.data?.blockers || [];
  async function go() {
    setBusy(true);
    try {
      await post('/me/delete', { confirm: word.trim() });
      try { ['sh_recent', 'sh-remember'].forEach((k) => localStorage.removeItem(k)); } catch (e) { /* */ }
      window.location.replace('/?deleted=1');
    } catch (e) { toast(e, 'err'); setBusy(false); }
  }
  return (
    <div className="card pad acct-delete">
      <h2 style={{ marginTop: 0 }}><Trash2 size={18} aria-hidden="true" /> {t('Delete my account')}</h2>
      <p className="small">{t('This cannot be undone. When you delete your account:')}</p>
      <ul className="small acct-list">
        <li>{t('Your login, name, mobile number, profile photo, saved addresses, wishlist, recently viewed list, alerts and PIN are deleted.')}</li>
        <li>{t('You are signed out on every device.')}</li>
        <li>{t('Orders and invoices you already placed stay with the shops that sold them, because sellers must keep their sales records. They are no longer linked to any account.')}</li>
        <li>{t('You can sign up again later with the same email, as a new account.')}</li>
      </ul>
      {!d.data ? <Spinner /> : blockers.length > 0 ? (
        <div className="warn-box red small" role="alert"><b>{t('You cannot delete your account yet:')}</b><ul>{blockers.map((b) => <li key={b}>{b}</li>)}</ul></div>
      ) : (
        <>
          <Input label={t('Type DELETE to confirm')} value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
          <p className="tiny t-muted">{t('For your safety we may ask you to confirm it is you (email code or PIN).')}</p>
          <Btn className="block danger" busy={busy} disabled={word.trim() !== 'DELETE'} onClick={go}><Trash2 size={16} />{t('Delete my account')}</Btn>
        </>
      )}
    </div>
  );
}

/* ---------- support ---------- */

function SiteMapTab() {
  const groups = [
    [t('Shop'), [['/', t('Home')], ['/cart', t('Cart')], ['/wishlist', t('Wishlist')], ['/learn', t('Learn')], ['/partner', t('Sell with us')], ['/app', t('Android app')]]],
    [t('My account'), MENU.flatMap(([, rows]) => rows).filter(([k]) => !/^[/#]/.test(k)).map(([k, l]) => [hrefOf(k), t(l)])],
    [t('Collector'), [['/collector/collection', t('My Collection')], ['/collector/watches', t('Saved searches & wantlist')], ['/collector/offers', t('My offers')], ['/library', t('Price guides')], ['/glossary', t('Glossary')]]],
    [t('Support'), [['/corner', t("Collector's Corner")], ['/help', t('Help')], ['/contact', t('Contact us')], ['/terms', t('Terms & Conditions')]]]
  ];
  return (
    <div className="card pad">
      <ul className="tree acct-tree">
        {groups.map(([g, rows]) => (
          <li key={g}><b>{g}</b>
            <ul>{rows.map(([to, l]) => <li key={to}><Link to={to}>{l}</Link></li>)}</ul>
          </li>
        ))}
      </ul>
    </div>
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
      <button className="btn small" onClick={() => setOpen(true)}>{p?.status === 'rejected' ? 'Ask again' : t('Sell with us')}</button>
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
      <Input label="Business / shop name *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} autoFocus placeholder={PH.shop()} />
      <Input label="Mobile number" type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={20} placeholder={PH.phone()} />
      <Input label="City" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} maxLength={80} placeholder={PH.city()} />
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
