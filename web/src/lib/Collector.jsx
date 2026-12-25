/* Collector parts used on shop pages (all actions need an account; signed-out visitors are asked to sign in):
   - CollectorFacts: catalogue no., honest "one of a kind" / "genuine" statements made by the seller, provenance, series links;
   - CollectorActions: Make an offer (if the seller takes offers), Notify me when similar is listed;
   - ProductQuestions: questions answered by the seller (asked by signed-in people, shown once answered);
   - SaveSearchButton: save the current search / filters with an alert. */
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { HandCoins, BellPlus, BellRing, MessageCircleQuestion, ShieldCheck, Gem, ScrollText, Layers, Store, Bookmark } from 'lucide-react';
import { get, post } from '../api';
import { useApp } from '../store';
import { useLoad, useAction, Btn, Sheet, useToast } from '../ui';
import { t as tx } from './i18n';

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** The query for "similar" pieces: same signatory / ruler, same country and denomination. */
export function similarQuery(i) {
  const q = {};
  if (i.governor) q.governor = i.governor;
  else if (i.ruler) q.ruler = i.ruler;
  if (i.country) q.country = i.country;
  if (i.denomination) q.denomination = i.denomination;
  if (!Object.keys(q).length) q.q = String(i.name || '').split(/\s+/).slice(0, 4).join(' ');
  return q;
}

function SignInLink({ what }) {
  return <p className="small"><Link to="/login">{tx('Sign in')}</Link> {what}</p>;
}

export function CollectorFacts({ i }) {
  const series = [['governor', i.governor, 'Signatory'], ['ruler', i.ruler, 'Ruler']].filter(([, v]) => v);
  if (!i.one_of_a_kind && !i.genuine && !i.provenance && !i.condition_note && !series.length) return null;
  return (
    <div className="cl-facts">
      {i.one_of_a_kind && <p className="cl-fact"><Gem size={16} aria-hidden="true" /><span><b>{tx('One of a kind')}</b> – {tx('the seller states this is the only piece of its kind they have.')}</span></p>}
      {i.genuine && <p className="cl-fact"><ShieldCheck size={16} aria-hidden="true" /><span><b>{tx('Genuine – seller guarantee')}</b> – {tx('the seller guarantees this piece is genuine.')}</span></p>}
      {i.condition_note && <p className="cl-fact"><ScrollText size={16} aria-hidden="true" /><span><b>{tx('Condition notes')}</b>: {i.condition_note}</span></p>}
      {i.provenance && <p className="cl-fact"><Store size={16} aria-hidden="true" /><span><b>{tx('Provenance')}</b>: {i.provenance}</span></p>}
      {series.map(([by, v, l]) => (
        <Link key={by} className="cl-series-link" to={`/series/${by}/${encodeURIComponent(v)}`}><Layers size={15} aria-hidden="true" />{tx('See the {what} series', { what: `${tx(l)} ${v}` })}</Link>
      ))}
    </div>
  );
}

export function CollectorActions({ i, slug, price }) {
  const { me } = useApp();
  const toast = useToast();
  const [offer, setOffer] = useState(false);
  const [busy, run] = useAction();
  const [watched, setWatched] = useState(false);
  const notify = () => run(async () => {
    const q = similarQuery(i);
    await post('/collector/watches', { kind: 'similar', query: q, label: tx('Similar to {name}', { name: i.name }).slice(0, 80) });
    setWatched(true);
  }, tx('We will tell you when a similar piece is listed.'));
  if (!me?.user) {
    return <div className="cl-actions"><SignInLink what={tx(i.offers_ok ? 'to make an offer or get told when similar pieces are listed.' : 'to get told when similar pieces are listed.')} /></div>;
  }
  return (
    <div className="cl-actions">
      {i.offers_ok && i.inStock && <button type="button" className="btn secondary small" onClick={() => setOffer(true)}><HandCoins size={16} aria-hidden="true" />{tx('Make an offer')}</button>}
      <Btn className="ghost small" busy={busy} done={watched} disabled={watched} onClick={notify}>{watched ? <BellRing size={16} aria-hidden="true" /> : <BellPlus size={16} aria-hidden="true" />}{tx(watched ? 'You will be told' : 'Notify me when similar is listed')}</Btn>
      {offer && <OfferSheet i={i} slug={slug} price={price} onClose={() => setOffer(false)} onDone={() => { setOffer(false); toast(tx('Offer sent. The seller will answer soon.'), 'ok'); }} />}
    </div>
  );
}

function OfferSheet({ i, slug, price, onClose, onDone }) {
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [busy, run] = useAction();
  const min = Math.ceil(price * 0.5);
  const n = Number(amount);
  const ok = n >= min && n < price;
  const send = (e) => { e.preventDefault(); run(async () => { await post('/collector/offers', { shop: slug, itemId: i.id, amount: n, message }); onDone(); }); };
  return (
    <Sheet title={tx('Make an offer')} onClose={onClose} center>
      <form onSubmit={send} className="cl-offer">
        <p className="small">{i.name} · {tx('Price')} <b>{inr(price)}</b></p>
        <label className="field"><span className="label">{tx('Your offer (₹)')}</span>
          <input type="number" inputMode="decimal" min={min} max={price - 1} step="1" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-describedby="cl-offer-hint" />
        </label>
        <p id="cl-offer-hint" className="tiny t-muted">{tx('Between {a} and {b}. If the seller accepts, you can order at this price for 2 days.', { a: inr(min), b: inr(price - 1) })}</p>
        <label className="field"><span className="label">{tx('Message (optional)')}</span>
          <textarea rows={2} maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <Btn type="submit" busy={busy} disabled={!ok}>{tx('Send offer')}</Btn>
      </form>
    </Sheet>
  );
}

export function ProductQuestions({ slug, id }) {
  const { me } = useApp();
  const d = useLoad(() => get(`/collector-public/questions/${slug}/${id}`), [slug, id]);
  const [q, setQ] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, run] = useAction();
  const ask = (e) => { e.preventDefault(); run(async () => { await post('/collector/questions', { shop: slug, itemId: id, question: q }); setQ(''); setSent(true); }); };
  const list = d.data?.list || [];
  return (
    <section className="pv-reviews cl-qa" id="questions" aria-labelledby={`qa-h-${id}`}>
      <div className="rv-head"><h2 id={`qa-h-${id}`}><MessageCircleQuestion size={18} aria-hidden="true" /> {tx('Questions & answers')}</h2></div>
      {list.map((x) => (
        <article key={x.id} className="rv-item">
          <p><b>Q.</b> {x.question}</p>
          <div className="rv-reply"><Store size={14} aria-hidden="true" /><span><b>{x.by}</b> {x.answer} <small className="t-muted">· {day(x.answeredAt)}</small></span></div>
        </article>
      ))}
      {d.data && !list.length && <p className="small t-muted">{tx('No questions yet.')}</p>}
      {!me?.user ? <SignInLink what={tx('to ask the seller a question.')} /> : sent ? (
        <p className="small" role="status">{tx('Thank you. Your question is with the seller; it shows here once answered.')}</p>
      ) : (
        <form className="rv-form" onSubmit={ask}>
          <textarea rows={2} maxLength={500} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Ask about the condition, the edge, the serial…')} aria-label={tx('Your question')} />
          <div><Btn type="submit" className="small" busy={busy} disabled={q.trim().length < 8}>{tx('Ask the seller')}</Btn></div>
        </form>
      )}
    </section>
  );
}

/** Save the current search / filters. query: { q, category, country, … }. */
export function SaveSearchButton({ query, className = 'ghost small' }) {
  const { me } = useApp();
  const [busy, run] = useAction();
  const [saved, setSaved] = useState(false);
  const empty = !Object.values(query || {}).some((v) => (Array.isArray(v) ? v.length : v !== '' && v != null));
  if (!me?.user || empty) return null;
  const save = () => run(async () => { await post('/collector/watches', { kind: 'search', query }); setSaved(true); }, tx('Search saved. We will tell you about new matches.'));
  return <Btn className={className} busy={busy} done={saved} disabled={saved} onClick={save}><Bookmark size={16} aria-hidden="true" />{tx(saved ? 'Saved' : 'Save this search')}</Btn>;
}
