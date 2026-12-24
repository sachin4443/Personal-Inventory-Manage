#!/usr/bin/env node
'use strict';
/**
 * Builds web/public/data/pincodes.json (6-digit PIN code → district and state) for the checkout's autofill.
 * Source: "All India Pincode Directory", India Post, data.gov.in, Government Open Data License – India (GODL).
 * Usage: node scripts/build-pincodes.js path/to/pincode.csv
 * Output: { source, states: [...], districts: [[name, stateIndex], ...], pins: { "110001": districtIndex, ... } }
 */
const fs = require('fs');
const path = require('path');

const file = process.argv[2];
if (!file) { console.error('Usage: node scripts/build-pincodes.js pincode.csv'); process.exit(1); }
const title = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/(^|[\s(/-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bAnd\b/g, 'and');
const parse = (line) => { const out = []; let cur = ''; let q = false; for (let k = 0; k < line.length; k++) { const c = line[k]; if (q) { if (c === '"' && line[k + 1] === '"') { cur += '"'; k++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };

const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
const head = parse(lines[0]);
const col = (n) => head.indexOf(n);
const [P, D, S] = [col('Pincode'), col('District'), col('StateName')];
if (P < 0 || D < 0 || S < 0) throw new Error('Columns Pincode, District, StateName not found');
const votes = new Map(); // pin → Map("district|state" → count)
for (const l of lines.slice(1)) {
  const r = parse(l);
  const pin = String(r[P]).trim();
  if (!/^[1-8]\d{5}$/.test(pin) || !r[D] || !r[S] || /^na$/i.test(r[D])) continue;
  const k = `${title(r[D])}|${title(r[S])}`;
  const m = votes.get(pin) || new Map(); m.set(k, (m.get(k) || 0) + 1); votes.set(pin, m);
}
const states = []; const districts = []; const sIdx = new Map(); const dIdx = new Map(); const pins = {};
for (const pin of [...votes.keys()].sort()) {
  const [k] = [...votes.get(pin).entries()].sort((a, b) => b[1] - a[1])[0]; // the district most of its post offices name
  if (!dIdx.has(k)) {
    const [d, s] = k.split('|');
    if (!sIdx.has(s)) { sIdx.set(s, states.length); states.push(s); }
    dIdx.set(k, districts.length); districts.push([d, sIdx.get(s)]);
  }
  pins[pin] = dIdx.get(k);
}
const out = path.join(__dirname, '../web/public/data/pincodes.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ source: 'All India Pincode Directory, India Post (data.gov.in), Government Open Data License – India', states, districts, pins }));
console.log(`${Object.keys(pins).length} PIN codes, ${districts.length} districts, ${states.length} states → ${out} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
