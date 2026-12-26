/* Reference Library: the 369 Numis price guides (British India Coins, Republic India Coins).
   /library: the books and a search across both. /library/:book?p=N: one page at a time, with search, contents, page
   jump, swipe / arrow keys, and tap to zoom. Signed-in users (everyone, if Admin makes the guides public). */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BookOpen, ChevronLeft, ChevronRight, Search, ZoomIn, ZoomOut, List, X } from 'lucide-react';
import { get } from '../api';
import { useLoad, Spinner, Empty } from '../ui';
import { PlainTop } from '../components';
import { t as tx } from '../lib/i18n';
import '../library.css';

const pageSrc = (book, n) => `/api/library/${book}/page/${n}`;

function SearchBox({ book, onPick, autoFocus }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef(0);
  useEffect(() => {
    clearTimeout(timer.current);
    if (q.trim().length < 2) { setRes(null); return undefined; }
    timer.current = setTimeout(async () => {
      setBusy(true);
      try { setRes((await get(`/library/search?q=${encodeURIComponent(q.trim())}${book ? `&book=${book}` : ''}`)).results); } catch { setRes([]); } finally { setBusy(false); }
    }, 280);
    return () => clearTimeout(timer.current);
  }, [q, book]);
  return (
    <div className="lib-search">
      <label className="lib-search-box">
        <Search size={18} aria-hidden="true" />
        <span className="sr-only">{tx('Search the price guides')}</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('e.g. 1/12 anna 1862')} autoFocus={autoFocus} enterKeyHint="search" />
        {busy && <span className="spin lib-spin" aria-hidden="true" />}
      </label>
      <div aria-live="polite">
        {res && !res.length && <p className="small t-muted lib-none">{tx('No page matches. Try a year, a ruler or a denomination.')}</p>}
        {res && res.length > 0 && (
          <ul className="lib-results">
            {res.map((r) => (
              <li key={r.book + r.page}>
                <button type="button" onClick={() => onPick(r)}>
                  <span className="lib-r-page">{tx('Page')} {r.page}</span>
                  <span className="lib-r-main">
                    <b>{r.heads[0] || r.title}</b>
                    {!book && <small>{r.title}</small>}
                    {r.snippet && <small className="lib-r-snip">{r.snippet}</small>}
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function LibraryHome() {
  const d = useLoad(() => get('/library'), []);
  const nav = useNavigate();
  useEffect(() => { document.title = tx('Price guides') + ' · 369 NUMIS'; }, []);
  return (
    <div className="info-page lib-page">
      <PlainTop title={tx('Price guides')} back="/" />
      <main className="lib-main">
        <header className="lib-hero">
          <p className="lib-kicker">369 NUMIS · {tx('Reference Library')}</p>
          <h1>{tx('Coin price guides')}</h1>
          <p className="t-muted">{tx('Market estimates for every year, mint and condition (F, VF, XF, UNC). Search a coin, or open a book.')}</p>
        </header>
        <SearchBox onPick={(r) => nav(`/library/${r.book}?p=${r.page}`)} />
        {d.loading ? <Spinner /> : d.error ? <Empty icon={BookOpen} title={tx('The price guides are not available right now.')} /> : (
          <>
            <ul className="lib-books">
              {d.data.books.map((b) => (
                <li key={b.id}>
                  <Link to={`/library/${b.id}?p=1`} className="lib-book card">
                    <img src={pageSrc(b.id, 1)} alt="" width="248" height="351" loading="lazy" />
                    <span className="lib-book-txt">
                      <small>{b.series}</small>
                      <b>{b.title}</b>
                      <span className="lib-years">{b.years}</span>
                      <span className="small t-muted">{b.about}</span>
                      <span className="small t-muted">{b.pages} {tx('pages')} · {b.edition}</span>
                      <span className="btn primary lib-open"><BookOpen size={16} aria-hidden="true" />{tx('Open book')}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="small t-muted lib-credit">{d.data.credit}</p>
          </>
        )}
      </main>
    </div>
  );
}

export function BookReader() {
  const { book } = useParams();
  const [sp, setSp] = useSearchParams();
  const d = useLoad(() => get('/library'), []);
  const contents = useLoad(() => get(`/library/${book}/contents`), [book]);
  const info = d.data?.books.find((b) => b.id === book);
  const total = info?.pages || 0;
  const n = Math.max(1, Math.min(total || 999, Number(sp.get('p')) || 1));
  const [zoom, setZoom] = useState(false);
  const [panel, setPanel] = useState(null); // 'search' | 'contents' | null
  const [jump, setJump] = useState(String(n));
  const [loaded, setLoaded] = useState(false);
  const touch = useRef(null);
  const go = (k) => { if (!total) return; const p = Math.max(1, Math.min(total, k)); setSp({ p: String(p) }, { replace: true }); setZoom(false); setPanel(null); };
  useEffect(() => { setJump(String(n)); setLoaded(false); }, [n]);
  useEffect(() => { if (info) document.title = `${info.title} · ${tx('Page')} ${n} · 369 NUMIS`; }, [info, n]);
  useEffect(() => { if (total && n < total) { const im = new Image(); im.src = pageSrc(book, n + 1); } }, [book, n, total]);
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest('input, textarea')) return;
      if (e.key === 'ArrowRight') go(n + 1); else if (e.key === 'ArrowLeft') go(n - 1);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  if (d.loading) return <div className="info-page lib-page"><PlainTop title={tx('Price guides')} back="/library" /><Spinner /></div>;
  if (!info) return <div className="info-page lib-page"><PlainTop title={tx('Price guides')} back="/library" /><Empty icon={BookOpen} title={tx('This book is not in the library.')} /></div>;
  const onTouchStart = (e) => { if (!zoom && e.touches.length === 1) touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; };
  const onTouchEnd = (e) => {
    const s = touch.current; touch.current = null;
    if (!s || zoom) return;
    const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(n + (dx < 0 ? 1 : -1));
  };
  return (
    <div className="info-page lib-page lib-reader">
      <PlainTop title={info.title} back="/library" />
      <div className="lib-bar" role="toolbar" aria-label={tx('Book controls')}>
        <button type="button" className={`lib-tool${panel === 'search' ? ' on' : ''}`} onClick={() => setPanel(panel === 'search' ? null : 'search')} aria-expanded={panel === 'search'}><Search size={18} aria-hidden="true" /><span>{tx('Search')}</span></button>
        <button type="button" className={`lib-tool${panel === 'contents' ? ' on' : ''}`} onClick={() => setPanel(panel === 'contents' ? null : 'contents')} aria-expanded={panel === 'contents'}><List size={18} aria-hidden="true" /><span>{tx('Contents')}</span></button>
        <button type="button" className="lib-tool" onClick={() => setZoom((z) => !z)} aria-pressed={zoom}>{zoom ? <ZoomOut size={18} aria-hidden="true" /> : <ZoomIn size={18} aria-hidden="true" />}<span>{zoom ? tx('Fit') : tx('Zoom')}</span></button>
      </div>
      {panel && (
        <div className="lib-panel card">
          <button type="button" className="lib-panel-x" onClick={() => setPanel(null)} aria-label={tx('Close')}><X size={18} /></button>
          {panel === 'search' ? <SearchBox book={book} autoFocus onPick={(r) => go(r.page)} /> : (
            !contents.data ? <Spinner /> : (
              <ul className="lib-results lib-contents">
                {contents.data.contents.map((c) => (
                  <li key={c.page}><button type="button" onClick={() => go(c.page)}><span className="lib-r-page">{tx('Page')} {c.page}</span><span className="lib-r-main"><b>{c.heads[0]}</b>{c.heads[1] && <small>{c.heads.slice(1).join(' · ')}</small>}</span><ChevronRight size={18} aria-hidden="true" /></button></li>
                ))}
              </ul>
            )
          )}
        </div>
      )}
      <main className={`lib-view${zoom ? ' zoom' : ''}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className={`lib-sheet${loaded ? ' ready' : ''}`}>
          <img key={n} src={pageSrc(book, n)} alt={`${info.title}, ${tx('page')} ${n}`} width="1240" height="1754" onLoad={() => setLoaded(true)} onClick={() => setZoom((z) => !z)} decoding="async" />
        </div>
      </main>
      <nav className="lib-pager" aria-label={tx('Pages')}>
        <button type="button" className="lib-nav" onClick={() => go(n - 1)} disabled={n <= 1} aria-label={tx('Previous page')}><ChevronLeft size={22} /></button>
        <form className="lib-jump" onSubmit={(e) => { e.preventDefault(); go(Number(jump) || n); }}>
          <label><span className="sr-only">{tx('Page')}</span><input inputMode="numeric" pattern="[0-9]*" value={jump} onChange={(e) => setJump(e.target.value.replace(/\D/g, '').slice(0, 3))} onBlur={() => setJump(String(n))} aria-label={tx('Go to page')} /></label>
          <span>/ {total}</span>
        </form>
        <button type="button" className="lib-nav" onClick={() => go(n + 1)} disabled={n >= total} aria-label={tx('Next page')}><ChevronRight size={22} /></button>
      </nav>
      <p className="small t-muted lib-credit">{info.credit}</p>
    </div>
  );
}
