/**
 * 369numis AI Smart Photo: checks a product photo and makes the shop's display photo from it.
 *
 * The photo the dealer took is never changed: it is kept as it is (the "original") and uploaded next to the
 * display photo. The display photo is made from it: the item is found on its background, straightened when it is
 * a little tilted, cropped, centred on a standard canvas with even margins, and the plain background around it is
 * made clean white. Everything runs in the browser (canvas), so it works the same on Android, iPhone and computers.
 */

export const PHOTO_MIN = 400;
const WORK_MAX = 3200; // big phone photos are worked on at this size (the original keeps every pixel)
const SCAN = 480; // the size the item is searched at
const CLEAN = [255, 255, 255];
const CANVAS = { landscape: [2000, 1500], portrait: [1500, 2000], square: [1800, 1800] }; // HD for the shop
const MARGIN = 0.07; // empty space around the item on the canvas

function problem(message, soft, checks) {
  const e = new Error(message);
  e.soft = !!soft; // a soft problem can be overridden ("Use this photo anyway")
  e.checks = checks || [];
  return e;
}

export function newKey() {
  try { if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID(); } catch (e) { /* older WebView */ }
  return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

function loadImg(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(problem('This photo could not be read. Please take it again.')); };
    img.src = url;
  });
}

function canvasOf(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}
const ctx2d = (c) => c.getContext('2d', { willReadFrequently: true });
const toBlob = (c, type = 'image/jpeg', q = 0.9) => new Promise((resolve) => c.toBlob(resolve, type, q));

function scaled(src, max) {
  const w = src.naturalWidth || src.width; const h = src.naturalHeight || src.height;
  const k = Math.min(1, max / Math.max(w, h));
  const c = canvasOf(w * k, h * k);
  const g = ctx2d(c); g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  return { c, k: c.width / w };
}

const median = (arr) => { if (!arr.length) return 0; const s = Float64Array.from(arr).sort(); return s[s.length >> 1]; };

/**
 * Finds the item: the plain background is what joins the photo's border with one colour; the item is everything
 * that background does not reach. Works on a small copy of the photo.
 */
function analyse(src) {
  const { c, k } = scaled(src, SCAN);
  const w = c.width; const h = c.height; const n = w * h;
  const d = ctx2d(c).getImageData(0, 0, w, h).data;
  // background colour: median of a thin band along the border
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.03));
  const rs = []; const gs = []; const bs = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (x >= band && x < w - band && y >= band && y < h - band) continue;
    const i = (y * w + x) * 4; rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]);
  }
  const bg = [median(rs), median(gs), median(bs)];
  const dist = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4; const dr = d[i] - bg[0]; const dg = d[i + 1] - bg[1]; const db = d[i + 2] - bg[2];
    dist[p] = Math.sqrt(dr * dr + dg * dg + db * db);
  }
  const bd = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (x < band || x >= w - band || y < band || y >= h - band) bd.push(dist[y * w + x]);
  const mad = median(bd);
  const tol = Math.min(62, Math.max(26, mad * 2.5 + 18));
  const near = bd.filter((x) => x < tol).length / Math.max(1, bd.length);
  const hasBg = near >= 0.6;
  // light, on the whole photo
  let lum = 0; let hi = 0; let lo = 0;
  for (let p = 0; p < n; p++) { const i = p * 4; const L = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; lum += L; if (L > 250) hi++; if (L < 8) lo++; }
  const out = { w, h, k, bg, tol, hasBg, light: { mean: lum / n, hi: hi / n, lo: lo / n }, box: null, cover: 1, touch: [0, 0, 0, 0], angle: 0, elong: 1, fgInBox: 1 };
  if (!hasBg) return out;
  // flood the background in from the border
  const isBg = new Uint8Array(n); const q = new Int32Array(n); let qh = 0; let qt = 0;
  const seed = (p) => { if (!isBg[p] && dist[p] < tol) { isBg[p] = 1; q[qt++] = p; } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (qh < qt) {
    const p = q[qh++]; const x = p % w;
    if (x > 0) seed(p - 1); if (x < w - 1) seed(p + 1);
    if (p >= w) seed(p - w); if (p < n - w) seed(p + w);
  }
  // the item: the biggest connected part that is not background (plus parts nearly as big, e.g. two sides of a set)
  const lab = new Int32Array(n); const areas = [0]; let L = 0;
  for (let s = 0; s < n; s++) {
    if (isBg[s] || lab[s]) continue;
    L++; let a = 0; qh = 0; qt = 0; q[qt++] = s; lab[s] = L;
    while (qh < qt) {
      const p = q[qh++]; a++; const x = p % w;
      const visit = (t) => { if (!isBg[t] && !lab[t]) { lab[t] = L; q[qt++] = t; } };
      if (x > 0) visit(p - 1); if (x < w - 1) visit(p + 1);
      if (p >= w) visit(p - w); if (p < n - w) visit(p + w);
    }
    areas.push(a);
  }
  const biggest = Math.max(0, ...areas);
  if (biggest < n * 0.004) { out.cover = biggest / n; return out; }
  const keep = new Uint8Array(areas.length);
  areas.forEach((a, i) => { if (i && a >= biggest * 0.15) keep[i] = 1; });
  let x0 = w; let y0 = h; let x1 = -1; let y1 = -1; let area = 0; let sx = 0; let sy = 0; let sxx = 0; let syy = 0; let sxy = 0;
  const touch = [0, 0, 0, 0]; // top, right, bottom, left
  for (let p = 0; p < n; p++) {
    if (!keep[lab[p]]) continue;
    const x = p % w; const y = (p - x) / w;
    area++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (y === 0) touch[0]++; if (x === w - 1) touch[1]++; if (y === h - 1) touch[2]++; if (x === 0) touch[3]++;
  }
  const mx = sx / area; const my = sy / area;
  const cxx = sxx / area - mx * mx; const cyy = syy / area - my * my; const cxy = sxy / area - mx * my;
  const tr = cxx + cyy; const det = cxx * cyy - cxy * cxy; const disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const l1 = tr / 2 + disc; const l2 = Math.max(1e-6, tr / 2 - disc);
  out.box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  out.cover = area / n;
  out.fgInBox = area / (out.box.w * out.box.h);
  out.touch = [touch[0] / w, touch[1] / h, touch[2] / w, touch[3] / h];
  out.angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  out.elong = Math.sqrt(l1 / l2);
  return out;
}

/** Sharpness: how much detail the item has (variance of the Laplacian on a grey copy of the item). */
function sharpness(src, box) {
  const sw = box.w; const sh = box.h;
  const k = Math.min(1, 800 / Math.max(sw, sh));
  const c = canvasOf(sw * k, sh * k);
  const g = ctx2d(c); g.drawImage(src, box.x, box.y, sw, sh, 0, 0, c.width, c.height);
  const w = c.width; const h = c.height;
  if (w < 8 || h < 8) return 0;
  const d = g.getImageData(0, 0, w, h).data;
  const grey = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) grey[p] = 0.299 * d[p * 4] + 0.587 * d[p * 4 + 1] + 0.114 * d[p * 4 + 2];
  let s = 0; let s2 = 0; let m = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    const v = 4 * grey[p] - grey[p - 1] - grey[p + 1] - grey[p - w] - grey[p + w];
    s += v; s2 += v * v; m++;
  }
  const mean = s / m;
  return s2 / m - mean * mean;
}

function lightOf(src, box) {
  const k = Math.min(1, 300 / Math.max(box.w, box.h));
  const c = canvasOf(box.w * k, box.h * k);
  const g = ctx2d(c); g.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let lum = 0; let hi = 0; const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) { const L = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; lum += L; if (L > 250) hi++; }
  return { mean: lum / n, hi: hi / n };
}

/** Turns the photo so a slightly tilted item stands straight; the new corners get the background colour. */
function rotate(src, rad, bg) {
  const w = src.width; const h = src.height;
  const cos = Math.abs(Math.cos(rad)); const sin = Math.abs(Math.sin(rad));
  const c = canvasOf(w * cos + h * sin, w * sin + h * cos);
  const g = ctx2d(c);
  g.fillStyle = `rgb(${bg.map(Math.round).join(',')})`; g.fillRect(0, 0, c.width, c.height);
  g.translate(c.width / 2, c.height / 2); g.rotate(rad); g.imageSmoothingQuality = 'high';
  g.drawImage(src, -w / 2, -h / 2);
  return c;
}

/** Makes the plain background around the item clean white (only background joined to the edge is touched). */
function cleanBackground(c, region, bg, tol, expectBg) {
  const g = ctx2d(c);
  const { x, y, w, h } = region;
  if (w < 4 || h < 4) return false;
  const img = g.getImageData(x, y, w, h); const d = img.data; const n = w * h;
  const t = tol * 0.9;
  const near = (p) => { const i = p * 4; const dr = d[i] - bg[0]; const dg = d[i + 1] - bg[1]; const db = d[i + 2] - bg[2]; return dr * dr + dg * dg + db * db < t * t; };
  const m = new Uint8Array(n); const q = new Int32Array(n); let qh = 0; let qt = 0;
  const seed = (p) => { if (!m[p] && near(p)) { m[p] = 1; q[qt++] = p; } };
  for (let xx = 0; xx < w; xx++) { seed(xx); seed((h - 1) * w + xx); }
  for (let yy = 0; yy < h; yy++) { seed(yy * w); seed(yy * w + w - 1); }
  while (qh < qt) {
    const p = q[qh++]; const xx = p % w;
    if (xx > 0) seed(p - 1); if (xx < w - 1) seed(p + 1);
    if (p >= w) seed(p - w); if (p < n - w) seed(p + w);
  }
  // safety: if far more than the expected background was reached, the item has the background's colour at its
  // edge – then nothing is cleaned, so the item itself is never painted over
  if (qt / n > Math.min(0.97, expectBg + 0.12)) return false;
  // soft edge: a 5×5 average of the mask
  const r = 2; const soft = new Float32Array(n); const row = new Float32Array(n);
  for (let yy = 0; yy < h; yy++) { let s = 0; for (let xx = -r; xx <= r; xx++) s += m[yy * w + Math.min(w - 1, Math.max(0, xx))]; for (let xx = 0; xx < w; xx++) { row[yy * w + xx] = s; s += m[yy * w + Math.min(w - 1, xx + r + 1)] - m[yy * w + Math.max(0, xx - r)]; } }
  for (let xx = 0; xx < w; xx++) { let s = 0; for (let yy = -r; yy <= r; yy++) s += row[Math.min(h - 1, Math.max(0, yy)) * w + xx]; for (let yy = 0; yy < h; yy++) { soft[yy * w + xx] = s / 25; s += row[Math.min(h - 1, yy + r + 1) * w + xx] - row[Math.max(0, yy - r) * w + xx]; } }
  for (let p = 0; p < n; p++) {
    const a = m[p] ? Math.max(soft[p], 0.85) : soft[p] * 0.6; // inside the item only the outermost pixels blend a little
    if (a <= 0) continue;
    const i = p * 4;
    d[i] = d[i] + (CLEAN[0] - d[i]) * a; d[i + 1] = d[i + 1] + (CLEAN[1] - d[i + 1]) * a; d[i + 2] = d[i + 2] + (CLEAN[2] - d[i + 2]) * a;
  }
  g.putImageData(img, x, y);
  return true;
}

/**
 * Checks and edits one photo.
 *   strict: problems with sharpness, light or an item cut off stop it (the dealer can still choose to use it).
 *   frame:  {x, y, w, h} as parts (0-1) of the photo where the camera's guide frame was: used when the item cannot be
 *           told apart from a busy background.
 * Returns { key, original, display (File), thumb (Blob), url, originalUrl, meta, checks, warnings }.
 * Throws Error(message) with .soft (can be overridden) and .checks.
 */
export async function smartShot(file, { strict = true, frame = null } = {}) {
  if (file && file.type && !/^image\//.test(file.type)) throw problem('This file is not a photo.');
  if (file && file.size > 30 * 1024 * 1024) throw problem('This photo is bigger than 30 MB.');
  const img = await loadImg(file);
  const W = img.naturalWidth; const H = img.naturalHeight;
  const checks = [];
  const add = (ok, label, detail = '') => checks.push({ ok, label, detail });
  if (Math.min(W, H) < PHOTO_MIN) {
    add(false, 'Photo size', `${W}×${H} px`);
    throw problem(`This photo is too small (${W}×${H} px). Use a clear photo of at least ${PHOTO_MIN}×${PHOTO_MIN} px.`, false, checks);
  }
  add(true, 'Photo size', `${W}×${H} px`);
  // the camera frame is used only when the photo has the proportions of the camera picture it was drawn on
  if (frame && frame.ar && Math.abs(frame.ar - W / H) / (W / H) > 0.03) frame = null;

  let { c: work } = scaled(img, WORK_MAX);
  let a;
  try { a = analyse(work); } catch (e) { throw problem('This photo could not be read pixel by pixel. Please take it again.'); }

  // straighten a slightly tilted item (a long item only: a round coin has no "tilt")
  let rotated = 0;
  if (a.box && a.elong > 1.2) {
    const quarter = Math.PI / 2;
    const dev = a.angle - Math.round(a.angle / quarter) * quarter;
    const deg = dev * 180 / Math.PI;
    if (Math.abs(deg) >= 1 && Math.abs(deg) <= 25) {
      work = rotate(work, -dev, a.bg);
      rotated = -Math.round(deg * 10) / 10;
      a = analyse(work);
    }
  }

  const soft = [];
  // where is the item?
  let crop; let found = 'item';
  const k = a.k; // scan px → work px
  if (a.box && a.cover >= 0.015 && a.cover <= 0.97) {
    const b = { x: a.box.x / k, y: a.box.y / k, w: a.box.w / k, h: a.box.h / k };
    const pad = Math.max(b.w, b.h) * 0.03 + 2;
    const x0 = Math.max(0, b.x - pad); const y0 = Math.max(0, b.y - pad);
    const x1 = Math.min(work.width, b.x + b.w + pad); const y1 = Math.min(work.height, b.y + b.h + pad);
    crop = { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
    add(true, 'Item found', `${Math.round(a.cover * 100)}% of the photo`);
    const cut = a.touch.map((t) => t > 0.18);
    if (cut.some(Boolean)) {
      add(false, 'Whole item in the photo', 'an edge of the item touches the border');
      soft.push('Part of the item seems to be outside the photo. Keep the whole item inside the frame, with a little space around it.');
    } else add(true, 'Whole item in the photo');
  } else if (a.hasBg && a.cover < 0.015) {
    add(false, 'Item found', 'the item is too small or missing');
    soft.push('No item was found in the photo. Move closer, so the item fills most of the frame.');
    crop = { x: 0, y: 0, w: work.width, h: work.height }; found = 'none';
  } else if (frame && frame.w > 0.2 && frame.h > 0.2) {
    // busy background: use the guide frame the dealer lined the item up in
    crop = { x: Math.round(frame.x * work.width), y: Math.round(frame.y * work.height), w: Math.round(frame.w * work.width), h: Math.round(frame.h * work.height) };
    add(true, 'Item found', 'cropped to the camera frame (busy background)'); found = 'frame';
  } else {
    crop = { x: 0, y: 0, w: work.width, h: work.height };
    add(true, 'Item found', 'the item fills the photo – kept whole'); found = 'full';
  }

  // sharpness and light of the item itself
  const sharp = sharpness(work, crop);
  const light = lightOf(work, crop);
  if (sharp < 12) { add(false, 'Sharp', 'the photo looks blurred'); soft.push('The photo looks blurred. Hold the phone still, tap on the item to focus, and take it again.'); } else if (sharp < 30) add(true, 'Sharp', 'a little soft'); else add(true, 'Sharp');
  if (light.mean < 55) { add(false, 'Light', 'too dark'); soft.push('The photo is too dark. Take it in better light (near a window, or turn on a light).'); } else if (light.hi > 0.3 && light.mean > 225) { add(false, 'Light', 'too bright / glare'); soft.push('There is too much light or glare on the item. Move away from direct light and take it again.'); } else add(true, 'Light');

  const warnings = [];
  if (soft.length) {
    if (strict) throw problem(soft[0], true, checks);
    warnings.push(...soft);
  }

  // the display photo: item centred on a standard canvas with even margins
  const ar = crop.w / crop.h;
  const [cw, ch] = ar > 1.15 ? CANVAS.landscape : ar < 0.87 ? CANVAS.portrait : CANVAS.square;
  const innerW = cw * (1 - 2 * MARGIN); const innerH = ch * (1 - 2 * MARGIN);
  const s = Math.min(innerW / crop.w, innerH / crop.h, 2);
  const dw = Math.round(crop.w * s); const dh = Math.round(crop.h * s);
  const dx = Math.round((cw - dw) / 2); const dy = Math.round((ch - dh) / 2);
  const out = canvasOf(cw, ch);
  const g = ctx2d(out);
  g.fillStyle = `rgb(${CLEAN.join(',')})`; g.fillRect(0, 0, cw, ch);
  g.imageSmoothingQuality = 'high';
  g.drawImage(work, crop.x, crop.y, crop.w, crop.h, dx, dy, dw, dh);
  let cleaned = false;
  if (a.hasBg && found === 'item') {
    const boxArea = (a.box.w / k) * (a.box.h / k);
    const expectBg = 1 - (a.fgInBox * boxArea) / (crop.w * crop.h);
    cleaned = cleanBackground(out, { x: dx, y: dy, w: dw, h: dh }, a.bg, a.tol, expectBg);
  }
  const enhanced = enhance(out, { x: dx, y: dy, w: dw, h: dh }, s, a.hasBg ? a.bg : null);
  const displayBlob = await toBlob(out, 'image/jpeg', 0.93);
  const thumb = await toBlob(scaled(out, 360).c, 'image/jpeg', 0.78);
  const base = (file.name || 'photo').replace(/\.[^.]+$/, '');
  const display = new File([displayBlob], base + '_369.jpg', { type: 'image/jpeg' });
  const original = file instanceof File ? file : new File([file], base + '.jpg', { type: file.type || 'image/jpeg' });
  const meta = {
    smart: 1, source: [W, H], out: [cw, ch], found, rotated, cleaned, enhanced,
    crop: [crop.x, crop.y, crop.w, crop.h].map((x) => Math.round(x / (work.width / W))),
    sharp: Math.round(sharp), light: Math.round(light.mean)
  };
  return {
    key: newKey(), original, display, thumb, meta, checks, warnings,
    url: URL.createObjectURL(display), originalUrl: URL.createObjectURL(original)
  };
}

/**
 * Makes the display photo look its best without changing what is on the item: even light and true colours
 * (levels per colour, set from the item itself, so a yellow room light turns neutral), a little more colour,
 * and sharper edges (unsharp mask). Only the item area is touched; the original photo is never changed.
 */
function enhance(c, r, scale, bgColor) {
  const x0 = Math.max(0, Math.round(r.x)); const y0 = Math.max(0, Math.round(r.y));
  const w = Math.min(c.width - x0, Math.round(r.w)); const h = Math.min(c.height - y0, Math.round(r.h));
  if (w < 20 || h < 20) return false;
  const g = ctx2d(c);
  const img = g.getImageData(x0, y0, w, h); const d = img.data;
  // 1. true colours: the table / paper under the item should be neutral – its colour cast is taken out (at most ±15%)
  let wb = [1, 1, 1];
  if (bgColor) {
    const m = (bgColor[0] + bgColor[1] + bgColor[2]) / 3;
    if (m > 60) wb = bgColor.map((v) => Math.max(0.87, Math.min(1.15, m / Math.max(1, v))));
  }
  // 2. even light: levels from the item's own brightness (same for every colour, so the item's colours stay)
  const hist = new Uint32Array(256); let n = 0;
  for (let i = 0; i < d.length; i += 16) { hist[Math.round(0.299 * d[i] * wb[0] + 0.587 * d[i + 1] * wb[1] + 0.114 * d[i + 2] * wb[2]) & 255]++; n++; }
  const pct = (p) => { let a = 0; for (let v = 0; v < 256; v++) { a += hist[v]; if (a >= n * p) return v; } return 255; };
  const lo = pct(0.004); const hi = pct(0.996);
  const k = Math.min(1.5, 255 / Math.max(1, hi - lo));
  const half = ((hi - lo) * k) / 2;
  const mid = Math.max(half, Math.min(255 - half, (hi + lo) / 2 + (k * (hi - lo) >= 254 ? 127.5 - (hi + lo) / 2 : 0)));
  const lut = [0, 1, 2].map((ch) => {
    const t = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) t[v] = mid + (v * wb[ch] - (hi + lo) / 2) * k;
    return t;
  });
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] >= 250 && d[i + 1] >= 250 && d[i + 2] >= 250) continue; // the clean white background stays pure white
    let R = lut[0][d[i]]; let G = lut[1][d[i + 1]]; let B = lut[2][d[i + 2]];
    // 2. a little more colour (8%), never on near-white paper
    const L = 0.299 * R + 0.587 * G + 0.114 * B;
    if (L < 235) { R = L + (R - L) * 1.08; G = L + (G - L) * 1.08; B = L + (B - L) * 1.08; }
    d[i] = R; d[i + 1] = G; d[i + 2] = B;
  }
  // 3. sharper edges: unsharp mask (stronger when the photo was enlarged to fit)
  const src = canvasOf(w, h); ctx2d(src).putImageData(img, 0, 0);
  const blur = canvasOf(w, h); const bg = ctx2d(blur);
  const radius = Math.max(0.8, Math.min(2.2, 1.1 * Math.max(1, scale)));
  try { bg.filter = `blur(${radius}px)`; } catch (e) { /* old browser */ }
  bg.drawImage(src, 0, 0);
  const bd = bg.getImageData(0, 0, w, h).data;
  const amount = scale > 1.2 ? 0.75 : 0.55;
  if (bg.filter && bg.filter !== 'none') {
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] >= 250 && d[i + 1] >= 250 && d[i + 2] >= 250) continue;
      for (let ch = 0; ch < 3; ch++) {
        const diff = d[i + ch] - bd[i + ch];
        if (diff > 3 || diff < -3) d[i + ch] = d[i + ch] + diff * amount; // small differences are noise: left alone
      }
    }
  }
  g.putImageData(img, x0, y0);
  return true;
}

export function releaseShot(shot) {
  if (!shot) return;
  try { URL.revokeObjectURL(shot.url); URL.revokeObjectURL(shot.originalUrl); } catch (e) { /* ignore */ }
}

/**
 * A product photo exactly as the phone took it (no AI editing): only checked for size, with a small thumbnail made
 * for lists. A very big file (over 12 MB) or an unusual format is saved as a high-quality JPEG instead.
 */
export async function plainShot(file) {
  if (file && file.type && !/^image\//.test(file.type)) throw problem('This file is not a photo.');
  if (file && file.size > 30 * 1024 * 1024) throw problem('This photo is bigger than 30 MB.');
  const img = await loadImg(file);
  const W = img.naturalWidth; const H = img.naturalHeight;
  if (Math.min(W, H) < PHOTO_MIN) throw problem(`This photo is too small (${W}×${H} px). Use a clear photo of at least ${PHOTO_MIN}×${PHOTO_MIN} px.`);
  const base = (file.name || 'photo').replace(/\.[^.]+$/, '') || 'photo';
  let display = file instanceof File ? file : new File([file], base + '.jpg', { type: file.type || 'image/jpeg' });
  if (!/^image\/(jpeg|png|webp)$/.test(display.type) || display.size > 12 * 1024 * 1024) {
    display = new File([await toBlob(scaled(img, 4000).c, 'image/jpeg', 0.92)], base + '.jpg', { type: 'image/jpeg' });
  }
  const thumb = await toBlob(scaled(img, 360).c, 'image/jpeg', 0.8);
  return { key: newKey(), display, thumb, original: null, meta: {}, checks: [], warnings: [], url: URL.createObjectURL(display) };
}
