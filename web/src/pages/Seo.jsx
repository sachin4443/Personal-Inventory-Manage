import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Plus, Trash2, Search, Copy } from 'lucide-react';
import { get, post, put, del } from '../api';
import { Layout, TopBar } from '../components';
import { Spinner, ErrorBox, useLoad, useToast, useConfirm, Btn, Input, Select, Switch, Seg, useAction, Sheet } from '../ui';
import { dateTime } from '../format';

const KINDS = [['resource', 'Resource page'], ['guest', 'Guest article'], ['broken', 'Broken link'], ['mention', 'Unlinked mention'], ['pr', 'Digital PR / interview'],
  ['association', 'Association / club'], ['directory', 'Relevant directory'], ['competitor-gap', 'Competitor gap'], ['other', 'Other']];
const STATUSES = [['idea', 'Idea'], ['contacted', 'Contacted'], ['replied', 'Replied'], ['won', 'Link won'], ['lost', 'Link lost'], ['rejected', 'Said no']];
const label = (list, k) => (list.find((x) => x[0] === k) || [k, k])[1];
const scoreCls = (n) => (n >= 80 ? 'ok' : n >= 55 ? 'mid' : 'bad');

/** Admin → SEO & Google: setup, product health, change record, backlink outreach, Learn articles. */
export function AdminSeo() {
  const [tab, setTab] = useState('setup');
  return (
    <Layout>
      <TopBar title="SEO & Google" back="/admin" />
      <div className="page">
        <Seg value={tab} onChange={setTab} options={[{ value: 'setup', label: 'Setup' }, { value: 'health', label: 'Health' }, { value: 'changes', label: 'Changes' }, { value: 'links', label: 'Backlinks' }, { value: 'articles', label: 'Articles' }]} />
        <div className="mt">
          {tab === 'setup' && <SeoSetup />}
          {tab === 'health' && <SeoHealth />}
          {tab === 'changes' && <SeoChanges />}
          {tab === 'links' && <SeoOutreach />}
          {tab === 'articles' && <SeoArticles />}
        </div>
      </div>
    </Layout>
  );
}

function CopyLink({ url, text }) {
  const toast = useToast();
  return (
    <div className="seo-row">
      <div><b>{text}</b><div className="seo-url"><a href={url} target="_blank" rel="noreferrer">{url}</a></div></div>
      <button className="icon-btn" aria-label={'Copy ' + text} onClick={() => { navigator.clipboard?.writeText(url); toast('Copied', 'ok'); }}><Copy size={17} /></button>
    </div>
  );
}

function SeoSetup() {
  const d = useLoad(() => get('/admin/seo'), []);
  const [f, setF] = useState(null);
  const [busy, run] = useAction();
  useEffect(() => { if (d.data && !f) setF(d.data.settings); }, [d.data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (d.error) return <ErrorBox error={d.error} onRetry={d.reload} />;
  if (!d.data || !f) return <Spinner />;
  const s = d.data.summary;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <div className="seo-kpis">
        <div><b>{s.published}</b><span>Public products (all in the sitemap)</span></div>
        <div><b>{s.eligibleForShopping}</b><span>In the Google Shopping feed</span></div>
        <div><b>{s.average}</b><span>Average SEO score</span></div>
        <div><b>{s.good}</b><span>Products scoring 80+</span></div>
      </div>
      <p className="small t-muted mt">How many pages Google has actually indexed is shown only in Google Search Console (Pages → Indexed); this site cannot see it.</p>

      <div className="card pad mt">
        <h3 className="mt0">1. Google Search Console</h3>
        <p className="small t-muted">search.google.com/search-console → Add property → URL prefix <b>{d.data.links.sitemap.replace('/sitemap.xml', '')}</b> → HTML tag. Paste the tag (or only its code) here and save, then press Verify there. After that: Sitemaps → add <b>sitemap.xml</b>.</p>
        <Input label="Google verification code" value={f.googleVerify} onChange={set('googleVerify')} placeholder='<meta name="google-site-verification" content="…">' />
        <Input label="Bing Webmaster verification code (optional)" value={f.bingVerify} onChange={set('bingVerify')} placeholder='msvalidate.01 code' />
        <h3>2. Google Analytics 4</h3>
        <p className="small t-muted">analytics.google.com → Admin → Data streams → Web → Measurement ID. Loaded only on the shop pages, never in the back office. Orders send a <b>generate_lead</b> event (mark it as a key event in GA4).</p>
        <Input label="GA4 measurement ID" value={f.ga4} onChange={set('ga4')} placeholder="G-XXXXXXXXXX" />
        <h3>3. Home page in Google</h3>
        <Input label="Title (empty = automatic)" value={f.homeTitle} onChange={set('homeTitle')} maxLength={90} hint={`${(f.homeTitle || '').length}/90 · about 60 characters show in Google`} />
        <Input as="textarea" rows={3} label="Description (empty = automatic)" value={f.homeDescription} onChange={set('homeDescription')} maxLength={300} hint={`${(f.homeDescription || '').length}/300 · about 155 characters show in Google`} />
        <Switch checked={f.feed !== false} onChange={(feed) => setF({ ...f, feed })} label="Google Merchant Center product feed" hint="Products with a photo and a rupee price, updated by itself." />
        <Btn busy={busy} onClick={async () => { const r = await run(() => put('/admin/seo', f), 'Saved'); if (r) { setF(null); d.reload(); } }}>Save</Btn>
      </div>

      <div className="card pad mt">
        <h3 className="mt0">Addresses for Google</h3>
        <CopyLink url={d.data.links.sitemap} text="Sitemap (products, photos, collections, articles)" />
        <CopyLink url={d.data.links.feed} text="Merchant Center feed (Products → Feeds → Scheduled fetch)" />
        <CopyLink url={d.data.links.robots} text="robots.txt" />
        <h4>Collection pages</h4>
        {d.data.collections.map((c) => <CopyLink key={c.url} url={c.url} text={c.name} />)}
      </div>
    </>
  );
}

function SeoHealth() {
  const d = useLoad(() => get('/admin/seo/products'), []);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('low');
  if (d.error) return <ErrorBox error={d.error} onRetry={d.reload} />;
  if (!d.data) return <Spinner />;
  const list = d.data.filter((x) => (only === 'low' ? x.score < 80 : true) && (!q || x.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <p className="small t-muted">Each public product gets a score out of 100 from what search engines and buyers need: photos of both sides, a description, price, country, year, category and a name of its own. Fix the lowest first.</p>
      <Input icon={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a product" />
      <Seg value={only} onChange={setOnly} options={[{ value: 'low', label: `Needs work (${d.data.filter((x) => x.score < 80).length})` }, { value: 'all', label: `All (${d.data.length})` }]} />
      <div className="card pad mt">
        {list.length === 0 && <p className="t-muted">Nothing to fix here.</p>}
        {list.slice(0, 400).map((x) => (
          <div className="seo-row" key={x.shop + x.id}>
            <span className={'seo-score ' + scoreCls(x.score)}>{x.score}</span>
            <div>
              <b>{x.name}</b> <span className="tiny t-muted">· {x.seller}</span>
              <div className="seo-issues">{x.issues.map((i) => <span key={i.k}>{i.t}</span>)}</div>
              <div className="seo-url"><a href={x.url} target="_blank" rel="noreferrer">{x.url}</a></div>
            </div>
            {x.platform ? <Link className="btn small secondary" to={`/items/${x.id}/edit`}>Edit</Link> : <span className="tiny t-muted">Partner's product</span>}
          </div>
        ))}
      </div>
    </>
  );
}

function SeoChanges() {
  const d = useLoad(() => get('/admin/seo/changes'), []);
  if (d.error) return <ErrorBox error={d.error} onRetry={d.reload} />;
  if (!d.data) return <Spinner />;
  return (
    <>
      <p className="small t-muted">Every change of a product's name (its web address) or description. Old addresses keep working: they send visitors and Google to the new one (301). If a change hurt search traffic, edit the product back.</p>
      <div className="card pad">
        {d.data.length === 0 && <p className="t-muted">No changes yet.</p>}
        {d.data.map((c) => (
          <div className="seo-row" key={c.id}>
            <div>
              <b>{c.field === 'name' ? 'Name / address' : 'Description'}</b> <span className="tiny t-muted">· {c.seller}{c.by_name ? ` · by ${c.by_name}` : ''} · {dateTime(c.created_at)}</span>
              <div className="small"><s className="t-muted">{c.old_value.slice(0, 160) || '(empty)'}</s></div>
              <div className="small">{c.new_value.slice(0, 160) || '(empty)'}</div>
              {c.oldUrl && <div className="seo-url">{c.oldUrl} → {c.newUrl}</div>}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

const blankOut = { site: '', pageUrl: '', kind: 'resource', contact: '', status: 'idea', targetPage: '', linkUrl: '', anchor: '', contactedOn: '', followUpOn: '', notes: '' };
const fromRow = (r) => ({ site: r.site, pageUrl: r.page_url, kind: r.kind, contact: r.contact, status: r.status, targetPage: r.target_page, linkUrl: r.link_url, anchor: r.anchor,
  contactedOn: r.contacted_on ? String(r.contacted_on).slice(0, 10) : '', followUpOn: r.follow_up_on ? String(r.follow_up_on).slice(0, 10) : '',
  wonOn: r.won_on ? String(r.won_on).slice(0, 10) : '', lostOn: r.lost_on ? String(r.lost_on).slice(0, 10) : '', notes: r.notes });

function SeoOutreach() {
  const d = useLoad(() => get('/admin/seo/outreach'), []);
  const [edit, setEdit] = useState(null);
  const [fs, setFs] = useState('');
  const [busy, run] = useAction();
  const confirm = useConfirm();
  if (d.error) return <ErrorBox error={d.error} onRetry={d.reload} />;
  if (!d.data) return <Spinner />;
  const s = d.data.summary;
  const rows = d.data.rows.filter((r) => !fs || r.status === fs);
  const set = (k) => (e) => setEdit({ ...edit, [k]: e.target.value });
  const save = async () => {
    const r = await run(() => (edit.id ? put('/admin/seo/outreach/' + edit.id, edit) : post('/admin/seo/outreach', edit)), 'Saved');
    if (r) { setEdit(null); d.reload(); }
  };
  return (
    <>
      <p className="small t-muted">Your list of websites to earn links from: numismatic societies, collector blogs, history and museum resources, coin and note publications. Only genuine, relevant links – no paid links, link farms or spam.</p>
      <div className="seo-kpis">
        <div><b>{s.won}</b><span>Links won</span></div>
        <div><b>{s.referringDomains}</b><span>Referring websites</span></div>
        <div><b>{s.waiting}</b><span>Waiting for a reply</span></div>
        <div><b>{s.followUpDue}</b><span>Follow-ups due</span></div>
        <div><b>{s.lost}</b><span>Links lost</span></div>
      </div>
      <div className="flex gap mt">
        <Select value={fs} onChange={(e) => setFs(e.target.value)} options={[{ value: '', label: `All (${s.total})` }, ...STATUSES.map(([value, l]) => ({ value, label: l }))]} />
        <Btn onClick={() => setEdit({ ...blankOut })}><Plus size={16} />Add website</Btn>
      </div>
      <div className="card pad mt">
        {rows.length === 0 && <p className="t-muted">Nothing here yet. Add the first website you plan to contact.</p>}
        {rows.map((r) => (
          <div className="seo-row" key={r.id}>
            <div>
              <b>{r.site}</b> <span className="tiny t-muted">· {label(KINDS, r.kind)} · {label(STATUSES, r.status)}</span>
              {r.target_page && <div className="seo-url">Our page: {r.target_page}</div>}
              {r.link_url && <div className="seo-url">Link at: <a href={r.link_url} target="_blank" rel="noreferrer">{r.link_url} <ExternalLink size={11} /></a>{r.anchor ? ` · “${r.anchor}”` : ''}</div>}
              {r.follow_up_on && ['contacted', 'replied'].includes(r.status) && <div className="tiny">Follow up on {String(r.follow_up_on).slice(0, 10)}</div>}
              {r.notes && <div className="tiny t-muted">{r.notes.slice(0, 200)}</div>}
            </div>
            <button className="btn small secondary" onClick={() => setEdit({ id: r.id, ...fromRow(r) })}>Edit</button>
          </div>
        ))}
      </div>
      {edit && (
        <Sheet title={edit.id ? 'Edit website' : 'Add website'} onClose={() => setEdit(null)}>
          <Input label="Website" value={edit.site} onChange={set('site')} placeholder="example.org" />
          <Input label="Their page (where the link would be)" value={edit.pageUrl} onChange={set('pageUrl')} />
          <Select label="Type" value={edit.kind} onChange={set('kind')} options={KINDS.map(([value, l]) => ({ value, label: l }))} />
          <Select label="Status" value={edit.status} onChange={set('status')} options={STATUSES.map(([value, l]) => ({ value, label: l }))} />
          <Input label="Contact (name / email)" value={edit.contact} onChange={set('contact')} />
          <Input label="Our page to link to" value={edit.targetPage} onChange={set('targetPage')} placeholder="https://369numis.shop/corner" />
          <Input label="Link found at (when won)" value={edit.linkUrl} onChange={set('linkUrl')} />
          <Input label="Link text" value={edit.anchor} onChange={set('anchor')} placeholder="369numis" hint="Natural text such as the brand name – not keyword-stuffed." />
          <Input type="date" label="Contacted on" value={edit.contactedOn} onChange={set('contactedOn')} />
          <Input type="date" label="Follow up on" value={edit.followUpOn} onChange={set('followUpOn')} />
          <Input as="textarea" rows={3} label="Notes" value={edit.notes} onChange={set('notes')} />
          <div className="flex gap">
            <Btn busy={busy} disabled={!edit.site.trim()} onClick={save}>Save</Btn>
            {edit.id && <Btn className="ghost t-red" onClick={async () => { if (await confirm({ title: 'Remove this website?', danger: true, ok: 'Remove' })) { await run(() => del('/admin/seo/outreach/' + edit.id), 'Removed'); setEdit(null); d.reload(); } }}><Trash2 size={16} />Remove</Btn>}
          </div>
        </Sheet>
      )}
    </>
  );
}

const blankArt = { title: '', slug: '', description: '', body: '', author: '', sources: '', published: false };
function SeoArticles() {
  const d = useLoad(() => get('/admin/seo/articles'), []);
  const [edit, setEdit] = useState(null);
  const [busy, run] = useAction();
  const confirm = useConfirm();
  if (d.error) return <ErrorBox error={d.error} onRetry={d.reload} />;
  if (!d.data) return <Spinner />;
  const set = (k) => (e) => setEdit({ ...edit, [k]: e.target.value });
  const open = async (id) => { const a = await run(() => get('/admin/seo/articles/' + id)); if (a) setEdit(a); };
  const save = async () => {
    const r = await run(() => (edit.id ? put('/admin/seo/articles/' + edit.id, edit) : post('/admin/seo/articles', edit)), edit.published ? 'Saved and published' : 'Saved as a draft');
    if (r) { setEdit(null); d.reload(); }
  };
  return (
    <>
      <p className="small t-muted">Articles appear at <a href="/learn" target="_blank" rel="noreferrer">/learn</a> with the author, dates and sources, and go into the sitemap. Check every historical fact before publishing; list your sources.</p>
      <Btn onClick={() => setEdit({ ...blankArt })}><Plus size={16} />New article</Btn>
      <div className="card pad mt">
        {d.data.length === 0 && <p className="t-muted">No articles yet.</p>}
        {d.data.map((a) => (
          <div className="seo-row" key={a.id}>
            <div><b>{a.title}</b> <span className="tiny t-muted">· {a.published ? 'Published' : 'Draft'} · {a.chars} characters</span><div className="seo-url">/learn/{a.slug}</div></div>
            <button className="btn small secondary" onClick={() => open(a.id)}>Edit</button>
          </div>
        ))}
      </div>
      {edit && (
        <Sheet title={edit.id ? 'Edit article' : 'New article'} onClose={() => setEdit(null)}>
          <Input label="Title" value={edit.title} onChange={set('title')} maxLength={140} />
          <Input label="Address (empty = from the title)" value={edit.slug} onChange={set('slug')} placeholder="history-of-british-india-coins" />
          <Input as="textarea" rows={2} label="Short description (shown in Google)" value={edit.description} onChange={set('description')} maxLength={300} />
          <Input as="textarea" rows={12} label="Article" value={edit.body} onChange={set('body')} hint="# Heading, - list item, **bold** (the same as the Help page)." />
          <Input label="Author" value={edit.author} onChange={set('author')} />
          <Input as="textarea" rows={3} label="Sources" value={edit.sources} onChange={set('sources')} hint="Books, catalogues, museum or RBI pages you used." />
          <Switch checked={!!edit.published} onChange={(published) => setEdit({ ...edit, published })} label="Published" hint="Off = a draft only you can see." />
          <div className="flex gap">
            <Btn busy={busy} disabled={!edit.title.trim()} onClick={save}>Save</Btn>
            {edit.id && <Btn className="ghost t-red" onClick={async () => { if (await confirm({ title: 'Delete this article?', danger: true, ok: 'Delete' })) { await run(() => del('/admin/seo/articles/' + edit.id), 'Deleted'); setEdit(null); d.reload(); } }}><Trash2 size={16} />Delete</Btn>}
          </div>
        </Sheet>
      )}
    </>
  );
}
