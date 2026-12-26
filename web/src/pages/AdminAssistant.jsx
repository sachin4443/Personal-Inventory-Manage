/* Admin → Assistant: what the "369NUMIS — Ask anything" assistant knows and what it could not answer.
   - Questions to answer: what shoppers asked that it was unsure about, out of scope, a valuation / authenticity ask or
     private data. "Add an answer" turns one into a knowledge-base entry; "Dismiss" hides it.
   - Your answers: the admin's own answers in English, Hindi and Hinglish. They are read before the built-in guide.
   - Built-in guide: the general collector answers that ship with the app (read-only; add your own to replace one).
   - Settings: use the AI service (when one is set up in Admin → AI) or only the built-in answers; WhatsApp support number.
   - Try it: ask a question as a visitor would (nothing is logged). */
import React, { useState } from 'react';
import { PH } from '../lib/placeholders';
import { Bot, Plus, Pencil, Trash2, Inbox, BookOpen, MessageCircleQuestion, Settings2, Send, XCircle, RotateCcw } from 'lucide-react';
import { get, post, put, del } from '../api';
import { Btn, Input, Sheet, Seg, ErrorBox, useLoad, useToast, Empty, SkelList, Switch } from '../ui';
import { Layout, TopBar } from '../components';
import { t as tx, dateIn } from '../lib/i18n';

const REASON = { no_match: 'Did not know', low_confidence: 'Not sure', out_of_scope: 'Off topic', valuation: 'Valuation ask', authenticity: 'Genuine or fake?', private: 'Private data ask', ai_failed: 'AI failed' };
const LANG = { en: 'English', hi: 'हिन्दी', hl: 'Hinglish' };
const blank = { topic: 'store', question: '', keywords: '', en: '', hi: '', hl: '', link: '', active: true };

export default function AdminAssistant() {
  const [tab, setTab] = useState('questions');
  const [status, setStatus] = useState('open');
  const [edit, setEdit] = useState(null); // { ...entry, fromUnanswered }
  const toast = useToast();
  const head = useLoad(() => get('/admin/assistant'), []);
  const qs = useLoad(() => (tab === 'questions' ? get(`/admin/assistant/unanswered?status=${status}`) : Promise.resolve(null)), [tab, status]);
  const kb = useLoad(() => (tab === 'answers' ? get('/admin/assistant/kb') : Promise.resolve(null)), [tab]);
  const builtin = useLoad(() => (tab === 'guide' ? get('/admin/assistant/builtin') : Promise.resolve(null)), [tab]);
  const h = head.data;

  async function act(path, msg) {
    try { await post(path); toast(tx(msg), 'ok'); qs.reload(); head.reload(); } catch (e) { toast(e, 'err'); }
  }
  async function remove(e) {
    if (!window.confirm(tx('Delete this answer?'))) return;
    try { await del(`/admin/assistant/kb/${e.id}`); toast(tx('Deleted'), 'ok'); kb.reload(); } catch (er) { toast(er, 'err'); }
  }
  return (
    <Layout>
      <TopBar title={tx('Assistant')} back="/admin" />
      <div className="page">
        <div className="stat-tiles">
          <div className="card pad"><div className="small t-muted">{tx('Questions to answer')}</div><b className="big">{h ? h.unanswered.open : '–'}</b></div>
          <div className="card pad"><div className="small t-muted">{tx('AI service')}</div><b className="big">{!h ? '–' : !h.settings.ai ? tx('Off') : h.aiReady ? tx('On') : tx('Not set up')}</b></div>
          <div className="card pad"><div className="small t-muted">{tx('WhatsApp support')}</div><b className="big" style={{ fontSize: 18 }}>{h ? '+' + h.supportWhatsapp : '–'}</b></div>
        </div>
        <ErrorBox error={head.error} onRetry={head.reload} />
        <div className="flex gap mt" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
          <Seg value={tab} onChange={setTab} options={[
            { value: 'questions', label: tx('Questions') }, { value: 'answers', label: tx('Your answers') }, { value: 'guide', label: tx('Built-in guide') },
            { value: 'settings', label: tx('Settings') }, { value: 'try', label: tx('Try it') }]} />
          {tab === 'answers' && <Btn className="small" onClick={() => setEdit({ ...blank })}><Plus size={16} />{tx('Add an answer')}</Btn>}
        </div>

        {tab === 'questions' && (
          <>
            <div className="mt"><Seg value={status} onChange={setStatus} options={[{ value: 'open', label: tx('Open') }, { value: 'answered', label: tx('Answered') }, { value: 'dismissed', label: tx('Dismissed') }, { value: 'all', label: tx('All') }]} /></div>
            <ErrorBox error={qs.error} onRetry={qs.reload} />
            {!qs.data ? <SkelList n={4} /> : !qs.data.length ? (
              <Empty icon={Inbox} title={tx('Nothing waiting')} text={tx('Questions the assistant could not answer well will appear here, so you can add an answer once and it is used from then on.')} />
            ) : (
              <div className="table-wrap mt">
                <table className="table">
                  <thead><tr><th>{tx('When')}</th><th>{tx('Question')}</th><th>{tx('Why')}</th><th>{tx('Language')}</th><th /></tr></thead>
                  <tbody>
                    {qs.data.map((u) => (
                      <tr key={u.id}>
                        <td className="nowrap small">{dateIn(u.at)}</td>
                        <td>{u.question}{u.shop ? <div className="tiny t-muted">{u.shop}</div> : null}</td>
                        <td className="nowrap small"><span className={'badge ' + (['valuation', 'authenticity', 'private'].includes(u.reason) ? 'blue' : 'orange')}>{tx(REASON[u.reason] || u.reason)}</span></td>
                        <td className="small">{LANG[u.lang] || u.lang}</td>
                        <td className="nowrap">
                          {u.status === 'open' ? (
                            <div className="flex gap">
                              <Btn className="small" onClick={() => setEdit({ ...blank, question: u.question, keywords: u.question, fromUnanswered: u.id, [u.lang === 'hi' ? 'hi' : u.lang === 'hl' ? 'hl' : 'en']: '' })}><Plus size={14} />{tx('Add an answer')}</Btn>
                              <Btn className="small" variant="secondary" onClick={() => act(`/admin/assistant/unanswered/${u.id}/dismiss`, 'Dismissed')} aria-label={tx('Dismiss')}><XCircle size={14} />{tx('Dismiss')}</Btn>
                            </div>
                          ) : (
                            <Btn className="small" variant="secondary" onClick={() => act(`/admin/assistant/unanswered/${u.id}/reopen`, 'Reopened')}><RotateCcw size={14} />{tx('Reopen')}</Btn>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="tiny t-muted mt">{tx('Only the question text is kept – no name, IP address or device details. Valuation, genuine-or-fake and private-data asks are always handed to the team or WhatsApp; they are listed so you can see what people need.')}</p>
          </>
        )}

        {tab === 'answers' && (
          <>
            <ErrorBox error={kb.error} onRetry={kb.reload} />
            {!kb.data ? <SkelList n={4} /> : !kb.data.length ? (
              <Empty icon={MessageCircleQuestion} title={tx('No answers of your own yet')} text={tx('Add answers about your shop (buying from collectors, shipping abroad, meeting in person…). They are read before the built-in guide, in the shopper\'s language.')} action={<Btn onClick={() => setEdit({ ...blank })}><Plus size={16} />{tx('Add an answer')}</Btn>} />
            ) : (
              <div className="table-wrap mt">
                <table className="table">
                  <thead><tr><th>{tx('Question')}</th><th>{tx('Topic')}</th><th>{tx('Languages')}</th><th>{tx('Status')}</th><th /></tr></thead>
                  <tbody>
                    {kb.data.map((e) => (
                      <tr key={e.id}>
                        <td><b>{e.question}</b><div className="tiny t-muted">{e.en.slice(0, 110)}{e.en.length > 110 ? '…' : ''}</div></td>
                        <td className="small">{e.topic === 'store' ? tx('Store') : tx('Collecting')}</td>
                        <td className="small">{['en', 'hi', 'hl'].filter((l) => e[l]).map((l) => LANG[l]).join(', ')}</td>
                        <td><span className={'badge ' + (e.active ? 'green' : '')}>{e.active ? tx('On') : tx('Off')}</span></td>
                        <td className="nowrap"><div className="flex gap">
                          <button type="button" className="icon-btn" onClick={() => setEdit(e)} aria-label={tx('Edit') + ': ' + e.question}><Pencil size={16} /></button>
                          <button type="button" className="icon-btn" onClick={() => remove(e)} aria-label={tx('Delete') + ': ' + e.question}><Trash2 size={16} /></button>
                        </div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {tab === 'guide' && (
          <>
            <p className="small t-muted mt">{tx('General collector answers that come with the app. They never give a price or say a piece is genuine. To change one, add your own answer with the same question – yours is used instead.')}</p>
            {!builtin.data ? <SkelList n={6} /> : (
              <div className="mt" style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))' }}>
                {builtin.data.map((e) => (
                  <details key={e.id} className="card pad">
                    <summary style={{ display: 'flex', gap: 8, alignItems: 'baseline', cursor: 'pointer', minHeight: 44 }}><BookOpen size={14} aria-hidden style={{ flex: 'none', alignSelf: 'center' }} /><span><b>{e.question}</b> <span className="tiny t-muted">· {e.topic === 'store' ? tx('Store') : tx('Collecting')}</span></span></summary>
                    <p className="small">{e.en}</p>
                    <p className="small" lang="hi">{e.hi}</p>
                    <p className="small">{e.hl}</p>
                    <div className="tiny t-muted">{tx('Words that point to it')}: {e.keywords}</div>
                    <Btn className="small mt" variant="secondary" onClick={() => setEdit({ ...blank, topic: e.topic, question: e.question, keywords: e.keywords, en: e.en, hi: e.hi, hl: e.hl, link: e.link })}><Pencil size={14} />{tx('Use as a starting point')}</Btn>
                  </details>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'settings' && h && <AssistantSettings h={h} onSaved={head.reload} />}
        {tab === 'try' && <TryIt />}
      </div>
      {edit && <KbEditor entry={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); kb.reload(); qs.reload(); head.reload(); }} />}
    </Layout>
  );
}

function AssistantSettings({ h, onSaved }) {
  const toast = useToast();
  const [ai, setAi] = useState(h.settings.ai);
  const [wa, setWa] = useState(h.settings.whatsapp || '');
  const [lib, setLib] = useState(h.library || { enabled: true, public: false, chat: true, books: [] });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await put('/admin/assistant/settings', { ai, whatsapp: wa, library: { enabled: lib.enabled, public: lib.public, chat: lib.chat } }); toast(tx('Saved'), 'ok'); onSaved(); } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
  }
  return (
    <div className="card pad mt" style={{ maxWidth: 640 }}>
      <h3><Settings2 size={18} aria-hidden /> {tx('Settings')}</h3>
      <Switch checked={ai} onChange={setAi} label={tx('Use the AI service to word answers')} hint={h.aiReady ? tx('Answers still come only from your products, policies and the guide; every price, product and contact in an AI reply is checked before it is shown. Off: only the built-in answers.') : tx('No AI service is set up yet (Admin → AI). Until then the built-in answers are used.')} />
      <Input className="mt" label={tx('WhatsApp support number')} hint={tx('Shown on "WhatsApp us" when the assistant hands over. Empty: the footer\'s WhatsApp or phone number.') + ` (+${h.supportWhatsapp})`} value={wa} onChange={(e) => setWa(e.target.value)} inputMode="tel" maxLength={16} placeholder={PH.whatsapp()} />
      <h4 className="mt2">{tx('Price guides (Reference Library)')}</h4>
      <p className="small t-muted">{(lib.books || []).map((b) => `${b.title} (${b.pages} ${tx('pages')})`).join(' · ') || tx('No books found on the server.')}</p>
      <Switch checked={lib.enabled} onChange={(x) => setLib({ ...lib, enabled: x })} label={tx('Show the price guides')} hint={tx('Users read them at /library: search, contents, zoom.')} />
      <Switch checked={lib.public} onChange={(x) => setLib({ ...lib, public: x })} label={tx('Let everyone read them, without signing in')} hint={tx('Off: only signed-in users. Search engines never index the pages.')} />
      <Switch checked={lib.chat} onChange={(x) => setLib({ ...lib, chat: x })} label={tx('The assistant uses them for price questions')} hint={tx('It quotes the guide\'s estimate with the book and page, and links to the page.')} />
      <Btn className="mt" busy={busy} onClick={save}>{tx('Save')}</Btn>
    </div>
  );
}

function TryIt() {
  const [q, setQ] = useState('');
  const [lang, setLang] = useState('en');
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function go(e) {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy(true);
    try { setR(await post('/admin/assistant/try', { text: q, lang })); } catch (er) { toast(er, 'err'); } finally { setBusy(false); }
  }
  return (
    <div className="card pad mt" style={{ maxWidth: 720 }}>
      <form className="flex gap" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }} onSubmit={go}>
        <div style={{ flex: '1 1 260px' }}><Input label={tx('Ask as a visitor would')} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('e.g. British India notes under ₹1000')} maxLength={1000} /></div>
        <Seg value={lang} onChange={setLang} options={Object.entries(LANG).map(([value, label]) => ({ value, label }))} />
        <Btn busy={busy}><Send size={16} />{tx('Ask')}</Btn>
      </form>
      {r && (
        <div className="muted-box mt">
          <div className="tiny t-muted"><Bot size={13} aria-hidden /> {r.source} · {r.intent}{r.provider ? ` · ${r.provider}` : ''}{r.cached ? ' · cached' : ''} · {tx('confidence')} {Math.round((r.confidence || 0) * 100)}%{r.unanswered ? ` · ${tx('would be logged')}: ${tx(REASON[r.unanswered] || r.unanswered)}` : ''}</div>
          <p style={{ whiteSpace: 'pre-line' }}>{r.text}</p>
          {r.cards.length > 0 && <ul className="small">{r.cards.map((c) => <li key={c.id}>{c.name} – ₹{c.price.toLocaleString('en-IN')} ({c.state})</li>)}</ul>}
          {r.links.length > 0 && <div className="tiny">{r.links.map((l) => l.label).join(' · ')}</div>}
        </div>
      )}
      <p className="tiny t-muted mt">{tx('Nothing you try here is logged. It searches every shop, as the home page chat does.')}</p>
    </div>
  );
}

function KbEditor({ entry, onClose, onSaved }) {
  const toast = useToast();
  const [e, setE] = useState({ ...blank, ...entry });
  const [busy, setBusy] = useState(false);
  const set = (k) => (ev) => setE({ ...e, [k]: ev && ev.target ? ev.target.value : ev });
  async function save() {
    setBusy(true);
    try {
      const body = { topic: e.topic, question: e.question, keywords: e.keywords, en: e.en, hi: e.hi, hl: e.hl, link: e.link, active: e.active, fromUnanswered: e.fromUnanswered };
      if (e.id) await put(`/admin/assistant/kb/${e.id}`, body); else await post('/admin/assistant/kb', body);
      toast(tx('Saved – the assistant uses it from now on'), 'ok'); onSaved();
    } catch (er) { toast(er, 'err'); } finally { setBusy(false); }
  }
  return (
    <Sheet title={e.id ? tx('Edit answer') : tx('Add an answer')} onClose={onClose} wide footer={<Btn className="grow" busy={busy} onClick={save} disabled={!e.question.trim() || !e.en.trim()}>{tx('Save')}</Btn>}>
      <Seg value={e.topic} onChange={set('topic')} options={[{ value: 'store', label: tx('About the store') }, { value: 'learn', label: tx('About collecting') }]} />
      <Input className="mt" label={tx('Question')} value={e.question} onChange={set('question')} maxLength={200} required />
      <Input className="mt" as="textarea" rows={2} label={tx('Words that point to it')} hint={tx('Comma separated, in any language people use: e.g. buy old coins, sell my collection, kharidte ho')} value={e.keywords} onChange={set('keywords')} maxLength={600} />
      <Input className="mt" as="textarea" rows={3} label={tx('Answer (English)')} value={e.en} onChange={set('en')} maxLength={1500} required />
      <Input className="mt" as="textarea" rows={3} label={tx('Answer (Hindi)')} value={e.hi} onChange={set('hi')} maxLength={1500} lang="hi" hint={tx('Optional. Without it, Hindi questions get the English answer.')} />
      <Input className="mt" as="textarea" rows={3} label={tx('Answer (Hinglish)')} value={e.hl} onChange={set('hl')} maxLength={1500} hint={tx('Optional. Without it, Hinglish questions get the English answer.')} />
      <Input className="mt" label={tx('"Read more" link (optional)')} hint={tx('A page of this site, such as /help or /corner, or an https:// address')} value={e.link} onChange={set('link')} maxLength={300} />
      <div className="mt"><Switch checked={e.active} onChange={(v) => setE({ ...e, active: v })} label={tx('On')} hint={tx('Off: kept but not used.')} /></div>
      <p className="tiny t-muted mt">{tx('Write only what is true for your shop. Do not promise a price, a valuation or that a piece is genuine.')}</p>
    </Sheet>
  );
}
