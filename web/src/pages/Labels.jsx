import React, { useState } from 'react';
import { getBlob } from '../api';
import { PdfSheet } from '../components';
import { Sheet, Input, Seg, Btn } from '../ui';

const LAYOUTS = [
  { value: 'a4-65', label: 'A4 sheet (65)' },
  { value: 'roll-50', label: 'Label printer 50 × 25' }
];

/** Print QR labels for some products: choose the label size, labels already used on the sheet, and copies. */
export function LabelSheet({ ids, onClose }) {
  const [f, setF] = useState(() => { try { return { layout: 'a4-65', skip: '0', copies: '1', ...JSON.parse(localStorage.getItem('sh_labels') || '{}'), skip: '0' }; } catch (e) { return { layout: 'a4-65', skip: '0', copies: '1' }; } });
  const [go, setGo] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target ? e.target.value : e });
  if (go) return <PdfSheet title={`Labels for ${ids.length} product${ids.length === 1 ? '' : 's'}`} text="QR labels" onClose={onClose} loader={() => getBlob('/items/labels', go)} />;
  const sheet = f.layout === 'a4-65';
  const total = ids.length * (Number(f.copies) || 1);
  return (
    <Sheet title="Print QR labels" onClose={onClose}>
      <p className="small t-muted">Each label has a QR code, the product ID and a short name – no price. Scanning it with a phone opens the product: your team sees it in the app, a customer only if it is published in the shop.</p>
      <div className="field"><label>Label size</label><Seg value={f.layout} onChange={(x) => setF({ ...f, layout: x })} options={LAYOUTS} /></div>
      <div className="grid two">
        {sheet && <Input label="Labels already used on the sheet" type="number" inputMode="numeric" min="0" max="64" value={f.skip} onChange={set('skip')} hint="Printing starts after these (counted left to right, top to bottom)." />}
        <Input label="Copies of each label" type="number" inputMode="numeric" min="1" max="20" value={f.copies} onChange={set('copies')} />
      </div>
      <p className="small">{total} label{total === 1 ? '' : 's'}{sheet ? ` · ${Math.ceil(((Number(f.skip) || 0) + total) / 65)} sheet(s)` : ''}. Print at 100% size (“Actual size”, not “Fit to page”).</p>
      <Btn className="block mt" onClick={() => {
        try { localStorage.setItem('sh_labels', JSON.stringify({ layout: f.layout, copies: f.copies })); } catch (e) { /* ignore */ }
        setGo({ ids, layout: f.layout, skip: Number(f.skip) || 0, copies: Number(f.copies) || 1 });
      }}>Make labels</Btn>
    </Sheet>
  );
}
