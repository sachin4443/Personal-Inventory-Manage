import React, { useRef, useState } from 'react';
import { BookOpen, Plus, Check, Archive, Pencil, Trash2, Camera, GraduationCap } from 'lucide-react';
import { get, post, put, del, fileUrl } from '../api';
import { useApp } from '../store';
import { Layout, TopBar, uploadFile } from '../components';
import { Spinner, ErrorBox, Empty, useLoad, useToast, Btn, useAction, Sheet, Field, Seg } from '../ui';
import { dateTime } from '../format';

export const KIND = { note_type: 'Banknote type', coin_type: 'Coin type', signatory: 'Signatory', printer: 'Printer / mint' };
const DETAIL = { issuer: 'Issuer', governor: 'Governor (signature)', signatory_title: 'Signatory title', printer: 'Printer', prefix: 'Prefix', ruler: 'Ruler', mint_mark: 'Mint mark', metal: 'Metal', variety: 'Variety', region: 'Region', item_type: 'Type' };
const STATUS = { draft: 'Draft – not used yet', approved: 'Approved', retired: 'Retired', empty: 'Not written' };
const LICENCE_HELP = 'Start with “Own work”, “Licensed …” (name the licence) or “Public domain”. Never copy text or photos from other websites.';

/** Reference library and grading guide (Phase 1 step 8). */
export default function Library() {
  const [tab, setTab] = useState('ref');
  return (
    <Layout>
      <TopBar title="Reference library" back="/items" />
      <div className="page narrow">
        <Seg value={tab} onChange={setTab} options={[{ value: 'ref', label: 'Reference entries' }, { value: 'grade', label: 'Grading guide' }]} />
        <div className="mt">{tab === 'ref' ? <RefList /> : <Grading />}</div>
      </div>
    </Layout>
  );
}

function RefList() {
  const { can } = useApp();
  const toast = useToast();
  const [q, setQ] = useState(''); const [kind, setKind] = useState('');
  const list = useLoad(() => get(`/items/ref/entries?q=${encodeURIComponent(q)}&kind=${kind}`), [q, kind]);
  const [edit, setEdit] = useState(null);
  const [busy, act] = useAction();
  const action = async (e, a) => { const r = await act(() => post(`/items/ref/entries/${e.id}/${a}`, {})); if (r) { toast(a === 'approve' ? 'Approved – the AI can use it now.' : 'Saved.', 'ok'); list.reload(); } };
  const remove = async (e) => { const r = await act(() => del(`/items/ref/entries/${e.id}`)); if (r) list.reload(); };
  return (
    <>
      <p className="small t-muted">Facts you trust (note and coin types, signatories with their years, printers and mints), each with its source. The AI marks a suggestion “matched” only when it took it from an approved entry here.</p>
      <div className="ref-tools">
        <input className="input" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search reference entries" />
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind"><option value="">All kinds</option>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {can('staff') && <button type="button" className="btn" onClick={() => setEdit({})}><Plus size={16} />Add</button>}
      </div>
      <ErrorBox error={list.error} onRetry={list.reload} />
      {!list.data ? <Spinner /> : !list.data.length ? <Empty icon={BookOpen} title="No entries yet" text="Add the types and signatories you know well, with the book or record they come from." /> : (
        <div className="list mt">
          {list.data.map((e) => (
            <div key={e.id} className={'card pad ref-e ' + e.status}>
              <div className="aiv-head"><b>{e.title}</b><span className="pill small">{KIND[e.kind]}</span><span className={'pill small ' + (e.status === 'approved' ? 't-green' : '')}>{STATUS[e.status]}</span></div>
              <div className="small">{[e.country, e.denomination, e.year_from && `${e.year_from}${e.year_to ? '–' + e.year_to : ''}`].filter(Boolean).join(' · ')}</div>
              {Object.keys(e.details || {}).length > 0 && <div className="small">{Object.entries(e.details).map(([k, x]) => `${DETAIL[k] || k}: ${x}`).join(' · ')}</div>}
              <div className="small t-muted">Source: {e.source || '—'} · Licence: {e.licence || '—'}{e.approved_by_name ? ` · approved by ${e.approved_by_name} ${dateTime(e.approved_at)}` : ''}</div>
              <div className="aiv-btns mt">
                {can('staff') && <button type="button" className="btn secondary" onClick={() => setEdit(e)}><Pencil size={16} />Edit</button>}
                {can('manager') && e.status !== 'approved' && <Btn busy={busy} onClick={() => action(e, 'approve')}><Check size={16} />Approve</Btn>}
                {can('manager') && e.status === 'approved' && <button type="button" className="btn secondary" disabled={busy} onClick={() => action(e, 'retire')}><Archive size={16} />Retire</button>}
                {can('manager') && e.status !== 'approved' && <button type="button" className="btn ghost" disabled={busy} onClick={() => remove(e)} aria-label={'Delete ' + e.title}><Trash2 size={16} /></button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {edit && <RefForm entry={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} />}
    </>
  );
}

function RefForm({ entry, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ kind: entry.kind || 'note_type', title: entry.title || '', country: entry.country || '', denomination: entry.denomination || '',
    yearFrom: entry.year_from || '', yearTo: entry.year_to || '', details: { ...(entry.details || {}) }, source: entry.source || '', licence: entry.licence || '', notes: entry.notes || '' });
  const [busy, act] = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => { const r = await act(() => (entry.id ? put(`/items/ref/entries/${entry.id}`, f) : post('/items/ref/entries', f))); if (r) { toast(entry.status === 'approved' ? 'Saved as a draft – approve it again.' : 'Saved as a draft.', 'ok'); onSaved(); } };
  return (
    <Sheet title={entry.id ? 'Edit reference entry' : 'New reference entry'} onClose={onClose} footer={<><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><Btn busy={busy} onClick={save}>Save</Btn></>}>
      <Field label="Kind" htmlFor="rk"><select id="rk" className="input" value={f.kind} onChange={set('kind')}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="Title" htmlFor="rt"><input id="rt" className="input" value={f.title} onChange={set('title')} placeholder="10 Rupees, Lion Capital, Malhotra signature" /></Field>
      <div className="grid two">
        <Field label="Country" htmlFor="rc"><input id="rc" className="input" value={f.country} onChange={set('country')} /></Field>
        <Field label="Denomination" htmlFor="rd"><input id="rd" className="input" value={f.denomination} onChange={set('denomination')} /></Field>
        <Field label="From year" htmlFor="ry1"><input id="ry1" className="input" inputMode="numeric" value={f.yearFrom} onChange={set('yearFrom')} /></Field>
        <Field label="To year" htmlFor="ry2"><input id="ry2" className="input" inputMode="numeric" value={f.yearTo} onChange={set('yearTo')} /></Field>
      </div>
      <details className="more-details" open={Object.keys(f.details).length > 0}><summary>What this entry confirms</summary>
        <div className="grid two">{Object.entries(DETAIL).map(([k, l]) => (
          <Field key={k} label={l} htmlFor={'rx' + k}><input id={'rx' + k} className="input" value={f.details[k] || ''} onChange={(e) => setF({ ...f, details: { ...f.details, [k]: e.target.value } })} /></Field>
        ))}</div>
      </details>
      <Field label="Source" htmlFor="rs" hint="Book and page, catalogue number, or “own records”."><input id="rs" className="input" value={f.source} onChange={set('source')} /></Field>
      <Field label="Licence" htmlFor="rl" hint={LICENCE_HELP}><input id="rl" className="input" value={f.licence} onChange={set('licence')} placeholder="Own work" /></Field>
      <Field label="Notes" htmlFor="rn"><textarea id="rn" className="input" rows={2} value={f.notes} onChange={set('notes')} /></Field>
    </Sheet>
  );
}

function Grading() {
  const { can } = useApp();
  const toast = useToast();
  const [type, setType] = useState('banknote');
  const list = useLoad(() => get('/items/ref/grading'), []);
  const [edit, setEdit] = useState(null);
  const [busy, act] = useAction();
  const fileRef = useRef(null); const [photoFor, setPhotoFor] = useState(null);
  const approve = async (g) => { const r = await act(() => post(`/items/ref/grading/${g.id}/approve`, {})); if (r) { toast('Approved – shown to staff now.', 'ok'); list.reload(); } };
  const addPhoto = async (files) => {
    const g = photoFor; if (!g || !files.length) return;
    try { for (const file of files) await uploadFile({ file, ownerType: 'grade_guide', ownerId: g.id, kind: 'photo' }); toast('Photo added – approve the grade again.', 'ok'); list.reload(); } catch (e) { toast(e, 'err'); }
  };
  return (
    <>
      <p className="small t-muted">What each grade looks like, in your words, with photos of your own stock (or licensed photos). Only approved grades are shown on the review screen.</p>
      <Seg value={type} onChange={setType} options={[{ value: 'banknote', label: 'Banknotes' }, { value: 'coin', label: 'Coins' }]} />
      <ErrorBox error={list.error} onRetry={list.reload} />
      {!list.data ? <Spinner /> : (
        <div className="list mt">
          {list.data.filter((g) => g.item_type === type).map((g) => (
            <div key={g.grade} className={'card pad ref-e ' + g.status}>
              <div className="aiv-head"><b>{g.grade}</b><span className={'pill small ' + (g.status === 'approved' ? 't-green' : '')}>{STATUS[g.status]}</span></div>
              {g.description && <p className="small">{g.description}</p>}
              {g.photos.length > 0 && <div className="grade-photos">{g.photos.map((p) => <a key={p.id} href={fileUrl(p.id)} target="_blank" rel="noreferrer"><img src={fileUrl(p.id, true)} alt={`${g.grade} example`} loading="lazy" /></a>)}</div>}
              {(g.source || g.licence) && <div className="small t-muted">Source: {g.source || '—'} · Licence: {g.licence || '—'}</div>}
              <div className="aiv-btns mt">
                {can('staff') && <button type="button" className="btn secondary" onClick={() => setEdit(g)}><Pencil size={16} />{g.id ? 'Edit' : 'Write'}</button>}
                {can('staff') && g.id && <button type="button" className="btn secondary" onClick={() => { setPhotoFor(g); fileRef.current.click(); }}><Camera size={16} />Add photo</button>}
                {can('manager') && g.id && g.status === 'draft' && <Btn busy={busy} onClick={() => approve(g)}><Check size={16} />Approve</Btn>}
              </div>
            </div>
          ))}
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addPhoto([...e.target.files]); e.target.value = ''; }} />
      {edit && <GradeForm g={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} />}
    </>
  );
}

function GradeForm({ g, onClose, onSaved }) {
  const [f, setF] = useState({ description: g.description || '', source: g.source || '', licence: g.licence || '' });
  const [busy, act] = useAction();
  const save = async () => { const r = await act(() => put(`/items/ref/grading/${g.item_type}/${encodeURIComponent(g.grade)}`, f)); if (r) onSaved(); };
  return (
    <Sheet title={`${g.item_type === 'coin' ? 'Coin' : 'Banknote'} grade ${g.grade}`} onClose={onClose} footer={<><button type="button" className="btn secondary" onClick={onClose}>Cancel</button><Btn busy={busy} onClick={save}>Save as draft</Btn></>}>
      <Field label="What this grade looks like" htmlFor="gd"><textarea id="gd" className="input" rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <Field label="Where the photos come from" htmlFor="gs" hint="For example: our own stock, photographed by us."><input id="gs" className="input" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} /></Field>
      <Field label="Licence" htmlFor="gl" hint={LICENCE_HELP}><input id="gl" className="input" value={f.licence} onChange={(e) => setF({ ...f, licence: e.target.value })} placeholder="Own work" /></Field>
    </Sheet>
  );
}

/** The approved guide for one grade, on the review screen. */
export function GradeHint({ grading, grade }) {
  const g = (grading || []).find((x) => x.grade === grade);
  if (!g) return null;
  return (
    <details className="more-details grade-hint"><summary><GraduationCap size={14} /> Grading guide: {grade}</summary>
      <p className="small">{g.description}</p>
      {g.photos.length > 0 && <div className="grade-photos">{g.photos.map((id) => <img key={id} src={fileUrl(id, true)} alt={`${grade} example`} loading="lazy" />)}</div>}
    </details>
  );
}
