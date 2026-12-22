import React, { useMemo, useRef, useState } from 'react';
import { TrendingUp, Sparkles, Square, ExternalLink, Check, RefreshCw, Package, Search, ShieldCheck } from 'lucide-react';
import { get, post, fileUrl } from '../api';
import { Layout, TopBar } from '../components';
import { Spinner, ErrorBox, Empty, useLoad, useConfirm, useToast } from '../ui';
import { money, relTime } from '../format';

/* Market prices: an AI with web search finds what the same item sells for on other portals.
   Nothing changes by itself – the dealer can set the price from it with one tap (after a question). */

const pct = (ours, market) => (Number(ours) > 0 && Number(market) > 0 ? Math.round(((Number(ours) - Number(market)) / Number(market)) * 100) : null);
function standing(x) {
  if (!x.checked_at) return 'unchecked';
  if (!x.found) return 'none';
  const ours = Number(x.sale_price);
  if (!(ours > 0)) return 'noprice';
  if (ours < Number(x.low) * 0.95) return 'below';
  if (ours > Number(x.high) * 1.05) return 'above';
  return 'fair';
}
const FILTERS = [
  ['all', 'All'], ['below', 'Below market'], ['above', 'Above market'], ['fair', 'In range'],
  ['noprice', 'No price'], ['none', 'No match found'], ['unchecked', 'Not checked']
];

export function PricesPage() {
  const d = useLoad(() => get('/agent/price-check'), []);
  const toast = useToast(); const confirm = useConfirm();
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [run, setRun] = useState(null); // { done, total, current, note, error, skipped }
  const [busyOne, setBusyOne] = useState(null);
  const stopRef = useRef(false);
  const list = d.data?.list || [];
  const counts = useMemo(() => { const c = { all: list.length }; list.forEach((x) => { const s = standing(x); c[s] = (c[s] || 0) + 1; }); return c; }, [list]);
  const shown = list.filter((x) => (filter === 'all' || standing(x) === filter)
    && (!q || [x.name, x.code, x.category, x.country, x.denomination, x.year_series].join(' ').toLowerCase().includes(q.toLowerCase())));
  const checked = list.filter((x) => x.found && Number(x.typical) > 0);
  const ourTotal = checked.reduce((a, x) => a + Number(x.sale_price || 0), 0);
  const marketTotal = checked.reduce((a, x) => a + Number(x.typical || 0), 0);

  function merge(row) { d.setData((p) => ({ ...p, list: p.list.map((x) => (x.id === row.id ? { ...x, ...row } : x)) })); }

  async function checkOne(id) {
    const r = await post('/agent/price-check/run', { id });
    merge(r);
    return r;
  }

  async function start(items) {
    stopRef.current = false;
    const queue = items.map((x) => x.id);
    const st = { done: 0, total: queue.length, note: null, error: null, skipped: [] };
    setRun({ ...st });
    const wait = async (ms) => { for (let t = 0; t < ms && !stopRef.current; t += 250) await new Promise((r) => setTimeout(r, 250)); };
    for (const id of queue) {
      if (stopRef.current) break;
      const item = list.find((x) => x.id === id);
      setRun({ ...st, current: item && item.name });
      let tries = 0; let limits = 0;
      for (;;) {
        try { await checkOne(id); st.done++; st.note = null; break; } catch (e) {
          const x = e.extra || {};
          if (x.noKey || x.daily || (!x.transient && !x.rateLimit)) { st.error = e.message; break; }
          if (x.rateLimit && limits < 6) {
            limits++;
            const s = Math.max(8, (x.retryAfter || 0) + 2);
            setRun({ ...st, current: item && item.name, note: `The AI's free limit per minute is reached – waiting ${s} s…` });
            await wait(s * 1000); if (stopRef.current) break; continue;
          }
          if (tries < 1) { tries++; setRun({ ...st, current: item && item.name, note: 'The AI is slow right now – trying again…' }); await wait(4000); if (stopRef.current) break; continue; }
          st.skipped.push(item ? item.code : String(id)); st.done++; break;
        }
      }
      if (st.error) break;
      setRun({ ...st });
      await wait(2000);
    }
    setRun({ ...st, current: null, note: null, finished: true, stopped: stopRef.current });
  }

  async function again(x) {
    setBusyOne(x.id);
    try { await checkOne(x.id); } catch (e) { toast(e, 'err'); } finally { setBusyOne(null); }
  }
  async function apply(x, price) {
    if (!await confirm({ title: `Set the price to ${money(price)}?`, message: `${x.name} (${x.code}) – now ${money(x.sale_price)}. The shop shows the new price at once.`, ok: 'Set price' })) return;
    try { const r = await post(`/agent/price-check/${x.id}/apply`, { price }); merge({ id: x.id, sale_price: r.sale_price }); toast('Price updated', 'ok'); } catch (e) { toast(e, 'err'); }
  }

  const running = run && !run.finished;
  const unchecked = list.filter((x) => !x.checked_at);
  return (
    <Layout>
      <TopBar title="Market prices" back="/more" />
      <div className="page narrow">
        <div className="card pad desc-hero">
          <div className="flex gap" style={{ alignItems: 'flex-start' }}>
            <span className="icon-circle c-green"><TrendingUp size={22} /></span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="bold">Compare with other portals</div>
              <div className="small t-muted">AI searches the internet (eBay, Mintage World, Coinbazzar, Numista, auctions…) for the same item and shows the price range, with links. <b>Your prices do not change</b> unless you press “Set price”. AI prices are an estimate – open the links before you decide.</div>
              {d.data && <div className="tiny t-muted mt">{d.data.ai.length ? 'Searching with: ' + d.data.ai.join(' → ') : 'No AI key yet: add one in Admin → AI Agent.'}</div>}
            </div>
          </div>
          {d.data && (
            <div className="flex gap wrap mt">
              {running ? <button className="btn secondary" onClick={() => { stopRef.current = true; }}><Square size={16} />Stop</button> : (
                <>
                  {unchecked.length > 0
                    ? <button className="btn" disabled={!d.data.ai.length} onClick={() => start(unchecked)}><Sparkles size={18} />Check {unchecked.length === list.length ? 'all' : 'unchecked'} ({unchecked.length})</button>
                    : list.length > 0 && <button className="btn" disabled={!d.data.ai.length} onClick={() => start(list)}><RefreshCw size={16} />Check all again ({list.length})</button>}
                  {shown.length > 0 && shown.length !== unchecked.length && shown.length !== list.length && <button className="btn secondary" disabled={!d.data.ai.length} onClick={() => start(shown)}><RefreshCw size={16} />Check these {shown.length}</button>}
                </>
              )}
            </div>
          )}
          {run && (
            <div className="mt">
              <div className="desc-progress"><i style={{ width: `${run.total ? Math.round((run.done / run.total) * 100) : 0}%` }} /></div>
              <div className="small mt">{run.done} of {run.total} checked{run.current ? ` · now: ${run.current}` : ''}{run.finished ? (run.stopped ? ' · stopped' : ' · done') : ''}</div>
              {run.note && <div className="note-box small mt">{run.note}</div>}
              {run.error && <div className="danger-box small mt">{run.error}</div>}
              {run.skipped.length > 0 && <div className="tiny t-muted mt">Skipped (the AI did not answer): {run.skipped.join(', ')}</div>}
            </div>
          )}
        </div>

        {checked.length > 0 && (
          <div className="price-sum mt">
            <div><span className="tiny t-muted">Your prices</span><b>{money(ourTotal)}</b></div>
            <div><span className="tiny t-muted">Market (typical)</span><b>{money(marketTotal)}</b></div>
            <div><span className="tiny t-muted">Difference</span><b className={ourTotal < marketTotal ? 't-red' : 't-green'}>{pct(ourTotal, marketTotal) > 0 ? '+' : ''}{pct(ourTotal, marketTotal)}%</b></div>
            <div className="tiny t-muted" style={{ gridColumn: '1 / -1' }}>{checked.length} {checked.length === 1 ? 'item' : 'items'} with a market price</div>
          </div>
        )}

        <div className="search-row mt"><Search size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items" aria-label="Search items" /></div>
        <div className="chips-scroll mt">
          {FILTERS.map(([k, label]) => (counts[k] || k === 'all') ? <button key={k} type="button" className={'chip' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>{label} <span className="t-muted">{counts[k] || 0}</span></button> : null)}
        </div>

        {d.loading && <Spinner />}
        {d.error && <ErrorBox error={d.error} onRetry={d.reload} />}
        {d.data && !shown.length && <Empty icon={TrendingUp} title="No items here" text={list.length ? 'Try another filter.' : 'Add items first.'} />}
        <div className="price-list mt">
          {shown.map((x) => {
            const s = standing(x); const diff = pct(x.sale_price, x.typical);
            const isOpen = open === x.id;
            return (
              <div key={x.id} className={'card price-card ps-' + s}>
                <button type="button" className="price-head" onClick={() => setOpen(isOpen ? null : x.id)} aria-expanded={isOpen}>
                  <div className="thumb">{x.photo_id ? <img src={fileUrl(x.photo_id, true)} alt="" loading="lazy" /> : <Package size={20} />}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="bold ellipsis">{x.name}</div>
                    <div className="tiny t-muted">{x.code}{x.grade ? ' · ' + x.grade : ''}</div>
                    <div className="small mt-xs">
                      Yours <b>{Number(x.sale_price) > 0 ? money(x.sale_price) : '—'}</b>
                      {x.found && <> · Market <b>{money(x.low)}{Number(x.high) !== Number(x.low) ? ' – ' + money(x.high) : ''}</b></>}
                    </div>
                  </div>
                  <div className="price-badge">
                    {s === 'unchecked' && <span className="pill">Not checked</span>}
                    {s === 'none' && <span className="pill">No match</span>}
                    {s === 'noprice' && <span className="pill orange">No price</span>}
                    {s === 'below' && <span className="pill red">{diff}% below</span>}
                    {s === 'above' && <span className="pill orange">+{diff}% above</span>}
                    {s === 'fair' && <span className="pill green">In range</span>}
                  </div>
                </button>
                {isOpen && (
                  <div className="price-body">
                    {x.checked_at ? (
                      <>
                        {x.found && <div className="small">Typical market price <b>{money(x.typical)}</b> · confidence <b>{x.confidence}</b></div>}
                        {x.note && <div className="small t-muted mt-xs">{x.note}</div>}
                        {(x.matches || []).length > 0 && (
                          <ul className="price-matches">
                            {x.matches.map((m, i) => (
                              <li key={i}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div className="small bold ellipsis">{m.site}{m.verified ? <span className="t-green" title="This site was in the search results"> <ShieldCheck size={13} /></span> : <span className="tiny t-muted"> · not verified</span>}</div>
                                  <div className="tiny t-muted ellipsis">{m.title}{m.condition ? ' · ' + m.condition : ''}{m.currency && m.currency !== 'INR' ? ' · was in ' + m.currency : ''}</div>
                                </div>
                                <b className="small">{money(m.price)}</b>
                                {m.url && <a className="icon-btn" href={m.url} target="_blank" rel="noopener noreferrer" aria-label={'Open ' + m.site}><ExternalLink size={16} /></a>}
                              </li>
                            ))}
                          </ul>
                        )}
                        <div className="tiny t-muted mt-xs">Checked {relTime(x.checked_at)} · {x.by}</div>
                        <div className="flex gap wrap mt">
                          {x.found && Number(x.typical) !== Number(x.sale_price) && <button className="btn sm" onClick={() => apply(x, Number(x.typical))}><Check size={16} />Set price {money(x.typical)}</button>}
                          <button className="btn secondary sm" disabled={busyOne === x.id || running} onClick={() => again(x)}>{busyOne === x.id ? <span className="spin sm" /> : <RefreshCw size={15} />}Check again</button>
                        </div>
                      </>
                    ) : (
                      <button className="btn sm" disabled={busyOne === x.id || running || !d.data.ai.length} onClick={() => again(x)}>{busyOne === x.id ? <span className="spin sm" /> : <Sparkles size={15} />}Check this item</button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </Layout>
  );
}
