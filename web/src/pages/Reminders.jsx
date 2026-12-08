import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlarmClock, Check, RotateCcw, Trash2, Clock, Repeat, User, Package, MessageCircle } from 'lucide-react';
import { get, post, put, del } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, Fab, PartyPicker, ItemPicker } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useConfirm, useToast, Sheet, Btn, Input, Select, Switch, Chips, useAction } from '../ui';
import { money, dateTime, relTime, toLocalInput } from '../format';
import { scheduleReminders, share } from '../native';

const REPEAT = [{ value: 'none', label: 'Does not repeat' }, { value: 'daily', label: 'Every day' }, { value: 'weekly', label: 'Every week' }, { value: 'monthly', label: 'Every month' }, { value: 'yearly', label: 'Every year' }];

function defaultDue() {
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0);
  return toLocalInput(d);
}

export function ReminderForm({ rem, preset = {}, onClose, onSaved }) {
  const [f, setF] = useState(rem ? {
    title: rem.title, notes: rem.notes || '', dueAt: toLocalInput(rem.due_at), repeat: rem.repeat, amount: rem.amount ?? '', notifyEmail: rem.notify_email,
    party: rem.party_id ? { id: rem.party_id, name: rem.party_name } : null, item: rem.item_id ? { id: rem.item_id, name: rem.item_name } : null
  } : { title: preset.title || '', notes: '', dueAt: defaultDue(), repeat: 'none', amount: preset.amount || '', notifyEmail: true, party: preset.party || null, item: preset.item || null });
  const [pick, setPick] = useState(null);
  const lists = useLoad(() => (pick === 'party' ? get('/parties?active=1') : pick === 'item' ? get('/items?active=1') : Promise.resolve(null)), [pick]);
  const [busy, run] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const quick = (mins, at) => {
    const d = new Date();
    if (at != null) { d.setDate(d.getDate() + at); d.setHours(10, 0, 0, 0); } else d.setMinutes(d.getMinutes() + mins);
    setF({ ...f, dueAt: toLocalInput(d) });
  };
  async function save() {
    const body = { title: f.title, notes: f.notes, dueAt: new Date(f.dueAt).toISOString(), repeat: f.repeat, amount: f.amount === '' ? null : Number(f.amount), notifyEmail: f.notifyEmail, partyId: f.party?.id || null, itemId: f.item?.id || null };
    const r = await run(() => (rem ? put('/reminders/' + rem.id, body) : post('/reminders', body)), 'Reminder saved');
    if (r) onSaved(r);
  }
  return (
    <Sheet title={rem ? 'Edit reminder' : 'New reminder'} onClose={onClose} footer={<>
      <button className="btn secondary" onClick={onClose}>Cancel</button>
      <Btn busy={busy} disabled={!f.title.trim() || !f.dueAt} onClick={save}>Save</Btn>
    </>}>
      <Input label="What to remember *" value={f.title} onChange={set('title')} autoFocus maxLength={150} placeholder="e.g. Collect payment, order stock, pay rent" />
      <Input label="Date & time" type="datetime-local" value={f.dueAt} onChange={set('dueAt')} />
      <div className="flex gap wrap mb">
        <button type="button" className="chip" onClick={() => quick(60)}>In 1 hour</button>
        <button type="button" className="chip" onClick={() => quick(0, 0)}>Today 10 AM</button>
        <button type="button" className="chip" onClick={() => quick(0, 1)}>Tomorrow</button>
        <button type="button" className="chip" onClick={() => quick(0, 7)}>Next week</button>
      </div>
      <Select label="Repeat" value={f.repeat} onChange={set('repeat')} options={REPEAT} />
      <div className="row2">
        <div className="field"><label>Customer / vendor</label>
          <button type="button" className="input" style={{ textAlign: 'left' }} onClick={() => setPick('party')}>{f.party ? f.party.name : <span className="t-muted">None</span>}</button>
          {f.party && <button type="button" className="btn ghost small" onClick={() => setF({ ...f, party: null })}>Remove</button>}
        </div>
        <Input label="Amount (optional)" type="number" inputMode="decimal" min="0" step="0.01" value={f.amount} onChange={set('amount')} />
      </div>
      <div className="field"><label>Item (optional)</label>
        <button type="button" className="input" style={{ textAlign: 'left' }} onClick={() => setPick('item')}>{f.item ? f.item.name : <span className="t-muted">None</span>}</button>
        {f.item && <button type="button" className="btn ghost small" onClick={() => setF({ ...f, item: null })}>Remove</button>}
      </div>
      <Input label="Notes" as="textarea" value={f.notes} onChange={set('notes')} maxLength={1000} />
      <Switch checked={f.notifyEmail} onChange={(v) => setF({ ...f, notifyEmail: v })} label="Also send me an email" hint="The app shows a notification as well." />
      {pick === 'party' && (lists.data ? <PartyPicker parties={lists.data} type="customer" onClose={() => setPick(null)} onPick={(p) => { setPick(null); if (p && p.id) setF({ ...f, party: p }); }} /> : <Sheet title="Loading" onClose={() => setPick(null)}><Spinner /></Sheet>)}
      {pick === 'item' && (lists.data ? <ItemPicker items={lists.data.items || lists.data} onClose={() => setPick(null)} onPick={(i) => { setPick(null); if (i && i.id) setF({ ...f, item: i }); }} /> : <Sheet title="Loading" onClose={() => setPick(null)}><Spinner /></Sheet>)}
    </Sheet>
  );
}

export default function RemindersPage() {
  const nav = useNavigate();
  const { can } = useApp();
  const toast = useToast(); const confirm = useConfirm();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') || 'pending';
  const list = useLoad(() => get('/reminders?status=' + tab), [tab]);
  const [form, setForm] = useState(null);
  const [snooze, setSnooze] = useState(null);

  // Open the form from links such as /reminders?new=1&party=5&amount=100&title=...
  useEffect(() => {
    if (sp.get('new') !== '1') return;
    (async () => {
      const preset = { title: sp.get('title') || '', amount: sp.get('amount') || '' };
      try {
        if (sp.get('party')) { const p = await get('/parties/' + sp.get('party')); preset.party = { id: p.id, name: p.name }; }
        if (sp.get('item')) { const i = await get('/items/' + sp.get('item')); preset.item = { id: i.id, name: i.name }; }
      } catch (e) { /* ignore: open without the link */ }
      setForm({ preset });
      const next = new URLSearchParams(sp); ['new', 'party', 'item', 'amount', 'title'].forEach((k) => next.delete(k));
      setSp(next, { replace: true });
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = () => { list.reload(); get('/reminders?status=pending').then(scheduleReminders).catch(() => {}); };
  const act = async (fn, msg) => { try { await fn(); toast(msg, 'ok'); refresh(); } catch (e) { toast(e, 'err'); } };
  const [repeatAsk, setRepeatAsk] = useState(null);
  function done(r, stopRepeat = false) {
    if (r.repeat !== 'none' && stopRepeat === null) { setRepeatAsk(r); return; }
    setRepeatAsk(null);
    act(() => post(`/reminders/${r.id}/done`, { stopRepeat }), r.repeat !== 'none' && !stopRepeat ? 'Moved to the next date' : 'Done');
  }
  async function remove(r) {
    if (!await confirm({ title: 'Delete reminder?', message: r.title, ok: 'Delete', danger: true })) return;
    act(() => del('/reminders/' + r.id), 'Deleted');
  }
  const rows = list.data || [];
  return (
    <Layout>
      <TopBar title="Reminders" back="/" />
      <div className="page narrow">
        <Chips value={tab} onChange={(v) => setSp({ tab: v }, { replace: true })} options={[{ value: 'pending', label: 'Pending' }, { value: 'today', label: 'Due today' }, { value: 'overdue', label: 'Overdue' }, { value: 'upcoming', label: 'Upcoming' }, { value: 'done', label: 'Done' }]} />
        <ErrorBox error={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Spinner /> : rows.length ? (
          <div className="mt">
            {rows.map((r) => {
              const overdue = !r.done_at && new Date(r.due_at) < new Date();
              return (
                <div key={r.id} className="card pad mb">
                  <div className="flex gap" style={{ alignItems: 'flex-start' }}>
                    <div className={'icon-circle ' + (r.done_at ? 'c-green' : overdue ? 'c-red' : 'c-orange')}>{r.done_at ? <Check size={20} /> : <AlarmClock size={20} />}</div>
                    <div style={{ flex: 1, minWidth: 0 }} onClick={() => can('staff') && setForm({ rem: r })}>
                      <div className="bold" style={{ textDecoration: r.done_at ? 'line-through' : 'none' }}>{r.title}</div>
                      <div className={'small ' + (overdue ? 't-red' : 't-muted')}><Clock size={12} /> {dateTime(r.due_at)} · {relTime(r.due_at)}</div>
                      <div className="small t-muted flex gap wrap" style={{ marginTop: 2 }}>
                        {r.repeat !== 'none' && <span><Repeat size={12} /> {r.repeat}</span>}
                        {r.party_name && <span><User size={12} /> {r.party_name}</span>}
                        {r.item_name && <span><Package size={12} /> {r.item_name}</span>}
                      </div>
                      {r.notes && <div className="small" style={{ whiteSpace: 'pre-line', marginTop: 4 }}>{r.notes}</div>}
                    </div>
                    {r.amount ? <b>{money(r.amount)}</b> : null}
                  </div>
                  {can('staff') && (
                    <div className="flex gap wrap mt">
                      {r.done_at ? (
                        <button className="btn small secondary" onClick={() => act(() => post(`/reminders/${r.id}/reopen`), 'Reopened')}><RotateCcw size={16} />Reopen</button>
                      ) : (
                        <>
                          <button className="btn small green" onClick={() => done(r, null)}><Check size={16} />Done</button>
                          <button className="btn small secondary" onClick={() => setSnooze(r)}><Clock size={16} />Snooze</button>
                        </>
                      )}
                      {r.party_id && r.party_phone && r.amount && !r.done_at && (
                        <button className="btn small wa" onClick={() => share({ target: 'whatsapp', phone: r.party_phone, text: `Namaste ${r.party_name},\nGentle reminder: ${money(r.amount)} is pending. Kindly pay at the earliest.\nThank you!` })}><MessageCircle size={16} />Remind</button>
                      )}
                      {r.party_id && <button className="btn small ghost" onClick={() => nav('/khata/' + r.party_id)}>Open khata</button>}
                      <button className="btn small ghost t-red" style={{ marginLeft: 'auto' }} onClick={() => remove(r)} aria-label="Delete"><Trash2 size={16} /></button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : !list.loading && <Empty icon={AlarmClock} color="c-red" title={tab === 'done' ? 'Nothing done yet' : 'No reminders here'} text="Set reminders for payments to collect, bills to pay, stock to order or anything else. You get a phone notification and an email." action={can('staff') && tab !== 'done' && <button className="btn" onClick={() => setForm({})}>New reminder</button>} />}
      </div>
      {can('staff') && <Fab label="New reminder" onClick={() => setForm({})} />}
      {form && <ReminderForm rem={form.rem} preset={form.preset} onClose={() => setForm(null)} onSaved={() => { setForm(null); refresh(); }} />}
      {repeatAsk && (
        <Sheet title="Mark as done" onClose={() => setRepeatAsk(null)}>
          <p style={{ marginTop: 0 }}>“{repeatAsk.title}” repeats {repeatAsk.repeat}.</p>
          <button className="btn block green" onClick={() => done(repeatAsk, false)}><Repeat size={18} />Done — remind me next time</button>
          <button className="btn block secondary mt" onClick={() => done(repeatAsk, true)}><Check size={18} />Done — stop repeating</button>
        </Sheet>
      )}
      {snooze && (
        <Sheet title="Snooze for" onClose={() => setSnooze(null)}>
          <div className="list">
            {[[15, '15 minutes'], [60, '1 hour'], [180, '3 hours'], [1440, '1 day'], [4320, '3 days'], [10080, '1 week']].map(([m, l]) => (
              <button key={m} className="row" onClick={() => { const r = snooze; setSnooze(null); act(() => post(`/reminders/${r.id}/snooze`, { minutes: m }), 'Snoozed for ' + l); }}>
                <div className="icon-circle c-orange"><Clock size={18} /></div><div className="grow"><div className="title">{l}</div></div>
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </Layout>
  );
}
