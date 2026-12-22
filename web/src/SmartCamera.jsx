import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Images, RotateCcw, Check, X, Sparkles, RefreshCw, AlertTriangle, CheckCircle2, ImagePlus, CloudUpload } from 'lucide-react';
import { smartShot, releaseShot } from './smartphoto';
import { pushBackHandler } from './ui';
import { isApp } from './native';

/**
 * 369numis AI Smart Camera: the camera opens inside the app with a guide frame. After the photo is taken it is
 * checked and edited automatically, and saved (the edited photo for the shop + the untouched original) without
 * another tap. The dealer can look at the edited or the original photo, retake it, or take the next one.
 *
 *   onShot(shot, onProgress) → Promise<saved | null>   saves one photo (uploads it, or keeps it for a new item)
 *   onRemove(saved)          → Promise                 removes a saved photo again (Retake / Remove and recapture)
 *   onClose(count)                                     the camera is closed (count = photos kept)
 */
const SHAPES = [
  { value: 'note', label: 'Note', ar: 2.15 },
  { value: 'coin', label: 'Coin', ar: 1 },
  { value: 'free', label: 'Other', ar: 4 / 3 }
];

export default function SmartCamera({ onShot, onRemove, onClose, title = 'Add product photo', multiple = true }) {
  const videoRef = useRef(null); const boxRef = useRef(null); const streamRef = useRef(null);
  const camInput = useRef(null); const galInput = useRef(null);
  const [cam, setCam] = useState('starting'); // starting | live | none
  const [camError, setCamError] = useState('');
  const [shape, setShape] = useState(() => { try { return localStorage.getItem('sh_cam_shape') || 'note'; } catch (e) { return 'note'; } });
  const [step, setStep] = useState('live'); // live | busy | problem | result
  const [prob, setProb] = useState(null); // { message, soft, checks, file, frame }
  const [shot, setShot] = useState(null);
  const [showOrig, setShowOrig] = useState(false);
  const [up, setUp] = useState(null); // { state: 'up' | 'done' | 'failed', pct, attempt, saved, error }
  const [count, setCount] = useState(0);
  const shotsRef = useRef([]);

  // the camera stream
  useEffect(() => {
    let stopped = false;
    async function start() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setCam('none'); setCamError('This browser cannot open the camera inside the page.'); return; }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
        if (stopped) { s.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = s;
        // sharp photos: keep focusing on what is in front of the lens, where the phone allows it
        try { const t = s.getVideoTracks()[0]; const c = t.getCapabilities ? t.getCapabilities() : {}; if (c.focusMode && c.focusMode.includes('continuous')) await t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) { /* not offered */ }
        if (videoRef.current) { videoRef.current.srcObject = s; await videoRef.current.play().catch(() => {}); }
        setCam('live');
      } catch (e) {
        setCam('none');
        // an older Android app (before 3.1) cannot open the camera inside the page: its own camera still works
        setCamError(e && e.name === 'NotAllowedError'
          ? (isApp() ? 'Update the 369numis app (369numis.shop/download/android) to use the camera with the frame – or allow the camera permission.' : 'Camera permission was not given.')
          : 'The camera could not be opened here.');
      }
    }
    start();
    return () => { stopped = true; if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop()); };
  }, []);
  useEffect(() => () => shotsRef.current.filter((x) => !x.kept).forEach(releaseShot), []); // kept ones belong to the page now
  useEffect(() => { try { localStorage.setItem('sh_cam_shape', shape); } catch (e) { /* ignore */ } }, [shape]);
  // Android Back / Escape: from a result or problem back to the camera, from the camera close it
  const backRef = useRef(null);
  backRef.current = () => { if (step === 'problem' || (step === 'result' && up && up.state !== 'up')) next(); else close(); };
  useEffect(() => {
    const fn = () => backRef.current();
    const remove = pushBackHandler(fn);
    const k = (e) => { if (e.key === 'Escape') fn(); };
    window.addEventListener('keydown', k);
    return () => { remove(); window.removeEventListener('keydown', k); };
  }, []);

  const ar = (SHAPES.find((s) => s.value === shape) || SHAPES[0]).ar;

  /** The guide frame, as parts (0-1) of the camera picture. */
  function frameOfVideo() {
    const v = videoRef.current; const box = boxRef.current;
    if (!v || !box || !v.videoWidth) return null;
    const cw = box.clientWidth; const ch = box.clientHeight;
    const k = Math.max(cw / v.videoWidth, ch / v.videoHeight); // object-fit: cover
    const ox = (cw - v.videoWidth * k) / 2; const oy = (ch - v.videoHeight * k) / 2;
    const f = box.querySelector('.scam-frame').getBoundingClientRect(); const b = box.getBoundingClientRect();
    const fx = (f.left - b.left - ox) / k; const fy = (f.top - b.top - oy) / k;
    return { x: Math.max(0, fx / v.videoWidth), y: Math.max(0, fy / v.videoHeight), w: Math.min(1, f.width / k / v.videoWidth), h: Math.min(1, f.height / k / v.videoHeight), ar: v.videoWidth / v.videoHeight };
  }

  async function capture() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const frame = frameOfVideo();
    let blob = null;
    // a full-resolution photo from the camera where the phone offers it, else the video picture
    try {
      if (window.ImageCapture && streamRef.current) {
        const ic = new window.ImageCapture(streamRef.current.getVideoTracks()[0]);
        // the camera's full photo resolution (often 12 MP or more), not the smaller preview picture
        let opts;
        try { const pc = await ic.getPhotoCapabilities(); if (pc && pc.imageWidth && pc.imageWidth.max) opts = { imageWidth: pc.imageWidth.max, imageHeight: pc.imageHeight.max }; } catch (e) { opts = undefined; }
        try { blob = await ic.takePhoto(opts); } catch (e) { blob = await ic.takePhoto(); }
      }
    } catch (e) { blob = null; }
    if (!blob) {
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
      blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
    }
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const file = new File([blob], `IMG_${stamp}.jpg`, { type: blob.type || 'image/jpeg' });
    process(file, frame);
  }

  async function process(file, frame, force = false) {
    setStep('busy'); setProb(null); setShowOrig(false);
    let s;
    try {
      s = await smartShot(file, { strict: !force, frame });
    } catch (e) {
      setProb({ message: e.message, soft: e.soft, checks: e.checks || [], file, frame });
      setStep('problem');
      return;
    }
    shotsRef.current.push(s);
    setShot(s); setStep('result');
    save(s);
  }

  async function save(s) {
    setUp({ state: 'up', pct: 0, attempt: 0 });
    try {
      const saved = await onShot(s, (p) => setUp((u) => ({ ...u, ...p, state: 'up' })));
      if (saved && saved.pending) s.kept = true;
      setUp({ state: 'done', saved });
      setCount((n) => n + 1);
    } catch (e) {
      setUp({ state: 'failed', error: e.message || String(e) });
    }
  }

  async function retake() {
    if (up && up.state === 'done' && onRemove) {
      try { await onRemove(up.saved); setCount((n) => Math.max(0, n - 1)); } catch (e) { /* stays saved; nothing else to do */ }
    }
    next();
  }
  function next() { setShot(null); setUp(null); setProb(null); setStep('live'); }
  function close() {
    if (up && up.state === 'up') return; // wait for the upload
    onClose && onClose(count);
  }
  function picked(e, frame) {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (f) process(f, frame);
  }

  const uploading = up && up.state === 'up';
  // on <body>: glass cards (backdrop-filter) would otherwise trap a full-screen layer inside them
  return createPortal(
    <div className="scam" role="dialog" aria-label={title}>
      <div className="scam-top">
        <button type="button" className="scam-x" onClick={close} aria-label="Close camera" disabled={uploading}><X size={22} /></button>
        <div className="scam-title"><Sparkles size={16} />{title}</div>
        <div className="scam-count">{count ? `${count} saved` : ''}</div>
      </div>

      {/* live camera with the guide frame */}
      <div className={'scam-view' + (step === 'live' ? '' : ' hidden')} ref={boxRef}>
        <video ref={videoRef} playsInline muted autoPlay className={cam === 'live' ? '' : 'off'} />
        {cam !== 'none' && (
          <div className="scam-guide">
            <div className={'scam-frame' + (shape === 'coin' ? ' round' : '')} style={{ aspectRatio: String(ar) }}>
              <i className="c1" /><i className="c2" /><i className="c3" /><i className="c4" />
            </div>
            <p className="scam-hint">Place the {shape === 'coin' ? 'coin' : shape === 'note' ? 'note' : 'item'} inside the frame, on a plain background</p>
          </div>
        )}
        {cam === 'starting' && <div className="scam-msg"><span className="spin" />Opening the camera…</div>}
        {cam === 'none' && (
          <div className="scam-msg">
            <Camera size={34} />
            <b>{camError}</b>
            <span>Use the phone camera or pick a photo – it is checked and edited the same way.</span>
            <button type="button" className="btn" onClick={() => camInput.current.click()}><Camera size={18} />Phone camera</button>
          </div>
        )}
      </div>

      {step === 'live' && (
        <div className="scam-bar">
          <div className="scam-shapes" role="radiogroup" aria-label="Item shape">
            {SHAPES.map((s) => <button type="button" key={s.value} role="radio" aria-checked={shape === s.value} className={shape === s.value ? 'on' : ''} onClick={() => setShape(s.value)}>{s.label}</button>)}
          </div>
          <div className="scam-row">
            <button type="button" className="scam-side" onClick={() => galInput.current.click()} aria-label="Pick from gallery"><Images size={22} /><span>Gallery</span></button>
            <button type="button" className="scam-shoot" onClick={() => (cam === 'live' ? capture() : camInput.current.click())} aria-label="Take photo"><span /></button>
            <button type="button" className="scam-side" onClick={() => camInput.current.click()} aria-label="Phone camera, full quality"><Camera size={22} /><span>HD camera</span></button>
          </div>
        </div>
      )}

      {step === 'busy' && (
        <div className="scam-busy"><div className="scam-ai"><Sparkles size={26} /></div><b>AI is checking and editing the photo…</b><span>Finding the item, straightening, cropping and centring it</span></div>
      )}

      {step === 'problem' && prob && (
        <div className="scam-result">
          <div className="scam-problem">
            <AlertTriangle size={30} />
            <b>Please take another photo</b>
            <p>{prob.message}</p>
            {prob.checks.length > 0 && <Checks list={prob.checks} />}
          </div>
          <div className="scam-actions">
            <button type="button" className="btn" onClick={next}><RotateCcw size={18} />Retake photo</button>
            {prob.soft && <button type="button" className="btn secondary" onClick={() => process(prob.file, prob.frame, true)}>Use this photo anyway</button>}
          </div>
        </div>
      )}

      {step === 'result' && shot && (
        <div className="scam-result">
          <div className="scam-preview">
            <img src={showOrig ? shot.originalUrl : shot.url} alt={showOrig ? 'Original photo' : 'Edited photo'} />
            <div className="scam-toggle" role="tablist">
              <button type="button" role="tab" aria-selected={!showOrig} className={!showOrig ? 'on' : ''} onClick={() => setShowOrig(false)}><Sparkles size={14} />Edited</button>
              <button type="button" role="tab" aria-selected={showOrig} className={showOrig ? 'on' : ''} onClick={() => setShowOrig(true)}>Original</button>
            </div>
          </div>
          <Checks list={shot.checks} extra={[
            shot.meta.rotated ? `Straightened ${Math.abs(shot.meta.rotated)}°` : '',
            shot.meta.found === 'item' ? 'Cropped and centred' : shot.meta.found === 'frame' ? 'Cropped to the frame' : '',
            shot.meta.cleaned ? 'Clean background' : '',
            shot.meta.enhanced ? 'HD: light, colour, sharpness' : '',
            'Original kept untouched'
          ].filter(Boolean)} />
          {shot.warnings.length > 0 && <p className="scam-warn"><AlertTriangle size={14} />{shot.warnings[0]}</p>}
          <div className={'scam-up ' + (up ? up.state : '')} role="status">
            {up && up.state === 'up' && <><CloudUpload size={16} />{up.waiting ? `Connection lost – trying again (${up.attempt})…` : `Saving${up.attempt ? ` (try ${up.attempt + 1})` : ''}… ${Math.round((up.pct || 0) * 100)}%`}<i style={{ width: `${Math.round((up.pct || 0) * 100)}%` }} /></>}
            {up && up.state === 'done' && <><CheckCircle2 size={16} />{up.saved && up.saved.pending ? 'Ready – saved with the item' : 'Saved: edited photo + original'}</>}
            {up && up.state === 'failed' && <><AlertTriangle size={16} />{up.error}</>}
          </div>
          <div className="scam-actions">
            {up && up.state === 'failed' && <button type="button" className="btn" onClick={() => save(shot)}><RefreshCw size={18} />Try again</button>}
            <button type="button" className="btn secondary" disabled={uploading} onClick={retake}><RotateCcw size={18} />{up && up.state === 'done' ? 'Remove & retake' : 'Retake'}</button>
            {multiple && <button type="button" className="btn secondary" disabled={uploading} onClick={next}><ImagePlus size={18} />Next photo</button>}
            <button type="button" className="btn" disabled={uploading || (up && up.state === 'failed')} onClick={close}><Check size={18} />Done</button>
          </div>
        </div>
      )}

      <input ref={camInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => picked(e, null)} />
      <input ref={galInput} type="file" accept="image/*" hidden onChange={(e) => picked(e, null)} />
    </div>,
    document.body
  );
}

function Checks({ list, extra = [] }) {
  return (
    <ul className="scam-checks">
      {list.map((c) => <li key={c.label} className={c.ok ? 'ok' : 'bad'}>{c.ok ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}<b>{c.label}</b>{c.detail && <span>{c.detail}</span>}</li>)}
      {extra.map((x) => <li key={x} className="ok"><Sparkles size={15} /><b>{x}</b></li>)}
    </ul>
  );
}
