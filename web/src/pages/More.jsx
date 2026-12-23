import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { TrendingUp, ChevronRight, Wallet, BarChart3, AlarmClock, Settings, Shield, Users, Tags, Link2, Database, History, Crown, UserCircle, Download, Bell, CheckCheck, Building2, Trash2, Copy, Share2, Pencil, ShoppingBag, Store, BookOpen, Package, ChevronDown, Plus, CornerDownRight, Bot, Percent, LifeBuoy } from 'lucide-react';
import { get, post, put, del } from '../api';
import { useApp } from '../store';
import { useCategories } from '../catalog';
import { Layout, TopBar, Fab, Avatar, SignOutRow, UserAvatar } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useConfirm, useToast, Sheet, Btn, Input, useAction } from '../ui';
import { dateTime, relTime } from '../format';
import { isApp, copyText, share, viewPdf } from '../native';

function Row({ icon: Icon, c = 'c-blue', title, sub, to, onClick, right }) {
  const nav = useNavigate();
  return (
    <button className="row" onClick={onClick || (() => nav(to))}>
      <div className={'icon-circle ' + c}><Icon size={20} /></div>
      <div className="grow"><div className="title">{title}</div>{sub && <div className="sub">{sub}</div>}</div>
      {right || <ChevronRight size={18} className="t-muted" />}
    </button>
  );
}

export default function MorePage() {
  const { me, settings, can, switchBusiness, biz } = useApp();
  const toast = useToast();
  const [pickBiz, setPickBiz] = useState(false);
  const u = me?.user || {};
  return (
    <Layout>
      <TopBar title="More" />
      <div className="page narrow">
        <button className="card pad flex gap" style={{ width: '100%', textAlign: 'left' }} onClick={() => (me.businesses.length > 1 ? setPickBiz(true) : null)}>
          <UserAvatar user={u} size={50} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="bold">{u.name || u.email}</div>
            <div className="small t-muted">{u.email}</div>
            <div className="small"><Building2 size={12} /> {me?.business?.name} · <span className="pill">{me?.role}</span>{me.businesses.length > 1 && <span className="t-muted"> · switch</span>}</div>
          </div>
        </button>

        <div className="section-title"><h2>Online shop</h2></div>
        <div className="list">
          <Row icon={ShoppingBag} c="c-green" title="Online orders" sub="Orders from your shop, shop visitors" to="/orders" />
          {biz?.shop_url && <Row icon={Store} c="c-blue" title="Share my shop" sub={biz.shop_url} onClick={() => share({ text: `${biz.name} – shop online:\n${biz.shop_url}`, target: 'whatsapp' })} right={<Share2 size={18} className="t-muted" />} />}
          {can('manager') && me?.user?.ai && <Row icon={Bot} c="c-purple" title="AI Agent" sub="Facebook & Instagram posts – made by AI, scheduled, with your approval" to="/agent" />}
          {can('manager') && me?.user?.ai && <Row icon={TrendingUp} c="c-green" title="Market prices" sub="AI compares your prices with other portals (eBay, Mintage World…)" to="/prices" />}
          <Row icon={Package} c="c-orange" title="My purchases" sub="Orders I placed in shops" to="/my-orders" />
        </div>

        <div className="section-title"><h2>Business</h2></div>
        <div className="list">
          <Row icon={AlarmClock} c="c-red" title="Reminders" sub="Payments to collect, bills to pay, stock to order" to="/reminders" />
          <Row icon={BarChart3} c="c-teal" title="Reports" sub="Stock, sales, profit, khata, day book" to="/reports" />
          <Row icon={Wallet} c="c-orange" title="Expenses" sub="Rent, salary, transport…" to="/expenses" />
          <Row icon={Tags} c="c-purple" title="Categories" to="/categories" />
          <Row icon={Link2} c="c-green" title="Public catalogue links" sub="Share selected items with customers" to="/links" />
        </div>

        <div className="section-title"><h2>Settings</h2></div>
        <div className="list">
          <Row icon={UserCircle} title="Profile & appearance" sub="Name, light / dark mode, email reminders" to="/settings/profile" />
          <Row icon={Shield} c="c-green" title="Sign-in & security" sub="PIN, fingerprint, devices" to="/settings/security" />
          {can('owner') && <Row icon={Settings} c="c-blue" title="Business details" sub="Name, address, GSTIN, invoice settings" to="/settings/business" />}
          <Row icon={Users} c="c-purple" title="Team" sub="Invite staff, set roles" to="/settings/team" />
          {can('manager') && <Row icon={Percent} c="c-red" title="Offers" sub="% off on products, sale on the whole shop" to="/settings/offers" />}
          {!u.is_admin && <Row icon={Crown} c="c-orange" title="My plan" sub="Plan, days left, product limit" to="/settings/plan" />}
          {can('owner') && <Row icon={Database} c="c-orange" title="Backup & data" sub="Backup, restore, import / export, clear" to="/settings/data" />}
          {can('manager') && <Row icon={History} c="c-teal" title="Activity log" to="/activity" />}
          {u.is_admin && <Row icon={Crown} c="c-red" title="Admin" sub="Logo, name, theme, email (SMTP), users" to="/admin" />}
          {u.is_admin && <Row icon={Store} c="c-orange" title="Partners & plans" sub="Home page order, plans, product limits, report" to="/admin/market" />}
          <Row icon={BookOpen} c="c-blue" title="User guide (PDF)" sub="How to use everything, step by step" onClick={async () => { if (!isApp()) { window.open('/docs/user-guide.pdf', '_blank', 'noopener'); return; } try { const r = await fetch('/docs/user-guide.pdf'); await viewPdf(await r.blob(), '369numis-User-Guide.pdf'); } catch (e) { toast(e, 'err'); } }} />
          <Row icon={LifeBuoy} c="c-teal" title="Help & contact us" sub="Questions, support, terms" to="/contact" />
          <Row icon={Download} c="c-green" title={isApp() ? 'Update the app' : 'Download Android app (APK)'} sub={isApp() ? 'Get the newest version of this app' : 'Install 369numis on your phone'} to="/app" />
          <SignOutRow />
        </div>
        <p className="center tiny t-muted mt2">{settings?.branding?.appName}</p>
      </div>
      {pickBiz && (
        <Sheet title="Switch business" onClose={() => setPickBiz(false)}>
          <div className="list">
            {me.businesses.map((b) => (
              <button key={b.id} className={'row' + (b.id === me.business?.id ? ' selected' : '')} onClick={async () => { try { await switchBusiness(b.id); setPickBiz(false); toast('Switched to ' + b.name, 'ok'); } catch (e) { toast(e, 'err'); } }}>
                <Avatar name={b.name} color="c-purple" /><div className="grow"><div className="title">{b.name}</div><div className="sub">{b.role}</div></div>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </Layout>
  );
}

export function NotificationsPage() {
  const nav = useNavigate();
  const { setUnread } = useApp();
  const list = useLoad(() => get('/notifications'), []);
  const open = async (n) => {
    if (!n.read_at) { try { await post(`/notifications/${n.id}/read`); } catch (e) { /* ignore */ } }
    if (n.link) nav(n.link); else list.reload();
  };
  const readAll = async () => { try { await post('/notifications/read-all'); setUnread(0); list.reload(); } catch (e) { /* ignore */ } };
  React.useEffect(() => { if (list.data) setUnread(list.data.unread); }, [list.data, setUnread]);
  return (
    <Layout>
      <TopBar title="Notifications" back="/" right={list.data?.unread > 0 && <button className="tb-btn" aria-label="Mark all read" onClick={readAll}><CheckCheck size={22} /></button>} />
      <div className="page narrow">
        <ErrorBox error={list.error} onRetry={list.reload} />
        {!list.data ? <Spinner /> : list.data.list.length ? (
          <div className="list">
            {list.data.list.map((n) => (
              <button key={n.id} className="row" onClick={() => open(n)} style={{ background: n.read_at ? undefined : 'rgba(var(--primary-rgb), .06)' }}>
                <div className="icon-circle c-orange"><Bell size={18} /></div>
                <div className="grow"><div className="title" style={{ fontWeight: n.read_at ? 500 : 700 }}>{n.title}</div><div className="sub">{n.body ? n.body + ' · ' : ''}{relTime(n.created_at)}</div></div>
              </button>
            ))}
          </div>
        ) : <Empty icon={Bell} title="No notifications" text="Reminders that are due show up here." />}
      </div>
    </Layout>
  );
}

export function CategoriesPage() {
  const { can } = useApp();
  const nav = useNavigate();
  const toast = useToast(); const confirm = useConfirm();
  const cats = useCategories();
  const [form, setForm] = useState(null); // { id?, name, color, parentId? }
  const [open, setOpen] = useState({});
  const [busy, run] = useAction();
  async function save() {
    const r = await run(() => (form.id ? put('/categories/' + form.id, form) : post('/categories', form)), 'Saved');
    if (r) { setForm(null); cats.reload(); if (form.parentId) setOpen((o) => ({ ...o, [form.parentId]: true })); }
  }
  async function remove(c) {
    const subs = cats.subsOf(c.id);
    const msg = c.parent_id ? `${c.items} item(s) will have no sub category. The items are not deleted.`
      : `${c.items} item(s) will have no category${subs.length ? ` and its ${subs.length} sub categor${subs.length === 1 ? 'y' : 'ies'} are deleted too` : ''}. The items are not deleted.`;
    if (!await confirm({ title: `Delete “${c.name}”?`, message: msg, ok: 'Delete', danger: true })) return;
    try { await del('/categories/' + c.id); setForm(null); cats.reload(); } catch (e) { toast(e, 'err'); }
  }
  const COLORS = ['#1F4FD8', '#0F7B5F', '#D9480F', '#7A1E3A', '#5B2EBC', '#0E7490', '#CA8A04', '#64748B'];
  const showItems = (c) => nav(`/items?${c.parent_id ? `category=${c.parent_id}&subcategory=${c.id}` : `category=${c.id}`}`);
  return (
    <Layout>
      <TopBar title="Categories" back="/more" />
      <div className="page narrow">
        <p className="small t-muted" style={{ marginTop: 0 }}>Categories, and sub categories inside them (e.g. Coin › Republic India). Tap a name to see its items.</p>
        {!cats.ready ? <Spinner /> : cats.tops.length ? (
          <div className="list cat-tree">
            {cats.tops.map((c) => {
              const subs = cats.subsOf(c.id);
              const isOpen = open[c.id] ?? subs.length <= 6;
              return (
                <React.Fragment key={c.id}>
                  <div className="row">
                    <button className="icon-btn" onClick={() => setOpen({ ...open, [c.id]: !isOpen })} aria-label={isOpen ? 'Hide sub categories' : 'Show sub categories'} disabled={!subs.length}>
                      {subs.length ? (isOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />) : <Tags size={16} style={{ color: c.color || 'var(--primary)' }} />}
                    </button>
                    <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0, cursor: 'pointer', color: 'inherit' }} onClick={() => showItems(c)}>
                      <div className="title">{c.name}</div><div className="sub">{c.items} item{c.items === 1 ? '' : 's'}{subs.length ? ` · ${subs.length} sub categor${subs.length === 1 ? 'y' : 'ies'}` : ''}</div>
                    </button>
                    {can('staff') && <button className="mini-btn" onClick={() => setForm({ name: '', color: '', parentId: c.id, parentName: c.name })}><Plus size={14} />Sub</button>}
                    {can('manager') && <button className="icon-btn" onClick={() => setForm({ ...c })} aria-label={`Edit ${c.name}`}><Pencil size={16} /></button>}
                  </div>
                  {isOpen && subs.map((x) => (
                    <div key={x.id} className="row sub">
                      <div className="icon-circle" style={{ background: (c.color || '#1F4FD8') + '18', color: c.color || 'var(--primary)' }}><CornerDownRight size={15} /></div>
                      <button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0, cursor: 'pointer', color: 'inherit' }} onClick={() => showItems(x)}>
                        <div className="title">{x.name}</div><div className="sub">{x.items} item{x.items === 1 ? '' : 's'}</div>
                      </button>
                      {can('manager') && <button className="icon-btn" onClick={() => setForm({ ...x })} aria-label={`Edit ${x.name}`}><Pencil size={16} /></button>}
                    </div>
                  ))}
                </React.Fragment>
              );
            })}
          </div>
        ) : <Empty icon={Tags} title="No categories" text="Group your items, e.g. Banknote, Coin – with sub categories like Republic India, British India." />}
      </div>
      {can('staff') && <Fab label="Add category" onClick={() => setForm({ name: '', color: '' })} />}
      {form && (
        <Sheet title={form.id ? (form.parent_id ? 'Edit sub category' : 'Edit category') : form.parentId ? `New sub category in ${form.parentName}` : 'New category'} onClose={() => setForm(null)} footer={<>
          {form.id ? <button className="btn danger secondary" onClick={() => remove(form)} aria-label="Delete"><Trash2 size={18} /></button> : <button className="btn secondary" onClick={() => setForm(null)}>Cancel</button>}
          <Btn busy={busy} disabled={!form.name.trim()} onClick={save}>Save</Btn>
        </>}>
          <Input label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus maxLength={60} onKeyDown={(e) => { if (e.key === 'Enter' && form.name.trim()) save(); }} />
          {!form.parentId && !form.parent_id && <div className="field"><label>Colour</label><div className="flex gap wrap">{COLORS.map((c) => <button key={c} type="button" className={'color-dot' + (form.color === c ? ' on' : '')} style={{ background: c }} onClick={() => setForm({ ...form, color: c })} aria-label={c} />)}</div></div>}
        </Sheet>
      )}
    </Layout>
  );
}

export function LinksPage() {
  const nav = useNavigate();
  const toast = useToast(); const confirm = useConfirm();
  const list = useLoad(() => get('/links'), []);
  async function revoke(l) {
    if (!await confirm({ title: 'Turn off this link?', message: 'People who open it will see “link turned off”.', ok: 'Turn off', danger: true })) return;
    try { await del('/links/' + l.id); list.reload(); toast('Link turned off', 'ok'); } catch (e) { toast(e, 'err'); }
  }
  return (
    <Layout>
      <TopBar title="Public links" back="/more" />
      <div className="page narrow">
        <div className="muted-box small mb">To make a new link: open <b>Items</b>, tap <b>Select</b>, choose items, then tap <b>Link</b>.</div>
        <ErrorBox error={list.error} onRetry={list.reload} />
        {!list.data ? <Spinner /> : list.data.length ? (
          <div className="list">
            {list.data.map((l) => (
              <div key={l.id} className="row" style={{ opacity: l.revoked_at ? 0.55 : 1 }}>
                <div className="icon-circle c-green"><Link2 size={18} /></div>
                <div className="grow"><div className="title">{l.title}</div><div className="sub">{l.items} items · {l.views} views · {l.revoked_at ? 'turned off' : dateTime(l.created_at)}</div></div>
                {!l.revoked_at && (
                  <div className="flex">
                    <button className="icon-btn" aria-label="Copy" onClick={async () => { await copyText(l.url); toast('Link copied', 'ok'); }}><Copy size={18} /></button>
                    <button className="icon-btn" aria-label="Share" onClick={() => share({ text: `${l.title}\n${l.url}` })}><Share2 size={18} /></button>
                    <button className="icon-btn t-red" aria-label="Turn off" onClick={() => revoke(l)}><Trash2 size={18} /></button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : <Empty icon={Link2} color="c-green" title="No links yet" text="Share a catalogue of chosen items (photos and price) with a customer, no sign-in needed." action={<button className="btn" onClick={() => nav('/items')}>Go to items</button>} />}
      </div>
    </Layout>
  );
}

export function ActivityPage({ admin }) {
  const list = useLoad(() => get(admin ? '/admin/activity' : '/activity'), [admin]);
  return (
    <Layout>
      <TopBar title={admin ? 'Admin activity' : 'Activity log'} back={admin ? '/admin' : '/more'} />
      <div className="page narrow">
        <ErrorBox error={list.error} onRetry={list.reload} />
        {!list.data ? <Spinner /> : list.data.length ? (
          <div className="list">
            {list.data.map((a) => (
              <div key={a.id} className="row">
                <div className="icon-circle c-teal"><History size={18} /></div>
                <div className="grow"><div className="title">{a.action.replace(/[._]/g, ' ')}{a.target ? ' · ' + a.target : ''}</div><div className="sub">{a.user_name || a.user_email || 'system'} · {dateTime(a.created_at)}{a.detail ? ' · ' + a.detail : ''}</div></div>
              </div>
            ))}
          </div>
        ) : <Empty icon={History} title="No activity yet" />}
      </div>
    </Layout>
  );
}
