import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, X, Pencil, Sparkles, ShieldAlert, RefreshCw, CheckCheck, Inbox } from 'lucide-react';
import { get, post, put, fileUrl } from '../api';
import { useApp } from '../store';
import { Layout, TopBar } from '../components';
import { Spinner, ErrorBox, Empty, useLoad, useToast, Btn, useAction } from '../ui';
import { dateTime } from '../format';
import { HIGHLIGHT_LABEL } from '../lib/catalogFields';

const LABEL = { name: 'Name', item_type: 'Type', country: 'Country', region: 'Region', issuer: 'Issuer', denomination: 'Denomination', year_series: 'Year / series',
  governor: 'Governor (signature)', signatory_title: 'Signatory title', printer: 'Printer / press', prefix: 'Prefix', serial_no: 'Serial no.', inset_letter: 'Inset letter',
  fancy_type: 'Fancy number', ruler: 'Ruler / authority', mint_mark: 'Mint mark', metal: 'Metal', variety: 'Variety', grade: 'Grade', highlights: 'Highlights', expert_flag: 'Expert check' };
const BASIS = { read: 'Read from the photo', matched: 'Matched to a known type', inferred: 'Best guess', unknown: 'Unknown' };
const STATUS = { accepted: 'Accepted', edited: 'Edited and accepted', rejected: 'Rejected', stale: 'Out of date' };
const shown = (p, v) => {
  if (p.field === 'highlights') { try { return JSON.parse(v || '[]').map((h) => HIGHLIGHT_LABEL[h] || h).join(', ') || '—'; } catch (e) { return v; } }
  if (p.field === 'expert_flag') return v === 'doubtful' ? 'Doubtful – check needed' : v || '—';
  return v || '—';
};

/** Review queue: products with AI suggestions waiting for a decision. */
export function AiReviewQueue() {
  const q = useLoad(() => get('/items/ai-review'), []);
  return (
    <Layout>
      <TopBar title="AI suggestions to review" back="/items" />
      <div className="page narrow">
        <ErrorBox error={q.error} onRetry={q.reload} />
        {!q.data ? <Spinner /> : !q.data.length ? <Empty icon={Inbox} title="Nothing to review" text="Open a product and press “AI read” to get suggestions." /> : (
          <div className="list">
            {q.data.map((x) => (
              <Link key={x.id} to={`/items/${x.id}/review`} className="row">
                {x.thumb_id ? <img className="thumb" src={fileUrl(x.thumb_id, true)} alt="" /> : <div className="icon-circle c-blue"><Sparkles size={18} /></div>}
                <div className="grow"><div className="title">{x.name}</div><div className="sub">{x.code} · read {dateTime(x.read_at)}</div></div>
                {x.doubtful && <span className="pill t-red"><ShieldAlert size={12} /> Check</span>}
                <span className="pill">{x.pending}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}

/** Review item: photos next to the suggestions; accept, edit or reject each field. */
export function AiReviewItem() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can, me } = useApp();
  const toast = useToast();
  const rv = useLoad(() => get(`/items/${id}/ai-review`), [id]);
  const [busy, act] = useAction();
  const [edit, setEdit] = useState(null); // { id, value }
  const d = rv.data;
  const decide = async (p, action, value) => {
    const r = await act(() => post(`/items/ai-proposals/${p.id}`, { action, value }));
    setEdit(null); rv.reload();
    if (r) toast(action === 'reject' ? 'Rejected – the product stays as it is.' : 'Saved to the product.', 'ok');
  };
  const readAgain = async () => { const r = await act(() => post(`/items/${id}/ai-read`, {})); if (r) { toast(`${r.proposals} suggestions from ${r.by}.`, 'ok'); rv.reload(); } };
  const acceptHigh = async () => { const r = await act(() => post(`/items/${id}/ai-accept-high`, {})); if (r) { toast(`${r.accepted} accepted${r.stale ? `, ${r.stale} out of date` : ''}.`, 'ok'); rv.reload(); } };
  const useSummary = async () => { const r = await act(() => put('/items/' + id, { summary: d.summaryDraft })); if (r) { toast('Summary saved.', 'ok'); rv.reload(); } };
  const pending = d ? d.proposals.filter((p) => p.status === 'pending') : [];
  const highN = pending.filter((p) => p.confidence >= d.high && ['read', 'matched'].includes(p.basis) && !['grade', 'highlights', 'expert_flag'].includes(p.field)).length;
  const decider = can('manager');
  return (
    <Layout>
      <TopBar title="Review item" back={`/items/${id}`} />
      <div className="page aiv">
        <ErrorBox error={rv.error} onRetry={rv.reload} />
        {!d ? <Spinner /> : (
          <div className="aiv-grid">
            <div className="aiv-photos card pad">
              <h2 className="aiv-name"><Link to={`/items/${id}`}>{d.item.name}</Link> <span className="t-muted small">{d.item.code}</span></h2>
              <div className="aiv-imgs">{d.photos.map((f, n) => <a key={f} href={fileUrl(f)} target="_blank" rel="noreferrer"><img src={fileUrl(f)} alt={['Front', 'Back', 'Edge'][n] || 'Photo'} /></a>)}</div>
              {d.run && <p className="small t-muted">Read {dateTime(d.run.created_at)}{d.run.by_name ? ' for ' + d.run.by_name : ''} · {d.run.status === 'failed' ? 'failed: ' + d.run.error : d.run.provider + (d.run.model ? ` (${d.run.model})` : '')}</p>}
              {me?.user?.ai && can('staff') && <Btn className="secondary block" busy={busy} onClick={readAgain}><RefreshCw size={16} />{d.run ? 'Read again' : 'AI read'}</Btn>}
            </div>
            <div className="aiv-fields">
              <div className="aiv-warn small" role="note">AI suggestions are not checked facts. Nothing changes on the product until you accept it. The grade from photos is only a suggestion: check the item in hand. The AI never decides if an item is genuine.</div>
              {decider && highN > 0 && <Btn className="block mb" busy={busy} onClick={acceptHigh}><CheckCheck size={18} />Accept {highN} high-confidence (read or matched, not grade)</Btn>}
              {!d.proposals.length && <Empty icon={Sparkles} title="No suggestions" text={d.run ? 'The AI had nothing new to add.' : 'Press “AI read” to get suggestions from the photos.'} />}
              {d.proposals.map((p) => (
                <div key={p.id} className={'card pad aiv-p ' + (p.field === 'expert_flag' ? 'doubt ' : '') + p.status}>
                  <div className="aiv-head"><b>{LABEL[p.field] || p.field}</b>
                    <span className={'aiv-conf ' + (p.confidence >= 0.85 ? 'hi' : p.confidence >= 0.6 ? 'mid' : 'lo')} title="Confidence">{Math.round(p.confidence * 100)}%</span>
                    <span className="pill small">{BASIS[p.basis]}</span>
                    {p.status !== 'pending' && <span className="pill small">{STATUS[p.status]}{p.decided_by ? ' · ' + p.decided_by : ''}</span>}
                  </div>
                  <div className="aiv-vals">
                    <div><span className="t-muted small">Now</span><div>{shown(p, p.old_value)}</div></div>
                    <div><span className="t-muted small">AI suggests</span><div><b>{shown(p, p.proposed)}</b></div></div>
                  </div>
                  {p.note && <div className="small aiv-note">{p.field === 'expert_flag' ? <><ShieldAlert size={14} /> The AI saw something to check: {p.note} This does not say the item is fake or genuine – an expert decides.</> : p.note}</div>}
                  {p.status === 'pending' && decider && (edit && edit.id === p.id ? (
                    <div className="aiv-edit">
                      <input className="input" value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} aria-label={'New value for ' + (LABEL[p.field] || p.field)} autoFocus />
                      <Btn busy={busy} onClick={() => decide(p, 'edit', edit.value)}><Check size={16} />Save</Btn>
                      <button type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancel</button>
                    </div>
                  ) : (
                    <div className="aiv-btns">
                      <Btn busy={busy} onClick={() => decide(p, 'accept')}><Check size={16} />Accept</Btn>
                      {!['expert_flag'].includes(p.field) && <button type="button" className="btn secondary" onClick={() => setEdit({ id: p.id, value: p.field === 'highlights' ? JSON.parse(p.proposed || '[]').join(', ') : p.proposed })}><Pencil size={16} />Edit</button>}
                      <button type="button" className="btn secondary" disabled={busy} onClick={() => decide(p, 'reject')}><X size={16} />Reject</button>
                    </div>
                  ))}
                </div>
              ))}
              <div className="card pad mt">
                <b>Summary from the approved details</b>
                {d.item.denomination || d.item.country ? (
                  <>
                    <p className="small">{d.summaryDraft}</p>
                    {d.item.summary && d.item.summary !== d.summaryDraft && <p className="small t-muted">Now: {d.item.summary}</p>}
                    {decider && d.item.summary !== d.summaryDraft && <Btn className="secondary" busy={busy} onClick={useSummary}>Use as summary</Btn>}
                  </>
                ) : <p className="small t-muted">Accept the denomination and country first; the summary is made only from accepted details.</p>}
              </div>
              {d.run && d.run.raw_output && (
                <details className="more-details mt"><summary>The AI's answer as received</summary><pre className="aiv-raw">{JSON.stringify(d.run.raw_output, null, 2)}</pre></details>
              )}
              {pending.length === 0 && d.proposals.length > 0 && <Btn className="secondary block mt" onClick={() => nav('/items/review')}>Next product to review</Btn>}
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
