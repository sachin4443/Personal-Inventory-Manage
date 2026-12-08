import React, { useRef, useState } from 'react';
import { Upload, FileSpreadsheet, Download, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { api, getBlob } from './api';
import { Sheet, Btn, Seg, useAction, useToast } from './ui';
import { saveFile } from './native';

const KINDS = {
  items: { title: 'Import items', what: 'items', help: 'Use our Excel template (same as your NUMISPRO sheet: item_id, category, region, country, denomination, year_or_series, governor, serial_no, fancy_type, grade, qty, cost_price, selling_price, location, image, notes) or any sheet with a "name" column. Leave item_id empty and the code is made automatically (IND-000001, INC-000001 …).', key: 'item_id (code)' },
  parties: { title: 'Import customers & vendors', what: 'customers / vendors', help: 'Columns: name, type (customer / vendor / both), phone, email, address, gstin, opening_balance, notes.', key: 'name + phone' },
  expenses: { title: 'Import expenses', what: 'expenses', help: 'Columns: date (DD-MM-YYYY), category, amount, mode, note.', key: '' }
};

/** Excel / CSV import with a preview first. kind: items | parties | expenses. */
export function ImportSheet({ kind = 'items', onClose, onDone }) {
  const k = KINDS[kind];
  const ref = useRef(null);
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [mode, setMode] = useState('skip');
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, run] = useAction();
  const send = (dry) => {
    const fd = new FormData();
    fd.append('file', file, file.name);
    return api('POST', `/data/import/${kind}?mode=${mode}${dry ? '&dryRun=1' : ''}`, fd);
  };
  const template = async (ext) => { try { const { blob, name } = await getBlob(`/data/template/${kind}.${ext}`); await saveFile(blob, name); } catch (e) { toast(e, 'err'); } };
  const r = result || preview;
  const footer = result ? <button className="btn block" onClick={onClose}>Done</button>
    : preview ? <>
      <button className="btn secondary" onClick={() => setPreview(null)}>Back</button>
      <Btn className="spacer" style={{ flex: 1 }} busy={busy} disabled={!preview.created && !preview.updated} onClick={async () => {
        const x = await run(() => send(false));
        if (x) { setResult(x); onDone && onDone(x); }
      }}><Upload size={18} />Import {preview.created + preview.updated} row(s)</Btn>
    </>
    : <Btn className="block" busy={busy} disabled={!file} onClick={async () => { const x = await run(() => send(true)); if (x) setPreview(x); }}>Check file</Btn>;
  return (
    <Sheet title={k.title} onClose={onClose} footer={footer}>
      {!r && (
        <>
          <p className="small t-muted" style={{ marginTop: 0 }}>Excel (.xlsx) or CSV. {k.help}</p>
          <div className="grid two mb">
            <button className="btn secondary small" onClick={() => template('xlsx')}><Download size={16} />Excel template</button>
            <button className="btn secondary small" onClick={() => template('csv')}><Download size={16} />CSV template</button>
          </div>
          <input ref={ref} type="file" hidden accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={(e) => { const f = e.target.files[0]; if (f) setFile(f); e.target.value = ''; }} />
          <button className="btn block" style={{ minHeight: 64 }} onClick={() => ref.current.click()}><FileSpreadsheet size={20} />{file ? file.name : 'Choose Excel / CSV file'}</button>
          {k.key && (
            <div className="mt">
              <div className="label mb">If a row already exists ({k.key})</div>
              <Seg value={mode} onChange={setMode} options={[{ value: 'skip', label: 'Skip it' }, { value: 'update', label: 'Update it' }]} />
            </div>
          )}
          <div className="muted-box small mt">Nothing is saved until you press Import. First we check the file and show you what will happen.</div>
        </>
      )}
      {r && (
        <>
          {result ? <div className="ok-box"><CheckCircle2 size={18} /> Done: <b>{r.created}</b> new, <b>{r.updated}</b> updated, {r.skipped} skipped.</div>
            : <div className="muted-box">Sheet <b>{r.sheet}</b>: {r.total} row(s) — <b className="t-green">{r.created} new</b>, <b>{r.updated} update</b>, {r.skipped} skip{r.errors.length ? <>, <b className="t-red">{r.errors.length} with problems</b></> : ''}.</div>}
          {r.errors.length > 0 && (
            <div className="mt"><div className="label t-red"><XCircle size={14} /> Rows not imported</div>
              <div className="small" style={{ maxHeight: 160, overflow: 'auto' }}>{r.errors.slice(0, 100).map((e, i) => <div key={i}>Row {e.row}: {e.message}</div>)}</div></div>
          )}
          {r.warnings.length > 0 && (
            <div className="mt"><div className="label t-orange"><AlertTriangle size={14} /> Check these</div>
              <div className="small" style={{ maxHeight: 120, overflow: 'auto' }}>{r.warnings.slice(0, 100).map((e, i) => <div key={i}>Row {e.row}: {e.message}</div>)}</div></div>
          )}
          {!result && r.preview.length > 0 && (
            <div className="mt"><div className="label">Preview</div>
              <div className="list small" style={{ maxHeight: 260, overflow: 'auto' }}>
                {r.preview.map((p, i) => (
                  <div key={i} className="row" style={{ minHeight: 0, padding: '6px 10px' }}>
                    <span className={'badge ' + ({ created: 'green', updated: 'blue', skipped: '', error: 'red' }[p.status] || '')}>{{ created: 'new', updated: 'update', skipped: 'skip', error: 'error' }[p.status]}</span>
                    <div className="grow">Row {p.row}: {p.label}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}
