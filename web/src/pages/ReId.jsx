import React, { useState } from 'react';
import { Hash, Undo2, ArrowRight } from 'lucide-react';
import { get, post } from '../api';
import { Sheet, Btn, Spinner, ErrorBox, useLoad, useToast, useConfirm, useAction } from '../ui';
import { dateTime } from '../format';

const ids = (n) => `${n} item ID${n === 1 ? '' : 's'}`;

/** "Change item IDs to the new format" (owner): preview every old → new ID, run exactly that, undo later. */
export function ReIdSheet({ onClose, onDone }) {
  const toast = useToast(); const confirm = useConfirm();
  const pv = useLoad(() => get('/items/re-id/preview'), []);
  const runs = useLoad(() => get('/items/re-id/runs'), []);
  const [busy, act] = useAction();
  const [showSkipped, setShowSkipped] = useState(false);
  const p = pv.data;
  const run = async () => {
    if (!await confirm({ title: `Change ${ids(p.total)}?`, message: 'Each product keeps its old ID as "Old ID", and searches and Excel imports still find it. You can undo this later.', ok: 'Change IDs' })) return;
    const r = await act(() => post('/items/re-id/run', { hash: p.hash }));
    if (r) { toast(`${ids(r.changed)} changed.`, 'ok'); pv.reload(); runs.reload(); onDone && onDone(); }
    else pv.reload();
  };
  const undo = async (x) => {
    if (!await confirm({ title: 'Put the old IDs back?', message: `${x.changed} products get their old ID back. The new IDs are not used again.`, ok: 'Undo' })) return;
    const r = await act(() => post(`/items/re-id/${x.id}/undo`, {}));
    if (r) { toast(`${ids(r.restored)} put back${r.left.length ? `, ${r.left.length} left as they are (changed since)` : ''}.`, 'ok'); pv.reload(); runs.reload(); onDone && onDone(); }
  };
  return (
    <Sheet title="Item IDs in the new format" onClose={onClose} wide
      footer={p && p.total > 0 && <Btn className="block" busy={busy} onClick={run}><Hash size={18} />Change {ids(p.total)}</Btn>}>
      {pv.error ? <ErrorBox error={pv.error} onRetry={pv.reload} /> : !p ? <Spinner /> : (
        <>
          <p className="small t-muted">New IDs follow the category and region, e.g. IND-000001 for an Indian banknote. Nothing changes until you press the button below.</p>
          <div className="reid-sum">
            <div><b>{p.total}</b><span>will change</span></div>
            <div><b>{p.ok}</b><span>already right</span></div>
            <div><b>{p.skipped.length}</b><span>need category or region</span></div>
          </div>
          {p.total > 0 && (
            <div className="list mt">
              {p.changes.slice(0, 200).map((x) => (
                <div key={x.id} className="row reid-row">
                  <div className="grow"><div className="title">{x.name}</div>
                    <div className="sub"><span className="t-muted">{x.from || '(none)'}</span> <ArrowRight size={12} /> <b>{x.to}</b></div></div>
                </div>
              ))}
              {p.total > 200 && <div className="row small t-muted">…and {p.total - 200} more</div>}
            </div>
          )}
          {p.skipped.length > 0 && (
            <>
              <button type="button" className="btn ghost block mt" onClick={() => setShowSkipped(!showSkipped)}>{showSkipped ? 'Hide' : 'Show'} the {p.skipped.length} products left as they are</button>
              {showSkipped && <div className="list">{p.skipped.slice(0, 200).map((x) => <div key={x.id} className="row"><div className="grow"><div className="title">{x.name}</div><div className="sub">{x.code} · {x.reason}</div></div></div>)}</div>}
            </>
          )}
          {runs.data && runs.data.length > 0 && (
            <>
              <div className="section-title mt2"><h2>Earlier changes</h2></div>
              <div className="list">
                {runs.data.map((x) => (
                  <div key={x.id} className="row">
                    <div className="grow"><div className="title">{ids(x.changed)} changed</div><div className="sub">{dateTime(x.created_at)}{x.by_name ? ' · ' + x.by_name : ''}{x.undone_at ? ' · undone ' + dateTime(x.undone_at) : ''}</div></div>
                    {!x.undone_at && <Btn className="secondary small" busy={busy} onClick={() => undo(x)}><Undo2 size={16} />Undo</Btn>}
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
