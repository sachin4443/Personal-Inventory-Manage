/* 369numis AI Camera Studio – a reusable photo editor (product form now, existing products and stock later).
   Auto studio (find the item, straighten, crop, clean white background, true colours, sharper), rotate, straighten,
   crop, brightness, contrast, warmth, background colour, AI enhance (glare, shadows, clarity – optional, needs AI)
   and a before / after view. Saves an EDITED COPY: the original photo is kept untouched and uploaded next to it. */
import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw, Wand2, Sparkles, Eye, Undo2, Check, LayoutGrid } from 'lucide-react';
import { Sheet, Btn } from '../ui';
import { post } from '../api';
import { t } from './i18n';
import { render, NO_EDITS, BACKGROUNDS, isEdited, loadImage, shotFrom, collage, LAYOUTS, watermark } from './studio';

const Range = ({ label, value, min, max, step = 1, onChange, unit = '' }) => (
  <label className="ps-range">
    <span>{t(label)} <b>{value > 0 && min < 0 ? '+' : ''}{value}{unit}</b></span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={t(label)} />
  </label>
);

async function toBase64(blob) {
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
}

/**
 * photo: a gallery entry ({ shot, role }). onSave(newShot) gets the edited copy (same original); aiOn: show AI enhance.
 * conf: AI Smart Listing settings ({ enhancement, watermark, watermarkText }).
 */
export function PhotoStudio({ photo, onSave, onClose, aiOn, conf = {} }) {
  const source = photo.shot.original || photo.shot.display; // always edit from the untouched original
  const [base, setBase] = useState(null); // the picture the edits start from (the original, the auto studio result or the AI result)
  const [orig, setOrig] = useState(null);
  const [ops, setOps] = useState(photo.shot.meta?.studio?.ops || NO_EDITS);
  const [mode, setMode] = useState(photo.shot.meta?.studio?.mode || 'original'); // original | auto | ai
  const [preview, setPreview] = useState('');
  const [before, setBefore] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const urlRef = useRef('');
  useEffect(() => { let on = true; loadImage(source).then((img) => { if (on) { setOrig(img); setBase(img); } }).catch((e) => setMsg(e.message)); return () => { on = false; }; }, [source]);
  // live preview (small and quick); the saved copy is made at full size
  useEffect(() => {
    if (!base) return undefined;
    const id = setTimeout(() => {
      const c = render(base, ops, 900);
      c.toBlob((b) => { if (!b) return; if (urlRef.current) URL.revokeObjectURL(urlRef.current); urlRef.current = URL.createObjectURL(b); setPreview(urlRef.current); }, 'image/jpeg', 0.85);
    }, 60);
    return () => clearTimeout(id);
  }, [base, ops]);
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);
  const set = (k) => (v) => setOps((o) => ({ ...o, [k]: v }));
  async function auto() {
    setBusy('auto'); setMsg('');
    try {
      const { smartShot } = await import('../smartphoto');
      const s = await smartShot(source, { strict: false });
      setBase(await loadImage(s.display)); setMode('auto');
      setMsg(s.warnings[0] ? t(s.warnings[0]) : t('Item found, straightened and placed on a clean white background.'));
      try { URL.revokeObjectURL(s.url); URL.revokeObjectURL(s.originalUrl); } catch (e) { /* ignore */ }
    } catch (e) { setMsg(e.message || String(e)); } finally { setBusy(''); }
  }
  async function ai() {
    setBusy('ai'); setMsg(t('The AI is enhancing a copy of this photo…'));
    try {
      const c = render(await loadImage(source), NO_EDITS, 1600);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
      const r = await post('/items/ai-enhance-photo', { mime: 'image/jpeg', image: await toBase64(blob) });
      const bytes = Uint8Array.from(atob(r.image), (ch) => ch.charCodeAt(0));
      setBase(await loadImage(new Blob([bytes], { type: r.mime }))); setMode('ai');
      setMsg(t('AI-enhanced copy (glare, shadows and clarity). Check that nothing on the item changed.'));
    } catch (e) { setMsg((e.message || String(e)) + ' ' + t('Your photo is unchanged.')); } finally { setBusy(''); }
  }
  async function save() {
    setBusy('save');
    try {
      const full = mode === 'original' ? orig : base;
      const c = render(full, ops);
      const edited = mode !== 'original' || isEdited(ops);
      if (!edited) { onSave(null); return; } // nothing changed: the photo stays as it was
      const original = photo.shot.original || photo.shot.display;
      const { newKey } = await import('../smartphoto');
      const shot = await shotFrom(c, { key: newKey(), original, name: original.name || 'photo', meta: { ...(photo.shot.meta || {}), studio: { mode, ops } } });
      onSave(shot);
    } catch (e) { setMsg(e.message || String(e)); setBusy(''); }
  }
  const reset = () => { setOps(NO_EDITS); setBase(orig); setMode('original'); setMsg(''); };
  const studioBg = mode !== 'original'; // a background colour needs the clean white background of the auto studio
  return (
    <Sheet title={t('Photo studio')} onClose={onClose} wide
      footer={<div className="flex gap"><button type="button" className="btn secondary" onClick={onClose}>{t('Cancel')}</button>
        <Btn style={{ flex: 1 }} busy={busy === 'save'} disabled={!!busy && busy !== 'save'} onClick={save}><Check size={16} aria-hidden="true" />{t('Save edited copy')}</Btn></div>}>
      <div className="ps">
        <div className="ps-view">
          <div className="ps-pic" aria-live="polite">
            {before && orig ? <img src={URL.createObjectURL(source)} alt={t('Original photo')} onLoad={(e) => URL.revokeObjectURL(e.target.src)} />
              : preview ? <img src={preview} alt={t('Edited copy (preview)')} /> : <span className="spin" />}
            {conf.watermark !== 'off' && !before && <span className="ps-wm" aria-hidden="true">{conf.watermarkText || '369NUMIS'}</span>}
            {busy && busy !== 'save' && <span className="ps-busy"><span className="spin" /></span>}
          </div>
          <button type="button" className="mini-btn" aria-pressed={before} onPointerDown={() => setBefore(true)} onPointerUp={() => setBefore(false)} onPointerLeave={() => setBefore(false)}
            onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') setBefore(true); }} onKeyUp={() => setBefore(false)}><Eye size={14} aria-hidden="true" />{t('Hold to see the original')}</button>
          <p className="small t-muted">{t('Your original photo is kept untouched and saved next to this edited copy.')}{conf.watermark !== 'off' ? ' ' + t('The 369NUMIS mark is added at the bottom-left of edited copies when the product is saved.') : ''}</p>
          {msg && <p className="ps-msg small" role="status">{msg}</p>}
        </div>
        <div className="ps-tools">
          <div className="flex gap wrap">
            <button type="button" className={'btn small ' + (mode === 'auto' ? '' : 'secondary')} disabled={!!busy} onClick={auto}><Wand2 size={16} aria-hidden="true" />{t('Auto studio')}</button>
            {aiOn && conf.enhancement !== false && <button type="button" className={'btn small ' + (mode === 'ai' ? '' : 'secondary')} disabled={!!busy} onClick={ai}><Sparkles size={16} aria-hidden="true" />{t('AI enhance')}</button>}
            <button type="button" className="btn small secondary" disabled={!!busy} onClick={reset}><Undo2 size={16} aria-hidden="true" />{t('Reset')}</button>
          </div>
          <div className="flex gap">
            <button type="button" className="btn small secondary" aria-label={t('Rotate left')} onClick={() => set('rotate')((ops.rotate + 270) % 360)}><RotateCcw size={16} /></button>
            <button type="button" className="btn small secondary" aria-label={t('Rotate right')} onClick={() => set('rotate')((ops.rotate + 90) % 360)}><RotateCw size={16} /></button>
          </div>
          <Range label="Straighten" value={ops.straighten} min={-15} max={15} step={0.5} unit="°" onChange={set('straighten')} />
          <Range label="Brightness" value={ops.brightness} min={-50} max={50} onChange={set('brightness')} />
          <Range label="Contrast" value={ops.contrast} min={-50} max={50} onChange={set('contrast')} />
          <Range label="Warmth" value={ops.warmth} min={-50} max={50} onChange={set('warmth')} />
          <fieldset className="ps-crop"><legend className="label">{t('Crop')}</legend>
            {[['l', 'Left'], ['r', 'Right'], ['t', 'Top'], ['b', 'Bottom']].map(([k, l]) => (
              <Range key={k} label={l} value={Math.round(ops.crop[k] * 100)} min={0} max={45} unit="%" onChange={(v) => setOps((o) => ({ ...o, crop: { ...o.crop, [k]: v / 100 } }))} />
            ))}
          </fieldset>
          <div className="field"><span className="label">{t('Background')}</span>
            <div className="ps-bgs" role="radiogroup" aria-label={t('Background')}>
              {Object.entries(BACKGROUNDS).map(([k, v]) => (
                <button key={k} type="button" role="radio" aria-checked={ops.bg === k} disabled={k !== '' && !studioBg} title={t(k ? k[0].toUpperCase() + k.slice(1) : v)}
                  className={'ps-bg' + (ops.bg === k ? ' on' : '')} style={k ? { background: v } : undefined} onClick={() => set('bg')(k)}>
                  {k ? <span className="sr-only">{t(k[0].toUpperCase() + k.slice(1))}</span> : <span className="small">{t('As is')}</span>}
                </button>
              ))}
            </div>
            {!studioBg && <small className="t-muted">{t('Use Auto studio first: it removes the background, then you can pick a colour.')}</small>}
          </div>
        </div>
      </div>
    </Sheet>
  );
}

/** Collage maker: front and back stitched (or with details) in one picture, added to the gallery as a new photo. */
export function CollageMaker({ photos, onAdd, onClose }) {
  const [pick, setPick] = useState(() => photos.slice(0, 2).map((p) => p.shot.key));
  const [layout, setLayout] = useState('side');
  const [bg, setBg] = useState('#FFFFFF');
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const urlRef = useRef('');
  const chosen = photos.filter((p) => pick.includes(p.shot.key));
  useEffect(() => {
    let on = true;
    (async () => {
      if (chosen.length < 2) { setPreview(''); return; }
      const imgs = await Promise.all(chosen.map((p) => loadImage(p.shot.display)));
      if (!on) return;
      const c = collage(imgs, layout, bg);
      const s = 900 / c.width; const small = document.createElement('canvas'); small.width = 900; small.height = Math.round(c.height * s);
      small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
      small.toBlob((b) => { if (!on || !b) return; if (urlRef.current) URL.revokeObjectURL(urlRef.current); urlRef.current = URL.createObjectURL(b); setPreview(urlRef.current); }, 'image/jpeg', 0.85);
    })().catch(() => {});
    return () => { on = false; };
  }, [pick.join(','), layout, bg]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);
  async function make() {
    setBusy(true);
    try {
      const imgs = await Promise.all(chosen.map((p) => loadImage(p.shot.display)));
      const { newKey } = await import('../smartphoto');
      const shot = await shotFrom(collage(imgs, layout, bg), { key: newKey(), original: null, name: 'collage', meta: { collage: layout, from: chosen.length } });
      onAdd(shot);
    } finally { setBusy(false); }
  }
  const toggle = (k) => setPick((p) => (p.includes(k) ? p.filter((x) => x !== k) : p.length >= 4 ? p : [...p, k]));
  return (
    <Sheet title={t('Make a collage')} onClose={onClose} wide
      footer={<Btn busy={busy} disabled={chosen.length < 2} onClick={make} style={{ width: '100%' }}><LayoutGrid size={16} aria-hidden="true" />{t('Add collage to photos')}</Btn>}>
      <p className="small t-muted">{t('Pick 2 to 4 photos (front and back, or with close-ups). The collage is a new photo; your photos stay as they are.')}</p>
      <div className="ps-pick" role="group" aria-label={t('Photos in the collage')}>
        {photos.map((p, n) => (
          <button key={p.shot.key} type="button" className={'ps-pick-one' + (pick.includes(p.shot.key) ? ' on' : '')} aria-pressed={pick.includes(p.shot.key)} onClick={() => toggle(p.shot.key)}>
            <img src={p.url} alt={t('Photo {n}', { n: n + 1 })} width="72" height="72" />{pick.includes(p.shot.key) && <span className="ps-pick-n">{pick.indexOf(p.shot.key) + 1}</span>}
          </button>
        ))}
      </div>
      <div className="flex gap wrap mt" role="radiogroup" aria-label={t('Layout')}>
        {Object.entries(LAYOUTS).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={layout === k} className={'chip' + (layout === k ? ' on' : '')} onClick={() => setLayout(k)}>{t(l)}</button>)}
      </div>
      <div className="flex gap wrap mt" role="radiogroup" aria-label={t('Background')}>
        {[['#FFFFFF', 'White'], ['#F7F4EC', 'Ivory'], ['#0B0B0B', 'Black'], ['#14243A', 'Navy']].map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={bg === v} className={'ps-bg' + (bg === v ? ' on' : '')} style={{ background: v }} onClick={() => setBg(v)}><span className="sr-only">{t(l)}</span></button>
        ))}
      </div>
      <div className="ps-collage mt">{preview ? <img src={preview} alt={t('Collage preview')} /> : <span className="small t-muted">{t('Pick at least 2 photos.')}</span>}</div>
    </Sheet>
  );
}

/** The copy that is uploaded: the bottom-left 369NUMIS mark on edited copies (watermark 'on'); originals are never marked. */
export async function withWatermark(shot, text) {
  const { newKey } = await import('../smartphoto');
  const img = await loadImage(shot.display);
  const c = render(img, NO_EDITS);
  watermark(c, text);
  const out = await shotFrom(c, { key: shot.meta?.wmKey || newKey(), original: shot.original || (shot.meta?.collage ? null : shot.display), name: (shot.original || shot.display).name || 'photo', meta: { ...(shot.meta || {}), watermark: text } });
  return out;
}
