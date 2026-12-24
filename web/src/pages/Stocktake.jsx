import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ClipboardCheck, Plus, ScanLine, CheckCircle2, AlertTriangle, HelpCircle, PackageX, MapPin, ArrowRight, Hash } from 'lucide-react';
import { get, post, getBlob } from '../api';
import { Layout, TopBar, TbBtn, PdfSheet } from '../components';
import { Spinner, ErrorBox, Empty, useLoad, useToast, useConfirm, Btn, Sheet, Input, useAction } from '../ui';
import { dateTime } from '../format';
import { usePlaces, PlaceSelect } from './Places';
import { useApp } from '../store';
import { canQr, qrStocktake, saveFile } from '../native';
import { Camera, FileText, FileSpreadsheet } from 'lucide-react';

const STATUS = { open: 'Scanning', finished: 'To resolve', closed: 'Closed', cancelled: 'Cancelled' };
const KIND = {
  missing: { label: 'Missing', text: 'Expected here but not scanned', icon: PackageX, cls: 'c-red' },
  count: { label: 'Wrong count', text: 'Counted a different number', icon: Hash, cls: 'c-orange' },
  unexpected: { label: 'Not expected here', text: 'Recorded in another place', icon: MapPin, cls: 'c-orange' },
  sold: { label: 'Sold but here', text: 'Recorded as sold or out of stock', icon: AlertTriangle, cls: 'c-purple' },
  unknown: { label: 'Unknown label', text: 'No product of yours has this code', icon: HelpCircle, cls: 'c-blue' }
};
const ACTION = {
  missing: 'Mark missing (take out of stock)',
  corrected: 'Correct the stock to the count',
  moved: 'Move it to this place',
  found: 'Put back in stock (here)',
  note: 'Look into it (note only)'
};
const RESULT_CLS = { ok: 'ok', count: 'ok', again: 'warn', unexpected: 'warn', sold: 'warn', unknown: 'err' };

/** Items → Stock-take: the list and "New stock-take". */
export default function Stocktakes() {
  const nav = useNavigate();
  const list = useLoad(() => get('/items/stocktakes'), []);
  const [start, setStart] = useState(false);
  return (
    <Layout>
      <TopBar title="Stock-take" back="/items" />
      <div className="page narrow">
        <p className="small t-muted">Check that what is on the shelf matches the app. Choose a place, scan every label there (a USB or Bluetooth scanner, or type the product ID), then Finish to see what does not match. Nothing changes in your stock until the owner or a manager decides each line.</p>
        <Btn className="primary mb" onClick={() => setStart(true)}><Plus size={16} />New stock-take</Btn>
        {list.loading ? <Spinner /> : list.error ? <ErrorBox error={list.error} onRetry={list.reload} /> : !list.data.length ? (
          <Empty icon={ClipboardCheck} title="No stock-takes yet" text="Print QR labels first (Items → ⋯ → Print QR labels), then start one here." />
        ) : (
          <div className="card list">
            {list.data.map((s) => (
              <button key={s.id} type="button" className="row" onClick={() => nav(`/items/stocktake/${s.id}`)}>
                <div className={'icon-circle ' + (s.status === 'finished' ? 'c-orange' : s.status === 'open' ? 'c-blue' : 'c-green')}><ClipboardCheck size={18} /></div>
                <div className="grow">
                  <div className="title">#{s.number} · {s.place_path || 'Everything'}</div>
                  <div className="sub">{STATUS[s.status]} · {s.expected} expected{s.lines ? ` · ${s.open_lines ? `${s.open_lines} of ${s.lines} to resolve` : `${s.lines} lines resolved`}` : ''} · {dateTime(s.started_at)} · {s.started_by_name}</div>
                </div>
                <ArrowRight size={16} className="t-muted" />
              </button>
            ))}
          </div>
        )}
      </div>
      {start && <StartSheet onClose={() => setStart(false)} onDone={(s) => nav(`/items/stocktake/${s.id}`)} />}
    </Layout>
  );
}

function StartSheet({ onClose, onDone }) {
  const places = usePlaces();
  const [placeId, setPlaceId] = useState('');
  const [note, setNote] = useState('');
  const [busy, act] = useAction();
  async function go() { const s = await act(() => post('/items/stocktakes', { placeId: placeId || null, note })); if (s) onDone(s); }
  return (
    <Sheet title="New stock-take" onClose={onClose} footer={<Btn className="primary block" busy={busy} onClick={go}><ScanLine size={16} />Start scanning</Btn>}>
      {places.loading ? <Spinner /> : <PlaceSelect value={placeId} onChange={setPlaceId} places={places.data} label="Place to check" none="Everything (all places)" />}
      <p className="small t-muted">Places inside it are included. The app now notes what should be there; products added later are not expected.</p>
      <Input label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. year-end count" />
    </Sheet>
  );
}

/** One stock-take: scanning while open, then the mismatch report. */
export function StocktakePage() {
  const { id } = useParams();
  const st = useLoad(() => get(`/items/stocktakes/${id}`), [id]);
  const [pdf, setPdf] = useState(false);
  const toast = useToast();
  if (st.loading && !st.data) return <Layout><TopBar title="Stock-take" back="/items/stocktake" /><Spinner /></Layout>;
  if (st.error) return <Layout><TopBar title="Stock-take" back="/items/stocktake" /><div className="page narrow"><ErrorBox error={st.error} onRetry={st.reload} /></div></Layout>;
  const s = st.data;
  return (
    <Layout>
      <TopBar title={`Stock-take #${s.number}`} back="/items/stocktake" right={<>
        <TbBtn icon={FileText} label="Report PDF" onClick={() => setPdf(true)} />
        <TbBtn icon={FileSpreadsheet} label="Report CSV" onClick={async () => { try { const f = await getBlob(`/items/stocktakes/${s.id}/report.csv`); await saveFile(f.blob, f.name); } catch (e) { toast(e, 'err'); } }} />
      </>} />
      {pdf && <PdfSheet title={`Stock-take #${s.number} report`} text={`Stock-take #${s.number} report`} onClose={() => setPdf(false)} loader={() => getBlob(`/items/stocktakes/${s.id}/report.pdf`)} />}
      <div className="page narrow">
        <div className="small t-muted mb">{s.place_path || 'Everything'} · {STATUS[s.status]} · started {dateTime(s.started_at)} by {s.started_by_name}{s.note ? ` · ${s.note}` : ''}</div>
        {s.status === 'open' ? <Scanning s={s} reload={st.reload} /> : <Report s={s} reload={st.reload} />}
      </div>
    </Layout>
  );
}

function Totals({ t }) {
  return (
    <div className="grid three st-totals" aria-live="polite">
      <div className="card pad center"><div className="big">{t.expected}</div><div className="small t-muted">expected</div></div>
      <div className="card pad center"><div className="big t-green">{t.found}</div><div className="small t-muted">found</div></div>
      <div className="card pad center"><div className={'big' + (t.extra ? ' t-orange' : '')}>{t.extra}</div><div className="small t-muted">extra</div></div>
    </div>
  );
}

function Scanning({ s, reload }) {
  const toast = useToast(); const confirm = useConfirm();
  const [raw, setRaw] = useState('');
  const [last, setLast] = useState(null);
  const [totals, setTotals] = useState(s.totals);
  const [count, setCount] = useState(null); // { item, value }
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState(() => new Set(s.expected.filter((e) => e.found).map((e) => Number(e.item_id))));
  const [done, act] = useAction();
  const box = useRef(null);
  const queue = useRef(Promise.resolve());
  const { me } = useApp();
  const [cam, setCam] = useState(null); // what the phone camera screen reported when it closed
  useEffect(() => { box.current?.focus(); }, []);
  // scans are sent one after another, so a fast scanner never loses one
  function send(body) {
    queue.current = queue.current.then(async () => {
      setBusy(true);
      try {
        const r = await post(`/items/stocktakes/${s.id}/scan`, body);
        setLast(r); setTotals(r.totals);
        if (r.item && ['ok', 'again', 'count'].includes(r.result)) setFound((f) => new Set(f).add(Number(r.item.id)));
        if (r.needsCount) setCount({ item: r.item, value: '' });
        try { navigator.vibrate?.(r.result === 'ok' || r.result === 'count' ? 40 : [80, 60, 80]); } catch { /* not supported */ }
      } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
    });
    return queue.current;
  }
  function submit(e) {
    e.preventDefault();
    const v = raw.trim(); if (!v) return;
    setRaw(''); send({ raw: v, clientKey: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` });
    box.current?.focus();
  }
  async function saveCount(e) {
    e.preventDefault();
    if (count.value === '' || Number(count.value) < 0) return;
    await send({ raw: count.item.code, counted: Number(count.value) });
    setCount(null); box.current?.focus();
  }
  async function finish() {
    const left = totals.expected - totals.found;
    if (!await confirm({ title: 'Finish this stock-take?', message: left ? `${left} expected piece${left === 1 ? ' was' : 's were'} not scanned. They will be listed as missing – nothing changes until you decide each line.` : 'Everything expected was scanned.', ok: 'Finish' })) return;
    await queue.current;
    const r = await act(() => post(`/items/stocktakes/${s.id}/finish`, {}));
    if (r) { toast(r.status === 'closed' ? 'Everything matches' : `${r.lines} line${r.lines === 1 ? '' : 's'} to resolve`, 'ok'); reload(); }
  }
  async function cancel() {
    if (!await confirm({ title: 'Cancel this stock-take?', message: 'Its scans are kept, but no report is made.', ok: 'Cancel stock-take', danger: true })) return;
    if (await act(() => post(`/items/stocktakes/${s.id}/cancel`, {}))) reload();
  }
  const notFound = s.expected.filter((e) => !found.has(Number(e.item_id)));
  return (
    <>
      <Totals t={totals} />
      {canQr() && (
        <div className="card pad mt">
          <Btn className="primary block" onClick={async () => { const r = await qrStocktake(me?.business?.id, s.id, `#${s.number} · ${s.place_path || 'Everything'}`); setCam(r); reload(); }}><Camera size={16} />Scan with the phone camera</Btn>
          <p className="small t-muted">Works without signal: scans are kept on the phone and sent when it is online.</p>
          {cam && <div className="small" role="status">{cam.scanned} scanned with the camera{cam.waiting ? ` · ${cam.waiting} waiting to send (no signal)` : ''}{cam.conflicts ? ` · ${cam.conflicts} refused by the server` : ''}</div>}
        </div>
      )}
      <form className="card pad mt st-scan" onSubmit={submit}>
        <Input label="Scan a label or type a product ID" inputRef={box} value={raw} onChange={(e) => setRaw(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} icon={ScanLine}
          hint="A USB or Bluetooth scanner types here by itself. Keep this box selected while you scan." />
        <Btn className="primary block" type="submit" busy={busy}>Add</Btn>
        {last && (
          <div className={'st-last ' + RESULT_CLS[last.result]} role="status">
            {last.result === 'ok' || last.result === 'count' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
            <span>{last.message}{last.repeated ? ' (already saved)' : ''}</span>
          </div>
        )}
      </form>
      {count && (
        <form className="card pad mt" onSubmit={saveCount}>
          <div className="title">{count.item.code} · {count.item.name}</div>
          <p className="small t-muted">This is a quantity item. Count the pieces and enter the number.</p>
          <Input label="Pieces counted" type="number" inputMode="numeric" min="0" autoFocus value={count.value} onChange={(e) => setCount({ ...count, value: e.target.value })} />
          <div className="flex gap"><Btn className="primary" type="submit">Save count</Btn><Btn type="button" onClick={() => { setCount(null); box.current?.focus(); }}>Later</Btn></div>
        </form>
      )}
      <div className="flex gap mt"><Btn className="primary grow" busy={done} onClick={finish}><ClipboardCheck size={16} />Finish</Btn><Btn className="secondary" onClick={cancel}>Cancel</Btn></div>
      {!!notFound.length && (
        <details className="card pad mt">
          <summary className="title">Not scanned yet ({notFound.length})</summary>
          <div className="list mt">{notFound.slice(0, 300).map((e) => <div key={e.item_id} className="row"><div className="grow"><div className="title">{e.code} · {e.name}</div><div className="sub">{e.place || 'No place'}{e.quantity_item ? ` · ${Number(e.qty)} expected` : ''}</div></div></div>)}</div>
        </details>
      )}
      <Scans scans={s.scans} />
    </>
  );
}

function Scans({ scans }) {
  if (!scans.length) return null;
  const R = { ok: 'Found', again: 'Scanned again', unexpected: 'Not expected here', sold: 'Sold but here', unknown: 'Unknown label', count: 'Counted' };
  return (
    <details className="card pad mt">
      <summary className="title">Scans ({scans.length})</summary>
      <div className="list mt">{scans.map((x) => (
        <div key={x.id} className="row"><div className="grow"><div className="title">{x.code ? `${x.code} · ${x.name}` : x.raw}</div><div className="sub">{R[x.result]}{x.counted !== null ? ` · ${Number(x.counted)}` : ''} · {dateTime(x.scanned_at)} · {x.by_name}</div></div></div>
      ))}</div>
    </details>
  );
}

function Report({ s, reload }) {
  const [line, setLine] = useState(null);
  const open = s.lines.filter((l) => !l.resolution);
  return (
    <>
      <Totals t={s.totals} />
      {!s.lines.length ? <div className="muted-box mt"><CheckCircle2 size={16} /> Everything expected was found and nothing extra was scanned.</div> : (
        <>
          <div className="small t-muted mt">{open.length ? `${open.length} of ${s.lines.length} lines to resolve.` : 'All lines resolved.'}{!s.canResolve && open.length ? ' The owner or a manager decides each line.' : ''}</div>
          {Object.keys(KIND).map((k) => {
            const rows = s.lines.filter((l) => l.kind === k);
            if (!rows.length) return null;
            const K = KIND[k];
            return (
              <div key={k} className="card mt">
                <div className="row"><div className={'icon-circle ' + K.cls}><K.icon size={18} /></div><div className="grow"><div className="title">{K.label} ({rows.length})</div><div className="sub">{K.text}</div></div></div>
                {rows.map((l) => (
                  <div key={l.id} className="row st-line">
                    <div className="grow">
                      <div className="title">{l.code ? `${l.code} · ${l.name}` : l.raw}</div>
                      <div className="sub">
                        {k === 'count' && `Expected ${Number(l.expected)} · counted ${Number(l.found)}`}
                        {k === 'unexpected' && (l.item_place ? `Recorded in ${l.item_place}` : 'Has no place yet')}
                        {l.resolution && <span className="t-green"> {ACTION[l.resolution].split(' (')[0]}{l.resolution_note ? `: ${l.resolution_note}` : ''} · {l.resolved_by_name} · {dateTime(l.resolved_at)}</span>}
                      </div>
                    </div>
                    {!l.resolution && s.canResolve && <Btn onClick={() => setLine(l)}>Decide</Btn>}
                  </div>
                ))}
              </div>
            );
          })}
        </>
      )}
      <Scans scans={s.scans} />
      {line && <ResolveSheet s={s} line={line} onClose={() => setLine(null)} onDone={() => { setLine(null); reload(); }} />}
    </>
  );
}

function ResolveSheet({ s, line, onClose, onDone }) {
  const acts = (s.actions[line.kind] || []).filter((a) => a !== 'moved' || s.place_id);
  const [action, setAction] = useState(acts[0]);
  const [note, setNote] = useState('');
  const [busy, act] = useAction();
  async function go() { if (await act(() => post(`/items/stocktakes/${s.id}/lines/${line.id}`, { action, note }), 'Saved')) onDone(); }
  return (
    <Sheet title={line.code ? `${line.code} · ${line.name}` : line.raw} onClose={onClose} footer={<Btn className="primary block" busy={busy} disabled={action === 'note' && !note.trim()} onClick={go}>Save</Btn>}>
      <p className="small t-muted">{KIND[line.kind].label}. {line.kind === 'unexpected' && line.item_place ? `Recorded in ${line.item_place}.` : ''}</p>
      <div className="list" role="radiogroup">
        {acts.map((a) => (
          <label key={a} className="row radio-row"><input type="radio" name="st-action" checked={action === a} onChange={() => setAction(a)} /><span className="grow">{ACTION[a]}</span></label>
        ))}
      </div>
      <Input label={action === 'note' ? 'What will you look into?' : 'Note (optional)'} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      {action !== 'note' && <p className="small t-muted">This is saved in the product's stock history and names stock-take #{s.number}.</p>}
    </Sheet>
  );
}
