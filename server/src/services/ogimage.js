'use strict';
/* Link-preview pictures (og:image / twitter:image), 1200 × 630 JPEG, made from real product photos:
   - the site cover: up to four product photos side by side on the brand background, with the logo and name;
   - one per product: its front (and back) photo, whole and uncropped, on a matte, with the name and price.
   Made once and kept in data/cache/og (a new photo, name or price makes a new file). Without the optional
   "sharp" package nothing is made and the page keeps its old preview picture (the logo or the first photo). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const files = require('./files');

let sharp = null;
try { sharp = require('sharp'); } catch (e) { sharp = null; }

const W = 1200; const H = 630;
const dir = () => files.dir(path.join('cache', 'og'));
const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; };
const busy = new Map();

/** A photo fitted whole (no crop) into w × h, on a transparent background. */
async function fit(abs, w, h) {
  return sharp(abs, { failOn: 'none' }).rotate().resize(w, h, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
}

function textSvg(lines, { w, h, color }) {
  // lines: [{ text, size, weight, y, x?, anchor? }]
  const t = lines.map((l) => `<text x="${l.x ?? 0}" y="${l.y}" font-family="Inter, 'Segoe UI', Arial, 'Noto Sans', sans-serif" font-size="${l.size}" font-weight="${l.weight || 400}" fill="${l.color || color}" text-anchor="${l.anchor || 'start'}">${esc(l.text)}</text>`).join('');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${t}</svg>`);
}

async function make(key, build) {
  if (!sharp) return null;
  const out = path.join(dir(), crypto.createHash('sha1').update(key).digest('hex').slice(0, 24) + '.jpg');
  if (fs.existsSync(out)) return out;
  if (busy.has(out)) return busy.get(out);
  const job = (async () => {
    try {
      fs.mkdirSync(dir(), { recursive: true });
      const buf = await build();
      const tmp = out + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, out);
      return out;
    } catch (e) { console.error('[og]', e.message); return null; } finally { busy.delete(out); }
  })();
  busy.set(out, job);
  return job;
}

const BG = { r: 16, g: 32, b: 26 };      // deep green, the 369numis brand ground
const MATTE = { r: 247, g: 244, b: 236 }; // warm ivory matte behind a photo
const GOLD = '#D4AF62';

/** Site cover: up to 4 product photos + logo + name + line. items: [{ abs }] (front photos). */
async function siteCover({ site, line, logoAbs, items, version }) {
  const pics = items.filter((x) => x.abs && fs.existsSync(x.abs)).slice(0, 4);
  const key = `site|${site}|${line}|${version}|${pics.map((p) => p.key).join(',')}`;
  return make(key, async () => {
    const layers = [];
    const top = 150; const tileH = 400; const gap = 24;
    const n = Math.max(pics.length, 1);
    const tileW = Math.floor((W - 80 - gap * (n - 1)) / n);
    for (const [k, p] of pics.entries()) {
      const x = 40 + k * (tileW + gap);
      const matte = await sharp({ create: { width: tileW, height: tileH, channels: 3, background: MATTE } }).png().toBuffer();
      layers.push({ input: matte, left: x, top });
      layers.push({ input: await fit(p.abs, tileW - 28, tileH - 28), left: x + 14, top: top + 14 });
    }
    if (logoAbs && fs.existsSync(logoAbs)) layers.push({ input: await sharp(logoAbs).resize(92, 92, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(), left: 40, top: 28 });
    layers.push({ input: textSvg([
      { text: clip(site, 34), size: 46, weight: 800, y: 70, x: 150, color: '#FFFFFF' },
      { text: clip(line, 70), size: 24, weight: 500, y: 110, x: 150, color: GOLD }
    ], { w: W, h: 140, color: '#fff' }), left: 0, top: 0 });
    if (!pics.length) layers.push({ input: textSvg([{ text: 'Coins · Banknotes · Collectibles', size: 40, weight: 700, y: 360, x: W / 2, anchor: 'middle', color: GOLD }], { w: W, h: H }), left: 0, top: 0 });
    return sharp({ create: { width: W, height: H, channels: 3, background: BG } }).composite(layers).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
  });
}

/** One product: front (and back) photo whole on a matte, with its name, details and price. */
async function productCard({ name, details, price, site, front, back, version }) {
  if (!front || !fs.existsSync(front.abs)) return null;
  const hasBack = back && fs.existsSync(back.abs);
  const key = `p|${name}|${details}|${price}|${site}|${front.key}|${hasBack ? back.key : ''}|${version}`;
  return make(key, async () => {
    const layers = [];
    const photoTop = 28; const photoH = 470;
    const matte = await sharp({ create: { width: W - 56, height: photoH, channels: 3, background: MATTE } }).png().toBuffer();
    layers.push({ input: matte, left: 28, top: photoTop });
    if (hasBack) {
      const half = Math.floor((W - 56 - 36) / 2);
      layers.push({ input: await fit(front.abs, half - 20, photoH - 32), left: 28 + 16, top: photoTop + 16 });
      layers.push({ input: await fit(back.abs, half - 20, photoH - 32), left: 28 + half + 36 + 4, top: photoTop + 16 });
    } else {
      layers.push({ input: await fit(front.abs, W - 56 - 40, photoH - 32), left: 48, top: photoTop + 16 });
    }
    layers.push({ input: textSvg([
      { text: clip(name, 58), size: 38, weight: 800, y: 50, x: 32, color: '#FFFFFF' },
      { text: clip(details, 80), size: 22, weight: 500, y: 88, x: 32, color: '#D9D4C7' },
      { text: price, size: 40, weight: 800, y: 66, x: W - 32, anchor: 'end', color: GOLD },
      { text: clip(site, 40), size: 20, weight: 600, y: 96, x: W - 32, anchor: 'end', color: '#D9D4C7' }
    ], { w: W, h: 112, color: '#fff' }), left: 0, top: photoTop + photoH + 6 });
    return sharp({ create: { width: W, height: H, channels: 3, background: BG } }).composite(layers).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
  });
}

module.exports = { siteCover, productCard, available: () => !!sharp, W, H };
