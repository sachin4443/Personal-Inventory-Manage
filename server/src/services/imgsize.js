'use strict';
/* Smaller copies of product photos for the screen (cards, the product page).
   The photo as uploaded is never changed: it stays for zoom and download.
   Copies are made once, on first request, and kept in data/cache/img. Without the optional
   "sharp" package (or if it fails) the original / thumbnail is sent as before. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const files = require('./files');

let sharp = null;
try { sharp = require('sharp'); sharp.concurrency(1); sharp.cache(false); } catch (e) { sharp = null; }

// true sizes: a phone card needs 160–320 px, the product page 480–1080 px; zoom uses the photo as uploaded
const WIDTHS = [160, 240, 320, 480, 720, 1080, 1600];
const FORMATS = ['avif', 'webp', 'jpg'];
const MIME = { avif: 'image/avif', webp: 'image/webp', jpg: 'image/jpeg' };
/** The best format the browser accepts: AVIF, then WebP, else JPEG. */
const formatFor = (accept) => (/image\/avif/.test(accept || '') ? 'avif' : /image\/webp/.test(accept || '') ? 'webp' : 'jpg');
const busy = new Map(); // one conversion per copy at a time
let running = 0; const waiting = [];
const slot = () => new Promise((resolve) => { if (running < 2) { running++; resolve(); } else waiting.push(resolve); });
const free = () => { const n = waiting.shift(); if (n) n(); else running--; };

const cacheDir = () => files.dir(path.join('cache', 'img'));
const keyOf = (rel) => crypto.createHash('sha1').update(String(rel)).digest('hex').slice(0, 20);
const pick = (w) => WIDTHS.find((x) => x >= Number(w)) || WIDTHS[WIDTHS.length - 1];

/** Path of a copy of the photo at `rel`, at most `w` px on the long side, as AVIF / WebP / JPEG; null when it cannot be made. */
async function sized(rel, w, format = 'webp') {
  if (!sharp || !rel) return null;
  const fmt = format === true ? 'webp' : format === false ? 'jpg' : (FORMATS.includes(format) ? format : 'webp');
  const width = pick(w);
  const out = path.join(cacheDir(), `${keyOf(rel)}-${width}.${fmt}`);
  if (fs.existsSync(out)) return out;
  if (busy.has(out)) return busy.get(out);
  const job = (async () => {
    await slot();
    try {
      fs.mkdirSync(cacheDir(), { recursive: true });
      const tmp = `${out}.${process.pid}.${Date.now()}.tmp`;
      let img = sharp(files.abs(rel), { failOn: 'none', limitInputPixels: 120e6 }).rotate()
        .resize({ width, height: width, fit: 'inside', withoutEnlargement: true, kernel: 'lanczos3' }).keepIccProfile();
      // high quality: inscriptions, dates and mint marks must stay sharp
      if (fmt === 'avif') img = img.avif({ quality: width >= 1080 ? 80 : 74, chromaSubsampling: '4:4:4', effort: 4 });
      else if (fmt === 'webp') img = img.webp({ quality: width >= 1080 ? 90 : 84, smartSubsample: true, effort: 4 });
      else img = img.jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: '4:4:4' });
      await img.toFile(tmp);
      if (!fs.existsSync(files.abs(rel))) { fs.unlinkSync(tmp); return null; } // the photo was deleted meanwhile: keep no copy
      fs.renameSync(tmp, out);
      return out;
    } catch (e) {
      return null;
    } finally { free(); busy.delete(out); }
  })();
  busy.set(out, job);
  return job;
}

/** Makes the sizes the shop asks for most (cards, product page, zoom) in the background, one at a time. */
function warm(rel) {
  if (!sharp || !rel) return;
  const jobs = [[480, 'avif'], [720, 'avif'], [1600, 'avif'], [240, 'avif'], [480, 'webp'], [720, 'webp'], [1600, 'webp']];
  (async () => { for (const [w, f] of jobs) { if (!fs.existsSync(files.abs(rel))) return; try { await sized(rel, w, f); } catch (e) { /* made on request instead */ } } })();
}

/** Removes the copies of a photo (when the photo is deleted). */
function drop(rel) {
  if (!rel) return;
  const k = keyOf(rel);
  for (const w of WIDTHS) for (const x of FORMATS) { try { fs.unlinkSync(path.join(cacheDir(), `${k}-${w}.${x}`)); } catch (e) { /* none */ } }
}

module.exports = { sized, warm, drop, available: () => !!sharp, WIDTHS, formatFor, MIME, pick };
