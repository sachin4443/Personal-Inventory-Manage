'use strict';
/**
 * 369numis AI Smart Listing: turns the AI's reading of the photos into a listing the seller reviews.
 *  - Authenticity rules: no "genuine / certified / rare / investment" claims, no certified grades, and no gold or silver
 *    claims from looks are passed on; fields the AI is unsure about are never filled, only offered as "needs verification".
 *  - Price suggestion only from real data (your sales, your listings, other 369numis listings), each with its source and date.
 *  - Duplicate check: the same serial number, or the same country + denomination + year (+ grade / prefix).
 */
const crypto = require('crypto');
const db = require('../db');
const numis = require('../lib/numis');

const CLAIM = /\b(authentic(ity)?|genuine|certified|certificate|guarantee[ds]?|graded by|pcgs|ngc|pmg|slabbed|investment|invest|rare|rarity|scarce|scarcity|valuable|worth|priceless|one[- ]of[- ]a[- ]kind|museum[- ]quality|limited supply|appreciat\w*)\b|\b(ms|pf|pr|vf|xf|ef|au|f)[- ]?\d{2}\b/i;
const PRECIOUS = /\b(gold|silver|platinum|sterling|bullion)\b/i;
const every = (re) => new RegExp(re.source, 'gi'); // the same words, every time they appear
const sentences = (s) => String(s || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).filter(Boolean);
/** Drops every sentence that makes a claim the photos cannot prove (and precious-metal sentences unless allowed). */
function safeText(s, { metalOk = false } = {}) {
  return sentences(s).filter((x) => !CLAIM.test(x) && (metalOk || !PRECIOUS.test(x))).join(' ');
}
/** A title / name without claim words or a metal guessed from looks. */
function safeTitle(s, { metalOk = false } = {}) {
  let t = String(s || '').replace(every(CLAIM), '').replace(/\s{2,}/g, ' ');
  if (!metalOk) t = t.replace(every(PRECIOUS), '');
  return t.replace(/\s*([–|-])\s*([–|-]\s*)+/g, ' $1 ').replace(/^[\s–|-]+|[\s–|-]+$/g, '').replace(/\s{2,}/g, ' ').trim();
}
const list = (s, max = 15) => [...new Set(String(s || '').split(/[,;\n]/).map((x) => x.trim().toLowerCase()).filter((x) => x && x.length <= 40 && !CLAIM.test(x)))].slice(0, max);
const CONDITION_WORDS = ['light wear', 'heavy wear', 'scratches', 'corrosion', 'toning', 'tarnish', 'creases', 'folds', 'tears', 'pinholes', 'stains', 'edge damage', 'cleaning marks', 'fading', 'handling marks'];
const CHECKS = { blurry: 'A photo looks blurred – take it again, holding the phone still.', dark: 'A photo is too dark – use better light.',
  glare: 'There is glare on the item – move away from direct light.', cut_off: 'Part of the item is outside a photo.',
  no_item: 'No coin or note was found in a photo.', same_photo_twice: 'The same photo was added twice.',
  back_missing: 'The reverse (back) photo is missing – add it for a complete listing.' };
const RANK = { low: 0, medium: 1, high: 2 };
const ID_FIELDS = ['country', 'denomination', 'yearSeries', 'governor', 'serialNo', 'prefix', 'ruler', 'issuer', 'mintMark', 'region', 'categoryId', 'itemType'];
const AI_TO_FORM = { category: 'categoryId', name: 'name', title: 'name' };

/**
 * Builds the reviewed listing from the AI's raw fields.
 * conf: AI Smart Listing settings (settings.listingView); tops: top categories [{id,name}].
 * Returns { confidence, fields (filled), maybe (not filled: "needs verification"), extra (shown to the seller), checks }.
 */
function build(f, { conf, tops, roles = [] }) {
  const low = (x) => String(x || '').toLowerCase().trim();
  const confidence = ['high', 'medium', 'low'].includes(low(f.confidence)) ? low(f.confidence) : 'medium';
  const unsure = new Set(list(f.lowFields, 30).map((k) => AI_TO_FORM[k] || k.replace(/[^a-z]/gi, '')).map((k) => Object.keys(FORM_KEYS).find((x) => x.toLowerCase() === k.toLowerCase()) || k));
  if (RANK[confidence] < RANK[conf.threshold]) ID_FIELDS.forEach((k) => unsure.add(k));
  const metal = String(f.metal || '').trim();
  const precious = PRECIOUS.test(metal);
  const cat = tops.find((c) => low(c.name) === low(f.category));
  const pick = (arr, val) => { const c = numis.canon(arr, val); return arr.includes(c) ? c : ''; };
  const itemType = ['banknote', 'coin', 'other'].includes(low(f.itemType)) ? low(f.itemType) : '';
  const all = {
    name: safeTitle(f.title || f.name).slice(0, 150), categoryId: cat ? cat.id : '', region: pick(numis.REGIONS, f.region), country: f.country, denomination: f.denomination,
    yearSeries: f.yearSeries, governor: pick(numis.GOVERNORS, f.governor), serialNo: f.serialNo, prefix: f.prefix, ruler: f.ruler, issuer: f.issuer,
    mintMark: f.mintMark, itemType, metal, grade: pick(numis.GRADES, f.grade)
  };
  const fields = {}; const maybe = {};
  for (const [k, val] of Object.entries(all)) {
    const v = typeof val === 'string' ? val.trim() : val;
    if (!v) continue;
    // never filled by the AI: anything it is unsure of, a grade (only the seller grades), a precious metal guessed from looks
    if (unsure.has(k) || k === 'grade' || (k === 'metal' && precious)) maybe[k] = v; else fields[k] = v;
  }
  const extra = { period: f.period || '', currency: f.currency || '', script: f.script || '', obverse: safeText(f.obverse), reverse: safeText(f.reverse),
    categoryName: cat ? '' : String(f.category || '').trim() };
  if (conf.descriptions) {
    const history = safeText(f.history);
    const tpl = conf.template ? conf.template.replace(/\{(country|denomination|year)\}/g, (_, k) => (k === 'year' ? f.yearSeries : f[k]) || '').trim() : '';
    fields.summary = safeText(f.summary).slice(0, 160);
    fields.description = [safeText(f.description), extra.obverse && `Front: ${extra.obverse}`, extra.reverse && `Back: ${extra.reverse}`, history && `Background: ${history}`, tpl]
      .filter(Boolean).join('\n\n').slice(0, 2000);
    extra.history = history;
  }
  if (conf.condition) {
    const seen = list(f.conditionNotes, 15).filter((x) => CONDITION_WORDS.includes(x));
    extra.condition = seen;
    const sum = safeText(f.conditionSummary).slice(0, 300);
    // a preliminary note only: the seller confirms it (never filled on its own)
    const note = [sum, seen.length ? `Visible: ${seen.join(', ')}.` : ''].filter(Boolean).join(' ');
    if (note) maybe.conditionNote = (note + ' (Preliminary visual note – not a certified grade.)').slice(0, 400);
  }
  if (conf.seo) {
    fields.seoTitle = safeTitle(f.seoTitle || f.title).slice(0, 70);
    fields.seoDescription = safeText(f.seoDescription).slice(0, 170);
    fields.altText = safeTitle(f.altText).slice(0, 150);
    fields.tags = list(f.keywords, 15);
  }
  for (const k of Object.keys(fields)) if (fields[k] === '' || (Array.isArray(fields[k]) && !fields[k].length)) delete fields[k];
  const checks = list(f.photoChecks, 10).filter((x) => CHECKS[x]);
  if (roles.length && roles.includes('front') && !roles.includes('back') && itemType !== 'other' && !checks.includes('back_missing')) checks.push('back_missing');
  return { confidence, fields, maybe, extra, checks: checks.map((k) => ({ key: k, msg: CHECKS[k] })) };
}
const FORM_KEYS = { name: 1, categoryId: 1, region: 1, country: 1, denomination: 1, yearSeries: 1, governor: 1, serialNo: 1, prefix: 1, ruler: 1, issuer: 1, mintMark: 1, itemType: 1, metal: 1, grade: 1 };

/* the same photos are not read twice (30 minutes, 40 answers) */
const cache = new Map();
const keyOf = (images, extra) => crypto.createHash('sha256').update(images.map((x) => x.role + ':' + x.base64).join('|') + '|' + extra).digest('hex');
function cached(k) { const c = cache.get(k); if (c && c.until > Date.now()) return c.value; cache.delete(k); return null; }
function remember(k, value) { cache.set(k, { value, until: Date.now() + 30 * 60e3 }); while (cache.size > 40) cache.delete(cache.keys().next().value); }

/* ---------------- price suggestion: real data only ---------------- */
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
async function priceSuggest(bizId, q) {
  const s = (x) => String(x || '').trim().slice(0, 60);
  const country = s(q.country); const denom = s(q.denomination); const year = s(q.yearSeries); const grade = s(q.grade);
  if (!denom) return { count: 0, sources: [], note: 'Add the denomination first – prices are compared with items of the same kind.' };
  const exclude = Number(q.exclude) || 0;
  const like = (col, n) => `($${n} = '' OR ${col} ILIKE $${n})`;
  const params = [bizId, denom, country, year, exclude];
  const where = `lower(i.denomination) = lower($2) AND ${like('i.country', 3)} AND ${like('i.year_series', 4)} AND i.id <> $5`;
  const [sold, mine, market] = await Promise.all([
    db.many(`SELECT i.id, i.name, i.grade, l.rate::float AS price, t.date FROM txn_lines l JOIN txns t ON t.id = l.txn_id JOIN items i ON i.id = l.item_id
      WHERE t.business_id = $1 AND t.type = 'sale' AND t.date >= current_date - 730 AND l.rate > 0 AND ${where} ORDER BY t.date DESC LIMIT 15`, params),
    db.many(`SELECT i.id, i.name, i.grade, i.sale_price::float AS price, i.updated_at::date AS date FROM items i
      WHERE i.business_id = $1 AND i.active AND i.sale_price > 0 AND ${where} ORDER BY i.updated_at DESC LIMIT 15`, params),
    db.many(`SELECT i.id, i.name, i.grade, i.sale_price::float AS price, i.updated_at::date AS date FROM items i JOIN businesses b ON b.id = i.business_id
      WHERE i.business_id <> $1 AND b.shop_enabled AND b.market_visible AND i.active AND i.in_shop AND i.sale_price > 0 AND ${where} ORDER BY i.updated_at DESC LIMIT 15`, params)
  ]);
  const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
  const sources = [
    ...sold.map((r) => ({ kind: 'sale', label: 'Your sale', name: r.name, grade: r.grade || '', price: Math.round(r.price), date: day(r.date) })),
    ...mine.map((r) => ({ kind: 'listing', label: 'Your listing', name: r.name, grade: r.grade || '', price: Math.round(r.price), date: day(r.date) })),
    ...market.map((r) => ({ kind: 'market', label: '369numis listing (another seller)', name: r.name, grade: r.grade || '', price: Math.round(r.price), date: day(r.date) }))
  ];
  if (!sources.length) return { count: 0, sources: [], note: 'No similar items with a price yet – set the price yourself.' };
  // same grade first when there are enough of them
  const sameGrade = grade ? sources.filter((x) => x.grade && x.grade.toLowerCase() === grade.toLowerCase()) : [];
  const basis = sameGrade.length >= 2 ? sameGrade : sources;
  const prices = basis.map((x) => x.price);
  return { count: sources.length, low: Math.min(...prices), median: median(prices), high: Math.max(...prices), basis: basis === sameGrade ? 'same grade' : 'all grades',
    sources, note: 'Based only on the items listed below. You decide the price.' };
}

/* ---------------- duplicate check ---------------- */
async function dupCheck(bizId, q) {
  const s = (x) => String(x || '').trim().slice(0, 60);
  const exclude = Number(q.exclude) || 0;
  const serial = s(q.serialNo).replace(/\s+/g, '');
  const out = [];
  if (serial.length >= 4) {
    for (const r of await db.many(`SELECT id, code, name, stock::float AS stock FROM items WHERE business_id = $1 AND id <> $3 AND replace(coalesce(serial_no, ''), ' ', '') ILIKE $2 LIMIT 5`, [bizId, serial, exclude])) {
      out.push({ ...r, why: 'same serial number', strong: true });
    }
  }
  const denom = s(q.denomination); const year = s(q.yearSeries);
  if (denom && year) {
    const rows = await db.many(`SELECT id, code, name, grade, prefix, stock::float AS stock FROM items WHERE business_id = $1 AND id <> $5 AND active
      AND lower(denomination) = lower($2) AND lower(coalesce(year_series, '')) = lower($3) AND ($4 = '' OR country ILIKE $4) ORDER BY id DESC LIMIT 8`, [bizId, denom, year, s(q.country), exclude]);
    for (const r of rows) {
      if (out.find((x) => x.id === r.id)) continue;
      const g = s(q.grade); const p = s(q.prefix);
      const close = (g && r.grade && g.toLowerCase() === r.grade.toLowerCase()) || (p && r.prefix && p.toLowerCase() === r.prefix.toLowerCase());
      out.push({ id: r.id, code: r.code, name: r.name, stock: r.stock, why: close ? 'same item, grade or prefix' : 'same denomination and year', strong: false });
    }
  }
  return { matches: out.slice(0, 8) };
}

const REGEN_KEYS = ['title', 'description', 'keywords', 'seo'];
module.exports = { REGEN_KEYS, build, safeText, safeTitle, CHECKS, keyOf, cached, remember, priceSuggest, dupCheck };
