/**
 * Import.js — XLSX / XLS / CSV import with column mapping, duplicate detection,
 * preview and confirmation. Owner only.
 *
 * Flow:  importUpload → importAnalyze (sheets, headers, suggested mapping)
 *        → importPreview (validated rows + duplicates) → importCommit.
 * Commit re-validates everything on the server; the browser's preview is never trusted.
 * XLSX/XLS are converted to a temporary Google Sheet with the Drive advanced
 * service (Drive API v3), kept in the private Imports folder until the owner
 * clicks "Finish" (so Inventory, Purchases and Sales sheets can be imported from
 * one upload) and trashed then, or automatically after 24 hours.
 */

var IMPORT_TARGETS = {
  Inventory: {
    fields: {
      itemId: ['itemid', 'id', 'sku', 'itemcode', 'code'],
      category: ['category', 'type'],
      country: ['country', 'origin'],
      denomination: ['denomination', 'denom', 'facevalue', 'value'],
      yearSeries: ['yearseries', 'year', 'series'],
      title: ['itemtitledescription', 'itemtitle', 'title', 'description', 'name', 'item'],
      serialRef: ['serialnocatalogueref', 'serialno', 'serial', 'serialnumber', 'catalogueref', 'catalogref', 'ref'],
      grade: ['grade', 'condition'],
      collection: ['collection', 'group'],
      sellingPrice: ['sellingpriceunit', 'sellingprice', 'price', 'saleprice', 'mrp'],
      storageLocation: ['storagelocation', 'location', 'storage', 'box'],
      notes: ['notes', 'remarks', 'comment', 'comments'],
      openingQty: ['openingqty', 'openingstock', 'quantity', 'qty', 'stock'],
      openingUnitCost: ['openingunitcost', 'unitcost', 'cost', 'purchaseprice', 'costprice', 'buyprice']
    },
    required: []
  },
  Purchases: {
    fields: {
      date: ['date', 'purchasedate', 'orderdate'],
      invoiceNo: ['orderinvoiceno', 'invoiceno', 'invoice', 'orderno', 'order'],
      seller: ['sellersource', 'seller', 'source', 'vendor', 'supplier'],
      itemId: ['itemid', 'id', 'sku'],
      platform: ['platform', 'channel', 'marketplace'],
      qty: ['qty', 'quantity'],
      unitCost: ['unitcost', 'cost', 'price', 'unitprice'],
      shipping: ['shippingothercharges', 'shipping', 'shippingcharges', 'othercharges'],
      paymentMode: ['paymentmode', 'payment', 'paymentmethod'],
      trackingNo: ['trackingno', 'tracking', 'awb'],
      status: ['status', 'purchasestatus'],
      notes: ['notes', 'remarks']
    },
    required: ['itemId', 'qty', 'unitCost']
  },
  Sales: {
    fields: {
      date: ['date', 'saledate', 'orderdate'],
      orderNo: ['orderno', 'order', 'invoiceno'],
      buyer: ['buyernamehandle', 'buyer', 'buyername', 'customer'],
      itemId: ['itemid', 'id', 'sku'],
      channel: ['channel', 'platform'],
      qty: ['qty', 'quantity'],
      unitPrice: ['sellingpriceunit', 'sellingprice', 'unitprice', 'price'],
      shipCharged: ['shippingchargedtobuyer', 'shippingcharged'],
      shipCost: ['shippingcostpaid', 'shippingcost'],
      fee: ['platformfeeotherdeduction', 'platformfee', 'fee', 'fees', 'commission'],
      paymentStatus: ['paymentstatus', 'payment'],
      orderStatus: ['orderstatus', 'status'],
      trackingNo: ['trackingno', 'tracking', 'awb'],
      notes: ['notes', 'remarks']
    },
    required: ['itemId', 'qty', 'unitPrice']
  }
};

var NUMBER_FIELDS_ = ['sellingPrice', 'openingQty', 'openingUnitCost', 'qty', 'unitCost', 'shipping', 'unitPrice', 'shipCharged', 'shipCost', 'fee'];

function normHeader_(h) { return String(h || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

/* ---------------- Upload & read ---------------- */

function importUpload_(ctx, args) {
  var name = cleanFileName_(args.name);
  var ext = (name.split('.').pop() || '').toLowerCase();
  var kind = oneOf_(ext, ['xlsx', 'xls', 'csv'], 'File type (xlsx, xls, csv)');
  var b64 = String(args.base64 || '');
  var bytes = Utilities.base64Decode(b64);
  if (!bytes.length || bytes.length > APP.MAX_IMPORT_BYTES) throw appError_('VALIDATION', 'File is empty or larger than 20 MB.');
  var mime = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', csv: 'text/csv' }[kind];
  var folderId = folderId_(PROP.IMPORTS);
  var blob = Utilities.newBlob(bytes, mime, name);
  var original = DriveApp.getFolderById(folderId).createFile(blob);
  var state = { importId: randomId_('IMP'), kind: kind, name: name, originalId: original.getId(), convertedId: '' };
  if (kind !== 'csv') {
    var converted = Drive.Files.create({ name: 'IMPORT_TMP ' + name, mimeType: 'application/vnd.google-apps.spreadsheet', parents: [folderId] },
      Utilities.newBlob(bytes, mime, name));
    state.convertedId = converted.id;
  }
  CacheService.getScriptCache().put('IMP:' + state.importId, JSON.stringify(state), 21600);
  logAccess_(ctx, 'import.upload', state.importId, 'ok', name);
  return { importId: state.importId, name: name, sheets: importSheetNames_(state) };
}

function importState_(importId) {
  var raw = CacheService.getScriptCache().get('IMP:' + String(importId || ''));
  if (!raw) throw appError_('NOT_FOUND', 'Import session expired. Upload the file again.');
  return JSON.parse(raw);
}

function importSheetNames_(state) {
  if (state.kind === 'csv') return ['CSV'];
  return SpreadsheetApp.openById(state.convertedId).getSheets().map(function (s) { return s.getName(); });
}

function importReadSheet_(state, sheetName) {
  if (state.kind === 'csv') {
    var text = DriveApp.getFileById(state.originalId).getBlob().getDataAsString('UTF-8').replace(/^﻿/, '');
    return Utilities.parseCsv(text);
  }
  var sh = SpreadsheetApp.openById(state.convertedId).getSheetByName(sheetName);
  if (!sh) throw appError_('NOT_FOUND', 'Sheet not found: ' + sheetName);
  var lr = sh.getLastRow(), lc = sh.getLastColumn();
  if (!lr || !lc) return [];
  return sh.getRange(1, 1, lr, lc).getValues();
}

function detectHeaderRow_(values) {
  for (var r = 0; r < Math.min(values.length, 15); r++) {
    var texts = values[r].filter(function (v) { return typeof v === 'string' && v.trim() && isNaN(Number(v)); });
    if (texts.length >= 2) return r + 1;
  }
  return 1;
}

function suggestMapping_(target, headers) {
  var spec = IMPORT_TARGETS[target].fields;
  var normed = headers.map(normHeader_);
  var mapping = {};
  var used = {};
  Object.keys(spec).forEach(function (field) {
    var syns = spec[field];
    for (var s = 0; s < syns.length; s++) {
      var idx = normed.indexOf(syns[s]);
      if (idx !== -1 && !used[idx]) { mapping[field] = idx; used[idx] = true; return; }
    }
  });
  return mapping;
}

function guessTarget_(sheetName) {
  var n = normHeader_(sheetName);
  if (n.indexOf('purchase') !== -1 || n.indexOf('buy') !== -1) return 'Purchases';
  if (n.indexOf('sale') !== -1 || n.indexOf('sold') !== -1) return 'Sales';
  return 'Inventory';
}

function importAnalyze_(ctx, args) {
  var state = importState_(args.importId);
  var sheetName = String(args.sheetName || 'CSV');
  var values = importReadSheet_(state, sheetName);
  var headerRow = args.headerRow ? num_(args.headerRow, 'Header row', { min: 1, int: true }) : detectHeaderRow_(values);
  var headers = (values[headerRow - 1] || []).map(function (h) { return String(h || '').replace(/\s+/g, ' ').trim(); });
  var target = args.target ? oneOf_(args.target, Object.keys(IMPORT_TARGETS), 'Target') : guessTarget_(sheetName);
  var dataRows = values.slice(headerRow).filter(function (r) { return r.some(function (v) { return v !== '' && v !== null; }); });
  return {
    sheetName: sheetName, target: target, headerRow: headerRow, headers: headers,
    fields: Object.keys(IMPORT_TARGETS[target].fields), required: IMPORT_TARGETS[target].required,
    mapping: suggestMapping_(target, headers),
    sample: values.slice(headerRow, headerRow + 5).map(function (r) { return r.map(displayCell_); }),
    totalRows: dataRows.length
  };
}

function displayCell_(v) { return v instanceof Date ? Utilities.formatDate(v, APP.TZ, 'yyyy-MM-dd') : String(v === null ? '' : v); }

/* ---------------- Parsing & validation ---------------- */

var MONTHS_ = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function parseImportDate_(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (v instanceof Date) return Utilities.formatDate(v, APP.TZ, 'yyyy-MM-dd');
  var s = String(v).trim();
  var m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return ymd_(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(s))) return ymd_(yr_(+m[3]), +m[2], +m[1]); // dd/mm/yyyy (India)
  if ((m = /^(\d{1,2})[\s\-]([A-Za-z]{3})[A-Za-z]*[\s\-,]+(\d{2,4})$/.exec(s)) && MONTHS_[m[2].toLowerCase()]) {
    return ymd_(yr_(+m[3]), MONTHS_[m[2].toLowerCase()], +m[1]);
  }
  if (/^\d{5}$/.test(s)) { // spreadsheet serial date
    var d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
    return ymd_(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  throw new Error('Unrecognised date "' + s + '"');
}

function yr_(y) { return y < 100 ? 2000 + y : y; }
function ymd_(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) throw new Error('Invalid date');
  return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
}

function matchList_(v, list) {
  if (!v) return '';
  var n = normHeader_(v);
  for (var i = 0; i < list.length; i++) if (normHeader_(list[i]) === n) return list[i];
  return null;
}

function itemFingerprint_(o) {
  return [o.category, o.country, o.denomination, o.yearSeries, o.serialRef, o.title].map(normHeader_).join('|');
}
function purchaseFingerprint_(o) { return [o.date, o.itemId, o.qty, o.unitCost, normHeader_(o.invoiceNo)].join('|'); }
function saleFingerprint_(o) { return [o.date, o.itemId, o.qty, o.unitPrice, normHeader_(o.orderNo)].join('|'); }

function cleanMapping_(target, mapping, width) {
  var spec = IMPORT_TARGETS[target].fields;
  var out = {};
  Object.keys(mapping || {}).forEach(function (field) {
    if (!spec[field]) throw appError_('VALIDATION', 'Unknown field in mapping: ' + field);
    var v = mapping[field];
    if (v === '' || v === null || v === undefined || v === -1) return;
    var idx = num_(v, 'Column', { min: 0, int: true });
    if (idx >= width) throw appError_('VALIDATION', 'Mapped column out of range for ' + field);
    out[field] = idx;
  });
  IMPORT_TARGETS[target].required.forEach(function (f) {
    if (out[f] === undefined) throw appError_('VALIDATION', 'Map a column to the required field "' + f + '".');
  });
  return out;
}

/**
 * Builds validated import rows. Returns { rows, counts } where each row has
 * rowNum, record, errors[], dup ('', 'existing', 'inFile', 'possible') and action.
 */
function buildImport_(state, args) {
  var target = oneOf_(args.target, Object.keys(IMPORT_TARGETS), 'Target');
  var values = importReadSheet_(state, String(args.sheetName || 'CSV'));
  var headerRow = num_(args.headerRow || 1, 'Header row', { min: 1, int: true });
  var width = (values[headerRow - 1] || []).length;
  var mapping = cleanMapping_(target, args.mapping, width);
  var dupMode = oneOf_(String(args.dupMode || 'skip'), ['skip', 'update', 'import'], 'Duplicate handling');
  var lists = getLists_();

  var existingItems = {}, existingFp = {}, deletedIds = {};
  dbAll_('Items').forEach(function (it) {
    if (it.deleted) { deletedIds[it.itemId] = true; return; }
    existingItems[it.itemId] = true; existingFp[itemFingerprint_(it)] = it.itemId;
  });
  var existingTx = {};
  if (target === 'Purchases') livePurchases_().forEach(function (p) { existingTx[purchaseFingerprint_(p)] = true; });
  if (target === 'Sales') liveSales_().forEach(function (s) { existingTx[saleFingerprint_(s)] = true; });

  var seen = {};
  var rows = [];
  for (var r = headerRow; r < values.length; r++) {
    var src = values[r];
    var raw = {};
    var empty = true;
    Object.keys(mapping).forEach(function (f) {
      var v = src[mapping[f]];
      if (v !== '' && v !== null && v !== undefined) empty = false;
      raw[f] = v;
    });
    if (empty) continue;
    var errors = [];
    var rec = {};
    Object.keys(raw).forEach(function (f) {
      var v = raw[f];
      try {
        if (f === 'date') rec.date = parseImportDate_(v);
        else if (NUMBER_FIELDS_.indexOf(f) !== -1) rec[f] = (v === '' || v === null) ? '' : num_(v, f, { min: 0 });
        else rec[f] = str_(v instanceof Date ? displayCell_(v) : v, f === 'notes' ? 2000 : 300, f);
      } catch (e) { errors.push(f + ': ' + e.message); }
    });

    var dup = '';
    if (target === 'Inventory') {
      if (rec.category) { var c = matchList_(rec.category, lists.category); if (c === null) errors.push('category "' + rec.category + '" is not in your Category list'); else rec.category = c; }
      if (rec.grade) { var g = matchList_(rec.grade, lists.grade); if (g) rec.grade = g; }
      if (!rec.title && !rec.denomination) errors.push('needs a title or denomination');
      if (rec.itemId) { try { idStr_(rec.itemId, 'Item ID'); } catch (e) { errors.push(e.message); } }
      if (rec.itemId && deletedIds[rec.itemId]) errors.push('Item ID ' + rec.itemId + ' belonged to a deleted item — use a different ID');
      if (rec.openingQty && (Math.floor(rec.openingQty) !== rec.openingQty)) errors.push('openingQty must be whole');
      var fpKey = 'fp:' + itemFingerprint_(rec);
      if (rec.itemId && seen['id:' + rec.itemId]) dup = 'inFile';
      else if (rec.itemId && existingItems[rec.itemId]) dup = 'existing';
      else if (!rec.itemId && existingFp[itemFingerprint_(rec)]) { dup = 'possible'; rec.matchedItemId = existingFp[itemFingerprint_(rec)]; }
      else if (!rec.itemId && seen[fpKey]) dup = 'possible'; // same description earlier in this file
      if (rec.itemId) seen['id:' + rec.itemId] = true;
      seen[fpKey] = true;
    } else {
      if (rec.itemId && !existingItems[rec.itemId]) errors.push('Item ID ' + rec.itemId + ' not found — import Inventory first');
      if (!rec.qty || rec.qty < 1 || Math.floor(rec.qty) !== rec.qty) errors.push('qty must be a whole number ≥ 1');
      if (!rec.date) rec.date = todayStr_();
      if (target === 'Purchases') {
        var st = matchList_(rec.status || 'Received', lists.purchaseStatus); if (!st) errors.push('unknown status'); else rec.status = st;
      } else {
        var os = matchList_(rec.orderStatus || 'Delivered', lists.saleStatus); if (!os) errors.push('unknown order status'); else rec.orderStatus = os;
        var ps = matchList_(rec.paymentStatus || 'Paid', lists.paymentStatus); if (!ps) errors.push('unknown payment status'); else rec.paymentStatus = ps;
      }
      var fp = target === 'Purchases' ? purchaseFingerprint_(rec) : saleFingerprint_(rec);
      if (seen[fp]) dup = 'inFile'; else if (existingTx[fp]) dup = 'existing';
      seen[fp] = true;
    }

    var action;
    if (errors.length) action = 'error';
    else if (dup === 'inFile') action = 'skip';
    else if (dup === 'existing') action = (target === 'Inventory' && dupMode === 'update') ? 'update' : (target !== 'Inventory' && dupMode === 'import') ? 'insert' : 'skip';
    else if (dup === 'possible') action = dupMode === 'import' ? 'insert' : (dupMode === 'update' && rec.matchedItemId) ? 'update' : 'skip';
    else action = 'insert';
    rows.push({ rowNum: r + 1, record: rec, errors: errors, dup: dup, action: action });
  }
  var counts = { total: rows.length, insert: 0, update: 0, skip: 0, error: 0 };
  rows.forEach(function (x) { counts[x.action]++; });
  return { target: target, rows: rows, counts: counts };
}

function importPreview_(ctx, args) {
  var res = buildImport_(importState_(args.importId), args);
  return { target: res.target, counts: res.counts, rows: res.rows.slice(0, 300), truncated: res.rows.length > 300 };
}

function importCommit_(ctx, args) {
  if (args.confirm !== true) throw appError_('VALIDATION', 'Please confirm the import.');
  var state = importState_(args.importId);
  var result = withLock_(function () {
    var res = buildImport_(state, args); // re-validated under lock
    var lists = getLists_();
    var now = nowIso_();
    var ins = 0, upd = 0;
    if (res.target === 'Inventory') {
      var collByName = {};
      dbAll_('Collections').forEach(function (c) { if (!c.deleted) collByName[normHeader_(c.name)] = c.collectionId; });
      var newItems = [], openings = [];
      res.rows.forEach(function (row) {
        if (row.action !== 'insert' && row.action !== 'update') return;
        var rec = row.record;
        var collectionId = '';
        if (rec.collection) {
          collectionId = collByName[normHeader_(rec.collection)];
          if (!collectionId) {
            collectionId = randomId_('C');
            dbInsert_('Collections', { collectionId: collectionId, name: rec.collection, description: 'Created by import', createdAt: now, updatedAt: now, deleted: false });
            collByName[normHeader_(rec.collection)] = collectionId;
          }
        }
        var data = {};
        ['category', 'country', 'denomination', 'yearSeries', 'title', 'serialRef', 'grade', 'sellingPrice', 'storageLocation', 'notes']
          .forEach(function (k) { if (rec[k] !== undefined && rec[k] !== '') data[k] = rec[k]; });
        if (collectionId) data.collectionId = collectionId;
        if (row.action === 'update') {
          var targetId = rec.itemId && dbGet_('Items', rec.itemId) ? rec.itemId : rec.matchedItemId;
          var cur = dbGet_('Items', targetId);
          data.updatedAt = now; data.updatedBy = ctx.email; data.version = Number(cur.version || 0) + 1;
          dbUpdate_('Items', targetId, data);
          upd++;
        } else {
          data.itemId = rec.itemId || nextItemIdBatch_(data.category, newItems);
          data.createdAt = now; data.updatedAt = now; data.updatedBy = ctx.email; data.version = 1; data.deleted = false;
          newItems.push(data);
          if (rec.openingQty > 0) {
            openings.push({ purchaseId: randomId_('P'), date: todayStr_(), invoiceNo: 'OPENING', seller: 'Opening stock (import)',
              itemId: data.itemId, platform: '', qty: rec.openingQty, unitCost: rec.openingUnitCost || 0, shipping: 0, paymentMode: '',
              trackingNo: '', status: 'Received', notes: 'Imported from ' + state.name, createdAt: now, updatedAt: now, updatedBy: ctx.email, deleted: false });
          }
          ins++;
        }
      });
      dbInsertMany_('Items', newItems);
      dbInsertMany_('Purchases', openings);
    } else {
      var table = res.target;
      var recs = res.rows.filter(function (r) { return r.action === 'insert'; }).map(function (row) {
        var o = {};
        Object.keys(row.record).forEach(function (k) { o[k] = row.record[k]; });
        NUMBER_FIELDS_.forEach(function (k) { if (o[k] === '') o[k] = 0; });
        if (table === 'Purchases') o.purchaseId = randomId_('P'); else o.saleId = randomId_('S');
        o.createdAt = now; o.updatedAt = now; o.updatedBy = ctx.email; o.deleted = false;
        return o;
      });
      dbInsertMany_(table, recs);
      ins = recs.length;
    }
    return { target: res.target, inserted: ins, updated: upd, skipped: res.counts.skip, errors: res.counts.error };
  });
  // The uploaded file is kept so other sheets of the same workbook (Purchases, Sales) can be
  // imported next. It is trashed by importCancel_ ("Finish") or by the daily cleanup.
  logAccess_(ctx, 'import.commit', state.importId, 'ok',
    result.target + ' +' + result.inserted + ' ~' + result.updated + ' skip ' + result.skipped + ' err ' + result.errors + ' (' + state.name + ')');
  return result;
}

function nextItemIdBatch_(category, pending) {
  var prefix = CATEGORY_PREFIX[category] || 'ITM';
  var max = 0;
  dbAll_('Items').concat(pending).forEach(function (it) {
    var m = new RegExp('^' + prefix + '-(\\d+)$').exec(it.itemId);
    if (m) max = Math.max(max, Number(m[1]));
  });
  return prefix + '-' + ('000' + (max + 1)).slice(-Math.max(3, String(max + 1).length));
}

function cleanupImport_(state) {
  try { if (state.convertedId) DriveApp.getFileById(state.convertedId).setTrashed(true); } catch (e) { /* ignore */ }
  try { DriveApp.getFileById(state.originalId).setTrashed(true); } catch (e) { /* ignore */ }
  CacheService.getScriptCache().remove('IMP:' + state.importId);
}

/** "Finish" / "Cancel": trashes the uploaded file and its converted copy. */
function importCancel_(ctx, args) {
  cleanupImport_(importState_(args.importId));
  logAccess_(ctx, 'import.finish', args.importId, 'ok');
  return { ok: true };
}

/** Daily housekeeping: trash anything left in the private Imports folder for over 24 hours. */
function cleanupStaleImports_() {
  var files = DriveApp.getFolderById(folderId_(PROP.IMPORTS)).getFiles();
  var cutoff = nowMs_() - 24 * 3600000;
  while (files.hasNext()) {
    var f = files.next();
    if (f.getDateCreated().getTime() < cutoff) f.setTrashed(true);
  }
}
