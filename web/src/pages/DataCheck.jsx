import React, { useMemo, useState } from 'react';
import { Download, CheckCircle2 } from 'lucide-react';
import { get, getBlob } from '../api';
import { Layout, TopBar } from '../components';
import { Spinner, ErrorBox, useLoad, Seg, useToast } from '../ui';
import { saveFile } from '../native';

const FIELDS = [['', 'All'], ['country', 'Country'], ['year', 'Year'], ['type', 'Note / coin'], ['grade', 'Grade'], ['denomination', 'Denomination']];

/** Admin → Data check: products whose country, year, type or grade is missing or doubtful. Read only – the fixes are made in Products. */
export function DataCheck() {
  const d = useLoad(() => get('/admin/data-check'), []);
  const [field, setField] = useState('');
  const toast = useToast();
  const rows = useMemo(() => (d.data?.rows || []).filter((r) => !field || r.problems.some((p) => p.field === field)), [d.data, field]);
  const csv = async () => {
    try { const b = await getBlob('/admin/data-check?format=csv'); await saveFile(b, 'data-check.csv'); } catch (e) { toast(e, 'err'); }
  };
  return (
    <Layout>
      <TopBar title="Data check" back="/admin" />
      <div className="page">
        <p className="small t-muted">Collections and filters use each product's <b>Country</b>, <b>Year</b>, <b>Category</b> (note / coin / set) and <b>Grade</b>.
          Products listed here are left out of a collection, or may be in the wrong one, until their details are fixed in Products. Nothing is changed or guessed here.</p>
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!d.data && !d.error && <Spinner />}
        {d.data && (
          <>
            <div className="grid two four-wide mb">
              <div className="stat"><div><div className="lbl">Published products</div><div className="val">{d.data.total}</div></div></div>
              <div className="stat"><div><div className="lbl">To check</div><div className="val">{d.data.withProblems}</div></div></div>
              {d.data.collections.map((c) => <div key={c.key} className="stat"><div><div className="lbl">{c.name}</div><div className="val">{c.count}</div></div></div>)}
            </div>
            <p className="tiny t-muted">“Historical banknotes” = notes issued in {d.data.historicalUntil} or earlier. “British India” = Country India with a year up to 1947, or Country / Region “British India”.</p>
            <div className="flex gap wrap mb" style={{ alignItems: 'center' }}>
              <Seg value={field} onChange={setField} options={FIELDS.map(([value, label]) => ({ value, label: value && d.data.counts[value] ? `${label} (${d.data.counts[value]})` : label }))} />
              <button type="button" className="btn small secondary" onClick={csv}><Download size={15} /> Download CSV</button>
            </div>
            {!rows.length ? <div className="card pad center"><CheckCircle2 size={36} className="t-green" /><p>Nothing to check here.</p></div> : (
              <div className="list">
                {rows.slice(0, 1000).map((r) => (
                  <div key={`${r.shop}:${r.id}`} className="row" style={{ alignItems: 'flex-start' }}>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="title">{r.name} <span className="t-muted small">· {r.code}{r.seller ? ` · ${r.seller}` : ''}</span></div>
                      <div className="sub">Country: {r.country || '—'} · Year: {r.year || '—'} · Category: {r.category || '—'} · Grade: {r.grade || '—'}</div>
                      <ul className="small t-red dc-probs">{r.problems.map((p, k) => <li key={k}>{p.text}</li>)}</ul>
                      <div className="tiny t-muted">In collections: {r.collections.length ? r.collections.join(', ') : 'none'}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}
