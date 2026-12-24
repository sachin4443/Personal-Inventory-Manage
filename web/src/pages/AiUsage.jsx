import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { get, put } from '../api';
import { Layout, TopBar } from '../components';
import { Spinner, ErrorBox, useLoad, Field, useAction } from '../ui';

const SERVICES = [['gemini', 'Google Gemini'], ['openai', 'ChatGPT (OpenAI)'], ['claude', 'Claude']];
const inr = (n, d = 0) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const when = (t) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Admin → AI usage: what the AI features cost this month, the monthly budget, and each service's price. */
export function AiUsage() {
  const d = useLoad(() => get('/admin/ai-usage'), []);
  const [form, setForm] = useState(null);
  const [busy, run] = useAction();
  useEffect(() => {
    if (!d.data) return;
    const b = d.data.budget;
    setForm({ capInr: String(b.capInr || ''), warnPct: String(b.warnPct || 80),
      rates: Object.fromEntries(SERVICES.map(([id]) => [id, { in: b.rates[id]?.in ? String(b.rates[id].in) : '', out: b.rates[id]?.out ? String(b.rates[id].out) : '' }])) });
  }, [d.data]);
  const save = async (e) => {
    e.preventDefault();
    if (await run(() => put('/admin/ai-budget', form), 'Saved')) d.reload();
  };
  const setRate = (id, k, v) => setForm((f) => ({ ...f, rates: { ...f.rates, [id]: { ...f.rates[id], [k]: v } } }));
  const r = d.data;
  const cap = r?.budget.capInr || 0;
  const pct = cap ? Math.min(100, Math.round((r.month.cost / cap) * 100)) : 0;
  return (
    <Layout>
      <TopBar title="AI usage" back="/admin" />
      <div className="page narrow">
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!r && !d.error && <Spinner />}
        {r && form && (
          <>
            <div className="card pad mb">
              <div className="lbl small t-muted">This month</div>
              <div className="flex gap wrap" style={{ alignItems: 'baseline' }}>
                <b style={{ fontSize: 26 }}>{inr(r.month.cost, 2)}</b>
                <span className="t-muted">{cap ? `of ${inr(cap)} budget` : 'no budget set'} · {r.month.calls} AI calls</span>
              </div>
              {cap > 0 && (
                <div className="aiu-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Budget used">
                  <span style={{ width: pct + '%' }} className={pct >= 100 ? 'full' : pct >= r.budget.warnPct ? 'warn' : ''} />
                </div>
              )}
              {pct >= 100 && <p className="small t-red">The budget is used up: AI features are paused until next month or until you raise the budget.</p>}
              {r.month.unpriced > 0 && <p className="small t-orange">{r.month.unpriced} call(s) this month have no cost because the service's price is not entered below. The budget can only count what has a price.</p>}
            </div>

            <form className="card pad mb" onSubmit={save}>
              <h3 className="mt0">Budget and prices</h3>
              <div className="grid two">
                <Field label="Monthly budget (₹)" hint="0 = no limit. AI stops when this month's cost reaches it."><input inputMode="decimal" value={form.capInr} onChange={(e) => setForm({ ...form, capInr: e.target.value })} /></Field>
                <Field label="Warn admins at (%)"><input inputMode="numeric" value={form.warnPct} onChange={(e) => setForm({ ...form, warnPct: e.target.value })} /></Field>
              </div>
              <p className="small t-muted">Prices in ₹ per 1 million tokens, copied from each service's price page (convert from dollars at your bank's rate). Leave empty if you use a free plan. We never guess a price.</p>
              {SERVICES.map(([id, name]) => (
                <div key={id} className="grid two">
                  <Field label={`${name} – input`}><input inputMode="decimal" placeholder="₹ per 1M tokens" value={form.rates[id].in} onChange={(e) => setRate(id, 'in', e.target.value)} /></Field>
                  <Field label={`${name} – output`}><input inputMode="decimal" placeholder="₹ per 1M tokens" value={form.rates[id].out} onChange={(e) => setRate(id, 'out', e.target.value)} /></Field>
                </div>
              ))}
              <button className="btn" disabled={busy}><Save size={16} /> Save</button>
            </form>

            <div className="card pad mb">
              <h3 className="mt0">By feature (this month)</h3>
              {!r.byFeature.length ? <p className="t-muted small">No AI calls yet this month.</p> : (
                <div className="table-wrap"><table className="report-table">
                  <thead><tr><th>Feature</th><th>Service · model</th><th className="right">Calls</th><th className="right">Tokens in / out</th><th className="right">Cost</th></tr></thead>
                  <tbody>{r.byFeature.map((x, k) => (
                    <tr key={k}><td>{r.features[x.feature] || x.feature}</td><td>{x.provider} · {x.model || '—'}</td>
                      <td className="right">{x.calls}{x.failed ? <span className="t-red"> ({x.failed} failed)</span> : ''}</td>
                      <td className="right">{Number(x.tokens_in).toLocaleString('en-IN')} / {Number(x.tokens_out).toLocaleString('en-IN')}</td>
                      <td className="right">{x.cost == null ? '—' : inr(x.cost, 2)}</td></tr>
                  ))}</tbody>
                </table></div>
              )}
            </div>

            <div className="card pad mb">
              <h3 className="mt0">Last 50 calls</h3>
              {!r.recent.length ? <p className="t-muted small">Nothing yet.</p> : (
                <div className="list">{r.recent.map((x, k) => (
                  <div key={k} className="row">
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="title">{r.features[x.feature] || x.feature} <span className="t-muted small">· {x.provider} {x.model}</span></div>
                      <div className="sub">{when(x.at)}{x.who ? ` · ${x.who}` : ''} · {x.tokens_in + x.tokens_out} tokens · {x.cost == null ? 'no price' : inr(x.cost, 4)} · prompt {x.prompt_version || '—'}</div>
                      {!x.ok && <div className="small t-red">{x.error || 'failed'}</div>}
                    </div>
                  </div>
                ))}</div>
              )}
            </div>

            {r.months.length > 1 && (
              <div className="card pad">
                <h3 className="mt0">Past months</h3>
                <div className="list">{r.months.map((m) => <div key={m.month} className="row"><div className="grow">{m.month}</div><div>{m.calls} calls · {m.cost == null ? '—' : inr(m.cost, 2)}</div></div>)}</div>
              </div>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}
