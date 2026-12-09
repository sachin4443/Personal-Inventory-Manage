import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Package, CheckSquare, Download, SlidersHorizontal, Trash2, Link2, X, Pencil, ShoppingCart, Tag, Share2, PackagePlus, PackageMinus, AlarmClock, Copy, Upload, Images, Camera, MoreVertical, Eye, EyeOff, ChevronDown, ChevronRight, FileSpreadsheet, Store, Plus, Globe, Lock } from 'lucide-react';
import { get, post, put, del, getBlob, fileUrl } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, TbBtn, Fab, SearchBox, FileGallery, PdfSheet, uploadFile } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useToast, useConfirm, Sheet, Btn, Input, Select, Chips, Switch, useAction } from '../ui';
import { money, qty, date, today } from '../format';
import { copyText, share, saveFile } from '../native';
import { ImportSheet } from '../importer';

let metaCache = null;
export function useItemMeta() {
  const [m, setM] = useState(metaCache);
  useEffect(() => { if (!metaCache) get('/items/meta').then((x) => { metaCache = x; setM(x); }).catch(() => {}); }, []);
  return m;
}

const SHOW = [{ value: 'active', label: 'Active' }, { value: 'published', label: 'Published' }, { value: 'private', label: 'Private' }, { value: 'inactive', label: 'Inactive' }, { value: 'nophoto', label: 'No photo' }, { value: 'all', label: 'All' }];

export function ItemsPage() {
  const nav = useNavigate();
  const { can } = useApp();
  const toast = useToast(); const confirm = useConfirm();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const stock = sp.get('stock') || 'all';
  const show = sp.get('show') || 'active';
  const [cat, setCat] = useState('');
  const [sort, setSort] = useState('name');
  const [filters, setFilters] = useState(false);
  const [sel, setSel] = useState(null); // Set when selecting
  const [pdf, setPdf] = useState(false);
  const [linkSheet, setLinkSheet] = useState(false);
  const [menu, setMenu] = useState(false);
  const [imp, setImp] = useState(false);
  const [match, setMatch] = useState(false);
  const [uploading, setUploading] = useState(null);
  const quickRef = useRef(null); const quickFor = useRef(null);
  const cats = useLoad(() => get('/categories'), []);
  const qs = `sort=${sort}${stock !== 'all' ? '&stock=' + stock : ''}${cat ? '&category=' + cat : ''}${show === 'active' ? '&active=1' : show === 'inactive' ? '&active=0' : show === 'nophoto' ? '&photo=0' : show === 'published' ? '&active=1&shop=1' : show === 'private' ? '&shop=0' : ''}`;
  const items = useLoad(() => get('/items?' + qs), [qs]);
  const list = useMemo(() => (items.data || []).filter((i) => !q || [i.name, i.code, i.category, i.serial_no, i.country, i.denomination, i.year_series, i.grade].join(' ').toLowerCase().includes(q.toLowerCase())), [items.data, q]);
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const setParam = (k, v) => { sp.set(k, v); setSp(sp, { replace: true }); };

  async function bulkDelete() {
    const ids = [...sel];
    if (!await confirm({ title: `Delete ${ids.length} item(s)?`, message: 'Their photos are deleted too. This cannot be undone. Tip: “Deactivate” hides items without deleting them.', ok: 'Delete', danger: true })) return;
    try { await post('/items/bulk-delete', { ids }); }
    catch (e) {
      if (e.code !== 'CONFLICT') { toast(e, 'err'); return; }
      if (!await confirm({ title: 'Items are used in bills', message: e.message, ok: 'Delete anyway', danger: true })) return;
      try { await post('/items/bulk-delete', { ids, force: true }); } catch (e2) { toast(e2, 'err'); return; }
    }
    toast('Deleted', 'ok'); setSel(null); items.reload();
  }
  async function bulkActive(active) {
    try { const r = await post('/items/bulk-active', { ids: [...sel], active }); toast(`${r.updated} item(s) ${active ? 'activated' : 'deactivated'}`, 'ok'); setSel(null); items.reload(); } catch (e) { toast(e, 'err'); }
  }
  async function bulkShop(inShop) {
    try { const r = await post('/items/bulk-shop', { ids: [...sel], inShop }); toast(`${r.updated} item(s) ${inShop ? 'published on the website' : 'made private'}`, 'ok'); setSel(null); items.reload(); } catch (e) { toast(e, 'err'); }
  }
  async function quickUpload(files) {
    const it = quickFor.current;
    if (!it || !files.length) return;
    const arr = Array.from(files).slice(0, 10);
    try {
      for (const [n, f] of arr.entries()) { setUploading({ id: it.id, text: `${n + 1}/${arr.length}` }); await uploadFile({ file: f, ownerType: 'item', ownerId: it.id, kind: 'photo' }); }
      toast(`${arr.length} photo(s) added to ${it.code}`, 'ok'); items.reload();
    } catch (e) { toast(e, 'err'); } finally { setUploading(null); }
  }
  async function exportXlsx() { setMenu(false); try { const f = await getBlob('/data/export/items.xlsx'); await saveFile(f.blob, f.name); } catch (e) { toast(e, 'err'); } }

  return (
    <Layout>
      <TopBar title="Items" right={<>
        {can('staff') && <TbBtn icon={Upload} label="Import / photos" onClick={() => setMenu(true)} />}
        <TbBtn icon={Download} label="Export PDF" onClick={() => setPdf(true)} />
        <TbBtn icon={sel ? X : CheckSquare} label={sel ? 'Cancel selection' : 'Select'} onClick={() => setSel(sel ? null : new Set())} />
      </>} />
      <div className="page">
        {sel && (
          <div className="selectbar">
            <b style={{ flex: 1 }}>{sel.size} selected</b>
            <button className="btn" onClick={() => setSel(new Set(list.map((i) => i.id)))}>All</button>
            <button className="btn" disabled={!sel.size} onClick={() => setLinkSheet(true)} aria-label="Link"><Link2 size={16} /></button>
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={() => bulkShop(true)} aria-label="Publish on website" title="Publish on website"><Globe size={16} /></button>}
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={() => bulkShop(false)} aria-label="Make private" title="Make private"><Lock size={16} /></button>}
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={() => bulkActive(true)} aria-label="Activate" title="Activate"><Eye size={16} /></button>}
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={() => bulkActive(false)} aria-label="Deactivate" title="Deactivate"><EyeOff size={16} /></button>}
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={bulkDelete} aria-label="Delete"><Trash2 size={16} /></button>}
          </div>
        )}
        <div className="flex gap">
          <SearchBox value={q} onChange={setQ} placeholder="Search name, code, serial…" />
          <button className="icon-btn" style={{ width: 46, height: 46 }} aria-label="Filters" onClick={() => setFilters(true)}><SlidersHorizontal size={20} /></button>
        </div>
        <div className="mt"><Chips value={show} onChange={(v) => setParam('show', v)} options={SHOW} /></div>
        <div className="mt"><Chips value={stock} onChange={(v) => setParam('stock', v)} options={[{ value: 'all', label: 'Any stock' }, { value: 'in', label: 'In stock' }, { value: 'low', label: 'Low stock' }, { value: 'out', label: 'Out of stock' }]} /></div>
        <ErrorBox error={items.error} onRetry={items.reload} />
        {items.loading && !items.data ? <Spinner /> : list.length ? (
          <>
            <div className="small t-muted mb">{list.length} item(s) · Value {money(list.reduce((s, i) => s + i.stock * i.cost_price, 0))}
              {show === 'nophoto' && can('staff') && <> · <button className="mini-btn" onClick={() => setMatch(true)}><Images size={14} />Add many photos by file name</button></>}</div>
            <div className="list">
              {list.map((i) => (
                <div key={i.id} className={'row ' + (sel && sel.has(i.id) ? 'selected ' : '') + (i.active ? '' : 'inactive')} role="button" tabIndex={0}
                  onClick={() => (sel ? toggle(i.id) : nav('/items/' + i.id))} onKeyDown={(e) => { if (e.key === 'Enter') (sel ? toggle(i.id) : nav('/items/' + i.id)); }}>
                  {sel && <input type="checkbox" readOnly checked={sel.has(i.id)} style={{ width: 20, height: 20, accentColor: 'var(--primary)' }} />}
                  <div className="thumb">{i.thumb_id ? <img src={fileUrl(i.thumb_id, true)} alt="" loading="lazy" /> : <Package size={22} />}</div>
                  <div className="grow">
                    <div className="title">{i.name} {!i.active && <span className="badge">Inactive</span>}{i.active && !i.in_shop && <span className="badge private"><Lock size={10} /> Private</span>}</div>
                    <div className="sub">{i.code}{i.category ? ' · ' + i.category : ''}{i.grade ? ' · ' + i.grade : ''}{i.serial_no ? ' · #' + i.serial_no : ''}</div>
                    <div className="small"><span className={i.stock <= 0 ? 't-red bold' : i.min_stock > 0 && i.stock <= i.min_stock ? 't-orange bold' : 't-muted'}>Stock {qty(i.stock)} {i.unit}</span> · <b className="t-green">{money(i.sale_price)}</b>{i.photo_count > 1 ? <span className="t-muted"> · {i.photo_count} photos</span> : ''}</div>
                  </div>
                  {!i.thumb_id && !sel && can('staff') && (
                    <button className="mini-btn" onClick={(e) => { e.stopPropagation(); quickFor.current = i; quickRef.current.click(); }} disabled={uploading?.id === i.id}>
                      {uploading?.id === i.id ? <><span className="spin" />{uploading.text}</> : <><Camera size={14} />Photo</>}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        ) : !items.loading && (
          <Empty icon={Package} title={q || stock !== 'all' || cat || show !== 'active' ? 'No matching items' : 'No items yet'} text={q ? 'Try another search.' : 'Add your first item, or import your Excel sheet.'}
            action={can('staff') && <div className="flex gap" style={{ justifyContent: 'center' }}><button className="btn" onClick={() => nav('/items/new')}>Add item</button><button className="btn secondary" onClick={() => setImp(true)}><FileSpreadsheet size={18} />Import Excel</button></div>} />
        )}
      </div>
      <input ref={quickRef} type="file" accept="image/*" multiple hidden onChange={(e) => { quickUpload(e.target.files); e.target.value = ''; }} />
      {can('staff') && !sel && <Fab label="Add item" onClick={() => nav('/items/new')} />}
      {menu && (
        <Sheet title="Import & photos" onClose={() => setMenu(false)}>
          <div className="list">
            <button className="row" onClick={() => { setMenu(false); setImp(true); }}><div className="icon-circle c-green"><FileSpreadsheet size={18} /></div><div className="grow"><div className="title">Import items from Excel / CSV</div><div className="sub">Your NUMISPRO template works directly</div></div></button>
            <button className="row" onClick={() => { setMenu(false); setMatch(true); }}><div className="icon-circle c-blue"><Images size={18} /></div><div className="grow"><div className="title">Add many photos at once</div><div className="sub">Matched by file name: IND-000001.jpg → item IND-000001</div></div></button>
            <button className="row" onClick={() => { setMenu(false); setParam('show', 'nophoto'); }}><div className="icon-circle c-orange"><Camera size={18} /></div><div className="grow"><div className="title">Items without a photo</div></div></button>
            <button className="row" onClick={exportXlsx}><div className="icon-circle c-purple"><Download size={18} /></div><div className="grow"><div className="title">Export items to Excel</div></div></button>
          </div>
        </Sheet>
      )}
      {imp && <ImportSheet kind="items" onClose={() => setImp(false)} onDone={() => items.reload()} />}
      {match && <PhotoMatchSheet onClose={() => setMatch(false)} onDone={() => items.reload()} />}
      {filters && (
        <Sheet title="Filter & sort" onClose={() => setFilters(false)} footer={<button className="btn block" onClick={() => setFilters(false)}>Done</button>}>
          <Select label="Category" value={cat} onChange={(e) => setCat(e.target.value)} options={[{ value: '', label: 'All categories' }, ...(cats.data || []).map((c) => ({ value: c.id, label: `${c.name} (${c.items})` }))]} />
          <Select label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)} options={[{ value: 'name', label: 'Name (A–Z)' }, { value: 'new', label: 'Newest first' }, { value: 'stock', label: 'Lowest stock first' }, { value: 'value', label: 'Highest stock value' }, { value: 'code', label: 'Item code' }]} />
        </Sheet>
      )}
      {pdf && <PdfSheet title="Inventory PDF" onClose={() => setPdf(false)} text="Inventory list" loader={() => getBlob('/reports/stock?format=pdf')} />}
      {linkSheet && <LinkSheet ids={[...sel]} onClose={() => setLinkSheet(false)} onDone={() => setSel(null)} />}
    </Layout>
  );
}

/** Pick many photos; each one goes to the item whose code (or "image" column) matches the file name. */
function PhotoMatchSheet({ onClose, onDone }) {
  const ref = useRef(null);
  const toast = useToast();
  const all = useLoad(() => get('/items'), []);
  const [rows, setRows] = useState(null);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);
  function pick(files) {
    const items = all.data || [];
    const norm = (s) => String(s || '').toLowerCase().replace(/\.[a-z0-9]{2,5}$/, '').trim();
    const byKey = new Map();
    for (const it of items) { byKey.set(norm(it.code), it); if (it.image_ref) byKey.set(norm(it.image_ref), it); }
    setRows(Array.from(files).map((f) => {
      const base = norm(f.name);
      let it = byKey.get(base);
      if (!it) { const m = /^(.+?)[\s_(-]+\(?\d{1,2}\)?$/.exec(base); if (m) it = byKey.get(m[1]); } // IND-000001_2.jpg, IND-000001 (2).jpg
      return { file: f, item: it || null };
    }));
    setDone(0);
  }
  const matched = (rows || []).filter((r) => r.item);
  async function upload() {
    setBusy(true);
    let n = 0;
    try {
      for (const r of matched) { await uploadFile({ file: r.file, ownerType: 'item', ownerId: r.item.id, kind: 'photo' }); n++; setDone(n); }
      toast(`${n} photo(s) uploaded`, 'ok'); onDone && onDone(); onClose();
    } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
  }
  return (
    <Sheet title="Add many photos" onClose={onClose} footer={rows && <Btn className="block" busy={busy} disabled={!matched.length} onClick={upload}><Upload size={18} />Upload {matched.length} photo(s)</Btn>}>
      <p className="small t-muted" style={{ marginTop: 0 }}>Name your photos like the item code — <b>IND-000001.jpg</b>, or <b>IND-000001_2.jpg</b> for a second photo — or like the <b>image</b> column of your Excel sheet. Then select them all here.</p>
      <input ref={ref} type="file" accept="image/*" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
      <button className="btn secondary block" onClick={() => ref.current.click()} disabled={!all.data || busy}><Images size={18} />{rows ? 'Choose other photos' : 'Choose photos'}</button>
      {busy && <div className="progress mt"><div style={{ width: `${(done / Math.max(1, matched.length)) * 100}%` }} /></div>}
      {rows && (
        <div className="list small mt" style={{ maxHeight: 320, overflow: 'auto' }}>
          {rows.map((r, i) => (
            <div key={i} className="row" style={{ minHeight: 0, padding: '6px 10px' }}>
              <span className={'badge ' + (r.item ? 'green' : 'red')}>{r.item ? 'match' : 'no match'}</span>
              <div className="grow">{r.file.name}{r.item ? <span className="t-muted"> → {r.item.code} · {r.item.name}</span> : ''}</div>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}

/** Create a public catalogue link for selected items. */
export function LinkSheet({ ids, onClose, onDone }) {
  const { biz } = useApp();
  const [title, setTitle] = useState(biz?.name || '');
  const [showPrice, setShowPrice] = useState(true);
  const [showStock, setShowStock] = useState(false);
  const [link, setLink] = useState(null);
  const [busy, run] = useAction();
  const toast = useToast();
  return (
    <Sheet title="Public link" onClose={onClose}>
      {!link ? (
        <>
          <p className="small t-muted" style={{ marginTop: 0 }}>Anyone with the link can see these {ids.length} item(s): photos, name and (optionally) price. Cost price, stock value, notes and bills stay private.</p>
          <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
          <Switch label="Show sale price" checked={showPrice} onChange={setShowPrice} />
          <Switch label="Show in-stock / out-of-stock" checked={showStock} onChange={setShowStock} />
          <Btn className="block mt" busy={busy} onClick={() => run(async () => setLink(await post('/links', { itemIds: ids, title, showPrice, showStock })))}>Create link</Btn>
        </>
      ) : (
        <>
          <div className="ok-box" style={{ wordBreak: 'break-all' }}>{link.url}</div>
          <div className="grid two mt">
            <button className="btn wa" onClick={() => share({ text: `${title}\n${link.url}`, target: 'whatsapp' })}><Share2 size={18} />WhatsApp</button>
            <button className="btn secondary" onClick={async () => { await copyText(link.url); toast('Link copied', 'ok'); }}><Copy size={18} />Copy</button>
          </div>
          <button className="btn ghost block mt" onClick={() => { onDone && onDone(); onClose(); }}>Done</button>
        </>
      )}
    </Sheet>
  );
}

const UNITS = ['pcs', 'note', 'coin', 'set', 'kg', 'g', 'litre', 'ml', 'box', 'pack', 'dozen', 'metre', 'pair', 'bag'];
const EMPTY = { name: '', code: '', categoryId: '', unit: 'pcs', costPrice: '', salePrice: '', openingStock: '', minStock: '', location: '', description: '', notes: '',
  region: '', country: '', denomination: '', yearSeries: '', governor: '', serialNo: '', fancyType: '', grade: '', imageRef: '', active: true, inShop: true };

export function ItemForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { biz } = useApp();
  const meta = useItemMeta();
  const isNew = !id;
  const cats = useLoad(() => get('/categories'), []);
  const existing = useLoad(() => (isNew ? Promise.resolve(null) : get('/items/' + id)), [id]);
  const [f, setF] = useState(EMPTY);
  const [newCat, setNewCat] = useState(null);
  const [numis, setNumis] = useState(false);
  const [photos, setPhotos] = useState([]); // new item: photos picked before saving
  const [progress, setProgress] = useState('');
  const photoRef = useRef(null);
  const [busy, run] = useAction();
  useEffect(() => {
    if (existing.data) {
      const i = existing.data;
      setF({ name: i.name, code: i.code, categoryId: i.category_id || '', unit: i.unit, costPrice: i.cost_price, salePrice: i.sale_price, openingStock: '', minStock: i.min_stock || '', location: i.location, description: i.description, notes: i.notes,
        region: i.region || '', country: i.country || '', denomination: i.denomination || '', yearSeries: i.year_series || '', governor: i.governor || '', serialNo: i.serial_no || '', fancyType: i.fancy_type || '', grade: i.grade || '', imageRef: i.image_ref || '', active: i.active, inShop: i.in_shop });
      setNumis(!!(i.region || i.country || i.denomination || i.serial_no || i.grade));
    } else if (isNew && biz?.low_stock_default) setF((x) => ({ ...x, minStock: biz.low_stock_default }));
  }, [existing.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const catName = ((cats.data || []).find((c) => String(c.id) === String(f.categoryId)) || {}).name || '';
  const prefix = meta && meta.prefixes[`${catName}|${f.region}`];
  const margin = Number(f.salePrice) - Number(f.costPrice);
  const autoName = [f.denomination, f.country, f.yearSeries].filter(Boolean).join(' · ');
  async function save(e) {
    e.preventDefault();
    const body = { ...f, categoryId: f.categoryId || null };
    if (!isNew) delete body.openingStock;
    const r = await run(async () => {
      const item = isNew ? await post('/items', body) : await put('/items/' + id, body);
      for (const [n, p] of photos.entries()) { setProgress(`Photo ${n + 1}/${photos.length}`); await uploadFile({ file: p.file, ownerType: 'item', ownerId: item.id, kind: 'photo' }); }
      setProgress('');
      return item;
    }, isNew ? 'Item added' : 'Saved');
    if (r) nav(isNew ? '/items/' + r.id : -1, { replace: isNew });
  }
  async function addCategory() {
    if (!newCat || !newCat.trim()) return;
    try { const c = await post('/categories', { name: newCat.trim() }); await cats.reload(); setF({ ...f, categoryId: c.id }); setNewCat(null); } catch (e) { toast(e, 'err'); }
  }
  async function addTemplateCategories() {
    try { for (const n of meta.categories) if (!(cats.data || []).find((c) => c.name.toLowerCase() === n.toLowerCase())) await post('/categories', { name: n }); await cats.reload(); toast('Categories added', 'ok'); } catch (e) { toast(e, 'err'); }
  }
  const opts = (list) => [{ value: '', label: '—' }, ...(list || []).map((x) => ({ value: x, label: x }))];
  if (!isNew && !existing.data) return <Layout><TopBar title="Edit item" back /><div className="page"><ErrorBox error={existing.error} />{existing.loading && <Spinner />}</div></Layout>;
  return (
    <Layout>
      <TopBar title={isNew ? 'Add Item' : 'Edit Item'} back />
      <form className="page narrow" onSubmit={save}>
        <div className="card pad">
          <Input label={numis ? 'Item name (empty = made from the details)' : 'Item name *'} value={f.name} onChange={set('name')} required={!numis || !f.denomination} maxLength={150} autoFocus={isNew && !numis} placeholder={numis && autoName ? autoName : 'e.g. 10 Rupees note 1986'} />
          <div className="row2">
            <Input label="Item code" value={f.code} onChange={set('code')} maxLength={40} placeholder={isNew ? (prefix ? `Auto: ${prefix}-000…` : 'Auto') : ''} />
            <Select label="Unit" value={f.unit} onChange={set('unit')} options={UNITS.concat(f.unit && !UNITS.includes(f.unit) ? [f.unit] : [])} />
          </div>
          <Select label="Category" value={f.categoryId} onChange={(e) => (e.target.value === '__new' ? setNewCat('') : setF({ ...f, categoryId: e.target.value }))}
            options={[{ value: '', label: '— None —' }, ...(cats.data || []).map((c) => ({ value: c.id, label: c.name })), { value: '__new', label: '+ New category…' }]} />
          {newCat !== null && (
            <div className="flex gap mb"><input className="input" autoFocus placeholder="New category name" value={newCat} onChange={(e) => setNewCat(e.target.value)} /><button type="button" className="btn" onClick={addCategory}>Add</button></div>
          )}
          {meta && cats.data && !meta.categories.every((n) => cats.data.find((c) => c.name.toLowerCase() === n.toLowerCase())) && (
            <button type="button" className="mini-btn mb" onClick={addTemplateCategories}><Plus size={14} />Add categories Banknote, Coin, Set, Other</button>
          )}
          <div className="row2">
            <Input label="Purchase (cost) price" type="number" inputMode="decimal" step="0.01" min="0" value={f.costPrice} onChange={set('costPrice')} />
            <Input label="Sale price" type="number" inputMode="decimal" step="0.01" min="0" value={f.salePrice} onChange={set('salePrice')} hint={f.salePrice && f.costPrice ? `Margin ${money(margin)}` : ''} />
          </div>
          <div className="row2">
            {isNew ? <Input label="Opening stock (qty)" type="number" inputMode="decimal" step="any" min="0" value={f.openingStock} onChange={set('openingStock')} hint="Stock you already have" /> : <div className="field"><label>Stock</label><div className="muted-box">{qty(existing.data.stock)} {existing.data.unit} — change it with “Adjust stock”, a purchase or a sale.</div></div>}
            <Input label="Low-stock alert at" type="number" inputMode="decimal" step="any" min="0" value={f.minStock} onChange={set('minStock')} />
          </div>
          <Input label="Location / album / box" value={f.location} onChange={set('location')} maxLength={120} placeholder="e.g. Album 3, Page 2" />
        </div>

        <div className="card pad mt">
          <button type="button" className="collapse-head" onClick={() => setNumis(!numis)} aria-expanded={numis}>{numis ? <ChevronDown size={18} /> : <ChevronRight size={18} />}Coin / note details</button>
          {numis && meta && (
            <>
              <div className="row2">
                <Select label="Region" value={f.region} onChange={set('region')} options={opts(meta.regions.concat(f.region && !meta.regions.includes(f.region) ? [f.region] : []))} />
                <Input label="Country" value={f.country} onChange={set('country')} maxLength={60} placeholder="India" />
              </div>
              <div className="row2">
                <Input label="Denomination" value={f.denomination} onChange={set('denomination')} maxLength={60} placeholder="10 Rupees" />
                <Input label="Year / series" value={f.yearSeries} onChange={set('yearSeries')} maxLength={60} placeholder="1986-1990" />
              </div>
              <Select label="Governor (signature)" value={f.governor} onChange={set('governor')} options={opts(meta.governors.concat(f.governor && !meta.governors.includes(f.governor) ? [f.governor] : []))} />
              <div className="row2">
                <Input label={/note/i.test(catName) ? 'Serial no. *' : 'Serial no.'} value={f.serialNo} onChange={set('serialNo')} maxLength={60} placeholder="78A 000786" hint={/note/i.test(catName) && !f.serialNo ? 'Needed for banknotes' : ''} />
                <Select label="Fancy number" value={f.fancyType} onChange={set('fancyType')} options={opts(meta.fancyTypes.filter((x) => x !== 'None').concat(f.fancyType && !meta.fancyTypes.includes(f.fancyType) ? [f.fancyType] : []))} />
              </div>
              <div className="row2">
                <Select label="Grade" value={f.grade} onChange={set('grade')} options={opts(meta.grades.concat(f.grade && !meta.grades.includes(f.grade) ? [f.grade] : []))} />
                <Input label="Image file name" value={f.imageRef} onChange={set('imageRef')} maxLength={150} placeholder="IND-000001.jpg" />
              </div>
            </>
          )}
        </div>

        <div className="card pad mt">
          <Input label="Description (shown in the shop)" as="textarea" value={f.description} onChange={set('description')} maxLength={2000} />
          <Input label="Private notes" as="textarea" value={f.notes} onChange={set('notes')} maxLength={2000} />
          <Switch label="Active" hint="Inactive items are hidden from lists, bills and the shop, but not deleted." checked={f.active} onChange={(x) => setF({ ...f, active: x })} />
          <Switch label="Published on website" hint="On: everyone can see and order it on the website. Off: private (only you see it)." checked={f.inShop} onChange={(x) => setF({ ...f, inShop: x })} />
        </div>

        {isNew && (
          <div className="card pad mt">
            <div className="label">Photos (you can pick several at once)</div>
            <div className="pending-photos">
              {photos.map((p, n) => (
                <div key={p.url} className="pp"><img src={p.url} alt="" /><button type="button" aria-label="Remove photo" onClick={() => { URL.revokeObjectURL(p.url); setPhotos(photos.filter((_, k) => k !== n)); }}><X size={14} /></button></div>
              ))}
              <button type="button" className="g add" style={{ width: 72, height: 72 }} onClick={() => photoRef.current.click()}><Camera size={20} />Add</button>
            </div>
            <input ref={photoRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const add = Array.from(e.target.files).slice(0, 10 - photos.length).map((file) => ({ file, url: URL.createObjectURL(file) })); setPhotos([...photos, ...add]); e.target.value = ''; }} />
          </div>
        )}
        <div className="sticky-bar">
          <button type="button" className="btn secondary" onClick={() => nav(-1)}>Cancel</button>
          <Btn className="spacer" busy={busy} type="submit" style={{ flex: 1 }}>{progress || (isNew ? 'Save item' : 'Save changes')}</Btn>
        </div>
      </form>
    </Layout>
  );
}

export function ItemDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast(); const confirm = useConfirm();
  const { can, biz } = useApp();
  const it = useLoad(() => get('/items/' + id), [id]);
  const [adjust, setAdjust] = useState(null);
  const [link, setLink] = useState(false);
  const [sharing, setSharing] = useState(false);
  const i = it.data;
  async function remove() {
    if (!await confirm({ title: 'Delete item?', message: `${i.name}\n\nTip: “Active” off hides it without deleting.`, ok: 'Delete', danger: true })) return;
    try { await del('/items/' + id); }
    catch (e) {
      if (e.code !== 'CONFLICT' || !await confirm({ title: 'Item is used in bills', message: e.message, ok: 'Delete anyway', danger: true })) { if (e.code !== 'CONFLICT') toast(e, 'err'); return; }
      try { await del('/items/' + id, { force: true }); } catch (e2) { toast(e2, 'err'); return; }
    }
    toast('Deleted', 'ok'); nav('/items', { replace: true });
  }
  async function patch(body, msg) {
    try { const r = await put('/items/' + id, body); it.setData((d) => ({ ...d, ...r })); toast(msg, 'ok'); } catch (e) { toast(e, 'err'); }
  }
  const productUrl = biz?.shop_url ? `${biz.shop_url}/p/${id}` : '';
  const photoFiles = i ? i.files.filter((f) => f.kind === 'photo' || f.mime.startsWith('image/')) : [];
  const shareText = i ? [`*${i.name}*`, [i.grade, i.year_series, i.serial_no && 'Serial ' + i.serial_no].filter(Boolean).join(' · '), i.description, `Price: ${money(i.sale_price)}`,
    productUrl && i.active && i.in_shop && biz?.shop_enabled !== false ? `See & order: ${productUrl}` : '', biz?.name ? `— ${biz.name}` : ''].filter(Boolean).join('\n') : '';
  // the first photo is fetched ahead, so the phone's share sheet opens straight away when WhatsApp is tapped
  const firstPhoto = photoFiles[0] ? photoFiles[0].id : null;
  const photoBlob = useRef(null);
  useEffect(() => { photoBlob.current = null; if (firstPhoto) getBlob(`/files/${firstPhoto}`).then((r) => { photoBlob.current = { id: firstPhoto, blob: r.blob }; }).catch(() => {}); }, [firstPhoto]);
  /** Sends the photo itself plus the text and product link (WhatsApp shows the photo with the message as caption). */
  async function shareWhatsApp() {
    setSharing(true);
    try {
      let blob = null;
      if (firstPhoto) blob = photoBlob.current && photoBlob.current.id === firstPhoto ? photoBlob.current.blob : (await getBlob(`/files/${firstPhoto}`)).blob;
      await share({ text: shareText, blob, name: `${i.code || 'item'}.jpg`, target: 'whatsapp' });
    } catch (e) { toast(e, 'err'); } finally { setSharing(false); }
  }
  const details = i ? [['Region', i.region], ['Country', i.country], ['Denomination', i.denomination], ['Year / series', i.year_series], ['Governor', i.governor],
    ['Serial no.', i.serial_no], ['Fancy', i.fancy_type], ['Grade', i.grade], ['Image file', i.image_ref]].filter(([, x]) => x) : [];
  return (
    <Layout>
      <TopBar title={i ? i.name : 'Item'} back="/items" right={i && can('staff') && <TbBtn icon={Pencil} label="Edit" onClick={() => nav(`/items/${id}/edit`)} />} />
      <div className="page narrow">
        <ErrorBox error={it.error} onRetry={it.reload} />
        {!i ? <Spinner /> : (
          <>
            <div className="card pad">
              <FileGallery files={photoFiles} ownerType="item" ownerId={i.id} kind="photo" onChange={it.reload} canEdit={can('staff')} />
              <h2 className="mt" style={{ fontSize: 20 }}>{i.name} {!i.active && <span className="badge">Inactive</span>}</h2>
              <div className="small t-muted">{i.code}{i.category ? ' · ' + i.category : ''}{i.location ? ' · ' + i.location : ''}</div>
              {i.description && <p className="small" style={{ whiteSpace: 'pre-line' }}>{i.description}</p>}
              {details.length > 0 && <dl className="details mt">{details.map(([k, x]) => <React.Fragment key={k}><dt>{k}</dt><dd>{x}</dd></React.Fragment>)}</dl>}
              <div className="grid three mt">
                <div className={'stat ' + (i.stock <= 0 ? 'red' : i.min_stock > 0 && i.stock <= i.min_stock ? 'orange' : 'blue')} style={{ display: 'block', cursor: 'default' }}><div className="lbl">Stock</div><div className="val">{qty(i.stock)} <span className="small">{i.unit}</span></div></div>
                <div className="stat green" style={{ display: 'block', cursor: 'default' }}><div className="lbl">Sale price</div><div className="val">{money(i.sale_price)}</div></div>
                <div className="stat purple" style={{ display: 'block', cursor: 'default' }}><div className="lbl">Cost price</div><div className="val">{money(i.cost_price)}</div></div>
              </div>
              <div className="small t-muted mt">Stock value {money(i.stock * i.cost_price)}{i.min_stock > 0 ? ` · Alert at ${qty(i.min_stock)}` : ''}</div>
              {can('staff') && (
                <div className="mt">
                  <Switch label="Active" hint={i.active ? 'Shown in lists, bills and the shop' : 'Hidden everywhere (not deleted)'} checked={i.active} onChange={(x) => patch({ active: x }, x ? 'Item activated' : 'Item deactivated')} />
                  <Switch label="Published on website" hint={i.in_shop ? 'Everyone can see and order it.' : 'Private – only you see it.'} checked={i.in_shop} onChange={(x) => patch({ inShop: x }, x ? 'Published on the website' : 'Now private')} />
                </div>
              )}
            </div>
            {can('staff') && (
              <div className="grid three mt">
                <button className="qa" onClick={() => nav(`/bills/new?type=sale&item=${i.id}`)}><div className="icon-circle c-green"><Tag size={20} /></div>Sell</button>
                <button className="qa" onClick={() => nav(`/bills/new?type=purchase&item=${i.id}`)}><div className="icon-circle c-orange"><ShoppingCart size={20} /></div>Purchase</button>
                <button className="qa" onClick={() => setAdjust({ dir: 1, qty: '', reason: '' })}><div className="icon-circle c-blue"><PackagePlus size={20} /></div>Adjust stock</button>
                <button className="qa" onClick={shareWhatsApp} disabled={sharing}><div className="icon-circle c-green">{sharing ? <span className="spin" /> : <Share2 size={20} />}</div>WhatsApp</button>
                <button className="qa" onClick={async () => { if (!productUrl) return setLink(true); await copyText(productUrl); toast('Product link copied', 'ok'); }}><div className="icon-circle c-purple"><Store size={20} /></div>Copy shop link</button>
                <button className="qa" onClick={() => nav(`/reminders?new=1&item=${i.id}&title=${encodeURIComponent('Re-order ' + i.name)}`)}><div className="icon-circle c-red"><AlarmClock size={20} /></div>Reminder</button>
              </div>
            )}
            {productUrl && (!i.active || !i.in_shop) && <div className="muted-box small mt">This item is not in the online shop ({!i.active ? 'inactive' : 'private'}), so the link will not open for customers.</div>}
            <div className="card pad mt">
              <FileGallery label="Bills & documents" files={i.files.filter((f) => !(f.kind === 'photo' || f.mime.startsWith('image/')))} ownerType="item" ownerId={i.id} kind="doc" onChange={it.reload} canEdit={can('staff')} />
            </div>
            <div className="section-title"><h2>Stock history</h2></div>
            {i.ledger.length ? (
              <div className="list">
                {i.ledger.map((l, k) => (
                  <button key={k} className="row" onClick={() => (l.kind === 'adjust' ? null : nav('/bills/' + l.ref_id))}>
                    <div className={'icon-circle ' + (l.qty >= 0 ? 'c-green' : 'c-red')}>{l.kind === 'sale' ? <Tag size={18} /> : l.kind === 'purchase' ? <ShoppingCart size={18} /> : l.qty >= 0 ? <PackagePlus size={18} /> : <PackageMinus size={18} />}</div>
                    <div className="grow"><div className="title">{l.kind === 'adjust' ? l.party || 'Adjustment' : `${l.kind === 'sale' ? 'Sale' : 'Purchase'} ${l.ref}`}</div><div className="sub">{date(l.date)}{l.kind !== 'adjust' && l.party ? ' · ' + l.party : ''}{l.rate != null ? ' · @ ' + money(l.rate) : ''}</div></div>
                    <div className={'end bold ' + (l.qty >= 0 ? 't-green' : 't-red')}>{l.qty > 0 ? '+' : ''}{qty(l.qty)}</div>
                  </button>
                ))}
              </div>
            ) : <div className="card pad small t-muted">No stock movements yet.</div>}
            {i.notes && <div className="card pad mt"><div className="label">Private notes</div><div style={{ whiteSpace: 'pre-line' }}>{i.notes}</div></div>}
            {can('manager') && <button className="btn danger secondary block mt2" onClick={remove}><Trash2 size={18} />Delete item</button>}
          </>
        )}
      </div>
      {adjust && (
        <Sheet title="Adjust stock" onClose={() => setAdjust(null)} footer={<>
          <button className="btn secondary" onClick={() => setAdjust(null)}>Cancel</button>
          <Btn onClick={async () => {
            try { const r = await post(`/items/${id}/adjust`, { qty: Number(adjust.qty) * adjust.dir, reason: adjust.reason, date: today() }); it.setData((d) => ({ ...d, ...r })); it.reload(); setAdjust(null); toast('Stock updated', 'ok'); } catch (e) { toast(e, 'err'); }
          }} disabled={!Number(adjust.qty)}>Save</Btn>
        </>}>
          <div className="seg mb">
            <button className={adjust.dir > 0 ? 'on' : ''} onClick={() => setAdjust({ ...adjust, dir: 1 })}>+ Add stock</button>
            <button className={adjust.dir < 0 ? 'on' : ''} onClick={() => setAdjust({ ...adjust, dir: -1 })}>− Remove stock</button>
          </div>
          <Input label={`Quantity (${i.unit})`} type="number" inputMode="decimal" min="0" step="any" value={adjust.qty} onChange={(e) => setAdjust({ ...adjust, qty: e.target.value })} autoFocus />
          <Input label="Reason" value={adjust.reason} onChange={(e) => setAdjust({ ...adjust, reason: e.target.value })} placeholder={adjust.dir > 0 ? 'e.g. Found in store, gift' : 'e.g. Damaged, lost, personal use'} />
        </Sheet>
      )}
      {link && <LinkSheet ids={[Number(id)]} onClose={() => setLink(false)} />}
    </Layout>
  );
}
