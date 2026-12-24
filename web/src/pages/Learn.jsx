import React, { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BookOpen, ChevronRight } from 'lucide-react';
import { get } from '../api';
import { useApp } from '../store';
import { Spinner, useLoad } from '../ui';
import { PlainTop } from '../components';
import { RichText } from './InfoPages';

const when = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** /learn – the articles the admin published (Admin → SEO & Google → Articles). */
export function LearnList() {
  const { settings } = useApp();
  const d = useLoad(() => get('/learn'), []);
  const name = settings?.branding?.appName || '';
  useEffect(() => { document.title = `Learn – Coin & Banknote Collecting Articles | ${name}`; window.scrollTo(0, 0); }, [name]);
  return (
    <div className="info-page">
      <PlainTop title="Learn" />
      <main className="info-body">
        <h1 className="learn-h1">Learn about coins &amp; banknotes</h1>
        {!d.data && !d.error && <Spinner />}
        {d.data && d.data.length === 0 && (
          <div className="card pad center"><BookOpen size={36} className="t-muted" /><p>Articles are on their way. Meanwhile, see the <Link to="/corner">Collector's Corner</Link>.</p></div>
        )}
        <div className="learn-list">
          {(d.data || []).map((a) => (
            <Link key={a.slug} to={`/learn/${a.slug}`} className="learn-card card">
              <span><b>{a.title}</b>{a.description && <small>{a.description}</small>}<em>{[a.author, when(a.published_at)].filter(Boolean).join(' · ')}</em></span>
              <ChevronRight size={18} />
            </Link>
          ))}
        </div>
      </main>
      <div className="center mt mb"><Link className="btn secondary" to="/">Back to shop</Link></div>
    </div>
  );
}

/** /learn/:slug – one article, with its author, dates and sources. */
export function LearnArticle() {
  const { slug } = useParams();
  const { settings } = useApp();
  const d = useLoad(() => get('/learn/' + slug), [slug]);
  const a = d.data;
  const name = settings?.branding?.appName || '';
  useEffect(() => { if (a) document.title = `${a.title} | ${name}`; window.scrollTo(0, 0); }, [a, name]);
  return (
    <div className="info-page">
      <PlainTop title="Learn" back="/learn" />
      <main className="info-body card pad">
        {d.error ? <p><b>{d.error.message}</b> <Link to="/learn">See all articles</Link></p> : !a ? <Spinner /> : (
          <article>
            <h1 className="learn-h1">{a.title}</h1>
            <div className="tiny t-muted mb">{[a.author && `By ${a.author}`, a.published_at && `Published ${when(a.published_at)}`, a.updated_at && `Updated ${when(a.updated_at)}`].filter(Boolean).join(' · ')}</div>
            <RichText text={a.body} />
            {a.sources && <><h2 className="learn-src">Sources</h2><RichText text={a.sources} /></>}
          </article>
        )}
      </main>
      <div className="center mt mb"><Link className="btn secondary" to="/learn">All articles</Link> <Link className="btn secondary" to="/">Shop</Link></div>
    </div>
  );
}
