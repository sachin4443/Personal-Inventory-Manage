/* Admin → Marketing → Home tiles & deals (/admin/tiles). No code needed to change the home page:
   - Layout: tiles (default) or the older long list; the "By …" line under the logo; the deal amounts
     ("Under ₹…", "…% off or more") and the gift note at checkout.
   - Tiles: add, edit, reorder, switch on/off, schedule (start / end dates). Each tile has a style, a size, a title,
     an icon, a badge and what it opens. With no tiles saved, the standard tiles are used (built from the shop).
   - A live preview draws the grid with the real products. */
import React, { useMemo, useRef, useState } from 'react';
import { ArrowUp, ArrowDown, Plus, Pencil, Trash2, Eye, EyeOff, Save, RotateCcw, LayoutGrid, ImagePlus, X } from 'lucide-react';
import { get, put, post } from '../api';
import { useApp } from '../store';
import { Btn, Input, Sheet, Seg, Switch, Spinner, ErrorBox, useLoad, useAction, useConfirm, useToast } from '../ui';
import { Layout, TopBar } from '../components';
import { standardCopy } from '../lib/tileCopy';
import { CompactHero } from '../lib/Hero';
import { TileGrid, TILE_ICONS, defaultTiles } from '../lib/Tiles';
import { BUCKETS, bucketCtx } from '../lib/buckets';
import { COLLECTIONS } from '../lib/catalog';
import { photoUrl, money } from './Shop';

const VARIANTS = [['offer', 'Offer'], ['bucket', 'Deal group'], ['collection', 'Collection'], ['spotlight', 'Product'], ['info', 'Info']];
const SIZES = [['s', 'Small 1×1'], ['w', 'Wide 2×1'], ['t', 'Tall 1×2'], ['xl', 'Big 2×2']];
const TARGETS = [['bucket', 'A deal group'], ['collection', 'A collection'], ['category', 'A category'], ['search', 'A search'], ['product', 'One product'], ['all', 'Full catalogue'], ['app', 'App page'], ['partner', 'Become a seller'], ['link', 'A page of this site']];
const blank = () => ({ id: 't' + Date.now().toString(36), on: true, variant: 'bucket', size: 's', title: '', sub: '', icon: '', badge: '', target: { type: 'bucket', value: 'deal' }, start: '', end: '', visual: 'auto', art: [], interval: 4, rotate: true, animate: true });

export default function AdminTiles() {
  const { settings, loadSettings: reloadSettings } = useApp();
  // products for the preview: the marketplace list, or the home shop when the site shows one shop
  const loadProducts = async () => {
    const m = await get('/market').catch(() => null);
    if (m && m.enabled !== false && (m.items || []).length) return m;
    const home = settings?.site?.homeShop;
    if (!home) return m || { items: [], shops: [] };
    const sh = await get(`/shop/${home}`).catch(() => null);
    return sh ? { items: (sh.items || []).map((i) => ({ ...i, shop: home })), shops: [{ ...(sh.shop || {}), slug: home }] } : { items: [], shops: [] };
  };
  const d = useLoad(() => Promise.all([get('/admin/tiles'), loadProducts()]), [settings?.site?.homeShop]);
  const [list, setList] = useState(null);
  const [site, setSite] = useState(null);
  const [edit, setEdit] = useState(null);
  const [busy, run] = useAction();
  const confirm = useConfirm();
  const saved = d.data?.[0]?.list;
  const tiles = list ?? saved ?? [];
  const s0 = settings?.site || {};
  const sv = site ?? { homeLayout: s0.homeLayout || 'tiles', byline: s0.byline ?? '', underPrice: s0.underPrice || 500, bigOff: s0.bigOff || 50, giftNote: s0.giftNote !== false, earlyAccessHours: s0.earlyAccessHours || 0 };
  const market = d.data?.[1];
  const items = market?.items || [];
  const shopBy = useMemo(() => new Map((market?.shops || []).map((x) => [x.slug, x])), [market]);
  const ctx = useMemo(() => bucketCtx({ ...settings, site: { ...s0, underPrice: sv.underPrice, bigOff: sv.bigOff } }, shopBy, null, []), [settings, shopBy, sv.underPrice, sv.bigOff]); // eslint-disable-line react-hooks/exhaustive-deps
  const colls = useMemo(() => COLLECTIONS.map((c) => ({ k: c.key, t: c.name, n: items.filter((i) => i.inStock && c.test(i)).length })).filter((c) => c.n > 0), [items]);
  const dirty = list !== null;
  const move = (k, dir) => { const n = [...tiles]; const [x] = n.splice(k, 1); n.splice(k + dir, 0, x); setList(n); };
  const saveTiles = () => run(async () => { const r = await put('/admin/tiles', { list: tiles }); setList(null); d.reload(); reloadSettings && reloadSettings(); return r; }, 'Tiles saved');
  const saveSite = () => run(async () => { await put('/admin/site', sv); setSite(null); reloadSettings && reloadSettings(); }, 'Saved');
  const startFromStandard = () => setList(defaultTiles({ ctx, items, me: null, inApp: false, collections: colls }).map((t) => ({ ...t, on: true, start: '', end: '', badge: t.badge || '', sub: t.sub || '', icon: t.icon || '', visual: 'auto', art: [], interval: 4, rotate: true, animate: true })));
  const upd = (patch) => setSite({ ...sv, ...patch });
  return (
    <Layout>
      <TopBar title="Home tiles & deals" back="/admin" />
      <div className="page at-page">
        {d.error && <ErrorBox error={d.error} />}
        {!d.data ? <Spinner /> : (
          <>
            <section className="card at-site">
              <h2>Home page</h2>
              <Seg value={sv.homeLayout} onChange={(v) => upd({ homeLayout: v })} options={[{ value: 'tiles', label: 'Tiles' }, { value: 'list', label: 'Long list (older style)' }]} />
              <div className="at-grid2">
                <Input label="Line under the logo" hint="Small, under the name. Empty = none." maxLength={40} value={sv.byline} onChange={(e) => upd({ byline: e.target.value })} />
                <Input label='"Under ₹…" deal group' type="number" min="1" value={sv.underPrice} onChange={(e) => upd({ underPrice: e.target.value })} />
                <Input label='"…% off or more" deal group' type="number" min="5" max="90" value={sv.bigOff} onChange={(e) => upd({ bigOff: e.target.value })} suffix="%" />
              </div>
              <Input label="Early access for loyal collectors" type="number" min="0" max="168" value={sv.earlyAccessHours} onChange={(e) => upd({ earlyAccessHours: e.target.value })} suffix="hours"
                hint="New pieces can be ordered first by Silver and Gold collectors (3+ delivered orders or ₹5,000+ spent) for this many hours. 0 = off (everyone can order at once)." />
              <Switch checked={sv.giftNote} onChange={(v) => upd({ giftNote: v })} label="Gift wrap and gift message at checkout" hint="Shoppers can tick “This is a gift” and add a short message (sent with the order note)." />
              <p className="tiny t-muted">Free delivery uses each seller’s own “free above” amount (Business details → Delivery), or the site default of {settings?.freeDelivery != null ? money(settings.freeDelivery) : '—'}.</p>
              <Btn busy={busy} disabled={site === null} onClick={saveSite}><Save size={16} />Save</Btn>
            </section>

            <HeroCard />
            <FooterCard />

            <section className="card at-list">
              <div className="at-head">
                <h2>Tiles</h2>
                <div className="flex gap wrap">
                  {!tiles.length && <button type="button" className="btn secondary small" onClick={startFromStandard}><LayoutGrid size={15} />Start from the standard tiles</button>}
                  <button type="button" className="btn small" onClick={() => setEdit({ t: blank(), k: -1 })}><Plus size={15} />Add tile</button>
                </div>
              </div>
              {!tiles.length && <p className="small t-muted">No tiles saved: the home page shows the standard tiles (deals, collections, the full catalogue, the app). Add your own to choose exactly what shows.</p>}
              <ol className="at-rows">
                {tiles.map((t, k) => {
                  const Icon = TILE_ICONS[t.icon] || LayoutGrid;
                  return (
                    <li key={t.id} className={t.on === false ? 'off' : ''}>
                      <span className="at-ico"><Icon size={18} /></span>
                      <span className="grow"><b>{t.title}</b><small className="t-muted"> · {VARIANTS.find((x) => x[0] === t.variant)?.[1]} · {SIZES.find((x) => x[0] === t.size)?.[1]}{t.start || t.end ? ` · ${t.start || '…'} → ${t.end || '…'}` : ''}</small></span>
                      <button type="button" className="btn ghost small icon" aria-label="Move up" disabled={k === 0} onClick={() => move(k, -1)}><ArrowUp size={16} /></button>
                      <button type="button" className="btn ghost small icon" aria-label="Move down" disabled={k === tiles.length - 1} onClick={() => move(k, 1)}><ArrowDown size={16} /></button>
                      <button type="button" className="btn ghost small icon" aria-label={t.on === false ? 'Show' : 'Hide'} onClick={() => setList(tiles.map((x, n) => (n === k ? { ...x, on: x.on === false } : x)))}>{t.on === false ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                      <button type="button" className="btn ghost small icon" aria-label="Edit" onClick={() => setEdit({ t, k })}><Pencil size={16} /></button>
                      <button type="button" className="btn ghost small icon" aria-label="Delete" onClick={async () => { if (await confirm({ title: `Delete the tile "${t.title}"?`, ok: 'Delete', danger: true })) setList(tiles.filter((_, n) => n !== k)); }}><Trash2 size={16} /></button>
                    </li>
                  );
                })}
              </ol>
              {dirty && (
                <div className="flex gap">
                  <Btn busy={busy} onClick={saveTiles}><Save size={16} />Save tiles</Btn>
                  <button type="button" className="btn ghost" onClick={() => setList(null)}><RotateCcw size={15} />Undo changes</button>
                </div>
              )}
            </section>

            <section className="card at-preview">
              <h2>Preview</h2>
              <p className="tiny t-muted">With today’s products. Tiles with no products hide; empty places fill with products automatically. Narrow the window to see the phone layout.</p>
              <TileGrid tiles={tiles} items={items} ctx={ctx} me={null} inApp={false} collections={colls} pool={[...items].sort((a, b) => Number(b.id) - Number(a.id))}
                photoUrl={photoUrl} money={(v) => money(v)} onGo={() => {}} />
            </section>
          </>
        )}
      </div>
      {edit && <TileSheet t={edit.t} colls={colls} onClose={() => setEdit(null)} onSave={(t) => { setList(edit.k < 0 ? [...tiles, t] : tiles.map((x, n) => (n === edit.k ? t : x))); setEdit(null); }} />}
    </Layout>
  );
}

function TileSheet({ t: t0, colls, onClose, onSave }) {
  const [t, setT] = useState(t0);
  const set = (patch) => setT({ ...t, ...patch });
  const setTarget = (patch) => setT({ ...t, target: { ...t.target, ...patch } });
  const tg = t.target || {};
  return (
    <Sheet title={t0.title ? 'Edit tile' : 'New tile'} onClose={onClose} footer={<Btn disabled={!t.title.trim()} onClick={() => onSave({ ...t, title: t.title.trim() })}>Done</Btn>}>
      <div className="at-form">
        <Input label="Title" maxLength={60} value={t.title} onChange={(e) => set({ title: e.target.value })} hint="{off} and {under} become the amounts set above." />
        <SubtitleEditor t={t} set={set} />
        <div className="at-grid2">
          <label className="field"><span className="field-label">Style</span><select value={t.variant} onChange={(e) => set({ variant: e.target.value })}>{VARIANTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="field"><span className="field-label">Size</span><select value={t.size} onChange={(e) => set({ size: e.target.value })}>{SIZES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="field"><span className="field-label">Icon</span><select value={t.icon} onChange={(e) => set({ icon: e.target.value })}><option value="">Automatic</option>{Object.keys(TILE_ICONS).map((k) => <option key={k} value={k}>{k}</option>)}</select></label>
          <Input label="Badge (optional)" maxLength={24} value={t.badge} onChange={(e) => set({ badge: e.target.value })} hint="e.g. New, Diwali, 50% off" />
        </div>
        <label className="field"><span className="field-label">Opens</span><select value={tg.type} onChange={(e) => setTarget({ type: e.target.value, value: e.target.value === 'bucket' ? 'deal' : e.target.value === 'collection' ? (colls[0]?.k || 'british') : '' })}>{TARGETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {tg.type === 'bucket' && <label className="field"><span className="field-label">Deal group</span><select value={tg.value} onChange={(e) => setTarget({ value: e.target.value })}>{BUCKETS.map((b) => <option key={b.key} value={b.key}>{b.name.replace('{off}', 'N').replace('{under}', 'N')}{b.personal ? ' (signed-in shoppers)' : ''}</option>)}</select></label>}
        {tg.type === 'collection' && <label className="field"><span className="field-label">Collection</span><select value={tg.value} onChange={(e) => setTarget({ value: e.target.value })}>{COLLECTIONS.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>}
        {['category', 'search', 'product', 'link'].includes(tg.type) && (
          <Input label={{ category: 'Category name (as in Categories)', search: 'Search words', product: 'Product: shop/number (e.g. seetaram/12)', link: 'Page address (starts with /)' }[tg.type]} value={tg.value} onChange={(e) => setTarget({ value: e.target.value })} />
        )}
        <div className="at-grid2">
          <Input label="Show from (optional)" type="date" value={t.start} onChange={(e) => set({ start: e.target.value })} />
          <Input label="Show until (optional)" type="date" value={t.end} onChange={(e) => set({ end: e.target.value })} />
        </div>
        <TilePicture t={t} set={set} />
        <Switch checked={t.on !== false} onChange={(v) => set({ on: v })} label="Show this tile" />
      </div>
    </Sheet>
  );
}

/* The tile's picture: photos of its own products (changing slowly), the admin's own pictures, or the icon only;
   seconds per picture; and the movement on or off. Visitors who ask for less motion always see one still picture. */
const shrink = async (file, max = 1000) => {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('This file is not a picture.')); i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const webp = c.toDataURL('image/webp', 0.86); // keeps a see-through background
    return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', 0.86);
  } finally { URL.revokeObjectURL(url); }
};
function TilePicture({ t, set }) {
  const toast = useToast();
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const art = t.art || [];
  const visual = t.visual || 'auto';
  async function add(files) {
    setBusy(true);
    try {
      const ids = [...art];
      for (const f of [...files].slice(0, 6 - ids.length)) ids.push((await post('/admin/tiles/art', { image: await shrink(f) })).id);
      set({ art: ids, visual: 'custom' });
    } catch (e) { toast(e, 'err'); } finally { setBusy(false); if (ref.current) ref.current.value = ''; }
  }
  return (
    <fieldset className="at-pic">
      <legend>Picture</legend>
      <Seg value={visual} onChange={(v) => set({ visual: v })} options={[{ value: 'auto', label: 'Product photos' }, { value: 'custom', label: 'My own pictures' }, { value: 'icon', label: 'Icon only' }]} />
      <p className="tiny t-muted">
        {visual === 'auto' && 'Photos of this tile’s own products, a few at a time (at most 2 per seller), in a different order on each visit.'}
        {visual === 'custom' && 'Up to 6 pictures (JPG, PNG or WebP). A see-through background looks best.'}
        {visual === 'icon' && 'No photos: just the icon, with its small animation.'}
      </p>
      {visual === 'custom' && (
        <div className="at-art">
          {art.map((id) => (
            <span key={id} className="at-art-pic"><img src={`/api/tile-art/${id}`} alt="" width="72" height="72" />
              <button type="button" className="icon-btn" aria-label="Remove this picture" onClick={() => set({ art: art.filter((x) => x !== id) })}><X size={14} /></button></span>
          ))}
          {art.length < 6 && (
            <label className="at-art-add">
              <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => add(e.target.files)} />
              {busy ? <Spinner /> : <><ImagePlus size={20} aria-hidden="true" /><span>Add</span></>}
            </label>
          )}
        </div>
      )}
      {visual !== 'icon' && (
        <div className="at-grid2">
          <label className="field"><span className="field-label">Each picture shows for</span>
            <select value={t.interval || 4} onChange={(e) => set({ interval: Number(e.target.value) })}>{[3, 4, 5, 6, 8, 10, 15].map((n) => <option key={n} value={n}>{n} seconds</option>)}</select></label>
          <Switch checked={t.rotate !== false} onChange={(v) => set({ rotate: v })} label="Change pictures" />
        </div>
      )}
      <Switch checked={t.animate !== false} onChange={(v) => set({ animate: v })} label="Movement (slow zoom, icon animation, gold shine)" />
    </fieldset>
  );
}

/* Footer & contact: what the website footer and the app's Menu show. Empty = hidden. */
function FooterCard() {
  const { settings, reloadSettings } = useApp();
  const f0 = settings?.footer || {};
  const [f, setF] = useState(null);
  const [busy, run] = useAction();
  const v = f ?? { phone: f0.phone || '', whatsapp: f0.whatsapp || '', email: f0.email || '', address: f0.address || '', instagram: f0.instagram || '', facebook: f0.facebook || '', youtube: f0.youtube || '', x: f0.x || '', newsletter: f0.newsletter !== false };
  const upd = (patch) => setF({ ...v, ...patch });
  const save = () => run(async () => { await put('/admin/footer', v); setF(null); reloadSettings && reloadSettings(); }, 'Footer saved');
  return (
    <section className="card at-site at-foot">
      <h2>Footer &amp; contact</h2>
      <p className="small t-muted">Shown in the website footer and the app’s Menu. Leave a field empty to hide it. Links to pages (Shop, Collectors, Help, Account, policies) are added automatically.</p>
      <div className="at-grid2">
        <Input label="Phone" inputMode="tel" maxLength={20} value={v.phone} onChange={(e) => upd({ phone: e.target.value })} hint="10 digits, or with +country code" />
        <Input label="WhatsApp number" inputMode="tel" maxLength={20} value={v.whatsapp} onChange={(e) => upd({ whatsapp: e.target.value })} hint="Empty = the phone number" />
        <Input label="Business email" type="email" maxLength={120} value={v.email} onChange={(e) => upd({ email: e.target.value })} />
        <Input label="Business name and address" maxLength={240} value={v.address} onChange={(e) => upd({ address: e.target.value })} />
        <Input label="Instagram page" type="url" placeholder="https://instagram.com/…" value={v.instagram} onChange={(e) => upd({ instagram: e.target.value })} />
        <Input label="Facebook page" type="url" placeholder="https://facebook.com/…" value={v.facebook} onChange={(e) => upd({ facebook: e.target.value })} />
        <Input label="YouTube channel" type="url" placeholder="https://youtube.com/@…" value={v.youtube} onChange={(e) => upd({ youtube: e.target.value })} />
        <Input label="X (Twitter)" type="url" placeholder="https://x.com/…" value={v.x} onChange={(e) => upd({ x: e.target.value })} />
      </div>
      <Switch checked={v.newsletter} onChange={(x) => upd({ newsletter: x })} label="“Offers by email” box in the footer" hint="Visitors tick a consent box; each sign-up is saved as a lead (Khata → Leads) with the time of consent. Nothing is emailed automatically." />
      <Btn busy={busy} disabled={f === null} onClick={save}><Save size={16} />Save footer</Btn>
    </section>
  );
}

/* Subtitle: the small line under the title (titles stay plain). Up to 3 lines take turns slowly; each in English, Hindi
   and Hinglish. Empty = the standard line for this tile (shown greyed in the boxes). */
function SubtitleEditor({ t, set }) {
  const std = standardCopy(t);
  const own = t.subs && t.subs.length ? t.subs : (t.sub ? [{ en: t.sub, hi: '', hl: '' }] : []);
  const rows = own.length ? own : [{ en: '', hi: '', hl: '' }];
  const put1 = (k, f, val) => set({ sub: '', subs: rows.map((r, n) => (n === k ? { ...r, [f]: val } : r)) });
  return (
    <fieldset className="at-subs">
      <legend>Subtitle</legend>
      <p className="tiny t-muted">A short, inviting line under the title (2–6 words). Add up to 3; they take turns slowly. Empty = the standard line{std.length ? `: “${std.map((x) => x.en).join('” / “')}”` : ''}.</p>
      {rows.map((r, k) => (
        <div key={k} className="at-sub-row">
          <Input label={`Line ${k + 1} · English`} maxLength={60} value={r.en} placeholder={std[k]?.en || ''} onChange={(e) => put1(k, 'en', e.target.value)} />
          <Input label="हिंदी" lang="hi" maxLength={60} value={r.hi} placeholder={std[k]?.hi || ''} onChange={(e) => put1(k, 'hi', e.target.value)} />
          <Input label="Hinglish" maxLength={60} value={r.hl} placeholder={std[k]?.hl || ''} onChange={(e) => put1(k, 'hl', e.target.value)} />
          {(rows.length > 1 || r.en || r.hi || r.hl) && <button type="button" className="btn ghost small icon" aria-label={`Remove line ${k + 1}`} onClick={() => set({ sub: '', subs: rows.filter((_, n) => n !== k) })}><X size={16} /></button>}
        </div>
      ))}
      {rows.length < 3 && <button type="button" className="btn secondary small" onClick={() => set({ sub: '', subs: [...rows, { en: '', hi: '', hl: '' }] })}><Plus size={15} />Add a line</button>}
    </fieldset>
  );
}

/* Home banner: the compact brand hero (its words can be changed) or an offer banner with its own pictures, words, button and dates. */
const L3 = { en: '', hi: '', hl: '' };
function HeroCard() {
  const { reloadSettings } = useApp();
  const st = useLoad(() => get('/admin/hero'), []);
  const [hv, setH] = useState(null);
  const [busy, run] = useAction();
  const [up, setUp] = useState('');
  const toast = useToast();
  if (st.loading || !st.data) return <section className="card at-site at-hero"><h2>Home banner</h2><Spinner /></section>;
  const h0 = st.data.hero || {};
  const v = hv ?? { mode: h0.mode || 'brand', kicker: { ...L3, ...h0.kicker }, title: { ...L3, ...h0.title }, text: { ...L3, ...h0.text }, cta: { ...L3, ...h0.cta }, link: h0.link || '', image: h0.image || '', imageMobile: h0.imageMobile || '', posX: h0.posX ?? 50, posY: h0.posY ?? 55, start: h0.start || '', end: h0.end || '' };
  const upd = (patch) => setH({ ...v, ...patch });
  const lang = (k, l, val) => upd({ [k]: { ...v[k], [l]: val } });
  const pick = async (k, file) => {
    if (!file) return;
    setUp(k);
    try { const r = await post('/admin/tiles/art', { image: await shrink(file, k === 'image' ? 1600 : 900) }); upd({ [k]: r.id }); } catch (e) { toast(e, 'err'); } finally { setUp(''); }
  };
  const save = () => run(async () => { await put('/admin/hero', v); setH(null); st.reload && st.reload(); reloadSettings && reloadSettings(); }, 'Home banner saved');
  const promo = v.mode === 'promo';
  const preview = { promo: promo && !!v.image, kicker: v.kicker, title: v.title, text: v.text, cta: v.cta, link: '', image: v.image, imageMobile: v.imageMobile || v.image, posX: v.posX, posY: v.posY };
  const row = (k, label, max) => (
    <div className="at-sub-row at-hero-row">
      <Input label={`${label} · English`} maxLength={max} value={v[k].en} onChange={(e) => lang(k, 'en', e.target.value)} />
      <Input label="हिंदी" lang="hi" maxLength={max} value={v[k].hi} onChange={(e) => lang(k, 'hi', e.target.value)} />
      <Input label="Hinglish" maxLength={max} value={v[k].hl} onChange={(e) => lang(k, 'hl', e.target.value)} />
    </div>
  );
  return (
    <section className="card at-site at-hero">
      <h2>Home banner</h2>
      <p className="small t-muted">The short band at the top of the home page: a headline and one button. Empty boxes use the standard words (“Every note and coin holds a memory.” · “Explore collection”). Phones show the headline and button only.</p>
      <Seg value={v.mode} onChange={(m) => upd({ mode: m })} options={[{ value: 'brand', label: 'Brand banner' }, { value: 'promo', label: 'Offer banner' }]} />
      {row('kicker', 'Small line above', 60)}
      {row('title', 'Headline', 70)}
      {row('text', 'Short text (computer only)', 140)}
      {row('cta', 'Button', 28)}
      <Input label="Button link" maxLength={300} placeholder="/?view=all" value={v.link} onChange={(e) => upd({ link: e.target.value })} hint="A page of this shop (e.g. /deals/big-discount) or an https:// address. Empty = Explore collection." />
      {promo && (
        <>
          <div className="at-grid2">
            {[['image', 'Picture for computers (wide, at least 1600 px)'], ['imageMobile', 'Picture for phones (optional, about 760 × 340)']].map(([k, label]) => (
              <label key={k} className="field">
                <span className="field-label">{label}</span>
                <span className="at-hero-pick">
                  {v[k] ? <img src={`/api/tile-art/${v[k]}?w=480`} alt="" /> : <span className="t-muted small">No picture</span>}
                  <span className="btn secondary small"><ImagePlus size={15} />{up === k ? 'Uploading…' : 'Choose'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => pick(k, e.target.files[0])} /></span>
                  {v[k] && <button type="button" className="btn ghost small icon" aria-label="Remove picture" onClick={() => upd({ [k]: '' })}><X size={15} /></button>}
                </span>
              </label>
            ))}
          </div>
          <div className="at-grid2">
            <Input label="Picture focus, left ↔ right (%)" type="number" min="0" max="100" value={v.posX} onChange={(e) => upd({ posX: e.target.value })} />
            <Input label="Picture focus, top ↕ bottom (%)" type="number" min="0" max="100" value={v.posY} onChange={(e) => upd({ posY: e.target.value })} />
            <Input label="Starts (optional)" type="date" value={v.start} onChange={(e) => upd({ start: e.target.value })} />
            <Input label="Ends (optional)" type="date" value={v.end} onChange={(e) => upd({ end: e.target.value })} hint="After this date the brand banner shows again by itself." />
          </div>
        </>
      )}
      <div className="at-hero-prev" aria-label="Preview"><div className="store sk-glass"><CompactHero hero={preview} market={false} /></div></div>
      <Btn busy={busy} disabled={hv === null} onClick={save}><Save size={16} />Save banner</Btn>
    </section>
  );
}
