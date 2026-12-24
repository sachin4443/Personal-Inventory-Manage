import { ConsentCard } from './Leads';
import React, { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BookUser, Pencil, Phone, MessageCircle, ArrowDownLeft, ArrowUpRight, Tag, ShoppingCart, AlarmClock, Trash2, FileSpreadsheet, CheckSquare, X, Eye, EyeOff, Globe , Target } from 'lucide-react';
import { get, post, put, del } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, TbBtn, Fab, SearchBox, Avatar } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useToast, useConfirm, Sheet, Btn, Input, Select, Chips, Switch, useAction } from '../ui';
import { ImportSheet } from '../importer';
import { money, date, today, relTime } from '../format';
import { share } from '../native';

export function PartyForm({ party, onClose, onSaved, defaultType = 'customer' }) {
  const [f, setF] = useState(party ? { name: party.name, type: party.type, phone: party.phone, email: party.email, address: party.address, gstin: party.gstin, state: party.state || '', openingBalance: party.opening_balance || '', notes: party.notes, active: party.active !== false }
    : { name: '', type: defaultType, phone: '', email: '', address: '', gstin: '', state: '', openingBalance: '', notes: '', active: true });
  const [busy, run] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title={party ? 'Edit party' : 'New customer / vendor'} onClose={onClose} footer={<>
      <button className="btn secondary" onClick={onClose}>Cancel</button>
      <Btn busy={busy} disabled={!f.name.trim()} onClick={async () => { const r = await run(() => (party ? put('/parties/' + party.id, f) : post('/parties', f)), 'Saved'); if (r) onSaved(r); }}>Save</Btn>
    </>}>
      <Input label="Name *" value={f.name} onChange={set('name')} autoFocus maxLength={120} />
      <Select label="Type" value={f.type} onChange={set('type')} options={[{ value: 'customer', label: 'Customer (buys from you)' }, { value: 'vendor', label: 'Vendor / supplier (you buy from)' }, { value: 'both', label: 'Both' }]} />
      <div className="row2"><Input label="Mobile" type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} maxLength={20} /><Input label="Email" type="email" value={f.email} onChange={set('email')} maxLength={120} /></div>
      <Input label="Address" as="textarea" value={f.address} onChange={set('address')} maxLength={300} />
      <Input label="State" value={f.state} onChange={set('state')} maxLength={60} hint="For place of supply on invoices, e.g. Gujarat" />
      <div className="row2"><Input label="GSTIN" value={f.gstin} onChange={set('gstin')} maxLength={20} /><Input label="Opening balance" type="number" inputMode="decimal" step="0.01" value={f.openingBalance} onChange={set('openingBalance')} hint="+ they owe you, − you owe them" /></div>
      <Input label="Notes" as="textarea" value={f.notes} onChange={set('notes')} maxLength={1000} />
      <Switch label="Active" hint="Inactive people are hidden from lists and bills (their khata stays)." checked={f.active} onChange={(x) => setF({ ...f, active: x })} />
    </Sheet>
  );
}

export function KhataPage() {
  const nav = useNavigate();
  const { can } = useApp();
  const [sp, setSp] = useSearchParams();
  const f = sp.get('f') || 'all';
  const [q, setQ] = useState('');
  const [form, setForm] = useState(false);
  const [imp, setImp] = useState(false);
  const [sel, setSel] = useState(null);
  const toast = useToast(); const confirm = useConfirm();
  const showAll = sp.get('show') || 'active';
  const list = useLoad(() => get('/parties' + (showAll === 'active' ? '?active=1' : showAll === 'inactive' ? '?active=0' : '')), [showAll]);
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function bulk(kind) {
    const ids = [...sel];
    if (kind === 'delete' && !await confirm({ title: `Delete ${ids.length} customer(s) / vendor(s)?`, message: 'Their payments are deleted. Bills stay, without the name link. Tip: Deactivate hides them instead.', ok: 'Delete', danger: true })) return;
    try {
      const r = kind === 'delete' ? await post('/parties/bulk-delete', { ids }) : await post('/parties/bulk-active', { ids, active: kind === 'on' });
      toast(kind === 'delete' ? `${r.deleted} deleted` : `${r.updated} updated`, 'ok'); setSel(null); list.reload();
    } catch (e) { toast(e, 'err'); }
  }
  const rows = useMemo(() => (list.data || []).filter((p) => {
    if (q && !(p.name + ' ' + p.phone).toLowerCase().includes(q.toLowerCase())) return false;
    if (f === 'customer') return p.type !== 'vendor';
    if (f === 'vendor') return p.type !== 'customer';
    if (f === 'receive') return p.balance > 0.004;
    if (f === 'pay') return p.balance < -0.004;
    return true;
  }), [list.data, q, f]);
  const receive = (list.data || []).reduce((s, p) => s + (p.balance > 0 ? p.balance : 0), 0);
  const pay = (list.data || []).reduce((s, p) => s + (p.balance < 0 ? -p.balance : 0), 0);
  return (
    <Layout>
      <TopBar title="Khata" right={<>
        {can('staff') && <TbBtn icon={Target} label="Leads" onClick={() => nav('/khata/leads')} />}
        {can('manager') && <TbBtn icon={FileSpreadsheet} label="Import from Excel" onClick={() => setImp(true)} />}
        {can('manager') && <TbBtn icon={sel ? X : CheckSquare} label={sel ? 'Cancel selection' : 'Select'} onClick={() => setSel(sel ? null : new Set())} />}
      </>} />
      <div className="page">
        {sel && (
          <div className="selectbar">
            <b style={{ flex: 1 }}>{sel.size} selected</b>
            <button className="btn" onClick={() => setSel(new Set(rows.map((p) => p.id)))}>All</button>
            <button className="btn" disabled={!sel.size} onClick={() => bulk('on')} aria-label="Activate"><Eye size={16} /></button>
            <button className="btn" disabled={!sel.size} onClick={() => bulk('off')} aria-label="Deactivate"><EyeOff size={16} /></button>
            <button className="btn" disabled={!sel.size} onClick={() => bulk('delete')} aria-label="Delete"><Trash2 size={16} /></button>
          </div>
        )}
        <div className="grid two">
          <button className="stat green" onClick={() => setSp({ f: 'receive' }, { replace: true })}><div className="icon-circle c-green" style={{ background: 'transparent' }}><ArrowDownLeft size={22} /></div><div><div className="lbl">You will get</div><div className="val">{money(receive)}</div></div></button>
          <button className="stat red" onClick={() => setSp({ f: 'pay' }, { replace: true })}><div className="icon-circle c-red" style={{ background: 'transparent' }}><ArrowUpRight size={22} /></div><div><div className="lbl">You will give</div><div className="val">{money(pay)}</div></div></button>
        </div>
        <div className="flex gap mt"><SearchBox value={q} onChange={setQ} placeholder="Search name or mobile" /></div>
        <div className="mt"><Chips value={f} onChange={(v) => setSp({ f: v }, { replace: true })} options={[{ value: 'all', label: 'All' }, { value: 'customer', label: 'Customers' }, { value: 'vendor', label: 'Vendors' }, { value: 'receive', label: 'To receive' }, { value: 'pay', label: 'To pay' }]} /></div>
        <div className="mt"><Chips value={showAll} onChange={(v) => { sp.set('show', v); setSp(sp, { replace: true }); }} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'Everyone' }]} /></div>
        <ErrorBox error={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Spinner /> : rows.length ? (
          <div className="list">
            {rows.map((p) => (
              <button key={p.id} className={'row ' + (sel && sel.has(p.id) ? 'selected ' : '') + (p.active === false ? 'inactive' : '')} onClick={() => (sel ? toggle(p.id) : nav('/khata/' + p.id))}>
                {sel && <input type="checkbox" readOnly checked={sel.has(p.id)} style={{ width: 20, height: 20, accentColor: 'var(--primary)' }} />}
                <Avatar name={p.name} color={p.type === 'vendor' ? 'c-orange' : 'c-blue'} />
                <div className="grow"><div className="title">{p.name} {p.online && <span className="badge blue"><Globe size={11} /> online</span>} {p.active === false && <span className="badge">Inactive</span>}</div><div className="sub">{p.phone || (p.type === 'both' ? 'Customer & vendor' : p.type === 'vendor' ? 'Vendor' : 'Customer')}</div></div>
                <div className="end">
                  {Math.abs(p.balance) > 0.004 ? <><div className={'amt ' + (p.balance > 0 ? 't-green' : 't-red')}>{money(Math.abs(p.balance))}</div><div className="tiny t-muted">{p.balance > 0 ? 'to receive' : 'to pay'}</div></> : <span className="pill">Settled</span>}
                </div>
              </button>
            ))}
          </div>
        ) : !list.loading && <Empty icon={BookUser} title="No customers or vendors" text="They are added automatically when you make a sale or purchase, or add one now." action={can('staff') && <div className="flex gap" style={{ justifyContent: 'center' }}><button className="btn" onClick={() => setForm(true)}>Add customer / vendor</button>{can('manager') && <button className="btn secondary" onClick={() => setImp(true)}><FileSpreadsheet size={18} />Import Excel</button>}</div>} />}
      </div>
      {can('staff') && !sel && <Fab label="Add party" onClick={() => setForm(true)} />}
      {imp && <ImportSheet kind="parties" onClose={() => setImp(false)} onDone={() => list.reload()} />}
      {form && <PartyForm onClose={() => setForm(false)} onSaved={(p) => { setForm(false); nav('/khata/' + p.id); }} defaultType={f === 'vendor' || f === 'pay' ? 'vendor' : 'customer'} />}
    </Layout>
  );
}

export function PartyDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast(); const confirm = useConfirm();
  const { can, biz } = useApp();
  const p = useLoad(() => get('/parties/' + id), [id]);
  const [edit, setEdit] = useState(false);
  const [pay, setPay] = useState(null);
  const [paying, runPay] = useAction();
  const x = p.data;
  const reminderText = x ? (x.balance > 0
    ? `Namaste ${x.name},\nYour pending balance with ${biz?.name || 'us'} is ${money(x.balance)}. Kindly pay at the earliest.\nThank you!`
    : `Namaste ${x.name},\nWe will pay the pending amount of ${money(-x.balance)} soon.\n— ${biz?.name || ''}`) : '';
  async function remove() {
    if (!await confirm({ title: `Delete ${x.name}?`, message: 'Their payments are deleted. Bills stay, without the party.', ok: 'Delete', danger: true })) return;
    try { await del('/parties/' + id); toast('Deleted', 'ok'); nav('/khata', { replace: true }); } catch (e) { toast(e, 'err'); }
  }
  async function delPayment(l) {
    if (!await confirm({ title: 'Delete this payment?', message: money(l.amount), ok: 'Delete', danger: true })) return;
    try { await del(`/parties/${id}/payments/${l.ref_id}`); p.reload(); } catch (e) { toast(e, 'err'); }
  }
  return (
    <Layout>
      <TopBar title={x ? x.name : 'Khata'} back="/khata" right={x && can('staff') && <TbBtn icon={Pencil} label="Edit" onClick={() => setEdit(true)} />} />
      <div className="page narrow">
        <ErrorBox error={p.error} onRetry={p.reload} />
        {!x ? <Spinner /> : (
          <>
            <div className="card pad">
              <div className="flex gap">
                <Avatar name={x.name} size={52} color={x.type === 'vendor' ? 'c-orange' : 'c-blue'} />
                <div style={{ flex: 1, minWidth: 0 }}><div className="bold" style={{ fontSize: 18 }}>{x.name}</div><div className="small t-muted">{[x.phone, x.email].filter(Boolean).join(' · ') || x.type}</div></div>
              </div>
              <div className={'mt ' + (x.balance > 0.004 ? 'ok-box' : x.balance < -0.004 ? 'danger-box' : 'muted-box')} style={{ textAlign: 'center' }}>
                <div className="small">{x.balance > 0.004 ? 'You will get' : x.balance < -0.004 ? 'You will give' : 'All settled'}</div>
                <div style={{ fontSize: 26, fontWeight: 800 }}>{money(Math.abs(x.balance))}</div>
              </div>
              <div className="grid two mt">
                {can('staff') && <button className="btn green" onClick={() => setPay({ direction: 'in', amount: x.balance > 0 ? x.balance : '', mode: 'cash', note: '', date: today() })}><ArrowDownLeft size={18} />Got money</button>}
                {can('staff') && <button className="btn danger" onClick={() => setPay({ direction: 'out', amount: x.balance < 0 ? -x.balance : '', mode: 'cash', note: '', date: today() })}><ArrowUpRight size={18} />Gave money</button>}
                {x.phone && <a className="btn secondary" href={`tel:${x.phone}`}><Phone size={18} />Call</a>}
                <button className="btn wa" onClick={() => share({ text: reminderText, target: 'whatsapp', phone: x.phone })}><MessageCircle size={18} />WhatsApp</button>
              </div>
              <div className="grid three mt">
                <button className="qa" onClick={() => nav(`/bills/new?type=sale&party=${x.id}`)}><div className="icon-circle c-green"><Tag size={20} /></div>Sale</button>
                <button className="qa" onClick={() => nav(`/bills/new?type=purchase&party=${x.id}`)}><div className="icon-circle c-orange"><ShoppingCart size={20} /></div>Purchase</button>
                <button className="qa" onClick={() => nav(`/reminders?new=1&party=${x.id}${x.balance ? '&amount=' + Math.abs(x.balance) : ''}&title=${encodeURIComponent((x.balance >= 0 ? 'Collect from ' : 'Pay ') + x.name)}`)}><div className="icon-circle c-red"><AlarmClock size={20} /></div>Reminder</button>
              </div>
            </div>
            {x.reminders.length > 0 && (
              <div className="list mt">
                {x.reminders.map((r) => <button key={r.id} className="row" onClick={() => nav('/reminders')}><div className="icon-circle c-orange"><AlarmClock size={18} /></div><div className="grow"><div className="title">{r.title}</div><div className="sub">{relTime(r.due_at)}</div></div>{r.amount ? <b className="small">{money(r.amount)}</b> : null}</button>)}
              </div>
            )}
            <div className="section-title"><h2>Ledger</h2><span className="small t-muted">{x.ledger.length} entries</span></div>
            {x.ledger.length ? (
              <div className="list">
                {x.ledger.map((l, k) => {
                  const isPay = l.kind.startsWith('payment');
                  const label = l.kind === 'sale' ? `Sale ${l.ref}` : l.kind === 'purchase' ? `Purchase ${l.ref}` : l.kind === 'payment_in' ? 'Payment received' : 'Payment made';
                  return (
                    <div key={k} className="row" onClick={() => (!isPay ? nav('/bills/' + l.ref_id) : null)}>
                      <div className={'icon-circle ' + (l.kind === 'sale' || l.kind === 'payment_out' ? 'c-green' : 'c-red')}>{l.kind === 'sale' ? <Tag size={18} /> : l.kind === 'purchase' ? <ShoppingCart size={18} /> : l.kind === 'payment_in' ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}</div>
                      <div className="grow"><div className="title">{label}</div><div className="sub">{date(l.date)}{isPay ? ' · ' + l.ref : l.paid > 0 ? ` · paid ${money(l.paid)}` : ''}</div></div>
                      <div className="end"><div className="amt">{money(l.amount)}</div>{isPay && can('manager') && <button className="btn ghost small" style={{ minHeight: 24, padding: 0 }} onClick={(e) => { e.stopPropagation(); delPayment(l); }}>Delete</button>}</div>
                    </div>
                  );
                })}
              </div>
            ) : <div className="card pad small t-muted">No entries yet.</div>}
            {(x.address || x.gstin || x.notes) && <div className="card pad mt small">{x.address && <div><b>Address:</b> {x.address}</div>}{x.gstin && <div><b>GSTIN:</b> {x.gstin}</div>}{x.notes && <div style={{ whiteSpace: 'pre-line' }}><b>Notes:</b> {x.notes}</div>}</div>}
            {x.type !== 'vendor' && <ConsentCard party={x} onChange={p.reload} />}
            {can('manager') && <button className="btn danger secondary block mt2" onClick={remove}><Trash2 size={18} />Delete party</button>}
          </>
        )}
      </div>
      {edit && <PartyForm party={x} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); p.reload(); }} />}
      {pay && (
        <Sheet title={pay.direction === 'in' ? 'Money received' : 'Money given'} onClose={() => setPay(null)} footer={<Btn className={'block ' + (pay.direction === 'in' ? 'green' : 'danger')} busy={paying} disabled={!(Number(pay.amount) > 0)} onClick={async () => {
          const r = await runPay(() => post(`/parties/${id}/payments`, { ...pay, amount: Number(pay.amount) }), 'Saved');
          if (r) { setPay(null); p.setData((d) => ({ ...d, ...r })); p.reload(); }
        }}>Save</Btn>}>
          <Input label="Amount" type="number" inputMode="decimal" min="0" step="0.01" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} autoFocus />
          <div className="row2">
            <Select label="Mode" value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'bank', label: 'Bank' }, { value: 'card', label: 'Card' }, { value: 'cheque', label: 'Cheque' }]} />
            <Input label="Date" type="date" value={pay.date} max={today()} onChange={(e) => setPay({ ...pay, date: e.target.value })} />
          </div>
          <Input label="Note" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} maxLength={300} />
        </Sheet>
      )}
    </Layout>
  );
}
