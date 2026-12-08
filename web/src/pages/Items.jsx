import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Package, CheckSquare, Download, SlidersHorizontal, Trash2, Link2, X, Pencil, ShoppingCart, Tag, Share2, PackagePlus, PackageMinus, AlarmClock, Copy } from 'lucide-react';
import { get, post, put, del, getBlob, fileUrl } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, TbBtn, Fab, SearchBox, FileGallery, PdfSheet } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useToast, useConfirm, Sheet, Btn, Input, Select, Chips, Switch, useAction } from '../ui';
import { money, qty, date, today } from '../format';
import { copyText, share } from '../native';

export function ItemsPage() {
  const nav = useNavigate();
  const { can } = useApp();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const stock = sp.get('stock') || 'all';
  const [cat, setCat] = useState('');
  const [sort, setSort] = useState('name');
  const [filters, setFilters] = useState(false);
  const [sel, setSel] = useState(null); // Set when selecting
  const [pdf, setPdf] = useState(false);
  const [linkSheet, setLinkSheet] = useState(false);
  const toast = useToast(); const confirm = useConfirm();
  const cats = useLoad(() => get('/categories'), []);
  const items = useLoad(() => get(`/items?sort=${sort}${stock !== 'all' ? '&stock=' + stock : ''}${cat ? '&category=' + cat : ''}`), [sort, stock, cat]);
  const list = useMemo(() => (items.data || []).filter((i) => !q || (i.name + ' ' + i.code + ' ' + (i.category || '')).toLowerCase().includes(q.toLowerCase())), [items.data, q]);
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function bulkDelete() {
    const ids = [...sel];
    if (!await confirm({ title: `Delete ${ids.length} item(s)?`, message: 'Their photos are deleted too. This cannot be undone.', ok: 'Delete', danger: true })) return;
    try { await post('/items/bulk-delete', { ids }); }
    catch (e) {
      if (e.code !== 'CONFLICT') { toast(e, 'err'); return; }
      if (!await confirm({ title: 'Items are used in bills', message: e.message, ok: 'Delete anyway', danger: true })) return;
      try { await post('/items/bulk-delete', { ids, force: true }); } catch (e2) { toast(e2, 'err'); return; }
    }
    toast('Deleted', 'ok'); setSel(null); items.reload();
  }

  return (
    <Layout>
      <TopBar title="Items" right={<>
        <TbBtn icon={Download} label="Export PDF" onClick={() => setPdf(true)} />
        <TbBtn icon={sel ? X : CheckSquare} label={sel ? 'Cancel selection' : 'Select'} onClick={() => setSel(sel ? null : new Set())} />
      </>} />
      <div className="page">
        {sel && (
          <div className="selectbar">
            <b style={{ flex: 1 }}>{sel.size} selected</b>
            <button className="btn" onClick={() => setSel(new Set(list.map((i) => i.id)))}>All</button>
            <button className="btn" disabled={!sel.size} onClick={() => setLinkSheet(true)}><Link2 size={16} />Link</button>
            {can('manager') && <button className="btn" disabled={!sel.size} onClick={bulkDelete}><Trash2 size={16} /></button>}
          </div>
        )}
        <div className="flex gap">
          <SearchBox value={q} onChange={setQ} placeholder="Search items…" />
          <button className="icon-btn" style={{ width: 46, height: 46 }} aria-label="Filters" onClick={() => setFilters(true)}><SlidersHorizontal size={20} /></button>
        </div>
        <div className="mt">
          <Chips value={stock} onChange={(v) => { sp.set('stock', v); setSp(sp, { replace: true }); }} options={[{ value: 'all', label: 'All' }, { value: 'in', label: 'In stock' }, { value: 'low', label: 'Low stock' }, { value: 'out', label: 'Out of stock' }]} />
        </div>
        <ErrorBox error={items.error} onRetry={items.reload} />
        {items.loading && !items.data ? <Spinner /> : list.length ? (
          <>
            <div className="small t-muted mb">{list.length} item(s) · Value {money(list.reduce((s, i) => s + i.stock * i.cost_price, 0))}</div>
            <div className="list">
              {list.map((i) => (
                <button key={i.id} className={'row ' + (sel && sel.has(i.id) ? 'selected' : '')} onClick={() => (sel ? toggle(i.id) : nav('/items/' + i.id))}>
                  {sel && <input type="checkbox" readOnly checked={sel.has(i.id)} style={{ width: 20, height: 20, accentColor: 'var(--primary)' }} />}
                  <div className="thumb">{i.thumb_id ? <img src={fileUrl(i.thumb_id, true)} alt="" loading="lazy" /> : <Package size={22} />}</div>
                  <div className="grow">
                    <div className="title">{i.name}</div>
                    <div className="sub">{i.code}{i.category ? ' · ' + i.category : ''}</div>
                    <div className="small"><span className={i.stock <= 0 ? 't-red bold' : i.min_stock > 0 && i.stock <= i.min_stock ? 't-orange bold' : 't-muted'}>Stock {qty(i.stock)} {i.unit}</span> · <b className="t-green">{money(i.sale_price)}</b></div>
                  </div>
                </button>
              ))}
            </div>
          </>
        ) : !items.loading && (
          <Empty icon={Package} title={q || stock !== 'all' || cat ? 'No matching items' : 'No items yet'} text={q ? 'Try another search.' : 'Add your first item, or import a CSV from Backup & data.'}
            action={can('staff') && <button className="btn" onClick={() => nav('/items/new')}>Add item</button>} />
        )}
      </div>
      {can('staff') && !sel && <Fab label="Add item" onClick={() => nav('/items/new')} />}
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

export function ItemForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { biz } = useApp();
  const isNew = !id;
  const cats = useLoad(() => get('/categories'), []);
  const existing = useLoad(() => (isNew ? Promise.resolve(null) : get('/items/' + id)), [id]);
  const [f, setF] = useState({ name: '', code: '', categoryId: '', unit: 'pcs', costPrice: '', salePrice: '', openingStock: '', minStock: '', location: '', description: '', notes: '' });
  const [newCat, setNewCat] = useState(null);
  const [busy, run] = useAction();
  useEffect(() => {
    if (existing.data) {
      const i = existing.data;
      setF({ name: i.name, code: i.code, categoryId: i.category_id || '', unit: i.unit, costPrice: i.cost_price, salePrice: i.sale_price, openingStock: '', minStock: i.min_stock || '', location: i.location, description: i.description, notes: i.notes });
    } else if (isNew && biz?.low_stock_default) setF((x) => ({ ...x, minStock: biz.low_stock_default }));
  }, [existing.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const margin = Number(f.salePrice) - Number(f.costPrice);
  async function save(e) {
    e.preventDefault();
    const body = { ...f, categoryId: f.categoryId || null };
    if (!isNew) delete body.openingStock;
    const r = await run(() => (isNew ? post('/items', body) : put('/items/' + id, body)), isNew ? 'Item added' : 'Saved');
    if (r) nav(isNew ? '/items/' + r.id : -1, { replace: isNew });
  }
  async function addCategory() {
    if (!newCat || !newCat.trim()) return;
    try { const c = await post('/categories', { name: newCat.trim() }); await cats.reload(); setF({ ...f, categoryId: c.id }); setNewCat(null); } catch (e) { toast(e, 'err'); }
  }
  if (!isNew && !existing.data) return <Layout><TopBar title="Edit item" back /><div className="page"><ErrorBox error={existing.error} />{existing.loading && <Spinner />}</div></Layout>;
  return (
    <Layout>
      <TopBar title={isNew ? 'Add Item' : 'Edit Item'} back />
      <form className="page narrow" onSubmit={save}>
        <div className="card pad">
          <Input label="Item name *" value={f.name} onChange={set('name')} required maxLength={150} autoFocus={isNew} placeholder="e.g. 1 Rupee coin 1947" />
          <div className="row2">
            <Input label="Item code" value={f.code} onChange={set('code')} maxLength={40} placeholder={isNew ? 'Auto' : ''} />
            <Select label="Unit" value={f.unit} onChange={set('unit')} options={['pcs', 'kg', 'g', 'litre', 'ml', 'box', 'pack', 'dozen', 'set', 'metre', 'pair', 'bag', 'note', 'coin'].concat(f.unit && !['pcs', 'kg', 'g', 'litre', 'ml', 'box', 'pack', 'dozen', 'set', 'metre', 'pair', 'bag', 'note', 'coin'].includes(f.unit) ? [f.unit] : [])} />
          </div>
          <div className="flex gap" style={{ alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}><Select label="Category" value={f.categoryId} onChange={(e) => (e.target.value === '__new' ? setNewCat('') : setF({ ...f, categoryId: e.target.value }))}
              options={[{ value: '', label: '— None —' }, ...(cats.data || []).map((c) => ({ value: c.id, label: c.name })), { value: '__new', label: '+ New category…' }]} /></div>
          </div>
          {newCat !== null && (
            <div className="flex gap mb"><input className="input" autoFocus placeholder="New category name" value={newCat} onChange={(e) => setNewCat(e.target.value)} /><button type="button" className="btn" onClick={addCategory}>Add</button></div>
          )}
          <div className="row2">
            <Input label="Purchase (cost) price" type="number" inputMode="decimal" step="0.01" min="0" value={f.costPrice} onChange={set('costPrice')} />
            <Input label="Sale price" type="number" inputMode="decimal" step="0.01" min="0" value={f.salePrice} onChange={set('salePrice')} hint={f.salePrice && f.costPrice ? `Margin ${money(margin)}` : ''} />
          </div>
          <div className="row2">
            {isNew ? <Input label="Opening stock" type="number" inputMode="decimal" step="any" min="0" value={f.openingStock} onChange={set('openingStock')} hint="Stock you already have" /> : <div className="field"><label>Stock</label><div className="muted-box">{qty(existing.data.stock)} {existing.data.unit} — change it with “Adjust stock”, a purchase or a sale.</div></div>}
            <Input label="Low-stock alert at" type="number" inputMode="decimal" step="any" min="0" value={f.minStock} onChange={set('minStock')} />
          </div>
          <Input label="Location / rack" value={f.location} onChange={set('location')} maxLength={120} />
          <Input label="Description" as="textarea" value={f.description} onChange={set('description')} maxLength={2000} hint="Shown on public links" />
          <Input label="Private notes" as="textarea" value={f.notes} onChange={set('notes')} maxLength={2000} />
        </div>
        {isNew && <div className="muted-box mt small">You can add photos after saving.</div>}
        <div className="sticky-bar">
          <button type="button" className="btn secondary" onClick={() => nav(-1)}>Cancel</button>
          <Btn className="spacer" busy={busy} type="submit" style={{ flex: 1 }}>{isNew ? 'Save item' : 'Save changes'}</Btn>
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
  const i = it.data;
  async function remove() {
    if (!await confirm({ title: 'Delete item?', message: i.name, ok: 'Delete', danger: true })) return;
    try { await del('/items/' + id); }
    catch (e) {
      if (e.code !== 'CONFLICT' || !await confirm({ title: 'Item is used in bills', message: e.message, ok: 'Delete anyway', danger: true })) { if (e.code !== 'CONFLICT') toast(e, 'err'); return; }
      try { await del('/items/' + id, { force: true }); } catch (e2) { toast(e2, 'err'); return; }
    }
    toast('Deleted', 'ok'); nav('/items', { replace: true });
  }
  const shareText = i ? `*${i.name}*${i.description ? '\n' + i.description : ''}\nPrice: ${money(i.sale_price)}${biz?.name ? '\n— ' + biz.name : ''}` : '';
  return (
    <Layout>
      <TopBar title={i ? i.name : 'Item'} back="/items" right={i && can('staff') && <TbBtn icon={Pencil} label="Edit" onClick={() => nav(`/items/${id}/edit`)} />} />
      <div className="page narrow">
        <ErrorBox error={it.error} onRetry={it.reload} />
        {!i ? <Spinner /> : (
          <>
            <div className="card pad">
              <FileGallery files={i.files.filter((f) => f.kind === 'photo' || f.mime.startsWith('image/'))} ownerType="item" ownerId={i.id} kind="photo" onChange={it.reload} canEdit={can('staff')} />
              <h2 className="mt" style={{ fontSize: 20 }}>{i.name}</h2>
              <div className="small t-muted">{i.code}{i.category ? ' · ' + i.category : ''}{i.location ? ' · ' + i.location : ''}</div>
              {i.description && <p className="small" style={{ whiteSpace: 'pre-line' }}>{i.description}</p>}
              <div className="grid three mt">
                <div className={'stat ' + (i.stock <= 0 ? 'red' : i.min_stock > 0 && i.stock <= i.min_stock ? 'orange' : 'blue')} style={{ display: 'block', cursor: 'default' }}><div className="lbl">Stock</div><div className="val">{qty(i.stock)} <span className="small">{i.unit}</span></div></div>
                <div className="stat green" style={{ display: 'block', cursor: 'default' }}><div className="lbl">Sale price</div><div className="val">{money(i.sale_price)}</div></div>
                <div className="stat purple" style={{ display: 'block', cursor: 'default' }}><div className="lbl">Cost price</div><div className="val">{money(i.cost_price)}</div></div>
              </div>
              <div className="small t-muted mt">Stock value {money(i.stock * i.cost_price)}{i.min_stock > 0 ? ` · Alert at ${qty(i.min_stock)}` : ''}</div>
            </div>
            {can('staff') && (
              <div className="grid three mt">
                <button className="qa" onClick={() => nav(`/bills/new?type=sale&item=${i.id}`)}><div className="icon-circle c-green"><Tag size={20} /></div>Sell</button>
                <button className="qa" onClick={() => nav(`/bills/new?type=purchase&item=${i.id}`)}><div className="icon-circle c-orange"><ShoppingCart size={20} /></div>Purchase</button>
                <button className="qa" onClick={() => setAdjust({ dir: 1, qty: '', reason: '' })}><div className="icon-circle c-blue"><PackagePlus size={20} /></div>Adjust stock</button>
                <button className="qa" onClick={() => share({ text: shareText, target: 'whatsapp' })}><div className="icon-circle c-green"><Share2 size={20} /></div>WhatsApp</button>
                <button className="qa" onClick={() => setLink(true)}><div className="icon-circle c-purple"><Link2 size={20} /></div>Public link</button>
                <button className="qa" onClick={() => nav(`/reminders?new=1&item=${i.id}&title=${encodeURIComponent('Re-order ' + i.name)}`)}><div className="icon-circle c-red"><AlarmClock size={20} /></div>Reminder</button>
              </div>
            )}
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
