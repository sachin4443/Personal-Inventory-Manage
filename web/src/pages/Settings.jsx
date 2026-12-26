import { ROLES, INVITE_ROLES } from '../lib/roles';
import { PH } from '../lib/placeholders';
import { ShopLogoPicker } from './Market';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { KeyRound, Fingerprint, Smartphone, Monitor, Trash2, LogOut, Mail, UserPlus, Users, Database, Download, Upload, RotateCcw, AlertTriangle, Plus, Sun, Moon, Laptop, FileSpreadsheet, Building2, ShieldCheck } from 'lucide-react';
import { startRegistration } from '@simplewebauthn/browser';
import { get, post, put, del, api, getBlob } from '../api';
import { useApp, isDarkOnly } from '../store';
import { Layout, TopBar, Avatar, AvatarPicker, PdfSheet } from '../components';
import { Spinner, ErrorBox, useLoad, useConfirm, useToast, Sheet, Btn, Input, Select, Switch, Seg, useAction } from '../ui';
import { dateTime, relTime } from '../format';
import { bio, isApp, webauthnSupported, saveFile, copyText, share } from '../native';
import { ImportSheet } from '../importer';

/* ---------------- Profile & appearance ---------------- */
export function ProfilePage() {
  const { me, acceptMe, settings } = useApp();
  const u = me.user;
  const [f, setF] = useState({ name: u.name || '', phone: u.phone || '', username: u.username || '' });
  const [busy, run] = useAction();
  const [newBiz, setNewBiz] = useState(null);
  const toast = useToast();
  const save = async (patch) => { const m = await run(() => post('/auth/me', patch), patch.name !== undefined ? 'Saved' : null); if (m) acceptMe(m); return m; };
  const mode = u.theme_mode || 'system';
  return (
    <Layout>
      <TopBar title="Profile & appearance" back="/more" />
      <div className="page narrow">
        <div className="card pad">
          <div className="profile-head"><AvatarPicker /><div><div className="bold">{u.email}</div><div className="small t-muted">Member since {dateTime(u.created_at).split(',')[0]}</div></div></div>
          <Input label="Your name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} placeholder={PH.name()} />
          <UsernameInput value={f.username} onChange={(x) => setF({ ...f, username: x })} />
          <Input label="Mobile" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={20} placeholder={PH.phone()} />
          <Btn busy={busy} disabled={!f.name.trim()} onClick={() => save(f)}>Save</Btn>
        </div>
        <div className="section-title"><h2>Appearance</h2></div>
        <div className="card pad">
          {isDarkOnly(settings?.theme) ? <p className="small t-muted">The site's theme (Royal Black &amp; Gold) is always dark.</p> : <Seg value={mode} onChange={(m) => { try { localStorage.setItem('sh_mode', m); } catch (e) { /* ignore */ } save({ themeMode: m }); }}
            options={[{ value: 'light', label: <><Sun size={16} /> Light</> }, { value: 'dark', label: <><Moon size={16} /> Dark</> }, { value: 'system', label: <><Laptop size={16} /> Auto</> }]} />}
        </div>
        <div className="section-title"><h2>Notifications</h2></div>
        <div className="card pad">
          <Switch checked={u.email_reminders} onChange={(x) => save({ emailReminders: x })} label="Email me when a reminder is due" hint={u.email} />
        </div>
        <div className="section-title"><h2>Businesses</h2></div>
        <div className="list">
          {me.businesses.map((b) => <div key={b.id} className="row"><div className="icon-circle c-purple"><Building2 size={18} /></div><div className="grow"><div className="title">{b.name}</div><div className="sub">{b.role}{b.id === me.business?.id ? ' · current' : ''}</div></div></div>)}
          <button className="row" onClick={() => setNewBiz('')}><div className="icon-circle c-green"><Plus size={18} /></div><div className="grow"><div className="title">Add another business</div><div className="sub">{me.partner?.status === 'pending' ? `Waiting for admin approval: ${me.partner.business_name}` : 'Separate items, bills and khata'}</div></div></button>
        </div>
      </div>
      {newBiz !== null && (
        <Sheet title="New business" onClose={() => setNewBiz(null)} footer={<Btn className="block" busy={busy} disabled={!newBiz.trim()} onClick={async () => {
          const m = await run(() => post('/auth/businesses', { name: newBiz }));
          if (!m) return;
          const created = m.businesses.find((b) => !me.businesses.some((x) => x.id === b.id));
          if (created) { acceptMe(await post('/auth/switch-business', { businessId: created.id })); toast('Business created', 'ok'); }
          else { acceptMe(m); toast('Request sent – the admin will approve your new business', 'ok'); }
          setNewBiz(null);
        }}>Create & switch</Btn>}>
          <Input label="Business / shop name" value={newBiz} onChange={(e) => setNewBiz(e.target.value)} autoFocus maxLength={120} />
        </Sheet>
      )}
    </Layout>
  );
}

/** Username to sign in with (besides the email). */
export function UsernameInput({ value, onChange }) {
  const bad = value && !/^[A-Za-z0-9._]{3,30}$/.test(value);
  return <Input label="Username (to sign in)" value={value} autoCapitalize="none" autoComplete="username" placeholder="e.g. sachin369" maxLength={30}
    onChange={(e) => onChange(e.target.value.replace(/\s/g, ''))} hint={bad ? '3 to 30 letters, numbers, dot or underscore.' : 'You can sign in with this or your email.'} />;
}

/** Quick sign-in on this device: the account is remembered, so only the PIN (or fingerprint) is asked. */
export function QuickUnlockRow() {
  const { me } = useApp();
  const [on, setOn] = useState(() => { try { return localStorage.getItem('sh_quick') !== '0'; } catch (e) { return true; } });
  const set = (x) => { try { localStorage.setItem('sh_quick', x ? '1' : '0'); } catch (e) { /* ignore */ } setOn(x); };
  return (
    <div className="row">
      <div className="icon-circle c-orange"><Smartphone size={20} /></div>
      <div className="grow"><div className="title">Quick sign-in on this device</div><div className="sub">{!me.user.has_pin ? 'Set a PIN first.' : on ? 'Only your PIN (or fingerprint) is asked – no email to type.' : 'Off: type email or username every time.'}</div></div>
      <span className="switch"><input type="checkbox" aria-label="Quick sign-in on this device" checked={on && !!me.user.has_pin} disabled={!me.user.has_pin} onChange={(e) => set(e.target.checked)} /><span /></span>
    </div>
  );
}

/* ---------------- Sign-in & security ---------------- */
export function PinSheet({ hasPin, onClose, onDone, note }) {
  const [cur, setCur] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [busy, run] = useAction();
  const ok = /^\d{6}$/.test(pin) && pin === pin2 && (!hasPin || cur.length >= 4);
  const numeric = (fn) => (e) => fn(e.target.value.replace(/\D/g, '').slice(0, 6));
  return (
    <Sheet title={hasPin ? 'Change PIN' : 'Set a PIN'} onClose={onClose} footer={<Btn className="block" busy={busy} disabled={!ok} onClick={async () => { if (await run(() => post('/auth/pin', { pin, currentPin: cur }), 'PIN saved')) onDone(); }}>Save PIN</Btn>}>
      {note && <p className="small" style={{ marginTop: 0, fontWeight: 600 }}>{note}</p>}
      <p className="small t-muted" style={{ marginTop: 0 }}>6 digits. Don’t use 123456, 000000 or your birth date.</p>
      {hasPin && <Input label="Current PIN" type="password" inputMode="numeric" autoComplete="current-password" value={cur} onChange={numeric(setCur)} />}
      <Input label="New PIN" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={numeric(setPin)} autoFocus={!hasPin} />
      <Input label="Repeat new PIN" type="password" inputMode="numeric" autoComplete="new-password" value={pin2} onChange={numeric(setPin2)} hint={pin2 && pin !== pin2 ? 'The PINs do not match.' : ''} />
    </Sheet>
  );
}

export function SecurityPage() {
  const { me, acceptMe, settings, logout } = useApp();
  const toast = useToast(); const confirm = useConfirm();
  const [pinSheet, setPinSheet] = useState(false);
  const [busy, run] = useAction();
  const [bioState, setBioState] = useState({ available: false, enrolled: false });
  const sessions = useLoad(() => get('/auth/sessions'), []);
  const auth = settings?.auth || {};
  useEffect(() => { bio.status().then(setBioState).catch(() => {}); }, []);
  const devices = me.devices || [];

  async function addFingerprintApp() {
    await run(async () => {
      const st = await bio.status();
      if (!st.available) throw new Error('This phone has no fingerprint set up. Add one in the phone’s Settings → Security first.');
      const reg = await post('/auth/device/register', { name: 'Android phone' });
      try { await bio.enroll(reg); } catch (e) { await del('/auth/devices/' + reg.deviceId).catch(() => {}); if (e.code === 'CANCELLED') return; throw e; }
      acceptMe(await get('/auth/me'));
      setBioState(await bio.status());
    }, 'Fingerprint turned on for this phone');
  }
  async function addPasskey() {
    await run(async () => {
      const { options, challengeId } = await post('/auth/webauthn/register/options');
      const response = await startRegistration({ optionsJSON: options });
      acceptMe(await post('/auth/webauthn/register/verify', { challengeId, response }));
    }, 'Fingerprint / passkey added');
  }
  async function removeDevice(d) {
    if (!await confirm({ title: `Remove “${d.name}”?`, message: 'It can no longer be used to sign in.', ok: 'Remove', danger: true })) return;
    try {
      acceptMe(await del('/auth/devices/' + d.id));
      if (isApp() && d.kind === 'android') { await bio.clear(); setBioState(await bio.status()); }
    } catch (e) { toast(e, 'err'); }
  }
  async function removePin() {
    if (!await confirm({ title: 'Remove PIN?', message: 'You will sign in with the email code or fingerprint.', ok: 'Remove', danger: true })) return;
    if (await run(() => del('/auth/pin'), 'PIN removed')) acceptMe(await get('/auth/me'));
  }
  async function endSession(s) {
    try { await del('/auth/sessions/' + s.id); sessions.reload(); } catch (e) { toast(e, 'err'); }
  }
  async function logoutOthers() {
    if (!await confirm({ title: 'Sign out other devices?', message: 'Every other phone and computer will need to sign in again with a passkey, fingerprint or email code (a PIN will not work there until then).', ok: 'Sign out others' })) return;
    if (await run(() => post('/auth/logout-all'), 'Other devices signed out')) sessions.reload();
  }

  return (
    <Layout>
      <TopBar title="Sign-in & security" back="/more" />
      <div className="page narrow">
        <p className="small t-muted" style={{ marginTop: 0 }}>You can always sign in with a code sent to <b>{me.user.email}</b>{me.user.username ? <> (or username <b>{me.user.username}</b>)</> : null}. Add a PIN or fingerprint to sign in faster.</p>
        <div className="list">
          <div className="row">
            <div className="icon-circle c-blue"><Mail size={20} /></div>
            <div className="grow"><div className="title">Email code (OTP)</div><div className="sub">Always on</div></div>
            <span className="pill green">On</span>
          </div>
          {auth.allowPin !== false && (
            <div className="row">
              <div className="icon-circle c-purple"><KeyRound size={20} /></div>
              <div className="grow"><div className="title">PIN</div><div className="sub">{me.user.has_pin ? 'Set' : 'Not set'} · unlocks only on devices where you signed in before{me.mfa?.required ? '; also your second step' : ''}</div></div>
              <button className="btn small secondary" onClick={() => setPinSheet(true)}>{me.user.has_pin ? 'Change' : 'Set PIN'}</button>
              {me.user.has_pin && <button className="icon-btn t-red" aria-label="Remove PIN" onClick={removePin}><Trash2 size={18} /></button>}
            </div>
          )}
          {auth.allowPin !== false && <QuickUnlockRow />}
          {auth.allowBiometric !== false && isApp() && (
            <div className="row">
              <div className="icon-circle c-green"><Fingerprint size={20} /></div>
              <div className="grow"><div className="title">Fingerprint on this phone</div><div className="sub">{bioState.enrolled ? 'On' : bioState.available ? 'Off' : 'No fingerprint set up on this phone'}</div></div>
              {!bioState.enrolled && <Btn className="small" busy={busy} disabled={!bioState.available} onClick={addFingerprintApp}>Turn on</Btn>}
            </div>
          )}
          {auth.allowBiometric !== false && webauthnSupported() && (
            <div className="row">
              <div className="icon-circle c-green"><Fingerprint size={20} /></div>
              <div className="grow"><div className="title">Fingerprint / passkey</div><div className="sub">Windows Hello, Touch ID, or your phone</div></div>
              <Btn className="small" busy={busy} onClick={addPasskey}>Add</Btn>
            </div>
          )}
        </div>

        {devices.length > 0 && (
          <>
            <div className="section-title"><h2>Fingerprint devices</h2></div>
            <div className="list">
              {devices.map((d) => (
                <div key={d.id} className="row">
                  <div className="icon-circle c-teal">{d.kind === 'android' ? <Smartphone size={18} /> : <Fingerprint size={18} />}</div>
                  <div className="grow"><div className="title">{d.name}</div><div className="sub">Added {dateTime(d.created_at)}{d.last_used_at ? ' · used ' + relTime(d.last_used_at) : ''}</div></div>
                  <button className="icon-btn t-red" aria-label="Remove" onClick={() => removeDevice(d)}><Trash2 size={18} /></button>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="section-title"><h2>Signed-in devices</h2>{sessions.data?.length > 1 && <button className="btn ghost small" onClick={logoutOthers}>Sign out others</button>}</div>
        <ErrorBox error={sessions.error} onRetry={sessions.reload} />
        {!sessions.data ? <Spinner /> : (
          <div className="list">
            {sessions.data.map((s) => (
              <div key={s.id} className="row">
                <div className="icon-circle c-blue">{/Android|iPhone/.test(s.device_name) ? <Smartphone size={18} /> : <Monitor size={18} />}</div>
                <div className="grow"><div className="title">{s.device_name}{s.current && <span className="pill green" style={{ marginLeft: 6 }}>This device</span>}</div><div className="sub">via {s.method} · active {relTime(s.last_seen_at)}</div></div>
                {s.current ? <button className="icon-btn t-red" aria-label="Sign out" onClick={logout}><LogOut size={18} /></button> : <button className="icon-btn t-red" aria-label="End" onClick={() => endSession(s)}><Trash2 size={18} /></button>}
              </div>
            ))}
          </div>
        )}
      </div>
      {pinSheet && <PinSheet hasPin={me.user.has_pin} onClose={() => setPinSheet(false)} onDone={async () => { setPinSheet(false); acceptMe(await get('/auth/me')); }} />}
    </Layout>
  );
}

/* ---------------- Business details ---------------- */
export function BusinessPage() {
  const { reloadBiz, refreshMe, can, me } = useApp();
  const nav = useNavigate();
  const b = useLoad(() => get('/business'), []);
  const [f, setF] = useState(null);
  const [sample, setSample] = useState(0);
  const [busy, run] = useAction();
  useEffect(() => {
    if (b.data) {
      const x = b.data;
      setF({ name: x.name, address: x.address || '', phone: x.phone || '', email: x.email || '', gstin: x.gstin || '', whatsapp: x.whatsapp || '', currency: x.currency || '₹', invoicePrefix: x.invoice_prefix, purchasePrefix: x.purchase_prefix, invoiceTerms: x.invoice_terms || '', lowStockDefault: x.low_stock_default || 0, shopEnabled: x.shop_enabled !== false, shopSlug: x.shop_slug || '', shopNote: x.shop_note || '', upiId: x.upi_id || '',
        deliveryCharge: x.delivery_charge == null ? '' : String(Number(x.delivery_charge)), freeDeliveryAbove: x.free_delivery_above == null ? '' : String(Number(x.free_delivery_above)), deliveryTime: x.delivery_time || '', orderHoldDays: String(x.order_hold_days || 3),
        state: x.state || '', paymentDays: String(x.payment_days || 0), lockInvoices: !!x.lock_invoices, chatEnabled: x.chat_enabled !== false,
        gstOn: Number(x.gst_percent) > 0, gstPercent: Number(x.gst_percent) > 0 ? String(Number(x.gst_percent)) : '18', gstIncluded: !!x.gst_included });
    }
  }, [b.data]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Layout>
      <TopBar title="Business details" back="/more" />
      <div className="page narrow">
        <ErrorBox error={b.error} onRetry={b.reload} />
        {!f ? <Spinner /> : (
          <fieldset disabled={!can('owner')} style={{ border: 0, padding: 0, margin: 0 }}>
            <div className="card pad">
              <Input label="Business / shop name *" value={f.name} onChange={set('name')} maxLength={120} />
              <Input label="Address" as="textarea" value={f.address} onChange={set('address')} maxLength={300} hint="Printed on invoices." />
              <div className="row2"><Input label="Phone" type="tel" value={f.phone} onChange={set('phone')} maxLength={20} /><Input label="WhatsApp number" type="tel" value={f.whatsapp} onChange={set('whatsapp')} maxLength={20} hint="With country code (91 for India), digits only" placeholder={PH.whatsapp()} /></div>
              <div className="row2"><Input label="Email" type="email" value={f.email} onChange={set('email')} maxLength={120} placeholder={PH.email()} /><Input label="GSTIN" value={f.gstin} onChange={set('gstin')} maxLength={20} /></div>
            </div>
            <div className="section-title"><h2>Bills & stock</h2></div>
            <div className="card pad">
              <div className="row3">
                <Input label="Sale bill prefix" value={f.invoicePrefix} onChange={set('invoicePrefix')} maxLength={12} />
                <Input label="Purchase prefix" value={f.purchasePrefix} onChange={set('purchasePrefix')} maxLength={12} />
                <Input label="Currency" value={f.currency} onChange={set('currency')} maxLength={4} />
              </div>
              <Input label="Invoice footer / terms" as="textarea" value={f.invoiceTerms} onChange={set('invoiceTerms')} maxLength={500} placeholder="e.g. Goods once sold will not be taken back. Thank you!" />
              <Input label="Default low-stock alert for new items" type="number" min="0" value={f.lowStockDefault} onChange={set('lowStockDefault')} />
              <div className="row2">
                <Input label="Your state" value={f.state} onChange={set('state')} maxLength={60} hint="Used for 'place of supply' on invoices, e.g. Rajasthan" />
                <Input label="Payment days" type="number" min="0" max="365" value={f.paymentDays} onChange={set('paymentDays')} hint="Due date on unpaid invoices (0 = none)" />
              </div>
              <Switch checked={f.lockInvoices} onChange={(v) => setF({ ...f, lockInvoices: v })} label="Lock issued sale invoices" hint="An invoice can then not be edited or deleted; you correct it with a credit note. Ask your accountant whether you need this." />
              <Switch checked={f.chatEnabled} onChange={(v) => setF({ ...f, chatEnabled: v })} label="Chat button in the shop" hint="An assistant answers simple questions; the rest comes to Leads → Shop chat for your team." />
              <div className="label mt">Sample invoices for your accountant</div>
              <div className="small t-muted">Made-up data, marked SAMPLE. Nothing is saved.</div>
              <div className="chips mt">{[[1, 'One item'], [2, 'Many items (2+ pages)'], [3, 'With discount'], [4, 'Credit note']].map(([n, l]) => <button key={n} type="button" className="chip" onClick={() => setSample(n)}>{l}</button>)}</div>
            </div>
            <div className="section-title"><h2>Online shop</h2></div>
            <div className="card pad">
              {b.data && <ShopLogoPicker biz={b.data} onChange={(x) => b.setData(x)} />}
              <Switch label="Shop is open" hint="Customers can see your active items with a photo link and order online." checked={f.shopEnabled} onChange={(x) => setF({ ...f, shopEnabled: x })} />
              <Input label="Shop link" value={f.shopSlug} onChange={(e) => setF({ ...f, shopSlug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} maxLength={40} hint={`${location.origin}/shop/${f.shopSlug}`} />
              <Input label="Message on the shop page" as="textarea" value={f.shopNote} onChange={set('shopNote')} maxLength={500} placeholder="e.g. Free delivery above ₹999. Payment by UPI." />
              <Input label="UPI ID for payments" value={f.upiId} onChange={set('upiId')} maxLength={60} placeholder="e.g. yourname@upi" hint="Shown to the customer after an order, with a Pay button." />
              <div className="section-title"><h2>Delivery &amp; handling (shown before ordering)</h2></div>
              <p className="small t-muted">Buyers see this on every product and in the cart. Leave the charge empty to use the site's default{b.data?.delivery_default != null ? ` (₹${Number(b.data.delivery_default)})` : ''}.</p>
              <div className="grid two">
                <Input label="Delivery & handling (₹)" type="number" inputMode="decimal" min="0" value={f.deliveryCharge} onChange={set('deliveryCharge')} placeholder={b.data?.delivery_default != null ? `Default ${Number(b.data.delivery_default)}` : 'e.g. 100'} hint="0 = always free" />
                <Input label="Free delivery above (₹)" type="number" inputMode="decimal" min="0" value={f.freeDeliveryAbove} onChange={set('freeDeliveryAbove')} placeholder="e.g. 999" hint="Optional" />
              </div>
              <Input label="Delivery time" value={f.deliveryTime} onChange={set('deliveryTime')} maxLength={120} placeholder="e.g. Dispatched in 2 days, delivered in 4–7 days" />
              <Input label="Hold a single piece for a new order (days)" type="number" inputMode="numeric" min="1" max="30" value={f.orderHoldDays} onChange={set('orderHoldDays')}
                hint="While an order waits for your invoice, its single pieces can't be ordered or billed by anyone else. After these days the hold ends by itself." />
              <div className="section-title"><h2>GST (shown before ordering)</h2></div>
              <Switch label="I charge GST" hint="Off: the cart says no GST is charged. On: buyers see the GST before they order; you can still change it on each invoice." checked={f.gstOn} onChange={(x) => setF({ ...f, gstOn: x })} />
              {f.gstOn && (
                <div className="grid two">
                  <Input label="GST %" type="number" inputMode="decimal" min="0" max="50" value={f.gstPercent} onChange={set('gstPercent')} hint="e.g. 3, 5, 12 or 18" />
                  <Switch label="My prices already include GST" hint={f.gstIncluded ? 'The cart shows “incl. GST”; nothing is added.' : 'GST is added on the items in the cart.'} checked={f.gstIncluded} onChange={(x) => setF({ ...f, gstIncluded: x })} />
                </div>
              )}
              {b.data?.shop_url && (
                <div className="grid two">
                  <button type="button" className="btn secondary" onClick={async () => { await copyText(b.data.shop_url); }}>Copy shop link</button>
                  <button type="button" className="btn wa" onClick={() => share({ text: `${f.name} – shop online:\n${b.data.shop_url}`, target: 'whatsapp' })}>Share on WhatsApp</button>
                </div>
              )}
            </div>
            {can('owner') && <Btn className="block mt2" busy={busy} disabled={!f.name.trim()} onClick={async () => { if (await run(() => put('/business', { ...f, gstPercent: f.gstOn ? f.gstPercent : '', gstIncluded: f.gstOn && f.gstIncluded }), 'Saved')) { reloadBiz(); refreshMe(); b.reload(); } }}>Save</Btn>}
            {can('owner') && !me?.user?.is_admin && <button type="button" className="btn secondary block mt" onClick={() => nav('/settings/store-account')}>Store account: rename, disable or delete</button>}
            {sample > 0 && <PdfSheet title={`Sample invoice ${sample}`} onClose={() => setSample(0)} loader={() => getBlob(`/documents/samples/${sample}.pdf`)} />}
          </fieldset>
        )}
      </div>
    </Layout>
  );
}

/* ---------------- Team ---------------- */
const ROLE_TEXT = Object.fromEntries(Object.entries(ROLES).map(([k, r]) => [k, r.text]));
const ROLE_OPTIONS = INVITE_ROLES.map((value) => ({ value, label: ROLES[value].label }));
export function TeamPage() {
  const { me, can, refreshMe } = useApp();
  const toast = useToast(); const confirm = useConfirm();
  const team = useLoad(() => get('/team'), []);
  const [inv, setInv] = useState(null);
  const [busy, run] = useAction();
  async function changeRole(m, role) { try { await put('/team/' + m.id, { role }); team.reload(); toast('Role changed', 'ok'); } catch (e) { toast(e, 'err'); } }
  async function removeMember(m) {
    if (!await confirm({ title: `Remove ${m.name || m.email}?`, message: 'They lose access to this business.', ok: 'Remove', danger: true })) return;
    try { await del('/team/' + m.id); team.reload(); } catch (e) { toast(e, 'err'); }
  }
  async function leave() {
    if (!await confirm({ title: 'Leave this business?', message: 'You lose access until the owner invites you again.', ok: 'Leave', danger: true })) return;
    try { await post('/business/leave'); await refreshMe(); } catch (e) { toast(e, 'err'); }
  }
  return (
    <Layout>
      <TopBar title="Team" back="/more" />
      <div className="page narrow">
        <ErrorBox error={team.error} onRetry={team.reload} />
        {!team.data ? <Spinner /> : (
          <>
            <div className="list">
              {team.data.members.map((m) => (
                <div key={m.id} className="row">
                  <Avatar name={m.name || m.email} color="c-purple" />
                  <div className="grow"><div className="title">{m.name || m.email}{m.id === me.user.id && ' (you)'}</div><div className="sub">{m.email}{m.last_login_at ? ' · seen ' + relTime(m.last_login_at) : ''}</div></div>
                  {can('owner') && m.role !== 'owner' ? (
                    <>
                      <select className="input" style={{ width: 'auto', minHeight: 36, padding: '4px 8px' }} value={m.role} onChange={(e) => changeRole(m, e.target.value)}>
                        {ROLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                      <button className="icon-btn t-red" aria-label="Remove" onClick={() => removeMember(m)}><Trash2 size={18} /></button>
                    </>
                  ) : <span className="pill">{ROLES[m.role]?.label || m.role}</span>}
                </div>
              ))}
            </div>
            {team.data.invites.length > 0 && (
              <>
                <div className="section-title"><h2>Invited (not registered yet)</h2></div>
                <div className="list">
                  {team.data.invites.map((i) => (
                    <div key={i.id} className="row">
                      <div className="icon-circle c-orange"><Mail size={18} /></div>
                      <div className="grow"><div className="title">{i.email}</div><div className="sub">{ROLES[i.role]?.label || i.role} · invited {relTime(i.created_at)}</div></div>
                      {can('owner') && <button className="icon-btn t-red" aria-label="Cancel invite" onClick={async () => { await del('/team/invites/' + i.id).catch((e) => toast(e, 'err')); team.reload(); }}><Trash2 size={18} /></button>}
                    </div>
                  ))}
                </div>
              </>
            )}
            <div className="card pad mt2 small">
              {Object.entries(ROLES).map(([k, r]) => <div key={k}><b>{r.label}:</b> <span className="t-muted">{r.text}</span></div>)}
            </div>
            {can('owner') && <button className="btn block mt2" onClick={() => setInv({ email: '', role: 'staff' })}><UserPlus size={18} />Invite someone</button>}
            {!can('owner') && <button className="btn danger secondary block mt2" onClick={leave}><LogOut size={18} />Leave this business</button>}
          </>
        )}
      </div>
      {inv && (
        <Sheet title="Invite to your business" onClose={() => setInv(null)} footer={<Btn className="block" busy={busy} disabled={!inv.email} onClick={async () => {
          const r = await run(() => post('/team/invite', inv));
          if (r) { toast(r.added ? 'Added. They can see the business now.' : r.emailed ? 'Invitation emailed.' : 'Invited. (Email could not be sent — tell them to register with this email.)', 'ok'); setInv(null); team.reload(); }
        }}><Users size={18} />Invite</Btn>}>
          <Input label="Their email" type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value.trim() })} autoFocus />
          <Select label="Role" value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })} options={ROLE_OPTIONS} hint={ROLE_TEXT[inv.role]} />
          <p className="small t-muted">If they are not registered yet, they register with this email and see your business automatically.</p>
        </Sheet>
      )}
    </Layout>
  );
}

/* ---------------- Backup & data ---------------- */
const PART_LABEL = { items: 'Items (and their stock)', sales: 'Sale bills', purchases: 'Purchase bills', payments: 'Khata payments', expenses: 'Expenses', parties: 'Customers & vendors', files: 'Photos & attachments', reminders: 'Reminders', links: 'Public links', activity: 'Activity log' };
const fmtSize = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

export function DataPage() {
  const toast = useToast();
  const [sp] = useSearchParams();
  const backups = useLoad(() => get('/data/backups'), []);
  const [busy, run] = useAction();
  const [restore, setRestore] = useState(null);
  const [clear, setClear] = useState(false);
  const [imp, setImp] = useState(sp.get('import') === '1');
  return (
    <Layout>
      <TopBar title="Backup & data" back="/more" />
      <div className="page narrow">
        <div className="section-title" style={{ marginTop: 0 }}><h2>Backups</h2><Btn className="small" busy={busy} onClick={async () => { if (await run(() => post('/data/backups'), 'Backup created')) backups.reload(); }}><Plus size={16} />Backup now</Btn></div>
        <p className="small t-muted" style={{ marginTop: 0 }}>A backup is made automatically every night, and before any clear or restore.</p>
        <ErrorBox error={backups.error} onRetry={backups.reload} />
        {!backups.data ? <Spinner /> : backups.data.length ? (
          <div className="list">
            {backups.data.map((b) => (
              <div key={b.id} className="row">
                <div className="icon-circle c-orange"><Database size={18} /></div>
                <div className="grow"><div className="title">{dateTime(b.created_at)}</div><div className="sub">{b.kind} · {fmtSize(b.size)}{b.copied ? ' · copied off-site' : ''}{b.copy_error ? ' · off-site copy failed' : ''}</div></div>
                <button className="icon-btn" aria-label="Download" onClick={async () => { try { const f = await getBlob(`/data/backups/${b.id}/download`); await saveFile(f.blob, f.name); } catch (e) { toast(e, 'err'); } }}><Download size={18} /></button>
                <button className="icon-btn" aria-label="Restore" onClick={() => setRestore({ b, text: '' })}><RotateCcw size={18} /></button>
                <button className="icon-btn t-red" aria-label="Delete" onClick={async () => { await del('/data/backups/' + b.id).catch((e) => toast(e, 'err')); backups.reload(); }}><Trash2 size={18} /></button>
              </div>
            ))}
          </div>
        ) : <div className="card pad small t-muted">No backups yet.</div>}

        <RestoreTests backups={backups.data} />

        <div className="section-title"><h2>Import & export</h2></div>
        <div className="list">
          {[['items', 'Items (stock)', 'Excel template = your NUMISPRO sheet'], ['parties', 'Customers & vendors', 'name, type, phone, email, address, opening_balance'], ['expenses', 'Expenses', 'date, category, amount, mode, note']].map(([k, t, sub]) => (
            <button key={k} className="row" onClick={() => setImp(k)}><div className="icon-circle c-green"><Upload size={18} /></div><div className="grow"><div className="title">Import {t.toLowerCase()} from Excel / CSV</div><div className="sub">{sub}</div></div></button>
          ))}
          {[['items.xlsx', 'Export items to Excel'], ['items.csv', 'Export items to CSV'], ['parties.xlsx', 'Export customers & vendors to Excel'], ['expenses.xlsx', 'Export expenses to Excel']].map(([f0, t]) => (
            <button key={f0} className="row" onClick={async () => { try { const f = await getBlob('/data/export/' + f0); await saveFile(f.blob, f.name); } catch (e) { toast(e, 'err'); } }}><div className="icon-circle c-blue"><FileSpreadsheet size={18} /></div><div className="grow"><div className="title">{t}</div></div></button>
          ))}
        </div>

        <div className="section-title"><h2>Danger zone</h2></div>
        <div className="danger-zone">
          <div className="flex gap"><AlertTriangle size={20} className="t-red" /><div style={{ flex: 1 }}><b>Clear data</b><div className="small t-muted">Remove chosen data, e.g. to start fresh. A backup is made first.</div></div><button className="btn danger small" onClick={() => setClear(true)}>Clear…</button></div>
        </div>
      </div>
      {restore && (
        <Sheet title="Restore backup" onClose={() => setRestore(null)} footer={<Btn className="block danger" busy={busy} disabled={restore.text !== 'RESTORE'} onClick={async () => {
          const r = await run(() => post(`/data/backups/${restore.b.id}/restore`, { confirm: 'RESTORE' }), 'Restored');
          if (r) { setRestore(null); backups.reload(); }
        }}>Restore</Btn>}>
          <div className="warn-box small">All current data of this business is replaced with the backup from <b>{dateTime(restore.b.created_at)}</b>. A safety backup of the current data is made first.</div>
          <Input label="Type RESTORE to confirm" value={restore.text} onChange={(e) => setRestore({ ...restore, text: e.target.value.toUpperCase() })} autoCapitalize="characters" />
        </Sheet>
      )}
      {clear && <ClearWizard onClose={() => setClear(false)} onDone={() => { setClear(false); backups.reload(); }} />}
      {imp && <ImportSheet kind={imp} onClose={() => setImp(false)} />}
    </Layout>
  );
}

function ClearWizard({ onClose, onDone }) {
  const toast = useToast();
  const prev = useLoad(() => get('/data/preview'), []);
  const [sel, setSel] = useState(new Set());
  const [text, setText] = useState('');
  const [busy, run] = useAction();
  const p = prev.data;
  const effective = new Set(sel);
  if (p) for (const [k, deps] of Object.entries(p.depends)) if (effective.has(k)) deps.forEach((d) => effective.add(d));
  const toggle = (k) => { const s = new Set(sel); if (s.has(k)) s.delete(k); else s.add(k); setSel(s); };
  return (
    <Sheet title="Clear data" onClose={onClose} footer={<Btn className="block danger" busy={busy} disabled={!effective.size || text !== 'DELETE'} onClick={async () => {
      const r = await run(() => post('/data/clear', { parts: [...effective], confirm: 'DELETE' }));
      if (r) { toast(`Removed. Backup saved${r.backup ? ': ' + r.backup.name : ''}.`, 'ok'); onDone(); }
    }}><Trash2 size={18} />Delete selected</Btn>}>
      {!p ? <Spinner /> : (
        <>
          <div className="list">
            {p.parts.map((k) => {
              const forced = effective.has(k) && !sel.has(k);
              return (
                <label key={k} className="row" style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={effective.has(k)} disabled={forced} onChange={() => toggle(k)} style={{ width: 20, height: 20 }} />
                  <div className="grow"><div className="title">{PART_LABEL[k]}</div><div className="sub">{p.counts[k]} record{p.counts[k] === 1 ? '' : 's'}{forced ? ' · included because of your choice above' : ''}</div></div>
                </label>
              );
            })}
          </div>
          {(sel.has('sales') || sel.has('purchases')) && !sel.has('items') && <div className="muted-box small mt">Stock of items is corrected back when bills are removed.</div>}
          <Input label="Type DELETE to confirm" value={text} onChange={(e) => setText(e.target.value.toUpperCase())} autoCapitalize="characters" />
        </>
      )}
    </Sheet>
  );
}

/* Restore test: the server loads a backup into a separate test area, checks row counts, links and every file's
   checksum, then throws the test area away. The live data is never touched. Also runs by itself once a month. */
function RestoreTests({ backups }) {
  const tests = useLoad(() => get('/data/backups/tests'), []);
  const [busy, run] = useAction();
  const last = tests.data && tests.data[0];
  return (
    <>
      <div className="section-title"><h2>Restore test</h2>
        <Btn className="small" busy={busy} disabled={!backups || !backups.length} onClick={async () => { if (await run(() => post('/data/backups/test', {}), null)) tests.reload(); }}><ShieldCheck size={16} />Test latest backup</Btn>
      </div>
      <p className="small t-muted" style={{ marginTop: 0 }}>Checks that the latest backup can really be restored: it is loaded into a separate test area (your live data is not touched), and the number of rows and every photo's checksum are compared. This also runs by itself once a month.</p>
      <ErrorBox error={tests.error} onRetry={tests.reload} />
      {!tests.data ? <Spinner /> : !tests.data.length ? <div className="card pad small t-muted">Not tested yet.</div> : (
        <div className="list">
          {tests.data.slice(0, 5).map((t) => (
            <div key={t.id} className="row">
              <div className={'icon-circle ' + (t.ok ? 'c-green' : 'c-red')}>{t.ok ? <ShieldCheck size={18} /> : <AlertTriangle size={18} />}</div>
              <div className="grow">
                <div className="title">{t.ok ? 'Passed' : 'Failed'} · {dateTime(t.created_at)}{t.trigger === 'monthly' ? ' · monthly' : ''}</div>
                <div className="sub">{t.backup_name ? `Backup ${t.backup_name}. ` : ''}{t.summary.replace(/^(Passed|Failed): /, '')}</div>
                {!t.ok && t.details && t.details.problems && t.details.problems.length > 1 && (
                  <details className="small"><summary>All problems ({t.details.problems.length})</summary><ul>{t.details.problems.map((p, i) => <li key={i}>{p}</li>)}</ul></details>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {last && !last.ok && <p className="small t-red">The last restore test failed. Make a new backup now (Backup now), then test again. If it fails again, download a backup and contact support.</p>}
    </>
  );
}
