import React, { useState } from 'react';
import BrandWordmark from '../lib/BrandWordmark';
import { Link, useNavigate } from 'react-router-dom';
import { Search, Home, SearchX } from 'lucide-react';
import { useApp } from '../store';
import { COLLECTIONS } from '../lib/catalog';

/** The server answers an unknown address with 404 and names it here, so the first screen is "Page not found" (not the login screen). */
export const serverNotFound = (() => {
  try { const el = document.getElementById('sh-settings'); return el ? JSON.parse(el.textContent).notFound || null : null; } catch (e) { return null; }
})();

/** Page not found: search, the collections and a way home. */
export function NotFound({ title = 'Page not found', text = 'This link is wrong or the page has been removed.' }) {
  const nav = useNavigate();
  const { settings } = useApp();
  const [q, setQ] = useState('');
  const name = settings?.branding?.appName || '369numis';
  React.useEffect(() => { document.title = `${title} – ${name}`; }, [title, name]);
  const go = (e) => { e.preventDefault(); nav(q.trim() ? `/?q=${encodeURIComponent(q.trim())}` : '/'); };
  return (
    <div className="shop nf-page">
      <header className="shop-top"><Link to="/" className="icon-btn light" aria-label="Home"><Home size={20} /></Link><Link to="/" className="shop-name"><BrandWordmark name={name} size={24} /></Link></header>
      <main className="shop-body narrow nf-body">
        <SearchX size={44} className="t-muted" aria-hidden="true" />
        <h1>{title}</h1>
        <p className="t-muted">{text}</p>
        <form className="nf-search" role="search" onSubmit={go}>
          <Search size={18} aria-hidden="true" />
          <input type="search" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes, coins, year, serial…" aria-label="Search products" />
          <button className="btn small" type="submit">Search</button>
        </form>
        <h2 className="nf-h2">Browse collections</h2>
        <div className="nr-cats nf-cats">{COLLECTIONS.map((c) => <Link key={c.key} className="cat-chip" to={`/collection/${c.slug}`}>{c.name}</Link>)}</div>
        <Link className="btn mt2" to="/"><Home size={17} /> Go to the home page</Link>
      </main>
    </div>
  );
}
