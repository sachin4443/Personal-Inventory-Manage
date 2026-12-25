/* Feedback, in three forms:
   - FeedbackSheet: "Give feedback / Report a problem" (problem, suggestion, other), message, optional screenshot.
     Opened from the account menu, the footer and the app menu (openFeedback() from anywhere).
   - SentimentNudge: an occasional "How's your experience?" card with 5 faces and an optional comment. Shown at most
     once every 30 days, only after the 3rd visit, never on cart / checkout / sign-in / admin pages, never twice in a
     session; "Not now" waits 30 days. Nothing is sent unless the person taps.
   - OrderRating: a one-tap rating on a delivered order in My orders, with a link to review the pieces.
   Every send ends in a thank-you (toast or inline). */
import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Bug, Lightbulb, MessageSquare, ImagePlus, X, Star, Frown, Meh, Smile, Laugh, Angry } from 'lucide-react';
import { post } from '../api';
import { Sheet, Btn, Input, useToast } from '../ui';
import { useApp } from '../store';
import { t as tx, getLang } from './i18n';

const OPEN_EVENT = 'sh-open-feedback';
/** open the feedback sheet from anywhere (footer, menus) – kind: 'bug' | 'suggestion' | 'other' */
export function openFeedback(kind = 'bug') { window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { kind } })); }

/** a picture file → a smaller JPEG data URL (longest side 1400px), so screenshots stay well under the size limit */
function shrink(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { reject(new Error(tx('Choose a PNG, JPEG or WebP picture.'))); return; }
    if (file.size > 15 * 1024 * 1024) { reject(new Error(tx('That picture is too big.'))); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1400 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(tx('Could not read that picture.'))); };
    img.src = url;
  });
}

const TYPES = [['bug', 'Report a problem', Bug], ['suggestion', 'Suggestion', Lightbulb], ['other', 'Other', MessageSquare]];

/** Mounted once (main.jsx): listens for openFeedback() and shows the sheet. */
export function FeedbackHost() {
  const [open, setOpen] = useState(null);
  useEffect(() => {
    const on = (e) => setOpen((e.detail && e.detail.kind) || 'bug');
    window.addEventListener(OPEN_EVENT, on);
    return () => window.removeEventListener(OPEN_EVENT, on);
  }, []);
  return open ? <FeedbackSheet kind={open} onClose={() => setOpen(null)} /> : <SentimentNudge />;
}

export function FeedbackSheet({ kind: k0 = 'bug', onClose }) {
  const { me } = useApp();
  const toast = useToast();
  const loc = useLocation();
  const [kind, setKind] = useState(k0);
  const [msg, setMsg] = useState('');
  const [shot, setShot] = useState('');
  const [contact, setContact] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  const file = useRef(null);
  const short = msg.trim().length < 3;
  async function pick(e) {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    try { setShot(await shrink(f)); } catch (x) { toast(x.message, 'err'); }
  }
  async function send() {
    if (short) { setErr(tx('Please write a few words.')); return; }
    setBusy(true); setErr('');
    try {
      await post('/feedback', { kind, message: msg, screenshot: shot || undefined, page: loc.pathname, contactOk: !!me?.user && contact, lang: getLang() });
      setSent(true);
      toast(tx('Thank you – your feedback reached us.'), 'ok');
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  if (sent) {
    return (
      <Sheet center title={tx('Thank you')} onClose={onClose} footer={<button className="btn block" onClick={onClose}>{tx('Done')}</button>}>
        <div className="center" role="status">
          <div className="order-placed-mark"><Smile size={36} aria-hidden="true" /></div>
          <p>{tx('We read every message. It helps us make 369numis better for every collector.')}</p>
          {me?.user && contact && kind !== 'other' && <p className="small t-muted">{tx('If we need more details, we will write to {email}.', { email: me.user.email })}</p>}
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title={tx('Give feedback')} onClose={onClose} footer={<Btn className="block" busy={busy} onClick={send}>{tx('Send feedback')}</Btn>}>
      <div className="fb-form">
        <div className="fb-types" role="radiogroup" aria-label={tx('What is it about?')}>
          {TYPES.map(([v, label, I]) => (
            <button key={v} type="button" role="radio" aria-checked={kind === v} className={'ssg-chip' + (kind === v ? ' on' : '')} onClick={() => setKind(v)}><I size={15} aria-hidden="true" /> {tx(label)}</button>
          ))}
        </div>
        <Input as="textarea" id="fb-msg" label={kind === 'bug' ? tx('What went wrong?') : kind === 'suggestion' ? tx('What would make it better?') : tx('Your message')}
          value={msg} onChange={(e) => { setMsg(e.target.value); if (err) setErr(''); }} maxLength={2000} rows={4} error={err}
          hint={kind === 'bug' ? tx('What you did, what you expected, and what happened.') : `${msg.length}/2000`} />
        {kind !== 'other' && (
          <div className="fb-shot">
            {shot ? <><img src={shot} alt={tx('Screenshot')} /><button type="button" className="btn ghost small" onClick={() => setShot('')}><X size={14} />{tx('Remove')}</button></>
              : <button type="button" className="btn secondary small" onClick={() => file.current && file.current.click()}><ImagePlus size={15} />{tx('Add a screenshot (optional)')}</button>}
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick} />
          </div>
        )}
        {me?.user ? (
          <label className="flex gap small" style={{ alignItems: 'center', minHeight: 44 }}>
            <input type="checkbox" checked={contact} onChange={(e) => setContact(e.target.checked)} /> {tx('You may email me about this')}
          </label>
        ) : <p className="tiny t-muted">{tx('Sent without your name. Sign in first if you would like a reply.')}</p>}
        <p className="tiny t-muted">{tx('Please do not write passwords, OTPs or card details.')}</p>
      </div>
    </Sheet>
  );
}

/* ---------------- occasional "How's your experience?" ---------------- */
const NUDGE_KEY = 'sh_fb_nudge'; // { visits, last, sessionShown }
const QUIET = /^\/(shop\/[^/]+\/(cart|checkout)|cart|checkout|login|signin|register|admin|account\/delete|partner\/apply)/;
const DAYS30 = 30 * 864e5;
const FACES = [[1, Angry, 'Very poor'], [2, Frown, 'Poor'], [3, Meh, 'Okay'], [4, Smile, 'Good'], [5, Laugh, 'Excellent']];
function readNudge() { try { return JSON.parse(localStorage.getItem(NUDGE_KEY) || '{}'); } catch (e) { return {}; } }
function writeNudge(x) { try { localStorage.setItem(NUDGE_KEY, JSON.stringify(x)); } catch (e) { /* private mode */ } }
let countedThisLoad = false;

export function SentimentNudge() {
  const loc = useLocation();
  const toast = useToast();
  const [show, setShow] = useState(false);
  const [rating, setRating] = useState(0);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  // one visit per page load; the card may come after 40 s on a calm page, once
  useEffect(() => {
    const st = readNudge();
    if (!countedThisLoad) { countedThisLoad = true; st.visits = (st.visits || 0) + 1; writeNudge(st); }
    let shown = false;
    try { shown = sessionStorage.getItem(NUDGE_KEY) === '1'; } catch (e) { /* ignore */ }
    if (shown || (st.visits || 0) < 3 || (st.last && Date.now() - st.last < DAYS30) || QUIET.test(loc.pathname) || window.SH_E2E_NO_NUDGE) return undefined;
    const t0 = setTimeout(() => {
      if (QUIET.test(window.location.pathname) || document.querySelector('[role="dialog"]')) return;
      setShow(true);
      writeNudge({ ...readNudge(), last: Date.now() });
      try { sessionStorage.setItem(NUDGE_KEY, '1'); } catch (e) { /* ignore */ }
    }, 40000);
    return () => clearTimeout(t0);
  }, [loc.pathname]);
  // leave the cart / checkout alone: hide at once if the person goes there
  useEffect(() => { if (show && QUIET.test(loc.pathname)) setShow(false); }, [loc.pathname, show]);
  if (!show) return null;
  const close = () => setShow(false);
  async function send(r = rating) {
    setBusy(true);
    try { await post('/feedback', { kind: 'sentiment', rating: r, message: msg, page: loc.pathname, lang: getLang() }); close(); toast(tx('Thank you for telling us.'), 'ok'); }
    catch (x) { toast(x, 'err'); } finally { setBusy(false); }
  }
  return (
    <aside className="fb-nudge" aria-label={tx('How is your experience?')}>
      <div className="fb-nudge-top"><b>{tx('How is your experience so far?')}</b><button type="button" className="toast-x" aria-label={tx('Not now')} onClick={close}><X size={16} /></button></div>
      <div className="fb-stars" role="radiogroup" aria-label={tx('Your rating')}>
        {FACES.map(([v, I, label]) => (
          <button key={v} type="button" role="radio" aria-checked={rating === v} aria-label={tx(label)} title={tx(label)} onClick={() => setRating(v)} style={rating === v ? { background: 'color-mix(in srgb, currentColor 16%, transparent)' } : undefined}><I size={24} aria-hidden="true" /></button>
        ))}
      </div>
      {rating > 0 && <>
        <textarea className="input" rows={2} maxLength={500} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={rating <= 3 ? tx('What could we do better? (optional)') : tx('What do you like? (optional)')} aria-label={tx('Comment (optional)')} />
        <div className="flex gap"><button type="button" className="btn ghost small" onClick={close}>{tx('Not now')}</button><Btn className="small" busy={busy} onClick={() => send()}>{tx('Send')}</Btn></div>
      </>}
    </aside>
  );
}

/* ---------------- one-tap rating of a delivered order ---------------- */
export function OrderRating({ orderId, initial, onRated }) {
  const toast = useToast();
  const [r, setR] = useState(initial || 0);
  const [hover, setHover] = useState(0);
  const [busy, setBusy] = useState(false);
  async function rate(v) {
    const before = r; setR(v); setBusy(true); // shown at once; put back if it fails
    try { await post(`/feedback/order/${orderId}`, { rating: v }); toast(tx('Thank you for rating your order.'), 'ok'); onRated && onRated(v); }
    catch (x) { setR(before); toast(x, 'err', { label: tx('Retry'), onClick: () => rate(v) }); } finally { setBusy(false); }
  }
  return (
    <div className="order-rate" aria-busy={busy || undefined}>
      <span className="small">{r ? tx('You rated this order') : tx('How was this order?')}</span>
      <div className="fb-stars" role="radiogroup" aria-label={tx('Rate this order')} onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((v) => (
          <button key={v} type="button" role="radio" aria-checked={r === v} aria-label={tx('{n} out of 5', { n: v })} disabled={busy} onMouseEnter={() => setHover(v)} onClick={() => rate(v)}>
            <Star size={22} fill={(hover || r) >= v ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}
