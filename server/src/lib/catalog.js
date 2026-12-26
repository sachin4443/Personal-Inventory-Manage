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
    [[i.country, i.denomination, i.year_series, i.governor, i.ruler, i.grade, i.fancy_type, i.catalog_ref].join(' '), 2],
    [[i.serial_no, i.code, i.category, i.subcategory, i.region, i.metal, i.mint_mark, shopName || '', ...(Array.isArray(i.tags) ? i.tags : [])].join(' '), 1]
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
/** GST on the items: { percent, included } from the seller, or null (no GST). Added only when prices do not include it (as on the invoice). */
function gstFor(subtotal, g) {
  const p = g && Number(g.percent) > 0 ? Number(g.percent) : 0;
  if (!p) return { amount: 0, percent: 0, included: false };
  if (g.included) return { amount: 0, percent: p, included: true, inside: Math.round((subtotal - subtotal / (1 + p / 100)) * 100) / 100 };
  return { amount: Math.round(subtotal * p) / 100, percent: p, included: false };
}
/** Subtotal, GST, delivery & handling and total of one seller's cart lines ({ price, qty }). total is null while the delivery is not known. */
function cartTotals(lines, d, g) {
  const r2 = (x) => Math.round(x * 100) / 100;
  const subtotal = r2(lines.reduce((s, l) => s + Number(l.price || 0) * Number(l.qty || 0), 0));
  const del = deliveryFor(subtotal, d);
  const gst = gstFor(subtotal, g);
  return { subtotal, gst, delivery: del.amount, free: del.free, total: del.amount == null ? null : r2(subtotal + gst.amount + del.amount) };
}

/* ---------------- filters (shop sheet; kept in the address so Back and sharing work) ---------------- */

const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
/** Fancy-number groups for buyers; "None" or empty = not fancy. */
const FANCY_GROUPS = [['solid', 'Solid'], ['radar', 'Radar'], ['repeater', 'Repeater'], ['786', '786'], ['other', 'Other fancy']];
function fancyGroup(i) {
  const f = norm(i.fancy_type);
  if (!f || f === 'none') return null;
  if (/solid/.test(f)) return 'solid';
  if (/radar/.test(f)) return 'radar';
  if (/repeat/.test(f)) return 'repeater';
  if (/786/.test(f)) return '786';
  return 'other';
}
/** The list facets: key in the address, label, and the value of a product (a key for matching, a label to show). */
const FACETS = [
  { key: 'grade', label: 'Grade', value: (i) => clean(i.grade) },
  { key: 'country', label: 'Country', value: (i) => clean(i.country) },
  { key: 'denom', label: 'Denomination', value: (i) => clean(i.denomination) },
  { key: 'sign', label: 'Signatory', value: (i) => clean(i.governor) },
  { key: 'type', label: 'Type', value: (i) => clean(i.item_type), name: (v) => ({ banknote: 'Banknote', coin: 'Coin', set: 'Set', other: 'Other' }[norm(v)] || v) },
  { key: 'ruler', label: 'Ruler', value: (i) => clean(i.ruler) },
  { key: 'metal', label: 'Metal', value: (i) => clean(i.metal) },
  { key: 'fancy', label: 'Fancy number', value: (i) => fancyGroup(i) || '', name: (v) => (FANCY_GROUPS.find((g) => g[0] === v) || [v, v])[1] }
];
const facetKey = (v) => norm(v);

/** An empty set of filters. */
const noFilters = () => ({ grade: [], country: [], denom: [], sign: [], type: [], ruler: [], metal: [], fancy: [], yMin: '', yMax: '' });

/** Does the product pass the filters (leaving out one facet, for that facet's counts)? */
function matchFilters(i, f, skip = '') {
  for (const fc of FACETS) {
    if (fc.key === skip) continue;
    const want = f[fc.key] || [];
    if (want.length && !want.some((w) => facetKey(w) === facetKey(fc.value(i)))) return false;
  }
  if (skip !== 'year' && (f.yMin !== '' || f.yMax !== '')) {
    const y = yearOf(i);
    if (y == null) return false;
    if (f.yMin !== '' && y < Number(f.yMin)) return false;
    if (f.yMax !== '' && y > Number(f.yMax)) return false;
  }
  return true;
}

/** Options of one facet with counts among the products that pass every other filter; empty options are left out
 *  (a chosen option stays, with its count, so it can be removed). Most common first. */
function facetOptions(items, f, key) {
  const fc = FACETS.find((x) => x.key === key);
  const by = new Map();
  for (const i of items) {
    const v = fc.value(i);
    if (!v || !matchFilters(i, f, key)) continue;
    const k = facetKey(v);
    const e = by.get(k) || { value: v, label: fc.name ? fc.name(v) : v, count: 0 };
    e.count += 1; by.set(k, e);
  }
  for (const w of f[key] || []) if (!by.has(facetKey(w))) by.set(facetKey(w), { value: w, label: fc.name ? fc.name(w) : w, count: 0 });
  const out = [...by.values()];
  if (key === 'fancy') return out.sort((a, b) => FANCY_GROUPS.findIndex((g) => g[0] === a.value) - FANCY_GROUPS.findIndex((g) => g[0] === b.value));
  return out.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** The years present among the products that pass the other filters: { min, max } or null. */
function yearSpan(items, f) {
  let min = null; let max = null;
  for (const i of items) { const y = yearOf(i); if (y == null || !matchFilters(i, f, 'year')) continue; if (min == null || y < min) min = y; if (max == null || y > max) max = y; }
  return min == null ? null : { min, max };
}

/** How many filters are on. */
const filterCount = (f) => FACETS.reduce((n, fc) => n + (f[fc.key] || []).length, 0) + (f.yMin !== '' || f.yMax !== '' ? 1 : 0);

/** Filters ⇄ address (?grade=UNC,XF&country=India&y=1940-1970). Values are joined with "|" so commas in values are safe. */
function filtersToParams(f, sp) {
  for (const fc of FACETS) { if ((f[fc.key] || []).length) sp.set(fc.key, f[fc.key].join('|')); else sp.delete(fc.key); }
  if (f.yMin !== '' || f.yMax !== '') sp.set('y', `${f.yMin}-${f.yMax}`); else sp.delete('y');
  return sp;
}
function filtersFromParams(sp) {
  const f = noFilters();
  for (const fc of FACETS) { const v = sp.get(fc.key); if (v) f[fc.key] = v.split('|').map(clean).filter(Boolean).slice(0, 30); }
  const y = /^(\d{4})?-(\d{4})?$/.exec(sp.get('y') || '');
  if (y) { f.yMin = y[1] || ''; f.yMax = y[2] || ''; }
  return f;
}

/* ---------------- delivery address (checkout) ---------------- */

/** States and union territories, for the State list when the PIN code is not found. */
const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra',
  'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];
const emptyAddress = () => ({ line: '', landmark: '', city: '', state: '', pin: '' });
const okPin = (p) => /^[1-8]\d{5}$/.test(String(p || ''));
/** Indian mobile: 10 digits starting 6–9, with or without +91 / 0. */
const okMobile = (p) => /^(?:\+?91|0)?[6-9]\d{9}$/.test(String(p || '').replace(/[\s-]/g, ''));
/** The one-line address saved on the order: "House, street, Near landmark, City, State - 123456". */
function joinAddress(a) {
  const parts = [a.line, a.landmark && `Near ${a.landmark.replace(/^near\s+/i, '')}`, a.city, a.state].map((x) => clean(x)).filter(Boolean);
  return `${parts.join(', ')}${okPin(a.pin) ? ` - ${a.pin}` : ''}`;
}
/** Back from that line (or an older free-text address): the PIN code and, if it was written by joinAddress, the parts. */
function splitAddress(s, states = STATES) {
  const a = emptyAddress();
  let t = clean(s);
  if (!t) return a;
  const pm = /[\s,-]*\b([1-8]\d{5})\b\s*\.?$/.exec(t) || /\b([1-8]\d{5})\b/.exec(t);
  if (pm) { a.pin = pm[1]; t = clean(t.slice(0, pm.index) + t.slice(pm.index + pm[0].length)).replace(/[,\s-]+$/, ''); }
  const parts = t.split(',').map(clean).filter(Boolean);
  const st = parts.length > 2 && states.find((x) => x.toLowerCase() === parts[parts.length - 1].toLowerCase());
  if (st) {
    a.state = st; parts.pop(); a.city = parts.pop();
    const lm = parts.length > 1 && /^near\s+/i.test(parts[parts.length - 1]) ? parts.pop().replace(/^near\s+/i, '') : '';
    a.landmark = lm; a.line = parts.join(', ');
  } else a.line = t;
  return a;
}
/** Checks of the address form: { field: message } (empty = all right). */
function addressErrors(a) {
  const e = {};
  if (!okPin(a.pin)) e.pin = 'Enter the 6-digit PIN code.';
  if (clean(a.line).length < 5) e.line = 'Enter the house number and street.';
  if (!clean(a.city)) e.city = 'Enter the city or district.';
  if (!clean(a.state)) e.state = 'Choose the state.';
  return e;
}

/* ---------------- order timeline ---------------- */

/**
 * What happens to an order: Order placed > Seller confirms > Invoice sent > You pay > Shipped > Delivered.
 * From the order itself: publishing the invoice confirms the order; "You pay" is done when nothing is due on the invoice.
 * preview = at checkout, before the order exists.
 */
function orderStepsOf({ status = 'new', invoice = null, placed = true } = {}) {
  const published = !!invoice;
  const shipped = ['shipped', 'delivered'].includes(status);
  return [
    ['Order placed', placed, 'You send the order. Nothing to pay yet.'],
    ['Seller confirms', published || ['confirmed', 'shipped', 'delivered'].includes(status), 'The seller checks the item is ready for you.'],
    ['Invoice sent', published, 'The invoice comes to My orders and your email.'],
    ['You pay', published && Number(invoice.due) <= 0.004, 'Pay the invoice amount (UPI if the seller has it).'],
    ['Shipped', shipped, 'The seller packs and sends it.'],
    ['Delivered', status === 'delivered', 'Record an unboxing video – needed for any return.']
  ];
}

/* ---------------- short product titles for cards ---------------- */

const FILLER = new Set(['one', 'two', 'five', 'ten', 'twenty', 'fifty', 'hundred', 'thousand', 'half', 'quarter', 'fancy', 'number', 'serial', 'note', 'notes', 'banknote', 'banknotes', 'coin', 'coins', 'the', 'of', 'and', 'a', 'an', 'issue', 'rs', 're', 'with', 'for', 'in']);
const GRADE_WORDS = new Set(['unc', 'aunc', 'au', 'xf', 'ef', 'vf', 'f', 'vg', 'g', 'gem', 'proof', 'circulated', 'uncirculated', 'fine', 'xf+', 'vf+', 'au+', 'unc+']);
const ttlWords = (s) => norm(s).split(' ').filter(Boolean);
const stem = (w) => w.replace(/(ies)$/, 'y').replace(/(s)$/, '');
/**
 * The short card title "Country Denomination · Year · Key feature", from the product's own fields,
 * and the serial / prefix as a second line, so similar notes can be told apart.
 * Without a denomination the full name is kept (nothing is guessed). The product page keeps the full name.
 */
function cardTitle(i) {
  const serial = String(i.serial_no || '').trim();
  const second = serial ? `Serial ${serial}` : '';
  const country = String(i.country || '').trim();
  const denom = String(i.denomination || '').trim();
  if (!denom) return { title: String(i.name || '').trim(), second, short: false };
  const head = country && !norm(denom).includes(norm(country)) ? `${country} ${denom}` : denom;
  const y = yearOf(i);
  const year = y ? String(y) : String(i.year_series || '').trim().slice(0, 14);
  const fancy = String(i.fancy_type || '').trim();
  let feature = fancy && norm(fancy) !== 'none' ? fancy : '';
  if (!feature) {
    // what the name says beyond country, denomination, year and grade, e.g. "Gandhi Centenary"
    const used = new Set([...ttlWords(country), ...ttlWords(denom), ...ttlWords(i.year_series), ...ttlWords(i.grade)].map(stem));
    const raw = String(i.name || '').split(/[\s,()/|–-]+/).filter(Boolean);
    const keep = raw.filter((w) => { const n = norm(w); return n && !used.has(stem(n)) && !FILLER.has(n) && !GRADE_WORDS.has(n) && !/^\d{1,4}$/.test(n) && !/^₹/.test(w); });
    feature = keep.slice(0, 3).join(' ');
  }
  return { title: [head, year, feature].filter(Boolean).join(' · '), second, short: true };
}

/* ---------------- "Get the app" bar ---------------- */

const APPBAR_SNOOZE_DAYS = 30;
/** Shown from the second visit on, and not for 30 days after it was closed. */
function appBarDue({ visits, closedAt, now }) {
  if (!(Number(visits) >= 2)) return false;
  if (closedAt && now - Number(closedAt) < APPBAR_SNOOZE_DAYS * 86400000) return false;
  return true;
}

module.exports = { norm, words, distance, searchFields, scoreItem, search, closeMatches, HISTORICAL_UNTIL, yearOf, isIndia, isBritishIndia, kindOf, COLLECTIONS, GRADES, dataProblems, deliveryFor, gstFor, cartTotals, FANCY_GROUPS, fancyGroup, FACETS, noFilters, matchFilters, facetOptions, yearSpan, filterCount, filtersToParams, filtersFromParams, STATES, emptyAddress, okPin, okMobile, joinAddress, splitAddress, addressErrors, orderStepsOf, cardTitle, APPBAR_SNOOZE_DAYS, appBarDue };
