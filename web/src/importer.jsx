import React, { useRef, useState } from 'react';
import { Upload, FileSpreadsheet, Download, CheckCircle2, AlertTriangle, XCircle, Copy, Sparkles } from 'lucide-react';
import { useApp } from './store';
import { api, getBlob } from './api';
import { Sheet, Btn, Seg, useAction, useToast } from './ui';
import { saveFile } from './native';

const FIELD = { code: 'Item ID', name: 'Name', category: 'Category', subcategory: 'Sub category', region: 'Region', country: 'Country', denomination: 'Denomination',
  yearSeries: 'Year / series', governor: 'Governor', serialNo: 'Serial no.', fancyType: 'Fancy number', grade: 'Grade', qty: 'Quantity', costPrice: 'Cost price',
  salePrice: 'Selling price', minStock: 'Low-stock alert', location: 'Location', imageRef: 'Photo name', notes: 'Notes', description: 'Description', unit: 'Unit',
  active: 'Active', itemType: 'Type', issuer: 'Issuer', printer: 'Printer', prefix: 'Prefix', insetLetter: 'Inset letter', signatoryTitle: 'Signatory title',
  ruler: 'Ruler', mintMark: 'Mint mark', metal: 'Metal', variety: 'Variety', weightG: 'Weight (g)', diameterMm: 'Diameter (mm)', summary: 'Summary',
  type: 'Type', phone: 'Phone', email: 'Email', address: 'Address', gstin: 'GSTIN', openingBalance: 'Opening balance', date: 'Date', amount: 'Amount', mode: 'Mode', note: 'Note' };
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
  const [dup, setDup] = useState('skip');
  const [aiCheck, setAiCheck] = useState(false);
  const { me, can } = useApp();
  const aiOk = kind === 'items' && !!me?.user?.ai && can('manager');
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, run] = useAction();
  const send = (dry, dupMode = dup) => {
    const fd = new FormData();
    fd.append('file', file, file.name);
    return api('POST', `/data/import/${kind}?mode=${mode}&dup=${dupMode}${dry ? '&dryRun=1' : `${aiOk && aiCheck ? '&aiCheck=1' : ''}`}`, fd);
  };
  const changeDup = async (x) => { setDup(x); const p = await run(() => send(true, x)); if (p) setPreview(p); };
  const template = async (ext) => { try { const { blob, name } = await getBlob(`/data/template/${kind}.${ext}`); await saveFile(blob, name); } catch (e) { toast(e, 'err'); } };
  const r = result || preview;
  const footer = result ? <button className="btn block" onClick={onClose}>Done</button>
    : preview ? <>
      {aiOk && <label className="check imp-ai"><input type="checkbox" checked={aiCheck} onChange={(e) => setAiCheck(e.target.checked)} /> Then let the AI read new products that have photos</label>}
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
          {!result && r.mapping && r.mapping.length > 0 && (
            <details className="more-details mt"><summary>Columns: {r.mapping.filter((m) => m.field).length} used{r.unused && r.unused.length ? `, ${r.unused.length} not used` : ''}</summary>
              <div className="small imp-map">{r.mapping.map((m, i) => <div key={i} className={m.field ? '' : 't-muted'}><b>{m.column || '(no name)'}</b> → {m.field ? FIELD[m.field] || m.field : 'not used'}</div>)}</div>
            </details>
          )}
          {r.duplicates && r.duplicates.length > 0 && (
            <div className="mt"><div className="label t-orange"><Copy size={14} /> Possible duplicates ({r.duplicates.length})</div>
              <div className="small" style={{ maxHeight: 160, overflow: 'auto' }}>{r.duplicates.slice(0, 200).map((e, i) => <div key={i}>Row {e.row}: same as {e.with}</div>)}</div>
              {!result && <div className="mt"><Seg value={dup} onChange={changeDup} options={[{ value: 'skip', label: 'Skip them' }, { value: 'import', label: 'Import them too' }]} /></div>}
              <p className="small t-muted">Same country, denomination, year and serial (notes), or same coin type, mint, metal and variety. Check them by hand.</p>
            </div>
          )}
          {result && result.aiScan && <div className="ok-box mt"><Sparkles size={16} /> The AI is reading {result.aiScan.total} new product(s) in the background. Suggestions appear in Items → Review AI suggestions.</div>}
          {result && result.aiScanError && <div className="muted-box small mt">AI check not started: {result.aiScanError}</div>}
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
                    <span className={'badge ' + ({ created: 'green', updated: 'blue', skipped: '', error: 'red' }[p.status] || '')}>{p.status === 'skipped' && /possible duplicate/.test(p.label) ? 'duplicate' : { created: 'new', updated: 'update', skipped: 'skip', error: 'error' }[p.status]}</span>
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
