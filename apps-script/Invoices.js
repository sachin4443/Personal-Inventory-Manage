/**
 * Invoices.js — v1.1: invoices for sales and purchase vouchers for purchases (owner only).
 *
 * An invoice is a SNAPSHOT of the transaction when it is issued, stored in the Invoices
 * sheet with a permanent sequential number (INV-2026-0001 / PUR-2026-0001). Editing the
 * sale later does not silently change an issued invoice; the owner can "re-issue", which
 * cancels the old number and issues a new one. PDFs are generated on demand from the
 * snapshot with Apps Script's HTML → PDF conversion (nothing is stored in Drive).
 */

var INVOICE_TYPES_ = ['sale', 'purchase'];
var INVOICE_PREFIX_ = { sale: 'INV', purchase: 'PUR' };

function invoiceView_(r) { return plain_(r); }

function listInvoices_(ctx, args) {
  args = args || {};
  return dbAll_('Invoices').filter(function (r) {
    return (!args.type || r.type === args.type) && (!args.refId || r.refId === args.refId) &&
      (!args.from || r.issueDate >= args.from) && (!args.to || r.issueDate <= args.to) &&
      (args.includeCancelled !== false || r.status !== 'cancelled');
  }).map(invoiceView_).reverse();
}

function nextInvoiceNo_(type, issueDate) {
  var prefix = INVOICE_PREFIX_[type] + '-' + String(issueDate).slice(0, 4) + '-';
  var max = 0;
  dbAll_('Invoices').forEach(function (r) {
    if (r.invoiceNo.indexOf(prefix) === 0) max = Math.max(max, Number(r.invoiceNo.slice(prefix.length)) || 0);
  });
  return prefix + ('000' + (max + 1)).slice(-Math.max(4, String(max + 1).length));
}

function itemDetails_(it) {
  if (!it) return '';
  return [it.category, it.country, it.denomination, it.yearSeries, it.grade, it.serialRef ? 'Ref ' + it.serialRef : '']
    .filter(Boolean).join(' · ');
}

/** Snapshot of a sale / purchase for an invoice. */
function invoiceSnapshot_(type, tx) {
  var it = dbGet_('Items', tx.itemId);
  var unit = type === 'sale' ? tx.unitPrice : tx.unitCost;
  var subtotal = round2_(tx.qty * unit);
  var discount = round2_(discountOf_(tx));
  var charges = round2_(type === 'sale' ? tx.shipCharged : tx.shipping);
  return {
    type: type, refId: type === 'sale' ? tx.saleId : tx.purchaseId, txDate: tx.date,
    party: type === 'sale' ? tx.buyer : tx.seller, reference: type === 'sale' ? tx.orderNo : tx.invoiceNo,
    itemId: tx.itemId, itemTitle: it ? (it.title || it.denomination || tx.itemId) : tx.itemId, itemDetails: itemDetails_(it),
    qty: tx.qty, unitPrice: unit, subtotal: subtotal,
    discountType: tx.discountType || '', discountValue: Number(tx.discountValue) || 0, discount: discount,
    charges: charges, total: round2_(subtotal - discount + charges),
    paymentInfo: type === 'sale' ? [tx.paymentStatus ? 'Payment: ' + tx.paymentStatus : '', tx.channel ? 'Channel: ' + tx.channel : ''].filter(Boolean).join(' · ')
      : [tx.paymentMode ? 'Paid by: ' + tx.paymentMode : '', tx.status ? 'Status: ' + tx.status : ''].filter(Boolean).join(' · ')
  };
}

/** Issues (or returns the existing) invoice for a sale or purchase. reissue=true cancels the old one first. */
function createInvoice_(ctx, args) {
  var type = oneOf_(String(args.type || ''), INVOICE_TYPES_, 'Invoice type');
  var refId = idStr_(args.refId, 'Transaction');
  var note = str_(args.notes, 500, 'Invoice note');
  var result = withLock_(function () {
    var tx = dbGet_(type === 'sale' ? 'Sales' : 'Purchases', refId);
    if (!tx || tx.deleted) throw appError_('NOT_FOUND', 'Transaction not found.');
    var existing = dbAll_('Invoices').filter(function (r) { return r.type === type && r.refId === refId && r.status === 'issued'; })[0];
    if (existing && !bool_(args.reissue)) return { rec: existing, created: false };
    var now = nowIso_();
    if (existing) dbUpdate_('Invoices', existing.invoiceId, { status: 'cancelled', cancelledAt: now });
    var rec = invoiceSnapshot_(type, tx);
    rec.invoiceId = randomId_('IV');
    rec.issueDate = todayStr_();
    rec.invoiceNo = nextInvoiceNo_(type, rec.issueDate);
    rec.notes = note;
    rec.status = 'issued'; rec.createdAt = now; rec.createdBy = ctx.email; rec.cancelledAt = '';
    dbInsert_('Invoices', rec);
    return { rec: rec, created: true, replaced: existing ? existing.invoiceNo : '' };
  });
  if (result.created) logAccess_(ctx, 'invoice.create', result.rec.invoiceNo, 'ok', type + ' ' + refId + (result.replaced ? ' (replaces ' + result.replaced + ')' : ''));
  var view = invoiceView_(result.rec);
  view.created = result.created;
  return view;
}

function cancelInvoice_(ctx, args) {
  var id = String(args.invoiceId || '');
  withLock_(function () {
    var r = dbGet_('Invoices', id);
    if (!r) throw appError_('NOT_FOUND', 'Invoice not found.');
    if (r.status === 'cancelled') return;
    dbUpdate_('Invoices', id, { status: 'cancelled', cancelledAt: nowIso_() });
  });
  logAccess_(ctx, 'invoice.cancel', id, 'ok');
  return { ok: true };
}

/* ---------------- PDF ---------------- */

/** 1234567.5 → "12,34,567.50" (Indian digit grouping, no locale dependency). */
function fmtMoney_(n) {
  var neg = n < 0; n = Math.abs(Number(n) || 0);
  var parts = n.toFixed(2).split('.');
  var x = parts[0], last3 = x.slice(-3), rest = x.slice(0, -3);
  if (rest) last3 = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
  return (neg ? '-' : '') + last3 + '.' + parts[1];
}

function invoiceHtml_(inv) {
  var s = getSettings_();
  var cur = escHtml_(s.currency || '₹');
  var m = function (v) { return cur + ' ' + fmtMoney_(v); };
  var e = escHtml_;
  var isSale = inv.type === 'sale';
  var title = isSale ? 'INVOICE' : 'PURCHASE VOUCHER';
  var biz = s.businessName || s.appName;
  var bizLines = [s.businessAddress, s.businessPhone ? 'Phone: ' + s.businessPhone : '', s.businessEmail ? 'Email: ' + s.businessEmail : '',
    s.taxId ? 'GSTIN / Tax ID: ' + s.taxId : ''].filter(Boolean).map(function (l) { return e(l).replace(/\n/g, '<br>'); }).join('<br>');
  var discLabel = inv.discountType === 'percent' ? 'Discount (' + fmtMoney_(inv.discountValue).replace(/\.00$/, '') + '%)' : 'Discount';
  var row = function (label, value, bold) {
    return '<tr><td style="padding:6px 8px;text-align:right;color:#555">' + label + '</td><td style="padding:6px 8px;text-align:right;' +
      (bold ? 'font-weight:bold;font-size:15px;border-top:2px solid #1f5f8b' : '') + '">' + value + '</td></tr>';
  };
  var cancelled = inv.status === 'cancelled'
    ? '<div style="border:2px solid #b3261e;color:#b3261e;padding:6px 10px;font-weight:bold;margin-bottom:10px">CANCELLED — replaced by a newer invoice</div>' : '';
  return '<html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#1c2430;margin:24px">' +
    cancelled +
    '<table style="width:100%;border-collapse:collapse"><tr>' +
      '<td style="vertical-align:top"><div style="font-size:20px;font-weight:bold;color:#1f5f8b">' + e(biz) + '</div><div style="margin-top:4px;color:#555">' + bizLines + '</div></td>' +
      '<td style="vertical-align:top;text-align:right"><div style="font-size:22px;font-weight:bold;letter-spacing:1px">' + title + '</div>' +
        '<div style="margin-top:6px">No: <b>' + e(inv.invoiceNo) + '</b></div><div>Date: ' + e(inv.issueDate) + '</div>' +
        (inv.reference ? '<div>' + (isSale ? 'Order no' : 'Supplier invoice') + ': ' + e(inv.reference) + '</div>' : '') +
        '<div>' + (isSale ? 'Sale date' : 'Purchase date') + ': ' + e(inv.txDate) + '</div></td>' +
    '</tr></table>' +
    '<div style="margin:18px 0 10px;padding:10px;background:#f0f3f6;border-radius:6px"><div style="color:#555;font-size:11px">' +
      (isSale ? 'BILL TO' : 'SUPPLIER') + '</div><div style="font-size:14px;font-weight:bold">' + e(inv.party || '—') + '</div></div>' +
    '<table style="width:100%;border-collapse:collapse;margin-top:6px">' +
      '<tr style="background:#1f5f8b;color:#fff"><th style="padding:8px;text-align:left">Item</th><th style="padding:8px;text-align:right">Qty</th>' +
      '<th style="padding:8px;text-align:right">Rate</th><th style="padding:8px;text-align:right">Amount</th></tr>' +
      '<tr><td style="padding:8px;border-bottom:1px solid #e3e6eb"><b>' + e(inv.itemTitle) + '</b><br><span style="color:#555">' + e(inv.itemId) +
        (inv.itemDetails ? ' · ' + e(inv.itemDetails) : '') + '</span></td>' +
      '<td style="padding:8px;text-align:right;border-bottom:1px solid #e3e6eb">' + e(String(inv.qty)) + '</td>' +
      '<td style="padding:8px;text-align:right;border-bottom:1px solid #e3e6eb">' + m(inv.unitPrice) + '</td>' +
      '<td style="padding:8px;text-align:right;border-bottom:1px solid #e3e6eb">' + m(inv.subtotal) + '</td></tr>' +
    '</table>' +
    '<table style="width:55%;margin-left:45%;border-collapse:collapse;margin-top:10px">' +
      row('Subtotal', m(inv.subtotal)) +
      (inv.discount ? row(discLabel, '− ' + m(inv.discount)) : '') +
      (inv.charges ? row(isSale ? 'Shipping' : 'Shipping / other charges', m(inv.charges)) : '') +
      row(isSale ? 'Total payable' : 'Total paid', m(inv.total), true) +
    '</table>' +
    (inv.paymentInfo ? '<p style="margin-top:16px;color:#555">' + e(inv.paymentInfo) + '</p>' : '') +
    (inv.notes ? '<p style="margin-top:8px"><b>Note:</b> ' + e(inv.notes) + '</p>' : '') +
    (s.invoiceTerms ? '<p style="margin-top:24px;color:#555">' + e(s.invoiceTerms) + '</p>' : '') +
    '<p style="margin-top:30px;color:#999;font-size:10px">Computer-generated ' + (isSale ? 'invoice' : 'voucher') + ' · ' + e(biz) + '</p>' +
    '</body></html>';
}

/** Returns the invoice as a PDF (base64) for viewing, downloading or sharing. */
function invoicePdf_(ctx, args) {
  var inv = dbGet_('Invoices', String(args.invoiceId || ''));
  if (!inv) throw appError_('NOT_FOUND', 'Invoice not found.');
  var name = inv.invoiceNo + '.pdf';
  var pdf = Utilities.newBlob(invoiceHtml_(inv), 'text/html', inv.invoiceNo + '.html').getAs('application/pdf');
  logAccess_(ctx, 'invoice.pdf', inv.invoiceNo, 'ok');
  return { name: name, mimeType: 'application/pdf', base64: Utilities.base64Encode(pdf.getBytes()), invoice: invoiceView_(inv) };
}
