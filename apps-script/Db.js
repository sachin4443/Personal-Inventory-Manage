/**
 * Db.js — Google Sheets repository layer.
 * All reads map rows to plain objects by header name; all writes go through
 * here so values are type-coerced and sanitised against formula injection.
 * Callers that write MUST hold the script lock (see withLock_ in Security.js).
 */

var DB_MEMO_ = {};  // per-execution memo; Apps Script resets globals each request

function dbResetMemo_() { DB_MEMO_ = {}; }

function prop_(key) { return PropertiesService.getScriptProperties().getProperty(key); }

function db_() {
  if (DB_MEMO_.__ss) return DB_MEMO_.__ss;
  var id = prop_(PROP.DB_ID);
  if (!id) throw appError_('NOT_SETUP', 'Application is not set up. The owner must run setupApp() first.');
  DB_MEMO_.__ss = SpreadsheetApp.openById(id);
  return DB_MEMO_.__ss;
}

function sheet_(name) {
  var sh = db_().getSheetByName(name);
  if (!sh) throw appError_('DB', 'Missing sheet: ' + name);
  return sh;
}

function colTypes_(name) {
  var t = {};
  SCHEMA[name].cols.forEach(function (c) { t[c[0]] = c[1]; });
  return t;
}

/** Converts a raw cell value to the schema type. */
function fromCell_(v, type) {
  if (v instanceof Date) v = isoDateTime_(v);
  switch (type) {
    case 'n':
      if (v === '' || v === null || v === undefined) return 0;
      var n = Number(v); return isFinite(n) ? n : 0;
    case 'b':
      return v === true || v === 'TRUE' || v === 'true' || v === 1;
    case 'j':
      if (!v) return [];
      try { return JSON.parse(v); } catch (e) { return []; }
    default:
      return v === null || v === undefined ? '' : String(v);
  }
}

/** Converts a value for writing, neutralising formula injection in text cells. */
function toCell_(v, type) {
  switch (type) {
    case 'n':
      if (v === '' || v === null || v === undefined) return '';
      var n = Number(v); return isFinite(n) ? n : '';
    case 'b':
      return v === true || v === 'true';
    case 'j':
      return JSON.stringify(v || []);
    default:
      var s = v === null || v === undefined ? '' : String(v);
      return safeCellText_(s);
  }
}

/** Prefix text that Sheets would treat as a formula with an apostrophe (stored literally). */
function safeCellText_(s) {
  if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
  return s;
}

/** Reads all rows of a table as objects (each has a hidden _row number). Memoised per execution. */
function dbAll_(name) {
  if (DB_MEMO_[name]) return DB_MEMO_[name];
  var sh = sheet_(name);
  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  var out = [];
  if (lastRow >= 1 && lastCol >= 1) {
    var values = sh.getRange(1, 1, lastRow, lastCol).getValues();
    var headers = values[0].map(String);
    var types = colTypes_(name);
    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      var empty = true;
      for (var k = 0; k < row.length; k++) { if (row[k] !== '' && row[k] !== null) { empty = false; break; } }
      if (empty) continue;
      var obj = {};
      for (var c = 0; c < headers.length; c++) {
        var h = headers[c];
        if (!h || !types[h]) continue;
        obj[h] = fromCell_(row[c], types[h]);
      }
      Object.defineProperty(obj, '_row', { value: r + 1, enumerable: false, writable: true });
      out.push(obj);
    }
  }
  DB_MEMO_[name] = out;
  return out;
}

function dbHeaders_(name) {
  var sh = sheet_(name);
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
}

function dbGet_(name, keyVal) {
  var key = SCHEMA[name].key;
  var rows = dbAll_(name);
  for (var i = 0; i < rows.length; i++) if (rows[i][key] === keyVal) return rows[i];
  return null;
}

function rowFromObj_(name, headers, obj) {
  var types = colTypes_(name);
  return headers.map(function (h) { return types[h] ? toCell_(obj[h], types[h]) : ''; });
}

function dbInsert_(name, obj) {
  var sh = sheet_(name);
  var headers = dbHeaders_(name);
  sh.appendRow(rowFromObj_(name, headers, obj));
  delete DB_MEMO_[name];
  return obj;
}

function dbInsertMany_(name, objs) {
  if (!objs.length) return;
  var sh = sheet_(name);
  var headers = dbHeaders_(name);
  var rows = objs.map(function (o) { return rowFromObj_(name, headers, o); });
  var start = sh.getLastRow() + 1;
  sh.getRange(start, 1, rows.length, headers.length).setValues(rows);
  delete DB_MEMO_[name];
}

/** Updates the row whose key column equals keyVal with the fields in patch. Returns the merged object. */
function dbUpdate_(name, keyVal, patch) {
  var current = dbGet_(name, keyVal);
  if (!current) throw appError_('NOT_FOUND', name + ' record not found');
  var merged = {};
  Object.keys(current).forEach(function (k) { merged[k] = current[k]; });
  Object.keys(patch).forEach(function (k) { merged[k] = patch[k]; });
  var headers = dbHeaders_(name);
  sheet_(name).getRange(current._row, 1, 1, headers.length).setValues([rowFromObj_(name, headers, merged)]);
  delete DB_MEMO_[name];
  return merged;
}

/** Bulk update for many rows of the same table (patchFn returns patch or null). */
function dbUpdateWhere_(name, predicate, patchFn) {
  var rows = dbAll_(name).filter(predicate);
  if (!rows.length) return 0;
  var headers = dbHeaders_(name);
  var sh = sheet_(name);
  rows.forEach(function (row) {
    var patch = patchFn(row);
    if (!patch) return;
    var merged = {};
    Object.keys(row).forEach(function (k) { merged[k] = row[k]; });
    Object.keys(patch).forEach(function (k) { merged[k] = patch[k]; });
    sh.getRange(row._row, 1, 1, headers.length).setValues([rowFromObj_(name, headers, merged)]);
  });
  delete DB_MEMO_[name];
  return rows.length;
}

/** Replaces all data rows of a table (used by Lists editing and restore). */
function dbReplaceAll_(name, objs) {
  var sh = sheet_(name);
  var headers = dbHeaders_(name);
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, Math.max(headers.length, sh.getLastColumn())).clearContent();
  if (objs.length) {
    var rows = objs.map(function (o) { return rowFromObj_(name, headers, o); });
    sh.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }
  delete DB_MEMO_[name];
}

/** Strips the hidden _row and returns a plain copy safe to send to the browser. */
function plain_(obj, fields) {
  var out = {};
  (fields || Object.keys(obj)).forEach(function (k) { if (obj[k] !== undefined) out[k] = obj[k]; });
  return out;
}

/* ---------------- Settings (Config sheet) ---------------- */

function getSettings_() {
  if (DB_MEMO_.__settings) return DB_MEMO_.__settings;
  var s = {};
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) { s[k] = DEFAULT_SETTINGS[k]; });
  dbAll_('Config').forEach(function (r) {
    if (!(r.key in DEFAULT_SETTINGS)) return;
    var def = DEFAULT_SETTINGS[r.key];
    s[r.key] = typeof def === 'number' ? Number(r.value) || def : r.value;
  });
  DB_MEMO_.__settings = s;
  return s;
}

function setSetting_(key, value) {
  var existing = dbGet_('Config', key);
  if (existing) dbUpdate_('Config', key, { value: String(value), updatedAt: nowIso_() });
  else dbInsert_('Config', { key: key, value: String(value), updatedAt: nowIso_() });
  delete DB_MEMO_.__settings;
}

/* ---------------- Lists (dropdowns) ---------------- */

function getLists_() {
  var rows = dbAll_('Lists');
  var lists = {};
  Object.keys(DEFAULT_LISTS).forEach(function (k) { lists[k] = []; });
  rows.forEach(function (r) {
    Object.keys(lists).forEach(function (k) { if (r[k]) lists[k].push(r[k]); });
  });
  Object.keys(lists).forEach(function (k) { if (!lists[k].length) lists[k] = DEFAULT_LISTS[k].slice(); });
  return lists;
}

function saveLists_(lists) {
  var max = 0;
  Object.keys(DEFAULT_LISTS).forEach(function (k) { max = Math.max(max, (lists[k] || []).length); });
  var rows = [];
  for (var i = 0; i < max; i++) {
    var r = {};
    Object.keys(DEFAULT_LISTS).forEach(function (k) { r[k] = (lists[k] || [])[i] || ''; });
    rows.push(r);
  }
  dbReplaceAll_('Lists', rows);
}
