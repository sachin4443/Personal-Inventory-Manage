import React, { useMemo, useState } from 'react';
import { Wallet, Trash2, FileSpreadsheet } from 'lucide-react';
import { get, post, put, del } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, TbBtn, Fab } from '../components';
import { ImportSheet } from '../importer';
import { Spinner, Empty, ErrorBox, useLoad, useConfirm, useToast, Sheet, Btn, Input, Select, useAction } from '../ui';
import { money, date, today, monthStart } from '../format';

function ExpenseForm({ exp, cats, onClose, onSaved, onDelete }) {
  const [f, setF] = useState(exp ? { category: exp.category, amount: exp.amount, date: exp.date, mode: exp.mode, note: exp.note } : { category: 'General', amount: '', date: today(), mode: 'cash', note: '' });
  const [busy, run] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title={exp ? 'Edit expense' : 'Add expense'} onClose={onClose} footer={<>
      {onDelete ? <button className="btn danger secondary" onClick={onDelete} aria-label="Delete"><Trash2 size={18} /></button> : <button className="btn secondary" onClick={onClose}>Cancel</button>}
      <Btn busy={busy} disabled={!(Number(f.amount) > 0)} onClick={async () => { const r = await run(() => (exp ? put('/expenses/' + exp.id, f) : post('/expenses', f)), 'Saved'); if (r) onSaved(r); }}>Save</Btn>
    </>}>
      <Input label="Amount *" type="number" inputMode="decimal" min="0" step="0.01" value={f.amount} onChange={set('amount')} autoFocus />
      <Input label="Category" list="exp-cats" value={f.category} onChange={set('category')} maxLength={60} />
      <datalist id="exp-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
      <div className="flex gap wrap mb">{cats.slice(0, 8).map((c) => <button key={c} type="button" className={'chip' + (f.category === c ? ' on' : '')} onClick={() => setF({ ...f, category: c })}>{c}</button>)}</div>
      <div className="row2">
        <Input label="Date" type="date" value={f.date} max={today()} onChange={set('date')} />
        <Select label="Paid by" value={f.mode} onChange={set('mode')} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'bank', label: 'Bank' }, { value: 'card', label: 'Card' }]} />
      </div>
      <Input label="Note" as="textarea" value={f.note} onChange={set('note')} maxLength={500} />
    </Sheet>
  );
}

export default function ExpensesPage() {
  const { can } = useApp();
  const toast = useToast(); const confirm = useConfirm();
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const list = useLoad(() => get(`/expenses?from=${from}&to=${to}`), [from, to]);
  const cats = useLoad(() => get('/expenses/categories'), []);
  const [form, setForm] = useState(null);
  const [imp, setImp] = useState(false);
  const total = useMemo(() => (list.data || []).reduce((s, e) => s + e.amount, 0), [list.data]);
  const byCat = useMemo(() => {
    const m = {};
    for (const e of list.data || []) m[e.category] = (m[e.category] || 0) + e.amount;
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [list.data]);
  async function remove(e) {
    if (!await confirm({ title: 'Delete expense?', message: `${e.category} · ${money(e.amount)}`, ok: 'Delete', danger: true })) return;
    try { await del('/expenses/' + e.id); setForm(null); list.reload(); toast('Deleted', 'ok'); } catch (err) { toast(err, 'err'); }
  }
  return (
    <Layout>
      <TopBar title="Expenses" back="/more" right={can('staff') && <TbBtn icon={FileSpreadsheet} label="Import from Excel" onClick={() => setImp(true)} />} />
      <div className="page narrow">
        <div className="row2">
          <Input label="From" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          <Input label="To" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="card pad">
          <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}><span className="t-muted small">Total spent</span><b style={{ fontSize: 22 }} className="t-red">{money(total)}</b></div>
          {byCat.length > 0 && <div className="mt">{byCat.slice(0, 6).map(([c, v]) => (
            <div key={c} className="small" style={{ marginTop: 6 }}>
              <div className="flex" style={{ justifyContent: 'space-between' }}><span>{c}</span><b>{money(v)}</b></div>
              <div style={{ height: 6, borderRadius: 4, background: 'var(--border)', overflow: 'hidden' }}><div style={{ width: `${(v / total) * 100}%`, height: '100%', background: 'var(--accent)' }} /></div>
            </div>
          ))}</div>}
        </div>
        <ErrorBox error={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Spinner /> : (list.data || []).length ? (
          <div className="list mt">
            {list.data.map((e) => (
              <button key={e.id} className="row" onClick={() => can('manager') && setForm(e)}>
                <div className="icon-circle c-orange"><Wallet size={20} /></div>
                <div className="grow"><div className="title">{e.category}</div><div className="sub">{date(e.date)} · {e.mode}{e.note ? ' · ' + e.note : ''}</div></div>
                <div className="end amt">{money(e.amount)}</div>
              </button>
            ))}
          </div>
        ) : !list.loading && <Empty icon={Wallet} color="c-orange" title="No expenses in this period" text="Track rent, salary, transport and other costs. They are subtracted in the profit report." action={can('staff') && <button className="btn" onClick={() => setForm({})}>Add expense</button>} />}
      </div>
      {can('staff') && <Fab label="Add expense" onClick={() => setForm({})} />}
      {imp && <ImportSheet kind="expenses" onClose={() => setImp(false)} onDone={() => list.reload()} />}
      {form && (
        <ExpenseForm exp={form.id ? form : null} cats={cats.data || ['General']} onClose={() => setForm(null)} onSaved={() => { setForm(null); list.reload(); cats.reload(); }}
          onDelete={form.id && can('manager') ? () => remove(form) : null} />
      )}
    </Layout>
  );
}
