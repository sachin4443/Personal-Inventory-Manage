/* Admin → Marketing → Home tiles & deals (/admin/tiles). No code needed to change the home page:
   - Layout: tiles (default) or the older long list; the "By …" line under the logo; the deal amounts
     ("Under ₹…", "…% off or more") and the gift note at checkout.
   - Tiles: add, edit, reorder, switch on/off, schedule (start / end dates). Each tile has a style, a size, a title,
     an icon, a badge and what it opens. With no tiles saved, the standard tiles are used (built from the shop).
   - A live preview draws the grid with the real products. */
import React, { useMemo, useState } from 'react';
import { ArrowUp, ArrowDown, Plus, Pencil, Trash2, Eye, EyeOff, Save, RotateCcw, LayoutGrid } from 'lucide-react';
import { get, put } from '../api';
import { useApp } from '../store';
import { Btn, Input, Sheet, Seg, Switch, Spinner, ErrorBox, useLoad, useAction, useConfirm } from '../ui';
import { Layout, TopBar } from '../components';
import { TileGrid, TILE_ICONS, defaultTiles } from '../lib/Tiles';
import { BUCKETS, bucketCtx } from '../lib/buckets';
import { COLLECTIONS } from '../lib/catalog';
import { photoUrl, money } from './Shop';

const VARIANTS = [['offer', 'Offer'], ['bucket', 'Deal group'], ['collection', 'Collection'], ['spotlight', 'Product'], ['info', 'Info']];
const SIZES = [['s', 'Small 1×1'], ['w', 'Wide 2×1'], ['t', 'Tall 1×2'], ['xl', 'Big 2×2']];
const TARGETS = [['bucket', 'A deal group'], ['collection', 'A collection'], ['category', 'A category'], ['search', 'A search'], ['product', 'One product'], ['all', 'Full catalogue'], ['app', 'App page'], ['partner', 'Become a seller'], ['link', 'A page of this site']];
const blank = () => ({ id: 't' + Date.now().toString(36), on: true, variant: 'bucket', size: 's', title: '', sub: '', icon: '', badge: '', target: { type: 'bucket', value: 'deal' }, start: '', end: '' });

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
  const sv = site ?? { homeLayout: s0.homeLayout || 'tiles', byline: s0.byline ?? '', underPrice: s0.underPrice || 500, bigOff: s0.bigOff || 50, giftNote: s0.giftNote !== false };
  const market = d.data?.[1];
  const items = market?.items || [];
  const shopBy = useMemo(() => new Map((market?.shops || []).map((x) => [x.slug, x])), [market]);
  const ctx = useMemo(() => bucketCtx({ ...settings, site: { ...s0, underPrice: sv.underPrice, bigOff: sv.bigOff } }, shopBy, null, []), [settings, shopBy, sv.underPrice, sv.bigOff]); // eslint-disable-line react-hooks/exhaustive-deps
  const colls = useMemo(() => COLLECTIONS.map((c) => ({ k: c.key, t: c.name, n: items.filter((i) => i.inStock && c.test(i)).length })).filter((c) => c.n > 0), [items]);
  const dirty = list !== null;
  const move = (k, dir) => { const n = [...tiles]; const [x] = n.splice(k, 1); n.splice(k + dir, 0, x); setList(n); };
  const saveTiles = () => run(async () => { const r = await put('/admin/tiles', { list: tiles }); setList(null); d.reload(); reloadSettings && reloadSettings(); return r; }, 'Tiles saved');
  const saveSite = () => run(async () => { await put('/admin/site', sv); setSite(null); reloadSettings && reloadSettings(); }, 'Saved');
  const startFromStandard = () => setList(defaultTiles({ ctx, items, me: null, inApp: false, collections: colls }).map((t) => ({ ...t, on: true, start: '', end: '', badge: t.badge || '', sub: t.sub || '', icon: t.icon || '' })));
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
              <Switch checked={sv.giftNote} onChange={(v) => upd({ giftNote: v })} label="Gift wrap and gift message at checkout" hint="Shoppers can tick “This is a gift” and add a short message (sent with the order note)." />
              <p className="tiny t-muted">Free delivery uses each seller’s own “free above” amount (Business details → Delivery), or the site default of {settings?.freeDelivery != null ? money(settings.freeDelivery) : '—'}.</p>
              <Btn busy={busy} disabled={site === null} onClick={saveSite}><Save size={16} />Save</Btn>
            </section>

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
        <Input label="Short text (optional)" maxLength={120} value={t.sub} onChange={(e) => set({ sub: e.target.value })} />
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
        <Switch checked={t.on !== false} onChange={(v) => set({ on: v })} label="Show this tile" />
      </div>
    </Sheet>
  );
}
