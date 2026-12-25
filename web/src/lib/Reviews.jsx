/* Product page: star ratings and reviews (GET/POST /api/reviews/item/:slug/:id, DELETE /api/reviews/mine/:id).
   One review per shopper per piece; they can change or delete it. A buyer's review shows at once with "Verified
   purchase"; anyone else's waits for the seller to approve it. Signed-out visitors can read, and are asked to sign in. */
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star, BadgeCheck, Pencil, Trash2, MessageSquare, Store } from 'lucide-react';
import { get, post, del } from '../api';
import { useApp } from '../store';
import { useLoad, useAction, Btn } from '../ui';
import { t as tx } from './i18n';

const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export function StarRow({ value, size = 16, label }) {
  const v = Number(value) || 0;
  return (
    <span className="rv-stars" role="img" aria-label={label || `${v} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={size} aria-hidden="true" fill={v >= n - 0.25 ? 'currentColor' : 'none'} className={v >= n - 0.25 ? 'on' : ''} />)}
    </span>
  );
}

function StarPick({ value, onChange }) {
  return (
    <div className="rv-pick" role="radiogroup" aria-label={tx('Your rating')}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button type="button" key={n} role="radio" aria-checked={value === n} aria-label={`${n} star${n === 1 ? '' : 's'}`} className={value >= n ? 'on' : ''} onClick={() => onChange(n)}>
          <Star size={28} fill={value >= n ? 'currentColor' : 'none'} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

export function ProductReviews({ slug, id }) {
  const { me } = useApp();
  const d = useLoad(() => get(`/reviews/item/${slug}/${id}`), [slug, id, me?.user?.id]);
  const [edit, setEdit] = useState(false);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const [busy, run] = useAction();
  const data = d.data;
  const s = data?.summary || { n: 0, avg: null, dist: {} };
  const mine = data?.mine;
  const startEdit = () => { setRating(mine ? mine.rating : 0); setBody(mine ? mine.body : ''); setEdit(true); };
  const save = () => run(async () => {
    const r = await post(`/reviews/item/${slug}/${id}`, { rating, body });
    setEdit(false); d.reload();
    return r;
  }, tx('Thank you! Your review is saved.'));
  const remove = () => run(async () => { await del(`/reviews/mine/${mine.id}`); setEdit(false); d.reload(); }, tx('Review deleted'));
  // opened from "Review the pieces" in My orders (…#reviews): bring the reviews into view once they are drawn
  const secRef = useRef(null);
  useEffect(() => { if (window.location.hash === '#reviews' && secRef.current) setTimeout(() => secRef.current && secRef.current.scrollIntoView({ block: 'start', behavior: 'smooth' }), 350); }, [d.data]);
  return (
    <section className="pv-reviews" id="reviews" ref={secRef} aria-labelledby={`rv-h-${id}`}>
      <div className="rv-head">
        <h2 id={`rv-h-${id}`}><MessageSquare size={18} aria-hidden="true" /> {tx('Ratings & reviews')}</h2>
        {s.n > 0 && <span className="rv-avg"><b>{Number(s.avg).toFixed(1)}</b><StarRow value={s.avg} /><small>{tx(s.n === 1 ? '{n} review' : '{n} reviews', { n: s.n })}</small></span>}
      </div>
      {s.n > 0 && (
        <div className="rv-dist" aria-hidden="true">
          {[5, 4, 3, 2, 1].map((n) => <div key={n}><span>{n}★</span><i><b style={{ width: `${s.n ? Math.round(((s.dist[n] || 0) / s.n) * 100) : 0}%` }} /></i><small>{s.dist[n] || 0}</small></div>)}
        </div>
      )}
      {d.loading && !data ? <div className="rv-skel" aria-busy="true" /> : null}
      {data && !s.n && !mine && <p className="small t-muted">{tx('No reviews yet.')}</p>}

      {/* write / change your own */}
      {!me?.user ? (
        <p className="small"><Link to="/login">{tx('Sign in')}</Link> {tx('to write a review.')}</p>
      ) : edit ? (
        <div className="rv-form">
          <StarPick value={rating} onChange={setRating} />
          <textarea rows={3} maxLength={1500} value={body} onChange={(e) => setBody(e.target.value)} placeholder={tx('What did you like? How was the condition and the packing?')} aria-label={tx('Your review')} />
          <p className="tiny t-muted">{data?.bought ? tx('You bought this piece: your review shows with "Verified purchase".') : tx("You haven't bought this piece here, so the seller checks your review before it shows.")} {tx('No links, please.')}</p>
          <div className="flex gap">
            <Btn busy={busy} disabled={!rating} onClick={save}>{tx('Save review')}</Btn>
            <button type="button" className="btn ghost" onClick={() => setEdit(false)}>{tx('Cancel')}</button>
          </div>
        </div>
      ) : mine ? (
        <div className="rv-mine">
          <div className="rv-item">
            <div className="rv-top"><StarRow value={mine.rating} size={14} /><b>{tx('Your review')}</b>{mine.status !== 'visible' && <em className="rv-wait">{mine.status === 'pending' ? tx('Waiting for the seller') : tx('Not shown')}</em>}</div>
            {mine.body && <p>{mine.body}</p>}
          </div>
          <div className="flex gap">
            <button type="button" className="btn ghost small" onClick={startEdit}><Pencil size={15} />{tx('Edit')}</button>
            <button type="button" className="btn ghost small" disabled={busy} onClick={remove}><Trash2 size={15} />{tx('Delete')}</button>
          </div>
        </div>
      ) : data ? (
        <button type="button" className="btn secondary small" onClick={startEdit}><Star size={15} />{tx('Write a review')}</button>
      ) : null}

      {(data?.list || []).filter((r) => !mine || r.id !== mine.id).map((r) => (
        <article key={r.id} className="rv-item">
          <div className="rv-top">
            <StarRow value={r.rating} size={14} />
            <b>{r.author}</b>
            {r.verified && <span className="rv-ver"><BadgeCheck size={14} aria-hidden="true" />{tx('Verified purchase')}</span>}
            <small className="t-muted">{day(r.at)}{r.edited ? ` · ${tx('edited')}` : ''}</small>
          </div>
          {r.body && <p>{r.body}</p>}
          {r.reply && <div className="rv-reply"><Store size={14} aria-hidden="true" /><span><b>{tx('Seller reply')}</b> {r.reply}</span></div>}
        </article>
      ))}
    </section>
  );
}
