import React, { useState } from 'react';
import { deliveryFor } from '../lib/catalog';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ShoppingBag, RotateCcw, Ban, Phone, MessageCircle, FileText, Copy, Share2, Store, Users, Eye, IndianRupee, Package, Truck, CheckCircle2, XCircle, MapPin, Clock, Receipt, Trash2, Plus, Send, Pencil, FileCheck2, Lock } from 'lucide-react';
import { get, put, post, del, fileUrl, getBlob } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, PdfSheet, ItemPicker } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useToast, useConfirm, Chips, Btn, useAction, Switch, Seg, Input, Sheet } from '../ui';
import { money, dateTime } from '../format';
import { copyText, share } from '../native';
import { StatusBadge } from './Shop';

/** Online orders of this business + shop visitors. */
export function OrdersPage() {
  const nav = useNavigate();
  const toast = useToast();
  const { can } = useApp();
  const [sp] = useSearchParams();
  const [status, setStatus] = useState(sp.get('status') || '');
  const [cancelling, setCancelling] = useState(null);
  const list = useLoad(() => get('/orders' + (status ? '?status=' + status : '')), [status]);
  const stats = useLoad(() => get('/orders/stats?days=30'), []);
  const st = stats.data;
  return (
    <Layout>
      <TopBar title="Online orders" back="/more" />
      <div className="page">
        {st && (
          <>
            <div className="card pad">
              <div className="flex gap" style={{ alignItems: 'center' }}>
                <Store size={20} className="t-primary" />
                <div style={{ flex: 1, minWidth: 0 }}><b>Your shop link</b><div className="small t-muted" style={{ wordBreak: 'break-all' }}>{st.shopUrl}</div></div>
              </div>
              {!st.shopEnabled && <div className="warn-box small mt">The shop is closed. Open it in More → Business details → Online shop.</div>}
              <div className="grid three mt">
                <button className="btn secondary small" onClick={async () => { await copyText(st.shopUrl); toast('Link copied', 'ok'); }}><Copy size={14} />Copy</button>
                <button className="btn wa small" onClick={() => share({ text: `Shop online:\n${st.shopUrl}`, target: 'whatsapp' })}><Share2 size={14} />WhatsApp</button>
                <a className="btn ghost small" href={st.shopUrl} target="_blank" rel="noreferrer"><Eye size={14} />Open</a>
              </div>
            </div>
            <div className="grid two mt">
              <div className="stat blue" style={{ display: 'block' }}><div className="lbl"><Users size={13} /> Shop visitors (30 days)</div><div className="val">{st.visitors}</div><div className="tiny t-muted">{st.views} page views</div></div>
              <div className="stat green" style={{ display: 'block' }}><div className="lbl"><ShoppingBag size={13} /> Orders (30 days)</div><div className="val">{st.orders}</div><div className="tiny t-muted">{money(st.amount)} · {st.customers} customer(s)</div></div>
            </div>
            {st.topItems.length > 0 && (
              <div className="card pad mt small">
                <b>Most viewed products</b>
                {st.topItems.slice(0, 5).map((t) => <div key={t.item_id} className="flex" style={{ justifyContent: 'space-between' }}><span>{t.code} · {t.name}</span><b>{t.views}</b></div>)}
              </div>
            )}
          </>
        )}
        <div className="mt"><Chips value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, { value: 'new', label: 'Needs invoice' }, { value: 'confirmed', label: 'Confirmed' }, { value: 'shipped', label: 'Shipped' }, { value: 'delivered', label: 'Delivered' }, { value: 'cancelled', label: 'Cancelled' }]} /></div>
        <ErrorBox error={list.error} onRetry={list.reload} />
        {!list.data ? <Spinner /> : list.data.length ? (
          <div className="list">
            {list.data.map((o) => (
              <div key={o.id} className="row order-row" role="link" tabIndex={0} onClick={() => nav('/orders/' + o.id)} onKeyDown={(e) => { if (e.key === 'Enter') nav('/orders/' + o.id); }}>
                <div className={'icon-circle ' + (o.status === 'new' ? 'c-orange' : o.status === 'cancelled' ? 'c-red' : 'c-blue')}><ShoppingBag size={18} /></div>
                <div className="grow">
                  <div className="title">{o.number} · {o.name}</div><div className="sub">{o.items || '—'}</div>
                  {o.status === 'cancelled' && o.cancel_reason && <div className="tiny t-red">Cancelled: {o.cancel_reason}</div>}
                  <div className="tiny t-muted">{dateTime(o.created_at)}</div>
                </div>
                <div className="end">
                  <div className="amt">{money(o.total)}</div><StatusBadge s={o.status} business />
                  {o.txn_id && !o.published_at && o.status !== 'cancelled' && <span className="tiny t-primary">not published</span>}
                  {can('manager') && !['cancelled', 'delivered'].includes(o.status) && (
                    <button className="btn ghost small t-red row-cancel" onClick={(e) => { e.stopPropagation(); setCancelling(o); }} aria-label={`Cancel order ${o.number}`}><XCircle size={14} />Cancel</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : <Empty icon={ShoppingBag} title={status ? 'No orders here' : 'No online orders yet'} text={status ? 'Try another filter.' : 'Share your shop link or a product on WhatsApp. Orders appear here, and you get a notification and an email.'} />}
      </div>
      {cancelling && <CancelOrderSheet order={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); list.reload(); stats.reload(); }} />}
    </Layout>
  );
}

const NEXT = [['shipped', 'Shipped', Truck], ['delivered', 'Delivered', CheckCircle2]];
const GST_RATES = [3, 5, 12, 18, 28];
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Same sums as the server: GST on the items after discount, delivery charge added after tax. */
function calc(f) {
  const subtotal = r2(f.lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0));
  const dv = f.discountOn ? Number(f.discountValue) || 0 : 0;
  const discount = r2(f.discountType === 'percent' ? subtotal * dv / 100 : dv);
  const pct = f.taxOn ? Number(f.taxPercent) || 0 : 0;
  const tax = r2((subtotal - discount) * pct / 100);
  const delivery = f.deliveryOn ? r2(Number(f.delivery) || 0) : 0;
  const taxes = !tax ? [] : f.taxType === 'gst' ? [[`CGST (${pct / 2}%)`, r2(tax / 2)], [`SGST (${pct / 2}%)`, r2(tax - r2(tax / 2))]] : [[`${f.taxType === 'igst' ? 'IGST' : 'Tax'} (${pct}%)`, tax]];
  return { subtotal, discount, tax, taxes, delivery, total: r2(subtotal - discount + tax + delivery) };
}

function formFrom(x) {
  const inv = x.invoice;
  const src = inv ? inv.lines : x.ordered;
  // a new invoice starts from what the buyer saw before ordering: the delivery & handling and the GST of the shop
  const t = x.terms || {};
  const itemsTotal = (x.ordered || []).reduce((s, l) => s + Number(l.qty) * Number(l.rate), 0);
  const del = !inv && t.delivery ? deliveryFor(itemsTotal, t.delivery).amount : null;
  const gstAdd = !inv && t.gst && !t.gst.included ? Number(t.gst.percent) : 0;
  return {
    lines: src.map((l) => ({ itemId: l.item_id, name: l.item_name, code: l.code, qty: Number(l.qty), rate: Number(l.rate), photo: (x.lines.find((y) => y.item_id === l.item_id) || {}).photo, stock: (x.ordered.find((y) => y.item_id === l.item_id) || {}).stock })),
    taxOn: inv ? Number(inv.tax_percent) > 0 : gstAdd > 0, taxType: inv && inv.tax_type ? inv.tax_type : 'gst', taxPercent: inv && Number(inv.tax_percent) > 0 ? Number(inv.tax_percent) : gstAdd || 18,
    deliveryOn: inv ? Number(inv.delivery) > 0 : del > 0, delivery: inv && Number(inv.delivery) > 0 ? Number(inv.delivery) : del > 0 ? del : '',
    discountOn: inv ? Number(inv.discount) > 0 : false, discountType: inv ? inv.discount_type : 'amount', discountValue: inv && Number(inv.discount_value) > 0 ? Number(inv.discount_value) : '',
    notes: inv ? inv.notes : ''
  };
}
const payload = (f) => ({
  lines: f.lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty), rate: Number(l.rate) })),
  taxType: f.taxType, taxPercent: f.taxOn ? Number(f.taxPercent) || 0 : 0, delivery: f.deliveryOn ? Number(f.delivery) || 0 : 0,
  discountType: f.discountType, discountValue: f.discountOn ? Number(f.discountValue) || 0 : 0, notes: f.notes.trim() ? f.notes : undefined
});

function InvoiceEditor({ x, cur, onSaved, onCancel }) {
  const [f, setF] = useState(() => formFrom(x));
  const [busy, run] = useAction();
  const [preview, setPreview] = useState(null);
  const [picker, setPicker] = useState(false);
  const items = useLoad(() => (picker ? get('/items?active=1') : Promise.resolve(null)), [picker]);
  const c = calc(f);
  const set = (k, val) => setF((o) => ({ ...o, [k]: val }));
  const setLine = (k, patch) => setF((o) => ({ ...o, lines: o.lines.map((l, j) => (j === k ? { ...l, ...patch } : l)) }));
  const valid = f.lines.length > 0 && f.lines.every((l) => Number(l.qty) > 0 && Number(l.rate) >= 0) && c.discount <= c.subtotal;
  async function save() {
    if (await run(() => post(`/orders/${x.id}/invoice`, payload(f)), x.invoice ? 'Invoice updated – publish it again' : 'Invoice made – check it and publish')) onSaved();
  }
  return (
    <div className="card pad mt invoice-editor">
      <div className="flex gap" style={{ alignItems: 'center' }}><Receipt size={20} className="t-primary" /><h3 style={{ margin: 0, flex: 1 }}>{x.invoice ? `Edit invoice ${x.invoice.number}` : 'Make the invoice'}</h3></div>
      <div className="inv-lines mt">
        {f.lines.map((l, k) => (
          <div key={l.itemId + '-' + k} className="inv-line">
            <div className="thumb sm">{l.photo ? <img src={fileUrl(l.photo, true)} alt="" /> : <Package size={16} />}</div>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="small bold clamp2">{l.name}</div>
              <div className="tiny t-muted">{l.code}{l.stock != null ? ` · stock ${l.stock}` : ''}</div>
              <div className="flex gap mt-s" style={{ alignItems: 'center' }}>
                <label className="mini-field"><span>Qty</span><input className="input" type="number" inputMode="decimal" min="0" value={l.qty} onChange={(e) => setLine(k, { qty: e.target.value })} aria-label={`Quantity of ${l.name}`} /></label>
                <span className="t-muted">×</span>
                <label className="mini-field"><span>Rate {cur}</span><input className="input" type="number" inputMode="decimal" min="0" value={l.rate} onChange={(e) => setLine(k, { rate: e.target.value })} aria-label={`Rate of ${l.name}`} /></label>
                <b className="small" style={{ marginLeft: 'auto' }}>{money(r2((Number(l.qty) || 0) * (Number(l.rate) || 0)))}</b>
              </div>
            </div>
            <button className="icon-btn t-red" aria-label={`Remove ${l.name}`} onClick={() => setF((o) => ({ ...o, lines: o.lines.filter((_, j) => j !== k) }))}><Trash2 size={16} /></button>
          </div>
        ))}
        <button className="btn ghost small" onClick={() => setPicker(true)}><Plus size={15} />Add another item</button>
      </div>

      <div className="inv-opts">
        <Switch checked={f.taxOn} onChange={(v) => set('taxOn', v)} label="Add GST" hint="On the items (after discount)" />
        {f.taxOn && (
          <div className="opt-body">
            <Seg value={f.taxType} onChange={(v) => set('taxType', v)} options={[{ value: 'gst', label: 'CGST + SGST' }, { value: 'igst', label: 'IGST' }, { value: 'tax', label: 'Tax' }]} />
            <div className="flex gap mt-s" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
              {GST_RATES.map((p) => <button key={p} type="button" className={'chip ' + (Number(f.taxPercent) === p ? 'on' : '')} onClick={() => set('taxPercent', p)}>{p}%</button>)}
              <label className="mini-field"><span>Other %</span><input className="input" type="number" inputMode="decimal" min="0" max="100" value={f.taxPercent} onChange={(e) => set('taxPercent', e.target.value)} aria-label="GST percent" /></label>
            </div>
            <div className="tiny t-muted mt-s">{f.taxType === 'gst' ? 'Same state: shown as CGST and SGST, half each.' : f.taxType === 'igst' ? 'Other state: shown as IGST.' : 'Shown as "Tax".'}</div>
          </div>
        )}
        <Switch checked={f.deliveryOn} onChange={(v) => set('deliveryOn', v)} label="Delivery & handling" hint="Courier / shipping, added to the total" />
        {f.deliveryOn && (
          <div className="opt-body flex gap" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            {[50, 80, 100, 150].map((p) => <button key={p} type="button" className={'chip ' + (Number(f.delivery) === p ? 'on' : '')} onClick={() => set('delivery', p)}>{cur}{p}</button>)}
            <label className="mini-field"><span>Amount {cur}</span><input className="input" type="number" inputMode="decimal" min="0" value={f.delivery} onChange={(e) => set('delivery', e.target.value)} aria-label="Delivery charge" /></label>
          </div>
        )}
        <Switch checked={f.discountOn} onChange={(v) => set('discountOn', v)} label="Discount" />
        {f.discountOn && (
          <div className="opt-body flex gap" style={{ alignItems: 'center' }}>
            <Seg value={f.discountType} onChange={(v) => set('discountType', v)} options={[{ value: 'amount', label: cur }, { value: 'percent', label: '%' }]} />
            <label className="mini-field"><span>Discount</span><input className="input" type="number" inputMode="decimal" min="0" value={f.discountValue} onChange={(e) => set('discountValue', e.target.value)} aria-label="Discount" /></label>
          </div>
        )}
        <Input label="Note on the invoice (optional)" as="textarea" value={f.notes} onChange={(e) => set('notes', e.target.value)} maxLength={1000} placeholder={`Online order ${x.number} · delivery address`} />
      </div>

      <div className="bill-sum">
        <div><span>Items</span><span>{money(c.subtotal)}</span></div>
        {c.discount > 0 && <div><span>Discount</span><span>− {money(c.discount)}</span></div>}
        {c.taxes.map(([t, a]) => <div key={t}><span>{t}</span><span>{money(a)}</span></div>)}
        {c.delivery > 0 && <div><span>Delivery &amp; handling</span><span>{money(c.delivery)}</span></div>}
        <div className="total"><span>Total</span><span>{money(c.total)}</span></div>
      </div>
      {c.discount > c.subtotal && <div className="danger-box small mt">The discount is more than the items total.</div>}
      <div className="grid two mt">
        <button className="btn secondary" disabled={!valid} onClick={() => setPreview(payload(f))}><Eye size={18} />Preview</button>
        <Btn busy={busy} disabled={!valid} onClick={save}><FileCheck2 size={18} />{x.invoice ? 'Save invoice' : 'Generate invoice'}</Btn>
      </div>
      {onCancel && <button className="btn ghost block mt" onClick={onCancel}>Cancel editing</button>}
      <p className="tiny t-muted">The customer sees nothing until you press <b>Publish</b>. Generating takes the items out of stock and adds the bill to Bills and Khata.</p>
      {preview && <PdfSheet title="Invoice preview" text={`Invoice for order ${x.number}`} phone={x.phone} onClose={() => setPreview(null)} loader={() => getBlob(`/orders/${x.id}/invoice/preview`, preview)} />}
      {picker && items.data && (
        <ItemPicker items={items.data} type="sale" orderId={x.id} onClose={() => setPicker(false)} onPick={(it) => {
          setPicker(false);
          setF((o) => ({ ...o, lines: [...o.lines, { itemId: it.id, name: it.name, code: it.code, qty: 1, rate: Number(it.sale_price) || 0, photo: it.thumb_id || null, stock: Number(it.stock) }] }));
        }} />
      )}
    </div>
  );
}

const CANCEL_REASONS = ['Customer cancelled', 'Payment not received', 'Item not available', 'Could not deliver', 'Customer not reachable', 'Duplicate order'];

/** Cancel an order with a reason. The invoice (if any) is deleted and the stock put back; the customer is told by email with the reason. */
export function CancelOrderSheet({ order, onClose, onDone }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const hasInvoice = !!order.txn_id;
  const paid = Number(order.paid) || 0;
  async function go() {
    setBusy(true);
    try { await put(`/orders/${order.id}/status`, { status: 'cancelled', reason: reason.trim(), notify }); toast(`Order ${order.number} cancelled`, 'ok'); onDone(); }
    catch (e) { toast(e, 'err'); } finally { setBusy(false); }
  }
  return (
    <Sheet title={`Cancel order ${order.number}?`} onClose={onClose} footer={
      <div className="grid two">
        <button className="btn secondary" onClick={onClose}>Keep order</button>
        <Btn className="danger" busy={busy} onClick={go}><XCircle size={18} />Cancel order</Btn>
      </div>}>
      <div className="small"><b>{order.name}</b> · {money(order.total)}</div>
      <ul className="small t-muted cancel-what">
        {hasInvoice && <li>Invoice {order.invoice_number || ''} is deleted from Bills and Khata, and the stock is put back.</li>}
        {!hasInvoice && <li>No invoice was made, so stock and Khata do not change.</li>}
        <li>The customer sees “Cancelled” and the reason in their account.</li>
        <li>You can reopen the order later if needed.</li>
      </ul>
      {paid > 0.004 && <div className="warn-box small mb">The customer has paid {money(paid)}. Return the money to them yourself – the payment entry is removed with the invoice.</div>}
      <div className="label">Reason</div>
      <div className="chips wrap mb">
        {CANCEL_REASONS.map((r) => <button key={r} type="button" className={'chip' + (reason === r ? ' on' : '')} onClick={() => setReason(reason === r ? '' : r)}>{r}</button>)}
      </div>
      <Input label="Reason (the customer sees this)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Optional" />
      {order.email && <Switch label="Email the customer" checked={notify} onChange={setNotify} />}
    </Sheet>
  );
}

/** The single pieces this order holds while it waits for its invoice, and until when. */
function OrderHolds({ x, canHold, busy, onHold }) {
  const ended = x.holds.some((h) => !h.active);
  return (
    <div className="card pad mt holds-card">
      <div className="flex gap" style={{ alignItems: 'center' }}><Lock size={18} className="t-primary" /><h3 style={{ margin: 0, flex: 1 }}>Held for this order</h3></div>
      <p className="small t-muted">Nobody else can order or bill these single pieces while this order waits for its invoice.</p>
      <div className="order-lines">
        {x.holds.map((h) => (
          <div key={h.item_id} className="flex gap small" style={{ alignItems: 'baseline' }}>
            <div style={{ flex: 1, minWidth: 0 }}>{h.name} <span className="t-muted">{h.code}</span></div>
            {h.active ? <span>until {dateTime(h.until)}</span> : <b className="t-red">{h.released_at ? 'not held' : `hold ended ${dateTime(h.until)}`}</b>}
          </div>
        ))}
      </div>
      {canHold && <Btn className="secondary small mt" busy={busy} onClick={onHold}><Lock size={15} />{ended ? 'Hold the pieces again' : 'Give more time'}</Btn>}
    </div>
  );
}

export function OrderDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const confirm = useConfirm();
  const { can, biz } = useApp();
  const o = useLoad(() => get('/orders/' + id), [id]);
  const [busy, run] = useAction();
  const [editing, setEditing] = useState(false);
  const [pdf, setPdf] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [ship, setShip] = useState(null);
  const x = o.data;
  const cur = biz?.currency || '₹';
  async function setStatus(status) {
    if (await run(() => put(`/orders/${id}/status`, { status }), 'Updated')) o.reload();
  }
  async function reopen() {
    if (!await confirm({ title: `Reopen order ${x.number}?`, message: 'The order goes back to "needs invoice". Make and publish the invoice again. The customer is told by email.', ok: 'Reopen' })) return;
    if (await run(() => post(`/orders/${id}/reopen`, {}), 'Order reopened')) o.reload();
  }
  async function publish() {
    if (!await confirm({ title: `Publish invoice ${x.invoice.number}?`, message: `${x.name} will see it in their account and get it by email (${x.email}). Total ${money(x.invoice.total)}.`, ok: 'Publish' })) return;
    const r = await run(() => post(`/orders/${id}/invoice/publish`, {}));
    if (r) { o.reload(); }
  }
  async function removeInvoice() {
    if (!await confirm({ title: `Delete invoice ${x.invoice.number}?`, message: `The bill is deleted and the stock is put back. ${x.published_at ? 'The customer will no longer see it. ' : ''}The order goes back to "needs invoice".`, ok: 'Delete invoice', danger: true })) return;
    if (await run(() => del(`/orders/${id}/invoice`), 'Invoice deleted')) { setEditing(false); o.reload(); }
  }
  const phone = x ? x.phone.replace(/\D/g, '') : '';
  const waNum = phone.length === 10 ? '91' + phone : phone;
  const inv = x?.invoice;
  const cancelled = x?.status === 'cancelled';
  const showEditor = x && !cancelled && can('staff') && (!inv || editing);
  return (
    <Layout>
      <TopBar title={x ? `Order ${x.number}` : 'Order'} back="/orders" />
      <div className="page narrow">
        <ErrorBox error={o.error} onRetry={o.reload} />
        {!x ? <Spinner /> : (
          <>
            <div className="card pad">
              <div className="flex gap" style={{ alignItems: 'center' }}><h2 style={{ margin: 0, flex: 1 }}>{x.name}</h2><StatusBadge s={x.status} business /></div>
              <div className="small t-muted">{dateTime(x.created_at)} · {x.email}</div>
              <div className="small mt"><MapPin size={13} /> {x.address}</div>
              {x.note && <div className="muted-box small mt">Note: {x.note}</div>}
              {!cancelled && x.status !== 'delivered' && can('manager') && <button className="btn ghost small t-red mt" onClick={() => setCancelling(true)}><XCircle size={15} />Deal not done? Cancel this order</button>}
              <div className="grid two mt">
                <a className="btn secondary" href={`tel:${x.phone}`}><Phone size={16} />{x.phone}</a>
                <a className="btn wa" href={`https://wa.me/${waNum}?text=${encodeURIComponent(`Namaste ${x.name}, thank you for your order ${x.number} at ${biz?.name || ''}.`)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} />WhatsApp</a>
              </div>
            </div>

            {cancelled && (
              <div className="inv-banner mt red">
                <Ban size={20} />
                <div style={{ flex: 1 }}>
                  <b>Order cancelled</b>
                  <div className="small">{x.cancelled_at ? dateTime(x.cancelled_at) : ''}{x.cancel_reason ? ` · ${x.cancel_reason}` : ''}</div>
                  {can('manager') && <Btn className="secondary small mt" busy={busy} onClick={reopen}><RotateCcw size={15} />Reopen order</Btn>}
                </div>
              </div>
            )}
            {!cancelled && (
              <div className={'inv-banner mt ' + (!inv ? 'orange' : x.published_at ? 'green' : 'blue')}>
                {!inv ? <><Clock size={20} /><div><b>Waiting for your confirmation</b><div className="small">Check the items, add GST / delivery charge, preview and generate the invoice.</div></div></>
                  : x.published_at ? <><CheckCircle2 size={20} /><div><b>Invoice {inv.number} published</b><div className="small">{dateTime(x.published_at)} · the customer can see and download it.</div></div></>
                    : <><FileText size={20} /><div><b>Invoice {inv.number} ready – not sent yet</b><div className="small">Check the preview. Press Publish to send it to the customer.</div></div></>}
              </div>
            )}

            {!cancelled && !inv && x.holds?.length > 0 && <OrderHolds x={x} canHold={can('manager')} busy={busy} onHold={async () => { const r = await run(() => post(`/orders/${id}/hold`, {})); if (r) { o.reload(); } }} />}

            {!inv && !showEditor && (
              <div className="list mt">
                {x.ordered.map((l) => (
                  <div key={l.item_id + l.item_name} className="row">
                    <div className="thumb">{l.photo ? <img src={fileUrl(l.photo, true)} alt="" /> : <Package size={20} />}</div>
                    <div className="grow"><div className="title">{l.item_name}</div><div className="sub">{l.code} · {Number(l.qty)} × {money(l.rate)}</div></div>
                    <div className="end amt">{money(l.amount)}</div>
                  </div>
                ))}
              </div>
            )}

            {showEditor && <InvoiceEditor key={(inv ? inv.updated_at : 'new') + editing} x={x} cur={cur} onSaved={() => { setEditing(false); o.reload(); }} onCancel={inv ? () => setEditing(false) : null} />}

            {inv && !editing && (
              <div className="card pad mt">
                <div className="flex gap" style={{ alignItems: 'center' }}><Receipt size={20} className="t-primary" /><h3 style={{ margin: 0, flex: 1 }}>Invoice {inv.number}</h3><span className="tiny t-muted">{inv.date}</span></div>
                <div className="order-lines mt">
                  {x.lines.map((l) => (
                    <div key={l.item_id + l.item_name} className="flex gap" style={{ alignItems: 'center' }}>
                      <div className="thumb sm">{l.photo ? <img src={fileUrl(l.photo, true)} alt="" /> : <Package size={16} />}</div>
                      <div style={{ flex: 1, minWidth: 0 }} className="small">{l.item_name} <span className="t-muted">× {Number(l.qty)} @ {money(l.rate)}</span></div>
                      <div className="small">{money(l.amount)}</div>
                    </div>
                  ))}
                </div>
                <div className="bill-sum mt">
                  <div><span>Items</span><span>{money(inv.subtotal)}</span></div>
                  {Number(inv.discount) > 0 && <div><span>Discount</span><span>− {money(inv.discount)}</span></div>}
                  {inv.taxes.map(([t, a]) => <div key={t}><span>{t}</span><span>{money(a)}</span></div>)}
                  {Number(inv.delivery) > 0 && <div><span>Delivery &amp; handling</span><span>{money(inv.delivery)}</span></div>}
                  <div className="total"><span>Total</span><span>{money(inv.total)}</span></div>
                  <div><span>Paid</span><span>{money(inv.paid)}</span></div>
                  {inv.due > 0.004 && <div className="t-orange"><span>To receive</span><span>{money(inv.due)}</span></div>}
                </div>
                {!cancelled && !x.published_at && can('staff') && <Btn className="block mt green" busy={busy} onClick={publish}><Send size={18} />Publish to customer</Btn>}
                <div className="grid three mt">
                  <button className="btn secondary small" onClick={() => setPdf(true)}><Share2 size={15} />Share / PDF</button>
                  {can('staff') && !cancelled && <button className="btn secondary small" onClick={() => setEditing(true)} disabled={!can('manager')}><Pencil size={15} />Edit</button>}
                  <button className="btn secondary small" onClick={() => nav('/bills/' + inv.id)}><IndianRupee size={15} />Payment</button>
                </div>
                {can('manager') && <button className="btn danger secondary block mt" onClick={removeInvoice}><Trash2 size={16} />Delete invoice</button>}
                {!can('manager') && <p className="tiny t-muted">Only a manager or the owner can edit or delete an invoice.</p>}
              </div>
            )}
            {pdf && inv && <PdfSheet title={`Invoice ${inv.number}`} text={`Namaste ${x.name}, here is your invoice ${inv.number} for order ${x.number}. Total ${money(inv.total)}.`} phone={x.phone} onClose={() => setPdf(false)} loader={() => getBlob(`/txns/${inv.id}/pdf`)} />}

            {!cancelled && x.published_at && can('staff') && (
              <>
                <div className="section-title"><h2>Delivery</h2></div>
                <div className="grid two">
                  {NEXT.map(([s, label, Icon]) => (
                    <Btn key={s} className={x.status === s ? '' : 'secondary'} busy={busy} disabled={x.status === s} onClick={() => (s === 'shipped' ? setShip({ courier: x.courier || '', trackingNo: x.tracking_no || '', trackingUrl: x.tracking_url || '' }) : setStatus(s))}><Icon size={16} />{label}</Btn>
                  ))}
                </div>
                {(x.courier || x.tracking_no) && <p className="small mt">Sent by <b>{x.courier || '—'}</b>{x.tracking_no ? <> · tracking <b>{x.tracking_no}</b></> : null}{x.tracking_url ? <> · <a href={x.tracking_url} target="_blank" rel="noopener noreferrer">track</a></> : null}</p>}
                <p className="tiny t-muted">The customer gets an email and a notification for every change.</p>
                {ship && <Sheet title="Mark as shipped" onClose={() => setShip(null)} footer={<Btn className="block" busy={busy} onClick={async () => { if (await run(() => put(`/orders/${id}/status`, { status: 'shipped', ...ship }), 'Marked as shipped')) { setShip(null); o.reload(); } }}>Mark shipped</Btn>}>
                  <Input label="Courier" value={ship.courier} onChange={(e) => setShip({ ...ship, courier: e.target.value })} maxLength={60} placeholder="e.g. India Post, DTDC" />
                  <Input label="Tracking number" value={ship.trackingNo} onChange={(e) => setShip({ ...ship, trackingNo: e.target.value })} maxLength={60} />
                  <Input label="Tracking link (optional)" value={ship.trackingUrl} onChange={(e) => setShip({ ...ship, trackingUrl: e.target.value })} maxLength={300} placeholder="https://…" />
                  <p className="small t-muted">The customer is told the courier and tracking number.</p>
                </Sheet>}
              </>
            )}
            {!cancelled && can('manager') && <button className="btn danger secondary block mt" onClick={() => setCancelling(true)}><XCircle size={18} />{x.published_at ? 'Cancel order' : 'Reject / cancel order'}</button>}
            {cancelling && <CancelOrderSheet order={{ ...x, invoice_number: inv?.number, paid: inv?.paid }} onClose={() => setCancelling(false)} onDone={() => { setCancelling(false); setEditing(false); o.reload(); }} />}
          </>
        )}
      </div>
    </Layout>
  );
}
