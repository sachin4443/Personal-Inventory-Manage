import React, { useMemo, useState } from 'react';
import BrandWordmark from '../lib/BrandWordmark';
import { Link } from 'react-router-dom';
import { ChevronRight, ExternalLink, Search } from 'lucide-react';
import { Layout, TopBar } from '../components';
import { useApp } from '../store';
import { GROUPS, visibleNav } from '../lib/nav';
import { GUIDE, GUIDE_LANGS } from '../lib/guide';
import { isApp } from '../native';
import { Seg } from '../ui';

const LANG_KEY = 'sh_guide_lang';

/** Help → User guide: every feature and common workflow, in English, Hindi and Hinglish (choice remembered). */
export function HelpGuide() {
  const [lang, setLang] = useState(() => { try { return localStorage.getItem(LANG_KEY) || 'en'; } catch (e) { return 'en'; } });
  const [q, setQ] = useState('');
  const pick = (l) => { setLang(l); try { localStorage.setItem(LANG_KEY, l); } catch (e) { /* */ } };
  const { settings } = useApp();
  const list = GUIDE.filter((g) => !q || (g.title[lang] + ' ' + g.steps[lang].join(' ')).toLowerCase().includes(q.toLowerCase()));
  return (
    <Layout>
      <TopBar title="User guide" back="/more" />
      <div className="page narrow guide" lang={lang === 'hi' ? 'hi' : 'en'}>
        {/* the live brand logo – the same file as the favicons, the app bar and Admin → Branding */}
        <div className="guide-head"><img src={`/brand/logo.png?v=${settings?.branding?.logoVersion || 0}`} alt="" width="64" height="64" /><div><BrandWordmark name={settings?.branding?.appName || '369numis'} /><span>{lang === 'hi' ? 'उपयोग गाइड' : lang === 'hl' ? 'User guide – kaise use karein' : 'User guide'}</span></div></div>
        <div className="flex gap mb wrap" style={{ alignItems: 'center' }}>
          <div className="grow"><Seg value={lang} onChange={pick} options={GUIDE_LANGS.map((l) => ({ value: l.id, label: l.label }))} /></div>
          <a className="btn small secondary" href="/docs/user-guide.pdf" target="_blank" rel="noopener"><ExternalLink size={15} />PDF guide</a>
        </div>
        <div className="input-icon mb"><Search size={16} aria-hidden="true" /><input className="input" aria-label="Search the guide" value={q} onChange={(e) => setQ(e.target.value)} placeholder={lang === 'hi' ? 'गाइड में खोजें…' : lang === 'hl' ? 'Guide mein search karein…' : 'Search the guide…'} /></div>
        {settings?.library?.enabled !== false && (
          <Link to="/library" className="card pad mb guide-lib">
            <img src="/api/library/british-india/page/1" alt="" width="62" height="88" loading="lazy" />
            <span><b>{lang === 'hi' ? '369 Numis प्राइस गाइड' : lang === 'hl' ? '369 Numis Price Guides' : '369 Numis price guides'}</b>
              <small>{lang === 'hi' ? 'ब्रिटिश इंडिया और रिपब्लिक इंडिया सिक्के: हर साल, टकसाल और हालत के दाम। खोजें या पढ़ें।' : lang === 'hl' ? 'British India aur Republic India coins: har saal, mint aur condition ke daam. Search kijiye ya padhiye.' : 'British India and Republic India coins: prices for every year, mint and condition. Search or read.'}</small></span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        )}
        <nav className="guide-toc card pad mb" aria-label="Topics">
          {list.map((g) => <a key={g.id} href={'#g-' + g.id}>{g.title[lang]}</a>)}
        </nav>
        {list.map((g) => (
          <section key={g.id} id={'g-' + g.id} className="card pad mb guide-topic">
            <h2>{g.title[lang]}</h2>
            <ol>{g.steps[lang].map((s, k) => <li key={k}>{s}</li>)}</ol>
            {g.to && <Link className="btn small secondary" to={g.to}>{lang === 'hi' ? 'यह स्क्रीन खोलें' : lang === 'hl' ? 'Ye screen kholein' : 'Open this screen'}<ChevronRight size={15} /></Link>}
          </section>
        ))}
        {!list.length && <p className="t-muted">{lang === 'hi' ? 'कुछ नहीं मिला।' : lang === 'hl' ? 'Kuch nahi mila.' : 'Nothing found.'}</p>}
      </div>
    </Layout>
  );
}

/** Help → Site map: the whole app as a clickable tree, drawn from the same list as the menu (never out of date). */
export function SiteMap() {
  const { me, can, sees } = useApp();
  const items = useMemo(() => visibleNav({ me, can, sees, isApp: isApp() }), [me]); // eslint-disable-line react-hooks/exhaustive-deps
  const publicPages = [
    { to: '/', label: 'Shop home (public)' }, { to: '/partner', label: 'Sell with us & plans' }, { to: '/help', label: 'Help & FAQ' }, { to: '/contact', label: 'Contact us' },
    { to: '/terms', label: 'Terms, returns, shipping & privacy' }, { to: '/learn', label: 'Learn (articles)' }, { to: '/app', label: 'Android app' }
  ];
  return (
    <Layout>
      <TopBar title="Site map" back="/more" />
      <div className="page sitemap">
        <p className="small t-muted">Every screen you can open, grouped like the menu. Press Ctrl + K to search instead.</p>
        <ul className="tree" role="tree" aria-label="App screens">
          {GROUPS.map((g) => {
            const list = items.filter((n) => n.group === g.id);
            if (!list.length) return null;
            return (
              <li key={g.id} role="treeitem" aria-expanded="true" aria-selected="false">
                <span className="tree-group"><g.icon size={18} aria-hidden="true" />{g.label} <small>{list.length}</small></span>
                <ul role="group">
                  {list.map((n) => (
                    <li key={n.to} role="treeitem" aria-selected="false">
                      {n.external ? <a href={n.to}><n.icon size={16} aria-hidden="true" /><b>{n.label}</b><small>{n.desc}</small></a>
                        : <Link to={n.to}><n.icon size={16} aria-hidden="true" /><b>{n.label}</b><small>{n.desc}</small></Link>}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
          <li role="treeitem" aria-expanded="true" aria-selected="false">
            <span className="tree-group">Public website</span>
            <ul role="group">{publicPages.map((p) => <li key={p.to} role="treeitem" aria-selected="false"><a className="plain" href={p.to}><b>{p.label}</b><small>{p.to}</small></a></li>)}</ul>
          </li>
        </ul>
      </div>
    </Layout>
  );
}
