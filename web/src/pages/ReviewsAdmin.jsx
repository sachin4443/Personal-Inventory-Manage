/* Back office → Marketing → Reviews (/reviews). A table of the shop's product reviews: filter by status, stars,
   verified and words; sort; pages; choose the columns; tick several rows to approve or hide them together; open a
   row to read it in full, change its status or reply as the shop. The site admin can switch to "All shops". */
import React, { useEffect, useState } from 'react';
import { Star, BadgeCheck, Eye, EyeOff, Flag, Clock, Columns3, MessageSquareReply, ChevronLeft, ChevronRight, Check } from 'lucide-react';
import { get, put } from '../api';
import { useApp } from '../store';
import { Btn, Sheet, Seg, Spinner, ErrorBox, useLoad, useAction } from '../ui';
import { Layout, TopBar, SearchBox } from '../components';

const STATUS = { visible: ['Shown', Eye], pending: ['Waiting', Clock], hidden: ['Hidden', EyeOff], flagged: ['Flagged', Flag] };
const COLS = [['stars', 'Stars'], ['review', 'Review'], ['product', 'Product'], ['author', 'Customer'], ['shop', 'Shop'], ['date', 'Date'], ['status', 'Status']];
const COL_KEY = 'sh_rv_cols';
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }) : '');
const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

export default function ReviewsAdmin() {
  const { me } = useApp();
  const isAdmin = !!me?.user?.is_admin;
  const [all, setAll] = useState(false);
  const [status, setStatus] = useState('pending');
  const [rating, setRating] = useState('');
  const [verified, setVerified] = useState(false);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('new');
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState(() => new Set());
  const [open, setOpen] = useState(null);
  const [showCols, setShowCols] = useState(false);
  const [cols, setCols] = useState(() => { try { return JSON.parse(localStorage.getItem(COL_KEY)) || COLS.map((c) => c[0]); } catch { return COLS.map((c) => c[0]); } });
  useEffect(() => { try { localStorage.setItem(COL_KEY, JSON.stringify(cols)); } catch { /* ignore */ } }, [cols]);
  const scope = all ? '&scope=all' : '';
  const qs = `status=${status}&rating=${rating}&verified=${verified ? 1 : ''}&q=${encodeURIComponent(q)}&sort=${sort}&page=${page}&per=25${scope}`;
  const d = useLoad(() => get('/reviews/manage?' + qs), [qs]);
  useEffect(() => { setPage(1); setSel(new Set()); }, [status, rating, verified, q, sort, all]);
  const [busy, run] = useAction();
  const setMany = (ids, body) => run(async () => {
    for (const id of ids) await put(`/reviews/manage/${id}?x=1${scope}`, body);
    setSel(new Set()); d.reload();
  }, ids.length > 1 ? `${ids.length} reviews updated` : 'Saved');
  const data = d.data;
  const list = data?.list || [];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.per)) : 1;
  const on = (k) => cols.includes(k) && (k !== 'shop' || all);
  const allTicked = list.length > 0 && list.every((r) => sel.has(r.id));
  const counts = data?.counts || {};
  return (
    <Layout>
      <TopBar title="Reviews" />
      <div className="page rv-admin">
        <div className="rv-tools">
          <Seg value={status} onChange={setStatus} options={[['pending', 'Waiting'], ['visible', 'Shown'], ['flagged', 'Flagged'], ['hidden', 'Hidden'], ['', 'All']].map(([v, l]) => ({ value: v, label: `${l}${v && counts[v] ? ` (${counts[v]})` : ''}` }))} />
          <div className="rv-tools-row">
            <SearchBox value={q} onChange={setQ} placeholder="Search words, product, customer…" />
            <select value={rating} onChange={(e) => setRating(e.target.value)} aria-label="Stars"><option value="">Any stars</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} ★</option>)}</select>
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort"><option value="new">Newest</option><option value="old">Oldest</option><option value="low">Lowest stars</option><option value="high">Highest stars</option></select>
            <label className="rv-chk"><input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} /> Verified only</label>
            {isAdmin && <label className="rv-chk"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> All shops</label>}
            <button type="button" className="btn ghost small" aria-expanded={showCols} onClick={() => setShowCols(!showCols)}><Columns3 size={16} />Columns</button>
          </div>
          {showCols && (
            <div className="rv-cols" role="group" aria-label="Columns to show">
              {COLS.map(([k, l]) => <label key={k} className="rv-chk"><input type="checkbox" checked={cols.includes(k)} onChange={(e) => setCols(e.target.checked ? [...cols, k] : cols.filter((c) => c !== k))} /> {l}</label>)}
            </div>
          )}
          {sel.size > 0 && (
            <div className="rv-bulk" role="toolbar" aria-label="With the ticked reviews">
              <b>{sel.size} ticked</b>
              <Btn busy={busy} className="small" onClick={() => setMany([...sel], { status: 'visible' })}><Eye size={15} />Show</Btn>
              <Btn busy={busy} variant="secondary" className="small" onClick={() => setMany([...sel], { status: 'hidden' })}><EyeOff size={15} />Hide</Btn>
              <button type="button" className="btn ghost small" onClick={() => setSel(new Set())}>Clear</button>
            </div>
          )}
        </div>
        {d.error && <ErrorBox error={d.error} />}
        {!data && d.loading ? <Spinner /> : (
          <div className="table-wrap">
            <table className="data-table rv-table">
              <thead>
                <tr>
                  <th className="w-chk"><input type="checkbox" aria-label="Tick all on this page" checked={allTicked} onChange={(e) => setSel(e.target.checked ? new Set(list.map((r) => r.id)) : new Set())} /></th>
                  {on('stars') && <th>Stars</th>}{on('review') && <th>Review</th>}{on('product') && <th>Product</th>}{on('author') && <th>Customer</th>}
                  {on('shop') && <th>Shop</th>}{on('date') && <th>Date</th>}{on('status') && <th>Status</th>}
                </tr>
              </thead>
              <tbody>
                {list.map((r) => {
                  const [sl, SI] = STATUS[r.status] || STATUS.pending;
                  return (
                    <tr key={r.id} className="click" tabIndex={0} onClick={() => setOpen(r)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(r); }}>
                      <td className="w-chk" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Tick review by ${r.author}`} checked={sel.has(r.id)} onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(r.id); else n.delete(r.id); setSel(n); }} /></td>
                      {on('stars') && <td className="rv-st" aria-label={`${r.rating} stars`}>{stars(r.rating)}</td>}
                      {on('review') && <td className="rv-body-cell">{r.body || <span className="t-muted">(stars only)</span>}{r.reply ? <span className="rv-replied"><MessageSquareReply size={13} /> replied</span> : null}</td>}
                      {on('product') && <td>{r.itemName}<div className="tiny t-muted">{r.itemCode}</div></td>}
                      {on('author') && <td>{r.author}{r.verified && <BadgeCheck size={14} className="rv-ver-ico" aria-label="Verified purchase" />}</td>}
                      {on('shop') && <td>{r.shop}</td>}
                      {on('date') && <td className="nowrap">{day(r.at)}</td>}
                      {on('status') && <td><span className={`rv-st-pill s-${r.status}`}><SI size={13} aria-hidden="true" />{sl}</span></td>}
                    </tr>
                  );
                })}
                {!list.length && <tr><td colSpan={8} className="center t-muted">No reviews here.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > data.per && (
          <div className="rv-pages">
            <button type="button" className="btn ghost small" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button>
            <span className="small">Page {page} of {pages} · {data.total} reviews</span>
            <button type="button" className="btn ghost small" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight size={16} /></button>
          </div>
        )}
      </div>
      {open && <ReviewDrawer r={open} scope={scope} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); d.reload(); }} />}
    </Layout>
  );
}

function ReviewDrawer({ r, scope, onClose, onSaved }) {
  const [status, setStatus] = useState(r.status);
  const [reply, setReply] = useState(r.reply || '');
  const [busy, run] = useAction();
  const save = () => run(async () => { await put(`/reviews/manage/${r.id}?x=1${scope}`, { status, reply }); onSaved(); }, 'Saved');
  return (
    <Sheet title="Review" onClose={onClose} footer={<Btn busy={busy} onClick={save}><Check size={16} />Save</Btn>}>
      <div className="rv-drawer">
        <div className="rv-top"><span className="rv-st">{stars(r.rating)}</span><b>{r.author}</b>{r.verified && <span className="rv-ver"><BadgeCheck size={14} />Verified purchase</span>}<small className="t-muted">{day(r.at)}</small></div>
        <p className="rv-full">{r.body || '(stars only)'}</p>
        <p className="small t-muted">{r.itemName} · {r.itemCode}{r.shop ? ` · ${r.shop}` : ''} · <a href={`/shop/${r.slug}/p/${r.itemId}`} target="_blank" rel="noreferrer">Open product</a></p>
        <div className="field"><span className="field-label">Status</span>
          <Seg value={status} onChange={setStatus} options={Object.entries(STATUS).map(([v, [l]]) => ({ value: v, label: l }))} />
        </div>
        <label className="field"><span className="field-label">Reply as the shop (shown under the review)</span>
          <textarea rows={3} maxLength={800} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Thank you for buying from us…" />
        </label>
        <p className="tiny t-muted"><Star size={12} /> Only real reviews: never write reviews for your own products. Hide a review only if it breaks the rules (abuse, personal details, spam), not because it is negative.</p>
      </div>
    </Sheet>
  );
}
