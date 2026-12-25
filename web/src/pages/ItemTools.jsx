/* Items: the filter menu, the editable table and "change many items at once".
   Filters live in the page URL (?photo=0&minPrice=100…), so Back, refresh and shared links keep them. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Trash2, ExternalLink, Check, AlertTriangle, RotateCcw } from 'lucide-react';
import { get, post, put, del, fileUrl } from '../api';
import { FileGallery } from '../components';
import { Sheet, Btn, Input, Select, Chips, Spinner, useToast, useLoad } from '../ui';
import { money, qty } from '../format';
import { useCategories, CategoryPicker, SubcategorySelect } from '../catalog';

/* ---------------- filters ---------------- */
export const FILTER_KEYS = ['show', 'shop', 'photo', 'price', 'minPrice', 'maxPrice', 'category', 'subcategory', 'region', 'country', 'grade', 'year', 'stock', 'place', 'alert', 'from', 'to', 'sort'];
const DEFAULTS = { show: 'active', sort: 'name' };
export const fval = (sp, k) => sp.get(k) || DEFAULTS[k] || '';

/** URL params → query string for GET /items */
export function filterQuery(sp) {
  const o = new URLSearchParams();
  const show = fval(sp, 'show');
  if (show === 'active') o.set('active', '1');
  if (show === 'inactive') o.set('active', '0');
  for (const k of FILTER_KEYS) if (k !== 'show' && sp.get(k)) o.set(k, sp.get(k));
  if (!o.get('sort')) o.set('sort', 'name');
  return o.toString();
}

const PHOTO = { 0: 'No photo', 1: '1 photo', many: '2+ photos', has: 'With photo' };
const PRICE = { none: 'No price', has: 'With price', loss: 'Price below cost', nocost: 'No cost price' };
const STOCK = { in: 'In stock', low: 'Low stock', out: 'Out of stock' };
export const ALERT = { ageing: 'In stock a long time', unlisted: 'Has a photo, not in the shop', low: 'Low stock', holds: 'Order holds ending within 24 hours' };
const SORTS = [
  { value: 'name', label: 'Name (A–Z)' }, { value: 'new', label: 'Newest first' }, { value: 'old', label: 'Oldest first' }, { value: 'updated', label: 'Recently changed' },
  { value: 'price', label: 'Price: low → high' }, { value: 'price_desc', label: 'Price: high → low' }, { value: 'stock', label: 'Lowest stock first' },
  { value: 'stock_desc', label: 'Highest stock first' }, { value: 'value', label: 'Highest stock value' }, { value: 'photos', label: 'Fewest photos first' },
  { value: 'category', label: 'Category' }, { value: 'code', label: 'Item code' }
];
const ymd = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const daysAgo = (n) => ymd(new Date(Date.now() - n * 86400e3));
const PRICE_PRESETS = [[0, 100, 'Under ₹100'], [100, 500, '₹100–500'], [500, 2000, '₹500–2,000'], [2000, 10000, '₹2,000–10,000'], [10000, '', 'Above ₹10,000']];

/** Removable chips for the filters in use. */
export function activeFilters(sp, cats, places) {
  const out = [];
  const show = fval(sp, 'show');
  if (show !== 'active') out.push({ keys: ['show'], label: show === 'inactive' ? 'Inactive' : 'Active + inactive' });
  if (sp.get('shop')) out.push({ keys: ['shop'], label: sp.get('shop') === '1' ? 'Published' : 'Private' });
  if (sp.get('photo')) out.push({ keys: ['photo'], label: PHOTO[sp.get('photo')] || 'Photo' });
  if (sp.get('price')) out.push({ keys: ['price'], label: PRICE[sp.get('price')] || 'Price' });
  if (sp.get('minPrice') || sp.get('maxPrice')) {
    const a = sp.get('minPrice'); const b = sp.get('maxPrice');
    out.push({ keys: ['minPrice', 'maxPrice'], label: a && b ? `₹${a}–${b}` : a ? `From ₹${a}` : `Up to ₹${b}` });
  }
  if (sp.get('category')) out.push({ keys: ['category', 'subcategory'], label: sp.get('category') === 'none' ? 'No category' : cats.name(sp.get('category')) || 'Category' });
  if (sp.get('subcategory')) out.push({ keys: ['subcategory'], label: sp.get('subcategory') === 'none' ? 'No sub category' : cats.name(sp.get('subcategory')) || 'Sub category' });
  for (const [k, t] of [['region', 'Region'], ['country', 'Country'], ['grade', 'Grade'], ['year', 'Year']]) if (sp.get(k)) out.push({ keys: [k], label: sp.get(k) === 'none' ? `No ${t.toLowerCase()}` : `${t}: ${sp.get(k)}` });
  if (sp.get('place')) out.push({ keys: ['place'], label: sp.get('place') === 'none' ? 'No place' : `Place: ${((places || []).find((x) => String(x.id) === sp.get('place')) || {}).path || '…'}` });
  if (sp.get('stock')) out.push({ keys: ['stock'], label: STOCK[sp.get('stock')] || 'Stock' });
  if (sp.get('alert')) out.push({ keys: ['alert'], label: 'Alert: ' + (ALERT[sp.get('alert')] || sp.get('alert')) });
  if (sp.get('from') || sp.get('to')) out.push({ keys: ['from', 'to'], label: `Added ${sp.get('from') || '…'} → ${sp.get('to') || 'today'}` });
  return out;
}

function Section({ title, children }) {
  return <div className="fsec"><div className="fsec-title">{title}</div>{children}</div>;
}

/** The filter menu. Every change applies at once (the list updates behind it). */
export function FilterSheet({ sp, setParams, count, onClose }) {
  const cats = useCategories();
  const facets = useLoad(() => get('/items/facets'), []);
  const fc = facets.data;
  const v = (k) => sp.get(k) || '';
  const set = (patch) => setParams(patch);
  const n = (x) => (x !== undefined && x !== null ? ` (${x})` : '');
  const [min, setMin] = useState(v('minPrice')); const [max, setMax] = useState(v('maxPrice'));
  useEffect(() => { setMin(v('minPrice')); setMax(v('maxPrice')); }, [sp.get('minPrice'), sp.get('maxPrice')]); // eslint-disable-line react-hooks/exhaustive-deps
  const applyRange = () => set({ minPrice: min, maxPrice: max });
  const dateMode = !v('from') && !v('to') ? '' : v('to') ? 'custom' : v('from') === ymd(new Date()) ? 'today' : v('from') === daysAgo(7) ? '7' : v('from') === daysAgo(30) ? '30' : v('from') === `${new Date().getFullYear()}-01-01` ? 'year' : 'custom';
  const facetOpts = (list, label) => [{ value: '', label: `Any ${label}` }, ...(list || []).map((x) => ({ value: x.v, label: `${x.v} (${x.n})` })), { value: 'none', label: `— No ${label} —` }];
  const subs = cats.subsOf(v('category') !== 'none' ? v('category') : null);
  return (
    <Sheet title="Filter & sort" wide onClose={onClose} footer={<>
      <button className="btn secondary" onClick={() => setParams(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])))}><RotateCcw size={16} />Clear all</button>
      <button className="btn" onClick={onClose}>Show {count ?? ''} item{count === 1 ? '' : 's'}</button>
    </>}>
      <div className="fgrid">
        <Section title="Status">
          <Chips value={fval(sp, 'show')} onChange={(x) => set({ show: x === 'active' ? '' : x })} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'All' }]} />
          <div className="mt"><Chips value={v('shop')} onChange={(x) => set({ shop: x })} options={[{ value: '', label: 'Website: any' }, { value: '1', label: 'Published' }, { value: '0', label: 'Private' }]} /></div>
        </Section>
        <Section title="Photos">
          <Chips value={v('photo')} onChange={(x) => set({ photo: x })} options={[{ value: '', label: 'Any' }, { value: '0', label: 'No photo' + n(fc?.photos.none) }, { value: '1', label: '1 photo' + n(fc?.photos.one) }, { value: 'many', label: '2+ photos' + n(fc?.photos.many) }, { value: 'has', label: 'With photo' }]} />
        </Section>
        <Section title="Price">
          <Chips value={v('price')} onChange={(x) => set({ price: x })} options={[{ value: '', label: 'Any' }, { value: 'none', label: 'No price' + n(fc?.no_price) }, { value: 'has', label: 'With price' }, { value: 'loss', label: 'Below cost' }, { value: 'nocost', label: 'No cost price' }]} />
          <div className="chips mt">{PRICE_PRESETS.map(([a, b, t]) => <button key={t} type="button" className={'chip' + (String(a) === v('minPrice') && String(b) === v('maxPrice') ? ' on' : '')} onClick={() => set({ minPrice: String(a), maxPrice: String(b) })}>{t}</button>)}</div>
          <div className="range-row mt">
            <Input label="Min ₹" type="number" inputMode="decimal" min="0" value={min} onChange={(e) => setMin(e.target.value)} onBlur={applyRange} onKeyDown={(e) => { if (e.key === 'Enter') applyRange(); }} placeholder={fc ? String(fc.min_price) : '0'} />
            <span className="t-muted">to</span>
            <Input label="Max ₹" type="number" inputMode="decimal" min="0" value={max} onChange={(e) => setMax(e.target.value)} onBlur={applyRange} onKeyDown={(e) => { if (e.key === 'Enter') applyRange(); }} placeholder={fc ? String(fc.max_price) : ''} />
          </div>
        </Section>
        <Section title="Category">
          <div className="grid two-sm">
            <Select label="Category" value={v('category')} onChange={(e) => set({ category: e.target.value, subcategory: '' })}
              options={[{ value: '', label: 'All categories' }, ...cats.tops.map((c) => ({ value: c.id, label: `${c.name} (${c.items})` })), { value: 'none', label: `— No category —${n(fc?.no_category)}` }]} />
            <Select label="Sub category" value={v('subcategory')} onChange={(e) => set({ subcategory: e.target.value })} disabled={!subs.length && v('subcategory') !== 'none'}
              options={[{ value: '', label: subs.length ? 'All sub categories' : 'No sub categories' }, ...subs.map((c) => ({ value: c.id, label: `${c.name} (${c.items})` })), { value: 'none', label: '— No sub category —' }]} />
          </div>
        </Section>
        <Section title="Details">
          <div className="grid two-sm">
            <Select label="Region" value={v('region')} onChange={(e) => set({ region: e.target.value })} options={facetOpts(fc?.regions, 'region')} />
            <Select label="Country" value={v('country')} onChange={(e) => set({ country: e.target.value })} options={facetOpts(fc?.countries, 'country')} />
            <Select label="Grade" value={v('grade')} onChange={(e) => set({ grade: e.target.value })} options={facetOpts(fc?.grades, 'grade')} />
            <Select label="Year / series" value={v('year')} onChange={(e) => set({ year: e.target.value })} options={facetOpts(fc?.years, 'year')} />
          </div>
        </Section>
        <PlaceFilter value={v('place')} onChange={(x) => set({ place: x })} />
        <Section title="Stock">
          <Chips value={v('stock')} onChange={(x) => set({ stock: x })} options={[{ value: '', label: 'Any' }, { value: 'in', label: 'In stock' }, { value: 'low', label: 'Low stock' }, { value: 'out', label: 'Out of stock' }]} />
        </Section>
        <Section title="Date added">
          <Chips value={dateMode} onChange={(x) => set(x === '' ? { from: '', to: '' } : x === 'today' ? { from: ymd(new Date()), to: '' } : x === '7' ? { from: daysAgo(7), to: '' } : x === '30' ? { from: daysAgo(30), to: '' } : x === 'year' ? { from: `${new Date().getFullYear()}-01-01`, to: '' } : { from: v('from') || daysAgo(30), to: ymd(new Date()) })}
            options={[{ value: '', label: 'Any time' }, { value: 'today', label: 'Today' }, { value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: 'year', label: 'This year' }, { value: 'custom', label: 'Choose dates' }]} />
          {dateMode === 'custom' && (
            <div className="range-row mt">
              <Input label="From" type="date" value={v('from')} onChange={(e) => set({ from: e.target.value })} />
              <span className="t-muted">to</span>
              <Input label="To" type="date" value={v('to')} onChange={(e) => set({ to: e.target.value })} />
            </div>
          )}
        </Section>
        <Section title="Sort by">
          <Select aria-label="Sort by" value={fval(sp, 'sort')} onChange={(e) => set({ sort: e.target.value === 'name' ? '' : e.target.value })} options={SORTS} />
        </Section>
      </div>
    </Sheet>
  );
}

/* ---------------- editable table ---------------- */

/** A cell input that saves on Enter / leaving the cell. */
function EditCell({ value, type = 'text', onSave, align, width, placeholder, label }) {
  const [v, setV] = useState(value ?? '');
  const [state, setState] = useState(''); // saving | ok | err
  const last = useRef(value);
  useEffect(() => { if (value !== last.current) { last.current = value; setV(value ?? ''); } }, [value]);
  const commit = async () => {
    const nv = type === 'number' ? (v === '' ? 0 : Number(v)) : String(v).trim();
    const ov = type === 'number' ? Number(value || 0) : String(value ?? '');
    if (nv === ov || (type === 'number' && Number.isNaN(nv))) { setV(value ?? ''); return; }
    setState('saving');
    try { await onSave(nv); last.current = nv; setState('ok'); setTimeout(() => setState(''), 1200); }
    catch (e) { setV(value ?? ''); setState('err'); setTimeout(() => setState(''), 2500); }
  };
  return (
    <div className={'cell-wrap ' + state}>
      <input className="input cell-input" aria-label={label} type={type === 'number' ? 'number' : 'text'} inputMode={type === 'number' ? 'decimal' : undefined} min={type === 'number' ? 0 : undefined}
        value={v} placeholder={placeholder} style={{ textAlign: align, width }} onChange={(e) => setV(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setV(value ?? ''); e.currentTarget.blur(); } }} />
      {state === 'saving' && <span className="cell-flag"><span className="spin" /></span>}
      {state === 'ok' && <span className="cell-flag ok"><Check size={13} /></span>}
      {state === 'err' && <span className="cell-flag err"><AlertTriangle size={13} /></span>}
    </div>
  );
}

function SwitchCell({ checked, onChange, label }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className="switch sm" aria-label={label} title={label}>
      <input type="checkbox" checked={!!checked} disabled={busy} onChange={async (e) => { const x = e.target.checked; setBusy(true); try { await onChange(x); } finally { setBusy(false); } }} />
      <span />
    </label>
  );
}

/** Photos of one item: add, view, delete — from the table. */
export function PhotoSheet({ item, onClose, onChanged }) {
  const it = useLoad(() => get('/items/' + item.id), [item.id]);
  const photos = it.data ? it.data.files.filter((f) => f.kind === 'photo' || f.mime.startsWith('image/')) : [];
  return (
    <Sheet title={`Photos · ${item.code}`} onClose={onClose}>
      <div className="small t-muted mb">{item.name}</div>
      {!it.data ? <Spinner /> : <FileGallery files={photos} ownerType="item" ownerId={item.id} kind="photo" onChange={() => { it.reload(); onChanged(); }} label={`${photos.length} photo(s) · Add more with the + button`} />}
    </Sheet>
  );
}

/**
 * The editable product table. Every change is saved at once.
 * rows: items · onRow(item) after a save · sel/toggle for selecting · meta for the grade list.
 */
const lc = (x) => String(x || '').toLowerCase();
const ITABLE_COLS = [
  { k: 'photo', label: 'Photo', cls: 'c-photo', sort: (i) => i.photo_count || 0 },
  { k: 'name', label: 'Item', cls: 'c-name', sort: (i) => lc(i.name) },
  { k: 'category', label: 'Category', sort: (i) => lc(i.category) },
  { k: 'subcategory', label: 'Sub category', sort: (i) => lc(i.subcategory) },
  { k: 'price', label: 'Sale price', cls: 'num', sort: (i) => Number(i.sale_price) || 0 },
  { k: 'cost', label: 'Cost', cls: 'num', sort: (i) => Number(i.cost_price) || 0 },
  { k: 'stock', label: 'Stock', cls: 'num', sort: (i) => Number(i.stock) || 0 },
  { k: 'grade', label: 'Grade', sort: (i) => lc(i.grade) },
  { k: 'country', label: 'Country', sort: (i) => lc(i.country) },
  { k: 'year', label: 'Year', sort: (i) => lc(i.year_series) },
  { k: 'web', label: 'Website', cls: 'c-sw', sort: (i) => (i.in_shop ? 1 : 0) },
  { k: 'active', label: 'Active', cls: 'c-sw', sort: (i) => (i.active ? 1 : 0) }
];

export function ItemTable({ rows, canEdit, canManage, sel, toggle, toggleAll, onRow, onOpen, onDelete, onPhotos, grades }) {
  const toast = useToast();
  const cats = useCategories();
  const save = async (i, patch) => {
    try { const r = await put('/items/' + i.id, patch); onRow(r); return r; }
    catch (e) { toast(e, 'err'); throw e; }
  };
  const allOn = sel && rows.length > 0 && rows.every((r) => sel.has(r.id));
  // sort by a column header; hide columns you don't need (remembered in this browser)
  const [sort, setSort] = useState({ k: '', dir: 1 });
  const [hidden, setHidden] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('sh_itable_hidden') || '[]')); } catch (e) { return new Set(); } });
  const show = (k) => !hidden.has(k);
  const flip = (k) => setHidden((h) => { const n = new Set(h); if (n.has(k)) n.delete(k); else n.add(k); try { localStorage.setItem('sh_itable_hidden', JSON.stringify([...n])); } catch (e) { /* private mode */ } return n; });
  const col = ITABLE_COLS.find((c) => c.k === sort.k);
  const sorted = col && col.sort ? [...rows].sort((a, b) => { const x = col.sort(a); const y = col.sort(b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; }) : rows;
  return (
    <div className="itable-box">
    <div className="itable-wrap">
      <table className="itable">
        <thead>
          <tr>
            <th className="c-sel"><input type="checkbox" aria-label="Select all" checked={!!allOn} onChange={() => toggleAll(!allOn)} /></th>
            {ITABLE_COLS.filter((c) => show(c.k)).map((c) => (
              <th key={c.k} className={c.cls || ''} aria-sort={sort.k === c.k ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
                {c.sort ? <button type="button" className="th-sort" onClick={() => setSort((x) => ({ k: c.k, dir: x.k === c.k ? -x.dir : 1 }))}>{c.label}{sort.k === c.k ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button> : c.label}
              </th>
            ))}
            <th className="c-act" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((i) => (
            <tr key={i.id} className={(sel?.has(i.id) ? 'on ' : '') + (i.active ? '' : 'inactive')}>
              <td className="c-sel"><input type="checkbox" aria-label={`Select ${i.code}`} checked={!!sel?.has(i.id)} onChange={() => toggle(i.id)} /></td>
              {show('photo') && (
              <td className="c-photo">
                <button className={'tphoto' + (i.thumb_id ? '' : ' none')} onClick={() => onPhotos(i)} aria-label={`Photos of ${i.code}`} title={canEdit ? 'Add / change photos' : 'Photos'}>
                  {i.thumb_id ? <img src={fileUrl(i.thumb_id, true)} alt="" loading="lazy" /> : <Camera size={16} />}
                  {i.photo_count > 0 && <span className="tphoto-n">{i.photo_count}</span>}
                </button>
              </td>
              )}
              {show('name') && (
              <td className="c-name">
                {canEdit ? <EditCell label={`Name of ${i.code}`} value={i.name} onSave={(x) => save(i, { name: x })} /> : <span>{i.name}</span>}
                <button className="tcode" onClick={() => onOpen(i)}>{i.code}{!i.in_shop && ' · private'}</button>
              </td>
              )}
              {show('category') && (
              <td>
                {canEdit ? <CategoryPicker compact categoryId={i.category_id} subcategoryId={i.subcategory_id} onChange={(x) => save(i, x)} /> : (i.category || '—')}
              </td>
              )}
              {show('subcategory') && (
              <td>
                {canEdit ? <SubcategorySelect categoryId={i.category_id} value={i.subcategory_id} onChange={(x) => save(i, { subcategoryId: x })} /> : (i.subcategory || '—')}
              </td>
              )}
              {show('price') && <td className="num">{canEdit ? <EditCell label={`Sale price of ${i.code}`} type="number" align="right" width={92} value={Number(i.sale_price)} onSave={(x) => save(i, { salePrice: x })} /> : money(i.sale_price)}</td>}
              {show('cost') && <td className="num">{canEdit ? <EditCell label={`Cost of ${i.code}`} type="number" align="right" width={86} value={Number(i.cost_price)} onSave={(x) => save(i, { costPrice: x })} /> : money(i.cost_price)}</td>}
              {show('stock') && <td className={'num ' + (i.stock <= 0 ? 't-red bold' : i.min_stock > 0 && i.stock <= i.min_stock ? 't-orange bold' : '')}>{qty(i.stock)}</td>}
              {show('grade') && (
              <td>
                {canEdit ? (
                  <select className="input cell-input" aria-label={`Grade of ${i.code}`} value={i.grade || ''} onChange={(e) => save(i, { grade: e.target.value }).catch(() => {})}>
                    <option value="">—</option>
                    {[...new Set([...(grades || []), ...(i.grade ? [i.grade] : [])])].map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                ) : (i.grade || '—')}
              </td>
              )}
              {show('country') && <td>{canEdit ? <EditCell label={`Country of ${i.code}`} width={110} value={i.country} onSave={(x) => save(i, { country: x })} /> : (i.country || '—')}</td>}
              {show('year') && <td>{canEdit ? <EditCell label={`Year of ${i.code}`} width={96} value={i.year_series} onSave={(x) => save(i, { yearSeries: x })} /> : (i.year_series || '—')}</td>}
              {show('web') && <td className="c-sw">{canEdit ? <SwitchCell label={`Published ${i.code}`} checked={i.in_shop} onChange={(x) => save(i, { inShop: x }).catch(() => {})} /> : (i.in_shop ? 'Yes' : 'No')}</td>}
              {show('active') && <td className="c-sw">{canEdit ? <SwitchCell label={`Active ${i.code}`} checked={i.active} onChange={(x) => save(i, { active: x }).catch(() => {})} /> : (i.active ? 'Yes' : 'No')}</td>}
              <td className="c-act">
                <button className="icon-btn" onClick={() => onOpen(i)} aria-label={`Open ${i.code}`} title="Open"><ExternalLink size={16} /></button>
                {canManage && <button className="icon-btn t-red" onClick={() => onDelete(i)} aria-label={`Delete ${i.code}`} title="Delete"><Trash2 size={16} /></button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!cats.ready && <Spinner />}
    </div>
    {/* after the table in reading order (so its checkboxes never come before the table's own fields), shown above it */}
    <details className="col-pick">
      <summary>Columns{hidden.size ? ` (${hidden.size} hidden)` : ''}</summary>
      <div className="col-pick-in">
        {ITABLE_COLS.filter((c) => c.k !== 'name').map((c) => <label key={c.k}><input type="checkbox" checked={show(c.k)} onChange={() => flip(c.k)} /> Show {c.label}</label>)}
      </div>
    </details>
    </div>
  );
}

/* Deleting an item: one tap, no question. It is gone from the screen at once and a toast offers Undo for a few
   seconds; only then is it deleted on the server. If the app is closed or hidden meanwhile, it is deleted right away. */
export const pendingDeletes = new Set();
const UNDO_MS = 5000;
const listeners = new Set();
export function onDeletesChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const changed = () => listeners.forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } });
const timers = new Map();
function commit(item, toast) {
  const t = timers.get(item.id); if (!t) return Promise.resolve();
  clearTimeout(t.timer); timers.delete(item.id);
  return post(`/items/${item.id}/delete`, { force: true })
    .catch((e) => { pendingDeletes.delete(item.id); changed(); toast && toast(`${item.code} was not deleted: ${e.message}`, 'err'); })
    .then(() => { pendingDeletes.delete(item.id); changed(); });
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    for (const [id, t] of timers) { // the app goes away: delete now (keepalive lets the request finish)
      clearTimeout(t.timer); timers.delete(id);
      fetch(`/api/items/${id}/delete`, { method: 'POST', keepalive: true, credentials: 'same-origin', headers: t.headers, body: '{"force":true}' }).catch(() => {});
    }
  });
}
/** Returns true at once (the item is to be deleted); Undo in the toast brings it back. */
export async function deleteItem(item, { toast, onUndo }) {
  pendingDeletes.add(item.id); changed();
  const headers = { 'Content-Type': 'application/json', 'X-SH': '1', ...(window.__shBizHeader ? { 'X-Business': window.__shBizHeader } : {}) };
  const timer = setTimeout(() => commit(item, toast), UNDO_MS);
  timers.set(item.id, { timer, headers });
  toast(`${item.code} deleted`, 'ok', {
    label: 'Undo', ms: UNDO_MS,
    onClick: () => { const t = timers.get(item.id); if (t) { clearTimeout(t.timer); timers.delete(item.id); } pendingDeletes.delete(item.id); changed(); toast(`${item.code} kept`, 'ok'); onUndo && onUndo(); }
  });
  return true;
}

/* ---------------- change many items at once ---------------- */
export function BulkEditSheet({ ids, grades, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ cat: false, categoryId: null, subcategoryId: null, salePrice: '', pricePercent: '', discountPct: '', costPrice: '', grade: '', region: '', country: '', shop: '', active: '' });
  const [busy, setBusy] = useState(false);
  const set = useMemo(() => {
    const s = {};
    if (f.cat) { s.categoryId = f.categoryId; s.subcategoryId = f.subcategoryId; }
    if (f.salePrice !== '') s.salePrice = f.salePrice;
    if (f.pricePercent !== '') s.pricePercent = f.pricePercent;
    if (f.costPrice !== '') s.costPrice = f.costPrice;
    if (f.discountPct !== '') s.discountPct = f.discountPct;
    for (const k of ['grade', 'region', 'country']) if (f[k] !== '') s[k] = f[k] === '__clear' ? '' : f[k];
    if (f.shop !== '') s.inShop = f.shop === '1';
    if (f.active !== '') s.active = f.active === '1';
    return s;
  }, [f]);
  const n = Object.keys(set).length;
  async function apply() {
    setBusy(true);
    try { const r = await post('/items/bulk-update', { ids, set }); toast(`${r.updated} item(s) changed`, 'ok'); onDone(); }
    catch (e) { toast(e, 'err'); } finally { setBusy(false); }
  }
  return (
    <Sheet title={`Change ${ids.length} item(s)`} onClose={onClose} footer={<Btn className="block" busy={busy} disabled={!n} onClick={apply}>Apply to {ids.length} item(s)</Btn>}>
      <p className="small t-muted" style={{ marginTop: 0 }}>Only what you fill in is changed. Empty = no change.</p>
      <label className="flex gap" style={{ alignItems: 'center', margin: '4px 0 8px', fontWeight: 600 }}>
        <input type="checkbox" checked={f.cat} onChange={(e) => setF((p) => ({ ...p, cat: e.target.checked }))} style={{ width: 18, height: 18 }} /> Change category / sub category
      </label>
      {f.cat && <CategoryPicker categoryId={f.categoryId} subcategoryId={f.subcategoryId} onChange={(x) => setF((p) => ({ ...p, ...x }))} />}
      <div className="grid two-sm">
        <Input label="Set sale price ₹" type="number" inputMode="decimal" min="0" value={f.salePrice} onChange={(e) => setF((p) => ({ ...p, salePrice: e.target.value, pricePercent: '' }))} />
        <Input label="or change price by %" type="number" inputMode="decimal" value={f.pricePercent} onChange={(e) => setF((p) => ({ ...p, pricePercent: e.target.value, salePrice: '' }))} placeholder="+10 or -5" />
 <Input label="Offer % off (0 = no offer)" type="number" inputMode="decimal" min="0" max="90" value={f.discountPct} onChange={(e) => setF((p) => ({ ...p, discountPct: e.target.value }))} placeholder="No change" />
        <Input label="Set cost price ₹" type="number" inputMode="decimal" min="0" value={f.costPrice} onChange={(e) => setF((p) => ({ ...p, costPrice: e.target.value }))} />
        <Select label="Grade" value={f.grade} onChange={(e) => setF((p) => ({ ...p, grade: e.target.value }))} options={[{ value: '', label: 'No change' }, ...(grades || []).map((g) => ({ value: g, label: g })), { value: '__clear', label: '— Remove grade —' }]} />
        <Input label="Region" value={f.region} onChange={(e) => setF((p) => ({ ...p, region: e.target.value }))} placeholder="No change" />
        <Input label="Country" value={f.country} onChange={(e) => setF((p) => ({ ...p, country: e.target.value }))} placeholder="No change" />
        <Select label="Website" value={f.shop} onChange={(e) => setF((p) => ({ ...p, shop: e.target.value }))} options={[{ value: '', label: 'No change' }, { value: '1', label: 'Published' }, { value: '0', label: 'Private' }]} />
        <Select label="Status" value={f.active} onChange={(e) => setF((p) => ({ ...p, active: e.target.value }))} options={[{ value: '', label: 'No change' }, { value: '1', label: 'Active' }, { value: '0', label: 'Inactive' }]} />
      </div>
    </Sheet>
  );
}


function PlaceFilter({ value, onChange }) {
  const places = useLoad(() => get('/items/places'), []);
  if (!places.data || (!places.data.length && !value)) return null;
  return (
    <Section title="Place">
      <Select label="Place (and what is inside it)" value={value} onChange={(e) => onChange(e.target.value)}
        options={[{ value: '', label: 'Any place' }, ...places.data.map((p) => ({ value: String(p.id), label: `${p.path} (${p.in_stock})` })), { value: 'none', label: '— No place yet —' }]} />
    </Section>
  );
}
