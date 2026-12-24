import React, { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BarChart3, Package, AlertTriangle, Tag, ShoppingCart, TrendingUp, ListOrdered, BookUser, Wallet, CalendarDays, FileText, FileSpreadsheet, ChevronRight , Gauge } from 'lucide-react';
import { get, getBlob } from '../api';
import { Layout, TopBar, TbBtn, PdfSheet } from '../components';
import { Spinner, ErrorBox, useLoad, useToast, Input, Chips } from '../ui';
import { today, monthStart } from '../format';
import { saveFile } from '../native';
import { useApp } from '../store';

const META = {
  stock: { icon: Package, c: 'c-blue', text: 'Every item with stock and its value' },
  lowstock: { icon: AlertTriangle, c: 'c-red', text: 'Items at or below their alert level' },
  sales: { icon: Tag, c: 'c-green', text: 'All sale bills in a period' },
  purchases: { icon: ShoppingCart, c: 'c-orange', text: 'All purchase bills in a period' },
  profit: { icon: TrendingUp, c: 'c-teal', text: 'Sales, cost of goods, expenses and net profit' },
  itemsales: { icon: ListOrdered, c: 'c-purple', text: 'Which items sold the most' },
  parties: { icon: BookUser, c: 'c-blue', text: 'Who owes you and whom you owe' },
  expenses: { icon: Wallet, c: 'c-orange', text: 'Expenses by category' },
  daybook: { icon: CalendarDays, c: 'c-purple', text: 'All money in and out, day by day' }
};

export default function ReportsPage() {
  const nav = useNavigate();
  const { can } = useApp();
  const list = useLoad(() => get('/reports'), []);
  return (
    <Layout>
      <TopBar title="Reports" back="/more" />
      <div className="page narrow">
        {can('manager') && <button className="row card mb" onClick={() => nav('/reports/owner')}><div className="icon-circle c-purple"><Gauge size={20} /></div><div className="grow"><div className="title">Owner dashboard</div><div className="sub">Stock by branch, waiting stock, sales, leads and to-dos</div></div><ChevronRight size={18} className="t-muted" /></button>}
        <ErrorBox error={list.error} onRetry={list.reload} />
        {!list.data ? <Spinner /> : (
          <div className="list">
            {list.data.map((r) => {
              const m = META[r.key] || { icon: BarChart3, c: 'c-blue' };
              return (
                <button key={r.key} className="row" onClick={() => nav('/reports/' + r.key)}>
                  <div className={'icon-circle ' + m.c}><m.icon size={20} /></div>
                  <div className="grow"><div className="title">{r.title}</div><div className="sub">{m.text}</div></div>
                  <ChevronRight size={18} className="t-muted" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Layout>
  );
}

function rangeFor(preset) {
  const d = new Date(); const iso = (x) => { const y = new Date(x); y.setMinutes(y.getMinutes() - y.getTimezoneOffset()); return y.toISOString().slice(0, 10); };
  if (preset === 'today') return [today(), today()];
  if (preset === 'month') return [monthStart(), today()];
  if (preset === 'last') { const a = new Date(d.getFullYear(), d.getMonth() - 1, 1); const b = new Date(d.getFullYear(), d.getMonth(), 0); return [iso(a), iso(b)]; }
  if (preset === 'fy') { const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return [`${y}-04-01`, today()]; }
  return null;
}

export function ReportView() {
  const { type } = useParams();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const from = sp.get('from') || monthStart();
  const to = sp.get('to') || today();
  const [preset, setPreset] = useState('month');
  const rep = useLoad(() => get(`/reports/${type}?from=${from}&to=${to}`), [type, from, to]);
  const [pdf, setPdf] = useState(false);
  const r = rep.data;
  const ranged = !['stock', 'lowstock', 'parties'].includes(type);
  const setRange = (a, b) => setSp({ from: a, to: b }, { replace: true });
  async function csv() {
    try { const f = await getBlob(`/reports/${type}?from=${from}&to=${to}&format=csv`); await saveFile(f.blob, f.name); toast('Excel/CSV file saved', 'ok'); } catch (e) { toast(e, 'err'); }
  }
  return (
    <Layout>
      <TopBar title={r ? r.title : 'Report'} back="/reports" right={<>
        <TbBtn icon={FileSpreadsheet} label="Excel (CSV)" onClick={csv} />
        <TbBtn icon={FileText} label="PDF" onClick={() => setPdf(true)} />
      </>} />
      <div className="page">
        {ranged && (
          <>
            <Chips value={preset} onChange={(v) => { setPreset(v); const x = rangeFor(v); if (x) setRange(...x); }} options={[{ value: 'today', label: 'Today' }, { value: 'month', label: 'This month' }, { value: 'last', label: 'Last month' }, { value: 'fy', label: 'This FY' }, { value: 'custom', label: 'Custom' }]} />
            {preset === 'custom' && (
              <div className="row2 mt">
                <Input label="From" type="date" value={from} max={to} onChange={(e) => setRange(e.target.value, to)} />
                <Input label="To" type="date" value={to} min={from} onChange={(e) => setRange(from, e.target.value)} />
              </div>
            )}
          </>
        )}
        <ErrorBox error={rep.error} onRetry={rep.reload} />
        {!r ? (!rep.error && <Spinner />) : (
          <>
            <div className="small t-muted mt">{r.subtitle}</div>
            {r.summary?.length > 0 && (
              <div className="grid two four-wide mt">
                {r.summary.map((s) => (
                  <div key={s.label} className="card pad" style={{ padding: 12 }}>
                    <div className="small t-muted">{s.label}</div>
                    <div className="bold" style={{ fontSize: 18, color: s.color || 'inherit' }}>{s.value}</div>
                  </div>
                ))}
              </div>
            )}
            {r.cells.length ? (
              <div className="table-wrap mt">
                <table className="report-table">
                  <thead><tr>{r.columns.map((c) => <th key={c.key} style={{ textAlign: c.align }}>{c.label}</th>)}</tr></thead>
                  <tbody>
                    {r.cells.map((row, i) => <tr key={i}>{row.map((x, k) => <td key={k} style={{ textAlign: r.columns[k].align }}>{x}</td>)}</tr>)}
                  </tbody>
                  {r.totalsRow && <tfoot><tr>{r.columns.map((c) => <td key={c.key} style={{ textAlign: c.align }}>{r.totalsRow[c.key] || ''}</td>)}</tr></tfoot>}
                </table>
              </div>
            ) : <div className="card pad mt small t-muted">Nothing to show for this period.</div>}
            {r.count > r.cells.length && <div className="small t-muted mt">Showing first {r.cells.length} of {r.count} rows. Download PDF or CSV for all.</div>}
          </>
        )}
      </div>
      {pdf && <PdfSheet title={r ? r.title : 'Report'} loader={() => getBlob(`/reports/${type}?from=${from}&to=${to}&format=pdf`)} text={r ? `${r.title} (${r.subtitle})` : ''} onClose={() => setPdf(false)} />}
    </Layout>
  );
}
