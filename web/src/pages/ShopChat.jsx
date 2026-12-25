import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { X, Send, UserRound, MessageCircle, Store, BookOpen, Users, RotateCcw, Package } from 'lucide-react';
import { api, postStream } from '../api';
import { useApp } from '../store';
import Monogram from '../lib/Monogram';
import BrandWordmark from '../lib/BrandWordmark';
import { t as tx, getLang } from '../lib/i18n';

/* "369NUMIS — Ask anything": the shop assistant. Store answers come from the shop's own data; collector answers from
   the guide; anything unsure goes to WhatsApp support or the team. Replies stream in; the full reply is announced to
   screen readers once it is complete. The thread key stays in this browser; a signed-in customer's chat is tied to
   their account and comes back on any device. */
const keyName = (slug, me) => `sh_chat_${slug}_${me ? me.id : 'guest'}`;
const call = (method, path, key, body) => api(method, '/chat' + path, method === 'GET' ? undefined : body || {}, key ? { headers: { 'x-chat-key': key } } : undefined);
const rupees = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });

const STARTERS = {
  store: ['Track my order', 'Find notes under ₹500', 'What is the delivery charge?', 'What is your return policy?'],
  learn: ['What does UNC mean?', 'How do I start collecting?', 'What is a fancy number?', 'How should I store notes?']
};
const SOURCE = { store: ['From our store', Store], guide: ["Collector's guide", BookOpen], mixed: ['Store + guide', BookOpen], team: ['From the team', Users] };

function Card({ c, onGo }) {
  return (
    <Link className="chat-card" to={c.href} onClick={onGo}>
      <span className="chat-card-pic">{c.photo ? <img src={c.photo} alt="" width="56" height="56" loading="lazy" decoding="async" /> : <Package size={22} aria-hidden />}</span>
      <span className="chat-card-txt">
        <b>{c.name}</b>
        <span className="tiny">{[c.year, c.grade].filter(Boolean).join(' · ')}</span>
        <span className="chat-card-price">{rupees(c.price)}{c.mrp ? <s>{rupees(c.mrp)}</s> : null}
          <em className={'chat-card-state ' + c.state}>{c.state === 'in' ? tx('In stock') : c.state === 'reserved' ? tx('Reserved') : tx('Sold out')}</em></span>
      </span>
    </Link>
  );
}

/* "Ask me 👋": a small bubble beside the launcher, a few seconds after the first visit. It stays until the visitor opens
   the chat or closes the bubble; either is remembered for COOL_DAYS, so it never comes back on every page. Placed from the
   launcher's own position (left of it, so it never covers the bottom menu or the launcher); hidden while the launcher
   is tucked away during scrolling; static (no motion) under reduced motion. */
const NUDGE_KEY = 'sh_ask_nudge';
const COOL_DAYS = 14;
const nudgeSeen = () => {
  try {
    if (sessionStorage.getItem(NUDGE_KEY)) return true;
    const at = Number(localStorage.getItem(NUDGE_KEY) || 0);
    return at > 0 && Date.now() - at < COOL_DAYS * 86400e3;
  } catch (e) { return false; }
};
const markNudge = () => { try { localStorage.setItem(NUDGE_KEY, String(Date.now())); sessionStorage.setItem(NUDGE_KEY, '1'); } catch (e) { /* private mode */ } };

function AskNudge({ launcher, tuck, onOpen, onDone }) {
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState(null);
  useEffect(() => { if (nudgeSeen()) return undefined; const id = setTimeout(() => setShow(true), 2500); return () => clearTimeout(id); }, []);
  useEffect(() => {
    if (!show) return undefined;
    const place = () => {
      const el = launcher.current; if (!el) return;
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      setPos({ right: Math.max(8, window.innerWidth - r.left + 10), top: r.top + r.height / 2 });
    };
    place();
    window.addEventListener('resize', place);
    const id = setTimeout(place, 400); // after the launcher has settled (bottom menu, safe area)
    return () => { window.removeEventListener('resize', place); clearTimeout(id); };
  }, [show, tuck, launcher]);
  const close = () => { markNudge(); setShow(false); onDone && onDone(); };
  useEffect(() => {
    if (!show) return undefined;
    const key = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) close(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [show]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ask-live" aria-live="polite">
      {show && pos && (
        <div className={'ask-nudge' + (tuck ? ' tuck' : '')} style={{ right: pos.right, top: pos.top }} role="note" aria-label={tx('Ask me about notes, coins or your order')}>
          <button type="button" className="ask-go" onClick={() => { markNudge(); setShow(false); onOpen(); }} aria-label={tx('Open the assistant')}>
            <span className="ask-txt">{tx('Ask me')}</span> <span aria-hidden="true" className="ask-wave">👋</span>
          </button>
          <button type="button" className="ask-x" onClick={close} aria-label={tx('Hide this tip')}><X size={14} aria-hidden="true" /></button>
        </div>
      )}
    </div>
  );
}

export default function ShopChat({ shop, market = false }) {
  const { me, settings } = useApp();
  // the assistant carries the site's own mark: the 369 coin monogram (launcher, avatars) and the full name (header)
  const brand = String(settings?.branding?.appName || '369numis');
  const ask = `${brand.toUpperCase()} — ${tx('Ask anything')}`;
  const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).get('chat') === '1');
  const [t, setT] = useState(null);
  const [text, setText] = useState('');
  const [guest, setGuest] = useState({ name: '', contact: '' });
  const [busy, setBusy] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [live, setLive] = useState(null); // the reply that is streaming in: { text, source, cards, links }
  const [err, setErr] = useState(null); // { message, retry }
  const [said, setSaid] = useState(''); // the last complete reply, for screen readers
  const list = useRef(null);
  const input = useRef(null);
  const launcher = useRef(null);
  const slug = shop && shop.slug;
  const lang = getLang();

  // reopen the chat kept in this browser, or (signed in) the account's open chat from any device
  useEffect(() => {
    if (!open || t || !slug) return;
    const k = localStorage.getItem(keyName(slug, me));
    if (k) call('GET', '/thread', k).then(setT).catch(() => localStorage.removeItem(keyName(slug, me)));
    else if (me) call('GET', `/${slug}/mine`).then((r) => { if (r && r.key) { localStorage.setItem(keyName(slug, me), r.key); setT(r); } }).catch(() => {});
  }, [open, slug, me]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [t, live, thinking, err]);
  useEffect(() => { if (open) { markNudge(); setTimeout(() => input.current && input.current.focus(), 30); } }, [open]);
  // Esc closes the chat wherever focus is; focus then goes back to the launcher
  const refocus = useRef(false);
  useEffect(() => {
    if (!open) { if (refocus.current) { refocus.current = false; if (launcher.current) launcher.current.focus(); } return undefined; }
    const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { refocus.current = true; setOpen(false); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  // while waiting for the team, look for their reply now and then
  useEffect(() => {
    if (!open || !t || !['waiting', 'staff'].includes(t.status)) return undefined;
    const k = localStorage.getItem(keyName(slug, me));
    const id = setInterval(() => { if (!document.hidden) call('GET', '/thread', k).then(setT).catch(() => {}); }, 15000);
    return () => clearInterval(id);
  }, [open, t?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  // tucked aside while the visitor scrolls, so it never sits on what they are reading; back 700 ms after scrolling stops
  const [tuck, setTuck] = useState(false);
  useEffect(() => {
    let t0 = 0; let last = window.scrollY;
    const on = () => { const y = window.scrollY; if (Math.abs(y - last) < 4) return; last = y; setTuck(true); clearTimeout(t0); t0 = setTimeout(() => setTuck(false), 700); };
    window.addEventListener('scroll', on, { passive: true });
    return () => { window.removeEventListener('scroll', on); clearTimeout(t0); };
  }, []);
  if (!shop || !slug || shop.chat === false) return null;

  const close = () => { refocus.current = true; setOpen(false); };
  async function ensureThread() {
    const k = localStorage.getItem(keyName(slug, me));
    if (k && t) return k;
    const r = await call('POST', `/${slug}/start`, null, { ...(me ? {} : guest), lang });
    localStorage.setItem(keyName(slug, me), r.key);
    setT(r);
    return r.key;
  }
  async function send(msg) {
    msg = String(msg || '').trim();
    if (!msg || busy) return;
    setBusy(true); setErr(null); setText('');
    let key;
    try { key = await ensureThread(); } catch (e) { setErr({ message: e.message || tx('Could not start the chat.'), retry: msg }); setBusy(false); return; }
    // the message shows at once; the reply streams in under it
    const temp = { id: 'tmp' + Date.now(), sender: 'customer', text: msg, links: [], cards: [] };
    setT((x) => ({ ...x, messages: [...(x ? x.messages : []), temp] }));
    let got = null; let streamed = '';
    try {
      await postStream('/chat/thread/ask', { text: msg, lang, market }, (ev, d) => {
        if (ev === 'user') setT((x) => ({ ...x, messages: x.messages.map((m) => (m.id === temp.id ? d : m)) }));
        else if (ev === 'thinking') setThinking(true);
        else if (ev === 'meta') { setThinking(false); setLive({ text: '', source: d.source }); }
        else if (ev === 'delta') { streamed += d.t; setLive((l) => ({ ...(l || {}), text: streamed })); }
        else if (ev === 'done') got = d;
        else if (ev === 'error') throw Object.assign(new Error(d.message), { retry: true });
      }, { headers: { 'x-chat-key': key } });
      if (!got) throw Object.assign(new Error(tx('The reply was cut off.')), { retry: true });
      setT((x) => ({ ...x, status: got.status, messages: got.message ? [...x.messages.filter((m) => m.id !== got.message.id), got.message] : x.messages }));
      if (got.message) setSaid(got.message.text);
      try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) { /* no haptics */ }
    } catch (e) {
      if (e.status === 400 || e.status === 404) { localStorage.removeItem(keyName(slug, me)); setT(null); }
      setErr({ message: e.message || tx('Not sent. Try again.'), retry: msg });
      setT((x) => (x ? { ...x, messages: x.messages.filter((m) => m.id !== temp.id) } : x));
      // what was saved still shows (the server keeps a reply even if the stream broke)
      const k = localStorage.getItem(keyName(slug, me));
      if (k && e.status !== 400 && e.status !== 404) call('GET', '/thread', k).then((v) => { setT(v); if (v.messages.some((m) => m.sender === 'customer' && m.text === msg)) setErr(null); }).catch(() => {});
    } finally { setBusy(false); setThinking(false); setLive(null); setTimeout(() => input.current && input.current.focus(), 0); }
  }
  async function human() {
    setBusy(true); setErr(null);
    try { setT(await call('POST', '/thread/human', localStorage.getItem(keyName(slug, me)))); setSaid(tx('The team will reply here')); } catch (e) { setErr({ message: e.message }); } finally { setBusy(false); }
  }

  const fresh = !t || t.messages.every((m) => m.sender === 'bot');
  const lastBot = t && [...t.messages].reverse().find((m) => m.sender === 'bot');
  const teamOffered = !!(lastBot && (lastBot.links || []).some((l) => l.kind === 'team'));
  const Starters = () => (
    <div className="chat-starters">
      {Object.entries(STARTERS).map(([g, qs]) => (
        <div key={g} className="chat-starter-group" role="group" aria-label={g === 'store' ? tx('Store help') : tx('Learn about collecting')}>
          <div className="tiny chat-starter-h">{g === 'store' ? <><Store size={13} aria-hidden /> {tx('Store help')}</> : <><BookOpen size={13} aria-hidden /> {tx('Learn')}</>}</div>
          {qs.map((q) => <button key={q} type="button" className="chat-chip" disabled={busy} onClick={() => send(tx(q))}>{tx(q)}</button>)}
        </div>
      ))}
    </div>
  );
  const Bubble = ({ m, streaming }) => {
    const src = m.sender === 'bot' && SOURCE[m.source];
    const SrcIcon = src && src[1];
    return (
      <div className={'chat-row ' + m.sender}>
        {m.sender === 'bot' && <Monogram size={28} className="mono-ava" title={brand} />}
        <div className={'chat-msg ' + m.sender + (streaming ? ' streaming' : '')}>
          {src && <div className={'chat-src src-' + m.source}><SrcIcon size={11} aria-hidden /> {tx(src[0])}</div>}
          {m.sender === 'staff' && <div className="tiny"><UserRound size={12} aria-hidden /> {tx('Team')}</div>}
          <div className="chat-text">{m.text}{streaming && <span className="chat-caret" aria-hidden />}</div>
          {(m.cards || []).length > 0 && <div className="chat-cards">{m.cards.map((c) => <Card key={c.id} c={c} onGo={close} />)}</div>}
          {(m.links || []).length > 0 && (
            <div className="chat-actions">
              {m.links.map((l) => (l.kind === 'whatsapp'
                ? <a key="wa" className="chat-act wa" href={l.href} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} aria-hidden /> {l.label}</a>
                : l.kind === 'team'
                  ? (t && t.status === 'bot' ? <button key="team" type="button" className="chat-act" onClick={human} disabled={busy}><Users size={14} aria-hidden /> {l.label}</button> : null)
                  : <Link key={l.href + l.label} className="chat-act" to={l.href} onClick={close}>{l.label}</Link>))}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {!open && <AskNudge launcher={launcher} tuck={tuck} onOpen={() => setOpen(true)} />}
      {!open && <button ref={launcher} type="button" className={'shop-chat-btn' + (tuck ? ' tuck' : '')} onClick={() => setOpen(true)} aria-label={ask} title={ask}><Monogram size={54} className="mono-fab" /></button>}
      {open && (
        <div className="shop-chat" role="dialog" aria-modal="false" aria-label={ask}>
          <div className="shop-chat-head">
            <Monogram size={40} className="mono-head" />
            <div className="shop-chat-id">
              <BrandWordmark name={brand} />
              <span className="tiny">{!t ? tx('Ask anything') : t.status === 'waiting' ? tx('The team will reply here') : t.status === 'staff' ? tx('Talking with the team') : tx('Assistant')}{shop.name && !market && shop.name.toLowerCase() !== brand.toLowerCase() ? ` · ${shop.name}` : ''}</span>
            </div>
            <button type="button" className="icon-btn" onClick={close} aria-label={tx('Close chat')}><X size={18} /></button>
          </div>
          <div className="shop-chat-body" ref={list} role="log" aria-label={tx('Conversation')} aria-busy={busy}>
            {!t && (
              <div className="chat-row bot">
                <Monogram size={28} className="mono-ava" title={brand} />
                <div className="chat-msg bot"><div className="chat-text">{tx('Namaste! Ask me about a note or coin, prices, delivery, payment, returns or your order – or anything about collecting.')}</div></div>
              </div>
            )}
            {t && t.messages.map((m) => <Bubble key={m.id} m={m} />)}
            {thinking && <div className="chat-row bot"><Monogram size={28} className="mono-ava" title={brand} /><div className="chat-msg bot chat-typing" aria-label={tx('Typing')}><i /><i /><i /></div></div>}
            {live && <Bubble m={{ id: 'live', sender: 'bot', ...live }} streaming />}
            {fresh && !busy && <Starters />}
            {fresh && !me && !t && (
              <details className="chat-guest">
                <summary className="tiny">{tx('Leave your name and contact, so the team can reply (optional)')}</summary>
                <input className="input" placeholder={tx('Your name (optional)')} value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} maxLength={80} aria-label={tx('Your name')} />
                <input className="input mt" placeholder={tx('Email or mobile (optional)')} value={guest.contact} onChange={(e) => setGuest({ ...guest, contact: e.target.value })} maxLength={120} aria-label={tx('Email or mobile')} />
                <p className="tiny t-muted">{tx('For your order status,')} <Link to="/account/orders" onClick={close}>{tx('sign in')}</Link> {tx('first.')}</p>
              </details>
            )}
            {err && (
              <div className="danger-box small chat-err" role="alert">
                <span>{err.message}</span>
                {err.retry && <button type="button" className="btn small secondary" onClick={() => send(err.retry)} disabled={busy}><RotateCcw size={14} aria-hidden /> {tx('Retry')}</button>}
              </div>
            )}
          </div>
          <div className="sr-only" aria-live="polite" aria-atomic="true">{said}</div>
          {t && t.status === 'closed' ? (
            <button className="btn block" onClick={() => { localStorage.removeItem(keyName(slug, me)); setT(null); }}>{tx('Start a new chat')}</button>
          ) : (
            <form className="shop-chat-form" onSubmit={(e) => { e.preventDefault(); send(text); }}>
              <input ref={input} className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={tx('Type your question')} maxLength={1000} aria-label={tx('Your message')} enterKeyHint="send" />
              <button className="btn" disabled={busy || !text.trim()} aria-label={tx('Send')} aria-busy={busy}><Send size={16} /></button>
            </form>
          )}
          {t && t.status === 'bot' && !fresh && !teamOffered && <button className="linkish tiny chat-team" onClick={human} disabled={busy}>{tx('Talk to the team')}</button>}
        </div>
      )}
    </>
  );
}
