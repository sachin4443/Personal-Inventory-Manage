/* The brand name written one way everywhere (same as web/src/lib/BrandWordmark.jsx): "369 NUMIS" —
   Cormorant Garamond 700, the figures in gold, the word in capitals at half their size, letter-spaced .26em.
   Used by e-mails (inline HTML) and PDFs (pdfkit). */
const GOLD = '#B8913F';
const GOLD_LIGHT = '#D9B869';

function split(name) {
  const m = /^(\d+)\s*([A-Za-z].*)$/.exec(String(name || '').trim());
  return m ? [m[1], m[2].toUpperCase()] : ['', String(name || '').trim().toUpperCase()];
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Inline-styled HTML (e-mail clients that cannot load the font show Georgia in the same layout). */
function html(name, { size = 24, word = '#14243A', num = GOLD } = {}) {
  const [n, w] = split(name);
  const font = "font-family:'Cormorant Garamond',Georgia,'Times New Roman',serif;font-weight:700;font-style:normal;line-height:1";
  return `<span role="img" aria-label="${esc(name)}" style="${font};white-space:nowrap">`
    + (n ? `<span style="${font};font-size:${size}px;color:${num}">${esc(n)}</span>&nbsp;` : '')
    + `<span style="${font};font-size:${n ? Math.round(size * 0.5) : Math.round(size * 0.62)}px;letter-spacing:.26em;color:${word}">${esc(w)}</span></span>`;
}

/** Draws the wordmark in a pdfkit document at (x, y) (top of the figures); align 'left' | 'center' | 'right' within width.
    Needs the font registered as 'W' (Cormorant Garamond Bold). Returns the drawn width. */
function pdf(doc, name, x, y, { size = 14, width, align = 'left', word = '#14243A', num = GOLD } = {}) {
  const [n, w] = split(name);
  const ws = n ? size * 0.5 : size * 0.62;
  const sp = ws * 0.26;
  doc.font('W');
  const nW = n ? doc.fontSize(size).widthOfString(n) : 0;
  const gap = n ? size * 0.14 : 0;
  const wW = doc.fontSize(ws).widthOfString(w, { characterSpacing: sp }) - sp;
  const total = nW + gap + wW;
  let x0 = x;
  if (width && align === 'center') x0 = x + (width - total) / 2;
  if (width && align === 'right') x0 = x + width - total;
  if (n) doc.fontSize(size).fillColor(num).text(n, x0, y, { lineBreak: false });
  // the word sits on the same baseline as the figures
  const base = y + (doc.fontSize(size).currentLineHeight() - doc.fontSize(ws).currentLineHeight()) * 0.8;
  doc.fontSize(ws).fillColor(word).text(w, x0 + nW + gap, n ? base : y, { lineBreak: false, characterSpacing: sp });
  return total;
}

module.exports = { split, html, pdf, GOLD, GOLD_LIGHT };
