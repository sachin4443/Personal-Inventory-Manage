'use strict';
const { bad } = require('./errors');

const EMAIL = /^[^\s@<>()"',;:]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;

function email(v, field = 'Email') {
  const s = String(v || '').trim().toLowerCase();
  if (!EMAIL.test(s)) throw bad(`${field}: enter a valid email address.`);
  return s;
}
function str(v, { field = 'Value', max = 500, required = false, def = '' } = {}) {
  if (v === undefined || v === null) v = def;
  const s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  if (required && !s) throw bad(`${field} is required.`);
  if (s.length > max) throw bad(`${field} is too long (max ${max} characters).`);
  return s;
}
function num(v, { field = 'Number', min = -1e12, max = 1e12, def = 0, required = false, int = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${field} is required.`);
    return def;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw bad(`${field} must be a number.`);
  if (int && !Number.isInteger(n)) throw bad(`${field} must be a whole number.`);
  if (n < min || n > max) throw bad(`${field} must be between ${min} and ${max}.`);
  return n;
}
function id(v, field = 'id') {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw bad(`Invalid ${field}.`);
  return n;
}
function optId(v, field) { return v === undefined || v === null || v === '' ? null : id(v, field); }
function oneOf(v, list, { field = 'Value', def } = {}) {
  if ((v === undefined || v === null || v === '') && def !== undefined) return def;
  if (!list.includes(v)) throw bad(`${field} must be one of: ${list.join(', ')}.`);
  return v;
}
function date(v, { field = 'Date', required = true } = {}) {
  if (!v) { if (required) throw bad(`${field} is required.`); return null; }
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s + 'T00:00:00Z'))) throw bad(`${field} must be a valid date.`);
  return s;
}
function datetime(v, { field = 'Date & time', required = true } = {}) {
  if (!v) { if (required) throw bad(`${field} is required.`); return null; }
  const t = Date.parse(String(v));
  if (Number.isNaN(t)) throw bad(`${field} must be a valid date and time.`);
  return new Date(t).toISOString();
}
function bool(v, def = false) {
  if (v === undefined || v === null || v === '') return def;
  return v === true || v === 'true' || v === 1 || v === '1' || v === 'on';
}
function color(v, def) {
  const s = String(v || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : def;
}
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

module.exports = { email, str, num, id, optId, oneOf, date, datetime, bool, color, round2, round3, EMAIL };
