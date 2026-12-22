import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import {
  Sparkles, Plus, CalendarClock, CheckCircle2, AlertTriangle, FileEdit, Send, Copy, Trash2, Pencil, Link2, Unplug,
  RefreshCw, Package, X, Wand2, Clock, Image as ImageIcon, ShieldCheck, KeyRound, ChevronRight, Bot, SpellCheck, Undo2, Check
} from 'lucide-react';
import { get, post, put, del, api, withBiz, fileUrl } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, ItemPicker } from '../components';
import { Spinner, ErrorBox, Empty, useLoad, useConfirm, useToast, Btn, Input, Select, Switch, Seg, Chips, useAction, Sheet } from '../ui';
import { money, dateTime, relTime, toLocalInput } from '../format';
import { isApp, copyText } from '../native';
import { THEMES, FORMATS, drawPost, canvasToJpeg, loadImg } from '../postDesign';

/* brand marks (lucide has no brand icons) */
function Facebook({ size = 18, className, style }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" className={className} style={{ color: '#1877f2', ...style }} aria-hidden="true"><path fill="currentColor" d="M24 12.07C24 5.4 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z" /></svg>;
}
function Instagram({ size = 18, className, style }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" className={className} style={{ color: '#d6246e', ...style }} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" /><circle cx="12" cy="12" r="4.2" /><circle cx="17.6" cy="6.4" r="1" fill="currentColor" stroke="none" /></svg>;
}

const STATUS = {
  draft: { label: 'Draft', cls: 'blue' },
  scheduled: { label: 'Waiting approval', cls: 'orange' },
  approved: { label: 'Approved', cls: 'green' },
  publishing: { label: 'Publishing…', cls: 'blue' },
  published: { label: 'Published', cls: 'green' },
  partly: { label: 'Partly published', cls: 'orange' },
  failed: { label: 'Failed', cls: 'red' },
  missed: { label: 'Missed – not approved', cls: 'red' },
  cancelled: { label: 'Cancelled', cls: 'red' }
};
const TABS = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'approval', label: 'Needs approval' },
  { value: 'published', label: 'Published' },
  { value: 'problems', label: 'Problems' },
  { value: 'drafts', label: 'Drafts' }
];
const TONES = [
  { value: 'premium', label: 'Premium' }, { value: 'festive', label: 'Festive' }, { value: 'offer', label: 'Offer / sale' },
  { value: 'story', label: 'Story / history' }, { value: 'short', label: 'Short' }
];
const LANGS = [{ value: 'hinglish', label: 'Hinglish' }, { value: 'en', label: 'English' }, { value: 'hi', label: 'हिंदी' }];

export const postImage = (p) => withBiz(`/api/agent/posts/${p.id}/image?v=${p.image_v || ''}`);

export function StatusPill({ status }) {
  const s = STATUS[status] || { label: status, cls: 'blue' };
  return <span className={'pill ' + s.cls}>{s.label}</span>;
}

function Platforms({ list }) {
  return (
    <span className="flex gap-s" style={{ alignItems: 'center' }}>
      {(list || []).includes('facebook') && <Facebook size={15} />}
      {(list || []).includes('instagram') && <Instagram size={15} />}
    </span>
  );
}

/* ---------------- /agent ---------------- */
export function AgentPage() {
  const nav = useNavigate();
  const [tab, setTab] = useState('upcoming');
  const st = useLoad(() => get('/agent/status'), []);
  const list = useLoad(() => get('/agent/posts?tab=' + tab), [tab]);
  const c = st.data?.counts || {};
  const needs = (c.scheduled || 0) + (c.missed || 0);
  const problems = (c.failed || 0) + (c.partly || 0) + (c.missed || 0);
  const acc = st.data?.account;

  return (
    <Layout>
      <TopBar title="AI Agent" back="/more" />
      <div className="page narrow">
        <div className="agent-hero">
          <div className="agent-hero-top">
            <span className="agent-bot"><Bot size={26} /></span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="bold" style={{ fontSize: 18 }}>Social media agent</div>
              <div className="small" style={{ opacity: 0.85 }}>Makes product posts, writes captions, and publishes them to Facebook and Instagram at your time – after your approval.</div>
            </div>
          </div>
          <div className="agent-hero-actions">
            <button className="btn agent-cta" onClick={() => nav('/agent/new?auto=1')}><Wand2 size={18} />Make one for me</button>
            <button className="btn agent-ghost" onClick={() => nav('/agent/new')}><Plus size={18} />New post</button>
          </div>
        </div>

        <Link to="/agent/descriptions" className="card pad agent-desc-card mt">
          <span className="icon-circle c-purple"><SpellCheck size={20} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="bold">Check product descriptions</div>
            <div className="small t-muted">AI reads all descriptions and suggests corrections. Nothing changes until you approve – and every change can be undone.</div>
          </div>
          <ChevronRight size={18} className="t-muted" />
        </Link>

        {st.data && (
          <div className="agent-stats mt">
            <Link to="/agent/connections" className="card pad agent-stat">
              <div className="flex gap" style={{ alignItems: 'center' }}>
                <span className={'icon-circle ' + (acc?.connected ? 'c-green' : 'c-orange')}><Link2 size={18} /></span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="small t-muted">Facebook & Instagram</div>
                  <div className="bold ellipsis">{acc?.connected ? acc.fbPageName + (acc.igUsername ? ' · @' + acc.igUsername : '') : 'Not connected – tap to connect'}</div>
                </div>
                <ChevronRight size={18} className="t-muted" />
              </div>
            </Link>
            <div className="card pad agent-stat">
              <div className="flex gap" style={{ alignItems: 'center' }}>
                <span className={'icon-circle ' + (st.data.ai.configured ? 'c-purple' : 'c-blue')}><Sparkles size={18} /></span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="small t-muted">Caption writer</div>
                  <div className="bold ellipsis">{st.data.ai.configured ? st.data.ai.providers.join(' → ') : 'Ready-made captions'}</div>
                  {!st.data.ai.configured && <div className="tiny t-muted">Admin → AI Agent: add a Claude, Gemini or ChatGPT key for AI captions</div>}
                </div>
              </div>
            </div>
          </div>
        )}
        {!!needs && <button className="warn-box small mt" style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }} onClick={() => setTab('approval')}><b>{needs} post{needs > 1 ? 's' : ''} need your approval.</b> Posts go out only after you approve them.</button>}

        <div className="mt2"><Seg value={tab} onChange={setTab} options={TABS.map((t) => ({ ...t, label: t.label + (t.value === 'approval' && needs ? ` (${needs})` : t.value === 'problems' && problems ? ` (${problems})` : '') }))} /></div>
        {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
        {list.loading && !list.data ? <Spinner /> : list.data && !list.data.length ? (
          <Empty icon={CalendarClock} color="c-purple" title={tab === 'upcoming' ? 'Nothing scheduled' : 'No posts here'}
            text={tab === 'upcoming' ? 'Make a post and pick a date and time. You get an email 1 hour before to approve it.' : ''}
            action={<button className="btn" onClick={() => nav('/agent/new?auto=1')}><Wand2 size={18} />Make one for me</button>} />
        ) : (
          <div className="agent-list mt">
            {(list.data || []).map((p) => (
              <Link key={p.id} to={`/agent/${p.id}`} className="card agent-row">
                <div className="agent-thumb">{p.has_image ? <img src={postImage(p)} alt="" loading="lazy" /> : <ImageIcon size={22} />}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="bold ellipsis">{p.headline || p.caption.split('\n')[0] || 'Post'}</div>
                  <div className="small t-muted ellipsis">{p.caption.split('\n').slice(1).join(' ')}</div>
                  <div className="flex gap-s mt-s" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                    <StatusPill status={p.status} />
                    <Platforms list={p.platforms} />
                    <span className="tiny t-muted">{p.published_at ? 'Posted ' + dateTime(p.published_at) : p.scheduled_at ? dateTime(p.scheduled_at) : 'Not scheduled'}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}

/* ---------------- /agent/new, /agent/:id/edit ---------------- */
export function PostEditor() {
  const { id } = useParams();
  const loc = useLocation();
  const nav = useNavigate();
  const toast = useToast();
  const { me, biz } = useApp();
  const auto = new URLSearchParams(loc.search).get('auto') === '1';
  const [items, setItems] = useState(null);
  const [st, setSt] = useState(null);
  const [f, setF] = useState(null); // form
  const [chosen, setChosen] = useState([]); // items with their photos
  const [pick, setPick] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [ai, setAi] = useState({ tone: 'premium', language: 'hinglish', occasion: '', extra: '' });
  const [writing, setWriting] = useState(false);
  const [when, setWhen] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState(null);
  const [skip, setSkip] = useState([]);
  const canvas = useRef(null);
  const imgCache = useRef({});
  const [logo, setLogo] = useState(null);
  const dirtyImg = useRef(!id);

  async function itemWithPhotos(it) {
    const full = await get('/items/' + it.id);
    return { id: full.id, name: full.name, code: full.code, sale_price: full.sale_price, photos: (full.files || []).filter((x) => x.kind === 'photo').map((x) => x.id) };
  }

  useEffect(() => {
    (async () => {
      try {
        const [s, list] = await Promise.all([get('/agent/status'), get('/items')]);
        setSt(s); setItems(list.filter((i) => i.active !== false));
        loadImg('/brand/logo.png').then(setLogo);
        const base = { headline: '', caption: '', platforms: ['facebook', 'instagram'], design: { theme: 'royal', format: 'square', showPrice: true, cta: 'Order on WhatsApp', badge: '', photoIds: [] } };
        if (id) {
          const p = await get('/agent/posts/' + id);
          const ch = await Promise.all((p.items || []).map(itemWithPhotos));
          setChosen(ch);
          setF({ ...base, headline: p.headline, caption: p.caption, platforms: p.platforms, design: { ...base.design, ...(p.design || {}) }, status: p.status });
          setWhen(p.scheduled_at ? toLocalInput(p.scheduled_at) : '');
          return;
        }
        setF(base);
        if (auto) await makeForMe(base, []);
      } catch (e) { setErr(e); }
    })();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function makeForMe(base = f, sk = skip) {
    setWriting(true);
    try {
      const s = await get('/agent/suggest' + (sk.length ? '?skip=' + sk.join(',') : ''));
      const it = await itemWithPhotos(s.item);
      setSkip([...sk, it.id]);
      setChosen([it]);
      const themes = Object.keys(THEMES);
      const design = { ...base.design, theme: themes[Math.floor(Math.random() * themes.length)], photoIds: it.photos.slice(0, 1) };
      const w = await post('/agent/write', { itemIds: [it.id], tone: ai.tone, language: ai.language, fallback: true });
      dirtyImg.current = true;
      setF({ ...base, headline: w.headline, caption: w.caption, design });
      setWhen(toLocalInput(s.scheduledAt));
      if (w.warning && w.source !== 'ai') toast(w.warning, 'err');
      else toast(w.source === 'ai' ? `Post made by ${w.providerName} – check it and schedule${w.warning ? '. (' + w.warning.replace(/ Written by .*$/, '') + ')' : ''}` : 'Post made – check it and schedule', 'ok');
    } catch (e) { toast(e, 'err'); } finally { setWriting(false); }
  }

  async function write() {
    if (!chosen.length) { toast('Choose a product first', 'err'); return; }
    setWriting(true);
    try {
      const w = await post('/agent/write', { itemIds: chosen.map((c) => c.id), ...ai });
      setF((p) => ({ ...p, headline: w.headline, caption: w.caption }));
      dirtyImg.current = true;
      setAiOpen(false);
      if (w.warning && w.source !== 'ai') toast(w.warning, 'err');
      else toast(w.source === 'ai' ? 'Written by ' + w.providerName + (w.warning ? ' (' + w.warning.replace(/ Written by .*$/, '') + ')' : '') : 'Ready-made caption added (add an AI key in Admin → AI Agent)', 'ok');
    } catch (e) { toast(e, 'err'); } finally { setWriting(false); }
  }

  async function addItem(it) {
    setPick(false);
    if (chosen.some((c) => c.id === it.id) || chosen.length >= 4) return;
    const full = await itemWithPhotos(it);
    setChosen((c) => [...c, full]);
    setF((p) => ({ ...p, headline: p.headline || full.name, design: { ...p.design, photoIds: [...p.design.photoIds, ...full.photos.slice(0, 1)].slice(0, 4) } }));
    dirtyImg.current = true;
  }
  function removeItem(it) {
    setChosen((c) => c.filter((x) => x.id !== it.id));
    setF((p) => ({ ...p, design: { ...p.design, photoIds: p.design.photoIds.filter((pid) => !it.photos.includes(pid)) } }));
    dirtyImg.current = true;
  }
  function togglePhoto(pid) {
    setF((p) => {
      const has = p.design.photoIds.includes(pid);
      const ids = has ? p.design.photoIds.filter((x) => x !== pid) : [...p.design.photoIds, pid].slice(-4);
      return { ...p, design: { ...p.design, photoIds: ids } };
    });
    dirtyImg.current = true;
  }
  const setD = (k, val) => { dirtyImg.current = true; setF((p) => ({ ...p, design: { ...p.design, [k]: val } })); };

  const priceText = useMemo(() => {
    if (!chosen.length) return '';
    const prices = chosen.map((c) => Number(c.sale_price) || 0).filter((x) => x > 0);
    if (!prices.length) return '';
    return chosen.length > 1 ? 'From ' + money(Math.min(...prices)) : money(prices[0]);
  }, [chosen]);

  // draw the preview whenever something changes
  useEffect(() => {
    if (!f || !canvas.current) return;
    let live = true;
    (async () => {
      const photos = await Promise.all(f.design.photoIds.map((pid) => {
        if (!imgCache.current[pid]) imgCache.current[pid] = loadImg(fileUrl(pid));
        return imgCache.current[pid];
      }));
      if (!live) return;
      drawPost(canvas.current, { ...f.design, headline: f.headline, priceText, shopName: biz?.name || me.business?.name, photos, logo });
    })();
    return () => { live = false; };
  }, [f, priceText, logo, biz, me]);

  async function save(next) {
    setErr(null);
    if (!f.caption.trim()) { toast('Write the caption (or tap ✨ Write with AI)', 'err'); return; }
    if (!f.design.photoIds.length) { toast('Choose at least one photo', 'err'); return; }
    if (next === 'schedule' && !when) { toast('Pick the date and time', 'err'); return; }
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('data', JSON.stringify({ itemIds: chosen.map((c) => c.id), headline: f.headline, caption: f.caption, design: f.design, platforms: f.platforms }));
      if (dirtyImg.current) fd.append('image', await canvasToJpeg(canvas.current), 'post.jpg');
      const saved = id ? await api('PUT', '/agent/posts/' + id, fd) : await api('POST', '/agent/posts', fd);
      dirtyImg.current = false;
      if (next === 'schedule') {
        await post(`/agent/posts/${saved.id}/schedule`, { scheduledAt: new Date(when).toISOString() });
        toast('Scheduled. You will get an email 1 hour before to approve it.', 'ok');
      } else if (next === 'now') {
        const r = await post(`/agent/posts/${saved.id}/publish-now`, {});
        toast(r.status === 'published' ? 'Published!' : r.error || 'Could not publish', r.status === 'published' ? 'ok' : 'err');
      } else toast('Saved as draft', 'ok');
      nav(`/agent/${saved.id}`, { replace: true });
    } catch (e) { setErr(e); toast(e, 'err'); } finally { setSaving(false); }
  }

  if (err && !f) return <Layout><TopBar title="Post" back="/agent" /><div className="page"><ErrorBox error={err} /></div></Layout>;
  if (!f || !items) return <Layout><TopBar title={id ? 'Edit post' : 'New post'} back="/agent" /><Spinner /></Layout>;
  const connected = st?.account?.connected;
  const igOk = !!st?.account?.igUserId;
  const allPhotos = chosen.flatMap((c) => c.photos.map((pid) => ({ pid, item: c })));

  return (
    <Layout>
      <TopBar title={id ? 'Edit post' : 'New post'} back="/agent" />
      <div className="page agent-editor">
        <div className="agent-preview-col">
          <div className="agent-canvas-wrap">
            <canvas ref={canvas} className="agent-canvas" aria-label="Post preview" />
            {writing && <div className="agent-busy"><span className="spin" /><span>AI is making your post…</span></div>}
          </div>
          <div className="theme-row mt">
            {Object.entries(THEMES).map(([k, t]) => (
              <button key={k} type="button" className={'theme-sw' + (f.design.theme === k ? ' on' : '')} onClick={() => setD('theme', k)} title={t.name}>
                <span style={{ background: `linear-gradient(135deg, ${t.bg[0]}, ${t.bg[1]})` }}><i style={{ background: t.accent }} /></span>
                <small>{t.name}</small>
              </button>
            ))}
          </div>
          <div className="mt"><Seg value={f.design.format} onChange={(v) => setD('format', v)} options={Object.entries(FORMATS).map(([k, x]) => ({ value: k, label: x.label }))} /></div>
          {!id && <button className="btn secondary mt" style={{ width: '100%' }} disabled={writing} onClick={() => makeForMe()}><RefreshCw size={16} />Make another for me</button>}
        </div>

        <div className="agent-form-col">
          <div className="card pad">
            <div className="agent-head"><b>Products</b><span className="tiny t-muted">up to 4</span></div>
            <div className="agent-chosen mt-s">
              {chosen.map((c) => (
                <span key={c.id} className="agent-chip">{c.photos[0] ? <img src={fileUrl(c.photos[0], true)} alt="" /> : <Package size={16} />}<span className="ellipsis">{c.name}</span>
                  <button type="button" aria-label={'Remove ' + c.name} onClick={() => removeItem(c)}><X size={14} /></button></span>
              ))}
              {chosen.length < 4 && <button type="button" className="chip" onClick={() => setPick(true)}><Plus size={14} /> Add product</button>}
            </div>
            {!!allPhotos.length && (
              <>
                <div className="small bold mt">Photos on the post <span className="t-muted" style={{ fontWeight: 400 }}>(tap to choose, max 4)</span></div>
                <div className="agent-photos mt-s">
                  {allPhotos.map(({ pid }) => (
                    <button key={pid} type="button" className={'agent-photo' + (f.design.photoIds.includes(pid) ? ' on' : '')} onClick={() => togglePhoto(pid)}>
                      <img src={fileUrl(pid, true)} alt="" />{f.design.photoIds.includes(pid) && <span className="n">{f.design.photoIds.indexOf(pid) + 1}</span>}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="card pad mt">
            <div className="agent-head">
              <b>Text</b>
              <button type="button" className="btn small agent-ai-btn" onClick={() => setAiOpen(true)} disabled={!chosen.length}><Sparkles size={16} />Write with AI</button>
            </div>
            <Input label="Headline on the picture" value={f.headline} maxLength={120} onChange={(e) => { dirtyImg.current = true; setF({ ...f, headline: e.target.value }); }} />
            <Input as="textarea" rows={8} label="Caption" value={f.caption} maxLength={2200} onChange={(e) => setF({ ...f, caption: e.target.value })} hint={`${f.caption.length}/2200 · the shop link and hashtags are part of it`} />
            <div className="row2">
              <Input label="Button text on the picture" value={f.design.cta || ''} maxLength={40} onChange={(e) => setD('cta', e.target.value)} />
              <Input label="Badge (top right)" placeholder="NEW · RARE · SALE" value={f.design.badge || ''} maxLength={14} onChange={(e) => setD('badge', e.target.value)} />
            </div>
            <Switch checked={f.design.showPrice} onChange={(v) => setD('showPrice', v)} label="Show price on the picture" hint={priceText || 'No price on this product'} />
          </div>

          <div className="card pad mt">
            <b>Where & when</b>
            {!connected && <div className="warn-box small mt-s">Facebook / Instagram is not connected yet. You can still make and schedule posts. <Link to="/agent/connections">Connect now</Link></div>}
            <div className="flex gap mt-s" style={{ flexWrap: 'wrap' }}>
              {['facebook', 'instagram'].map((pl) => (
                <label key={pl} className={'agent-plat' + (f.platforms.includes(pl) ? ' on' : '')}>
                  <input type="checkbox" checked={f.platforms.includes(pl)} onChange={(e) => setF({ ...f, platforms: e.target.checked ? [...new Set([...f.platforms, pl])] : f.platforms.filter((x) => x !== pl).length ? f.platforms.filter((x) => x !== pl) : f.platforms })} />
                  {pl === 'facebook' ? <Facebook size={18} /> : <Instagram size={18} />}{pl === 'facebook' ? 'Facebook page' : 'Instagram'}
                </label>
              ))}
            </div>
            {connected && f.platforms.includes('instagram') && !igOk && <div className="tiny t-red mt-s">No Instagram business account is linked to this Facebook page, so Instagram will be skipped.</div>}
            <Input type="datetime-local" label="Publish on" value={when} min={toLocalInput(new Date(Date.now() + 5 * 60e3))} onChange={(e) => setWhen(e.target.value)} hint="You get an email and a notification 1 hour before. It is published only after you tap Approve." />
            <div className="agent-actions">
              <Btn busy={saving} onClick={() => save('schedule')}><CalendarClock size={18} />Schedule</Btn>
              <Btn busy={saving} className="secondary" onClick={() => save('draft')}><FileEdit size={18} />Save draft</Btn>
              {connected && <Btn busy={saving} className="ghost" onClick={() => save('now')}><Send size={18} />Publish now</Btn>}
            </div>
            {err && <ErrorBox error={err} />}
          </div>
        </div>
      </div>

      {pick && <ItemPicker items={items} onPick={addItem} onClose={() => setPick(false)} />}
      {aiOpen && (
        <Sheet title="✨ Write with AI" onClose={() => setAiOpen(false)} footer={<Btn busy={writing} onClick={write} style={{ width: '100%' }}><Sparkles size={18} />Write it</Btn>}>
          <div className="small t-muted mb">{st?.ai?.configured ? `${st.ai.providers[0]} writes the headline, caption and hashtags from the product details${st.ai.providers.length > 1 ? ' (if it fails: ' + st.ai.providers.slice(1).join(', ') + ')' : ''}.` : 'No AI key yet – a ready-made caption is used. Add a Claude, Gemini or ChatGPT key in Admin → AI Agent.'}</div>
          <div className="field"><label>Style</label><Chips value={ai.tone} onChange={(v) => setAi({ ...ai, tone: v })} options={TONES} /></div>
          <div className="field"><label>Language</label><Seg value={ai.language} onChange={(v) => setAi({ ...ai, language: v })} options={LANGS} /></div>
          <Input label="Occasion (optional)" placeholder="Diwali, Independence Day, weekend sale…" value={ai.occasion} maxLength={120} onChange={(e) => setAi({ ...ai, occasion: e.target.value })} />
          <Input as="textarea" rows={3} label="Anything to add (optional)" placeholder="e.g. Only 1 piece, free shipping above ₹999" value={ai.extra} maxLength={500} onChange={(e) => setAi({ ...ai, extra: e.target.value })} />
        </Sheet>
      )}
    </Layout>
  );
}

/* ---------------- /agent/:id ---------------- */
export function PostDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const confirm = useConfirm();
  const p = useLoad(() => get('/agent/posts/' + id), [id]);
  const [busy, run] = useAction();
  const [sched, setSched] = useState(null);

  if (p.error) return <Layout><TopBar title="Post" back="/agent" /><div className="page"><ErrorBox error={p.error} onRetry={p.reload} /></div></Layout>;
  if (!p.data) return <Layout><TopBar title="Post" back="/agent" /><Spinner /></Layout>;
  const x = p.data;
  const editable = ['draft', 'scheduled', 'approved', 'failed', 'partly', 'missed'].includes(x.status);
  const act = async (url, msg) => { const r = await run(() => post(url, {}), msg); if (r) p.setData({ ...x, ...r }); return r; };

  return (
    <Layout>
      <TopBar title="Post" back="/agent" />
      <div className="page agent-editor">
        <div className="agent-preview-col">
          {x.has_image ? <img className="agent-canvas" src={postImage(x)} alt="Post" /> : <div className="agent-canvas empty-pic"><ImageIcon size={40} /></div>}
        </div>
        <div className="agent-form-col">
          <div className="card pad">
            <div className="flex gap" style={{ alignItems: 'center', flexWrap: 'wrap' }}><StatusPill status={x.status} /><Platforms list={x.platforms} /></div>
            <div className="mt-s small">
              {x.published_at && <div><CheckCircle2 size={14} className="t-green" /> Published {dateTime(x.published_at)}</div>}
              {x.scheduled_at && !x.published_at && <div><Clock size={14} /> {dateTime(x.scheduled_at)} <span className="t-muted">({relTime(x.scheduled_at)})</span></div>}
              {x.status === 'scheduled' && <div className="t-muted mt-s">{x.approval_sent_at ? 'Approval email sent ' + relTime(x.approval_sent_at) + '.' : 'An approval email comes 1 hour before.'} If it is not approved by then, it will not be posted.</div>}
              {x.status === 'approved' && <div className="t-green mt-s">Approved – it goes out at the time above.</div>}
            </div>
            {x.error && <div className="danger-box small mt"><AlertTriangle size={15} /> {x.error}</div>}
            <div className="agent-actions">
              {['scheduled', 'missed'].includes(x.status) && <Btn busy={busy} onClick={() => act(`/agent/posts/${x.id}/approve`, x.status === 'missed' ? 'Approved and published' : 'Approved')}><ShieldCheck size={18} />{x.status === 'missed' ? 'Approve & post now' : 'Approve'}</Btn>}
              {editable && <Btn busy={busy} className="secondary" onClick={() => setSched(x.scheduled_at ? toLocalInput(x.scheduled_at) : toLocalInput(new Date(Date.now() + 3 * 3600e3)))}><CalendarClock size={18} />{x.scheduled_at ? 'Change time' : 'Schedule'}</Btn>}
              {editable && <Btn busy={busy} className="secondary" onClick={async () => { if (await confirm({ title: 'Publish this post now?', text: 'It goes to ' + x.platforms.join(' and ') + ' right away.', ok: 'Publish now' })) { const r = await act(`/agent/posts/${x.id}/publish-now`); if (r && r.status !== 'published') p.reload(); } }}><Send size={18} />{['failed', 'partly'].includes(x.status) ? 'Try again' : 'Publish now'}</Btn>}
              {editable && <button className="btn ghost" onClick={() => nav(`/agent/${x.id}/edit`)}><Pencil size={18} />Edit</button>}
              <button className="btn ghost" onClick={async () => { const r = await run(() => post(`/agent/posts/${x.id}/copy`, {}), 'Copy made'); if (r) nav(`/agent/${r.id}/edit`); }}><Copy size={18} />Copy</button>
              {['scheduled', 'approved', 'missed'].includes(x.status) && <button className="btn ghost" onClick={() => act(`/agent/posts/${x.id}/unschedule`, 'Moved to drafts')}><X size={18} />Unschedule</button>}
              <button className="btn ghost t-red" onClick={async () => { if (await confirm({ title: 'Delete this post?', text: x.status === 'published' ? 'It stays on Facebook / Instagram; only this copy is deleted.' : '', ok: 'Delete', danger: true })) { if (await run(() => del('/agent/posts/' + x.id), 'Deleted')) nav('/agent', { replace: true }); } }}><Trash2 size={18} />Delete</button>
            </div>
          </div>
          <div className="card pad mt">
            {x.headline && <div className="bold mb-s">{x.headline}</div>}
            <div className="agent-caption">{x.caption}</div>
          </div>
          {!!x.items?.length && (
            <div className="card pad mt">
              <b className="small">Products</b>
              {x.items.map((i) => <Link key={i.id} to={'/items/' + i.id} className="flex gap mt-s" style={{ alignItems: 'center' }}>{i.photo_id ? <img src={fileUrl(i.photo_id, true)} alt="" width="36" height="36" style={{ borderRadius: 8, objectFit: 'cover' }} /> : <Package size={20} />}<span className="ellipsis">{i.name}</span><span className="t-muted small">{money(i.sale_price)}</span></Link>)}
            </div>
          )}
        </div>
      </div>
      {sched !== null && (
        <Sheet title="Publish on" onClose={() => setSched(null)} footer={<Btn busy={busy} style={{ width: '100%' }} onClick={async () => { const r = await run(() => post(`/agent/posts/${x.id}/schedule`, { scheduledAt: new Date(sched).toISOString() }), 'Scheduled'); if (r) { setSched(null); p.setData({ ...x, ...r }); } }}><CalendarClock size={18} />Schedule</Btn>}>
          <Input type="datetime-local" label="Date & time" value={sched} onChange={(e) => setSched(e.target.value)} />
          <div className="small t-muted">You get an email and a notification 1 hour before. Tap Approve there and it goes out at this time.</div>
        </Sheet>
      )}
    </Layout>
  );
}

/* ---------------- /agent/connections ---------------- */
/** One-time setup of the Facebook app, right on the Connections page (site admin only). */
function FacebookSetup({ meta, onDone }) {
  const toast = useToast();
  const [busy, run] = useAction();
  const [f, setF] = useState({ appId: meta.appId || '', appSecret: '' });
  const idOk = /^\d{6,20}$/.test(f.appId);
  const secretOk = /^[A-Za-z0-9]{24,64}$/.test(f.appSecret);
  const host = (meta.siteUrl || '').replace(/^https?:\/\//, '');
  const copy = async (t) => { await copyText(t); toast('Copied', 'ok'); };
  const open = (u) => { window.open(u, '_blank', 'noopener'); };
  return (
    <div className="fb-setup mt">
      <div className="bold">Switch on “Continue with Facebook” – one time, about 5 minutes</div>
      <ol className="fb-steps">
        <li>
          <b>Make a Facebook app.</b> Open Meta for Developers, sign in with the Facebook account that manages your page, tap <b>Create app</b> → use case <b>“Manage everything on your Page”</b> (or type <b>Business</b>) → name it <b>369numis</b>.
          <div><button className="btn secondary small mt-s" onClick={() => open('https://developers.facebook.com/apps/creation/')}><Facebook size={14} />Open Meta for Developers</button></div>
        </li>
        <li>
          <b>Tell Facebook this website.</b> In the app: <b>Facebook Login → Settings → Valid OAuth Redirect URIs</b>, paste this and Save. In <b>App settings → Basic → App domains</b>, paste the domain.
          <code className="agent-code" onClick={() => copy(meta.redirectUri)}>{meta.redirectUri}</code>
          <code className="agent-code" onClick={() => copy(host)}>{host}</code>
          <div className="tiny t-muted">Tap to copy.</div>
        </li>
        <li>
          <b>Paste the App ID and App secret</b> from <b>App settings → Basic</b> (tap “Show” next to the secret).
          <div className="row2 mt-s">
            <Input label="App ID" inputMode="numeric" name="fb_app_id" autoComplete="off" data-lpignore="true" data-1p-ignore placeholder="e.g. 1234567890123456" value={f.appId}
              onChange={(e) => setF({ ...f, appId: e.target.value.trim() })} hint={f.appId && !idOk ? 'The App ID is only digits (15–16 numbers), not your email.' : ''} />
            <Input label="App secret" type="text" className="secret-input" name="fb_app_secret" autoComplete="off" spellCheck={false} data-lpignore="true" data-1p-ignore placeholder="32 letters / numbers" value={f.appSecret}
              onChange={(e) => setF({ ...f, appSecret: e.target.value.trim() })} hint={f.appSecret && !secretOk ? 'The App secret is 32 letters and numbers from App settings → Basic – not your Facebook password.' : ''} />
          </div>
          <Btn busy={busy} disabled={!idOk || !secretOk} onClick={async () => { if (await run(() => put('/admin/agent', { appId: f.appId, appSecret: f.appSecret }), 'Saved – now tap Continue with Facebook')) onDone(); }}>Save</Btn>
        </li>
      </ol>
      <div className="tiny t-muted">Keep the app in <b>Development</b> mode: you (the app’s admin) can post to your own page without Facebook’s app review. Your password is never asked here.</div>
    </div>
  );
}

export function ConnectionsPage() {
  const { me } = useApp();
  const loc = useLocation();
  const nav = useNavigate();
  const toast = useToast(); const confirm = useConfirm();
  const st = useLoad(() => get('/agent/status'), []);
  const [busy, run] = useAction();
  const [manual, setManual] = useState(false);
  const [m, setM] = useState({ pageId: '', pageToken: '', igUserId: '' });
  const [check, setCheck] = useState(null);
  const [waiting, setWaiting] = useState(false);
  const q = new URLSearchParams(loc.search);
  // back from the browser (Android app): show the new connection
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible') st.reload(); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (q.get('connected')) toast('Facebook connected – choose your page', 'ok');
    if (q.get('error')) toast(q.get('error'), 'err');
    if (q.get('connected') || q.get('error')) nav('/agent/connections', { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (st.error) return <Layout><TopBar title="Connections" back="/agent" /><div className="page"><ErrorBox error={st.error} onRetry={st.reload} /></div></Layout>;
  if (!st.data) return <Layout><TopBar title="Connections" back="/agent" /><Spinner /></Layout>;
  const a = st.data.account;
  const connect = async () => {
    const r = await run(() => get('/agent/meta/connect' + (isApp() ? '?app=1' : '')));
    if (!r) return;
    if (isApp()) setWaiting(true); // Facebook opens in the phone's browser; we reload when the app comes back
    window.location.href = r.url;
  };

  return (
    <Layout>
      <TopBar title="Facebook & Instagram" back="/agent" />
      <div className="page narrow">
        {waiting && !a.connected && !a.pages?.length && <div className="muted-box small mb"><b>Facebook opened in your browser.</b> Sign in there and allow access, then come back to this app – the connection shows here by itself. <button className="btn ghost small" onClick={() => st.reload()}><RefreshCw size={14} />Check now</button></div>}
        {a.connected ? (
          <div className="card pad">
            <div className="flex gap" style={{ alignItems: 'center' }}><span className="icon-circle c-blue"><Facebook size={20} /></span><div style={{ flex: 1 }}><div className="small t-muted">Facebook page</div><div className="bold">{a.fbPageName || a.fbPageId}</div></div><CheckCircle2 className="t-green" /></div>
            <div className="flex gap mt" style={{ alignItems: 'center' }}><span className="icon-circle c-purple"><Instagram size={20} /></span><div style={{ flex: 1 }}><div className="small t-muted">Instagram</div><div className="bold">{a.igUserId ? '@' + (a.igUsername || a.igUserId) : 'Not linked to this page'}</div></div>{a.igUserId ? <CheckCircle2 className="t-green" /> : <AlertTriangle className="t-orange" />}</div>
            {!a.igUserId && <div className="small t-muted mt">To post on Instagram, switch Instagram to a Professional (business) account and link it to this Facebook page (Instagram → Settings → Account type, then Facebook page → Linked accounts). Then tap Check.</div>}
            {check && <div className={(check.ok ? 'muted-box' : 'danger-box') + ' small mt'}>{check.ok ? `Working ✓ – ${check.page}${check.instagram ? ' · Instagram @' + check.instagram : ''}` : check.error + (check.expired ? ' Connect again.' : '')}</div>}
            <div className="agent-actions">
              <Btn busy={busy} className="secondary" onClick={async () => { const r = await run(() => post('/agent/meta/check', {})); if (r) { setCheck(r); st.reload(); } }}><RefreshCw size={16} />Check</Btn>
              {st.data.meta.appConfigured && <Btn busy={busy} className="secondary" onClick={connect}><Facebook size={16} />Connect again</Btn>}
              <button className="btn ghost t-red" onClick={async () => { if (await confirm({ title: 'Disconnect Facebook & Instagram?', text: 'Scheduled posts will fail until you connect again.', ok: 'Disconnect', danger: true })) { if (await run(() => del('/agent/meta'), 'Disconnected')) st.reload(); } }}><Unplug size={16} />Disconnect</button>
            </div>
          </div>
        ) : (
          <div className="card pad agent-connect">
            <div className="flex gap" style={{ justifyContent: 'center' }}><span className="icon-circle c-blue" style={{ width: 54, height: 54 }}><Facebook size={28} /></span><span className="icon-circle c-purple" style={{ width: 54, height: 54 }}><Instagram size={28} /></span></div>
            <h2 className="center mt">Connect your page</h2>
            <p className="small t-muted center">Posts go to your Facebook page and the Instagram business account linked to it.</p>
            {st.data.meta.appConfigured
              ? <Btn busy={busy} className="fb-btn mt" style={{ width: '100%' }} onClick={connect}><Facebook size={18} style={{ color: '#fff' }} />Continue with Facebook</Btn>
              : me?.user?.is_admin
                ? <FacebookSetup meta={st.data.meta} onDone={st.reload} />
                : <div className="warn-box small mt">“Continue with Facebook” is not switched on yet. Ask the site admin to open this page once and finish the 3 setup steps. Or paste a page token below.</div>}
          </div>
        )}

        {!!a.pages?.length && (
          <>
            <div className="section-title"><h2>Your pages</h2></div>
            <div className="card">
              {a.pages.map((pg) => (
                <button key={pg.id} className="row" onClick={async () => { if (await run(() => post('/agent/meta/page', { pageId: pg.id }), 'Page connected')) st.reload(); }}>
                  <span className="icon-circle c-blue"><Facebook size={18} /></span>
                  <div className="grow"><div className="title">{pg.name}</div><div className="sub">{pg.ig ? 'Instagram @' + (pg.ig.username || pg.ig.id) : 'No Instagram linked'}</div></div>
                  {a.fbPageId === pg.id ? <CheckCircle2 className="t-green" /> : <span className="small t-blue bold">Use</span>}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="section-title"><h2>Other way: paste a page token</h2></div>
        <div className="card pad">
          {!manual ? <button className="btn secondary" onClick={() => setManual(true)}><KeyRound size={16} />Enter Page ID and token</button> : (
            <>
              <Input label="Facebook Page ID" inputMode="numeric" value={m.pageId} onChange={(e) => setM({ ...m, pageId: e.target.value.trim() })} hint="Facebook page → About → Page transparency → Page ID" />
              <Input label="Page access token" type="password" autoComplete="off" value={m.pageToken} onChange={(e) => setM({ ...m, pageToken: e.target.value })} hint="From Meta Business Suite → Settings → System users, or the Graph API Explorer. Use a long-lived token." />
              <Input label="Instagram account ID (optional)" inputMode="numeric" value={m.igUserId} onChange={(e) => setM({ ...m, igUserId: e.target.value.trim() })} hint="Leave empty – it is found from the page." />
              <Btn busy={busy} onClick={async () => { if (await run(() => put('/agent/meta/manual', m), 'Connected')) { setManual(false); setM({ pageId: '', pageToken: '', igUserId: '' }); st.reload(); } }}>Save & check</Btn>
            </>
          )}
        </div>

        <div className="muted-box small mt2">
          <b><ShieldCheck size={14} /> Why not my Facebook password?</b><br />
          Facebook and Instagram do not allow apps to sign in with your password, and doing so can get the account locked. “Continue with Facebook” opens Facebook’s own page; you sign in there and allow posting. Your password never comes to this app, and you can remove the access any time from Facebook → Settings → Business integrations.
        </div>
      </div>
    </Layout>
  );
}

/* ---------------- /agent-connected (the phone's browser, after "Continue with Facebook" in the Android app) ---------------- */
export function AgentConnectedPage() {
  const q = new URLSearchParams(useLocation().search);
  const ok = q.get('connected') === '1';
  return (
    <div className="shop">
      <header className="shop-top"><span className="shop-name">Facebook & Instagram</span></header>
      <div className="shop-body narrow" style={{ paddingTop: 24 }}>
        <div className="card pad center">
          {ok ? <CheckCircle2 size={48} className="t-green" /> : <AlertTriangle size={48} className="t-orange" />}
          <h2 className="mt">{ok ? 'Facebook connected' : 'Could not connect'}</h2>
          <p className="small t-muted">{ok ? (Number(q.get('pages')) > 1 ? 'Go back to the 369numis app and choose your page there.' : 'Go back to the 369numis app – your page is ready there.') : q.get('error')}</p>
          <p className="small">You can close this browser tab now.</p>
        </div>
      </div>
    </div>
  );
}

/* ---------------- /approve-post/:token (from the email; no sign-in) ---------------- */
export function ApprovePostPage() {
  const { token } = useParams();
  const p = useLoad(() => get('/agent/approval/' + token), [token]);
  const [busy, run] = useAction();
  const [done, setDone] = useState(null);
  const x = p.data;
  return (
    <div className="shop">
      <header className="shop-top"><span className="shop-name">Approve post</span></header>
      <div className="shop-body narrow" style={{ paddingTop: 16 }}>
        {p.error && <ErrorBox error={p.error} />}
        {!x && !p.error && <Spinner />}
        {x && (
          <div className="card pad">
            <div className="small t-muted">{x.business}</div>
            {x.imageUrl && <img src={x.imageUrl} alt="Post" className="agent-canvas mt-s" />}
            <div className="flex gap mt" style={{ alignItems: 'center', flexWrap: 'wrap' }}><StatusPill status={done?.status || x.status} /><Platforms list={x.platforms} /><span className="small">{dateTime(done?.scheduled_at || x.scheduled_at)}</span></div>
            <div className="agent-caption mt">{x.caption}</div>
            {(done?.error || x.error) && <div className="danger-box small mt">{done?.error || x.error}</div>}
            {!done && ['scheduled', 'missed'].includes(x.status) ? (
              <Btn busy={busy} className="mt" style={{ width: '100%' }} onClick={async () => { const r = await run(() => post('/agent/approval/' + token, {})); if (r) setDone(r); }}><ShieldCheck size={18} />{x.status === 'missed' ? 'Approve & post now' : 'Approve – publish at this time'}</Btn>
            ) : (
              <div className="muted-box small mt">{(done?.status || x.status) === 'approved' ? '✓ Approved. It will be published at the time above.' : (done?.status || x.status) === 'published' ? '✓ Published.' : 'Nothing to approve here. Open the app → AI Agent to change it.'}</div>
            )}
            <div className="tiny t-muted mt">To change the text or picture, open the app → More → AI Agent.</div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- Admin → AI Agent ---------------- */
const AI_INFO = {
  claude: { name: 'Claude', c: 'c-purple', where: 'console.anthropic.com → API keys', ph: 'sk-ant-…', keyField: 'apiKey', clear: 'clearKey', note: 'Best writing. Paid (prepaid credit).' },
  gemini: { name: 'Google Gemini', c: 'c-blue', where: 'aistudio.google.com → Get API key', ph: 'AIza… or AQ.…', keyField: 'geminiKey', clear: 'clearGeminiKey', modelField: 'geminiModel', def: 'gemini-4-hydrogen', note: 'Has a free daily limit – good backup.' },
  openai: { name: 'ChatGPT (OpenAI)', c: 'c-green', where: 'platform.openai.com → API keys', ph: 'sk-…', keyField: 'openaiKey', clear: 'clearOpenaiKey', modelField: 'openaiModel', def: 'gpt-4o-mini', note: 'Paid (prepaid credit). A ChatGPT Plus subscription does not include API use.' }
};

export function AdminAgentSettings({ Section }) {
  const s = useLoad(() => get('/admin/agent'), []);
  const [f, setF] = useState(null);
  const [busy, run] = useAction();
  const [sample, setSample] = useState(null);
  const [testing, setTesting] = useState('');
  const toast = useToast();
  useEffect(() => {
    if (s.data) setF({ apiKey: '', geminiKey: '', geminiMoreKey: '', openaiKey: '', model: s.data.ai.model, effort: s.data.ai.effort, geminiModel: s.data.ai.gemini.model, openaiModel: s.data.ai.openai.model, order: s.data.ai.order, appId: s.data.meta.appId || '', appSecret: '', graphVersion: s.data.meta.graphVersion, configId: s.data.meta.configId || '' });
  }, [s.data]);
  if (!s.data || !f) return null;
  const d = s.data;
  const has = { claude: d.ai.hasKey || d.ai.envKey, gemini: d.ai.gemini.hasKey || d.ai.gemini.envKey, openai: d.ai.openai.hasKey || d.ai.openai.envKey };
  const saved = { claude: d.ai.hasKey, gemini: d.ai.gemini.hasKey, openai: d.ai.openai.hasKey };
  const body = () => {
    const b = { model: f.model, effort: f.effort, geminiModel: f.geminiModel.trim(), openaiModel: f.openaiModel.trim(), order: f.order, appId: f.appId.trim(), graphVersion: f.graphVersion.trim(), configId: (f.configId || '').trim() };
    for (const k of ['apiKey', 'geminiKey', 'geminiMoreKey', 'openaiKey', 'appSecret']) if (f[k].trim()) b[k] = f[k].trim();
    return b;
  };
  const move = (id, dir) => {
    const o = [...f.order]; const i = o.indexOf(id); const j = i + dir;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]]; setF({ ...f, order: o });
  };
  const save = async (msg = 'Saved') => { const r = await run(() => put('/admin/agent', body()), msg); if (r) { s.reload(); } return r; };
  async function test(id) {
    setTesting(id); setSample(null);
    try {
      // save first, so the test uses what is typed in the form (key and model)
      if (!(await save())) return;
      const r = await post('/admin/agent/test', { provider: id });
      setSample(r);
      if (r.modelChanged) s.reload(); // the old model was retired; a working one was found and saved
    } catch (e) { toast(e, 'err'); setSample({ error: e.message || String(e), provider: id }); } finally { setTesting(''); }
  }
  const active = f.order.filter((id) => has[id]);

  return (
    <Section icon={Bot} c="c-purple" title="AI Agent">
      <div className="small t-muted mb">The AI writes post captions. Add one or more AI services. If one fails (credit finished, key wrong, internet), the next one is used, and if none works a ready-made caption is used – posts never stop.</div>
      <div className="ai-flow small mb">
        {active.length ? active.map((id, i) => <React.Fragment key={id}><span className={'pill ' + (i === 0 ? 'purple' : 'blue')}>{AI_INFO[id].name}</span><span className="t-muted">→</span></React.Fragment>) : null}
        <span className="pill">Ready-made caption</span>
      </div>

      {f.order.map((id, idx) => {
        const info = AI_INFO[id];
        return (
          <div key={id} className="ai-card">
            <div className="ai-card-head">
              <span className={'icon-circle ' + info.c} style={{ width: 34, height: 34 }}><Sparkles size={16} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="bold">{idx + 1}. {info.name} {has[id] ? <span className="pill green">On</span> : <span className="pill">No key</span>}</div>
                <div className="tiny t-muted">{info.note}</div>
              </div>
              <button type="button" className="icon-btn" aria-label={`Move ${info.name} up`} disabled={idx === 0} onClick={() => move(id, -1)}>↑</button>
              <button type="button" className="icon-btn" aria-label={`Move ${info.name} down`} disabled={idx === f.order.length - 1} onClick={() => move(id, 1)}>↓</button>
            </div>
            <Input label={`${info.name} API key` + (saved[id] ? ' – saved ✓' : has[id] ? ' – from config file ✓' : '')} type="password" autoComplete="off" placeholder={saved[id] ? '•••••••• (type to replace)' : info.ph} value={f[info.keyField]} onChange={(e) => setF({ ...f, [info.keyField]: e.target.value })} hint={'Get it at ' + info.where} />
            {id === 'claude' ? (
              <div className="row2">
                <Select label="Model" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} options={d.ai.models.map((m) => ({ value: m, label: { 'claude-opus-5-5': 'Claude Opus 5.5 – best writing', 'claude-sonnet-5-5': 'Claude Sonnet 5.5 – balanced', 'claude-haiku-5-5': 'Claude Haiku 5.5 – cheapest' }[m] || m }))} />
                <Select label="Effort" value={f.effort} onChange={(e) => setF({ ...f, effort: e.target.value })} options={[{ value: 'low', label: 'Low – fast, cheaper' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High – best' }]} />
              </div>
            ) : (
              <Input label="Model" value={f[info.modelField]} onChange={(e) => setF({ ...f, [info.modelField]: e.target.value })} placeholder={info.def} hint={`Default ${info.def}. If the service renames its models, type the new name here.`} />
            )}
            {id === 'gemini' && (
              <div className="ai-more">
                <div className="small bold">More Google accounts <span className="tiny t-muted">(backup)</span></div>
                <div className="tiny t-muted mb-s">Every Google account has its own free limit. When the first account's limit is used up, the next account's key is used by itself.</div>
                {(d.ai.gemini.more || []).map((m, i) => (
                  <div key={i} className="ai-more-row">
                    <span className="pill green">Account {i + 2}</span><span className="small">Key {m.end} – saved ✓</span>
                    <button type="button" className="btn ghost small t-red" onClick={async () => { if (await run(() => put('/admin/agent', { removeGeminiMore: i }), 'Key removed')) s.reload(); }}>Remove</button>
                  </div>
                ))}
                {(d.ai.gemini.more || []).length < 5 && (
                  <Input label={`Add the key of account ${(d.ai.gemini.more || []).length + 2}`} type="password" autoComplete="off" placeholder="AIza… or AQ.…" value={f.geminiMoreKey} onChange={(e) => setF({ ...f, geminiMoreKey: e.target.value })} hint="Make it in aistudio.google.com while signed in with the other Google account, then press Save below." />
                )}
              </div>
            )}
            <div className="flex gap" style={{ flexWrap: 'wrap' }}>
              <Btn busy={testing === id} className="secondary small" disabled={!has[id] && !f[info.keyField].trim()} onClick={() => test(id)}><Sparkles size={14} />Test {info.name}</Btn>
              {saved[id] && <button className="btn ghost small t-red" onClick={async () => { if (await run(() => put('/admin/agent', { [info.clear]: true }), 'Key removed')) s.reload(); }}>Remove key</button>}
            </div>
            {sample && sample.provider === id && (
              sample.error ? <div className="danger-box small mt-s">{sample.error}</div>
                : <div className="muted-box small mt-s"><b>✓ Written by {sample.providerName}{sample.model ? ' (' + sample.model + ')' : ''}</b>{sample.modelChanged && <div className="tiny">The old model is retired by Google – switched to {sample.modelChanged} and saved.</div>}<div className="agent-caption mt-s">{sample.headline}{'\n'}{sample.caption}</div></div>
            )}
          </div>
        );
      })}

      <b className="small">Facebook app (Meta for Developers)</b>
      <div className="row2 mt-s">
        <Input label="App ID" inputMode="numeric" name="fb_app_id" autoComplete="off" data-lpignore="true" data-1p-ignore value={f.appId} onChange={(e) => setF({ ...f, appId: e.target.value.trim() })} />
        <Input label={'App secret' + (d.meta.hasSecret ? ' – saved ✓' : '')} type="text" className="secret-input" name="fb_app_secret" spellCheck={false} data-lpignore="true" data-1p-ignore autoComplete="off" placeholder={d.meta.hasSecret ? '•••••••• (type to replace)' : ''} value={f.appSecret} onChange={(e) => setF({ ...f, appSecret: e.target.value })} />
      </div>
      <div className="row2">
        <Input label="Graph API version" value={f.graphVersion} onChange={(e) => setF({ ...f, graphVersion: e.target.value })} />
        <Input label="Login configuration ID (optional)" inputMode="numeric" value={f.configId || ''} onChange={(e) => setF({ ...f, configId: e.target.value.trim() })} hint="Only for a Business-type app: Facebook Login for Business → Configurations" />
      </div>
      <div className="muted-box small mb">
        In the Facebook app → Facebook Login → Settings → <b>Valid OAuth Redirect URIs</b>, add:<br />
        <code className="agent-code" onClick={async () => { await copyText(d.meta.redirectUri); toast('Copied', 'ok'); }}>{d.meta.redirectUri}</code><br />
        App domain: <code>{(d.meta.siteUrl || '').replace(/^https?:\/\//, '')}</code>
      </div>
      <Btn busy={busy} onClick={() => save()}>Save AI Agent settings</Btn>
    </Section>
  );
}

/* ---------------- /agent/descriptions: AI checks descriptions; each change waits for approval ---------------- */
const DTABS = [{ value: 'pending', label: 'To review' }, { value: 'done', label: 'History' }];
const DSTATUS = { approved: ['Approved', 'green'], rejected: ['Rejected', 'red'], stale: ['Not applied – edited meanwhile', 'orange'], undone: ['Undone', 'blue'], pending: ['To review', 'purple'] };

/** Old and new text with the changed words marked. */
export function DiffText({ a, b }) {
  const A = String(a || '').split(/(\s+)/); const B = String(b || '').split(/(\s+)/);
  // longest common subsequence of words (descriptions are short)
  const n = A.length; const m = B.length;
  if (n * m > 250000) return <div className="dd"><div className="dd-old">{a}</div><div className="dd-new">{b}</div></div>;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const oldP = []; const newP = []; let i = 0; let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { oldP.push(<span key={'o' + i}>{A[i]}</span>); newP.push(<span key={'n' + j}>{B[j]}</span>); i++; j++; }
    else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { newP.push(<ins key={'n' + j}>{B[j]}</ins>); j++; }
    else { oldP.push(<del key={'o' + i}>{A[i]}</del>); i++; }
  }
  return (
    <div className="dd">
      <div className="dd-old"><small>Now</small>{a ? oldP : <i className="t-muted">(empty)</i>}</div>
      <div className="dd-new"><small>AI suggests</small>{newP}</div>
    </div>
  );
}

export function DescCheckPage() {
  const toast = useToast();
  const [tab, setTab] = useState('pending');
  const data = useLoad(() => get('/agent/desc-check?status=' + tab), [tab]);
  const [run, setRun] = useState(null); // { checked, suggested, left, by, error, done }
  const [writeEmpty, setWriteEmpty] = useState(false);
  const [edit, setEdit] = useState(null); // { id, value }
  const [sel, setSel] = useState(() => new Set());
  const [busyId, setBusyId] = useState(null);
  const stopRef = useRef(false);
  const d = data.data;
  const c = d?.counts || {};

  // where an unfinished check stopped: "Check again" goes on from there, so no AI request is spent twice
  const RESUME = 'sh-desc-check:' + writeEmpty;
  const resumeAt = () => { try { return Number(localStorage.getItem(RESUME)) || 0; } catch (e) { return 0; } };
  const saveAt = (n) => { try { if (n) localStorage.setItem(RESUME, String(n)); else localStorage.removeItem(RESUME); } catch (e) { /* private mode */ } };
  async function start(fromStart) {
    stopRef.current = false;
    const MAX = 12;
    let after = fromStart ? 0 : resumeAt(); let checked = 0; let suggested = 0; let size = MAX; let fails = 0; let limits = 0; let skipRun = 0;
    const skipped = []; let total = null;
    const show = (x) => setRun({ checked, suggested, skipped: [...skipped], total, running: true, ...x });
    const wait = async (ms) => { for (let t = 0; t < ms && !stopRef.current; t += 250) await new Promise((r) => setTimeout(r, 250)); }; // Stop works during the wait too
    const transient = (e) => (e.extra && e.extra.transient) || e.code === 'NETWORK' || (e.code === 'HTTP' && e.status >= 500);
    show({});
    try {
      for (;;) {
        if (stopRef.current) break;
        let r;
        try {
          r = await post('/agent/desc-check/run', { after, size, writeEmpty });
        } catch (e) {
          if (stopRef.current) break;
          const x = e.extra || {};
          if (x.rateLimit && x.transient) {
            // the AI's limit per minute: wait and send the same items again – never skip them, never send more requests
            if (++limits > 6) throw new Error(e.message + ' The check stopped; press Continue the check later – it goes on where it stopped.');
            const secs = Math.min(90, Math.max(8, (x.retryAfter || 0) + 2));
            show({ note: `${e.message} Waiting ${secs} s, then going on…` });
            await wait(secs * 1000);
            continue;
          }
          if (!transient(e)) throw e; // wrong key, limit for today: say why and stop
          fails++;
          if (size > 1) { // slow: fewer items at a time
            size = Math.max(1, Math.floor(size / 2));
            show({ note: `${e.message} – trying again with ${size} item${size === 1 ? '' : 's'} at a time…` });
            await wait(5000);
            continue;
          }
          if (fails < 3) { show({ note: `${e.message} – trying again…` }); await wait(8000); continue; }
          // one item keeps failing: leave it, but stop when the AI is not answering at all (do not use up the AI quota)
          if (++skipRun >= 3) throw new Error(`The AI is not answering (${e.message}). The check stopped so it does not use up your AI limit – try again later.`);
          r = await post('/agent/desc-check/run', { after, skip: true, writeEmpty });
          skipped.push(r.skipped);
        }
        if (!r.skipped) { fails = 0; limits = 0; skipRun = 0; if (size < MAX) size = Math.min(MAX, size * 2); }
        fails = r.skipped ? 0 : fails;
        checked += r.checked; suggested += r.suggested; after = r.next;
        saveAt(r.done ? 0 : after);
        if (total == null && r.left != null) total = r.left + r.checked + (r.skipped ? 1 : 0);
        show({ left: r.left, by: r.by || undefined, running: !r.done, note: null });
        if (r.done) break;
        if (r.suggested) data.reload();
        await wait(1500); // a short gap: free AI plans allow only a few requests a minute
      }
    } catch (e) { setRun((x) => ({ ...(x || {}), running: false, note: null, error: e.message })); }
    setRun((x) => ({ ...(x || {}), running: false, note: null, finished: true }));
    data.reload();
  }
  async function act(id, what, body) {
    setBusyId(id);
    try {
      await post(`/agent/desc-check/${id}/${what}`, body || {});
      toast(what === 'approve' ? 'Description updated' : what === 'undo' ? 'Old description put back' : 'Rejected – nothing changed', 'ok');
      setEdit(null); setSel((x) => { const n = new Set(x); n.delete(id); return n; });
      data.reload();
    } catch (e) { toast(e, 'err'); data.reload(); } finally { setBusyId(null); }
  }
  async function approveSelected() {
    try {
      const r = await post('/agent/desc-check/approve', { ids: [...sel] });
      toast(`${r.approved} approved` + (r.failed.length ? ` · ${r.failed.length} not applied (edited meanwhile)` : ''), r.failed.length ? 'err' : 'ok');
      setSel(new Set()); data.reload();
    } catch (e) { toast(e, 'err'); }
  }
  const list = d?.list || [];
  const allSel = list.length > 0 && list.every((x) => sel.has(x.id));
  return (
    <Layout>
      <TopBar title="Check descriptions" back="/agent" />
      <div className="page narrow">
        <div className="card pad desc-hero">
          <div className="flex gap" style={{ alignItems: 'flex-start' }}>
            <span className="icon-circle c-purple"><SpellCheck size={22} /></span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="bold">AI description check</div>
              <div className="small t-muted">AI reads the descriptions of your {d ? d.items : '…'} active items and suggests corrections: spelling, grammar, and facts that do not match the item's own details (year, denomination, governor…). <b>Nothing changes until you approve.</b> Every approved change is kept in History and can be undone.</div>
            </div>
          </div>
          {d && !d.ai.length && <div className="warn-box small mt">Add a Claude, Gemini or ChatGPT key in Admin → AI Agent first.</div>}
          <label className="check-row mt"><input type="checkbox" checked={writeEmpty} onChange={(e) => setWriteEmpty(e.target.checked)} disabled={run?.running} /> Also write a description for items that have none{d && d.empty ? ` (${d.empty})` : ''}</label>
          <div className="flex gap mt" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            {run?.running
              ? <button className="btn secondary" onClick={() => { stopRef.current = true; }}><X size={18} />Stop</button>
              : resumeAt() > 0
                ? <><button className="btn" onClick={() => start(false)} disabled={d && !d.ai.length}><Sparkles size={18} />Continue the check</button>
                  <button className="btn ghost sm" onClick={() => start(true)} disabled={d && !d.ai.length}>Start over</button></>
                : <button className="btn" onClick={() => start(true)} disabled={d && !d.ai.length}><Sparkles size={18} />{run?.finished ? 'Check again' : 'Check all descriptions'}</button>}
            {run && (
              <span className="small" role="status">
                {run.running && <span className="spin sm" />} {run.checked} checked · {run.suggested} suggestion{run.suggested === 1 ? '' : 's'}{run.left != null && run.running ? ` · ${run.left} left` : ''}{run.by ? ` · ${run.by}` : ''}{run.skipped?.length ? ` · ${run.skipped.length} skipped` : ''}
              </span>
            )}
          </div>
          {run?.running && run.total > 0 && <div className="desc-progress mt" role="progressbar" aria-valuenow={run.checked + (run.skipped?.length || 0)} aria-valuemax={run.total}><span style={{ width: `${Math.min(100, Math.round(((run.checked + (run.skipped?.length || 0)) / run.total) * 100))}%` }} /></div>}
          {run?.note && <div className="note-box small mt">{run.note}</div>}
          {run?.error && <div className="danger-box small mt">{run.error}</div>}
          {!run?.running && run?.skipped?.length > 0 && (
            <div className="note-box small mt">
              The AI did not answer for {run.skipped.length} item{run.skipped.length === 1 ? '' : 's'}: {run.skipped.map((x) => x.code || x.name).join(', ')}. Press <b>Start over</b> later to try {run.skipped.length === 1 ? 'it' : 'them'} again – items already waiting in "To review" are not checked twice.
            </div>
          )}
        </div>

        <div className="mt2"><Seg value={tab} onChange={(v) => { setTab(v); setSel(new Set()); }} options={DTABS.map((t) => ({ ...t, label: t.label + (t.value === 'pending' && c.pending ? ` (${c.pending})` : '') }))} /></div>
        {data.error && <ErrorBox error={data.error} onRetry={data.reload} />}
        {data.loading && !d ? <Spinner /> : !list.length ? (
          <Empty icon={SpellCheck} color="c-purple" title={tab === 'pending' ? 'Nothing to review' : 'No history yet'} text={tab === 'pending' ? 'Run the check: suggested corrections appear here for you to approve or reject.' : ''} />
        ) : (
          <>
            {tab === 'pending' && (
              <div className="flex gap mt" style={{ alignItems: 'center' }}>
                <label className="check-row" style={{ margin: 0 }}><input type="checkbox" checked={allSel} onChange={() => setSel(allSel ? new Set() : new Set(list.map((x) => x.id)))} /> Select all</label>
                <span className="grow" />
                {sel.size > 0 && <button className="btn small" onClick={approveSelected}><Check size={16} />Approve {sel.size}</button>}
              </div>
            )}
            {list.map((s) => {
              const [lab, cls] = DSTATUS[s.status] || [s.status, 'blue'];
              const changedSince = s.status === 'approved' && s.current_value !== s.new_value;
              return (
                <div key={s.id} className={'card pad mt desc-sug' + (sel.has(s.id) ? ' on' : '')}>
                  <div className="flex gap" style={{ alignItems: 'center' }}>
                    {tab === 'pending' && <input type="checkbox" aria-label="Select" checked={sel.has(s.id)} onChange={() => setSel((x) => { const n = new Set(x); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })} />}
                    {s.photo_id ? <img className="desc-thumb" src={fileUrl(s.photo_id, true)} alt="" /> : <span className="desc-thumb"><Package size={18} /></span>}
                    <Link to={`/items/${s.item_id}`} className="grow" style={{ minWidth: 0 }}>
                      <div className="bold ellipsis">{s.item_name}</div>
                      <div className="tiny t-muted">{s.item_code} · {s.reason || 'correction'} · {s.by_ai}</div>
                    </Link>
                    {tab !== 'pending' && <span className={'pill ' + cls}>{lab}</span>}
                  </div>
                  {edit && edit.id === s.id ? (
                    <div className="mt">
                      <textarea className="input" rows={4} value={edit.value} onChange={(e) => setEdit({ id: s.id, value: e.target.value })} aria-label="Description" />
                      <div className="flex gap mt">
                        <Btn className="small" busy={busyId === s.id} onClick={() => act(s.id, 'approve', { value: edit.value })}><Check size={16} />Save & approve</Btn>
                        <button className="btn small secondary" onClick={() => setEdit(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : <DiffText a={s.old_value} b={s.new_value} />}
                  {tab === 'pending' && !(edit && edit.id === s.id) && (
                    <div className="flex gap mt" style={{ flexWrap: 'wrap' }}>
                      <Btn className="small" busy={busyId === s.id} onClick={() => act(s.id, 'approve')}><Check size={16} />Approve</Btn>
                      <button className="btn small secondary" onClick={() => setEdit({ id: s.id, value: s.new_value })}><Pencil size={16} />Edit</button>
                      <button className="btn small secondary" onClick={() => act(s.id, 'reject')}><X size={16} />Reject</button>
                    </div>
                  )}
                  {s.status === 'approved' && (
                    <div className="flex gap mt" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className="tiny t-muted grow">Approved{s.decided_by_name ? ' by ' + s.decided_by_name : ''}{s.decided_at ? ' · ' + dateTime(s.decided_at) : ''}{changedSince ? ' · edited again since' : ''}</span>
                      {!changedSince && <Btn className="small secondary" busy={busyId === s.id} onClick={() => act(s.id, 'undo')}><Undo2 size={16} />Undo</Btn>}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>
    </Layout>
  );
}
