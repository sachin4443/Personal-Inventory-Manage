/** Draws a social media post (JPEG) on a canvas: product photos, headline, price, shop name and a call to action, in a theme. */

export const THEMES = {
  royal: { name: 'Royal', bg: ['#6b1226', '#2a0610'], card: '#fffaf0', text: '#f7e7c1', accent: '#e8c26a', sub: '#e9d3a5', pill: '#e8c26a', pillText: '#3a0a14', frame: '#e8c26a' },
  classic: { name: 'Classic white', bg: ['#ffffff', '#f1f4f9'], card: '#ffffff', text: '#14213d', accent: '#1f5fd6', sub: '#55607a', pill: '#1f5fd6', pillText: '#ffffff', frame: '#dfe5ef' },
  dark: { name: 'Dark luxe', bg: ['#1b1b1f', '#050506'], card: '#26262c', text: '#ffffff', accent: '#d4af37', sub: '#b9b9c3', pill: '#d4af37', pillText: '#111111', frame: '#3a3a42' },
  festive: { name: 'Festive', bg: ['#ff8a00', '#d6246e'], card: '#fffaf3', text: '#ffffff', accent: '#ffe066', sub: '#fff1d6', pill: '#ffffff', pillText: '#c2185b', frame: '#ffe066' },
  emerald: { name: 'Emerald', bg: ['#0f5c4a', '#06261f'], card: '#f6fbf9', text: '#ffffff', accent: '#9ee6c4', sub: '#cdeee0', pill: '#9ee6c4', pillText: '#06261f', frame: '#9ee6c4' },
  minimal: { name: 'Minimal', bg: ['#f6f1e9', '#efe7da'], card: '#ffffff', text: '#2b2118', accent: '#a0662b', sub: '#6d5d4b', pill: '#2b2118', pillText: '#f6f1e9', frame: '#e4d8c6' }
};

export const FORMATS = { square: { w: 1080, h: 1080, label: 'Square 1:1' }, portrait: { w: 1080, h: 1350, label: 'Portrait 4:5' } };

export function loadImg(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = src;
  });
}

function roundRect(x, X, Y, W, H, r) {
  x.beginPath();
  x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r);
  x.closePath();
}

function wrap(x, text, maxW, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (x.measureText(t).width <= maxW || !cur) cur = t;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const keep = lines.slice(0, maxLines);
    let last = keep[maxLines - 1];
    while (last.length > 1 && x.measureText(last + '…').width > maxW) last = last.slice(0, -1);
    keep[maxLines - 1] = last + '…';
    return keep;
  }
  return lines;
}

/** Fits a picture into a box without cutting it (contain), centred. */
function drawContain(x, img, X, Y, W, H) {
  const s = Math.min(W / img.naturalWidth, H / img.naturalHeight);
  const w = img.naturalWidth * s; const h = img.naturalHeight * s;
  x.drawImage(img, X + (W - w) / 2, Y + (H - h) / 2, w, h);
}

/**
 * d: { theme, format, headline, priceText, showPrice, shopName, cta, badge, photos: [Image], logo: Image }
 * Returns the canvas.
 */
export function drawPost(canvas, d) {
  const t = THEMES[d.theme] || THEMES.royal;
  const f = FORMATS[d.format] || FORMATS.square;
  canvas.width = f.w; canvas.height = f.h;
  const x = canvas.getContext('2d');
  const W = f.w; const H = f.h; const M = 54;
  const font = (wt, px) => `${wt} ${px}px "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", Arial, sans-serif`;
  const serif = (wt, px) => `${wt} ${px}px Georgia, "Times New Roman", "Noto Serif", serif`;

  // background
  const g = x.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, t.bg[0]); g.addColorStop(1, t.bg[1]);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  if (d.theme === 'festive') {
    x.globalAlpha = 0.18; x.fillStyle = '#fff';
    for (let i = 0; i < 40; i++) { x.beginPath(); x.arc((i * 137) % W, (i * 89) % H, 4 + (i % 5) * 3, 0, Math.PI * 2); x.fill(); }
    x.globalAlpha = 1;
  }
  if (d.theme === 'royal' || d.theme === 'dark' || d.theme === 'emerald') {
    x.strokeStyle = t.frame; x.lineWidth = 3; x.globalAlpha = 0.85;
    roundRect(x, 22, 22, W - 44, H - 44, 26); x.stroke();
    x.lineWidth = 1; x.globalAlpha = 0.5;
    roundRect(x, 34, 34, W - 68, H - 68, 20); x.stroke();
    x.globalAlpha = 1;
  }

  // top: logo + shop name
  let y = M + 10;
  const logoS = 74;
  let nameX = M;
  if (d.logo) {
    x.save(); x.fillStyle = '#fff'; x.beginPath(); x.arc(M + logoS / 2, y + logoS / 2, logoS / 2, 0, Math.PI * 2); x.fill(); x.clip();
    drawContain(x, d.logo, M + 8, y + 8, logoS - 16, logoS - 16); x.restore();
    nameX = M + logoS + 18;
  }
  x.fillStyle = t.text; x.textBaseline = 'middle'; x.textAlign = 'left';
  x.font = serif('bold', 40);
  x.fillText(wrap(x, d.shopName || '', W - nameX - M - 220, 1)[0] || '', nameX, y + logoS / 2);
  if (d.badge) {
    x.font = font('bold', 28);
    const bw = x.measureText(d.badge).width + 40;
    x.fillStyle = t.accent; roundRect(x, W - M - bw, y + logoS / 2 - 26, bw, 52, 26); x.fill();
    x.fillStyle = t.pillText === '#ffffff' ? '#fff' : t.bg[1]; x.textAlign = 'center';
    x.fillText(d.badge, W - M - bw / 2, y + logoS / 2 + 1);
    x.textAlign = 'left';
  }
  y += logoS + 30;

  // photo card
  const bottomH = 300;
  const cardH = H - y - bottomH;
  x.save();
  x.shadowColor = 'rgba(0,0,0,.28)'; x.shadowBlur = 30; x.shadowOffsetY = 10;
  x.fillStyle = t.card; roundRect(x, M, y, W - 2 * M, cardH, 28); x.fill();
  x.restore();
  const photos = (d.photos || []).filter(Boolean).slice(0, 4);
  const P = 22; const cx = M + P; const cy = y + P; const cw = W - 2 * M - 2 * P; const ch = cardH - 2 * P;
  if (!photos.length) {
    x.fillStyle = t.sub; x.font = font('600', 34); x.textAlign = 'center';
    x.fillText('Add a product photo', W / 2, y + cardH / 2); x.textAlign = 'left';
  } else if (photos.length === 1) drawContain(x, photos[0], cx, cy, cw, ch);
  else if (photos.length === 2) { const gw = (cw - 16) / 2; drawContain(x, photos[0], cx, cy, gw, ch); drawContain(x, photos[1], cx + gw + 16, cy, gw, ch); }
  else if (photos.length === 3) { const gw = (cw - 16) / 2; const gh = (ch - 16) / 2; drawContain(x, photos[0], cx, cy, gw, ch); drawContain(x, photos[1], cx + gw + 16, cy, gw, gh); drawContain(x, photos[2], cx + gw + 16, cy + gh + 16, gw, gh); }
  else { const gw = (cw - 16) / 2; const gh = (ch - 16) / 2; photos.forEach((p, i) => drawContain(x, p, cx + (i % 2) * (gw + 16), cy + Math.floor(i / 2) * (gh + 16), gw, gh)); }

  // headline, price, call to action
  let by = y + cardH + 34;
  x.fillStyle = t.text; x.textBaseline = 'top';
  x.font = serif('bold', 54);
  const lines = wrap(x, d.headline || '', W - 2 * M, 2);
  const lh = 62;
  lines.forEach((l, i) => x.fillText(l, M, by + i * lh));
  by += Math.max(1, lines.length) * lh + 18;
  if (lines.length < 2) by += 20;

  let px = M;
  if (d.showPrice && d.priceText) {
    x.font = font('800', 44);
    const pw = x.measureText(d.priceText).width + 56;
    x.fillStyle = t.pill; roundRect(x, M, by, pw, 74, 37); x.fill();
    x.fillStyle = t.pillText; x.textBaseline = 'middle';
    x.fillText(d.priceText, M + 28, by + 39);
    px = M + pw + 26;
  }
  if (d.cta) {
    x.fillStyle = t.sub; x.font = font('600', 32); x.textBaseline = 'middle';
    x.fillText(wrap(x, d.cta, W - px - M, 1)[0] || '', px, by + 38);
  }
  return canvas;
}

export function canvasToJpeg(canvas, quality = 0.9) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}
