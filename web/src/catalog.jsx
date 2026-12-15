/* Categories and sub categories, shared by every screen that shows or edits items:
   one cached list, a picker with "+ New category / sub category" right inside it. */
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { get, post } from './api';
import { Sheet, Btn, Input, Select, useToast } from './ui';

let cache = null; let loading = null; let gen = 0; const subs = new Set();
const emit = () => subs.forEach((f) => f());
async function load() {
  if (!loading) {
    const g = gen;
    loading = get('/categories').then((x) => { if (g === gen) { cache = x; emit(); } return x; }).finally(() => { loading = null; });
  }
  return loading;
}
/** Call after a category changes anywhere (rename, delete, bulk import). */
export function reloadCategories() { return load(); }
/** Another business (or signed out): forget the list; screens that show it load it again. */
export function resetCategories() { gen++; loading = null; cache = null; emit(); if (subs.size) load().catch(() => {}); }

/** { list, tops, subsOf(id), name(id), reload, add(name, parentId) } */
export function useCategories() {
  const list = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => cache);
  useEffect(() => { if (!cache) load().catch(() => {}); }, []);
  const all = list || [];
  const tops = all.filter((c) => !c.parent_id);
  return {
    list: all,
    ready: !!list,
    tops,
    subsOf: (id) => (id ? all.filter((c) => String(c.parent_id) === String(id)) : []),
    name: (id) => (all.find((c) => String(c.id) === String(id)) || {}).name || '',
    reload: load,
    async add(name, parentId) {
      const c = await post('/categories', { name, parentId: parentId || null });
      await load();
      return c;
    }
  };
}

/** Asks for a new category / sub category name and makes it. */
export function AddCategorySheet({ parentId, parentName, onClose, onDone }) {
  const cats = useCategories();
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try { const c = await cats.add(name.trim(), parentId); toast(`${parentId ? 'Sub category' : 'Category'} “${c.name}” added`, 'ok'); onDone(c); }
    catch (e) { toast(e, 'err'); } finally { setBusy(false); }
  };
  return (
    <Sheet title={parentId ? `New sub category in ${parentName || 'category'}` : 'New category'} onClose={onClose}
      footer={<Btn className="block" busy={busy} disabled={!name.trim()} onClick={save}>Add</Btn>}>
      <Input label={parentId ? 'Sub category name' : 'Category name'} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60}
        placeholder={parentId ? 'e.g. Republic India, British India' : 'e.g. Banknote, Coin'} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
    </Sheet>
  );
}

const NEW = '__new';

/** Category + sub category selects, each with "+ New…". value = { categoryId, subcategoryId }. */
export function CategoryPicker({ categoryId, subcategoryId, onChange, labels = true, compact, allowNone = true }) {
  const cats = useCategories();
  const [adding, setAdding] = useState(null); // 'cat' | 'sub'
  const subsList = cats.subsOf(categoryId);
  const catOpts = [...(allowNone ? [{ value: '', label: '— None —' }] : []), ...cats.tops.map((c) => ({ value: c.id, label: c.name })), { value: NEW, label: '+ New category…' }];
  const subOpts = [{ value: '', label: categoryId ? '— None —' : 'Choose a category first' }, ...subsList.map((c) => ({ value: c.id, label: c.name })), ...(categoryId ? [{ value: NEW, label: '+ New sub category…' }] : [])];
  const pickCat = (v) => { if (v === NEW) setAdding('cat'); else onChange({ categoryId: v ? Number(v) : null, subcategoryId: null }); };
  const pickSub = (v) => { if (v === NEW) setAdding('sub'); else onChange({ categoryId: categoryId ? Number(categoryId) : null, subcategoryId: v ? Number(v) : null }); };
  const sheet = adding && (
    <AddCategorySheet parentId={adding === 'sub' ? categoryId : null} parentName={cats.name(categoryId)} onClose={() => setAdding(null)}
      onDone={(c) => { setAdding(null); if (adding === 'sub') onChange({ categoryId: Number(categoryId), subcategoryId: c.id }); else onChange({ categoryId: c.id, subcategoryId: null }); }} />
  );
  if (compact) {
    return (
      <>
        <select className="input cell-input" aria-label="Category" value={categoryId || ''} onChange={(e) => pickCat(e.target.value)}>{catOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        {sheet}
      </>
    );
  }
  return (
    <>
      <div className="grid two-sm">
        <Select label={labels ? 'Category' : undefined} aria-label="Category" value={categoryId || ''} onChange={(e) => pickCat(e.target.value)} options={catOpts} />
        <Select label={labels ? 'Sub category' : undefined} aria-label="Sub category" value={subcategoryId || ''} onChange={(e) => pickSub(e.target.value)} options={subOpts} disabled={!categoryId} />
      </div>
      {sheet}
    </>
  );
}

/** Sub category select alone (for a table cell). */
export function SubcategorySelect({ categoryId, value, onChange }) {
  const cats = useCategories();
  const [adding, setAdding] = useState(false);
  const list = cats.subsOf(categoryId);
  return (
    <>
      <select className="input cell-input" aria-label="Sub category" value={value || ''} disabled={!categoryId}
        onChange={(e) => (e.target.value === NEW ? setAdding(true) : onChange(e.target.value ? Number(e.target.value) : null))}>
        <option value="">{categoryId ? '—' : '·'}</option>
        {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        {categoryId && <option value={NEW}>+ New sub category…</option>}
      </select>
      {adding && <AddCategorySheet parentId={categoryId} parentName={cats.name(categoryId)} onClose={() => setAdding(false)} onDone={(c) => { setAdding(false); onChange(c.id); }} />}
    </>
  );
}
