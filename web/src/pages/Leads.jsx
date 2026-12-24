import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Sparkles, Mail, MessageCircle, Users, Send, CalendarClock, MessagesSquare } from 'lucide-react';
import { get, post, put } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, Fab, PartyPicker } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useToast, Sheet, Btn, Input, Seg, Select, useAction } from '../ui';
import { money, date, dateTime } from '../format';

export const STAGES = [{ value: 'new', label: 'New' }, { value: 'contacted', label: 'Contacted' }, { value: 'negotiating', label: 'Talking' }, { value: 'won', label: 'Won' }, { value: 'lost', label: 'Lost' }];
const SOURCE = { wishlist: 'Wishlist', new_stock: 'New stock match', win_back: 'Win back', enquiry: 'Enquiry', chat: 'Shop chat', manual: 'Added by hand' };
const scoreColor = (s) => (s >= 70 ? 'green' : s >= 45 ? 'orange' : 'gray');

export function LeadsPage() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { can } = useApp();
  const tab = sp.get('tab') === 'segments' ? 'segments' : 'leads';
  const stage = STAGES.some((s) => s.value === sp.get('stage')) ? sp.get('stage') : 'new';
  const d = useLoad(() => (tab === 'leads' ? get('/parties/crm/leads?stage=' + stage) : Promise.resolve(null)), [tab, stage]);
  const seg = useLoad(() => (tab === 'segments' ? get('/parties/crm/segments') : Promise.resolve(null)), [tab]);
  const [segKey, setSegKey] = useState(null);
  const members = useLoad(() => (segKey ? get('/parties/crm/segments/' + segKey) : Promise.resolve(null)), [segKey]);
  const [adding, setAdding] = useState(false);
  const [busy, run] = useAction();
  return (
    <Layout>
      <TopBar title="Leads" back="/khata" right={<button className="btn secondary" style={{ minHeight: 40 }} onClick={() => nav('/khata/chat')}><MessagesSquare size={16} />Shop chat</button>} />
      <div className="page narrow">
        <Seg value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} options={[{ value: 'leads', label: 'Leads' }, { value: 'segments', label: 'Customer groups' }]} />
        {tab === 'leads' ? (
          <>
            <div className="card pad mt">
              <div className="small t-muted">Leads come only from your own data: wishlists in your shop, what customers bought before, and enquiries. Each has a reason and a draft message. <b>Nothing is sent by itself</b>: you press Send, and only to people who agreed to messages.</div>
              {can('manager') && <Btn className="block mt" busy={busy} onClick={async () => { const r = await run(() => post('/parties/crm/leads/generate', {})); if (r) { toast(`${r.made} new lead(s)`, 'ok'); d.reload(); } }}><Sparkles size={16} />Find new leads</Btn>}
            </div>
            <div className="mt"><Seg value={stage} onChange={(s) => setSp({ stage: s }, { replace: true })} options={STAGES.map((s) => ({ ...s, label: s.label + (d.data?.counts?.[s.value] ? ` (${d.data.counts[s.value]})` : '') }))} /></div>
            <ErrorBox error={d.error} onRetry={d.reload} />
            {!d.data ? <Spinner /> : !d.data.list.length ? <Empty title="No leads here" /> : (
              <div className="list mt">{d.data.list.map((l) => (
                <button key={l.id} className="row" onClick={() => nav('/khata/leads/' + l.id)}>
                  <span className={'pill ' + scoreColor(l.score)} title="Score">{l.score}</span>
                  <div style={{ flex: 1, textAlign: 'left' }}><div className="bold">{l.name}</div><div className="small t-muted">{SOURCE[l.source]}{l.item_name ? ` · ${l.item_name}` : ''}{l.next_action_at ? ` · follow up ${date(l.next_action_at)}` : ''}</div></div>
                  {l.value ? <b className="small">{money(l.value)}</b> : null}
                </button>))}</div>
            )}
          </>
        ) : (
          <>
            <ErrorBox error={seg.error} onRetry={seg.reload} />
            {!seg.data ? <Spinner /> : <div className="list mt">{seg.data.map((s) => (
              <button key={s.key} className="row" onClick={() => setSegKey(s.key)}><Users size={18} /><span style={{ flex: 1, textAlign: 'left' }}>{s.label}</span><b>{s.count}</b></button>))}</div>}
          </>
        )}
      </div>
      {tab === 'leads' && can('staff') && <Fab label="Add lead" onClick={() => setAdding(true)} />}
      {adding && <AddLead onClose={() => setAdding(false)} onDone={(l) => { setAdding(false); nav('/khata/leads/' + l.id); }} />}
      {segKey && (
        <Sheet title={seg.data?.find((s) => s.key === segKey)?.label || 'Customers'} onClose={() => setSegKey(null)}>
          {!members.data ? <Spinner /> : !members.data.length ? <Empty title="Nobody yet" /> : members.data.map((m) => (
            <button key={m.id} className="row" onClick={() => nav('/khata/' + m.id)}><span style={{ flex: 1, textAlign: 'left' }}>{m.name}<div className="tiny t-muted">{m.last_bought ? `last bought ${date(m.last_bought)}` : 'no purchase yet'}{m.consent !== 'none' ? ` · agreed: ${m.consent}` : ''}</div></span><b className="small">{money(m.spent)}</b></button>))}
        </Sheet>)}
    </Layout>
  );
}

function AddLead({ onClose, onDone }) {
  const toast = useToast();
  const parties = useLoad(() => get('/parties?active=1'), []);
  const [party, setParty] = useState(null);
  const [pick, setPick] = useState(false);
  const [f, setF] = useState({ name: '', phone: '', reason: '', value: '', source: 'manual' });
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title="Add a lead" onClose={onClose} footer={<Btn className="block" busy={busy} disabled={!f.reason.trim() || (!party && !f.name.trim())} onClick={async () => {
      setBusy(true);
      try { onDone(await post('/parties/crm/leads', { partyId: party?.id, name: f.name, phone: f.phone, reason: f.reason, value: f.value, source: f.source })); } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
    }}>Add lead</Btn>}>
      <button className="btn secondary block" onClick={() => setPick(true)}>{party ? party.name : 'Choose a customer (or type below)'}</button>
      {!party && <div className="row2"><Input label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><Input label="Mobile" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>}
      <Select label="Where it came from" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} options={[{ value: 'manual', label: 'Met / called' }, { value: 'enquiry', label: 'Enquiry' }]} />
      <Input label="Why this is a lead" as="textarea" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Asked for George V rupees at the coin fair" />
      <Input label="Possible value (₹)" type="number" inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} />
      {pick && <PartyPicker parties={(parties.data || []).filter((p) => p.type !== 'vendor')} type="customer" onClose={() => setPick(false)} onPick={(p) => { if (p.id) setParty(p); else setF({ ...f, name: p.newName || '' }); setPick(false); }} />}
    </Sheet>
  );
}

export function LeadDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const d = useLoad(() => get('/parties/crm/leads/' + id), [id]);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState({ kind: 'note', channel: 'whatsapp', text: '' });
  const [lost, setLost] = useState(null);
  const [follow, setFollow] = useState('');
  const [busy, run] = useAction();
  const x = d.data;
  useEffect(() => { if (x) setDraft(x.draft || ''); }, [x?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (body, msg) => { const r = await run(() => put('/parties/crm/leads/' + id, body), msg); if (r) d.setData(r); return r; };
  async function send(via) {
    const r = await run(() => post(`/parties/crm/leads/${id}/send`, { via, message: draft }), via === 'email' ? 'Email sent' : null);
    if (!r) return;
    if (r.url) window.open(r.url, '_blank', 'noopener');
    d.reload();
  }
  return (
    <Layout>
      <TopBar title={x ? x.name : 'Lead'} back="/khata/leads" />
      <div className="page narrow">
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!x ? <Spinner /> : (
          <>
            <div className="card pad">
              <div className="flex gap"><span className={'pill ' + scoreColor(x.score)}>Score {x.score}</span><span className="pill">{SOURCE[x.source]}</span><span style={{ flex: 1 }} />{x.party_id && <button className="linkish" onClick={() => nav('/khata/' + x.party_id)}>Customer page</button>}</div>
              <div className="muted-box mt small">{x.reason}</div>
              <div className="small mt">{x.phone || 'no mobile'} · {x.email || 'no email'}{x.item_name ? ` · ${x.item_name}` : ''}</div>
              <div className={'small mt ' + (x.consent.email || x.consent.whatsapp ? 't-green' : 't-red')}>
                {x.consent.email || x.consent.whatsapp ? `Agreed to messages by ${[x.consent.email && 'email', x.consent.whatsapp && 'WhatsApp'].filter(Boolean).join(' and ')} (${x.consent.from}).` : 'Has not agreed to messages. You can still call them; record consent on the customer page if they agree.'}
              </div>
              <div className="mt"><Seg value={x.stage} onChange={(s) => (s === 'lost' ? setLost('') : save({ stage: s }, 'Stage changed'))} options={STAGES} /></div>
              {x.stage === 'lost' && x.lost_reason && <div className="small t-muted mt">Lost: {x.lost_reason}</div>}
            </div>
            <div className="card pad mt">
              <Input label="Message (edit before sending)" as="textarea" rows={5} value={draft} onChange={(e) => setDraft(e.target.value)} />
              <div className="grid two">
                <Btn busy={busy} disabled={!x.consent.whatsapp || !x.phone} className="wa" onClick={() => send('whatsapp')}><MessageCircle size={16} />Open in WhatsApp</Btn>
                <Btn busy={busy} disabled={!x.consent.email || !x.email} className="secondary" onClick={() => send('email')}><Mail size={16} />Send email</Btn>
              </div>
              <p className="tiny t-muted">WhatsApp opens on your phone with the message ready; you press send there.</p>
            </div>
            <div className="card pad mt">
              <div className="row2">
                <Input label="Follow up on" type="datetime-local" value={follow} onChange={(e) => setFollow(e.target.value)} />
                <Btn busy={busy} className="secondary" disabled={!follow} onClick={async () => { if (await save({ nextActionAt: new Date(follow).toISOString() }, 'Added to Reminders')) setFollow(''); }}><CalendarClock size={16} />Set</Btn>
              </div>
              {x.next_action_at && <div className="small t-muted">Next follow-up: {dateTime(x.next_action_at)}</div>}
            </div>
            <div className="section-title"><h2>Thread</h2></div>
            <div className="card pad">
              {x.events.map((e) => (
                <div key={e.id} className="small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                  <div className="tiny t-muted">{dateTime(e.at)} · {e.kind === 'sent' ? `sent by ${e.channel}` : e.kind === 'reply' ? `reply on ${e.channel}` : e.kind}{e.by ? ` · ${e.by}` : ''}</div>
                  <div style={{ whiteSpace: 'pre-line' }}>{e.text}</div>
                </div>))}
              <div className="row2 mt">
                <Select label="Add" value={note.kind} onChange={(e) => setNote({ ...note, kind: e.target.value })} options={[{ value: 'note', label: 'Note' }, { value: 'reply', label: 'Their reply' }]} />
                {note.kind === 'reply' && <Select label="On" value={note.channel} onChange={(e) => setNote({ ...note, channel: e.target.value })} options={[{ value: 'whatsapp', label: 'WhatsApp' }, { value: 'phone', label: 'Phone' }, { value: 'email', label: 'Email' }, { value: 'app', label: 'App' }]} />}
              </div>
              <Input label={note.kind === 'reply' ? 'What they said' : 'Note'} as="textarea" value={note.text} onChange={(e) => setNote({ ...note, text: e.target.value })} />
              <Btn busy={busy} disabled={!note.text.trim()} onClick={async () => { const r = await run(() => post(`/parties/crm/leads/${id}/events`, note)); if (r) { d.setData(r); setNote({ ...note, text: '' }); } }}><Send size={16} />Add to thread</Btn>
            </div>
          </>
        )}
      </div>
      {lost !== null && (
        <Sheet title="Why was it lost?" onClose={() => setLost(null)} footer={<Btn className="block" busy={busy} disabled={!lost.trim()} onClick={async () => { if (await save({ stage: 'lost', lostReason: lost }, 'Marked lost')) setLost(null); }}>Mark lost</Btn>}>
          <Input label="Reason" value={lost} onChange={(e) => setLost(e.target.value)} placeholder="e.g. Price too high, bought elsewhere" />
        </Sheet>)}
    </Layout>
  );
}

/** On a customer's page: record what they agreed to, and how. */
export function ConsentCard({ party, onChange }) {
  const toast = useToast();
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const label = { none: 'No messages', email: 'Email only', whatsapp: 'WhatsApp only', both: 'Email and WhatsApp' };
  return (
    <div className="card pad mt small">
      <div className="flex gap"><span style={{ flex: 1 }}><b>Messages:</b> {label[party.consent || 'none']}{party.consent_note ? ` · ${party.consent_note}` : ''}</span><button className="linkish" onClick={() => setF({ consent: party.consent || 'none', note: '' })}>Change</button></div>
      {f && (
        <Sheet title="What did they agree to?" onClose={() => setF(null)} footer={<Btn className="block" busy={busy} onClick={async () => {
          setBusy(true);
          try { await put('/parties/crm/consent/' + party.id, f); toast('Saved', 'ok'); setF(null); onChange(); } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
        }}>Save</Btn>}>
          <Select label="May we send them offers and news?" value={f.consent} onChange={(e) => setF({ ...f, consent: e.target.value })} options={Object.entries(label).map(([value, l]) => ({ value, label: l }))} />
          {f.consent !== 'none' && <Input label="How and when they agreed" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Said yes on the phone, 24 Dec" />}
          <p className="tiny t-muted">Only record what the customer actually said. You can change it any time they ask.</p>
        </Sheet>)}
    </div>
  );
}



/* ---------------- shop chat inbox (staff) ---------------- */
const CHAT_TABS = [{ value: 'waiting', label: 'Needs reply' }, { value: 'staff', label: 'With team' }, { value: 'bot', label: 'Assistant' }, { value: 'closed', label: 'Closed' }];
export function ChatInbox() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const tab = CHAT_TABS.some((x) => x.value === sp.get('s')) ? sp.get('s') : 'waiting';
  const d = useLoad(() => get('/parties/chat?status=' + tab), [tab]);
  return (
    <Layout>
      <TopBar title="Shop chat" back="/khata/leads" />
      <div className="page narrow">
        <Seg value={tab} onChange={(s) => setSp({ s }, { replace: true })} options={CHAT_TABS.map((x) => ({ ...x, label: x.label + (d.data?.counts?.[x.value] ? ` (${d.data.counts[x.value]})` : '') }))} />
        <p className="tiny t-muted mt">The assistant answers from your products, your delivery, payment and returns rules, and each signed-in customer's own orders. Anything else comes here.</p>
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!d.data ? <Spinner /> : !d.data.list.length ? <Empty title="No chats here" /> : (
          <div className="list mt">{d.data.list.map((t) => (
            <button key={t.id} className="row" onClick={() => nav('/khata/chat/' + t.id)}>
              <div style={{ flex: 1, textAlign: 'left', minWidth: 0 }}><div className="bold">{t.account_name || t.name || 'Shop visitor'}{t.unread && <span className="pill orange" style={{ marginLeft: 6 }}>new</span>}</div>
                <div className="small t-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.last_text}</div></div>
              <span className="tiny t-muted">{dateTime(t.updated_at)}</span>
            </button>))}</div>
        )}
      </div>
    </Layout>
  );
}

export function ChatThread() {
  const { id } = useParams();
  const nav = useNavigate();
  const d = useLoad(() => get('/parties/chat/' + id), [id]);
  const [text, setText] = useState('');
  const [busy, run] = useAction();
  const x = d.data;
  return (
    <Layout>
      <TopBar title={x ? x.name || 'Shop visitor' : 'Chat'} back="/khata/chat" />
      <div className="page narrow">
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!x ? <Spinner /> : (
          <>
            <div className="card pad small">
              <div>{x.contact || 'No contact left'}{x.hasAccount ? ' · has an account' : ' · no account'}</div>
              {x.leadId && <button className="linkish" onClick={() => nav('/khata/leads/' + x.leadId)}>Open the lead</button>}
              {!x.hasAccount && !String(x.contact || '').includes('@') && <div className="tiny t-muted">Without an account or email, they see your reply only if they open the shop chat again on the same phone.</div>}
            </div>
            <div className="card pad mt" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {x.messages.map((m) => (
                <div key={m.id} className={'chat-msg ' + (m.sender === 'customer' ? '' : 'customer')} style={{ alignSelf: m.sender === 'customer' ? 'flex-start' : 'flex-end' }}>
                  <div className="tiny" style={{ opacity: 0.75 }}>{m.sender === 'customer' ? 'Customer' : m.sender === 'bot' ? 'Assistant' : 'Team'} · {dateTime(m.at)}</div>
                  <div style={{ whiteSpace: 'pre-line' }}>{m.text}</div>
                  {(m.links || []).map((l) => <div key={l.href + l.label} className="tiny">{l.label}</div>)}
                </div>))}
            </div>
            {x.status !== 'closed' && (
              <div className="card pad mt">
                <Input label="Your reply" as="textarea" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
                <Btn className="block" busy={busy} disabled={!text.trim()} onClick={async () => { if (await run(() => post(`/parties/chat/${id}/reply`, { text }), 'Sent')) { setText(''); d.reload(); } }}><Send size={16} />Send reply</Btn>
                <div className="grid two mt">
                  <Btn className="secondary" busy={busy} onClick={async () => { if (await run(() => post(`/parties/chat/${id}/status`, { status: 'bot' }), 'Assistant is back')) d.reload(); }}>Hand back to assistant</Btn>
                  <Btn className="secondary" busy={busy} onClick={async () => { if (await run(() => post(`/parties/chat/${id}/status`, { status: 'closed' }), 'Closed')) d.reload(); }}>Close chat</Btn>
                </div>
              </div>)}
          </>
        )}
      </div>
    </Layout>
  );
}
