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
  var format = oneOf_(String(args.format || 'csv'), ['csv', 'sheet', 'json', 'pdf'], 'Format');
  var data = reportData_(type, args);
  var stamp = Utilities.formatDate(new Date(nowMs_()), APP.TZ, 'yyyy-MM-dd_HHmm');
  var result;
  if (format === 'csv') {
    var lines = [data.columns.join(',')].concat(data.rows.map(function (r) { return data.columns.map(function (c) { return csvCell_(r[c]); }).join(','); }));
    result = { name: type + '_' + stamp + '.csv', mimeType: 'text/csv', base64: Utilities.base64Encode('﻿' + lines.join('\r\n'), Utilities.Charset.UTF_8) };
  } else if (format === 'pdf') {
    var pdf = Utilities.newBlob(reportPdfHtml_(type, data, args), 'text/html', type + '.html').getAs('application/pdf');
    result = { name: (REPORT_PDF_[type] ? REPORT_PDF_[type].title : type).replace(/[^A-Za-z0-9]+/g, '_') + '_' + stamp + '.pdf', mimeType: 'application/pdf',
      base64: Utilities.base64Encode(pdf.getBytes()) };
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

/* ---------------- v1.3: report / inventory PDF ---------------- */

var REPORT_PDF_ = {
  stock: { title: 'Inventory - Stock & Valuation', cols: ['itemId', 'title', 'category', 'grade', 'stock', 'avgCost', 'stockValue', 'sellingPrice', 'status'] },
  lowStock: { title: 'Low Stock Report', cols: ['itemId', 'title', 'category', 'stock', 'onOrder', 'status'] },
  sales: { title: 'Sales Report', cols: ['date', 'buyer', 'itemId', 'itemTitle', 'qty', 'unitPrice', 'discount', 'amount', 'profit', 'paymentStatus'] },
  purchases: { title: 'Purchase Report', cols: ['date', 'seller', 'itemId', 'itemTitle', 'qty', 'unitCost', 'discount', 'landedCost', 'status'] },
  monthly: { title: 'Monthly Summary', cols: ['month', 'orders', 'units', 'revenue', 'profit', 'spend'] },
  category: { title: 'Inventory Valuation by Category', cols: ['category', 'items', 'units', 'stockValue', 'unitsSold', 'revenue', 'profit'] },
  sharing: { title: 'Sharing Report', cols: ['granteeEmail', 'scopeType', 'itemCount', 'expiresAt', 'state'] },
  invoices: { title: 'Invoices', cols: ['invoiceNo', 'type', 'issueDate', 'party', 'itemTitle', 'qty', 'total', 'status'] },
  access: { title: 'Access Log', cols: ['ts', 'email', 'action', 'target', 'result'] }
};
var PDF_LABELS_ = { itemId: 'Item ID', title: 'Item', itemTitle: 'Item', category: 'Category', grade: 'Grade', stock: 'Stock', avgCost: 'Avg cost',
  stockValue: 'Stock value', sellingPrice: 'Price', status: 'Status', onOrder: 'On order', date: 'Date', buyer: 'Customer', seller: 'Vendor',
  qty: 'Qty', unitPrice: 'Rate', unitCost: 'Rate', discount: 'Discount', amount: 'Amount', profit: 'Profit', paymentStatus: 'Payment',
  landedCost: 'Total', month: 'Month', orders: 'Orders', units: 'Units', revenue: 'Revenue', spend: 'Spend', items: 'Items', unitsSold: 'Sold',
  granteeEmail: 'Shared with', scopeType: 'What', itemCount: 'Items', expiresAt: 'Expires', state: 'State', invoiceNo: 'Invoice no.',
  type: 'Type', issueDate: 'Issued', party: 'Party', total: 'Total', ts: 'Time', email: 'Email', action: 'Action', target: 'Target', result: 'Result' };
var PDF_MONEY_ = ['avgCost', 'stockValue', 'sellingPrice', 'unitPrice', 'unitCost', 'discount', 'amount', 'profit', 'landedCost', 'revenue', 'spend', 'total'];
var PDF_SUM_ = ['stock', 'stockValue', 'onOrder', 'qty', 'discount', 'amount', 'profit', 'landedCost', 'orders', 'units', 'revenue', 'spend', 'items', 'unitsSold', 'total'];

function reportPdfHtml_(type, data, args) {
  var s = getSettings_();
  var e = escHtml_;
  var spec = REPORT_PDF_[type] || { title: type, cols: data.columns.slice(0, 10) };
  var cols = spec.cols.filter(function (c) { return data.columns.indexOf(c) !== -1 || c === 'itemCount'; });
  var cur = s.currency || '₹';
  var rows = data.rows.slice(0, 3000);
  var sums = {};
  var cell = function (c, v) {
    if (v === null || v === undefined || v === '') return '';
    if (PDF_MONEY_.indexOf(c) !== -1 && typeof v === 'number') return e(cur) + ' ' + fmtMoney_(v);
    if (typeof v === 'boolean') return v ? 'Yes' : '';
    if (c === 'expiresAt' || c === 'ts') return e(String(v).replace('T', ' ').slice(0, 16));
    return e(String(v));
  };
  var right = function (c) { return PDF_MONEY_.indexOf(c) !== -1 || PDF_SUM_.indexOf(c) !== -1; };
  var th = 'padding:5px 6px;background:#14315F;color:#fff;font-size:10px;border:1px solid #14315F;';
  var td = 'padding:4px 6px;border:1px solid #d5dbe3;font-size:10px;vertical-align:top;';
  var body = rows.map(function (r, i) {
    return '<tr style="background:' + (i % 2 ? '#f6f8fb' : '#fff') + '">' + cols.map(function (c) {
      var v = r[c];
      if (PDF_SUM_.indexOf(c) !== -1 && typeof v === 'number') sums[c] = (sums[c] || 0) + v;
      return '<td style="' + td + (right(c) ? 'text-align:right;' : '') + '">' + cell(c, v) + '</td>';
    }).join('') + '</tr>';
  }).join('');
  var hasSums = Object.keys(sums).length > 0 && rows.length > 1;
  var foot = hasSums ? '<tr style="background:#fdf6e3;font-weight:bold">' + cols.map(function (c, i) {
    var v = sums[c];
    var txt = i === 0 ? 'Total' : v === undefined ? '' : PDF_MONEY_.indexOf(c) !== -1 ? e(cur) + ' ' + fmtMoney_(round2_(v)) : String(round2_(v));
    return '<td style="' + td + (right(c) ? 'text-align:right;' : '') + '">' + txt + '</td>';
  }).join('') + '</tr>' : '';
  var range = (args.from || args.to) ? 'Period: ' + e(args.from || '…') + ' to ' + e(args.to || '…') + ' · ' : '';
  var biz = s.businessName || s.appName;
  return '<html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;color:#1c2430;margin:18px">' +
    '<table style="width:100%;border-collapse:collapse"><tr><td><div style="font-size:18px;font-weight:bold;color:#14315F">' + e(biz) + '</div>' +
      (s.businessAddress ? '<div style="color:#555;font-size:10px">' + e(s.businessAddress) + '</div>' : '') + '</td>' +
      '<td style="text-align:right"><div style="font-size:16px;font-weight:bold">' + e(spec.title) + '</div>' +
      '<div style="color:#555;font-size:10px">' + range + 'Generated ' + e(Utilities.formatDate(new Date(nowMs_()), APP.TZ, 'dd MMM yyyy, HH:mm')) + ' · ' + data.rows.length + ' row(s)</div></td></tr></table>' +
    '<div style="height:3px;background:#C9A24A;margin:8px 0 10px"></div>' +
    (rows.length ? '<table style="width:100%;border-collapse:collapse"><tr>' + cols.map(function (c) {
      return '<th style="' + th + (right(c) ? 'text-align:right;' : 'text-align:left;') + '">' + e(PDF_LABELS_[c] || c) + '</th>';
    }).join('') + '</tr>' + body + foot + '</table>' : '<p style="color:#555">No records.</p>') +
    (data.rows.length > rows.length ? '<p style="color:#b26a00;font-size:10px">Only the first ' + rows.length + ' rows are included; use CSV for everything.</p>' : '') +
    '<p style="color:#888;font-size:9px;margin-top:14px">' + e(s.appName || APP.NAME) + ' · private report — purchase costs are confidential.</p>' +
    '</body></html>';
}
