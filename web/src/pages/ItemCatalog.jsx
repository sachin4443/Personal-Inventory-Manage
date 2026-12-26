import React from 'react';
import { get } from '../api';
import { Sheet, Spinner, ErrorBox, useLoad, Input, Select } from '../ui';
import { dateTime } from '../format';
import { HIGHLIGHTS, HIGHLIGHT_LABEL, NOTE_FIELDS, COIN_FIELDS, STATUS_LABEL, EXPERT_LABEL, typeOf } from '../lib/catalogFields';

/** Banknote / coin details, highlights, status and expert check in the item form. Note fields for notes, coin fields for coins. */
export function CatalogDetails({ f, setF, set, catName, smart }) { // smart: the condition and summary are in their own AI Smart Listing steps
  const type = typeOf(f.itemType, catName);
  const filled = [...NOTE_FIELDS, ...COIN_FIELDS].some(([, , k]) => f[k]) || f.weightG !== '' || f.diameterMm !== '' || f.highlights.length || f.summary || f.expertFlag || f.status || f.catalogRef || f.conditionNote || f.provenance || f.genuine || f.oneOfAKind || f.offersOk;
  const toggle = (h) => setF((p) => ({ ...p, highlights: p.highlights.includes(h) ? p.highlights.filter((x) => x !== h) : [...p.highlights, h] }));
  const pair = (list) => {
    const out = [];
    for (let n = 0; n < list.length; n += 2) out.push(<div className="row2" key={list[n][2]}>{list.slice(n, n + 2).map(([l, , k]) => <Input key={k} label={l} value={f[k]} onChange={set(k)} maxLength={120} />)}</div>);
    return out;
  };
  return (
    <details className="more-details mt" open={!!filled}>
      <summary>More details{type ? ` for this ${type}` : ''} · highlights, status</summary>
      <Select label="Type" value={f.itemType} onChange={set('itemType')} options={[{ value: '', label: 'From the category' }, { value: 'banknote', label: 'Banknote' }, { value: 'coin', label: 'Coin' }, { value: 'set', label: 'Set' }, { value: 'other', label: 'Other' }]} />
      {type !== 'coin' && pair(NOTE_FIELDS)}
      {type !== 'banknote' && (
        <>
          {pair(COIN_FIELDS)}
          <div className="row2">
            <Input label="Weight (g)" type="number" inputMode="decimal" step="0.001" min="0" value={f.weightG} onChange={set('weightG')} />
            <Input label="Diameter (mm)" type="number" inputMode="decimal" step="0.01" min="0" value={f.diameterMm} onChange={set('diameterMm')} />
          </div>
        </>
      )}
      <div className="field"><span className="label">Highlights</span>
        <div className="chips">{HIGHLIGHTS.map(([k, l]) => <button key={k} type="button" className={'chip ' + (f.highlights.includes(k) ? 'on' : '')} aria-pressed={f.highlights.includes(k)} onClick={() => toggle(k)}>{l}</button>)}</div>
      </div>
      <Input label="Catalogue no." value={f.catalogRef} onChange={set('catalogRef')} maxLength={160} hint="Pick no. for notes, KM no. for coins, SPMC… e.g. “Pick 60a”." />
 {!smart && <Input label="Condition notes" as="textarea" value={f.conditionNote} onChange={set('conditionNote')} maxLength={400} hint="Honest words shown to buyers: pinholes, folds, stains, cleaning." />}
      <Input label="Provenance (shown to buyers)" value={f.provenance} onChange={set('provenance')} maxLength={400} hint="Only what you know. Who you bought it from stays private in “Acquired from”." />
      <div className="field"><span className="label">Collector details</span>
        <div className="chips">
          {[['genuine', 'Genuine – I guarantee it'], ['oneOfAKind', 'One of a kind (only one I have)'], ['offersOk', 'Takes offers']].map(([k, l]) => (
            <button key={k} type="button" className={'chip ' + (f[k] ? 'on' : '')} aria-pressed={!!f[k]} onClick={() => setF((p) => ({ ...p, [k]: !p[k] }))}>{l}</button>
          ))}
        </div>
        <span className="hint">Shown on the product page as your own statement. “Takes offers” lets signed-in buyers offer a price (Sales → Offers &amp; questions).</span>
      </div>
      {!smart && <Input label="Short summary" as="textarea" value={f.summary} onChange={set('summary')} maxLength={600} hint="Facts only, 1–2 lines." />}
      <div className="row2">
        <Select label="Status" value={f.status} onChange={set('status')} options={[{ value: '', label: 'Automatic (stock and shop)' }, ...['incoming', 'under_review', 'reserved', 'returned'].map((x) => ({ value: x, label: STATUS_LABEL[x] }))]} />
        <Select label="Expert check" value={f.expertFlag} onChange={set('expertFlag')} options={[{ value: '', label: '—' }, ...Object.entries(EXPERT_LABEL).map(([value, label]) => ({ value, label }))]} />
      </div>
      {f.expertFlag && <Input label="Expert check note" value={f.expertNote} onChange={set('expertNote')} maxLength={500} />}
    </details>
  );
}

const FIELD_LABEL = { name: 'Name', code: 'ID', legacy_code: 'Old ID', sale_price: 'Sale price', cost_price: 'Cost price', discount_pct: 'Offer %', category_id: 'Category', subcategory_id: 'Sub category',
  description: 'Description', notes: 'Private notes', in_shop: 'In the shop', active: 'Active', year_series: 'Year / series', serial_no: 'Serial no.', fancy_type: 'Fancy number',
  image_ref: 'Image file', min_stock: 'Low-stock alert', item_type: 'Type', inset_letter: 'Inset letter', signatory_title: 'Signatory title', mint_mark: 'Mint mark',
  weight_g: 'Weight (g)', diameter_mm: 'Diameter (mm)', expert_flag: 'Expert check', expert_note: 'Expert note' };
const SOURCE = { staff: 'Edited', import: 'Excel import', stocktake: 'Stock-take', places: 'Places from typed locations', ai: 'AI suggestion (approved)', ai_edited: 'AI suggestion (edited, then approved)', system: 'Automatic', baseline: 'Starting point' };
const nice = (k, x) => (k === 'highlights' && Array.isArray(x) ? x.map((h) => HIGHLIGHT_LABEL[h] || h) : k === 'status' ? STATUS_LABEL[x] || x : k === 'expert_flag' ? EXPERT_LABEL[x] || x : x);
const show = (x) => (x === null || x === undefined || x === '' ? '—' : Array.isArray(x) ? (x.join(', ') || '—') : typeof x === 'boolean' ? (x ? 'Yes' : 'No') : String(x));
const label = (k) => FIELD_LABEL[k] || (k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, ' '));

/** Every saved version of a product: when, who, how and what changed. */
export function ItemHistory({ id, onClose }) {
  const h = useLoad(() => get(`/items/${id}/versions`), [id]);
  return (
    <Sheet title="History" onClose={onClose} wide>
      {h.error ? <ErrorBox error={h.error} onRetry={h.reload} /> : !h.data ? <Spinner /> : (
        <ol className="item-history">
          {h.data.map((v) => (
            <li key={v.version}>
              <div className="ih-head"><b>{v.changes ? SOURCE[v.source] || v.source : v.source === 'baseline' ? 'Record before history started' : 'Added'}</b>
                <span className="t-muted small">{dateTime(v.at)}{v.by ? ' · ' + v.by : ''} · v{v.version}</span></div>
              {v.changes && (v.changes.length ? (
                <ul>{v.changes.map((c) => <li key={c.field}><span className="t-muted">{label(c.field)}:</span> <s>{show(nice(c.field, c.from))}</s> → <b>{show(nice(c.field, c.to))}</b></li>)}</ul>
              ) : <div className="small t-muted">No visible change</div>)}
            </li>
          ))}
        </ol>
      )}
    </Sheet>
  );
}
