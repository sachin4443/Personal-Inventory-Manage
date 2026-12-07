/**
 * Reports.js — dashboard (same figures as the workbook's Dashboard sheet),
 * stock / sales / purchases / low-stock / category / access reports and exports.
 * Owner only.
 */

function dashboard_(ctx) {
  var stock = computeStock_();
  var lists = getLists_();
  var purchases = livePurchases_(), sales = liveSales_();
  var spend = 0, revenue = 0, profit = 0, pending = 0;
  purchases.forEach(function (p) { if (p.status !== 'Cancelled' && p.status !== 'Returned') spend += purchaseLanded_(p); });
  sales.forEach(function (s) {
    var m = saleMetrics_(s, stock);
    if (saleCounts_(s)) revenue += m.amount;
    profit += m.profit;
    if (s.paymentStatus === 'Pending' && s.orderStatus !== 'Cancelled') pending += m.amount + s.shipCharged;
  });
  var units = 0, valueCost = 0, valueSell = 0, low = 0;
  Object.keys(stock).forEach(function (id) {
    var r = stock[id];
    units += r.stock; valueCost += r.stockValue; valueSell += r.potentialValue;
    if (r.status === 'Low Stock') low++;
  });
  var byCategory = lists.category.map(function (cat) {
    var row = { category: cat, units: 0, stockValue: 0, unitsSold: 0, revenue: 0, profit: 0, items: 0 };
    liveItems_().forEach(function (it) { if (it.category === cat) { row.items++; row.units += stock[it.itemId].stock; row.stockValue += stock[it.itemId].stockValue; } });
    sales.forEach(function (s) {
      var it = dbGet_('Items', s.itemId); if (!it || it.category !== cat) return;
      var m = saleMetrics_(s, stock);
      if (saleCounts_(s)) { row.unitsSold += s.qty; row.revenue += m.amount; }
      row.profit += m.profit;
    });
    ['stockValue', 'revenue', 'profit'].forEach(function (k) { row[k] = round2_(row[k]); });
    return row;
  });
  return {
    money: { purchaseSpend: round2_(spend), salesRevenue: round2_(revenue), netProfit: round2_(profit),
      margin: revenue ? round2_(profit / revenue * 100) : 0, paymentsPending: round2_(pending) },
    stock: { items: liveItems_().length, units: units, valueAtCost: round2_(valueCost), valueAtSelling: round2_(valueSell),
      potentialProfit: round2_(valueSell - valueCost), lowStock: low },
    todo: {
      toDispatch: sales.filter(function (s) { return s.orderStatus === 'To Dispatch'; }).length,
      awaitingDelivery: purchases.filter(function (p) { return p.status === 'Ordered' || p.status === 'In Transit'; }).length
    },
    byCategory: byCategory,
    sharing: {
      activeUsers: dbAll_('Users').filter(function (u) { return u.status === 'active' && u.role !== 'owner'; }).length,
      activeShares: dbAll_('Shares').filter(shareActive_).length
    }
  };
}

function reportData_(type, args) {
  args = args || {};
  var stock = computeStock_();
  switch (type) {
    case 'stock':
      return { columns: ['itemId', 'category', 'country', 'denomination', 'yearSeries', 'title', 'grade', 'bought', 'sold', 'stock', 'onOrder', 'avgCost', 'stockValue', 'sellingPrice', 'potentialValue', 'status', 'storageLocation'],
        rows: listItems_(null, {}) };
    case 'lowStock':
      return { columns: ['itemId', 'category', 'title', 'stock', 'onOrder', 'status'],
        rows: listItems_(null, {}).filter(function (i) { return i.status === 'Low Stock' || i.status === 'Sold Out'; }) };
    case 'sales':
      return { columns: ['date', 'orderNo', 'buyer', 'itemId', 'itemTitle', 'category', 'channel', 'qty', 'unitPrice', 'subtotal', 'discount', 'amount', 'shipCharged', 'payable', 'shipCost', 'fee', 'cogs', 'profit', 'paymentStatus', 'orderStatus'],
        rows: listSales_(null, args) };
    case 'purchases':
      return { columns: ['date', 'invoiceNo', 'seller', 'itemId', 'itemTitle', 'category', 'platform', 'qty', 'unitCost', 'itemCost', 'discount', 'shipping', 'landedCost', 'paymentMode', 'status'],
        rows: listPurchases_(null, args) };
    case 'monthly':
      var months = {};
      liveSales_().forEach(function (s) {
        var k = String(s.date).slice(0, 7); if (!k) return;
        var m = months[k] || (months[k] = { month: k, orders: 0, units: 0, revenue: 0, profit: 0, spend: 0 });
        var x = saleMetrics_(s, stock);
        if (saleCounts_(s)) { m.orders++; m.units += s.qty; m.revenue += x.amount; }
        m.profit += x.profit;
      });
      livePurchases_().forEach(function (p) {
        var k = String(p.date).slice(0, 7); if (!k) return;
        var m = months[k] || (months[k] = { month: k, orders: 0, units: 0, revenue: 0, profit: 0, spend: 0 });
        if (p.status !== 'Cancelled' && p.status !== 'Returned') m.spend += purchaseLanded_(p);
      });
      return { columns: ['month', 'orders', 'units', 'revenue', 'profit', 'spend'],
        rows: Object.keys(months).sort().map(function (k) { var m = months[k]; ['revenue', 'profit', 'spend'].forEach(function (f) { m[f] = round2_(m[f]); }); return m; }) };
    case 'category':
      return { columns: ['category', 'items', 'units', 'stockValue', 'unitsSold', 'revenue', 'profit'], rows: dashboard_(null).byCategory };
    case 'sharing':
      return { columns: ['granteeEmail', 'scopeType', 'scopeIds', 'itemCount', 'viewDetails', 'viewImages', 'downloadImages', 'viewDocs', 'downloadDocs', 'edit', 'expiresAt', 'state', 'createdAt'],
        rows: listShares_(null, { includeInactive: true }).map(function (s) { s.scopeIds = (s.scopeIds || []).join(' '); return s; }) };
    case 'invoices':
      return { columns: ['invoiceNo', 'type', 'issueDate', 'txDate', 'party', 'itemId', 'itemTitle', 'qty', 'unitPrice', 'subtotal', 'discount', 'charges', 'total', 'status'],
        rows: listInvoices_(null, { from: args.from, to: args.to }) };
    case 'access':
      var rows = dbAll_('AccessLog').filter(function (l) {
        return (!args.from || l.ts >= args.from) && (!args.to || l.ts.slice(0, 10) <= args.to) && (!args.email || l.email === args.email) &&
          (!args.result || l.result === args.result);
      });
      return { columns: ['ts', 'email', 'role', 'action', 'target', 'result', 'detail'], rows: rows.slice(-2000).reverse().map(function (r) { return plain_(r); }) };
    default:
      throw appError_('VALIDATION', 'Unknown report: ' + type);
  }
}

function getReport_(ctx, args) {
  var type = String(args.type || '');
  var data = reportData_(type, args);
  logAccess_(ctx, 'report.view', type, 'ok');
  return data;
}

function csvCell_(v) {
  var s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@]/.test(s)) s = "'" + s; // spreadsheet formula injection guard
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** Exports a report as CSV text (downloaded by the browser) or as a private Google Sheet in Exports. */
function exportReport_(ctx, args) {
  var type = String(args.type || '');
  var format = oneOf_(String(args.format || 'csv'), ['csv', 'sheet', 'json'], 'Format');
  var data = reportData_(type, args);
  var stamp = Utilities.formatDate(new Date(nowMs_()), APP.TZ, 'yyyy-MM-dd_HHmm');
  var result;
  if (format === 'csv') {
    var lines = [data.columns.join(',')].concat(data.rows.map(function (r) { return data.columns.map(function (c) { return csvCell_(r[c]); }).join(','); }));
    result = { name: type + '_' + stamp + '.csv', mimeType: 'text/csv', base64: Utilities.base64Encode('﻿' + lines.join('\r\n'), Utilities.Charset.UTF_8) };
  } else if (format === 'json') {
    result = { name: type + '_' + stamp + '.json', mimeType: 'application/json', base64: Utilities.base64Encode(JSON.stringify(data, null, 1), Utilities.Charset.UTF_8) };
  } else {
    var ss = SpreadsheetApp.create('Report ' + type + ' ' + stamp);
    var sh = ss.getSheets()[0];
    var vals = [data.columns].concat(data.rows.map(function (r) { return data.columns.map(function (c) { var v = r[c]; return typeof v === 'number' ? v : safeCellText_(v === undefined ? '' : String(v)); }); }));
    sh.getRange(1, 1, vals.length, data.columns.length).setValues(vals);
    sh.setFrozenRows(1);
    var file = DriveApp.getFileById(ss.getId());
    DriveApp.getFolderById(folderId_(PROP.EXPORTS)).addFile(file);
    DriveApp.getRootFolder().removeFile(file);
    result = { name: ss.getName(), url: ss.getUrl(), sheet: true }; // owner-only file; never shared
  }
  logAccess_(ctx, 'report.export', type + '.' + format, 'ok');
  return result;
}
