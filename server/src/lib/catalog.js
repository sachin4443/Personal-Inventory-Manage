'use strict';
/* MADE FROM web/src/lib/catalog.js by scripts/sync-catalog.js – do not edit here. */
/* Search, collections and data checks for products – one copy of the rules for the website and the server.
   This file is the original. server/src/lib/catalog.js is made from it by `node scripts/sync-catalog.js`
   (a test fails when the two differ). Plain JavaScript only: no imports. */

/* ---------------- words ---------------- */

/** Lower case, no accents, punctuation turned into spaces: "Rs.10/-  (1943)" → "rs 10 1943". */
function norm(s) {
  return String(s == null ? '' : s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
function words(s) { const n = norm(s); return n ? n.split(' ') : []; }

// a few everyday short forms
const SAME = { rs: 'rupees', re: 'rupee', rupee: 'rupees', ps: 'paise', paisa: 'paise', annas: 'anna', notes: 'note', coins: 'coin', bank: 'bank', gandhiji: 'gandhi', usa: 'usa', us: 'usa' };
const canon = (w) => SAME[w] || w;
const hasDigit = (w) => /\d/.test(w);

/** Edit distance (with swapped neighbours), stopping early once it is over `max`. */
function distance(a, b, max = 2) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null; let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v); if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}

/** How well one searched word matches one word of the product: 3 same, 2 start of it, 1 small typo, 0 no.
    Words with digits (years, serials, values) never match with a typo. */
function wordScore(q, t) {
  if (q === t) return 3;
  if (canon(q) === canon(t)) return 2.5; // "annas" for "anna": found, but the exact word ranks first
  if (t.startsWith(q) && (q.length >= 2 || hasDigit(q))) return 2;
  if (hasDigit(q) || hasDigit(t)) return 0;
  if (q.length >= 4) {
    const max = q.length >= 8 ? 2 : 1;
    if (distance(q, t, max) <= max || distance(canon(q), canon(t), max) <= max) return 1;
    // a typo in the first letters of a longer word: "gandi" in "gandhiji"
    if (t.length > q.length && distance(q, t.slice(0, q.length + 1), max) <= max) return 1;
  }
  return 0;
}

/* ---------------- search ---------------- */

/** The parts of a product that search looks at; the title counts most. */
function searchFields(i, shopName) {
  return [
    [i.name, 4],
    [[i.country, i.denomination, i.year_series, i.governor, i.grade, i.fancy_type].join(' '), 2],
    [[i.serial_no, i.code, i.category, i.subcategory, i.region, shopName || ''].join(' '), 1]
  ];
}

function prepare(i, shopName) {
  return searchFields(i, shopName).map(([text, weight]) => ({ words: words(text), weight, text: norm(text) }));
}

/** Score of one product for the searched words (0 = not every word found). */
function scoreItem(prep, qWords, qText) {
  let total = 0;
  for (const q of qWords) {
    let best = 0;
    for (const f of prep) for (const t of f.words) { const s = wordScore(q, t) * f.weight; if (s > best) best = s; }
    if (!best) return 0;
    total += best;
  }
  const title = prep[0];
  if (qText && title.text.includes(qText)) total += 20; // the words as typed, in the title
  if (qWords.every((q) => title.words.some((t) => wordScore(q, t) >= 2))) total += 10; // every word in the title
  return total;
}

/** Products matching every word of `q` (any order), best first; ties keep the list's own order. */
function search(items, q, shopName = () => '') {
  const qWords = words(q);
  if (!qWords.length) return items;
  const qText = norm(q);
  const out = [];
  items.forEach((i, k) => { const s = scoreItem(prepare(i, shopName(i)), qWords, qText); if (s) out.push([s, k, i]); });
  out.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  return out.map((x) => x[2]);
}

/** With no result: products that match most of the words (at least one), for "Did you mean". */
function closeMatches(items, q, shopName = () => '', n = 6) {
  const qWords = words(q);
  if (!qWords.length) return [];
  const out = [];
  items.forEach((i, k) => {
    const prep = prepare(i, shopName(i));
    let hit = 0; let sc = 0;
    for (const w of qWords) { const s = scoreItem(prep, [w], ''); if (s) { hit++; sc += s; } }
    if (hit) out.push([hit, sc, k, i]);
  });
  out.sort((a, b) => b[0] - a[0] || b[1] - a[1] || a[2] - b[2]);
  return out.slice(0, n).map((x) => x[3]);
}

/* ---------------- product facts from its own fields ---------------- */

const HISTORICAL_UNTIL = 1970; // "Historical banknotes": issued in this year or before

/** The year of issue from the Year / series field (the first 4-digit year); null when there is none. */
function yearOf(i) {
  const m = /(?:^|\D)(1[5-9]\d\d|20\d\d)(?!\d)/.exec(String(i.year_series || ''));
  return m ? Number(m[1]) : null;
}
/** India (including British India and the princely states listed as India) or not, from the Country field. */
function isIndia(i) { return /\bindia\b|\bbharat\b/.test(norm(i.country)); }
function isBritishIndia(i) {
  if (/\bbritish india\b/.test(norm(i.country)) || /\bbritish india\b/.test(norm(i.region))) return true;
  const y = yearOf(i);
  return isIndia(i) && y !== null && y <= 1947;
}
/** Note, coin or set, from the category (and sub category); null when the category does not say. */
function kindOf(i) {
  const c = norm([i.category, i.subcategory].join(' '));
  if (/\b(proof|sets?|mint sets?)\b/.test(c)) return 'set';
  if (/\b(notes?|banknotes?|currency|paper money)\b/.test(c)) return 'note';
  if (/\b(coins?|paisa|paise|anna|annas|pice)\b/.test(c)) return 'coin';
  return null;
}

/* ---------------- collections ---------------- */

const COLLECTIONS = [
  { key: 'british', slug: 'british-india', title: 'British India Coins & Banknotes', name: 'British India',
    intro: 'Coins and banknotes of British India (up to 1947), listed by sellers on {site}.',
    line: 'Coins and notes issued up to 1947',
    test: (i) => isBritishIndia(i) },
  { key: 'fancy', slug: 'fancy-number-notes', title: 'Fancy Number Banknotes (786, Solid, Ladder, Radar)', name: 'Fancy numbers',
    intro: 'Banknotes with special serial numbers – 786, solid, ladder, radar, repeater and low numbers – listed on {site}.',
    line: 'Notes with special serial numbers',
    test: (i) => { const f = String(i.fancy_type || '').trim().toLowerCase(); return !!f && f !== 'none'; } },
  { key: 'coins', slug: 'rare-coins', title: 'Old & Rare Coins for Collectors', name: 'Rare coins',
    intro: 'Old and collectible coins – Indian and from around the world – listed by sellers on {site}.',
    line: 'Collectible coins, Indian and foreign',
    test: (i) => kindOf(i) === 'coin' },
  { key: 'notes', slug: 'old-banknotes', title: 'Old Banknotes & Currency Notes for Collectors', name: 'Historical banknotes',
    intro: `Banknotes issued in ${HISTORICAL_UNTIL} or earlier, listed by sellers on {site}.`,
    line: `Banknotes issued in ${HISTORICAL_UNTIL} or earlier`,
    test: (i) => { const y = yearOf(i); return kindOf(i) === 'note' && y !== null && y <= HISTORICAL_UNTIL; } },
  { key: 'foreign', slug: 'foreign-coins-banknotes', title: 'Foreign Coins & Banknotes', name: 'Foreign currency',
    intro: 'Coins and banknotes from countries other than India, listed by sellers on {site}.',
    line: 'Coins and notes from countries other than India',
    test: (i) => !!norm(i.country) && !isIndia(i) },
  { key: 'proof', slug: 'proof-and-unc-sets', title: 'Proof Sets & UNC Sets', name: 'Proof & UNC sets',
    intro: 'Proof sets and uncirculated (UNC) sets listed by sellers on {site}.',
    line: 'Proof and uncirculated sets',
    test: (i) => kindOf(i) === 'set' || /\bproof\b/.test(norm(i.grade)) }
];

/* ---------------- data check (read only) ---------------- */

const GRADES = ['g', 'vg', 'f', 'vf', 'xf', 'ef', 'au', 'aunc', 'unc', 'gem unc', 'proof', 'pr', 'ms', 'pf', 'circulated', 'fine'];

/** What looks missing or doubtful in a product's details (nothing is changed or guessed). */
function dataProblems(i, thisYear = new Date().getFullYear()) {
  const out = [];
  const name = norm(i.name);
  const kind = kindOf(i);
  const y = yearOf(i);
  if (!norm(i.country)) out.push(['country', 'Country is empty']);
  if (!String(i.year_series || '').trim()) out.push(['year', 'Year is empty']);
  else if (y === null) out.push(['year', `Year "${i.year_series}" has no 4-digit year`]);
  else if (y > thisYear) out.push(['year', `Year ${y} is in the future`]);
  if (!kind) out.push(['type', `Category "${[i.category, i.subcategory].filter(Boolean).join(' / ') || 'none'}" does not say note, coin or set`]);
  if (kind === 'note' && !String(i.denomination || '').trim()) out.push(['denomination', 'Note without a denomination']);
  if (!String(i.grade || '').trim()) out.push(['grade', 'Grade is empty']);
  else if (!GRADES.some((g) => norm(i.grade).startsWith(g))) out.push(['grade', `Grade "${i.grade}" is not a usual grade (G … UNC)`]);
  // the title says one thing, the fields another
  if (/\b(india|indian|rupees?|annas?|paise|paisa|pice)\b/.test(name) && norm(i.country) && !isIndia(i)) out.push(['country', `Title looks Indian but Country is "${i.country}"`]);
  if (kind === 'coin' && /\b(note|banknote|currency note)\b/.test(name)) out.push(['type', 'Title says note but the category is coins']);
  if (kind === 'note' && /\bcoin\b/.test(name)) out.push(['type', 'Title says coin but the category is notes']);
  const ty = /(?:^|\D)(1[5-9]\d\d|20\d\d)(?!\d)/.exec(String(i.name || ''));
  if (ty && y !== null && Number(ty[1]) !== y && !String(i.year_series).includes(ty[1])) out.push(['year', `Title has ${ty[1]} but Year is ${i.year_series}`]);
  return out;
}

/* ---------------- delivery and totals (before the invoice) ---------------- */

/** Delivery for one seller's cart: { amount: number | null (null = the seller has not set it), free: boolean }. */
function deliveryFor(subtotal, d) {
  const charge = d && d.charge != null ? Number(d.charge) : null;
  const freeAbove = d && d.freeAbove != null ? Number(d.freeAbove) : null;
  if (freeAbove != null && subtotal >= freeAbove) return { amount: 0, free: true };
  if (charge == null) return { amount: null, free: false };
  return { amount: charge, free: charge === 0 };
}
/** Subtotal, delivery and total of one seller's cart lines ({ price, qty }). total is null while the delivery is not known. */
function cartTotals(lines, d) {
  const subtotal = Math.round(lines.reduce((s, l) => s + Number(l.price || 0) * Number(l.qty || 0), 0) * 100) / 100;
  const del = deliveryFor(subtotal, d);
  return { subtotal, delivery: del.amount, free: del.free, total: del.amount == null ? null : Math.round((subtotal + del.amount) * 100) / 100 };
}

module.exports = { norm, words, distance, searchFields, scoreItem, search, closeMatches, HISTORICAL_UNTIL, yearOf, isIndia, isBritishIndia, kindOf, COLLECTIONS, GRADES, dataProblems, deliveryFor, cartTotals };
