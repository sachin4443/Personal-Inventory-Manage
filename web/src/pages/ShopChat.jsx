import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessagesSquare, X, Send, UserRound } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../store';

/* The shop chat button and panel. The thread key stays in this browser; a signed-in customer's chat is tied to their account. */
const keyName = (slug, me) => `sh_chat_${slug}_${me ? me.id : 'guest'}`;
const call = (method, path, key, body) => api(method, '/chat' + path, method === 'GET' ? undefined : body || {}, key ? { headers: { 'x-chat-key': key } } : undefined);

export default function ShopChat({ shop }) {
  const { me } = useApp();
  const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).get('chat') === '1');
  const [t, setT] = useState(null);
  const [text, setText] = useState('');
  const [guest, setGuest] = useState({ name: '', contact: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const list = useRef(null);
  const slug = shop && shop.slug;
  const stored = slug ? localStorage.getItem(keyName(slug, me)) : null;

  useEffect(() => { if (open && stored && !t) call('GET', '/thread', stored).then(setT).catch(() => localStorage.removeItem(keyName(slug, me))); }, [open, stored]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [t]);
  // while waiting for the team, look for their reply now and then
  useEffect(() => {
    if (!open || !t || !['waiting', 'staff'].includes(t.status)) return undefined;
    const k = localStorage.getItem(keyName(slug, me));
    const id = setInterval(() => { if (!document.hidden) call('GET', '/thread', k).then(setT).catch(() => {}); }, 15000);
    return () => clearInterval(id);
  }, [open, t?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!shop || !slug || shop.chat === false) return null;

  async function start() {
    setBusy(true); setErr('');
    try {
      const r = await call('POST', `/${slug}/start`, null, me ? {} : guest);
      localStorage.setItem(keyName(slug, me), r.key);
      setT(r);
    } catch (e) { setErr(e.message || 'Could not start the chat.'); } finally { setBusy(false); }
  }
  async function send(e) {
    e.preventDefault();
    const msg = text.trim();
    if (!msg || busy) return;
    setBusy(true); setErr('');
    try { setT(await call('POST', '/thread/messages', localStorage.getItem(keyName(slug, me)), { text: msg })); setText(''); }
    catch (e2) { setErr(e2.message || 'Not sent. Try again.'); if (e2.status === 400 || e2.status === 404) { localStorage.removeItem(keyName(slug, me)); setT(null); } }
    finally { setBusy(false); }
  }
  async function human() {
    setBusy(true);
    try { setT(await call('POST', '/thread/human', localStorage.getItem(keyName(slug, me)))); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  // tucked aside while the visitor scrolls, so it never sits on what they are reading; back 700 ms after scrolling stops
  const [tuck, setTuck] = useState(false);
  useEffect(() => {
    let t0 = 0; let last = window.scrollY;
    const on = () => { const y = window.scrollY; if (Math.abs(y - last) < 4) return; last = y; setTuck(true); clearTimeout(t0); t0 = setTimeout(() => setTuck(false), 700); };
    window.addEventListener('scroll', on, { passive: true });
    return () => { window.removeEventListener('scroll', on); clearTimeout(t0); };
  }, []);

  return (
    <>
      {!open && <button className={'shop-chat-btn' + (tuck ? ' tuck' : '')} onClick={() => setOpen(true)} aria-label={`Chat with ${shop.name}`} title="Questions? Chat with us"><MessagesSquare size={22} /></button>}
      {open && (
        <div className="shop-chat" role="dialog" aria-label={`Chat with ${shop.name}`}>
          <div className="shop-chat-head">
            <b>{shop.name}</b>
            <span className="tiny">{!t ? 'Ask us anything' : t.status === 'waiting' ? 'The team will reply here' : t.status === 'staff' ? 'Talking with the team' : 'Assistant'}</span>
            <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close chat"><X size={18} /></button>
          </div>
          {!t ? (
            <div className="shop-chat-body">
              {stored ? <p className="small">Loading…</p> : (
                <>
                  <p className="small">The assistant answers about products, delivery, payment, returns{me ? ' and your orders' : ''}. The team answers the rest.</p>
                  {!me && (
                    <>
                      <input className="input" placeholder="Your name (optional)" value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} maxLength={80} aria-label="Your name" />
                      <input className="input mt" placeholder="Email or mobile, so the team can reply (optional)" value={guest.contact} onChange={(e) => setGuest({ ...guest, contact: e.target.value })} maxLength={120} aria-label="Email or mobile" />
                      <p className="tiny t-muted">For your order status, <Link to="/my-orders">sign in</Link> first.</p>
                    </>
                  )}
                  <button className="btn block mt" disabled={busy} onClick={start}>Start chat</button>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="shop-chat-body" ref={list} aria-live="polite">
                {t.messages.map((m) => (
                  <div key={m.id} className={'chat-msg ' + m.sender}>
                    {m.sender === 'staff' && <div className="tiny"><UserRound size={12} /> Team</div>}
                    <div style={{ whiteSpace: 'pre-line' }}>{m.text}</div>
                    {(m.links || []).map((l) => <Link key={l.href + l.label} className="chat-link" to={l.href} onClick={() => setOpen(false)}>{l.label}</Link>)}
                  </div>))}
              </div>
              {err && <div className="danger-box small" role="alert">{err}</div>}
              {t.status === 'closed' ? (
                <button className="btn block" onClick={() => { localStorage.removeItem(keyName(slug, me)); setT(null); }}>Start a new chat</button>
              ) : (
                <form className="shop-chat-form" onSubmit={send}>
                  <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your question" maxLength={1000} aria-label="Your message" />
                  <button className="btn" disabled={busy || !text.trim()} aria-label="Send"><Send size={16} /></button>
                </form>
              )}
              {t.status === 'bot' && <button className="linkish tiny" style={{ margin: '4px 10px 8px' }} onClick={human} disabled={busy}>Talk to the team</button>}
            </>
          )}
        </div>
      )}
    </>
  );
}
