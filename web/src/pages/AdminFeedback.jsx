/* Admin → Feedback: problem reports, suggestions, "How's your experience?" ratings and delivered-order ratings, in
   one list with filters (open / closed, kind, search). Open a row to read it, see the screenshot, write a private note
   and close or reopen it. Names and emails show only for signed-in senders who agreed to be contacted. */
import React, { useMemo, useState } from 'react';
import { Bug, Lightbulb, MessageSquare, Smile, Star, CheckCircle2, RotateCcw, Image as ImageIcon, Search, Inbox } from 'lucide-react';
import { get, put, withBiz } from '../api';
import { Btn, Input, Sheet, Seg, ErrorBox, useLoad, useToast, Empty, SkelList } from '../ui';
import { Layout, TopBar } from '../components';
import { t as tx, dateIn } from '../lib/i18n';

const KIND = { bug: ['Problem', Bug], suggestion: ['Suggestion', Lightbulb], other: ['Other', MessageSquare], sentiment: ['Experience', Smile], purchase: ['Order rating', Star] };

export default function AdminFeedback() {
  const [status, setStatus] = useState('open');
  const [kind, setKind] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const d = useLoad(() => get(`/feedback/admin?status=${status}&kind=${kind}&page=${page}&q=${encodeURIComponent(q.trim())}`), [status, kind, page, q]);
  const counts = d.data?.counts || [];
  const glance = useMemo(() => {
    const n = (f) => counts.filter(f).reduce((s, c) => s + c.n, 0);
    const avgOf = (k) => { const c = counts.filter((x) => x.kind === k && x.avg != null); const tot = c.reduce((s, x) => s + x.n, 0); return tot ? Math.round((c.reduce((s, x) => s + x.avg * x.n, 0) / tot) * 10) / 10 : null; };
    return { open: n((c) => c.status === 'open'), bugs: n((c) => c.status === 'open' && c.kind === 'bug'), exp: avgOf('sentiment'), ord: avgOf('purchase') };
  }, [counts]);
  const rows = d.data?.rows || [];
  return (
    <Layout>
      <TopBar title={tx('Feedback')} back="/admin" />
      <div className="page">
        <div className="stat-tiles">
          <div className="card pad"><div className="small t-muted">{tx('Open')}</div><b className="big">{glance.open}</b></div>
          <div className="card pad"><div className="small t-muted">{tx('Open problems')}</div><b className="big">{glance.bugs}</b></div>
          <div className="card pad"><div className="small t-muted">{tx('Experience (avg of 5)')}</div><b className="big">{glance.exp ?? '–'}</b></div>
          <div className="card pad"><div className="small t-muted">{tx('Order rating (avg of 5)')}</div><b className="big">{glance.ord ?? '–'}</b></div>
        </div>
        <div className="flex gap mt" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
          <Seg value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[{ value: 'open', label: tx('Open') }, { value: 'closed', label: tx('Closed') }, { value: '', label: tx('All') }]} />
          <select className="input" style={{ width: 'auto', minHeight: 44 }} value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }} aria-label={tx('Kind')}>
            <option value="">{tx('Every kind')}</option>
            {Object.entries(KIND).map(([k, [l]]) => <option key={k} value={k}>{tx(l)}</option>)}
          </select>
          <div style={{ flex: '1 1 220px' }}><Input icon={Search} placeholder={tx('Search the messages')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label={tx('Search the messages')} /></div>
        </div>
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!d.data ? <SkelList n={5} /> : !rows.length ? (
          <Empty icon={Inbox} title={status === 'open' ? tx('Nothing waiting') : tx('No feedback here')} text={status === 'open' ? tx('New problem reports and suggestions will appear here.') : ''} />
        ) : (
          <div className="table-wrap mt">
            <table className="table">
              <thead><tr><th>{tx('When')}</th><th>{tx('Kind')}</th><th>{tx('Message')}</th><th>{tx('Page')}</th><th>{tx('From')}</th><th>{tx('Status')}</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const [label, I] = KIND[r.kind] || ['', MessageSquare];
                  return (
                    <tr key={r.id} className="clickable" tabIndex={0} onClick={() => setOpen(r)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(r); }}>
                      <td className="nowrap">{dateIn(r.at)}</td>
                      <td className="nowrap"><I size={14} aria-hidden="true" /> {tx(label)}{r.rating ? ` · ${r.rating}★` : ''}</td>
                      <td>{r.message ? r.message.slice(0, 120) + (r.message.length > 120 ? '…' : '') : <span className="t-muted">–</span>}{r.screenshot && <ImageIcon size={14} className="t-muted" aria-label={tx('Has a screenshot')} />}</td>
                      <td className="small t-muted">{r.page || '–'}</td>
                      <td className="small">{r.user ? (r.user.name || tx('Signed-in shopper')) : <span className="t-muted">{tx('Anonymous')}</span>}</td>
                      <td><span className={'badge ' + (r.status === 'open' ? 'orange' : 'green')}>{tx(r.status === 'open' ? 'Open' : 'Closed')}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {(page > 1 || d.data?.more) && (
          <div className="flex gap mt">
            <button className="btn secondary small" disabled={page <= 1} onClick={() => setPage(page - 1)}>{tx('Previous')}</button>
            <button className="btn secondary small" disabled={!d.data?.more} onClick={() => setPage(page + 1)}>{tx('Next')}</button>
          </div>
        )}
        <p className="tiny t-muted mt">{tx('No IP addresses or device details are kept. When a shopper deletes their account, their feedback stays without their name and the screenshots are deleted.')}</p>
      </div>
      {open && <FeedbackDetail row={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); d.reload(); }} />}
    </Layout>
  );
}

function FeedbackDetail({ row, onClose, onSaved }) {
  const toast = useToast();
  const [note, setNote] = useState(row.note || '');
  const [busy, setBusy] = useState('');
  const [label, I] = KIND[row.kind] || ['', MessageSquare];
  async function save(status) {
    setBusy(status || 'note');
    try { await put(`/feedback/admin/${row.id}`, { note, ...(status ? { status } : {}) }); toast(status === 'closed' ? tx('Closed') : status === 'open' ? tx('Reopened') : tx('Saved'), 'ok'); onSaved(); }
    catch (e) { toast(e, 'err'); } finally { setBusy(''); }
  }
  return (
    <Sheet title={`${tx(label)} #${row.id}`} onClose={onClose} footer={
      <div className="flex gap">
        <Btn variant="secondary" busy={busy === 'note'} onClick={() => save('')}>{tx('Save note')}</Btn>
        {row.status === 'open'
          ? <Btn className="grow" busy={busy === 'closed'} onClick={() => save('closed')}><CheckCircle2 size={16} />{tx('Close')}</Btn>
          : <Btn className="grow" variant="secondary" busy={busy === 'open'} onClick={() => save('open')}><RotateCcw size={16} />{tx('Reopen')}</Btn>}
      </div>
    }>
      <div className="small t-muted"><I size={14} aria-hidden="true" /> {dateIn(row.at, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })} · {row.page || '–'} · {row.lang.toUpperCase()}</div>
      {row.rating != null && <p><b>{'★'.repeat(row.rating)}{'☆'.repeat(5 - row.rating)}</b> {row.orderId ? tx('Order #{n}', { n: row.orderId }) : ''}</p>}
      <p style={{ whiteSpace: 'pre-wrap' }}>{row.message || <span className="t-muted">{tx('No message.')}</span>}</p>
      {row.screenshot && <a href={withBiz(`/api/feedback/admin/${row.id}/screenshot`)} target="_blank" rel="noopener noreferrer"><img src={`/api/feedback/admin/${row.id}/screenshot`} alt={tx('Screenshot')} style={{ maxWidth: '100%', borderRadius: 12, border: '1px solid var(--border)' }} /></a>}
      <div className="muted-box small mt">
        {row.user ? <>{tx('From')}: <b>{row.user.name || tx('Signed-in shopper')}</b>{row.user.email ? <> · <a href={`mailto:${row.user.email}`}>{row.user.email}</a></> : <> · {tx('did not ask to be contacted')}</>}</> : tx('Sent without signing in.')}
      </div>
      <Input as="textarea" label={tx('Private note (only admins see it)')} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
    </Sheet>
  );
}
