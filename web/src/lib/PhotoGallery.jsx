/* 369numis AI Smart Listing – the photo gallery of the product form (web and the Android app, which shows this page).
   Add photos from the gallery (several at once), the camera, or by dropping files; add more any time (they are added,
   never replaced). Each photo: move earlier/later, make it the cover (the first photo), tag it Front / Back / Detail,
   remove it. Photos upload when the product is saved, each with its own progress, and a failed one can be retried
   (same upload key: never a duplicate). Instant previews; fixed square tiles, so nothing jumps. */
import React, { useRef, useState } from 'react';
import { Camera, Images, X, ChevronLeft, ChevronRight, Star, RotateCcw, Check, UploadCloud, SlidersHorizontal, LayoutGrid, AlertTriangle } from 'lucide-react';
import { plainShot, releaseShot } from '../smartphoto';
import { t } from './i18n';

export const GALLERY_MAX = 10;
const ROLES = [['', 'Photo'], ['front', 'Front'], ['back', 'Back'], ['detail', 'Detail'], ['collage', 'Collage']];
const WARN = { blurry: 'Looks blurred', dark: 'Too dark', same: 'Same as another photo' };

/** Turns picked or dropped files into gallery photos (checked for size; a bad one is reported, the rest are kept). */
export async function shotsFrom(files, room, onError, have = []) {
  const out = [];
  const { quickCheck, sameHash, loadImage } = await import('./studio');
  for (const file of Array.from(files || [])) {
    if (out.length >= room) { onError(t('Only {n} photos per product. The rest were not added.', { n: GALLERY_MAX })); break; }
    if (file.type && !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) { onError(`${file.name}: ${t('use a JPG, PNG or WebP photo.')}`); continue; }
    try {
      const shot = await plainShot(file);
      // quick checks (blur, dark, the same photo twice) – a warning only, the seller decides
      let check = {};
      try { check = quickCheck(await loadImage(shot.display)); } catch (e) { /* not readable here: no warning */ }
      const warn = check.blurry ? 'blurry' : check.dark ? 'dark' : [...have, ...out].some((p) => sameHash(p.hash, check.hash)) ? 'same' : '';
      out.push({ shot, url: shot.url, role: '', status: 'ready', pct: 0, error: '', hash: check.hash || '', warn });
    } catch (e) { onError(`${file.name}: ${e.message || e}`); }
  }
  return out;
}

export function PhotoGallery({ photos, setPhotos, onError, busy, onAdded, onEdit, onCollage, max = GALLERY_MAX }) {
  const galleryRef = useRef(null);
  const camRef = useRef(null);
  const [over, setOver] = useState(false);
  const [live, setLive] = useState(''); // read out by screen readers after each change
  const room = max - photos.length;
  async function add(files) {
    if (room <= 0) { onError(t('Only {n} photos per product. Remove one to add another.', { n: max })); return; }
    const more = await shotsFrom(files, room, onError, photos);
    if (!more.length) return;
    setPhotos((ps) => [...ps, ...more].slice(0, max));
    setLive(t('{n} photo(s) added.', { n: more.length }));
    onAdded && onAdded(more);
  }
  const move = (n, d) => setPhotos((ps) => { const a = [...ps]; const k = n + d; if (k < 0 || k >= a.length) return ps; [a[n], a[k]] = [a[k], a[n]]; return a; });
  const cover = (n) => { setPhotos((ps) => [ps[n], ...ps.filter((_, k) => k !== n)]); setLive(t('Photo {n} is now the cover.', { n: n + 1 })); };
  const remove = (n) => { setPhotos((ps) => { releaseShot(ps[n].shot); return ps.filter((_, k) => k !== n); }); setLive(t('Photo {n} removed.', { n: n + 1 })); };
  const role = (n, r) => setPhotos((ps) => ps.map((p, k) => (k === n ? { ...p, role: r } : p)));
  const locked = (p) => busy || p.status === 'uploading' || p.status === 'done';
  return (
    <div className="pg">
      <div className={'pg-drop' + (over ? ' over' : '')}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}>
        <UploadCloud size={20} aria-hidden="true" />
        <span className="pg-drop-txt">{t('Add front, back and close-up photos')}<small>{t('Drop photos here, or choose')}</small></span>
        <div className="pg-drop-btns">
          <button type="button" className="btn secondary small" disabled={busy || room <= 0} onClick={() => galleryRef.current.click()}><Images size={16} aria-hidden="true" />{t('Gallery')}</button>
          <button type="button" className="btn secondary small" disabled={busy || room <= 0} onClick={() => camRef.current.click()}><Camera size={16} aria-hidden="true" />{t('Camera')}</button>
        </div>
      </div>
      <input ref={galleryRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = e.target.files; add(f).finally(() => { e.target.value = ''; }); }} />
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files; add(f).finally(() => { e.target.value = ''; }); }} />
      <div className="pg-bar"><span className="pg-count small t-muted" aria-hidden="true">{t('{n} of {max} photos', { n: photos.length, max })}{room <= 0 ? ' · ' + t('limit reached') : ''}</span>
        {(onCollage && photos.length >= 2) && <button type="button" className="mini-btn pg-collage" disabled={busy || room <= 0} onClick={onCollage}><LayoutGrid size={14} aria-hidden="true" />{t('Make a collage')}</button>}</div>
      {photos.length > 0 && (
        <ol className="pg-grid" aria-label={t('Product photos')}>
          {photos.map((p, n) => (
            <li key={p.shot.key} className={'pg-tile ' + p.status}>
              <div className="pg-pic">
                <img src={p.url} alt={t('Photo {n}', { n: n + 1 }) + (p.role ? ` (${t(ROLES.find((r) => r[0] === p.role)[1])})` : '')} width="160" height="160" decoding="async" />
                {n === 0 && <span className="pg-cover"><Star size={11} aria-hidden="true" />{t('Cover')}</span>}
                {p.warn && p.status !== 'done' && <span className="pg-warn" title={t(WARN[p.warn])}><AlertTriangle size={11} aria-hidden="true" />{t(WARN[p.warn])}</span>}
                {p.shot.meta?.studio && <span className="pg-edited">{t('Edited')}</span>}
                {p.status === 'uploading' && <span className="pg-bar" role="progressbar" aria-label={t('Uploading photo {n}', { n: n + 1 })} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(p.pct * 100)}><i style={{ transform: `scaleX(${p.pct})` }} /></span>}
                {p.status === 'done' && <span className="pg-ok" title={t('Uploaded')}><Check size={14} aria-hidden="true" /><span className="sr-only">{t('Uploaded')}</span></span>}
                <button type="button" className="pg-x" aria-label={t('Remove photo {n}', { n: n + 1 })} disabled={locked(p)} onClick={() => remove(n)}><X size={14} /></button>
              </div>
              {p.status === 'error' && (
                <div className="pg-err" role="alert"><span>{p.error || t('Upload failed.')}</span>
                  <button type="button" className="mini-btn" onClick={() => p.retry && p.retry()} disabled={!p.retry}><RotateCcw size={13} aria-hidden="true" />{t('Retry')}</button>
                </div>
              )}
              <div className="pg-tools">
                <button type="button" aria-label={t('Move photo {n} earlier', { n: n + 1 })} disabled={locked(p) || n === 0} onClick={() => move(n, -1)}><ChevronLeft size={16} /></button>
                <button type="button" aria-label={t('Make photo {n} the cover', { n: n + 1 })} aria-pressed={n === 0} disabled={locked(p) || n === 0} onClick={() => cover(n)}><Star size={15} /></button>
                {onEdit && <button type="button" aria-label={t('Edit photo {n} in the studio', { n: n + 1 })} disabled={locked(p) || p.role === 'collage'} onClick={() => onEdit(n)}><SlidersHorizontal size={15} /></button>}
                <button type="button" aria-label={t('Move photo {n} later', { n: n + 1 })} disabled={locked(p) || n === photos.length - 1} onClick={() => move(n, 1)}><ChevronRight size={16} /></button>
              </div>
              <select className="pg-role" aria-label={t('What photo {n} shows', { n: n + 1 })} value={p.role} disabled={locked(p)} onChange={(e) => role(n, e.target.value)}>
                {ROLES.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
              </select>
            </li>
          ))}
        </ol>
      )}
      <p className="sr-only" aria-live="polite">{live}</p>
    </div>
  );
}

/** The photos the AI reads (up to 6): the cover first, then Front, Back, Detail, then the rest in order. */
export function photosForAi(photos, max = 6) {
  const rank = (p, n) => (n === 0 ? 0 : p.role === 'front' ? 1 : p.role === 'back' ? 2 : p.role === 'detail' ? 3 : 4);
  return photos.map((p, n) => ({ p, n, r: rank(p, n) })).sort((a, b) => a.r - b.r || a.n - b.n).slice(0, max).map((x) => x.p);
}
