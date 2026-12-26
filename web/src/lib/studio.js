/* 369numis AI Camera Studio – the picture work, all on the phone (nothing is sent anywhere):
   edits (rotate, straighten, crop, brightness, contrast, warmth, background colour), collages, the bottom-left
   369NUMIS watermark and quick photo checks (blur, dark, the same photo twice). Every function makes a NEW picture:
   the original photo is never changed. */

const MAX = 4000; // longest side of an edited copy (originals keep every pixel)

export function loadImage(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('This photo could not be opened.')); };
    img.src = url;
  });
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const ctx = (c) => c.getContext('2d', { willReadFrequently: true });
export const toBlob = (c, q = 0.95) => new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', q));

export const NO_EDITS = { rotate: 0, straighten: 0, crop: { l: 0, t: 0, r: 0, b: 0 }, brightness: 0, contrast: 0, warmth: 0, bg: '' };
export const BACKGROUNDS = { '': 'As photographed', white: '#FFFFFF', ivory: '#F7F4EC', black: '#0B0B0B', navy: '#14243A', green: '#0E4A38' };
export const isEdited = (o) => !!o && (o.rotate || o.straighten || o.brightness || o.contrast || o.warmth || o.bg || o.crop.l || o.crop.t || o.crop.r || o.crop.b);

/**
 * One edited copy of a picture. ops: { rotate (0/90/180/270), straighten (−15…15°), crop {l,t,r,b} (0…0.45 of each side),
 * brightness / contrast / warmth (−50…50), bg (a BACKGROUNDS key: replaces the plain white background of a studio photo) }.
 * maxSide: for the live preview (small) or the saved copy (big).
 */
export function render(img, ops = NO_EDITS, maxSide = MAX) {
  const o = { ...NO_EDITS, ...ops, crop: { ...NO_EDITS.crop, ...(ops.crop || {}) } };
  const W = img.naturalWidth || img.width; const H = img.naturalHeight || img.height;
  const s = Math.min(1, maxSide / Math.max(W, H));
  const quarter = ((o.rotate % 360) + 360) % 360;
  const swap = quarter === 90 || quarter === 270;
  const rad = (quarter + Number(o.straighten || 0)) * Math.PI / 180;
  // turned picture on a canvas big enough for it (straighten fills the corners with the background colour)
  const w0 = W * s; const h0 = H * s;
  const fw = swap ? h0 : w0; const fh = swap ? w0 : h0;
  const st = Math.abs(Number(o.straighten || 0)) * Math.PI / 180;
  const cw = fw * Math.cos(st) + fh * Math.sin(st); const ch = fh * Math.cos(st) + fw * Math.sin(st);
  const turned = canvas(cw, ch); const g = ctx(turned);
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, turned.width, turned.height);
  g.imageSmoothingQuality = 'high';
  g.translate(turned.width / 2, turned.height / 2); g.rotate(rad); g.drawImage(img, -w0 / 2, -h0 / 2, w0, h0);
  // crop
  const c = o.crop; const cl = Math.min(0.45, Math.max(0, c.l)); const cr = Math.min(0.45, Math.max(0, c.r)); const ct = Math.min(0.45, Math.max(0, c.t)); const cb = Math.min(0.45, Math.max(0, c.b));
  const sx = turned.width * cl; const sy = turned.height * ct;
  const sw = turned.width * (1 - cl - cr); const sh = turned.height * (1 - ct - cb);
  const out = canvas(sw, sh); const og = ctx(out);
  og.drawImage(turned, sx, sy, sw, sh, 0, 0, out.width, out.height);
  if (o.brightness || o.contrast || o.warmth || o.bg) tone(out, o);
  return out;
}

/** Brightness, contrast and warmth; a chosen background colour replaces the pure white background around the item. */
function tone(c, o) {
  const g = ctx(c); const img = g.getImageData(0, 0, c.width, c.height); const d = img.data;
  const b = Number(o.brightness || 0) * 1.6; const k = (100 + Number(o.contrast || 0)) / 100; const wm = Number(o.warmth || 0) * 0.5;
  const bg = o.bg && BACKGROUNDS[o.bg] && o.bg !== 'white' ? hex(BACKGROUNDS[o.bg]) : null;
  const plain = bg ? backgroundMask(d, c.width, c.height) : null;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    if (plain && plain[p]) { d[i] = bg[0]; d[i + 1] = bg[1]; d[i + 2] = bg[2]; continue; }
    d[i] = (d[i] - 128) * k + 128 + b + wm;
    d[i + 1] = (d[i + 1] - 128) * k + 128 + b;
    d[i + 2] = (d[i + 2] - 128) * k + 128 + b - wm;
  }
  g.putImageData(img, 0, 0);
}
const hex = (h) => [1, 3, 5].map((n) => parseInt(h.slice(n, n + 2), 16));
/** The near-white background joined to the picture's border (flood fill), so white inside the item is never replaced. */
function backgroundMask(d, w, h) {
  const m = new Uint8Array(w * h); const white = (p) => d[p * 4] >= 246 && d[p * 4 + 1] >= 246 && d[p * 4 + 2] >= 246;
  const stack = [];
  for (let x = 0; x < w; x++) { stack.push(x, (h - 1) * w + x); }
  for (let y = 0; y < h; y++) { stack.push(y * w, y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop();
    if (m[p] || !white(p)) continue;
    m[p] = 1;
    const x = p % w;
    if (x > 0) stack.push(p - 1);
    if (x < w - 1) stack.push(p + 1);
    if (p >= w) stack.push(p - w);
    if (p < w * (h - 1)) stack.push(p + w);
  }
  return m;
}

/** The bottom-left 369NUMIS mark on a copy (small, see-through, never over the middle of the item). */
export function watermark(c, text = '369NUMIS') {
  if (!text) return c;
  const g = ctx(c); const m = Math.min(c.width, c.height);
  const size = Math.max(12, Math.round(m * 0.032)); const pad = Math.round(size * 0.55); const margin = Math.round(m * 0.025);
  g.save();
  g.font = `600 ${size}px "Cormorant Garamond", Georgia, serif`;
  try { g.letterSpacing = `${Math.round(size * 0.12)}px`; } catch (e) { /* older browsers */ }
  const tw = g.measureText(text).width;
  const bw = tw + pad * 2; const bh = size + pad * 1.2;
  const x = margin; const y = c.height - margin - bh;
  g.globalAlpha = 0.55; g.fillStyle = '#14243A';
  const r = bh / 2;
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + bw, y, x + bw, y + bh, r); g.arcTo(x + bw, y + bh, x, y + bh, r); g.arcTo(x, y + bh, x, y, r); g.arcTo(x, y, x + bw, y, r); g.closePath(); g.fill();
  g.globalAlpha = 0.92; g.fillStyle = '#D4AF65'; g.textBaseline = 'middle';
  g.fillText(text, x + pad, y + bh / 2 + 1);
  g.restore();
  return c;
}

export const LAYOUTS = { side: 'Side by side', stack: 'One above the other', feature: 'Front large, others small', grid: 'Grid of four' };
/** A collage of 2–4 pictures (front and back stitched, or with details), each shown whole on the chosen background. */
export function collage(imgs, layout = 'side', bg = '#FFFFFF') {
  const n = Math.min(4, imgs.length);
  const W = 2400; const gap = 36;
  const cells = [];
  let H;
  if (layout === 'stack') { H = W * 1.15; const ch = (H - gap * (n + 1)) / n; for (let k = 0; k < n; k++) cells.push([gap, gap + k * (ch + gap), W - gap * 2, ch]); }
  else if (layout === 'feature' && n > 1) { H = W * 0.62; const bigW = (W - gap * 3) * 0.64; const smallW = W - gap * 3 - bigW; const sh = (H - gap * n) / (n - 1);
    cells.push([gap, gap, bigW, H - gap * 2]); for (let k = 1; k < n; k++) cells.push([gap * 2 + bigW, gap + (k - 1) * (sh + gap), smallW, sh]); }
  else if (layout === 'grid') { H = W; const cw = (W - gap * 3) / 2; for (let k = 0; k < 4; k++) cells.push([gap + (k % 2) * (cw + gap), gap + Math.floor(k / 2) * (cw + gap), cw, cw]); }
  else { H = W * 0.52; const cw = (W - gap * (n + 1)) / n; for (let k = 0; k < n; k++) cells.push([gap + k * (cw + gap), gap, cw, H - gap * 2]); }
  const c = canvas(W, H); const g = ctx(c);
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
  imgs.slice(0, cells.length).forEach((img, k) => {
    const [x, y, w, h] = cells[k];
    const iw = img.naturalWidth || img.width; const ih = img.naturalHeight || img.height;
    const s = Math.min(w / iw, h / ih);
    g.drawImage(img, x + (w - iw * s) / 2, y + (h - ih * s) / 2, iw * s, ih * s);
  });
  return c;
}

/** Quick checks of a picture: { dark, blurry, hash } (hash: to spot the same photo added twice). */
export function quickCheck(img) {
  const W = img.naturalWidth || img.width; const H = img.naturalHeight || img.height;
  const s = Math.min(1, 320 / Math.max(W, H));
  const c = canvas(W * s, H * s); const g = ctx(c); g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const w = c.width; const h = c.height; const L = new Float32Array(w * h);
  let sum = 0;
  for (let p = 0; p < w * h; p++) { L[p] = 0.299 * d[p * 4] + 0.587 * d[p * 4 + 1] + 0.114 * d[p * 4 + 2]; sum += L[p]; }
  const mean = sum / (w * h);
  // sharpness: variance of the Laplacian
  let n = 0; let m1 = 0; let m2 = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x; const v = 4 * L[p] - L[p - 1] - L[p + 1] - L[p - w] - L[p + w];
    n++; m1 += v; m2 += v * v;
  }
  const lapVar = n ? m2 / n - (m1 / n) ** 2 : 0;
  // difference hash 9×8
  const hc = canvas(9, 8); const hg = ctx(hc); hg.drawImage(img, 0, 0, 9, 8);
  const hd = hg.getImageData(0, 0, 9, 8).data; let hash = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const a = (y * 9 + x) * 4; const b = a + 4; hash += (hd[a] + hd[a + 1] + hd[a + 2]) > (hd[b] + hd[b + 1] + hd[b + 2]) ? '1' : '0'; }
  return { dark: mean < 55, blurry: lapVar < 40, hash };
}
export const sameHash = (a, b) => { if (!a || !b) return false; let d = 0; for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) d++; return d <= 4; };

/** A smart-photo record (as used by the gallery and the upload) for an edited copy; the original stays as it was. */
export async function shotFrom(c, { key, original, name = 'photo', meta = {} }) {
  const blob = await toBlob(c, 0.95);
  const display = new File([blob], name.replace(/\.[^.]+$/, '') + '_369.jpg', { type: 'image/jpeg' });
  const small = canvas(Math.min(360, c.width), Math.min(360, c.width) * c.height / c.width);
  ctx(small).drawImage(c, 0, 0, small.width, small.height);
  const thumb = await toBlob(small, 0.8);
  return { key, original: original || null, display, thumb, meta, checks: [], warnings: [], url: URL.createObjectURL(display) };
}
