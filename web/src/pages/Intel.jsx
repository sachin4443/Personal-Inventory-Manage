import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Plus, Trash2, Sparkles, Truck, PackageCheck, ExternalLink } from 'lucide-react';
import { get, post, put, del } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, Fab } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useToast, Sheet, Btn, Input, Select, useAction } from '../ui';
import { money, date, dateTime } from '../format';

const KIND = { estimate: 'Estimate', confirmed_sale: 'Confirmed sale' };
const RARITY = [{ value: '', label: 'Not set' }, { value: 'common', label: 'Common' }, { value: 'scarce', label: 'Scarce' }, { value: 'rare', label: 'Rare' }, { value: 'very_rare', label: 'Very rare' }];
const DEMAND = [{ value: '', label: 'Not set' }, { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }];
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

/** Product page → Market & value: labelled prices with sources, similar sales, tags, signals, offer suggestion. */
export function MarketSheet({ itemId, onClose }) {
  const toast = useToast();
  const { can } = useApp();
  const d = useLoad(() => get('/items/intel/' + itemId), [itemId]);
  const [add, setAdd] = useState(null);
  const [busy, run] = useAction();
  const x = d.data;
  const set = (r) => r && d.setData(r);
  return (
    <Sheet title="Market & value" onClose={onClose}>
      <ErrorBox error={d.error} onRetry={d.reload} />
      {!x ? <Spinner /> : (
        <>
          <div className="small t-muted">Our price {money(x.item.salePrice)}{x.item.costPrice !== undefined ? ` · cost ${money(x.item.costPrice)}` : ''}</div>
          <div className="grid two mt">
            <div className="card pad small"><b>Confirmed sales</b><div>{x.range.confirmed ? `${money(x.range.confirmed.low)} – ${money(x.range.confirmed.high)}` : 'None recorded'}</div><div className="tiny t-muted">{x.range.confirmed ? `${x.range.confirmed.count} sale(s), last 12 months` : 'Prices actually paid'}</div></div>
            <div className="card pad small"><b>Estimates</b><div>{x.range.estimate ? `${money(x.range.estimate.low)} – ${money(x.range.estimate.high)}` : 'None yet'}</div><div className="tiny t-muted">{x.range.estimate ? `${x.range.estimate.count} estimate(s), latest ${date(x.range.estimate.latest)}` : 'Price checks and price lists'}</div></div>
          </div>
          <div className="row2 mt">
            <Select label="Rarity" value={x.item.rarity} disabled={!can('staff')} onChange={async (e) => set(await run(() => put(`/items/intel/${itemId}/tags`, { rarity: e.target.value, demand: x.item.demand }), 'Saved'))} options={RARITY} />
            <Select label="Demand" value={x.item.demand} disabled={!can('staff')} onChange={async (e) => set(await run(() => put(`/items/intel/${itemId}/tags`, { rarity: x.item.rarity, demand: e.target.value }), 'Saved'))} options={DEMAND} />
          </div>
          <div className="small t-muted">Saved to wishlists: {x.signals.wishlists} · open leads: {x.signals.openLeads}{x.signals.daysInStock !== null ? ` · in stock for ${x.signals.daysInStock} days` : ''}</div>
          {x.offer ? <div className="muted-box small mt">Offer {x.offer.status}: {x.offer.pct}% off → {money(x.offer.price_after)}. {x.offer.reason}</div>
            : can('manager') && <Btn className="secondary block mt" busy={busy} onClick={async () => { const r = await run(() => post(`/items/intel/${itemId}/suggest-offer`, {})); if (r) { d.setData(r.view); toast(r.made ? 'Offer suggested – the owner approves it in Smart offers' : (r.skipped[0] ? 'Not suggested: ' + r.skipped[0].why : 'No reason for an offer: price is in line and it is not old stock'), r.made ? 'ok' : 'info'); } }}><Sparkles size={16} />Suggest an offer</Btn>}
          <div className="section-title"><h2>Price history</h2>{can('staff') && <button className="linkish" onClick={() => setAdd({ kind: 'confirmed_sale', amount: '', source: '', sourceUrl: '', observedOn: today(), note: '' })}><Plus size={14} /> Add a price</button>}</div>
          {!x.history.length && !x.ownSales.length ? <div className="small t-muted">No prices recorded yet.</div> : (
            <div className="list">
              {x.history.map((m) => (
                <div key={'m' + m.id} className="row small">
                  <span className={'pill ' + (m.kind === 'confirmed_sale' ? 'green' : 'gray')}>{KIND[m.kind]}</span>
                  <div style={{ flex: 1, minWidth: 0 }}><b>{m.amount ? money(m.amount) : `${money(m.low)} – ${money(m.high)}`}</b> · {m.source}{m.source_url && <a href={m.source_url} target="_blank" rel="noreferrer" aria-label="Open source"> <ExternalLink size={12} /></a>}<div className="tiny t-muted">{date(m.observed_on)}{m.by ? ` · ${m.by}` : ''}{m.note ? ` · ${m.note}` : ''}</div></div>
                  {can('manager') && <button className="icon-btn" aria-label="Remove this price" onClick={async () => set(await run(() => del(`/items/intel/${itemId}/prices/${m.id}`), 'Removed'))}><Trash2 size={16} /></button>}
                </div>))}
              {x.ownSales.map((s) => <div key={'s' + s.number} className="row small"><span className="pill green">Our sale</span><div style={{ flex: 1 }}><b>{money(s.amount)}</b> · {s.number}<div className="tiny t-muted">{date(s.observed_on)}</div></div></div>)}
            </div>)}
          <div className="section-title"><h2>Similar recent sales</h2></div>
          {!x.similar.length ? <div className="small t-muted">None in the last 12 months (same type, country and denomination, or same category).</div> : (
            <div className="list">{x.similar.map((s, k) => (
              <div key={k} className="row small"><div style={{ flex: 1, minWidth: 0 }}>{s.name}{s.grade ? ` · ${s.grade}` : ''}<div className="tiny t-muted">{date(s.observed_on)} · {s.source}</div></div><b>{money(s.amount)}</b></div>))}</div>)}
          <p className="tiny t-muted mt">Estimates are not prices anyone paid. Check the source before you rely on them.</p>
        </>
      )}
      {add && (
        <Sheet title="Add a price" onClose={() => setAdd(null)} footer={<Btn className="block" busy={busy} disabled={!add.amount || !add.source.trim()} onClick={async () => { const r = await run(() => post(`/items/intel/${itemId}/prices`, add), 'Saved'); if (r) { d.setData(r); setAdd(null); } }}>Save</Btn>}>
          <Select label="Type" value={add.kind} onChange={(e) => setAdd({ ...add, kind: e.target.value })} options={[{ value: 'confirmed_sale', label: 'Confirmed sale (price actually paid)' }, { value: 'estimate', label: 'Estimate (price list, asking price)' }]} />
          <div className="row2"><Input label="Price (₹) *" type="number" inputMode="decimal" value={add.amount} onChange={(e) => setAdd({ ...add, amount: e.target.value })} /><Input label="Date" type="date" max={today()} value={add.observedOn} onChange={(e) => setAdd({ ...add, observedOn: e.target.value })} /></div>
          <Input label="Where you saw it *" value={add.source} onChange={(e) => setAdd({ ...add, source: e.target.value })} placeholder="e.g. Mumbai auction, lot 52" maxLength={200} />
          <Input label="Link (optional)" value={add.sourceUrl} onChange={(e) => setAdd({ ...add, sourceUrl: e.target.value.trim() })} placeholder="https://" />
          <Input label="Note (grade, condition…)" value={add.note} onChange={(e) => setAdd({ ...add, note: e.target.value })} maxLength={500} />
        </Sheet>)}
    </Sheet>
  );
}

/* ---------------- transfers ---------------- */
export function TransfersPage() {
  const nav = useNavigate();
  const { can } = useApp();
  const d = useLoad(() => get('/items/transfers'), []);
  const [creating, setCreating] = useState(false);
  return (
    <Layout>
      <TopBar title="Transfers" back="/items/places" />
      <div className="page narrow">
        <p className="small t-muted">Send pieces between branches or places. They move when the other side marks them received; anything that does not arrive stays where it was and the owner is told.</p>
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!d.data ? <Spinner /> : !d.data.length ? <Empty title="No transfers yet" /> : (
          <div className="list">{d.data.map((t) => (
            <button key={t.id} className="row" onClick={() => nav('/items/transfers/' + t.id)}>
              {t.status === 'in_transit' ? <Truck size={18} /> : <PackageCheck size={18} />}
              <div style={{ flex: 1, textAlign: 'left' }}><b>{t.number}</b> · {t.items} piece(s)<div className="small t-muted">{t.from_name || 'Mixed places'} → {t.to_name}</div></div>
              <span className={'pill ' + (t.status === 'in_transit' ? 'orange' : t.status === 'received' ? 'green' : 'gray')}>{t.status === 'in_transit' ? 'On the way' : t.status}</span>
            </button>))}</div>)}
      </div>
      {can('staff') && <Fab label="New transfer" onClick={() => setCreating(true)} />}
      {creating && <NewTransfer onClose={() => setCreating(false)} onDone={(t) => nav('/items/transfers/' + t.id)} />}
    </Layout>
  );
}

function NewTransfer({ onClose, onDone }) {
  const places = useLoad(() => get('/items/places'), []);
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState([]);
  const [note, setNote] = useState('');
  const found = useLoad(() => (q.trim().length >= 2 ? get('/items?q=' + encodeURIComponent(q.trim()) + '&limit=20') : Promise.resolve(null)), [q]);
  const [busy, run] = useAction();
  const rows = Array.isArray(found.data) ? found.data : found.data?.items || [];
  return (
    <Sheet title="New transfer" onClose={onClose} footer={<Btn className="block" busy={busy} disabled={!to || !picked.length} onClick={async () => { const r = await run(() => post('/items/transfers', { toPlace: to, itemIds: picked.map((p) => p.id), note }), 'Transfer created'); if (r) onDone(r); }}><Truck size={16} />Send {picked.length || ''} piece(s)</Btn>}>
      <Select label="Send to" value={to} onChange={(e) => setTo(e.target.value)} options={[{ value: '', label: 'Choose a branch or place' }, ...((places.data || []).filter((p) => p.active).map((p) => ({ value: String(p.id), label: p.path })))]} />
      <Input label="Find pieces" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, ID or serial" />
      <div className="list">{rows.filter((i) => !picked.some((p) => p.id === i.id)).slice(0, 10).map((i) => (
        <button key={i.id} className="row small" onClick={() => setPicked([...picked, i])}><Plus size={16} /><span style={{ flex: 1, textAlign: 'left' }}>{i.name}<div className="tiny t-muted">{i.code}{i.place ? ` · ${i.place}` : ''}</div></span></button>))}</div>
      {picked.length > 0 && <div className="mt small"><b>Sending:</b> {picked.map((p) => <span key={p.id} className="pill" style={{ margin: 2 }}>{p.name} <button className="linkish" aria-label={`Remove ${p.name}`} onClick={() => setPicked(picked.filter((x) => x.id !== p.id))}>×</button></span>)}</div>}
      <Input label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
    </Sheet>
  );
}

export function TransferDetail() {
  const { id } = useParams();
  const { can } = useApp();
  const d = useLoad(() => get('/items/transfers/' + id), [id]);
  const [missing, setMissing] = useState([]);
  const [busy, run] = useAction();
  const t = d.data;
  return (
    <Layout>
      <TopBar title={t ? t.number : 'Transfer'} back="/items/transfers" />
      <div className="page narrow">
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!t ? <Spinner /> : (
          <>
            <div className="card pad small">
              <div><b>{t.from_name || 'Mixed places'}</b> → <b>{t.to_name}</b></div>
              <div className="tiny t-muted">Sent {dateTime(t.sent_at)}{t.sent_by_name ? ` by ${t.sent_by_name}` : ''}{t.received_at ? ` · received ${dateTime(t.received_at)}${t.received_by_name ? ` by ${t.received_by_name}` : ''}` : ''}</div>
              {t.note && <div className="mt">{t.note}</div>}
            </div>
            {t.status === 'in_transit' && <p className="small mt">Untick anything that did <b>not</b> arrive, then press Received.</p>}
            <div className="list mt">{t.lines.map((l) => {
              const miss = t.status === 'in_transit' ? missing.includes(l.item_id) : (t.missing || []).map(Number).includes(Number(l.item_id));
              return (
                <label key={l.item_id} className="row small" style={{ cursor: t.status === 'in_transit' ? 'pointer' : 'default' }}>
                  {t.status === 'in_transit' && <input type="checkbox" checked={!miss} onChange={(e) => setMissing(e.target.checked ? missing.filter((x) => x !== l.item_id) : [...missing, l.item_id])} />}
                  <span style={{ flex: 1 }}>{l.name}<div className="tiny t-muted">{l.code} · now at {l.now_at || 'no place'}</div></span>
                  {miss && <span className="pill red">Missing</span>}
                </label>);
            })}</div>
            {t.status === 'in_transit' && can('staff') && (
              <div className="grid two mt">
                <Btn busy={busy} onClick={async () => { const r = await run(() => post(`/items/transfers/${id}/receive`, { missing }), 'Received'); if (r) d.setData(r); }}><PackageCheck size={16} />Received</Btn>
                {can('manager') && <Btn className="secondary" busy={busy} onClick={async () => { const r = await run(() => post(`/items/transfers/${id}/cancel`, {}), 'Cancelled'); if (r) d.setData(r); }}>Cancel transfer</Btn>}
              </div>)}
          </>)}
      </div>
    </Layout>
  );
}

/* ---------------- owner dashboard ---------------- */
export function OwnerDashboard() {
  const nav = useNavigate();
  const d = useLoad(() => get('/dashboard/owner'), []);
  const x = d.data;
  const todo = x ? [
    [x.counts.orders_new, 'new shop order(s) to confirm', '/orders'],
    [x.counts.chats_waiting, 'shop chat(s) waiting for a reply', '/khata/chat'],
    [x.counts.offers_to_decide, 'offer(s) to approve', '/settings/offers/smart'],
    [x.counts.transfers_on_way, 'transfer(s) on the way', '/items/transfers'],
    [x.counts.need_price_check, 'piece(s) of ₹1,000+ without a price check in 90 days', '/prices']
  ].filter((r) => r[0] > 0) : [];
  return (
    <Layout>
      <TopBar title="Owner dashboard" back="/reports" />
      <div className="page">
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!x ? <Spinner /> : (
          <>
            <div className="grid three">
              <div className="card pad"><div className="small t-muted">Sales, last 30 days</div><h2 style={{ margin: 0 }}>{money(x.sales.d30)}</h2><div className="tiny t-muted">{x.sales.bills30} bill(s)</div></div>
              <div className="card pad"><div className="small t-muted">Sales, last 90 days</div><h2 style={{ margin: 0 }}>{money(x.sales.d90)}</h2></div>
              <div className="card pad"><div className="small t-muted">Customers owe</div><h2 style={{ margin: 0 }}>{money(x.owed)}</h2></div>
            </div>
            {todo.length > 0 && <div className="card pad mt">{todo.map(([n, t, to]) => <button key={to} className="row small" onClick={() => nav(to)}><b>{n}</b>&nbsp;{t}</button>)}</div>}
            <div className="section-title"><h2>Stock by place</h2></div>
            <div className="card pad"><table className="report-table"><thead><tr><th>Place</th><th className="num">Pieces</th><th className="num">At sale price</th>{x.seesCost && <th className="num">At cost</th>}</tr></thead>
              <tbody>{x.byPlace.map((p) => <tr key={p.place}><td>{p.place}</td><td className="num">{p.pieces}</td><td className="num">{money(p.sale_value)}</td>{x.seesCost && <td className="num">{money(p.cost_value)}</td>}</tr>)}</tbody></table></div>
            <div className="section-title"><h2>How long stock has waited</h2></div>
            <div className="card pad"><table className="report-table"><tbody>{['under 90 days', '90–180 days', '180–365 days', 'over a year'].map((bk) => { const r = x.ageing.find((a) => a.bucket === bk); return <tr key={bk}><td>{bk}</td><td className="num">{r ? r.pieces : 0} piece(s)</td><td className="num">{money(r ? r.sale_value : 0)}</td></tr>; })}</tbody></table></div>
            <div className="section-title"><h2>Top categories, last 90 days</h2></div>
            <div className="card pad">{!x.topCats.length ? <span className="small t-muted">No sales yet.</span> : <table className="report-table"><thead><tr><th>Category</th><th className="num">Sales</th>{x.seesCost && <th className="num">Margin</th>}</tr></thead>
              <tbody>{x.topCats.map((c) => <tr key={c.category}><td>{c.category}</td><td className="num">{money(c.sales)}</td>{x.seesCost && <td className="num">{money(c.margin)}</td>}</tr>)}</tbody></table>}</div>
            <div className="section-title"><h2>Leads</h2></div>
            <button className="card pad small block" style={{ textAlign: 'left', width: '100%' }} onClick={() => nav('/khata/leads')}>New {x.leads.new || 0} · contacted {x.leads.contacted || 0} · talking {x.leads.negotiating || 0} · won {x.leads.won || 0} · lost {x.leads.lost || 0}</button>
          </>)}
      </div>
    </Layout>
  );
}
