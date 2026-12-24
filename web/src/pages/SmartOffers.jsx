import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Sparkles, Check, X, RefreshCw, ExternalLink, StopCircle } from 'lucide-react';
import { get, post, put, fileUrl } from '../api';
import { useApp } from '../store';
import { Layout, TopBar } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useToast, useConfirm, Sheet, Btn, Input, Seg, useAction } from '../ui';
import { money, date, dateTime } from '../format';

const TABS = [{ value: 'pending', label: 'To approve' }, { value: 'review', label: 'Needs review' }, { value: 'approved', label: 'Live' }, { value: 'ended', label: 'Ended' }, { value: 'rejected', label: 'Rejected' }];
const SOURCE = { market: 'Market price (estimate)', ageing: 'Long in stock', manual: 'Proposed by hand' };

export default function SmartOffers() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast(); const confirm = useConfirm();
  const { can } = useApp();
  const status = TABS.some((t) => t.value === sp.get('status')) ? sp.get('status') : 'pending';
  const d = useLoad(() => get('/items/offers?status=' + status), [status]);
  const [busy, run] = useAction();
  const [lim, setLim] = useState(null);
  const [limOpen, setLimOpen] = useState(false);
  useEffect(() => { if (d.data && !lim) setLim({ maxDiscount: d.data.limits.maxDiscount ?? '', minMargin: d.data.limits.minMargin ?? '', recheckDays: d.data.limits.recheckDays }); }, [d.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = d.data?.counts || {};
  const L = d.data?.limits;
  async function act(o, what) {
    if (what === 'approve' && !await confirm({ title: `Approve ${o.pct}% off "${o.item_name}"?`, message: `The price in your shop becomes ${money(o.price_after)} (was ${money(o.price_before)}).`, ok: 'Approve' })) return;
    if (what === 'end' && !await confirm({ title: `End the offer on "${o.item_name}"?`, message: 'The discount is removed.', ok: 'End offer' })) return;
    if (await run(() => post(`/items/offers/${o.id}/${what}`, {}), what === 'approve' ? 'Approved – the offer is live' : what === 'reject' ? 'Rejected' : 'Offer ended')) d.reload();
  }
  return (
    <Layout>
      <TopBar title="Smart offers" back="/settings/offers" />
      <div className="page narrow">
        <div className="card pad">
          <div className="small">Limits: {L ? <>highest discount <b>{L.maxDiscount == null ? 'not set' : L.maxDiscount + '%'}</b> · lowest margin <b>{L.minMargin == null ? 'not set' : L.minMargin + '%'}</b> · recheck every <b>{L.recheckDays} days</b></> : '…'}</div>
          {L && (L.maxDiscount == null || L.minMargin == null) && <div className="warn-box mt small">Limits are not set, so any discount is allowed. Suggested: highest discount 20%, lowest margin 15%. Ask your accountant.</div>}
          <div className="grid two mt">
            {can('owner') && <button className="btn secondary" onClick={() => setLimOpen(true)}>Set limits</button>}
            <Btn className="secondary" busy={busy} onClick={async () => { const r = await run(() => post('/items/offers/suggest', {})); if (r) { toast(`${r.made} new suggestion(s)${r.skipped ? ` · ${r.skipped} skipped (margin limit)` : ''}`, 'ok'); d.reload(); } }}><Sparkles size={16} />Suggest offers</Btn>
            <Btn className="secondary" busy={busy} onClick={async () => { const r = await run(() => post('/items/offers/recheck', {})); if (r) { toast(`Rechecked ${r.checked}: ${r.flagged} need review, ${r.ended} ended`, 'ok'); d.reload(); } }}><RefreshCw size={16} />Recheck live offers</Btn>
          </div>
          <p className="tiny t-muted mt">Suggestions use your Market prices checks (estimates from other sites) and how long a piece has been in stock. Nothing changes a price until the owner approves. Live offers are rechecked every {L?.recheckDays || 30} days; run Market prices again to refresh the estimates.</p>
        </div>
        <div className="mt"><Seg value={status} onChange={(s) => setSp({ status: s }, { replace: true })} options={TABS.map((t) => ({ ...t, label: t.label + (counts[t.value] ? ` (${counts[t.value]})` : '') }))} /></div>
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!d.data ? <Spinner /> : !d.data.list.length ? <Empty title="Nothing here" text={status === 'pending' ? 'Tap "Suggest offers" to look through your stock.' : ''} /> : d.data.list.map((o) => (
          <div key={o.id} className="card pad mt">
            <div className="flex gap">
              {o.photo_id ? <img src={fileUrl(o.photo_id, true)} alt="" width="56" height="56" style={{ objectFit: 'contain', borderRadius: 8 }} /> : null}
              <div style={{ flex: 1 }}>
                <button className="linkish" style={{ textAlign: "left" }} onClick={() => nav('/items/' + o.item_id)}>{o.item_name}</button>
                <div className="small"><b>{Number(o.pct)}% off</b> · {money(o.price_before)} → <b>{money(o.price_after)}</b></div>
                <div className="tiny t-muted">{SOURCE[o.source]} · source date {o.source_date ? date(o.source_date) : '—'}{o.created_by_name ? ` · by ${o.created_by_name}` : ''}</div>
              </div>
            </div>
            <div className="muted-box mt small">{o.reason}</div>
            {o.source === 'market' && o.source_detail?.matches?.length > 0 && (
              <div className="tiny mt">Seen at: {o.source_detail.matches.map((m, i) => <span key={i}>{i ? ' · ' : ''}{m.url ? <a href={m.url} target="_blank" rel="noopener noreferrer nofollow">{m.title || 'link'} <ExternalLink size={10} /></a> : m.title}{m.price ? ` ${money(m.price)}` : ''}</span>)}</div>)}
            {o.status === 'review' && <div className="warn-box mt small"><b>Review:</b> {o.review_reason}</div>}
            {o.decided_at && <div className="tiny t-muted mt">{o.status === 'rejected' ? 'Rejected' : 'Approved'} {dateTime(o.decided_at)}{o.decided_by_name ? ` by ${o.decided_by_name}` : ''}{o.decide_note ? ` · ${o.decide_note}` : ''}</div>}
            {['approved', 'review', 'ended'].includes(o.status) && <div className="tiny mt">Result: sold <b>{Number(o.sold_qty)}</b> for <b>{money(o.sold_amount)}</b> since approval</div>}
            <div className="flex gap mt">
              {['pending', 'review'].includes(o.status) && can('owner') && <Btn busy={busy} className="green" onClick={() => act(o, 'approve')}><Check size={16} />{o.status === 'review' ? 'Keep' : 'Approve'}</Btn>}
              {['pending', 'review'].includes(o.status) && <Btn busy={busy} className="secondary" onClick={() => act(o, 'reject')}><X size={16} />Reject</Btn>}
              {o.status === 'approved' && <Btn busy={busy} className="secondary" onClick={() => act(o, 'end')}><StopCircle size={16} />End offer</Btn>}
            </div>
          </div>))}
      </div>
      {limOpen && lim && (
        <Sheet title="Offer limits" onClose={() => setLimOpen(false)} footer={<Btn className="block" busy={busy} onClick={async () => { if (await run(() => put('/items/offers/limits', lim), 'Limits saved')) { setLimOpen(false); d.reload(); } }}>Save limits</Btn>}>
          <Input label="Highest discount %" type="number" inputMode="decimal" value={lim.maxDiscount} onChange={(e) => setLim({ ...lim, maxDiscount: e.target.value })} hint="Empty = no limit. Suggested 20" />
          <Input label="Lowest margin %" type="number" inputMode="decimal" value={lim.minMargin} onChange={(e) => setLim({ ...lim, minMargin: e.target.value })} hint="Profit over the cost price, as % of the selling price. Empty = no limit. Suggested 15" />
          <Input label="Recheck live offers every (days)" type="number" value={lim.recheckDays} onChange={(e) => setLim({ ...lim, recheckDays: e.target.value })} />
          <p className="small t-muted">The limits hold everywhere: product discounts, bulk changes, the shop-wide sale and the price customers pay. A product without a cost price is checked only against the highest discount.</p>
        </Sheet>)}
    </Layout>
  );
}
