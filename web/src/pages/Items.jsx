import { CatalogDetails, ItemHistory } from './ItemCatalog';
import { catalogRows, HIGHLIGHT_LABEL, STATUS_LABEL, EXPERT_LABEL } from '../lib/catalogFields';
import { ReIdSheet } from './ReId';
import { usePlaces, PlaceSelect } from './Places';
import { LabelSheet } from './Labels';
import { seesCost } from '../lib/roles';
import React, { useEffect, useMemo, useRef, useState , Suspense, lazy} from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BookOpen, Check, Package, CheckSquare, Download, SlidersHorizontal, Trash2, Link2, X, Pencil, ShoppingCart, Tag, Share2, PackagePlus, PackageMinus, AlarmClock, Copy, Upload, Images, Camera, MoreVertical, Eye, EyeOff, ChevronDown, ChevronRight, FileSpreadsheet, Store, Plus, Globe, Lock, LayoutList, Table2, Sparkles, Wand2, Hash, History, MapPin, QrCode, ClipboardCheck, ScanLine, AlertTriangle, FileText , LineChart } from 'lucide-react';
import { get, post, put, del, getBlob, fileUrl } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, TbBtn, Fab, SearchBox, FileGallery, PdfSheet, uploadFile, uploadSmart, resizeImage } from '../components';
import { releaseShot } from '../smartphoto';
import { PhotoGallery, photosForAi } from '../lib/PhotoGallery';
import { t } from '../lib/i18n';
import { Spinner, Empty, ErrorBox, useLoad, useToast, useConfirm, Sheet, Btn, Input, Select, Chips, Switch, useAction } from '../ui';
import { DiffText } from './Agent';
import { money, qty, date, dateTime, today } from '../format';
import { copyText, share, saveFile, canScan, openScan, draftCounts, canQr, qrFind } from '../native';
import { ImportSheet } from '../importer';
import { useCategories, reloadCategories, CategoryPicker } from '../catalog';
import { FILTER_KEYS, filterQuery, activeFilters, FilterSheet, ItemTable, BulkEditSheet, PhotoSheet, deleteItem, pendingDeletes, onDeletesChange } from './ItemTools';
const MarketSheet = lazy(() => import('./Intel').then((m) => ({ default: m.MarketSheet })));

let metaCache = null;
export function useItemMeta() {
  const [m, setM] = useState(metaCache);
  useEffect(() => { if (!metaCache) get('/items/meta').then((x) => { metaCache = x; setM(x); }).catch(() => {}); }, []);
  return m;
}

const QUICK = [
  { label: 'No photo', p: { photo: '0' } }, { label: '1 photo', p: { photo: '1' } }, { label: 'No price', p: { price: 'none' } },
  { label: 'No category', p: { category: 'none' } }, { label: 'Private', p: { shop: '0' } }, { label: 'Low stock', p: { stock: 'low' } },
  { label: 'Added this week', p: { from: new Date(Date.now() - 7 * 86400e3).toISOString().slice(0, 10) } }, { label: 'Inactive', p: { show: 'inactive' } }
];
const PAGE = 100;

export function ItemsPage() {
  const nav = useNavigate();
  const { can, me } = useApp();
  const toast = useToast(); const confirm = useConfirm();
  const cats = useCategories();
  const meta = useItemMeta();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') || '');
  const [view, setViewState] = useState(() => { try { return localStorage.getItem('sh_items_view') || (window.innerWidth >= 900 ? 'table' : 'list'); } catch (e) { return 'list'; } });
  const setView = (x) => { setViewState(x); try { localStorage.setItem('sh_items_view', x); } catch (e) { /* ignore */ } };
  const [filters, setFilters] = useState(false);
  const [sel, setSel] = useState(null); // Set when selecting
  const [shown, setShown] = useState(PAGE);
  const [pdf, setPdf] = useState(false);
  const [linkSheet, setLinkSheet] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [menu, setMenu] = useState(false);
  const [labelIds, setLabelIds] = useState(null); // products to print QR labels for
  const [imp, setImp] = useState(false);
  const [match, setMatch] = useState(false);
  const [reid, setReid] = useState(false);
  const [photosOf, setPhotosOf] = useState(null);
  const [uploading, setUploading] = useState(null);
  const quickRef = useRef(null); const quickFor = useRef(null);
  // old links: ?show=nophoto|published|private
  useEffect(() => {
    const old = sp.get('show');
    if (old === 'nophoto') setParams({ show: '', photo: '0' });
    else if (old === 'published') setParams({ show: '', shop: '1' });
    else if (old === 'private') setParams({ show: '', shop: '0' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const qs = filterQuery(sp);
  const items = useLoad(() => get('/items?' + qs), [qs]);
  useEffect(() => { setShown(PAGE); }, [qs, q]);
  const [tick, setTick] = useState(0);
  useEffect(() => onDeletesChange(() => setTick((n) => n + 1)), []);
  const list = useMemo(() => (items.data || []).filter((i) => !pendingDeletes.has(i.id)).filter((i) => !q || [i.name, i.code, i.legacy_code, i.category, i.subcategory, i.serial_no, i.country, i.denomination, i.year_series, i.grade, i.region].join(' ').toLowerCase().includes(q.toLowerCase())), [items.data, q, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = list.slice(0, shown);
  const placeList = useLoad(() => (sp.get('place') && sp.get('place') !== 'none' ? get('/items/places') : Promise.resolve([])), [sp.get('place')]);
  const chips = activeFilters(sp, cats, placeList.data);
  function setParams(patch) {
    const n = new URLSearchParams(sp);
    for (const [k, x] of Object.entries(patch)) { if (x === '' || x === null || x === undefined) n.delete(k); else n.set(k, x); }
    setSp(n, { replace: true });
  }
  const quickOn = (p) => Object.entries(p).every(([k, x]) => sp.get(k) === x);
  const toggle = (id) => setSel((s) => { const n = new Set(s || []); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = (on) => setSel(on ? new Set(list.map((i) => i.id)) : new Set());
  const replaceRow = (r) => items.setData((d) => (d || []).map((x) => (x.id === r.id ? { ...x, ...r } : x)));

  async function bulkDelete() {
    const ids = [...sel];
    if (!await confirm({ title: `Delete ${ids.length} item(s)?`, message: 'Their photos are deleted too. Bills that have these items keep their names. This cannot be undone.\n\nTip: “Inactive” hides items without deleting them.', ok: 'Delete', danger: true })) return;
    try { const r = await post('/items/bulk-delete', { ids, force: true }); toast(`${r.deleted} item(s) deleted`, 'ok'); setSel(null); items.reload(); } catch (e) { toast(e, 'err'); }
  }
  async function bulkActive(active) {
    try { const r = await post('/items/bulk-active', { ids: [...sel], active }); toast(`${r.updated} item(s) ${active ? 'activated' : 'deactivated'}`, 'ok'); setSel(null); items.reload(); } catch (e) { toast(e, 'err'); }
  }
  async function bulkShop(inShop) {
    try { const r = await post('/items/bulk-shop', { ids: [...sel], inShop }); toast(`${r.updated} item(s) ${inShop ? 'published on the website' : 'made private'}`, 'ok'); setSel(null); items.reload(); } catch (e) { toast(e, 'err'); }
  }
  async function removeOne(i) { await deleteItem(i, { toast }); }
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
  const selecting = view === 'table' ? sel && sel.size > 0 : !!sel;

  return (
    <Layout>
      <TopBar title="Items" right={<>
        {canQr() && <TbBtn icon={ScanLine} label="Scan a label" onClick={async () => {
          const t = (await qrFind(me?.business?.id)).trim(); if (!t) return;
          const m = /\/q\/([0-9A-Za-z]+)/.exec(t);
          if (m) nav('/q/' + m[1]); else setQ(t);
        }} />}
        {can('staff') && <TbBtn icon={Upload} label="Import / photos" onClick={() => setMenu(true)} />}
        <TbBtn icon={Download} label="Export PDF" onClick={() => setPdf(true)} />
        {view === 'list' && <TbBtn icon={sel ? X : CheckSquare} label={sel ? 'Cancel selection' : 'Select'} onClick={() => setSel(sel ? null : new Set())} />}
      </>} />
      <div className={'page' + (view === 'table' ? ' wide' : '')}>
        {can('staff') && <OfflineScan onSynced={items.reload} />}
        {selecting && (
          <div className="selectbar">
            <b style={{ flex: 1 }}>{sel.size} selected</b>
            <button className="btn" onClick={() => setSel(new Set(list.map((i) => i.id)))}>All {list.length}</button>
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={() => setBulk(true)} title="Change category, price…"><Pencil size={16} /><span className="hide-sm">Edit</span></button>}
            <button className="btn" disabled={!sel.size} onClick={() => setLinkSheet(true)} aria-label="Link" title="Share link"><Link2 size={16} /></button>
            {can('staff') && <button className="btn" disabled={!sel.size} onClick={() => setLabelIds([...sel])} aria-label="Print QR labels" title="Print QR labels"><QrCode size={16} /></button>}
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={() => bulkShop(true)} aria-label="Publish on website" title="Publish on website"><Globe size={16} /></button>}
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={() => bulkShop(false)} aria-label="Make private" title="Make private"><Lock size={16} /></button>}
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={() => bulkActive(true)} aria-label="Activate" title="Activate"><Eye size={16} /></button>}
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={() => bulkActive(false)} aria-label="Deactivate" title="Deactivate"><EyeOff size={16} /></button>}
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={bulkDelete} aria-label="Delete"><Trash2 size={16} /></button>}
            <button className="btn" onClick={() => setSel(view === 'table' ? new Set() : null)} aria-label="Clear selection"><X size={16} /></button>
          </div>
        )}
        <div className="items-toolbar">
          <SearchBox value={q} onChange={setQ} placeholder="Search name, code, serial, country…" />
          <button className={'btn secondary filter-btn' + (chips.length ? ' on' : '')} onClick={() => setFilters(true)} aria-label="Filters"><SlidersHorizontal size={18} /><span>Filters</span>{chips.length > 0 && <span className="fcount">{chips.length}</span>}</button>
          <div className="view-switch" role="tablist" aria-label="View">
            <button role="tab" aria-selected={view === 'list'} className={view === 'list' ? 'on' : ''} onClick={() => setView('list')} title="Cards"><LayoutList size={18} /></button>
            <button role="tab" aria-selected={view === 'table'} className={view === 'table' ? 'on' : ''} onClick={() => { setView('table'); if (!sel) setSel(new Set()); }} title="Table (edit here)"><Table2 size={18} /></button>
          </div>
        </div>
        <div className="chips mt quick-chips">
          {QUICK.map((x) => <button key={x.label} type="button" className={'chip' + (quickOn(x.p) ? ' on' : '')} onClick={() => setParams(quickOn(x.p) ? Object.fromEntries(Object.keys(x.p).map((k) => [k, ''])) : x.p)}>{x.label}</button>)}
        </div>
        {chips.length > 0 && (
          <div className="fchips">
            {chips.map((c) => <button key={c.label} className="fchip" onClick={() => setParams(Object.fromEntries(c.keys.map((k) => [k, ''])))}>{c.label}<X size={13} /></button>)}
            <button className="btn ghost small" onClick={() => setParams(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])))}>Clear all</button>
          </div>
        )}
        <ErrorBox error={items.error} onRetry={items.reload} />
        {items.loading && !items.data ? <Spinner /> : list.length ? (
          <>
            <div className="small t-muted mb mt">{list.length} item(s){seesCost(me?.role) ? ` · Stock value ${money(list.reduce((s, i) => s + i.stock * i.cost_price, 0))}` : ''} · Sale value {money(list.reduce((s, i) => s + i.stock * i.sale_price, 0))}
              {sp.get('photo') === '0' && can('staff') && <> · <button className="mini-btn" onClick={() => setMatch(true)}><Images size={14} />Add many photos by file name</button></>}
              {view === 'table' && can('staff') && <span className="hide-sm"> · Click a cell to change it – it saves by itself.</span>}</div>
            {view === 'table' ? (
              <ItemTable rows={rows} canEdit={can('staff')} canManage={can('manager')} sel={sel || new Set()} toggle={toggle} toggleAll={toggleAll}
                onRow={replaceRow} onOpen={(i) => nav('/items/' + i.id)} onDelete={removeOne} onPhotos={setPhotosOf} grades={meta?.grades} />
            ) : (
              <div className="list">
                {rows.map((i) => (
                  <div key={i.id} className={'row ' + (sel && sel.has(i.id) ? 'selected ' : '') + (i.active ? '' : 'inactive')} role="button" tabIndex={0}
                    onClick={() => (sel ? toggle(i.id) : nav('/items/' + i.id))} onKeyDown={(e) => { if (e.key === 'Enter') (sel ? toggle(i.id) : nav('/items/' + i.id)); }}>
                    {sel && <input type="checkbox" readOnly checked={sel.has(i.id)} style={{ width: 20, height: 20, accentColor: 'var(--primary)' }} />}
                    <div className="thumb">{i.thumb_id ? <img src={fileUrl(i.thumb_id, true)} alt="" loading="lazy" /> : <Package size={22} />}</div>
                    <div className="grow">
                      <div className="title">{i.name} {!i.active && <span className="badge">Inactive</span>}{i.active && !i.in_shop && <span className="badge private"><Lock size={10} /> Private</span>}</div>
                      <div className="sub">{i.code}{i.category ? ' · ' + i.category : ''}{i.grade ? ' · ' + i.grade : ''}{i.serial_no ? ' · #' + i.serial_no : ''}</div>
                      <div className="small"><span className={i.stock <= 0 ? 't-red bold' : i.min_stock > 0 && i.stock <= i.min_stock ? 't-orange bold' : 't-muted'}>Stock {qty(i.stock)} {i.unit}</span> · {Number(i.sale_price) > 0 ? <b className="t-green">{money(i.sale_price)}</b> : <b className="t-orange">No price</b>}{i.photo_count > 1 ? <span className="t-muted"> · {i.photo_count} photos</span> : ''}</div>
                    </div>
                    {!i.thumb_id && !sel && can('staff') && (
                      <button className="mini-btn" onClick={(e) => { e.stopPropagation(); quickFor.current = i; quickRef.current.click(); }} disabled={uploading?.id === i.id}>
                        {uploading?.id === i.id ? <><span className="spin" />{uploading.text}</> : <><Camera size={14} />Photo</>}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {list.length > shown && <button className="btn secondary block mt" onClick={() => setShown(shown + PAGE * 2)}>Show more ({list.length - shown} more)</button>}
          </>
        ) : !items.loading && (
          <Empty icon={Package} title={q || chips.length ? 'No matching items' : 'No items yet'} text={q || chips.length ? 'Change the search or the filters.' : 'Add your first item, or import your Excel sheet.'}
            action={chips.length ? <button className="btn secondary" onClick={() => setParams(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])))}>Clear filters</button>
              : can('staff') && <div className="flex gap" style={{ justifyContent: 'center' }}><button className="btn" onClick={() => nav('/items/new')}>Add item</button><button className="btn secondary" onClick={() => setImp(true)}><FileSpreadsheet size={18} />Import Excel</button></div>} />
        )}
      </div>
      <input ref={quickRef} type="file" accept="image/*" multiple hidden onChange={(e) => { quickUpload(e.target.files); e.target.value = ''; }} />
      {can('staff') && !selecting && <Fab label="Add item" onClick={() => nav('/items/new')} />}
      {menu && (
        <Sheet title="Import & photos" onClose={() => setMenu(false)}>
          <div className="list">
            {can('staff', 'import-items') && <button className="row" onClick={() => { setMenu(false); setImp(true); }}><div className="icon-circle c-green"><FileSpreadsheet size={18} /></div><div className="grow"><div className="title">Import items from Excel / CSV</div><div className="sub">Your NUMISPRO template works directly (also a sub_category column)</div></div></button>}
            <button className="row" onClick={() => { setMenu(false); setMatch(true); }}><div className="icon-circle c-blue"><Images size={18} /></div><div className="grow"><div className="title">Add many photos at once</div><div className="sub">Matched by file name: IND-000001.jpg → item IND-000001</div></div></button>
            <button className="row" onClick={() => { setMenu(false); setParams({ photo: '0' }); }}><div className="icon-circle c-orange"><Camera size={18} /></div><div className="grow"><div className="title">Items without a photo</div></div></button>
            <button className="row" onClick={() => { setMenu(false); nav('/categories'); }}><div className="icon-circle c-teal"><Tag size={18} /></div><div className="grow"><div className="title">Categories & sub categories</div></div></button>
            <button className="row" disabled={!list.length} onClick={() => { setMenu(false); setLabelIds(list.map((x) => x.id)); }}><div className="icon-circle c-purple"><QrCode size={18} /></div><div className="grow"><div className="title">Print QR labels</div><div className="sub">For the {list.length} product{list.length === 1 ? '' : 's'} in this list – or select some first</div></div></button>
            <button className="row" onClick={() => { setMenu(false); nav('/items/stocktake'); }}><div className="icon-circle c-green"><ClipboardCheck size={18} /></div><div className="grow"><div className="title">Stock-take</div><div className="sub">Scan the labels in a place and see what is missing or misplaced</div></div></button>
            <button className="row" onClick={async () => { setMenu(false); try { const f = await getBlob('/items/export.csv?' + qs); await saveFile(f.blob, f.name); } catch (e) { toast(e, 'err'); } }}><div className="icon-circle c-green"><FileSpreadsheet size={18} /></div><div className="grow"><div className="title">Export CSV (this list)</div><div className="sub">Every field of the {list.length} product{list.length === 1 ? '' : 's'} shown, with the filters you chose</div></div></button>
            <button className="row" onClick={() => { setMenu(false); nav('/items/alerts'); }}><div className="icon-circle c-orange"><AlertTriangle size={18} /></div><div className="grow"><div className="title">Inventory alerts</div><div className="sub">In stock a long time, not in the shop, low stock, holds ending</div></div></button>
            <button className="row" onClick={() => { setMenu(false); nav('/items/places'); }}><div className="icon-circle c-blue"><MapPin size={18} /></div><div className="grow"><div className="title">Places</div><div className="sub">Vaults, shelves, albums and boxes where pieces are kept</div></div></button>
            <button className="row" onClick={() => { setMenu(false); nav('/items/library'); }}><div className="icon-circle c-teal"><BookOpen size={18} /></div><div className="grow"><div className="title">Reference library & grading guide</div><div className="sub">Approved facts the AI may match, and what each grade looks like</div></div></button>
            {can('manager') && <button className="row" onClick={() => { setMenu(false); nav('/items/review'); }}><div className="icon-circle c-orange"><Sparkles size={18} /></div><div className="grow"><div className="title">Review AI suggestions</div><div className="sub">Accept, edit or reject what the AI read from the photos</div></div></button>}
            {can('owner') && <button className="row" onClick={() => { setMenu(false); setReid(true); }}><div className="icon-circle c-blue"><Hash size={18} /></div><div className="grow"><div className="title">Item IDs in the new format</div><div className="sub">Preview, change, undo · old IDs are kept</div></div></button>}
            {can('viewer', 'export') && <button className="row" onClick={exportXlsx}><div className="icon-circle c-purple"><Download size={18} /></div><div className="grow"><div className="title">Export items to Excel</div></div></button>}
          </div>
        </Sheet>
      )}
      {imp && <ImportSheet kind="items" onClose={() => setImp(false)} onDone={() => { items.reload(); reloadCategories(); }} />}
      {match && <PhotoMatchSheet onClose={() => setMatch(false)} onDone={() => items.reload()} />}
      {reid && <ReIdSheet onClose={() => setReid(false)} onDone={() => items.reload()} />}
      {filters && <FilterSheet sp={sp} setParams={setParams} count={items.data ? list.length : null} onClose={() => setFilters(false)} />}
      {bulk && <BulkEditSheet ids={[...sel]} grades={meta?.grades} onClose={() => setBulk(false)} onDone={() => { setBulk(false); items.reload(); reloadCategories(); }} />}
      {photosOf && <PhotoSheet item={photosOf} onClose={() => setPhotosOf(null)} onChanged={() => items.reload()} />}
      {pdf && <PdfSheet title="Inventory PDF" onClose={() => setPdf(false)} text="Inventory list" loader={() => getBlob('/reports/stock?format=pdf')} />}
      {labelIds && <LabelSheet ids={labelIds} onClose={() => setLabelIds(null)} />}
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
const EMPTY = { name: '', code: '', categoryId: '', subcategoryId: '', unit: 'pcs', costPrice: '', salePrice: '', discountPct: '', mrp: '', gift: false, openingStock: '', minStock: '', location: '', description: '', notes: '',
  region: '', country: '', denomination: '', yearSeries: '', governor: '', serialNo: '', fancyType: '', grade: '', imageRef: '', active: true, inShop: true,
  itemType: '', status: '', issuer: '', printer: '', prefix: '', insetLetter: '', signatoryTitle: '', ruler: '', mintMark: '', metal: '', variety: '',
  weightG: '', diameterMm: '', highlights: [], summary: '', expertFlag: '', expertNote: '',
  catalogRef: '', conditionNote: '', provenance: '', genuine: false, oneOfAKind: false, offersOk: false,
  placeId: '', acquiredFrom: '', acquiredOn: '', consignorPartyId: '', consignTerms: '', quantityItem: false, hsn: '' };

export function ItemForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { biz, me } = useApp();
  const aiOn = !!me?.user?.ai;
  const meta = useItemMeta();
  const isNew = !id;
  const cats = useCategories();
  const existing = useLoad(() => (isNew ? Promise.resolve(null) : get('/items/' + id)), [id]);
  const [f, setF] = useState(EMPTY);
  const [numis, setNumis] = useState(false);
  const [photos, setPhotos] = useState([]); // gallery: photos (full quality) kept until the product is saved, then uploaded
  const [savedId, setSavedId] = useState(null); // a new product already saved while some photo still failed to upload
  const aiRef = useRef(null);
  const [progress, setProgress] = useState('');
  const [busy, run] = useAction();
  useEffect(() => {
    if (existing.data) {
      const i = existing.data;
      setF({ name: i.name, code: i.code, categoryId: i.category_id || '', subcategoryId: i.subcategory_id || '', unit: i.unit, costPrice: i.cost_price, salePrice: i.sale_price, discountPct: Number(i.discount_pct) ? Number(i.discount_pct) : '', mrp: i.mrp != null && Number(i.mrp) > 0 ? Number(i.mrp) : '', gift: !!i.gift, openingStock: '', minStock: i.min_stock || '', location: i.location, description: i.description, notes: i.notes,
        region: i.region || '', country: i.country || '', denomination: i.denomination || '', yearSeries: i.year_series || '', governor: i.governor || '', serialNo: i.serial_no || '', fancyType: i.fancy_type || '', grade: i.grade || '', imageRef: i.image_ref || '', active: i.active, inShop: i.in_shop,
        itemType: i.item_type || '', status: i.status || '', issuer: i.issuer || '', printer: i.printer || '', prefix: i.prefix || '', insetLetter: i.inset_letter || '',
        signatoryTitle: i.signatory_title || '', ruler: i.ruler || '', mintMark: i.mint_mark || '', metal: i.metal || '', variety: i.variety || '',
        weightG: i.weight_g ?? '', diameterMm: i.diameter_mm ?? '', highlights: i.highlights || [], summary: i.summary || '', expertFlag: i.expert_flag || '', expertNote: i.expert_note || '',
        catalogRef: i.catalog_ref || '', conditionNote: i.condition_note || '', provenance: i.provenance || '', genuine: !!i.genuine, oneOfAKind: !!i.one_of_a_kind, offersOk: !!i.offers_ok,
        placeId: i.place_id ? String(i.place_id) : '', acquiredFrom: i.acquired_from || '', acquiredOn: i.acquired_on ? String(i.acquired_on).slice(0, 10) : '', consignorPartyId: i.consignor_party_id ? String(i.consignor_party_id) : '', consignTerms: i.consign_terms || '', quantityItem: !!i.quantity_item, hsn: i.hsn || '' });
      setNumis(!!(i.region || i.country || i.denomination || i.serial_no || i.grade));
    } else if (isNew && biz?.low_stock_default) setF((x) => ({ ...x, minStock: biz.low_stock_default }));
  }, [existing.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const photosRef = useRef(photos); photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((p) => releaseShot(p.shot)), []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const catName = cats.name(f.categoryId);
  const prefix = meta && meta.prefixes[`${catName}|${f.region}`];
  const margin = Number(f.salePrice) - Number(f.costPrice);
  const autoName = [f.denomination, f.country, f.yearSeries].filter(Boolean).join(' · ');
  /** Uploads one gallery photo to the product (same upload key on a retry: never a duplicate). */
  async function uploadOne(itemId, key) {
    const p = photosRef.current.find((x) => x.shot.key === key);
    if (!p || p.status === 'done') return true;
    const upd = (ch) => setPhotos((ps) => ps.map((x) => (x.shot.key === key ? { ...x, ...ch } : x)));
    upd({ status: 'uploading', pct: 0, error: '', retry: null });
    try {
      await uploadSmart({ ownerType: 'item', ownerId: itemId, shot: p.shot, onProgress: ({ pct, waiting }) => upd({ pct: waiting ? 0 : pct }) });
      upd({ status: 'done', pct: 1 });
      return true;
    } catch (err) {
      upd({ status: 'error', error: err.message || String(err), retry: () => uploadOne(itemId, key) });
      return false;
    }
  }
  /** Uploads the gallery in its order (the cover first); returns how many failed. */
  async function uploadAll(itemId) {
    let failed = 0;
    const list = photosRef.current.filter((x) => x.status !== 'done');
    for (const [n, p] of list.entries()) {
      setProgress(t('Photo {n}/{total}', { n: n + 1, total: list.length }));
      if (!await uploadOne(itemId, p.shot.key)) failed++;
    }
    return failed;
  }
  async function save(e) {
    e.preventDefault();
    const body = { ...f, categoryId: f.categoryId || null, subcategoryId: f.subcategoryId || null, placeId: f.placeId || null, consignorPartyId: f.consignorPartyId || null, acquiredOn: f.acquiredOn || null };
    if (!seesCost(me?.role)) { delete body.acquiredFrom; delete body.consignorPartyId; delete body.consignTerms; }
    if (!isNew) delete body.openingStock;
    else if (Number(f.openingStock) > 1) body.quantityItem = true; // more than one = counted by quantity
    const r = await run(async () => {
      const target = savedId || (isNew ? null : id);
      const item = target ? await put('/items/' + target, body) : await post('/items', body);
      if (isNew) { setSavedId(item.id); setF((p) => ({ ...p, code: item.code || p.code })); } // a failed photo can be retried without making a second product
      const failed = await uploadAll(item.id);
      setProgress('');
      if (failed) { toast(t('Product saved. {n} photo(s) did not upload – tap Retry on them.', { n: failed }), 'err'); return null; }
      return item;
    }, isNew ? 'Item added' : 'Saved');
    if (r) nav(isNew ? '/items/' + r.id : -1, { replace: isNew });
  }
  async function addTemplateCategories() {
    try { for (const n of meta.categories) if (!cats.tops.find((c) => c.name.toLowerCase() === n.toLowerCase())) await post('/categories', { name: n }); await cats.reload(); toast('Categories added', 'ok'); } catch (e) { toast(e, 'err'); }
  }
  const opts = (list) => [{ value: '', label: '—' }, ...(list || []).map((x) => ({ value: x, label: x }))];
  if (!isNew && !existing.data) return <Layout><TopBar title="Edit item" back /><div className="page"><ErrorBox error={existing.error} />{existing.loading && <Spinner />}</div></Layout>;
  return (
    <Layout>
      <TopBar title={isNew ? 'Add Item' : 'Edit Item'} back />
      <form className="page narrow" onSubmit={save}>
        <div className="card pad mb ai-smart">
          {(() => {
            const gallery = <PhotoGallery photos={photos} setPhotos={setPhotos} busy={busy} onError={(m) => toast(m, 'err')}
              onAdded={() => { if (aiRef.current) aiRef.current.auto(); }} />;
            return aiOn ? (
              <SmartListing photos={photos} cats={cats} ref={aiRef}
                onFill={(x) => { const filled = []; setF((p) => { const n = { ...p }; for (const [k, val] of Object.entries(x)) if (val && !String(p[k] || '').trim()) { n[k] = val; filled.push(k); } return n; }); setNumis(true); return filled; }}
                onClear={(k) => setF((p) => ({ ...p, [k]: '' }))}>{gallery}</SmartListing>
            ) : <><div className="label">{t('Photos')}</div>{gallery}</>;
          })()}
          {!isNew && <p className="small t-muted" style={{ margin: '8px 0 0' }}>{t('New photos are added to the ones already saved (manage those on the product page).')}</p>}
          <p className="small t-muted" style={{ margin: '8px 0 0' }}>{t('Photos are saved exactly as your phone took them, in full quality (at least 400×400 px). Hidden location and camera details are removed.')}</p>
        </div>

        <div className="card pad">
          <Input label={numis ? 'Item name (empty = made from the details)' : 'Item name *'} value={f.name} onChange={set('name')} required={!numis || !f.denomination} maxLength={150} autoFocus={isNew && !numis} placeholder={numis && autoName ? autoName : 'e.g. 10 Rupees note 1986'} />
          <div className="row2">
            <Input label="Item code" value={f.code} onChange={set('code')} maxLength={40} placeholder={isNew ? (prefix ? `Auto: ${prefix}-000…` : 'Auto') : ''} />
            <Select label="Unit" value={f.unit} onChange={set('unit')} options={UNITS.concat(f.unit && !UNITS.includes(f.unit) ? [f.unit] : [])} />
          </div>
          <CategoryPicker categoryId={f.categoryId} onChange={(x) => setF((p) => ({ ...p, categoryId: x.categoryId || '', subcategoryId: '' }))} />
          {meta && cats.ready && !meta.categories.every((n) => cats.tops.find((c) => c.name.toLowerCase() === n.toLowerCase())) && (
            <button type="button" className="mini-btn mb" onClick={addTemplateCategories}><Plus size={14} />Add categories Banknote, Coin, Set, Other</button>
          )}
          <div className="row2">
            {seesCost(me?.role) && <Input label="Purchase (cost) price" type="number" inputMode="decimal" step="0.01" min="0" value={f.costPrice} onChange={set('costPrice')} />}
            <Input label="Sale price" type="number" inputMode="decimal" step="0.01" min="0" value={f.salePrice} onChange={set('salePrice')} hint={f.salePrice && f.costPrice ? `Margin ${money(margin)}` : ''} />
          </div>
          <div className="offer-field">
            <Input label="Offer % off (optional)" type="number" inputMode="decimal" step="0.5" min="0" max="90" value={f.discountPct} onChange={set('discountPct')} placeholder="e.g. 10"
              hint={Number(f.discountPct) > 0 && Number(f.salePrice) > 0 ? `Customers pay ${money(Math.round(Number(f.salePrice) * (100 - Number(f.discountPct)) / 100))} instead of ${money(f.salePrice)}` : 'Shown on the website as “10% OFF” with the old price struck through'} />
            <div className="flex gap wrap">{[5, 10, 15, 20].map((x) => <button key={x} type="button" className={'chip' + (Number(f.discountPct) === x ? ' on' : '')} onClick={() => setF((p) => ({ ...p, discountPct: Number(p.discountPct) === x ? '' : x }))}>{x}%</button>)}</div>
            <Input label="MRP / list price (optional)" type="number" inputMode="decimal" min="0" value={f.mrp} onChange={set('mrp')} placeholder="e.g. 2000"
              hint={Number(f.mrp) > Number(f.salePrice) && Number(f.salePrice) > 0 ? `Shown struck through: ${money(f.mrp)} → ${money(f.salePrice)} (${Math.round((1 - Number(f.salePrice) / Number(f.mrp)) * 100)}% off)` : 'Only if there is a real earlier or printed price. It must be higher than the sale price.'} />
            <label className="flex gap" style={{ alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={!!f.gift} onChange={(e) => setF((p) => ({ ...p, gift: e.target.checked }))} /> <span><b>Good as a gift</b> <span className="small t-muted">– shows in “Gifts for your well-wishers”</span></span></label>
          </div>
          <div className="row2">
            {isNew ? <Input label="Opening stock (qty)" type="number" inputMode="decimal" step="any" min="0" value={f.openingStock} onChange={set('openingStock')} hint="Stock you already have" /> : <div className="field"><label>Stock</label><div className="muted-box">{qty(existing.data.stock)} {existing.data.unit} — change it with “Adjust stock”, a purchase or a sale.</div></div>}
            <Input label="Low-stock alert at" type="number" inputMode="decimal" step="any" min="0" value={f.minStock} onChange={set('minStock')} />
          </div>
          <InventoryFields f={f} setF={setF} cost={seesCost(me?.role)} />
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
          <CatalogDetails f={f} setF={setF} set={set} catName={catName} />
        </div>

        <div className="card pad mt">
          <Input label="Description (shown in the shop)" as="textarea" value={f.description} onChange={set('description')} maxLength={2000} />
          {aiOn && <AiItemCheck form={f} onUse={(text) => setF((p) => ({ ...p, description: text }))} />}
          <Input label="Private notes" as="textarea" value={f.notes} onChange={set('notes')} maxLength={2000} />
          <Switch label="Active" hint="Inactive items are hidden from lists, bills and the shop, but not deleted." checked={f.active} onChange={(x) => setF({ ...f, active: x })} />
          <Switch label="Published on website" hint="On: everyone can see and order it on the website. Off: private (only you see it)." checked={f.inShop} onChange={(x) => setF({ ...f, inShop: x })} />
        </div>

        <div className="sticky-bar">
          <button type="button" className="btn secondary" onClick={() => nav(-1)}>Cancel</button>
          <Btn className="spacer" busy={busy} type="submit" style={{ flex: 1 }}>{progress || (isNew ? 'Save item' : 'Save changes')}</Btn>
        </div>
      </form>
    </Layout>
  );
}

/* ---------------- 369numis AI Smart Listing ---------------- */
const AI_FIELD = { name: 'Name', categoryId: 'Category', region: 'Region', country: 'Country', denomination: 'Denomination', yearSeries: 'Year / series',
  governor: 'Signatory', serialNo: 'Serial no.', prefix: 'Prefix', grade: 'Grade', description: 'Description' };
/** Reads ALL the gallery photos (front, back, details – up to 6) and fills only the empty fields; the seller checks
    each one (✕ clears it). Nothing is saved or published by the AI. Without AI the gallery and the form still work. */
const SmartListing = React.forwardRef(function SmartListing({ photos, cats, onFill, onClear, children }, ref) {
  const toast = useToast();
  const [state, setState] = useState({ step: '', msg: '', by: '', suggest: '' });
  const [filled, setFilled] = useState([]);
  const readOnce = useRef(false);
  const photosNow = useRef(photos); photosNow.current = photos;
  async function readDetails() {
    const use = photosForAi(photosNow.current);
    if (!use.length) { setState({ step: 'error', msg: t('Add a photo first.') }); return; }
    readOnce.current = true;
    setState({ step: 'ai', msg: t('AI is reading {n} photo(s)…', { n: use.length }) });
    try {
      const images = [];
      for (const p of use) {
        const small = await resizeImage(p.shot.display, 1280, 0.86);
        const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(small); });
        images.push({ mime: 'image/jpeg', image: b64, role: p === photosNow.current[0] && !p.role ? 'front' : p.role });
      }
      const r = await post('/items/ai-listing', { images });
      const got = onFill(r.fields) || [];
      setFilled((was) => [...new Set([...was, ...got])]);
      const unsure = r.confidence === 'low';
      setState({ step: unsure ? 'error' : 'done', by: r.by,
        msg: (unsure ? t('The AI is not sure about this item – check every field, or fill them yourself.') : t('AI-suggested from {n} photo(s) – review each field before saving.', { n: r.photos || use.length }))
          + (got.length ? '' : ' ' + t('No empty fields were changed.')),
        suggest: r.fields.categoryName || '' });
    } catch (e) {
      setState({ step: 'error', msg: (e.message || String(e)) + ' ' + t('Your photos are kept; fill in the details yourself.') });
    }
  }
  React.useImperativeHandle(ref, () => ({ auto: () => { if (!readOnce.current) setTimeout(readDetails, 0); } }));
  async function addCategory() {
    try { const c = await post('/categories', { name: state.suggest }); await cats.reload(); onFill({ categoryId: c.id }); setState((s) => ({ ...s, suggest: '' })); toast(`Category “${c.name}” added`, 'ok'); } catch (e) { toast(e, 'err'); }
  }
  const busy = state.step === 'ai';
  const n = Math.min(photos.length, 6);
  return (
    <>
      <div className="ai-smart-row">
        <div className="ai-smart-ico"><Sparkles size={22} /></div>
        <div className="ai-smart-txt">
          <b>369numis AI Smart Listing</b>
          <small>{t('Add photos of the front, back and details – the AI reads them all and suggests the details. You check them before saving.')}</small>
        </div>
        <button type="button" className="btn small ai-smart-btn" disabled={busy || !photos.length} onClick={readDetails}>
          {busy ? <span className="spin sm" /> : <Wand2 size={16} />}{busy ? t('Reading…') : readOnce.current ? t('Read again') : n > 1 ? t('Read {n} photos', { n }) : t('Read with AI')}
        </button>
      </div>
      {children}
      {/* the AI's answer goes under the photos, in space kept from the moment there are photos: nothing jumps when it arrives */}
      <div className={'ai-result' + (photos.length || state.msg ? ' kept' : '')}>
      <p className={'ai-smart-msg ' + state.step} role="status">{state.msg}</p>
      {filled.length > 0 && (
        <div className="ai-filled">
          <span className="small t-muted">{t('AI-suggested – review before publishing:')}</span>
          {filled.map((k) => (
            <button type="button" key={k} className="chip ai-chip" aria-label={t('Clear the AI suggestion for {f}', { f: t(AI_FIELD[k] || k) })}
              onClick={() => { onClear(k); setFilled((was) => was.filter((x) => x !== k)); }}>{t(AI_FIELD[k] || k)}<X size={12} aria-hidden="true" /></button>
          ))}
        </div>
      )}
      {state.suggest && <button type="button" className="mini-btn" onClick={addCategory}><Plus size={14} />AI suggests category “{state.suggest}” – add it</button>}
      </div>
    </>
  );
});

export function ItemDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast(); const confirm = useConfirm();
  const { can, biz, me } = useApp();
  const it = useLoad(() => get('/items/' + id), [id]);
  const [adjust, setAdjust] = useState(null);
  const [label, setLabel] = useState(false);
  const [prov, setProv] = useState(null); // 'internal' | 'buyer'
  const [prices, setPrices] = useState(null);
  const [market, setMarket] = useState(false);
  const [link, setLink] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [hist, setHist] = useState(false);
  const [reading, setReading] = useState(false);
  async function aiRead() {
    setReading(true);
    try { const r = await post(`/items/${id}/ai-read`, {}); toast(`${r.proposals} suggestion(s) from ${r.by}. Nothing changes until you accept.`, 'ok'); nav(`/items/${id}/review`); } catch (e) { toast(e, 'err'); } finally { setReading(false); }
  }
  const i = it.data;
  // one confirmation, one request (the server keeps old bills readable)
  async function remove() {
    await deleteItem(i, { toast, onUndo: () => nav('/items/' + i.id) });
    // came from the list: step back to it (no second list page left behind); else open the list
    const idx = window.history.state && window.history.state.idx;
    if (idx > 0) nav(-1); else nav('/items', { replace: true });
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
  const details = i ? [['Status', STATUS_LABEL[i.status_now] || ''], ['Category', i.category], ['Region', i.region], ['Country', i.country], ['Denomination', i.denomination], ['Year / series', i.year_series], ['Governor', i.governor],
    ['Serial no.', i.serial_no], ['Fancy', i.fancy_type], ['Grade', i.grade], ...catalogRows(i),
    ['Highlights', (i.highlights || []).map((h) => HIGHLIGHT_LABEL[h] || h).join(', ')], ['Expert check', i.expert_flag ? `${EXPERT_LABEL[i.expert_flag]}${i.expert_note ? ' – ' + i.expert_note : ''}` : ''],
    ['Summary', i.summary], ['Catalogue no.', i.catalog_ref], ['Condition notes', i.condition_note], ['Provenance', i.provenance],
    ['Collector details', [i.genuine && 'Genuine (guaranteed)', i.one_of_a_kind && 'One of a kind', i.offers_ok && 'Takes offers'].filter(Boolean).join(', ')], ['Image file', i.image_ref]].filter(([, x]) => x) : [];
  return (
    <Layout>
      <TopBar title={i ? i.name : 'Item'} back="/items" right={i && <>
        {me?.user?.ai && can('staff') && <TbBtn icon={Sparkles} label="AI read" busy={reading} onClick={aiRead} />}
        <TbBtn icon={History} label="History" onClick={() => setHist(true)} />
        {can('staff') && <TbBtn icon={Pencil} label="Edit" onClick={() => nav(`/items/${id}/edit`)} />}
      </>} />
      {hist && <ItemHistory id={id} onClose={() => setHist(false)} />}
      <div className="page narrow">
        <ErrorBox error={it.error} onRetry={it.reload} />
        {!i ? <Spinner /> : (
          <>
            <div className="card pad">
              <FileGallery files={photoFiles} ownerType="item" ownerId={i.id} kind="photo" onChange={it.reload} canEdit={can('staff')} />
              <h2 className="mt" style={{ fontSize: 20 }}>{i.name} {!i.active && <span className="badge">Inactive</span>}</h2>
              <div className="small t-muted">{i.code}{i.legacy_code ? ` (old ID ${i.legacy_code})` : ''}{i.category ? ' · ' + i.category : ''}{i.place ? ' · ' + i.place : i.location ? ' · ' + i.location : ''}</div>
              {i.description && <p className="small" style={{ whiteSpace: 'pre-line' }}>{i.description}</p>}
              {details.length > 0 && <dl className="details mt">{details.map(([k, x]) => <React.Fragment key={k}><dt>{k}</dt><dd>{x}</dd></React.Fragment>)}</dl>}
              <div className="grid three mt">
                <div className={'stat ' + (i.stock <= 0 ? 'red' : i.min_stock > 0 && i.stock <= i.min_stock ? 'orange' : 'blue')} style={{ display: 'block', cursor: 'default' }}><div className="lbl">Stock</div>{i.quantity_item === false
                  ? <div className="val">{Number(i.stock) > 0 ? 'In stock' : 'Sold'} <span className="small">single piece</span></div>
                  : <div className="val">{qty(i.stock)} <span className="small">{i.unit}</span></div>}</div>
                <div className="stat green" style={{ display: 'block', cursor: 'default' }}><div className="lbl">Sale price</div><div className="val">{money(i.sale_price)}</div></div>
                {seesCost(me?.role) && <div className="stat purple" style={{ display: 'block', cursor: 'default' }}><div className="lbl">Cost price</div><div className="val">{money(i.cost_price)}</div></div>}
              </div>
              {i.hold && (
                <button type="button" className="warn-box mt hold-box" onClick={() => nav(`/orders/${i.hold.order_id}`)}>
                  <Lock size={15} aria-hidden="true" /> <span>Held for order <b>{i.hold.number}</b> until {dateTime(i.hold.until)}. It can't be sold to anyone else until that order is invoiced or cancelled.</span>
                </button>
              )}
              {(i.acquired_from || i.acquired_on || i.consignor || i.quantity_item) && (
                <div className="small t-muted mt">{[i.quantity_item && 'Quantity item', i.acquired_from && `From ${i.acquired_from}`, i.acquired_on && `acquired ${date(i.acquired_on)}`, i.consignor && `Consigned by ${i.consignor}${i.consign_terms ? ` (${i.consign_terms})` : ''}`].filter(Boolean).join(' · ')}</div>
              )}
              <div className="small t-muted mt">{seesCost(me?.role) ? `Stock value ${money(i.stock * i.cost_price)}` : ''}{i.min_stock > 0 ? ` · Alert at ${qty(i.min_stock)}` : ''}</div>
              {can('staff') && (
                <div className="mt">
                  <Switch label="Active" hint={i.active ? 'Shown in lists, bills and the shop' : 'Hidden everywhere (not deleted)'} checked={i.active} onChange={(x) => patch({ active: x }, x ? 'Item activated' : 'Item deactivated')} />
                  <Switch label="Published on website" hint={i.in_shop ? 'Everyone can see and order it.' : 'Private – only you see it.'} checked={i.in_shop} onChange={(x) => patch({ inShop: x }, x ? 'Published on the website' : 'Now private')} />
                  {can('manager') && <Switch label="Featured" hint={i.featured ? 'Shown first in "Verified partner picks" on the home page (your plan sets how many).' : 'Feature it to show it first in your picks on the home page.'} checked={!!i.featured}
                    onChange={async (x) => { try { await put(`/items/${id}/featured`, { featured: x }); it.setData((d) => ({ ...d, featured: x })); toast(x ? 'Featured' : 'No longer featured', 'ok'); } catch (e) { toast(e, 'err'); } }} />}
                </div>
              )}
            </div>
            {can('staff') && (
              <div className="grid three mt">
                {!(i.quantity_item === false && Number(i.stock) <= 0) && <button className="qa" onClick={() => nav(`/bills/new?type=sale&item=${i.id}`)}><div className="icon-circle c-green"><Tag size={20} /></div>Sell</button>}
                {!(i.quantity_item === false && Number(i.stock) >= 1) && <button className="qa" onClick={() => nav(`/bills/new?type=purchase&item=${i.id}`)}><div className="icon-circle c-orange"><ShoppingCart size={20} /></div>Purchase</button>}
                <button className="qa" onClick={() => setAdjust(i.quantity_item === false ? { dir: Number(i.stock) > 0 ? -1 : 1, qty: '1', reason: '', one: true } : { dir: 1, qty: '', reason: '' })}><div className="icon-circle c-blue"><PackagePlus size={20} /></div>Adjust stock</button>
                <button className="qa" onClick={() => setLabel(true)}><div className="icon-circle c-purple"><QrCode size={20} /></div>QR label</button>
                <button className="qa" onClick={() => setProv(seesCost(me?.role) ? 'choose' : 'buyer')}><div className="icon-circle c-blue"><FileText size={20} /></div>Provenance</button>
                <button className="qa" onClick={async () => { setPrices('loading'); try { setPrices(await get(`/items/${i.id}/prices`)); } catch (e) { setPrices(null); toast(e, 'err'); } }}><div className="icon-circle c-orange"><History size={20} /></div>Price history</button>
                <button className="qa" onClick={() => setMarket(true)}><div className="icon-circle c-teal"><LineChart size={20} /></div>Market & value</button>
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
      {label && i && <LabelSheet ids={[i.id]} onClose={() => setLabel(false)} />}
      {prov === 'choose' && (
        <Sheet title="Provenance PDF" onClose={() => setProv(null)}>
          <div className="list">
            <button className="row" onClick={() => setProv('buyer')}><div className="icon-circle c-green"><FileText size={18} /></div><div className="grow"><div className="title">For the buyer</div><div className="sub">Photos, details, grade, AI checks and history – no cost, supplier, consignor or place</div></div></button>
            <button className="row" onClick={() => setProv('internal')}><div className="icon-circle c-orange"><FileText size={18} /></div><div className="grow"><div className="title">Internal</div><div className="sub">Everything, also cost, acquired from, consignor and place</div></div></button>
          </div>
        </Sheet>
      )}
      {market && <Suspense fallback={null}><MarketSheet itemId={i.id} onClose={() => setMarket(false)} /></Suspense>}
      {prices && (
        <Sheet title="Price history" onClose={() => setPrices(null)}>
          {prices === 'loading' ? <Spinner /> : <>
            <div className="label">Listed price</div>
            {prices.changes.map((c, n) => <div key={n} className="flex gap small" style={{ padding: '6px 0' }}><span style={{ flex: 1 }}>{dateTime(c.at)}{c.by ? ` · ${c.by}` : ''}</span><b>{c.price == null ? 'no price' : money(c.price)}</b></div>)}
            <div className="label mt">Sold at</div>
            {!prices.sales.length ? <div className="small t-muted">Not sold yet.</div> : prices.sales.map((x) => <button key={x.txn_id + '-' + x.number} className="row" onClick={() => nav('/bills/' + x.txn_id)}><span style={{ flex: 1, textAlign: 'left' }}>{date(x.date)} · {x.number} · {x.party_name || 'Cash sale'}</span><b>{qty(x.qty)} × {money(x.rate)}</b></button>)}
          </>}
        </Sheet>
      )}
      {(prov === 'buyer' || prov === 'internal') && i && (
        <PdfSheet key={prov} title={prov === 'buyer' ? 'Provenance (for the buyer)' : 'Provenance (internal)'} onClose={() => setProv(null)} text={`${i.name} – provenance record`}
          loader={() => getBlob(`/items/${i.id}/provenance?version=${prov}`)} />
      )}
      {adjust && (
        <Sheet title="Adjust stock" onClose={() => setAdjust(null)} footer={<>
          <button className="btn secondary" onClick={() => setAdjust(null)}>Cancel</button>
          <Btn onClick={async () => {
            try { const r = await post(`/items/${id}/adjust`, { qty: Number(adjust.qty) * adjust.dir, reason: adjust.reason, date: today() }); it.setData((d) => ({ ...d, ...r })); it.reload(); setAdjust(null); toast('Stock updated', 'ok'); } catch (e) { toast(e, 'err'); }
          }} disabled={!Number(adjust.qty)}>Save</Btn>
        </>}>
          {adjust.one ? (
            <p className="small">{adjust.dir < 0 ? 'This single piece is in stock. Take it out of stock, e.g. damaged, lost or gone to an expert.' : 'This single piece is not in stock. Put it back, e.g. found or returned.'} To keep several identical pieces, turn on “Quantity item” in Edit.</p>
          ) : <>
          <div className="seg mb">
            <button className={adjust.dir > 0 ? 'on' : ''} onClick={() => setAdjust({ ...adjust, dir: 1 })}>+ Add stock</button>
            <button className={adjust.dir < 0 ? 'on' : ''} onClick={() => setAdjust({ ...adjust, dir: -1 })}>− Remove stock</button>
          </div>
          <Input label={`Quantity (${i.unit})`} type="number" inputMode="decimal" min="0" step="any" value={adjust.qty} onChange={(e) => setAdjust({ ...adjust, qty: e.target.value })} autoFocus />
          </>}
          <Input label="Reason" value={adjust.reason} onChange={(e) => setAdjust({ ...adjust, reason: e.target.value })} placeholder={adjust.dir > 0 ? 'e.g. Found in store, gift' : 'e.g. Damaged, lost, personal use'} />
        </Sheet>
      )}
      {link && <LinkSheet ids={[Number(id)]} onClose={() => setLink(false)} />}
    </Layout>
  );
}

/* AI check while editing: the description (corrected, or written when empty) and details that do not fit together.
   Nothing changes until "Use this" is pressed; the item is saved with the form as always. */
function AiItemCheck({ form, onUse }) {
  const [st, setSt] = useState(null); // { busy } | { result } | { error }
  async function run() {
    setSt({ busy: true });
    try { setSt({ result: await post('/items/ai-check', form), asked: form.description }); } catch (e) { setSt({ error: e.message }); }
  }
  const r = st && st.result;
  const stale = r && st.asked !== form.description; // the text was changed after the check
  return (
    <div className="ai-check">
      <button type="button" className="mini-btn" onClick={run} disabled={st && st.busy}>
        {st && st.busy ? <span className="spin sm" /> : <Sparkles size={14} />}{form.description.trim() ? 'Check with AI' : 'Write with AI'}
      </button>
      {st && st.error && <div className="danger-box small mt">{st.error}</div>}
      {r && !stale && (
        <div className="ai-check-box mt">
          {r.changed ? (
            <>
              <div className="small"><b>AI suggests</b>{r.reason ? ` · ${r.reason}` : ''}</div>
              <DiffText a={st.asked || ''} b={r.description} />
              <div className="flex gap wrap mt">
                <button type="button" className="btn sm" onClick={() => { onUse(r.description); setSt(null); }}><Check size={16} />Use this</button>
                <button type="button" className="btn secondary sm" onClick={() => setSt(null)}>Keep mine</button>
              </div>
            </>
          ) : <div className="small t-green"><Check size={14} /> The description looks fine.</div>}
          {r.notes.length > 0 && (
            <div className="mt"><div className="small"><b>Please check these details</b></div>
              <ul className="ai-notes">{r.notes.map((n, k) => <li key={k}>{n}</li>)}</ul></div>
          )}
          <div className="tiny muted mt">Nothing is changed until you press Use this and save the item</div>
        </div>
      )}
    </div>
  );
}

/* In the Android app (3.3.0+): open the native camera screen, which keeps photos as drafts on the phone when there is
   no internet, and show how many drafts still wait to upload or need attention. */
function OfflineScan({ onSynced }) {
  const { biz } = useApp();
  const [c, setC] = useState(null);
  useEffect(() => {
    if (!canScan()) return undefined;
    let last = null;
    const read = () => draftCounts().then((x) => {
      if (last && x && x.waiting < last.waiting) onSynced();
      last = x; setC(x);
    });
    read();
    const on = () => { if (document.visibilityState === 'visible') read(); };
    document.addEventListener('visibilitychange', on);
    const t = setInterval(read, 15000);
    return () => { document.removeEventListener('visibilitychange', on); clearInterval(t); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!canScan()) return null;
  return (
    <div className="card pad offline-scan">
      <button type="button" className="btn primary" onClick={() => openScan(biz && biz.id)}><Camera size={18} />Photograph products</button>
      <span className="small t-muted">Works without internet – drafts upload by themselves.</span>
      {c && (c.waiting > 0 || c.conflicts > 0) && (
        <button type="button" className="chip" onClick={() => openScan(biz && biz.id)}>
          {[c.waiting > 0 && `${c.waiting} waiting to sync`, c.conflicts > 0 && `${c.conflicts} need attention`].filter(Boolean).join(' · ')}
        </button>
      )}
    </div>
  );
}

/* Phase 2 step 1: where the piece is kept, where it came from, consignment, quantity item. */
function InventoryFields({ f, setF, cost }) {
  const places = usePlaces();
  const parties = useLoad(() => (cost ? get('/parties?active=1') : Promise.resolve([])), [cost]);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <>
      <PlaceSelect value={f.placeId} onChange={(x) => setF((p) => ({ ...p, placeId: x }))} places={places.data} />
      {!places.loading && !(places.data || []).length && <div className="small t-muted mb">No places yet – add them in Items → ⋯ → Places.</div>}
      <Input label="Location note (optional)" value={f.location} onChange={set('location')} maxLength={120} placeholder="e.g. Album 3, Page 2" hint={f.placeId ? 'Extra detail, e.g. the slot on the page' : ''} />
      {cost && (
        <div className="row2">
          <Input label="HSN code" value={f.hsn} onChange={set('hsn')} maxLength={12} hint="Printed on invoices. Ask your accountant which code applies." />
          <Input label="Acquired from (private)" value={f.acquiredFrom} onChange={set('acquiredFrom')} maxLength={150} placeholder="Dealer, auction lot, collection…" />
          <Input label="Acquired on" type="date" value={f.acquiredOn} onChange={set('acquiredOn')} />
        </div>
      )}
      {cost && (
        <div className="row2">
          <Select label="Consigned by (optional)" value={f.consignorPartyId} onChange={set('consignorPartyId')} options={[{ value: '', label: 'Our own stock' }, ...(parties.data || []).map((x) => ({ value: String(x.id), label: x.name }))]} />
          {f.consignorPartyId && <Input label="Consignment terms" value={f.consignTerms} onChange={set('consignTerms')} maxLength={500} placeholder="e.g. 15% commission, return after 90 days" />}
        </div>
      )}
      <Switch label="Quantity item" hint={f.quantityItem ? 'Several identical pieces counted together.' : Number(f.openingStock) > 1 ? 'Turns on by itself: opening stock is more than 1.' : 'One unique piece: stock is 0 or 1, and it can be sold once.'} checked={f.quantityItem} onChange={(x) => setF((p) => ({ ...p, quantityItem: x }))} />
    </>
  );
}
