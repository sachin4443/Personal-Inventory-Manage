'use strict';
/* Reference Library: the 369 Numis price guides (scanned books, used with the publisher's permission).
   Pages are images in server/library/<book>/p<NNN>.webp; their text was read once by OCR (scripts/library-build.py) into
   ocr.json. The text has reading errors, so a price row is only quoted when it passes a sanity check (four prices that
   never go down from F to UNC); otherwise the page is pointed to, for the reader to see the printed table. */
const fs = require('fs');
const path = require('path');

const DIR = process.env.LIBRARY_DIR || path.join(__dirname, '..', '..', 'library');
const CREDIT = 'Price data: Indian Coinage, 12th edition, by Sainath Reddappa. Used with permission.';
const BOOKS = [
  { id: 'british-india', title: 'British India Coins', years: '1835 – 1947', from: 1835, to: 1947, about: 'East India Company, Victoria, Edward VII, George V and George VI coins, with mints, sizes, rarity and F / VF / XF / UNC price estimates.' },
  { id: 'republic-india', title: 'Republic India Coins', years: '1950 – 2026', from: 1950, to: 2026, about: 'Anna series, decimal paise and rupee coins, commemorative issues, UNC and proof sets, with mints, rarity and price estimates.' }
];
const SERIES = '369 Numis Price Guide';
const EDITION = '2025-26';

const cache = new Map();
// one spelling for denominations: "one quarter anna" → "1/4 anna", "two annas" → "2 anna", "½" → "1/2"
const WORDNUM = [[/\bone[\s-]+twelfth\b/g, '1/12'], [/\bone[\s-]+quarter\b/g, '1/4'], [/\bquarter\b/g, '1/4'], [/\bhalf\b/g, '1/2'], [/\btwenty[\s-]+five\b/g, '25'],
  [/\bone\b/g, '1'], [/\btwo\b/g, '2'], [/\bfour\b/g, '4'], [/\bfive\b/g, '5'], [/\beight\b/g, '8'], [/\bten\b/g, '10'], [/\btwenty\b/g, '20'], [/\bfifty\b/g, '50'],
  [/\b(annas)\b/g, 'anna'], [/\b(rupees|rs|re)\b/g, 'rupee'], [/\b(paise|paisas)\b/g, 'paisa'], [/\b(mohurs)\b/g, 'mohur'], [/\b(pies)\b/g, 'pie']];
const norm = (s) => {
  let x = String(s || '').toLowerCase().replace(/½/g, ' 1/2 ').replace(/¼/g, ' 1/4 ').replace(/[“”"']/g, '').replace(/[^a-z0-9/.\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [re, to] of WORDNUM) x = x.replace(re, to);
  return x;
};
const DENOM = /\b(pie|pice|pies|paisa|paise|naya|anna|annas|rupee|rupees|mohur|mohurs|sovereign|pagoda|fanam|cash|dub|set|proof)\b/i;
const RULER = /\b(east india|company|victoria|queen|empress|edward|george|william|king|republic|ashoka|commemorative|anna series|decimal)\b/i;

function pageCount(id) {
  try { return fs.readdirSync(path.join(DIR, id)).filter((f) => /^p\d{3}\.webp$/.test(f)).length; } catch { return 0; }
}

/** A heading line: "VICTORIA QUEEN - 1/12 ANNA", "EDWARD VII - 1/12 ANNA (BRONZE)", "1 RUPEE - NICKEL" … */
function headingOf(line) {
  const s = line.replace(/[|_~=]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length < 6 || s.length > 70) return null;
  const letters = s.replace(/[^A-Za-z]/g, '');
  if (letters.length < 5) return null;
  const upper = letters.replace(/[^A-Z]/g, '').length / letters.length;
  if (upper < 0.8 || !DENOM.test(s)) return null;
  if (/\b(obverse|reverse|metal|weight|size|shape|mint identification|remarks|rarity)\b/i.test(s)) return null;
  return fixHeading(s.replace(/\s*continued\s*$/i, '').trim());
}
/** Common reading errors in headings: "GEORGE y" → GEORGE V, "Vil" → VII, "¥," / "%" → 1/2, cut-off first words. */
function fixHeading(h) {
  let x = ' ' + h.replace(/«/g, ' - ').replace(/^[^A-Za-z0-9]+/, '').replace(/[^A-Za-z0-9)]+$/, '').replace(/\s+/g, ' ') + ' ';
  x = x.replace(/ (¥,?|%|Y,) (?=PICE|ANNA|RUPEE|PAISA|PAISE|PIE)/g, ' 1/2 ').replace(/ T (?=RUPEE)/g, ' 1 ')
    .replace(/\b[SG]?[EGS]ORGE\s*[yY]\b/g, 'GEORGE V').replace(/\bSEORGE\b|\bGEORGF\b/g, 'GEORGE').replace(/\bW?G?TORIA\b|\bVICTOR1A\b/g, 'VICTORIA')
    .replace(/\bVil\b|\bVIl\b|\bVlI\b/g, 'VII').replace(/\bVi\b/g, 'VI').replace(/\bNAVE\b/g, 'NAYE').replace(/\s*\bCONTINUED\b.*$/i, ' ')
    .replace(/^ (?:\S{1,4} )?(ST|AST|T) INDIA/, ' EAST INDIA').replace(/^ (?:\S{1,3} )?(RD|ARD|WARD|DWARD) VII/, ' EDWARD VII')
    .replace(/^ (?:\S{1,4} )?(ORIA|TORIA|CTORIA|ICTORIA|A|IA) (?=QUEEN|EMPRESS)/, ' VICTORIA ').replace(/^ (?:\S{1,3} )?(RGE|ORGE|EORGE|GE) (?=V|VI)\b/, ' GEORGE ')
    .replace(/^ [A-Z]?\d?[a-z0-9]{0,2} (?=EDWARD|GEORGE|VICTORIA|EAST)/, ' ').replace(/ \.-? /g, ' - ');
  // reading noise at the end: short lower-case bits ("ie", "eR", "ST as", "SS")
  for (let i = 0; i < 3; i++) x = x.replace(/ (?:[a-z][A-Za-z]{0,2}|[A-Z]{1,2}[a-z]{0,2}|SS) $/, ' ');
  return x.replace(/\s+/g, ' ').replace(/ ?- ?/g, ' - ').replace(/(\d) - (\d)/g, '$1-$2').trim();
}

/** Prices on a row: plain numbers and 5K-style thousands, after the year. */
function pricesOf(rest) {
  const out = [];
  for (const m of rest.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d)?\s?[kK]\b|\d{2,6})(?![\d])/g)) {
    const t = m[1].replace(/\s/g, '');
    out.push(/k$/i.test(t) ? Math.round(parseFloat(t) * 1000) : Number(t));
  }
  return out;
}

const COLS = ['F', 'VF', 'XF', 'AU', 'UNC', 'BU', 'PROOF'];
/** The price columns of a table header line ("Remarks F VF XF UNC Rarity Mint"), or null. */
function colsOf(line) {
  if (!/\b(remarks|rarity|year)\b/i.test(line)) return null;
  const up = line.toUpperCase().replace(/[_—–=~]+/g, ' ').replace(/\b(UNG|UMC|UN6)\b/g, 'UNC').replace(/\bO?XF\b/g, 'XF').replace(/\bO?VE\b|\bVR\b/g, 'VF').replace(/\bOF\b/g, 'F');
  const c = (up.match(/\b(F|VF|XF|AU|UNC|BU|PROOF)\b/g) || []).filter((x, i, a) => a.indexOf(x) === i);
  return c.length >= 3 && c.every((x, i) => i === 0 || COLS.indexOf(x) > COLS.indexOf(c[i - 1])) ? c : null;
}

/** Price rows of a page: { heading, year, cols, prices, rarity, mint }. Only rows whose prices match the table's columns
    and never go down from the first column to the last. A table with no readable header is taken as F VF XF UNC. */
const STD = ['F', 'VF', 'XF', 'UNC'];
function rowsOf(text, carry, range = {}) {
  const rows = [];
  let heading = carry.heading || '';
  let cols = carry.cols === undefined ? STD : carry.cols;
  for (const raw of String(text || '').split('\n')) {
    const h = headingOf(raw);
    if (h) { heading = h; cols = STD; continue; }
    if (/\b(remarks|rarity)\b/i.test(raw)) {
      // a table header: British India tables are always F VF XF UNC; elsewhere only a cleanly read header counts
      const c = colsOf(raw);
      cols = range.fixedCols ? STD : (c || null);
      continue;
    }
    // descriptions (size, weight, mint marks, "1882, 1883 …") are not price rows
    if (/\b(mm|gms?|diameter|size|weight|metal|shape|period|obverse|reverse|incused|legend|enlarged)\b|:/i.test(raw)) continue;
    const line = raw.replace(/[|\[\]{}()_~=“”"'‘’]/g, ' ').replace(/\s+/g, ' ').trim();
    // a price row starts with its own year; a list of years ("1882, 1883 …") is not a row. A price can look like a year (₹2,000).
    if (/\b\d{4}\s*,\s*\d{4}\b/.test(line)) continue;
    const inRange = (y) => (!range.from || y >= range.from) && (!range.to || y <= range.to);
    const ym = [...line.matchAll(/\b(1[6-9]\d\d|20[0-2]\d)\b/g)].find((m) => inRange(Number(m[1])));
    if (!ym) continue;
    const year = Number(ym[1]);
    if (pricesOf(line.slice(0, ym.index)).length > 1) continue; // prices before the year: not a row we can trust
    const rest = line.slice(ym.index + 4);
    if (!heading) continue;
    const use = cols || STD;
    if (!cols && pricesOf(rest).length !== 4) continue; // unknown header: only a full F VF XF UNC row
    const mint = (rest.match(/\b(Calcutta|Bombay|Madras|Hyderabad|Noida|Mumbai|Kolkata|Lahore|Pretoria|Ottawa)\b/i) || [])[1] || '';
    const rarity = (rest.match(/\b(C|S|R|RR|RRR|N|VR)\b(?=\s+[A-Z][a-z])/) || [])[1] || '';
    const before = mint ? rest.slice(0, rest.search(new RegExp(mint, 'i'))) : rest;
    const p = pricesOf(before).filter((n) => !(n >= 1600 && n <= 2030 && String(n) === String(year)));
    if (p.length !== use.length || p[0] <= 0 || p[p.length - 1] > 50_000_000 || p.some((n, i) => i && n < p[i - 1])) continue;
    rows.push({ heading, year, cols: use, prices: p, rarity, mint: mint ? mint[0].toUpperCase() + mint.slice(1).toLowerCase() : '' });
  }
  carry.heading = heading; carry.cols = cols;
  return rows;
}

function load(id) {
  if (cache.has(id)) return cache.get(id);
  const meta = BOOKS.find((b) => b.id === id);
  let pages = [];
  try { pages = JSON.parse(fs.readFileSync(path.join(DIR, id, 'ocr.json'), 'utf8')).pages || []; } catch { pages = []; }
  const carry = {};
  const out = pages.map((p) => {
    const rows = p.n === 1 ? [] : rowsOf(p.text, carry, { from: meta.from, to: meta.to, fixedCols: meta.id === 'british-india' }); // page 1 is the cover
    const heads = [...new Set(String(p.text || '').split('\n').map(headingOf).filter(Boolean))];
    return p.n === 1 ? { n: 1, text: '', words: ' ', heads: [], rows: [] } : { n: p.n, text: p.text || '', words: ' ' + norm(p.text) + ' ', heads, rows };
  });
  const book = { ...meta, pages: out, count: pageCount(id) || out.length };
  cache.set(id, book);
  return book;
}

function books() {
  return BOOKS.map((b) => ({ id: b.id, series: SERIES, title: b.title, years: b.years, about: b.about, edition: EDITION, pages: pageCount(b.id), credit: CREDIT }))
    .filter((b) => b.pages > 0);
}

const STOP = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'for', 'and', 'or', 'to', 'is', 'what', 'how', 'much', 'price', 'prices', 'value', 'worth', 'coin', 'coins', 'india', 'indian', 'british', 'republic', 'rate', 'kitna', 'kitne', 'ka', 'ki', 'ke', 'hai', 'me', 'mein', 'kya', 'my', 'this', 'please', 'tell', 'about', 'guide', 'book', 'catalogue', 'catalog', 'market', 'estimate', 'year', 'unc', 'xf', 'vf']);
/** Query words: years, denominations like 1/12 or 2, and words of 3+ letters, in the norm() spelling. */
function terms(q) {
  const out = [];
  for (const w of norm(q).split(' ')) {
    if (!w || STOP.has(w)) continue;
    if (/^\d{4}$/.test(w) || /^\d+\/\d+$/.test(w)) { out.push(w); continue; }
    if (/^\d+$/.test(w)) { if (w.length <= 3) out.push(w); continue; }
    if (w.length >= 3) out.push(w);
  }
  return [...new Set(out)];
}
/** The words a price row's heading must have: the denomination ("1/12", "anna") — ruler words only add to the score. */
const mustOf = (words) => words.filter((w) => /^\d+(\/\d+)?$/.test(w) || DENOM.test(w));
const weight = (t) => (/^\d{4}$/.test(t) ? 3 : /\//.test(t) ? 2.5 : DENOM.test(t) || RULER.test(t) ? 2 : 1);

/** Pages that match a search, best first: [{ book, title, page, score, heads, snippet }]. */
function search(q, { book, limit = 12 } = {}) {
  const ts = terms(q);
  if (!ts.length) return [];
  const list = [];
  for (const b of BOOKS) {
    if (book && b.id !== book) continue;
    const years = ts.filter((t) => /^\d{4}$/.test(t)).map(Number);
    if (years.length && years.every((y) => y < b.from - 5 || y > b.to + 5)) continue;
    const bk = load(b.id);
    for (const p of bk.pages) {
      let score = 0, hit = 0;
      for (const t of ts) if (p.words.includes(' ' + t + ' ') || (t.length > 4 && !/\d/.test(t) && p.words.includes(t))) { score += weight(t); hit++; }
      if (!hit) continue;
      const head = norm(p.heads.join(' '));
      for (const t of ts) if (!/^\d{4}$/.test(t) && head.includes(t)) score += 1.5;
      score += hit === ts.length ? 2 : 0;
      list.push({ book: b.id, title: b.title, page: p.n, score, heads: p.heads.slice(0, 3), snippet: snippet(p.text, ts) });
    }
  }
  return list.sort((a, b) => b.score - a.score || a.page - b.page).slice(0, limit);
}

function snippet(text, ts) {
  const lines = String(text).split('\n').map((l) => l.replace(/[|_~=\[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim()).filter((l) => l.length > 3);
  const scored = lines.map((l, i) => ({ i, l, s: ts.reduce((a, t) => a + (norm(l).includes(t) ? weight(t) : 0), 0) })).filter((x) => x.s > 0);
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  return scored.slice(0, 2).sort((a, b) => a.i - b.i).map((x) => x.l.slice(0, 140)).join(' … ');
}

/** For the assistant: clean price rows for a question (heading words + year), and the pages they are on. */
function priceLookup(q, { limit = 6 } = {}) {
  const ts = terms(q);
  if (!ts.length) return { rows: [], pages: [] };
  const years = ts.filter((t) => /^\d{4}$/.test(t)).map(Number);
  const words = ts.filter((t) => !/^\d{4}$/.test(t));
  const must = mustOf(words);
  const rows = [];
  for (const b of BOOKS) {
    if (years.length && years.every((y) => y < b.from - 5 || y > b.to + 5)) continue;
    for (const p of load(b.id).pages) {
      for (const r of p.rows) {
        if (years.length && !years.includes(r.year)) continue;
        const h = ' ' + norm(r.heading) + ' ';
        if (must.some((w) => !h.includes(' ' + w + ' '))) continue;
        const wHit = words.filter((w) => h.includes(' ' + w + ' ')).length;
        if (words.length && !wHit) continue;
        if (!years.length && wHit < Math.min(2, words.length)) continue;
        rows.push({ book: b.id, title: b.title, page: p.n, ...r, score: wHit * 2 + (years.length ? 3 : 0) });
      }
    }
  }
  rows.sort((a, b) => b.score - a.score || a.year - b.year);
  const top = rows.slice(0, limit).map(({ score, ...r }) => r);
  const hits = search(q, { limit: 2 });
  const pages = top.length ? [...new Map(top.map((r) => [r.book + r.page, { book: r.book, title: r.title, page: r.page }])).values()] : hits.map((x) => ({ book: x.book, title: x.title, page: x.page }));
  // the text of the best pages near the asked year or heading, for the AI to read (it may have reading errors)
  const lines = [];
  for (const x of hits) {
    const p = load(x.book).pages.find((pg) => pg.n === x.page);
    const ls = p.text.split('\n').map((l) => l.replace(/[|_~=\[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim());
    const keep = new Set();
    ls.forEach((l, i) => { const n = norm(l); if (years.some((y) => n.includes(String(y))) || (headingOf(l) && words.some((w) => (' ' + n + ' ').includes(' ' + w + ' ')))) for (let k = Math.max(0, i - 1); k <= Math.min(ls.length - 1, i + 2); k++) keep.add(k); });
    for (const i of [...keep].sort((a, b) => a - b)) if (ls[i].length > 3 && lines.length < 16) lines.push(`[${x.title} p.${x.page}] ${ls[i].slice(0, 160)}`);
  }
  return { rows: top, pages, lines };
}

/** Contents: the pages that start a heading ("VICTORIA QUEEN - 1/12 ANNA"), cleaned of reading noise. */
function contents(id) {
  if (!BOOKS.some((b) => b.id === id)) return null;
  const seen = new Set();
  const out = [];
  for (const p of load(id).pages) {
    const heads = p.heads.map((h) => h.replace(/^[^A-Z0-9]+/, '').replace(/\s*\(?\b(continued|contd)\b\)?\s*$/i, '').replace(/[^A-Za-z0-9/()\s.-]+$/, '').trim())
      .filter((h) => h.length >= 6 && /[A-Z]{3}/.test(h)).filter((h) => { const k = h.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
    if (heads.length) out.push({ page: p.n, heads: heads.slice(0, 4) });
  }
  return out;
}

/** The page image file, or null. Page 1 is the 369 Numis cover. */
function pageFile(id, n) {
  if (!BOOKS.some((b) => b.id === id)) return null;
  const k = Number(n);
  if (!Number.isInteger(k) || k < 1 || k > 999) return null;
  const f = k === 1 ? path.join(DIR, id, 'cover.webp') : path.join(DIR, id, 'p' + String(k).padStart(3, '0') + '.webp');
  return fs.existsSync(f) ? f : null;
}

const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');
const rowText = (r) => `${r.heading}, ${r.year}${r.mint ? ' (' + r.mint + ')' : ''}: ${r.cols.map((c, i) => c + ' ' + inr(r.prices[i])).join(' · ')}${r.rarity ? ' · rarity ' + r.rarity : ''}`;
const pageHref = (book, page) => `/library/${book}?p=${page}`;

module.exports = { books, search, priceLookup, pageFile, contents, terms, norm, rowsOf, headingOf, colsOf, rowText, pageHref, CREDIT, SERIES, BOOKS, DIR, _clear: () => cache.clear() };
