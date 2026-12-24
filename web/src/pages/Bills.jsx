import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Tag, ShoppingCart, Plus, Trash2, Pencil, FileText, MessageCircle, Wallet, AlarmClock, Camera, Image as ImageIcon, X, User, Calendar, ChevronDown, Receipt, Undo2, FileStack } from 'lucide-react';
import { ReceiptSheet, CreditNoteSheet, KIND } from './Documents';
import { get, post, put, del, getBlob } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, TbBtn, Fab, SearchBox, ItemPicker, PartyPicker, FileGallery, PdfSheet, uploadFile } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useToast, useConfirm, Sheet, Btn, Input, Seg, Chips, Switch, useAction } from '../ui';
import { money, qty, date, today } from '../format';
import { share } from '../native';

const MODES = ['cash', 'upi', 'card', 'bank', 'cheque', 'credit'];

export function BillsPage() {
  const nav = useNavigate();
  const { can } = useApp();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') || 'sale';
  const [q, setQ] = useState('');
  const [due, setDue] = useState(false);
  const list = useLoad(() => get(`/txns?type=${tab}${due ? '&due=1' : ''}&limit=1000`), [tab, due]);
  const rows = useMemo(() => (list.data || []).filter((t) => !q || `${t.number} ${t.party_name} ${t.items}`.toLowerCase().includes(q.toLowerCase())), [list.data, q]);
  const total = rows.reduce((s, t) => s + t.total, 0);
  return (
    <Layout>
      <TopBar title="Bills" right={<TbBtn icon={FileStack} label="Quotes & receipts" onClick={() => nav("/documents")} />} />
      <div className="page">
        <Seg value={tab} onChange={(v) => { sp.set('tab', v); setSp(sp, { replace: true }); }} options={[{ value: 'sale', label: 'Sales' }, { value: 'purchase', label: 'Purchases' }]} />
        <div className="flex gap mt"><SearchBox value={q} onChange={setQ} placeholder="Search bill no., party or item" /></div>
        <div className="mt"><Chips value={due ? 'due' : 'all'} onChange={(v) => setDue(v === 'due')} options={[{ value: 'all', label: 'All' }, { value: 'due', label: 'Unpaid / due' }]} /></div>
        <ErrorBox error={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Spinner /> : rows.length ? (
          <>
            <div className="small t-muted mb">{rows.length} bill(s) · Total {money(total)}</div>
            <div className="list">
              {rows.map((t) => (
                <button key={t.id} className="row" onClick={() => nav('/bills/' + t.id)}>
                  <div className={'icon-circle ' + (tab === 'sale' ? 'c-green' : 'c-orange')}>{tab === 'sale' ? <Tag size={20} /> : <ShoppingCart size={20} />}</div>
                  <div className="grow"><div className="title">{t.party_name || (tab === 'sale' ? 'Cash sale' : 'Cash purchase')}</div><div className="sub">{t.number} · {date(t.date)} · {t.items}</div></div>
                  <div className="end"><div className="amt">{money(t.total)}</div>{t.due > 0.004 ? <span className="pill red">Due {money(t.due)}</span> : <span className="pill green">Paid</span>}</div>
                </button>
              ))}
            </div>
          </>
        ) : !list.loading && <Empty icon={tab === 'sale' ? Tag : ShoppingCart} title={`No ${tab === 'sale' ? 'sales' : 'purchases'} yet`} action={can('staff') && <button className="btn" onClick={() => nav('/bills/new?type=' + tab)}>New {tab}</button>} />}
      </div>
      {can('staff') && <Fab label={'New ' + tab} onClick={() => nav('/bills/new?type=' + tab)} />}
    </Layout>
  );
}

export function BillForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const editing = !!id;
  const existing = useLoad(() => (editing ? get('/txns/' + id) : Promise.resolve(null)), [id]);
  const type = editing ? existing.data?.type : (sp.get('type') === 'purchase' ? 'purchase' : 'sale');
  const items = useLoad(() => get('/items?active=1'), []);
  const parties = useLoad(() => get('/parties?active=1'), []);
  const [party, setParty] = useState(null); // {id,name} | {newName} | null
  const [lines, setLines] = useState([]);
  const [d, setD] = useState({ date: today(), discountType: 'amount', discountValue: '', taxPercent: '', taxType: 'tax', delivery: '', paidFull: true, paid: '', paymentMode: 'cash', notes: '' });
  const [pickItem, setPickItem] = useState(false);
  const [pickParty, setPickParty] = useState(false);
  const [more, setMore] = useState(false);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const isSale = type === 'sale';

  useEffect(() => {
    if (existing.data) {
      const t = existing.data;
      setParty(t.party_id ? { id: t.party_id, name: t.party_name } : null);
      setLines(t.lines.map((l) => ({ key: Math.random(), itemId: l.item_id, name: l.item_name, unit: l.unit, qty: l.qty, rate: l.rate })));
      setD({ date: t.date, discountType: t.discount_type, discountValue: t.discount_value || '', taxPercent: t.tax_percent || '', taxType: t.tax_type || 'tax', delivery: Number(t.delivery) || '', paidFull: t.paid >= t.total, paid: t.paid, paymentMode: t.payment_mode, notes: t.notes });
      setMore(!!(t.discount || t.tax || t.notes || Number(t.delivery)));
    }
  }, [existing.data]);
  useEffect(() => {
    const pre = sp.get('item');
    if (!editing && pre && items.data && !lines.length) {
      const it = items.data.find((x) => String(x.id) === pre);
      if (it) addItem(it);
    }
    const pp = sp.get('party');
    if (!editing && pp && parties.data && !party) { const p = parties.data.find((x) => String(x.id) === pp); if (p) setParty(p); }
  }, [items.data, parties.data]); // eslint-disable-line react-hooks/exhaustive-deps

  function addItem(it) {
    setPickItem(false);
    if (it.newName) { setLines((l) => [...l, { key: Math.random(), itemId: null, name: it.newName, unit: 'pcs', qty: 1, rate: '', isNew: true, salePrice: '' }]); return; }
    if (lines.some((x) => x.itemId === it.id && x.one)) { toast(`"${it.name}" is a single piece – it is already on the bill`, 'err'); return; }
    setLines((l) => {
      const ex = l.find((x) => x.itemId === it.id);
      if (ex) return l.map((x) => (x === ex ? { ...x, qty: Number(x.qty) + 1 } : x));
      return [...l, { key: Math.random(), itemId: it.id, name: it.name, unit: it.unit, qty: 1, rate: isSale ? it.sale_price : it.cost_price, stock: it.stock, one: it.quantity_item === false }];
    });
  }
  const setLine = (k, patch) => setLines((l) => l.map((x) => (x.key === k ? { ...x, ...patch } : x)));
  const subtotal = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
  const discount = d.discountType === 'percent' ? subtotal * (Number(d.discountValue) || 0) / 100 : Number(d.discountValue) || 0;
  const tax = (subtotal - discount) * (Number(d.taxPercent) || 0) / 100;
  const delivery = Number(d.delivery) || 0;
  const total = Math.round((subtotal - discount + tax + delivery) * 100) / 100;
  const paid = d.paidFull ? total : Number(d.paid) || 0;

  async function save(allowNegative) {
    if (!lines.length) { toast('Add at least one item', 'err'); return; }
    setBusy(true);
    try {
      const body = {
        type, date: d.date, discountType: d.discountType, discountValue: Number(d.discountValue) || 0, taxPercent: Number(d.taxPercent) || 0, taxType: d.taxType, delivery,
        paid, paymentMode: d.paidFull || paid > 0 ? d.paymentMode : 'credit', notes: d.notes, allowNegative: !!allowNegative,
        partyId: party && party.id ? party.id : null, partyName: party && party.newName ? party.newName : undefined,
        lines: lines.map((l) => ({ itemId: l.itemId, itemName: l.itemId ? undefined : l.name, qty: Number(l.qty), rate: Number(l.rate) || 0, salePrice: l.salePrice ? Number(l.salePrice) : undefined }))
      };
      const t = editing ? await put('/txns/' + id, body) : await post('/txns', body);
      for (const f of files) { try { await uploadFile({ file: f, ownerType: 'txn', ownerId: t.id, kind: 'bill' }); } catch (e) { toast(e, 'err'); } }
      toast(editing ? 'Bill updated' : `${isSale ? 'Sale' : 'Purchase'} saved · ${t.number}`, 'ok');
      nav('/bills/' + t.id + (editing ? '' : '?share=1'), { replace: true });
    } catch (e) {
      if (e.extra && e.extra.code === 'STOCK') {
        setBusy(false);
        if (await confirm({ title: 'Not enough stock', message: e.message + '\n\nSave anyway? The stock will become negative.', ok: 'Save anyway' })) return save(true);
        return;
      }
      toast(e, 'err');
    } finally { setBusy(false); }
  }

  if (editing && !existing.data) return <Layout><TopBar title="Edit bill" back /><div className="page">{existing.loading ? <Spinner /> : <ErrorBox error={existing.error} />}</div></Layout>;
  return (
    <Layout>
      <TopBar title={editing ? `Edit ${existing.data.number}` : isSale ? 'New Sale' : 'New Purchase'} back />
      <div className="page narrow">
        <div className="card pad">
          <div className="row2">
            <div className="field"><label>{isSale ? 'Customer' : 'Vendor / supplier'}</label>
              <button type="button" className="input" style={{ textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }} onClick={() => setPickParty(true)}>
                <User size={18} className="t-muted" /><span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{party ? party.name || party.newName : <span className="t-muted">{isSale ? 'Cash sale' : 'Cash purchase'}</span>}</span><ChevronDown size={16} />
              </button>
            </div>
            <Input label="Date" type="date" icon={Calendar} value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} max={today()} />
          </div>
        </div>

        <div className="section-title"><h2>Items</h2><span className="small t-muted">{lines.length} line(s)</span></div>
        {lines.map((l) => (
          <div key={l.key} className="line-card">
            <div className="flex gap"><b style={{ flex: 1 }}>{l.name}{l.isNew && <span className="pill green" style={{ marginLeft: 6 }}>new</span>}</b>
              <button className="icon-btn" style={{ width: 32, height: 32 }} aria-label="Remove line" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}><X size={16} /></button></div>
            <div className="row3 mt">
              {l.one ? <div className="field"><label>Qty</label><div className="input" style={{ background: 'var(--surface-2)' }} title="A one-off piece">1 · single piece</div></div>
                : <Input label={`Qty (${l.unit})`} type="number" inputMode="decimal" min="0" step="any" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} />}
              <Input label={isSale ? 'Rate' : 'Cost rate'} type="number" inputMode="decimal" min="0" step="0.01" value={l.rate} onChange={(e) => setLine(l.key, { rate: e.target.value })} />
              <div className="field"><label>Amount</label><div className="input" style={{ background: 'var(--surface-2)', fontWeight: 700 }}>{money((Number(l.qty) || 0) * (Number(l.rate) || 0))}</div></div>
            </div>
            {l.isNew && <Input label="Sale price (for the new item)" type="number" inputMode="decimal" min="0" step="0.01" value={l.salePrice} onChange={(e) => setLine(l.key, { salePrice: e.target.value })} />}
            {isSale && l.stock != null && Number(l.qty) > l.stock && <div className="small t-orange">Only {qty(l.stock)} in stock</div>}
          </div>
        ))}
        <button className="btn secondary block" onClick={() => setPickItem(true)}><Plus size={18} />Add item</button>

        <div className="card pad mt">
          <button className="btn ghost small" style={{ padding: 0 }} onClick={() => setMore(!more)}>{more ? '− Hide' : '+ Discount, tax, delivery & notes'}</button>
          {more && (
            <div className="mt">
              <div className="row2">
                <div className="field"><label>Discount</label>
                  <div className="flex gap">
                    <input className="input" type="number" inputMode="decimal" min="0" step="0.01" value={d.discountValue} onChange={(e) => setD({ ...d, discountValue: e.target.value })} />
                    <select className="input" style={{ width: 80 }} value={d.discountType} onChange={(e) => setD({ ...d, discountType: e.target.value })}><option value="amount">₹</option><option value="percent">%</option></select>
                  </div>
                </div>
                <Input label="Tax / GST %" type="number" inputMode="decimal" min="0" max="100" step="0.01" value={d.taxPercent} onChange={(e) => setD({ ...d, taxPercent: e.target.value })} />
              </div>
              <div className="row2">
                <div className="field"><label htmlFor="bill-taxtype">Show tax as</label>
                  <select id="bill-taxtype" className="input" value={d.taxType} onChange={(e) => setD({ ...d, taxType: e.target.value })}><option value="tax">Tax</option><option value="gst">CGST + SGST</option><option value="igst">IGST</option></select>
                </div>
                <Input label="Delivery charge" type="number" inputMode="decimal" min="0" step="0.01" value={d.delivery} onChange={(e) => setD({ ...d, delivery: e.target.value })} />
              </div>
              <Input label="Notes" as="textarea" value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} maxLength={1000} />
            </div>
          )}
          <dl className="kv mt">
            <dt>Subtotal</dt><dd>{money(subtotal)}</dd>
            {discount > 0 && <><dt>Discount</dt><dd className="t-red">− {money(discount)}</dd></>}
            {tax > 0 && <><dt>{d.taxType === 'gst' ? 'CGST + SGST' : d.taxType === 'igst' ? 'IGST' : 'Tax'}</dt><dd>{money(tax)}</dd></>}
            {delivery > 0 && <><dt>Delivery</dt><dd>{money(delivery)}</dd></>}
          </dl>
        </div>

        <div className="card pad mt">
          <Switch label={isSale ? 'Received in full' : 'Paid in full'} hint={!d.paidFull ? 'The balance goes to the party’s khata' : ''} checked={d.paidFull} onChange={(v) => setD({ ...d, paidFull: v })} />
          {!d.paidFull && <Input label={isSale ? 'Amount received now' : 'Amount paid now'} type="number" inputMode="decimal" min="0" step="0.01" value={d.paid} onChange={(e) => setD({ ...d, paid: e.target.value })} hint={`Balance ${money(Math.max(0, total - paid))}`} />}
          {(d.paidFull || paid > 0) && <><div className="label mb">Payment mode</div><Chips value={d.paymentMode} onChange={(v) => setD({ ...d, paymentMode: v })} options={MODES.filter((m) => m !== 'credit').map((m) => ({ value: m, label: m.toUpperCase() === 'UPI' ? 'UPI' : m[0].toUpperCase() + m.slice(1) }))} /></>}
        </div>

        {!editing && (
          <div className="card pad mt">
            <div className="label mb">{isSale ? 'Attach photo / document (optional)' : 'Bill photo / PDF (optional)'}</div>
            <div className="grid three">
              <label className="qa"><div className="icon-circle c-blue"><Camera size={20} /></div>Camera<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { setFiles([...files, ...e.target.files]); e.target.value = ''; }} /></label>
              <label className="qa"><div className="icon-circle c-green"><ImageIcon size={20} /></div>Gallery<input type="file" accept="image/*" multiple hidden onChange={(e) => { setFiles([...files, ...e.target.files]); e.target.value = ''; }} /></label>
              <label className="qa"><div className="icon-circle c-red"><FileText size={20} /></div>PDF<input type="file" accept="application/pdf" hidden onChange={(e) => { setFiles([...files, ...e.target.files]); e.target.value = ''; }} /></label>
            </div>
            {files.map((f, k) => <div key={k} className="flex gap small mt"><FileText size={16} /><span style={{ flex: 1 }}>{f.name}</span><button className="btn ghost small" onClick={() => setFiles(files.filter((_, j) => j !== k))}>Remove</button></div>)}
          </div>
        )}

        <div className="sticky-bar">
          <div className="total"><small>Total Amount</small><b>{money(total)}</b></div>
          <Btn busy={busy} onClick={() => save(false)} disabled={!lines.length}>{editing ? 'Save' : isSale ? 'Save sale' : 'Save purchase'}</Btn>
        </div>
      </div>
      {pickItem && <ItemPicker items={items.data || []} type={type} allowNew={!isSale} onClose={() => setPickItem(false)} onPick={addItem} />}
      {pickParty && <PartyPicker parties={(parties.data || []).filter((p) => p.type === 'both' || p.type === (isSale ? 'customer' : 'vendor'))} type={isSale ? 'customer' : 'vendor'} onClose={() => setPickParty(false)} onPick={(p) => { setParty(p); setPickParty(false); }} />}
    </Layout>
  );
}

export function BillDetail() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast(); const confirm = useConfirm();
  const { can, biz } = useApp();
  const t = useLoad(() => get('/txns/' + id), [id]);
  const [pdf, setPdf] = useState(sp.get('share') === '1');
  const [pay, setPay] = useState(null);
  const [doc, setDoc] = useState(null);
  const x = t.data;
  const isSale = x?.type === 'sale';
  const shareText = x ? `${isSale ? 'Invoice' : 'Purchase bill'} ${x.number}\n${biz?.name || ''}\nDate: ${date(x.date)}\nTotal: ${money(x.total)}${x.due > 0.004 ? `\nBalance due: ${money(x.due)}` : '\nPaid in full. Thank you!'}` : '';
  async function remove() {
    if (!await confirm({ title: `Delete ${x.number}?`, message: 'Stock and the party balance are corrected automatically.', ok: 'Delete', danger: true })) return;
    try { await del('/txns/' + id); toast('Deleted', 'ok'); nav('/bills?tab=' + x.type, { replace: true }); } catch (e) { toast(e, 'err'); }
  }
  return (
    <Layout>
      <TopBar title={x ? x.number : 'Bill'} back="/bills" right={x && can('manager') && !(biz?.lock_invoices && isSale) && <TbBtn icon={Pencil} label="Edit" onClick={() => nav(`/bills/${id}/edit`)} />} />
      <div className="page narrow">
        <ErrorBox error={t.error} onRetry={t.reload} />
        {!x ? <Spinner /> : (
          <>
            <div className="card pad">
              <div className="flex gap">
                <div className={'icon-circle ' + (isSale ? 'c-green' : 'c-orange')}>{isSale ? <Tag size={22} /> : <ShoppingCart size={22} />}</div>
                <div style={{ flex: 1 }}><div className="bold">{isSale ? 'Sale' : 'Purchase'} · {x.number}</div><div className="small t-muted">{date(x.date)} · {x.payment_mode}</div></div>
                {x.due > 0.004 ? <span className="pill red">Due {money(x.due)}</span> : <span className="pill green">Paid</span>}
              </div>
              <div className="mt" style={{ cursor: x.party_id ? 'pointer' : 'default' }} onClick={() => x.party_id && nav('/khata/' + x.party_id)}>
                <div className="label">{isSale ? 'Customer' : 'Vendor'}</div>
                <div className="bold">{x.party_name || (isSale ? 'Cash sale' : 'Cash purchase')}</div>
                {x.party_phone && <div className="small t-muted">{x.party_phone}</div>}
              </div>
              <div className="table-wrap mt">
                <table className="lines">
                  <thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Amount</th></tr></thead>
                  <tbody>{x.lines.map((l) => <tr key={l.id} onClick={() => l.item_id && nav('/items/' + l.item_id)} style={{ cursor: l.item_id ? 'pointer' : 'default' }}><td>{l.item_name}</td><td className="r nowrap">{qty(l.qty)} {l.unit || ''}</td><td className="r">{money(l.rate)}</td><td className="r bold">{money(l.amount)}</td></tr>)}</tbody>
                </table>
              </div>
              <dl className="kv mt">
                <dt>Subtotal</dt><dd>{money(x.subtotal)}</dd>
                {x.discount > 0 && <><dt>Discount{x.discount_type === 'percent' ? ` (${x.discount_value}%)` : ''}</dt><dd className="t-red">− {money(x.discount)}</dd></>}
                {x.tax > 0 && (x.tax_type === 'gst'
                  ? <><dt>CGST ({x.tax_percent / 2}%)</dt><dd>{money(Math.round(x.tax * 50) / 100)}</dd><dt>SGST ({x.tax_percent / 2}%)</dt><dd>{money(x.tax - Math.round(x.tax * 50) / 100)}</dd></>
                  : <><dt>{x.tax_type === 'igst' ? 'IGST' : 'Tax'} ({x.tax_percent}%)</dt><dd>{money(x.tax)}</dd></>)}
                {Number(x.delivery) > 0 && <><dt>Delivery charges</dt><dd>{money(x.delivery)}</dd></>}
                <dt className="bold" style={{ color: 'var(--text)' }}>Total</dt><dd style={{ fontSize: 18 }}>{money(x.total)}</dd>
                {Number(x.credited) > 0 && <><dt>Credit notes</dt><dd className="t-red">− {money(x.credited)}</dd></>}
                <dt>{isSale ? 'Received' : 'Paid'}</dt><dd className="t-green">{money(x.paid)}</dd>
                {x.due > 0.004 && <><dt>Balance due</dt><dd className="t-red">{money(x.due)}</dd></>}
              </dl>
              {x.due_date && x.due > 0.004 && <div className="small t-muted mt">Pay by {date(x.due_date)}{x.place_of_supply ? ` · place of supply ${x.place_of_supply}` : ''}</div>}
              {x.notes && <div className="muted-box mt" style={{ whiteSpace: 'pre-line' }}>{x.notes}</div>}
              {!!x.documents?.length && (
                <div className="mt"><div className="label">Receipts, credit notes & quotes</div>
                  {x.documents.map((d) => <button key={d.id} className="row" onClick={() => nav('/documents/' + d.id)}><span style={{ flex: 1, textAlign: 'left' }}>{KIND[d.kind]} {d.number}{d.status !== 'issued' ? ` (${d.status === 'converted' ? 'invoiced' : d.status})` : ''}</span><b>{money(d.kind === 'receipt' ? d.amount : d.total)}</b></button>)}
                </div>)}
            </div>
            <div className="grid two mt">
              <button className="btn" onClick={() => setPdf(true)}><FileText size={18} />{isSale ? 'Invoice PDF' : 'Bill PDF'}</button>
              <button className="btn wa" onClick={() => setPdf(true)}><MessageCircle size={18} />WhatsApp</button>
              {x.due > 0.004 && can('staff') && <button className="btn green" onClick={() => setPay({ amount: x.due })}><Wallet size={18} />{isSale ? 'Receive payment' : 'Make payment'}</button>}
              {isSale && x.due > 0.004 && can('staff') && <button className="btn secondary" onClick={() => setDoc('receipt')}><Receipt size={18} />Receipt</button>}
              {isSale && can('manager') && <button className="btn secondary" onClick={() => setDoc('credit')}><Undo2 size={18} />Credit note</button>}
              {x.due > 0.004 && x.party_id && <button className="btn secondary" onClick={() => nav(`/reminders?new=1&party=${x.party_id}&amount=${x.due}&title=${encodeURIComponent((isSale ? 'Collect ' : 'Pay ') + x.number + ' - ' + x.party_name)}`)}><AlarmClock size={18} />Reminder</button>}
            </div>
            <div className="card pad mt"><FileGallery label="Bill photos & documents" files={x.files} ownerType="txn" ownerId={x.id} kind="bill" onChange={t.reload} canEdit={can('staff')} /></div>
            {can('manager') && !(biz?.lock_invoices && isSale) && <button className="btn danger secondary block mt2" onClick={remove}><Trash2 size={18} />Delete bill</button>}
            {biz?.lock_invoices && isSale && <p className="small t-muted mt2">Issued invoices are locked (Business settings). Correct this one with a credit note.</p>}
          </>
        )}
      </div>
      {pdf && x && <PdfSheet title={isSale ? `Invoice ${x.number}` : `Bill ${x.number}`} text={shareText} phone={x.party_phone} onClose={() => { setPdf(false); if (sp.get('share')) { sp.delete('share'); setSp(sp, { replace: true }); } }} loader={() => getBlob(`/txns/${x.id}/pdf`)} />}
      {doc === 'receipt' && x && <ReceiptSheet txn={x} onClose={() => setDoc(null)} onDone={(r) => { setDoc(null); nav('/documents/' + r.id); }} />}
      {doc === 'credit' && x && <CreditNoteSheet txn={x} onClose={() => setDoc(null)} onDone={(r) => { setDoc(null); nav('/documents/' + r.id); }} />}
      {pay && (
        <Sheet title={isSale ? 'Receive payment' : 'Make payment'} onClose={() => setPay(null)} footer={<Btn className="block" onClick={async () => {
          try { const r = await post(`/txns/${id}/pay`, { amount: Number(pay.amount) }); t.setData(r); setPay(null); toast('Payment saved', 'ok'); } catch (e) { toast(e, 'err'); }
        }}>Save payment</Btn>}>
          <Input label="Amount" type="number" inputMode="decimal" min="0" step="0.01" value={pay.amount} onChange={(e) => setPay({ amount: e.target.value })} autoFocus hint={`Due ${money(x.due)}`} />
        </Sheet>
      )}
    </Layout>
  );
}
