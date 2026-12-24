import React, { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FileText, Plus, Trash2, Receipt, ArrowRightCircle, X } from 'lucide-react';
import { get, post, getBlob } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, Fab, ItemPicker, PartyPicker, PdfSheet } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useToast, useConfirm, Sheet, Btn, Input, Seg, Switch, Select } from '../ui';
import { money, qty, date, today } from '../format';

export const KIND = { quote: 'Quotation', proforma: 'Proforma invoice', receipt: 'Receipt', credit_note: 'Credit note' };
const TABS = [{ value: 'quote', label: 'Quotes' }, { value: 'proforma', label: 'Proforma' }, { value: 'receipt', label: 'Receipts' }, { value: 'credit_note', label: 'Credit notes' }];
const MODES = ['cash', 'upi', 'card', 'bank', 'cheque'].map((m) => ({ value: m, label: m.toUpperCase() === 'UPI' ? 'UPI' : m[0].toUpperCase() + m.slice(1) }));
const statusPill = (s) => <span className={'pill ' + (s === 'issued' ? 'green' : s === 'converted' ? 'blue' : 'red')}>{s === 'issued' ? 'Issued' : s === 'converted' ? 'Invoiced' : 'Cancelled'}</span>;

export function DocumentsPage() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { can } = useApp();
  const kind = TABS.some((t) => t.value === sp.get('kind')) ? sp.get('kind') : 'quote';
  const list = useLoad(() => get('/documents?kind=' + kind), [kind]);
  return (
    <Layout>
      <TopBar title="Quotes, receipts & credit notes" back="/bills" />
      <div className="page narrow">
        <Seg value={kind} onChange={(k) => setSp({ kind: k }, { replace: true })} options={TABS} />
        <p className="small t-muted mt">{kind === 'receipt' || kind === 'credit_note' ? 'Receipts and credit notes are made from a sale invoice: open the invoice and tap "Receipt" or "Credit note".' : 'A quote or proforma does not change stock or balances. Turn it into an invoice when the customer agrees.'}</p>
        <ErrorBox error={list.error} onRetry={list.reload} />
        {!list.data ? <Spinner /> : !list.data.length ? <Empty title={`No ${TABS.find((t) => t.value === kind).label.toLowerCase()} yet`} /> : (
          <div className="list mt">{list.data.map((d) => (
            <button key={d.id} className="row" onClick={() => nav('/documents/' + d.id)}>
              <div style={{ flex: 1, textAlign: 'left' }}><div className="bold">{d.number} · {d.party_name || 'No customer'}</div><div className="small t-muted">{date(d.date)}{d.invoice_number ? ` · invoice ${d.invoice_number}` : ''}</div></div>
              <div style={{ textAlign: 'right' }}><div className="bold">{money(d.kind === 'receipt' ? d.amount : d.total)}</div>{statusPill(d.status)}</div>
            </button>))}</div>
        )}
      </div>
      {(kind === 'quote' || kind === 'proforma') && can('staff') && <Fab icon={Plus} label={kind === 'quote' ? 'New quote' : 'New proforma'} onClick={() => nav('/documents/new?kind=' + kind)} />}
    </Layout>
  );
}

export function DocumentForm() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const kind = sp.get('kind') === 'proforma' ? 'proforma' : 'quote';
  const items = useLoad(() => get('/items?active=1'), []);
  const parties = useLoad(() => get('/parties?active=1'), []);
  const [party, setParty] = useState(null);
  const [lines, setLines] = useState([]);
  const [d, setD] = useState({ date: today(), until: '', delivery: '', discountValue: '', taxPercent: '', taxType: 'tax', notes: '' });
  const [pickItem, setPickItem] = useState(false); const [pickParty, setPickParty] = useState(false);
  const [busy, setBusy] = useState(false);
  const sub = lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.rate || 0), 0);
  async function save() {
    setBusy(true);
    try {
      const r = await post('/documents', { kind, date: d.date, partyId: party?.id, partyName: party?.newName, lines: lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty), rate: Number(l.rate) })),
        delivery: Number(d.delivery) || 0, discountType: 'amount', discountValue: Number(d.discountValue) || 0, taxPercent: Number(d.taxPercent) || 0, taxType: d.taxType, notes: d.notes,
        validUntil: kind === 'quote' ? d.until || undefined : undefined, dueDate: kind === 'proforma' ? d.until || undefined : undefined });
      toast(`${KIND[kind]} ${r.number} saved`, 'ok');
      nav('/documents/' + r.id, { replace: true });
    } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
  }
  return (
    <Layout>
      <TopBar title={kind === 'quote' ? 'New quotation' : 'New proforma invoice'} back={'/documents?kind=' + kind} />
      <div className="page narrow">
        <div className="card pad">
          <button className="btn secondary block" onClick={() => setPickParty(true)}>{party ? (party.name || party.newName) : 'Choose customer'}</button>
          <div className="grid two mt">
            <Input label="Date" type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
            <Input label={kind === 'quote' ? 'Valid until' : 'Pay by'} type="date" value={d.until} onChange={(e) => setD({ ...d, until: e.target.value })} />
          </div>
        </div>
        <div className="card pad mt">
          {lines.map((l, i) => (
            <div key={l.key} className="flex gap" style={{ alignItems: 'flex-end', marginBottom: 8 }}>
              <div style={{ flex: 2 }} className="bold small">{l.name}</div>
              <Input label="Qty" type="number" inputMode="decimal" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} disabled={l.one} />
              <Input label="Rate" type="number" inputMode="decimal" value={l.rate} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} />
              <button className="icon-btn" aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}><X size={18} /></button>
            </div>))}
          <button className="btn secondary block" onClick={() => setPickItem(true)}><Plus size={18} />Add product</button>
        </div>
        <div className="card pad mt">
          <div className="grid two">
            <Input label="Discount (₹)" type="number" inputMode="decimal" value={d.discountValue} onChange={(e) => setD({ ...d, discountValue: e.target.value })} />
            <Input label="Delivery & handling (₹)" type="number" inputMode="decimal" value={d.delivery} onChange={(e) => setD({ ...d, delivery: e.target.value })} />
            <Input label="Tax %" type="number" inputMode="decimal" value={d.taxPercent} onChange={(e) => setD({ ...d, taxPercent: e.target.value })} hint="Leave empty if you do not charge GST" />
            <Select label="Tax type" value={d.taxType} onChange={(e) => setD({ ...d, taxType: e.target.value })} options={[{ value: 'tax', label: 'Tax' }, { value: 'gst', label: 'CGST + SGST' }, { value: 'igst', label: 'IGST' }]} />
          </div>
          <Input label="Notes" as="textarea" value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} />
          <div className="flex gap mt"><span style={{ flex: 1 }} className="t-muted">Items total</span><b>{money(sub)}</b></div>
          <Btn className="block mt" busy={busy} disabled={!lines.length} onClick={save}>Save {kind === 'quote' ? 'quotation' : 'proforma'}</Btn>
        </div>
      </div>
      {pickItem && <ItemPicker items={items.data || []} type="sale" onClose={() => setPickItem(false)} onPick={(it) => {
        setPickItem(false);
        if (it.newName) return;
        if (lines.some((x) => x.itemId === it.id)) { toast(`"${it.name}" is already on it`, 'err'); return; }
        setLines([...lines, { key: Math.random(), itemId: it.id, name: it.name, qty: 1, rate: it.sale_price, one: it.quantity_item === false }]);
      }} />}
      {pickParty && <PartyPicker parties={(parties.data || []).filter((p) => p.type !== 'vendor')} type="customer" onClose={() => setPickParty(false)} onPick={(p) => { setParty(p); setPickParty(false); }} />}
    </Layout>
  );
}

export function DocumentDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast(); const confirm = useConfirm();
  const { can } = useApp();
  const d = useLoad(() => get('/documents/' + id), [id]);
  const [pdf, setPdf] = useState(false);
  const [busy, setBusy] = useState(false);
  const x = d.data;
  async function cancel() {
    const what = x.kind === 'receipt' ? 'The payment is taken off the invoice again.' : x.kind === 'credit_note' ? 'The credit, any refund and any returned stock are undone.' : 'It can no longer be turned into an invoice.';
    if (!await confirm({ title: `Cancel ${x.number}?`, message: what + ' The document stays, marked cancelled.', ok: 'Cancel it', danger: true })) return;
    try { d.setData(await post(`/documents/${id}/cancel`, {})); toast('Cancelled', 'ok'); } catch (e) { toast(e, 'err'); }
  }
  async function convert() {
    if (!await confirm({ title: 'Make the sale invoice?', message: 'Stock goes down and the customer owes the total. Prices and stock are checked again now.', ok: 'Make invoice' })) return;
    setBusy(true);
    try { const r = await post(`/documents/${id}/convert`, {}); toast(`Invoice ${r.txn.number} made`, 'ok'); nav('/bills/' + r.txn.id); } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
  }
  return (
    <Layout>
      <TopBar title={x ? x.number : 'Document'} back={x ? '/documents?kind=' + x.kind : '/documents'} />
      <div className="page narrow">
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!x ? <Spinner /> : (
          <>
            <div className="card pad">
              <div className="flex gap"><div style={{ flex: 1 }}><div className="bold">{KIND[x.kind]} · {x.number}</div><div className="small t-muted">{date(x.date)}{x.invoice_number ? ` · invoice ${x.invoice_number}` : ''}</div></div>{statusPill(x.status)}</div>
              <div className="mt"><div className="label">Customer</div><div className="bold">{x.party_name || '—'}</div></div>
              {x.kind !== 'receipt' && (
                <div className="table-wrap mt"><table className="lines">
                  <thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Amount</th></tr></thead>
                  <tbody>{x.lines.map((l, i) => <tr key={i}><td>{l.name}{l.hsn ? <span className="small t-muted"> · HSN {l.hsn}</span> : null}</td><td className="r">{qty(l.qty)}</td><td className="r">{money(l.rate)}</td><td className="r bold">{money(l.amount)}</td></tr>)}</tbody>
                </table></div>)}
              <dl className="kv mt">
                {x.kind === 'receipt' ? <><dt>Received</dt><dd className="t-green">{money(x.amount)}</dd><dt>Mode</dt><dd>{x.mode}</dd></> : <>
                  <dt>Subtotal</dt><dd>{money(x.subtotal)}</dd>
                  {Number(x.discount) > 0 && <><dt>Discount</dt><dd className="t-red">− {money(x.discount)}</dd></>}
                  {Number(x.tax) > 0 && <><dt>Tax ({x.tax_percent}%)</dt><dd>{money(x.tax)}</dd></>}
                  {Number(x.delivery) > 0 && <><dt>Delivery</dt><dd>{money(x.delivery)}</dd></>}
                  <dt className="bold">Total</dt><dd style={{ fontSize: 18 }}>{money(x.total)}</dd>
                  {x.kind === 'credit_note' && Number(x.amount) > 0 && <><dt>Refunded</dt><dd>{money(x.amount)} ({x.mode})</dd></>}
                </>}
              </dl>
              {x.reason && <div className="muted-box mt">Reason: {x.reason}{x.restock ? ' · pieces returned to stock' : ''}</div>}
              {x.valid_until && <div className="small t-muted mt">Valid until {date(x.valid_until)}</div>}
              {x.notes && <div className="muted-box mt" style={{ whiteSpace: 'pre-line' }}>{x.notes}</div>}
            </div>
            <div className="grid two mt">
              <button className="btn" onClick={() => setPdf(true)}><FileText size={18} />PDF</button>
              {x.txn_id && <button className="btn secondary" onClick={() => nav('/bills/' + x.txn_id)}><Receipt size={18} />Open invoice</button>}
              {['quote', 'proforma'].includes(x.kind) && x.status === 'issued' && can('staff') && <Btn busy={busy} className="green" onClick={convert}><ArrowRightCircle size={18} />Make invoice</Btn>}
            </div>
            {x.status === 'issued' && can('manager') && <button className="btn danger secondary block mt2" onClick={cancel}><Trash2 size={18} />Cancel {KIND[x.kind].toLowerCase()}</button>}
          </>
        )}
      </div>
      {pdf && x && <PdfSheet title={`${KIND[x.kind]} ${x.number}`} text={`${KIND[x.kind]} ${x.number}\nTotal: ${money(x.kind === 'receipt' ? x.amount : x.total)}`} onClose={() => setPdf(false)} loader={() => getBlob(`/documents/${x.id}/pdf`)} />}
    </Layout>
  );
}

/** Receipt for money received against a sale invoice. */
export function ReceiptSheet({ txn, onDone, onClose }) {
  const toast = useToast();
  const [f, setF] = useState({ amount: txn.due, mode: 'upi', date: today() });
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title={`Receipt for ${txn.number}`} onClose={onClose} footer={<Btn className="block" busy={busy} onClick={async () => {
      setBusy(true);
      try { const r = await post('/documents', { kind: 'receipt', txnId: txn.id, amount: Number(f.amount), mode: f.mode, date: f.date }); toast(`Receipt ${r.number} made`, 'ok'); onDone(r); } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
    }}>Make receipt</Btn>}>
      <Input label="Amount received" type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} hint={`Due ${money(txn.due)}`} />
      <Select label="Paid by" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} options={MODES} />
      <Input label="Date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
    </Sheet>
  );
}

/** Credit note: correct an issued invoice (returned or damaged pieces, a price correction). */
export function CreditNoteSheet({ txn, onDone, onClose }) {
  const toast = useToast();
  const [pick, setPick] = useState(() => Object.fromEntries(txn.lines.map((l) => [l.id, { on: false, qty: l.qty, rate: l.rate }])));
  const [f, setF] = useState({ reason: '', restock: true, refund: '', mode: 'upi', includeDelivery: false });
  const [busy, setBusy] = useState(false);
  const chosen = txn.lines.filter((l) => pick[l.id].on);
  const sum = chosen.reduce((s, l) => s + Number(pick[l.id].qty || 0) * Number(pick[l.id].rate || 0), 0);
  return (
    <Sheet title={`Credit note for ${txn.number}`} onClose={onClose} footer={<Btn className="block" busy={busy} disabled={!chosen.length || !f.reason.trim()} onClick={async () => {
      setBusy(true);
      try {
        const r = await post('/documents', { kind: 'credit_note', txnId: txn.id, reason: f.reason, restock: f.restock, includeDelivery: f.includeDelivery, refund: Number(f.refund) || 0, mode: f.mode,
          lines: chosen.map((l) => ({ lineId: l.id, qty: Number(pick[l.id].qty), rate: Number(pick[l.id].rate) })) });
        toast(`Credit note ${r.number} made`, 'ok'); onDone(r);
      } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
    }}>Make credit note</Btn>}>
      <p className="small t-muted">Choose what is credited. The customer then owes less; nothing on the invoice itself changes.</p>
      {txn.lines.map((l) => (
        <div key={l.id} className="card pad mt">
          <label className="flex gap" style={{ cursor: 'pointer' }}><input type="checkbox" checked={pick[l.id].on} onChange={(e) => setPick({ ...pick, [l.id]: { ...pick[l.id], on: e.target.checked } })} /><span className="bold">{l.item_name}</span></label>
          {pick[l.id].on && <div className="grid two">
            <Input label="Qty" type="number" inputMode="decimal" value={pick[l.id].qty} onChange={(e) => setPick({ ...pick, [l.id]: { ...pick[l.id], qty: e.target.value } })} />
            <Input label="Rate credited" type="number" inputMode="decimal" value={pick[l.id].rate} onChange={(e) => setPick({ ...pick, [l.id]: { ...pick[l.id], rate: e.target.value } })} hint={`Invoice rate ${money(l.rate)}`} />
          </div>}
        </div>))}
      <Input label="Reason (printed on the credit note)" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Damaged in transit" />
      <Switch checked={f.restock} onChange={(v) => setF({ ...f, restock: v })} label="Put the pieces back in stock" hint="Turn off for a price correction, or if the piece did not come back" />
      {Number(txn.delivery) > 0 && <Switch checked={f.includeDelivery} onChange={(v) => setF({ ...f, includeDelivery: v })} label={`Also credit delivery (${money(txn.delivery)})`} />}
      <Input label="Refund paid back now (₹)" type="number" inputMode="decimal" value={f.refund} onChange={(e) => setF({ ...f, refund: e.target.value })} hint={`Received so far ${money(txn.paid)}. Leave empty if nothing is paid back.`} />
      {Number(f.refund) > 0 && <Select label="Refunded by" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} options={MODES} />}
      <div className="flex gap mt"><span style={{ flex: 1 }} className="t-muted">Credit before tax</span><b>{money(sum)}</b></div>
    </Sheet>
  );
}


