'use strict';
/**
 * Small, dependency-free .xlsx reader: returns the cell values of every sheet.
 * (Spreadsheet libraries refuse some real-world files, e.g. ones with notes/comments; this only reads values.)
 * Formula cells give their last calculated value.
 */
const zlib = require('zlib');
const { bad } = require('./errors');

function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw bad('This is not a valid .xlsx file.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw bad('This .xlsx file is damaged.');
    const method = buf.readUInt16LE(p + 10); const csize = buf.readUInt32LE(p + 20); const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28); const elen = buf.readUInt16LE(p + 30); const clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + elen + clen;
    if (!/^(xl\/|\[Content_Types\])/.test(name) || !/\.(xml|rels)$/.test(name)) continue;
    total += usize;
    if (total > 200 * 1024 * 1024) throw bad('The spreadsheet is too large.');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + csize);
    out.set(name, method === 0 ? data.toString('utf8') : zlib.inflateRawSync(data, { maxOutputLength: 100 * 1024 * 1024 }).toString('utf8'));
  }
  return out;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] !== undefined ? ENT[e] : m));
const attr = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? decode(m[1]) : null; };
const texts = (xml) => { let s = ''; const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g; let m; while ((m = re.exec(xml))) s += decode(m[1]); return s; };

function colIndex(ref) { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }

function parseSheet(xml, shared) {
  const rows = [];
  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g; let rm;
  while ((rm = rowRe.exec(xml))) {
    const rIdx = Number(attr(rm[1], 'r')) - 1;
    const row = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let cm; let auto = 0;
    while ((cm = cellRe.exec(rm[2]))) {
      const ref = attr(cm[1], 'r'); const t = attr(cm[1], 't') || 'n'; const body = cm[2] || '';
      const ci = ref ? colIndex(ref) : auto; auto = ci + 1;
      const vm = /<v>([\s\S]*?)<\/v>/.exec(body);
      let val = null;
      if (t === 's') val = vm ? shared[Number(vm[1])] : null;
      else if (t === 'inlineStr') val = texts(body);
      else if (t === 'b') val = vm ? vm[1] === '1' : null;
      else if (t === 'str' || t === 'e') val = vm ? decode(vm[1]) : null;
      else if (vm) { const num = Number(vm[1]); val = Number.isFinite(num) ? num : decode(vm[1]); }
      if (val !== null && val !== '') row[ci] = val;
    }
    rows[Number.isFinite(rIdx) && rIdx >= 0 ? rIdx : rows.length] = row;
  }
  return Array.from(rows, (r) => (r ? Array.from(r, (c) => (c === undefined ? '' : c)) : []));
}

/** → [{ name, rows: [[cell, ...], ...] }] in workbook order. */
function readXlsx(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw bad('This is not a valid .xlsx file. Save it as "Excel Workbook (.xlsx)" or CSV.');
  const files = unzip(buf);
  const wb = files.get('xl/workbook.xml');
  if (!wb) throw bad('This .xlsx file has no sheets.');
  const rels = files.get('xl/_rels/workbook.xml.rels') || '';
  const target = {};
  const relRe = /<Relationship\b([^>]*)\/?>/g; let m;
  while ((m = relRe.exec(rels))) target[attr(m[1], 'Id')] = attr(m[1], 'Target');
  const sst = files.get('xl/sharedStrings.xml') || '';
  const shared = []; const siRe = /<si>([\s\S]*?)<\/si>/g;
  while ((m = siRe.exec(sst))) shared.push(texts(m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')));
  const sheets = []; const shRe = /<sheet\b([^>]*)\/?>/g;
  while ((m = shRe.exec(wb))) {
    const name = attr(m[1], 'name'); const rid = attr(m[1], 'r:id');
    let t = target[rid] || ''; t = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
    const xml = files.get(t);
    if (xml) sheets.push({ name, rows: parseSheet(xml, shared) });
  }
  return sheets;
}

module.exports = { readXlsx };
