import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Search, Package, BookUser, ShoppingBag, ReceiptText, CornerDownLeft, Clock3, X } from 'lucide-react';
import { useApp } from './store';
import { get } from './api';
import { visibleNav, fuzzyScore, groupOf } from './lib/nav';
import { isApp } from './native';

const RECENT = 'sh_cmd_recent';
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch (e) { return []; } };
const remember = (r) => { try { localStorage.setItem(RECENT, JSON.stringify([{ to: r.to, label: r.label, kind: r.kind }, ...recent().filter((x) => x.to !== r.to)].slice(0, 6))); } catch (e) { /* private mode */ } };

let openFn = null;
/** Opens the palette from anywhere (a button, the More page). */
export function openPalette() { if (openFn) openFn(); }

/** Ctrl/Cmd-K: search pages, actions and records; Enter goes there. */
export function CommandPalette() {
  const { me, can, sees } = useApp();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [recs, setRecs] = useState([]);
  const [loading, setLoading] = useState(false);
  const input = useRef(null);
  const back = useRef(null);
  openFn = () => { back.current = document.activeElement; setOpen(true); };

  useEffect(() => {
    const onKey = (e) => {
      // pages can nest a layout inside a layout: only the first palette that sees the key reacts
      if (e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); back.current = document.activeElement; setOpen((x) => !x); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (open) { setQ(''); setSel(0); setRecs([]); setTimeout(() => input.current?.focus(), 0); }
    else if (back.current && back.current.focus) back.current.focus();
  }, [open]);

  const ctx = { me, can, sees, isApp: isApp() };
  const pages = useMemo(() => (me?.business || me?.user?.is_admin ? visibleNav(ctx) : []), [me]); // eslint-disable-line react-hooks/exhaustive-deps

  // records: products, parties, orders and bills, searched on the server (after a short pause)
  useEffect(() => {
    if (!open || q.trim().length < 2 || !me?.business) { setRecs([]); return undefined; }
    let live = true;
    setLoading(true);
    const t = setTimeout(async () => {
      const term = encodeURIComponent(q.trim());
      const safe = (p) => p.catch(() => []);
      const [items, parties, orders, bills] = await Promise.all([
        sees('/items') ? safe(get(`/items?q=${term}&limit=6`)) : [],
        sees('/khata') ? safe(get(`/parties?q=${term}`)) : [],
        sees('/orders') ? safe(get(`/orders?q=${term}&limit=5`)) : [],
        sees('/bills') ? safe(get(`/txns?q=${term}&limit=5`)) : []
      ]);
      if (!live) return;
      setRecs([
        ...(items || []).slice(0, 6).map((i) => ({ kind: 'Products', icon: Package, label: i.name, sub: [i.code, i.year_series, i.grade].filter(Boolean).join(' · '), to: `/items/${i.id}` })),
        ...(parties || []).slice(0, 5).map((p) => ({ kind: 'Customers & suppliers', icon: BookUser, label: p.name, sub: p.phone || '', to: `/khata/${p.id}` })),
        ...(orders || []).slice(0, 5).map((o) => ({ kind: 'Orders', icon: ShoppingBag, label: `${o.number} · ${o.name || ''}`, sub: o.status, to: `/orders/${o.id}` })),
        ...(bills || []).slice(0, 5).map((b) => ({ kind: 'Bills', icon: ReceiptText, label: `${b.number} · ${b.party_name || ''}`, sub: b.date ? String(b.date).slice(0, 10) : '', to: `/bills/${b.id}` }))
      ]);
      setLoading(false);
    }, 180);
    return () => { live = false; clearTimeout(t); };
  }, [q, open]); // eslint-disable-line react-hooks/exhaustive-deps

  const results = useMemo(() => {
    if (!q.trim()) {
      const r = recent().map((x) => ({ ...x, kind: 'Recent', icon: Clock3 }));
      const sugg = pages.filter((p) => ['/items/new', '/bills/new', '/orders', '/items', '/guide'].includes(p.to)).map((p) => ({ kind: 'Suggested', icon: p.icon, label: p.label, sub: p.desc, to: p.to }));
      return [...r, ...sugg];
    }
    const pg = pages.map((p) => ({ p, s: fuzzyScore(q, `${p.label} ${p.desc} ${p.keys || ''} ${groupOf(p.group)?.label}`) }))
      .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 10)
      .map(({ p }) => ({ kind: p.action ? 'Actions' : 'Pages', icon: p.icon, label: p.label, sub: `${groupOf(p.group)?.label} · ${p.desc}`, to: p.to, external: p.external }));
    return [...pg.filter((x) => x.kind === 'Actions'), ...pg.filter((x) => x.kind === 'Pages'), ...recs];
  }, [q, pages, recs]);
  useEffect(() => { if (sel >= results.length) setSel(0); }, [results.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  const go = (r) => {
    if (!r) return;
    remember(r);
    setOpen(false);
    if (r.external) window.location.assign(r.to); else nav(r.to);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(results.length - 1, s + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); go(results[sel]); }
  };
  let lastKind = null;
  return createPortal(
    <div className="cmdk-back" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label="Search pages, actions and records" onKeyDown={onKey}>
        <div className="cmdk-in">
          <Search size={18} aria-hidden="true" />
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder="Search pages, actions, products, orders, customers…"
            role="combobox" aria-expanded="true" aria-controls="cmdk-list" aria-activedescendant={results[sel] ? `cmdk-${sel}` : undefined} aria-autocomplete="list" />
          {loading && <span className="spin" aria-hidden="true" />}
          <button type="button" className="cmdk-x" aria-label="Close" onClick={() => setOpen(false)}><X size={18} /></button>
        </div>
        <ul className="cmdk-list" id="cmdk-list" role="listbox">
          {results.length === 0 && <li className="cmdk-empty">{q.trim().length < 2 ? 'Type to search.' : loading ? 'Searching…' : `Nothing found for “${q}”.`}</li>}
          {results.map((r, k) => {
            const head = r.kind !== lastKind ? (lastKind = r.kind) : null;
            const Icon = r.icon || Search;
            return (
              <React.Fragment key={r.kind + r.to + k}>
                {head && <li className="cmdk-group" role="presentation">{head}</li>}
                <li id={`cmdk-${k}`} role="option" aria-selected={k === sel} className={'cmdk-item' + (k === sel ? ' on' : '')} onMouseEnter={() => setSel(k)} onClick={() => go(r)}>
                  <Icon size={17} aria-hidden="true" />
                  <span className="grow"><b>{r.label}</b>{r.sub && <small>{r.sub}</small>}</span>
                  {k === sel && <CornerDownLeft size={15} aria-hidden="true" />}
                </li>
              </React.Fragment>
            );
          })}
        </ul>
        <div className="cmdk-foot"><kbd>↑</kbd><kbd>↓</kbd> move · <kbd>Enter</kbd> open · <kbd>Esc</kbd> close · <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd> anywhere</div>
      </div>
    </div>,
    document.body
  );
}
