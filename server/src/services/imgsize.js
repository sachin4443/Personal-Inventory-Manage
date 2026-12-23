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

const WIDTHS = [480, 720, 1080, 1600];
const busy = new Map(); // one conversion per copy at a time
let running = 0; const waiting = [];
const slot = () => new Promise((resolve) => { if (running < 2) { running++; resolve(); } else waiting.push(resolve); });
const free = () => { const n = waiting.shift(); if (n) n(); else running--; };

const cacheDir = () => files.dir(path.join('cache', 'img'));
const keyOf = (rel) => crypto.createHash('sha1').update(String(rel)).digest('hex').slice(0, 20);
const pick = (w) => WIDTHS.find((x) => x >= Number(w)) || WIDTHS[WIDTHS.length - 1];

/** Path of a copy of the photo at `rel`, at most `w` px on the long side, as WebP (or JPEG); null when it cannot be made. */
async function sized(rel, w, webp = true) {
  if (!sharp || !rel) return null;
  const width = pick(w);
  const out = path.join(cacheDir(), `${keyOf(rel)}-${width}.${webp ? 'webp' : 'jpg'}`);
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
      img = webp ? img.webp({ quality: width >= 1080 ? 90 : 84, smartSubsample: true, effort: 4 }) : img.jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: '4:4:4' });
      await img.toFile(tmp);
      fs.renameSync(tmp, out);
      return out;
    } catch (e) {
      return null;
    } finally { free(); busy.delete(out); }
  })();
  busy.set(out, job);
  return job;
}

/** Removes the copies of a photo (when the photo is deleted). */
function drop(rel) {
  if (!rel) return;
  const k = keyOf(rel);
  for (const w of WIDTHS) for (const x of ['webp', 'jpg']) { try { fs.unlinkSync(path.join(cacheDir(), `${k}-${w}.${x}`)); } catch (e) { /* none */ } }
}

module.exports = { sized, drop, available: () => !!sharp, WIDTHS };
