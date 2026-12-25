/* Search as the main way to find a piece: a calm panel under the search box.
   Empty box: your recent searches (this device), popular searches (from what is in the shops) and category shortcuts.
   Typing: up to 6 matching pieces (photo, name, price) and matching categories – one tap opens them.
   Keyboard: ↓/↑ move through the choices, Enter picks, Esc closes. Screen readers hear the number of matches. */
import React, { useEffect, useMemo, useState } from 'react';
import { Clock3, TrendingUp, X, Search as SearchIco, ArrowUpRight } from 'lucide-react';
import { search as searchItems } from './catalog';
import { categoryIcon } from './icons';
import { t as tx } from './i18n';

const KEY = 'sh_recent_q';
export const recentSearches = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((x) => typeof x === 'string').slice(0, 6); } catch (e) { return []; } };
export function rememberSearch(q) {
  const v = String(q || '').trim().slice(0, 60);
  if (v.length < 2) return;
  try { localStorage.setItem(KEY, JSON.stringify([v, ...recentSearches().filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 6))); } catch (e) { /* private mode */ }
}
const forget = (q) => { try { localStorage.setItem(KEY, JSON.stringify(recentSearches().filter((x) => x !== q))); } catch (e) { /* */ } };

/** The most common values among in-stock pieces (denomination, signatory, ruler, country), at least 2 pieces each. */
function popular(items) {
  const c = new Map();
  for (const i of items) {
    if (i.inStock === false) continue;
    for (const v of [i.denomination, i.governor, i.ruler, i.country !== 'India' ? i.country : '']) {
      const k = String(v || '').trim();
      if (k.length > 1) c.set(k, (c.get(k) || 0) + 1);
    }
  }
  return [...c.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k);
}

export default function SearchSuggest({ id, q, items, cats, photoUrl, money, onTerm, onCat, onOpen, onClose }) {
  const [recent, setRecent] = useState(recentSearches);
  const [at, setAt] = useState(-1);
  const typed = q.trim();
  const pop = useMemo(() => popular(items || []), [items]);
  const matches = useMemo(() => (typed.length >= 2 ? searchItems(items || [], typed).slice(0, 6) : []), [items, typed]);
  const catHits = useMemo(() => (typed.length >= 2 ? (cats || []).filter((c) => c.toLowerCase().includes(typed.toLowerCase())).slice(0, 3) : []), [cats, typed]);
  // one flat list of choices, for the arrow keys
  const choices = typed.length >= 2
    ? [...matches.map((i) => ({ k: 'p', i })), ...catHits.map((c) => ({ k: 'c', c })), { k: 'all', q: typed }]
    : [...recent.map((r) => ({ k: 't', q: r, recent: true })), ...pop.map((p) => ({ k: 't', q: p })), ...(cats || []).slice(0, 8).map((c) => ({ k: 'c', c }))];
  const pick = (x) => { if (!x) return; if (x.k === 'p') onOpen(x.i); else if (x.k === 'c') onCat(x.c); else onTerm(x.q); };
  useEffect(() => { setAt(-1); }, [typed]);
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(choices.length - 1, a + 1)); }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(-1, a - 1)); }
      if (e.key === 'Enter' && at >= 0) { e.preventDefault(); pick(choices[at]); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  if (!choices.length) return null;
  const opt = (x, n, body) => (
    <li key={n} role="option" id={`${id}-o${n}`} aria-selected={at === n}>
      <button type="button" className={'ssg-row' + (at === n ? ' on' : '')} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(x)} tabIndex={-1}>{body}</button>
    </li>
  );
  let n = -1;
  return (
    <div className="ssg" id={id} onMouseDown={(e) => { if (e.target === e.currentTarget) e.preventDefault(); }}>
      <p className="sr-only" aria-live="polite">{typed.length >= 2 ? tx('{n} matches', { n: matches.length }) : ''}</p>
      {typed.length >= 2 ? (
        <>
          {matches.length > 0 && <p className="ssg-h">{tx('Pieces')}</p>}
          <ul role="listbox" aria-label={tx('Suggestions')}>
            {matches.map((i) => { n += 1; return opt({ k: 'p', i }, n, (
              <>
                <span className="ssg-pic">{i.photos && i.photos[0] ? <img src={photoUrl(i.shop, i.photos[0], 160)} alt="" width="40" height="40" loading="lazy" decoding="async" /> : <SearchIco size={16} />}</span>
                <span className="ssg-name">{i.name}</span>
                {Number(i.price) > 0 && <span className="ssg-price">{money(i.price, i.cur)}</span>}
              </>
            )); })}
            {catHits.map((c) => { n += 1; const I = categoryIcon(c); return opt({ k: 'c', c }, n, <><span className="ssg-ico"><I size={16} /></span><span className="ssg-name">{c}</span><small className="t-muted">{tx('Category')}</small></>); })}
            {(() => { n += 1; return opt({ k: 'all', q: typed }, n, <><span className="ssg-ico"><SearchIco size={16} /></span><span className="ssg-name">{tx('See all results for “{q}”', { q: typed })}</span><ArrowUpRight size={16} aria-hidden="true" /></>); })()}
          </ul>
        </>
      ) : (
        <>
          {recent.length > 0 && <p className="ssg-h">{tx('Recent searches')}</p>}
          {recent.length > 0 && (
            <ul role="listbox" aria-label={tx('Recent searches')} className="ssg-chips">
              {recent.map((r) => { n += 1; const me = n; return (
                <li key={'r' + r} role="option" id={`${id}-o${me}`} aria-selected={at === me} className="ssg-chip-li">
                  <button type="button" className={'ssg-chip' + (at === me ? ' on' : '')} onMouseDown={(e) => e.preventDefault()} onClick={() => onTerm(r)} tabIndex={-1}><Clock3 size={14} aria-hidden="true" />{r}</button>
                  <button type="button" className="ssg-x" aria-label={tx('Remove {name}', { name: r })} onMouseDown={(e) => e.preventDefault()} onClick={() => { forget(r); setRecent(recentSearches()); }}><X size={13} /></button>
                </li>
              ); })}
            </ul>
          )}
          {pop.length > 0 && <p className="ssg-h">{tx('Popular')}</p>}
          {pop.length > 0 && (
            <ul role="listbox" aria-label={tx('Popular')} className="ssg-chips">
              {pop.map((p) => { n += 1; const me = n; return (
                <li key={'p' + p} role="option" id={`${id}-o${me}`} aria-selected={at === me}>
                  <button type="button" className={'ssg-chip' + (at === me ? ' on' : '')} onMouseDown={(e) => e.preventDefault()} onClick={() => onTerm(p)} tabIndex={-1}><TrendingUp size={14} aria-hidden="true" />{p}</button>
                </li>
              ); })}
            </ul>
          )}
          {(cats || []).length > 0 && <p className="ssg-h">{tx('Categories')}</p>}
          <ul role="listbox" aria-label={tx('Categories')} className="ssg-cats">
            {(cats || []).slice(0, 8).map((c) => { n += 1; const I = categoryIcon(c); return opt({ k: 'c', c }, n, <><span className="ssg-ico"><I size={16} /></span><span className="ssg-name">{c}</span></>); })}
          </ul>
        </>
      )}
    </div>
  );
}
