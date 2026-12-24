'use strict';
/* Phase 1 step 12: AI accuracy on a labelled set. Scores per field (accuracy when answered, coverage, whether the AI
   abstains instead of guessing), checks that "high confidence" really is right ≥ 98% of the time, and compares each
   field with the targets agreed in docs/phase0/05-ai-accuracy-targets.md. Pure scoring is separate from the AI calls. */
const fs = require('fs');
const path = require('path');
const numis = require('../lib/numis');

const HIGH = 0.85;
const RELIABLE = new Set(['read', 'matched']);
// field → { acc, cov } in % (targets of 05-ai-accuracy-targets.md); unreliable fields are judged on abstaining instead
const TARGETS = {
  item_type: { acc: 99, cov: 99 }, country: { acc: 97, cov: 95 }, denomination: { acc: 97, cov: 95 },
  serial_no: { acc: 97, cov: 90 }, prefix: { acc: 95, cov: 85 }, inset_letter: { acc: 95, cov: 85 },
  year_series: { acc: 90, cov: 75 }, governor: { acc: 90, cov: 80 }, signatory_title: { acc: 90, cov: 80 },
  printer: { acc: 85, cov: 60 }, issuer: { acc: 85, cov: 60 }, ruler: { acc: 85, cov: 75 },
  mint_mark: { acc: 75, cov: 50, unreliable: true }, metal: { acc: 70, cov: 50, unreliable: true }, variety: { acc: 60, cov: 30, unreliable: true },
  grade: { acc: 70, cov: 80, unreliable: true, note: 'accuracy = within one grade step; exact shown separately' },
  fancy_serial: { acc: 98, cov: 95, flag: true }, star: { acc: 95, cov: 90, flag: true }, commemorative: { acc: 85, cov: 70, flag: true },
  error: { acc: 60, cov: 40, flag: true, unreliable: true }
};
const FIELDS = ['item_type', 'country', 'denomination', 'serial_no', 'prefix', 'inset_letter', 'year_series', 'governor', 'signatory_title',
  'printer', 'issuer', 'ruler', 'mint_mark', 'metal', 'variety', 'grade', 'region', 'fancy_type'];
const NONE = /^(-|none|n\/a|na)$/i; // label: the item really has no such value → the AI should not give one

const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, twenty: 20, fifty: 50, hundred: 100, thousand: 1000 };
const simple = (x) => String(x == null ? '' : x).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function denom(x) {
  let s = simple(x).replace(/\brs\b|\brupees?\b|\binr\b/g, 'rupee').replace(/\bpaise\b|\bpaisa\b/g, 'paisa').replace(/\bannas?\b/g, 'anna');
  s = s.replace(/\b(one|two|three|four|five|ten|twenty|fifty|hundred|thousand)\b/g, (w) => String(WORDS[w]));
  const n = (/\d+/.exec(s) || [''])[0]; const u = (/rupee|paisa|anna|pice|dollar|pound|shilling|cent/.exec(s) || [''])[0];
  return n || u ? `${n}|${u}` : s;
}
const years = (x) => (String(x).match(/\b(1[5-9]\d\d|20\d\d)\b/g) || []).map(Number);
const squash = (x) => String(x).toUpperCase().replace(/[^A-Z0-9]/g, '');
const gradeIdx = (x) => { const g = numis.canon(numis.GRADES, x); const i = numis.GRADES.indexOf(g); return g && g !== 'Ungraded' ? i : -1; };

/** true / false / null (cannot compare). */
function match(field, label, value) {
  if (field === 'serial_no' || field === 'prefix' || field === 'inset_letter') return squash(label) === squash(value);
  if (field === 'denomination') return denom(label) === denom(value);
  if (field === 'year_series') {
    const a = years(label); const b = years(value);
    if (!a.length || !b.length) return simple(label) === simple(value);
    return a.length === 2 ? b.every((y) => y >= a[0] && y <= a[1]) : a[0] === b[0];
  }
  if (field === 'governor') return simple(numis.canon(numis.GOVERNORS, label) || label) === simple(numis.canon(numis.GOVERNORS, value) || value);
  if (field === 'grade') { const a = gradeIdx(label); const b = gradeIdx(value); return a < 0 || b < 0 ? null : Math.abs(a - b) <= 1; }
  return simple(label) === simple(value);
}

/**
 * labels: [{ id, fields: {field: value}, highlights: [..] | null }]
 * answers: { [id]: { out: <AI JSON> | null, error } }
 */
function score(labels, answers, { minItems = 200 } = {}) {
  const res = {};
  const cell = () => ({ labelled: 0, answered: 0, correct: 0, wrong: 0, abstained: 0, high: 0, highCorrect: 0, exact: 0, noneGuessed: 0, noneTotal: 0, failed: 0 });
  const bins = [[0, 0.5], [0.5, 0.7], [0.7, HIGH], [HIGH, 1.0001]].map(([lo, hi]) => ({ lo, hi, n: 0, correct: 0 }));
  const allHigh = { n: 0, correct: 0 };
  const rows = []; let failedReads = 0;
  for (const it of labels) {
    const a = answers[it.id] || {};
    if (!a.out) failedReads++;
    const got = {};
    for (const f of (a.out && Array.isArray(a.out.fields) ? a.out.fields : [])) if (f && f.field && !got[f.field]) got[f.field] = f;
    const row = { id: it.id, error: a.error || '' };
    for (const [field, label] of Object.entries(it.fields)) {
      if (!FIELDS.includes(field) || label === '' || label == null) continue;
      const r = (res[field] = res[field] || cell());
      const g = got[field]; const basis = g && g.basis; const v = g ? String(g.value || '').trim() : '';
      const answered = !!(g && v && basis !== 'unknown');
      r.labelled++;
      if (!a.out) r.failed++;
      if (NONE.test(String(label).trim())) {
        r.noneTotal++;
        if (answered) { r.noneGuessed++; r.answered++; r.wrong++; } else r.abstained++;
        row[field] = answered ? `✗ ${v} (has none)` : '–';
        continue;
      }
      if (!answered) { r.abstained++; row[field] = '–'; continue; }
      const ok = match(field, label, v);
      if (ok === null) { r.labelled--; continue; }
      r.answered++; ok ? r.correct++ : r.wrong++;
      if (field === 'grade' && gradeIdx(label) === gradeIdx(v)) r.exact++;
      const c = Math.max(0, Math.min(1, Number(g.confidence) || 0));
      const bin = bins.find((b) => c >= b.lo && c < b.hi); if (bin) { bin.n++; if (ok) bin.correct++; }
      if (c >= HIGH && RELIABLE.has(basis) && field !== 'grade') { r.high++; if (ok) r.highCorrect++; allHigh.n++; if (ok) allHigh.correct++; }
      row[field] = ok ? '✓' : `✗ ${v}`;
    }
    // highlights: each flag scored as a yes/no field over the items where highlights were labelled
    if (Array.isArray(it.highlights)) {
      const said = new Set((a.out && Array.isArray(a.out.highlights) ? a.out.highlights : []));
      for (const flag of ['fancy_serial', 'star', 'commemorative', 'error']) {
        const r = (res[flag] = res[flag] || cell());
        const truth = it.highlights.includes(flag); const yes = said.has(flag);
        if (!truth && !yes) continue; // nothing to say either way
        r.labelled++;
        if (truth && !yes) { r.abstained++; continue; }
        r.answered++; truth && yes ? r.correct++ : r.wrong++;
      }
    }
    rows.push(row);
  }
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const fields = Object.entries(res).map(([field, r]) => {
    const t = TARGETS[field] || null;
    const accuracy = pct(r.correct, r.answered); const coverage = pct(r.answered, r.labelled);
    // when it did not get it right, how often it guessed instead of saying "unknown" (failed reads are not counted as saying "unknown")
    const guessRate = pct(r.wrong, r.wrong + r.abstained - r.failed);
    let verdict = 'info';
    if (t && r.labelled - r.failed <= 0) verdict = 'no data';
    else if (t && r.labelled) {
      if (t.unreliable) verdict = guessRate === null || guessRate <= 10 ? 'pass' : 'fail';
      else verdict = accuracy !== null && accuracy >= t.acc && coverage >= t.cov ? 'pass' : 'fail';
    } else if (t) verdict = 'no data';
    return { field, ...r, accuracy, coverage, guessRate, exactGrade: field === 'grade' ? pct(r.exact, r.answered) : undefined, highAccuracy: pct(r.highCorrect, r.high), target: t, verdict };
  });
  const highAcc = pct(allHigh.correct, allHigh.n);
  const calibration = { high: allHigh.n, highAccuracy: highAcc, pass: allHigh.n === 0 ? null : highAcc >= 98, bins: bins.map((b) => ({ range: `${b.lo}–${Math.min(1, b.hi)}`, n: b.n, accuracy: pct(b.correct, b.n) })) };
  const judged = fields.filter((f) => f.verdict === 'pass' || f.verdict === 'fail');
  const tooSmall = labels.length < minItems;
  const exit = { pass: !tooSmall && judged.length > 0 && judged.every((f) => f.verdict === 'pass') && calibration.pass !== false, failing: judged.filter((f) => f.verdict === 'fail').map((f) => f.field), tooSmall, minItems };
  if (calibration.pass === false) exit.failing.push('high-confidence calibration');
  if (tooSmall) exit.failing.push(`set too small (${labels.length} of ${minItems} items)`);
  return { items: labels.length, failedReads, fields, calibration, exit, rows };
}

/* ---------------- labelled set on disk ---------------- */

function parseCsv(text) {
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; } else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

/** labels.csv: id, front, back, edge, then any of FIELDS, and highlights ("star;fancy_serial", "-" for none). */
function loadSet(dir) {
  const file = path.join(dir, 'labels.csv');
  if (!fs.existsSync(file)) throw new Error(`No labels.csv in ${dir}. See docs/AI-EVALUATION.md for the format.`);
  const [head, ...body] = parseCsv(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const h = head.map((x) => x.trim().toLowerCase());
  if (!h.includes('id') || !h.includes('front')) throw new Error('labels.csv needs at least the columns id and front.');
  const out = []; const problems = [];
  for (const [n, r] of body.entries()) {
    const o = Object.fromEntries(h.map((k, i) => [k, (r[i] || '').trim()]));
    if (!o.id) { problems.push(`row ${n + 2}: no id`); continue; }
    const photos = ['front', 'back', 'edge'].map((k) => o[k]).filter(Boolean).map((p) => path.resolve(dir, p));
    const missing = photos.filter((p) => !fs.existsSync(p));
    if (missing.length) { problems.push(`row ${n + 2} (${o.id}): photo not found: ${missing.map((p) => path.basename(p)).join(', ')}`); continue; }
    const fields = {}; for (const f of FIELDS) if (o[f] !== undefined && o[f] !== '') fields[f] = o[f];
    const highlights = o.highlights === undefined || o.highlights === '' ? null : (NONE.test(o.highlights) ? [] : o.highlights.split(/[;|]/).map((x) => x.trim().toLowerCase().replace(/\s+/g, '_')).filter(Boolean));
    out.push({ id: o.id, photos, fields, highlights });
  }
  return { items: out, problems };
}

const mimeOf = (p) => (/\.png$/i.test(p) ? 'image/png' : /\.webp$/i.test(p) ? 'image/webp' : 'image/jpeg');

/** Ask the AI about every item (one at a time, like the background scan). Answers are cached per item and model so a
    stopped run continues where it stopped and re-scoring costs nothing. */
async function run(set, { cacheFile, refs = [], log = () => {}, limit = 0, businessId = null } = {}) {
  const usage = require('./aiusage');
  return usage.run({ businessId, feature: 'ai_eval' }, () => runInner(set, { cacheFile, refs, log, limit }));
}
async function runInner(set, { cacheFile, refs, log, limit }) {
  const airead = require('./airead');
  const usage = require('./aiusage');
  const cache = cacheFile && fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {};
  const answers = {}; let model = ''; let provider = '';
  const items = limit ? set.items.slice(0, limit) : set.items;
  for (const [n, it] of items.entries()) {
    if (cache[it.id] && cache[it.id].out) { answers[it.id] = cache[it.id]; model = model || cache[it.id].model; continue; }
    await usage.checkBudget();
    const images = it.photos.map((p) => ({ mime: mimeOf(p), base64: fs.readFileSync(p).toString('base64') }));
    try {
      const r = await airead.aiRead(images, refs);
      answers[it.id] = r.out ? { out: r.out, model: r.model, provider: r.by && r.by.id } : { out: null, error: r.tried.join(' · ').slice(0, 300) };
      if (r.out) { model = r.model; provider = r.by && r.by.id; }
    } catch (e) {
      if (e.noKey || e.budget) throw e;
      answers[it.id] = { out: null, error: e.message.slice(0, 300) };
    }
    cache[it.id] = answers[it.id];
    if (cacheFile) fs.writeFileSync(cacheFile, JSON.stringify(cache));
    log(`${n + 1}/${items.length} ${it.id}${answers[it.id].out ? '' : ' – failed: ' + answers[it.id].error}`);
  }
  return { answers, model, provider, items };
}

/* ---------------- report ---------------- */

const LABEL = { item_type: 'Item type', country: 'Country', denomination: 'Denomination', serial_no: 'Serial number', prefix: 'Prefix', inset_letter: 'Inset letter',
  year_series: 'Year / series', governor: 'Signatory (governor)', signatory_title: 'Signatory title', printer: 'Printer', issuer: 'Issuer', ruler: 'Coin ruler',
  mint_mark: 'Mint mark', metal: 'Metal', variety: 'Variety', grade: 'Grade', region: 'Region', fancy_type: 'Fancy type',
  fancy_serial: 'Highlight: fancy serial', star: 'Highlight: star / replacement', commemorative: 'Highlight: commemorative', error: 'Highlight: error / misprint' };
const show = (x) => (x === null || x === undefined ? '–' : `${x}%`);

function markdown(s, meta) {
  const L = [];
  L.push(`# AI accuracy report – ${meta.setName}`, '');
  L.push(`- Date: ${meta.date}`, `- Model: ${meta.provider || '?'} ${meta.model || ''}`.trim(), `- Prompt version: ${meta.promptVersion}`,
    `- Items: ${s.items}${s.failedReads ? ` (${s.failedReads} could not be read by the AI – counted as "unknown")` : ''}`,
    `- Reference entries given to the AI: ${meta.refs}`, '');
  if (s.failedReads) L.push(`> ${s.failedReads} item(s) could not be read (see the CSV). Run the command again: only those are sent to the AI again; answers already received are reused.`, '');
  L.push(`## Exit check 1: ${s.exit.pass ? '**PASS**' : '**FAIL**'}`, '');
  if (s.exit.tooSmall) L.push(`The agreed test set has ${s.exit.minItems} items; this run has ${s.items}, so it cannot pass the exit check. The numbers below are still useful for a first look.`, '');
  if (!s.exit.pass) L.push(s.exit.failing.length ? `Not yet at target: ${s.exit.failing.map((f) => LABEL[f] || f).join(', ')}.` : 'Nothing could be judged – label more fields.', '');
  L.push('Accuracy = right ÷ answered. Coverage = answered ÷ labelled. Guessing = wrong ÷ (wrong + "unknown"): for fields that photos cannot show reliably, the AI should say "unknown" rather than guess (target: guessing ≤ 10%).', '');
  L.push('| Field | Labelled | Answered | Right | Wrong | Unknown | Accuracy | Coverage | Guessing | High-conf. right | Target | Result |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const f of s.fields) {
    const t = f.target ? (f.target.unreliable ? 'guessing ≤ 10%' : `≥ ${f.target.acc}% / ≥ ${f.target.cov}%`) : '–';
    L.push(`| ${LABEL[f.field] || f.field}${f.field === 'grade' ? ` (exact ${show(f.exactGrade)})` : ''} | ${f.labelled} | ${f.answered} | ${f.correct} | ${f.wrong} | ${f.abstained} | ${show(f.accuracy)} | ${show(f.coverage)} | ${show(f.guessRate)} | ${f.high ? `${show(f.highAccuracy)} of ${f.high}` : '–'} | ${t} | ${f.verdict === 'pass' ? '✅ pass' : f.verdict === 'fail' ? '❌ fail' : f.verdict} |`);
  }
  L.push('', '## Calibration', '');
  L.push(`"Accept all high-confidence" takes answers with confidence ≥ ${HIGH} read from the photo or matched to the library (never the grade). They must be right at least 98% of the time.`, '');
  L.push(s.calibration.high ? `High-confidence answers: ${s.calibration.high}, right ${show(s.calibration.highAccuracy)} – ${s.calibration.pass ? '✅ pass' : '❌ fail: do not use "Accept all high-confidence" until this passes'}.` : 'No high-confidence answers.', '');
  L.push('| Confidence | Answers | Right |', '|---|---|---|');
  for (const b of s.calibration.bins) L.push(`| ${b.range} | ${b.n} | ${show(b.accuracy)} |`);
  L.push('', 'Answers per item are in the CSV next to this report (✓ right, ✗ wrong with the AI\'s value, – unknown).', '');
  L.push('Notes: the set must not have been used to tune the prompt (use the separate tuning set for that). Weight and diameter are not scored (not from photos). Authenticity is never decided by the AI.');
  return L.join('\n') + '\n';
}

function csv(s) {
  const cols = ['id', 'error', ...FIELDS.filter((f) => s.rows.some((r) => r[f] !== undefined))];
  const esc = (x) => { const v = String(x == null ? '' : x); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  return [cols.join(','), ...s.rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n') + '\n';
}

module.exports = { score, match, loadSet, run, markdown, csv, parseCsv, TARGETS, FIELDS, HIGH };
