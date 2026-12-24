import React, { useState } from 'react';
import { Truck, MapPin, Plus, Pencil, Trash2, EyeOff, Eye, Wand2, Undo2, ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { get, post, put, del } from '../api';
import { useApp } from '../store';
import { Layout, TopBar } from '../components';
import { Spinner, ErrorBox, Empty, useLoad, useToast, useConfirm, Btn, Sheet, Input, Select, useAction } from '../ui';
import { dateTime } from '../format';

export const PLACE_KINDS = { branch: 'Branch / shop', vault: 'Vault / locker', shelf: 'Shelf / rack', box: 'Box / tray', album: 'Album / folder', page: 'Page', drawer: 'Drawer', consignment: 'With a consignor', other: 'Other' };

/** Loads the list of places once per screen. */
export function usePlaces() { return useLoad(() => get('/items/places'), []); }

/** A select of places by full path ("Vault A › Album 3"). */
export function PlaceSelect({ value, onChange, places, label = 'Place', none = 'No place yet' }) {
  const list = (places || []).filter((p) => p.active || String(p.id) === String(value));
  return <Select label={label} value={value || ''} onChange={(e) => onChange(e.target.value)} options={[{ value: '', label: none }, ...list.map((p) => ({ value: String(p.id), label: p.path }))]} />;
}

/** Items → Places (Phase 2 step 1). */
export default function Places() {
  const { can } = useApp();
  const nav = useNavigate();
  const toast = useToast(); const confirm = useConfirm();
  const list = usePlaces();
  const [edit, setEdit] = useState(null);
  const [fromText, setFromText] = useState(false);
  const [busy, act] = useAction();
  const manager = can('manager');
  async function hide(p) {
    const r = await act(() => put(`/items/places/${p.id}`, { name: p.name, kind: p.kind, parentId: p.parent_id, notes: p.notes, active: !p.active }));
    if (r) list.reload();
  }
  async function remove(p) {
    if (!await confirm({ title: `Delete “${p.path}”?`, message: 'Only an empty place can be deleted.', ok: 'Delete', danger: true })) return;
    const r = await act(() => del(`/items/places/${p.id}`)); if (r) { toast('Deleted', 'ok'); list.reload(); }
  }
  return (
    <Layout>
      <TopBar title="Places" back="/items" right={<button className="btn secondary" style={{ minHeight: 40 }} onClick={() => nav('/items/transfers')}><Truck size={16} />Transfers</button>} />
      <div className="page narrow">
        <p className="small t-muted">Where each piece is kept: a vault, a shelf, an album and its page, or with a consignor. Put places inside each other, e.g. Vault A › Album 3 › Page 12. Stock-takes are done per place.</p>
        {manager && (
          <div className="flex gap wrap mb">
            <Btn className="primary" onClick={() => setEdit({ name: '', kind: '', parentId: '', notes: '' })}><Plus size={16} />New place</Btn>
            {can('owner') && <Btn onClick={() => setFromText(true)}><Wand2 size={16} />Make places from typed locations</Btn>}
          </div>
        )}
        {list.loading ? <Spinner /> : list.error ? <ErrorBox error={list.error} onRetry={list.reload} /> : !list.data.length ? (
          <Empty icon={MapPin} title="No places yet" text="Add your vaults, shelves, albums and boxes." />
        ) : (
          <div className="card list">
            {list.data.map((p) => (
              <div key={p.id} className={'row place-row' + (p.active ? '' : ' muted')} style={{ paddingLeft: 12 + 18 * (p.path.split(' › ').length - 1) }}>
                <MapPin size={16} className="t-muted" />
                <button type="button" className="grow link-row" onClick={() => nav(`/items?place=${p.id}`)} title="Show its products">
                  <div className="title">{p.name}{!p.active && <span className="small t-muted"> · hidden</span>}</div>
                  <div className="sub">{PLACE_KINDS[p.kind] || p.kind} · {p.in_stock} in stock{p.items !== p.in_stock ? ` · ${p.items} products` : ''}</div>
                </button>
                {manager && <>
                  <button type="button" className="icon-btn" aria-label={`Edit ${p.name}`} onClick={() => setEdit({ id: p.id, name: p.name, kind: p.kind, parentId: p.parent_id ? String(p.parent_id) : '', notes: p.notes })}><Pencil size={16} /></button>
                  <button type="button" className="icon-btn" aria-label={p.active ? `Hide ${p.name}` : `Show ${p.name}`} disabled={busy} onClick={() => hide(p)}>{p.active ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                  {!p.items && !p.children && <button type="button" className="icon-btn" aria-label={`Delete ${p.name}`} disabled={busy} onClick={() => remove(p)}><Trash2 size={16} /></button>}
                </>}
              </div>
            ))}
          </div>
        )}
      </div>
      {edit && <PlaceSheet edit={edit} places={list.data || []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} />}
      {fromText && <FromTextSheet onClose={() => setFromText(false)} onDone={() => list.reload()} />}
    </Layout>
  );
}

function PlaceSheet({ edit, places, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(edit);
  const [busy, act] = useAction();
  const inside = (places || []).filter((p) => p.id !== edit.id && !(edit.id && p.path.startsWith(places.find((x) => x.id === edit.id)?.path + ' › ')));
  async function save(e) {
    e.preventDefault();
    const body = { name: f.name, kind: f.kind || undefined, parentId: f.parentId || null, notes: f.notes };
    const r = await act(() => (edit.id ? put(`/items/places/${edit.id}`, body) : post('/items/places', body)));
    if (r) { toast('Saved', 'ok'); onSaved(); }
  }
  return (
    <Sheet title={edit.id ? 'Edit place' : 'New place'} onClose={onClose} footer={<Btn className="primary block" disabled={busy || !f.name.trim()} onClick={save}>Save</Btn>}>
      <form onSubmit={save}>
        <Input label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} placeholder="e.g. Album 3" autoFocus />
        <PlaceSelect label="Inside" none="— top level —" value={f.parentId} onChange={(x) => setF({ ...f, parentId: x })} places={inside} />
        <Select label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} options={[{ value: '', label: 'From the name' }, ...Object.entries(PLACE_KINDS).map(([value, label]) => ({ value, label }))]} />
        <Input label="Notes (optional)" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={300} />
      </form>
    </Sheet>
  );
}

/** One-time step: the free-text "Location" of products → places. Preview first, then run, and it can be undone. */
function FromTextSheet({ onClose, onDone }) {
  const toast = useToast();
  const pv = useLoad(() => get('/items/places/from-text'), []);
  const runs = useLoad(() => get('/items/places/from-text/runs'), []);
  const [busy, act] = useAction();
  async function run() {
    const r = await act(() => post('/items/places/from-text', { hash: pv.data.hash }));
    if (r) { toast(`${r.products} product(s) got a place · ${r.newPlaces} new place(s)`, 'ok'); pv.reload(); runs.reload(); onDone(); }
  }
  async function undo(id) {
    const r = await act(() => post(`/items/places/from-text/${id}/undo`, {}));
    if (r) { toast(`Undone: ${r.restored} product(s)${r.moved ? ` · ${r.moved} moved since, left as they are` : ''}`, 'ok'); pv.reload(); runs.reload(); onDone(); }
  }
  const d = pv.data;
  return (
    <Sheet title="Places from typed locations" onClose={onClose} wide footer={d && d.lines.length ? <Btn className="primary block" disabled={busy} onClick={run}>Make {d.newPlaces.length} place(s), give {d.products} product(s) a place</Btn> : null}>
      <p className="small t-muted">Products without a place whose “Location” box has text, e.g. “Album 3, Page 2”, get the place Album 3 › Page 2. Commas, “&gt;” and “/” separate the levels. The typed text stays as it is. Nothing changes until you press the button, and you can undo it.</p>
      {pv.loading ? <Spinner /> : pv.error ? <ErrorBox error={pv.error} onRetry={pv.reload} /> : !d.lines.length ? <Empty icon={MapPin} title="Nothing to do" text="Every product with a typed location already has a place." /> : (
        <div className="card list">
          {d.lines.map((l) => (
            <div key={l.path} className="row">
              <div className="grow">
                <div className="title">{l.texts.join(' · ')} <ArrowRight size={14} /> {l.path}{l.isNew && <span className="chip small on" style={{ marginLeft: 6 }}>new</span>}</div>
                <div className="sub">{l.count} product(s)</div>
              </div>
            </div>
          ))}
        </div>
      )}
      {runs.data && runs.data.length > 0 && (
        <>
          <h3 className="mt">Earlier runs</h3>
          <div className="card list">
            {runs.data.map((r) => (
              <div key={r.id} className="row">
                <div className="grow"><div className="title">{dateTime(r.created_at)} · {r.products} product(s), {r.places} new place(s)</div><div className="sub">{r.by_name}{r.undone_at ? ` · undone ${dateTime(r.undone_at)}` : ''}</div></div>
                {!r.undone_at && <Btn disabled={busy} onClick={() => undo(r.id)}><Undo2 size={16} />Undo</Btn>}
              </div>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}
