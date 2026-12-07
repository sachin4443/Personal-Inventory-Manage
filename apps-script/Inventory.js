/**
 * Inventory.js — items, purchases, sales, collections and albums (owner only),
 * plus the stock/profit calculations that mirror the formulas in the owner's
 * Currency_Coin_Inventory.xlsx (Inventory / Purchases / Sales / Dashboard sheets).
 */

var ITEM_INPUT_FIELDS = ['category', 'country', 'denomination', 'yearSeries', 'title', 'serialRef', 'grade',
  'collectionId', 'sellingPrice', 'storageLocation', 'notes'];

function liveItems_() { return dbAll_('Items').filter(function (i) { return !i.deleted; }); }
function livePurchases_() { return dbAll_('Purchases').filter(function (p) { return !p.deleted; }); }
function liveSales_() { return dbAll_('Sales').filter(function (s) { return !s.deleted; }); }

function getLiveItem_(itemId) {
  var it = dbGet_('Items', itemId);
  return it && !it.deleted ? it : null;
}

/* ---------------- Calculations ---------------- */

function saleCounts_(s) { return s.orderStatus !== 'Cancelled' && s.orderStatus !== 'Returned'; }

/** Per-item stock metrics, identical to the workbook's Inventory formulas. */
function computeStock_() {
  if (DB_MEMO_.__stock) return DB_MEMO_.__stock;
  var low = Number(getSettings_().lowStockThreshold);
  var m = {};
  liveItems_().forEach(function (it) { m[it.itemId] = { bought: 0, sold: 0, onOrder: 0, cost: 0 }; });
  livePurchases_().forEach(function (p) {
    var r = m[p.itemId]; if (!r) return;
    if (p.status === 'Received') { r.bought += p.qty; r.cost += purchaseLanded_(p); }
    if (p.status === 'Ordered' || p.status === 'In Transit') r.onOrder += p.qty;
  });
  liveSales_().forEach(function (s) { var r = m[s.itemId]; if (r && saleCounts_(s)) r.sold += s.qty; });
  liveItems_().forEach(function (it) {
    var r = m[it.itemId];
    r.stock = r.bought - r.sold;
    r.avgCost = r.bought ? r.cost / r.bought : 0;
    r.stockValue = r.stock * r.avgCost;
    r.potentialValue = r.stock * (Number(it.sellingPrice) || 0);
    r.status = r.stock <= 0 ? (r.onOrder > 0 ? 'On Order' : 'Sold Out') : (r.stock <= low ? 'Low Stock' : 'In Stock');
  });
  DB_MEMO_.__stock = m;
  return m;
}

function saleMetrics_(s, stock) {
  var subtotal = s.qty * s.unitPrice;
  var amount = subtotal - discountOf_(s); // v1.1: net of discount (identical to before when there is no discount)
  var avg = stock[s.itemId] ? stock[s.itemId].avgCost : 0;
  var cogs = s.qty * avg;
  var profit = saleCounts_(s) ? amount + s.shipCharged - s.shipCost - s.fee - cogs : 0;
  return { subtotal: round2_(subtotal), amount: round2_(amount), cogs: round2_(cogs), profit: round2_(profit),
    payable: round2_(amount + s.shipCharged) };
}

function round2_(n) { return Math.round(n * 100) / 100; }

/* ---------------- Discount (v1.1) ---------------- */

/**
 * Validates a discount for a line whose subtotal is `subtotal`.
 * type '' = none, 'percent' = 0–100 %, 'amount' = fixed money amount (≤ subtotal).
 * Returns {discountType, discountValue, discount} where discount is the money amount.
 */
function cleanDiscount_(input, subtotal) {
  var type = String(input.discountType || '');
  if (type === '%') type = 'percent';
  if (type === '₹' || type === 'fixed') type = 'amount';
  oneOf_(type, DISCOUNT_TYPES, 'Discount type');
  var value = type ? num_(input.discountValue, 'Discount', { min: 0, allowEmpty: true }) : 0;
  value = Number(value) || 0;
  if (type === 'percent' && value > 100) throw appError_('VALIDATION', 'Discount cannot be more than 100%.');
  var amount = type === 'percent' ? round2_(subtotal * value / 100) : type === 'amount' ? round2_(value) : 0;
  if (amount > subtotal + 0.001) throw appError_('VALIDATION', 'Discount cannot be more than the subtotal (' + round2_(subtotal) + ').');
  if (!value) type = '';
  return { discountType: type, discountValue: value, discount: amount };
}

/** Discount amount of a stored row (rows from before v1.1 have none). */
function discountOf_(r) { return Number(r.discount) || 0; }

/** Purchase: what the purchase really cost = qty × unit cost − discount + shipping. */
function purchaseLanded_(p) { return p.qty * p.unitCost - discountOf_(p) + p.shipping; }

/* ---------------- Items ---------------- */

function itemView_(it, stock) {
  var o = plain_(it);
  var s = stock[it.itemId] || {};
  ['bought', 'sold', 'stock', 'onOrder', 'avgCost', 'stockValue', 'potentialValue', 'status'].forEach(function (k) {
    o[k] = typeof s[k] === 'number' ? round2_(s[k]) : (s[k] || '');
  });
  var files = dbAll_('Files').filter(function (f) { return f.itemId === it.itemId && !f.deleted; });
  var images = files.filter(function (f) { return f.kind === 'image'; });
  o.imageCount = images.length;
  o.thumbFileId = images.length ? images[0].fileId : ''; // v1.2: list thumbnail (served by files.get, permission-checked)
  o.docCount = files.filter(function (f) { return f.kind === 'document'; }).length;
  return o;
}

function listItems_(ctx, args) {
  args = args || {};
  var stock = computeStock_();
  var q = String(args.q || '').toLowerCase().trim();
  var items = liveItems_().filter(function (it) {
    if (args.category && it.category !== args.category) return false;
    if (args.collectionId && it.collectionId !== args.collectionId) return false;
    if (args.status && (stock[it.itemId] || {}).status !== args.status) return false;
    if (!q) return true;
    return [it.itemId, it.title, it.country, it.denomination, it.yearSeries, it.serialRef, it.grade, it.notes]
      .join(' ').toLowerCase().indexOf(q) !== -1;
  });
  return items.map(function (it) { return itemView_(it, stock); });
}

function getItem_(ctx, args) {
  var it = getLiveItem_(idStr_(args.itemId, 'Item ID'));
  if (!it) throw appError_('NOT_FOUND', 'Item not found.');
  var stock = computeStock_();
  var view = itemView_(it, stock);
  view.purchases = livePurchases_().filter(function (p) { return p.itemId === it.itemId; }).map(function (p) { return purchaseView_(p); });
  view.sales = liveSales_().filter(function (s) { return s.itemId === it.itemId; }).map(function (s) { return saleView_(s, stock); });
  view.files = listItemFiles_(it.itemId, PERMS_ALL_());
  view.shares = dbAll_('Shares').filter(function (sh) { return !sh.revoked && !isPast_(sh.expiresAt) && shareItemIds_(sh).indexOf(it.itemId) !== -1; })
    .map(function (sh) { return { shareId: sh.shareId, granteeEmail: sh.granteeEmail, scopeType: sh.scopeType }; });
  return view;
}

function cleanItemInput_(input, lists) {
  var o = {};
  o.category = str_(input.category, 60, 'Category');
  if (o.category) oneOf_(o.category, lists.category, 'Category');
  o.country = str_(input.country, 80, 'Country');
  o.denomination = str_(input.denomination, 80, 'Denomination');
  o.yearSeries = str_(input.yearSeries, 80, 'Year / Series');
  o.title = str_(input.title, 300, 'Title');
  o.serialRef = str_(input.serialRef, 120, 'Serial / Ref');
  o.grade = str_(input.grade, 40, 'Grade');
  o.collectionId = str_(input.collectionId, 40, 'Collection');
  if (o.collectionId) {
    var c = dbGet_('Collections', o.collectionId);
    if (!c || c.deleted) throw appError_('VALIDATION', 'Unknown collection.');
  }
  o.sellingPrice = num_(input.sellingPrice, 'Selling price', { min: 0, allowEmpty: true });
  o.storageLocation = str_(input.storageLocation, 120, 'Storage location');
  o.notes = str_(input.notes, 2000, 'Notes');
  if (!o.title && !o.denomination) throw appError_('VALIDATION', 'Enter at least a title or denomination.');
  return o;
}

function nextItemId_(category) {
  var prefix = CATEGORY_PREFIX[category] || 'ITM';
  var max = 0;
  dbAll_('Items').forEach(function (it) {
    var m = new RegExp('^' + prefix + '-(\\d+)$').exec(it.itemId);
    if (m) max = Math.max(max, Number(m[1]));
  });
  return prefix + '-' + ('000' + (max + 1)).slice(-Math.max(3, String(max + 1).length));
}

function createItemRecord_(ctx, input, lists) {
  var o = cleanItemInput_(input, lists);
  var id = input.itemId ? idStr_(input.itemId, 'Item ID') : nextItemId_(o.category);
  if (dbGet_('Items', id)) throw appError_('DUPLICATE', 'Item ID ' + id + ' already exists.');
  o.itemId = id; o.createdAt = nowIso_(); o.updatedAt = o.createdAt; o.updatedBy = ctx.email; o.version = 1; o.deleted = false;
  dbInsert_('Items', o);
  return o;
}

function createItem_(ctx, args) {
  var rec = withLock_(function () { return createItemRecord_(ctx, args.item || {}, getLists_()); });
  logAccess_(ctx, 'item.create', rec.itemId, 'ok');
  return getItem_(ctx, { itemId: rec.itemId });
}

function updateItem_(ctx, args) {
  var itemId = idStr_(args.itemId, 'Item ID');
  withLock_(function () {
    var it = getLiveItem_(itemId);
    if (!it) throw appError_('NOT_FOUND', 'Item not found.');
    if (args.version !== undefined && Number(args.version) !== Number(it.version)) {
      throw appError_('CONFLICT', 'This item was changed by someone else. Reload and try again.');
    }
    var o = cleanItemInput_(args.item || {}, getLists_());
    o.updatedAt = nowIso_(); o.updatedBy = ctx.email; o.version = Number(it.version || 0) + 1;
    dbUpdate_('Items', itemId, o);
  });
  logAccess_(ctx, 'item.update', itemId, 'ok');
  return getItem_(ctx, { itemId: itemId });
}

function deleteItem_(ctx, args) {
  var itemId = idStr_(args.itemId, 'Item ID');
  withLock_(function () {
    if (!getLiveItem_(itemId)) throw appError_('NOT_FOUND', 'Item not found.');
    dbUpdate_('Items', itemId, { deleted: true, updatedAt: nowIso_(), updatedBy: ctx.email });
  });
  logAccess_(ctx, 'item.delete', itemId, 'ok');
  return { ok: true };
}

/* ---------------- Bulk removal (v1.1) ---------------- */

/** Purchases / sales (not deleted) that reference each item. */
function itemLinks_(ids) {
  var links = {};
  ids.forEach(function (id) { links[id] = { purchases: 0, sales: 0 }; });
  livePurchases_().forEach(function (p) { if (links[p.itemId]) links[p.itemId].purchases++; });
  liveSales_().forEach(function (x) { if (links[x.itemId]) links[x.itemId].sales++; });
  return links;
}

function cleanIdList_(list) {
  if (!Array.isArray(list) || !list.length) throw appError_('VALIDATION', 'Select at least one item.');
  if (list.length > 500) throw appError_('VALIDATION', 'Select at most 500 items at a time.');
  var seen = {};
  return list.map(function (x) { return idStr_(x, 'Item ID'); }).filter(function (id) { if (seen[id]) return false; seen[id] = true; return true; });
}

/** Dry run for the confirmation dialog: which items can be removed and which are linked to records. */
function bulkDeleteCheck_(ctx, args) {
  var ids = cleanIdList_(args.itemIds);
  var links = itemLinks_(ids);
  var out = { deletable: [], linked: [], notFound: [] };
  ids.forEach(function (id) {
    var it = getLiveItem_(id);
    if (!it) { out.notFound.push(id); return; }
    var l = links[id];
    var row = { itemId: id, title: it.title || it.denomination, purchases: l.purchases, sales: l.sales };
    if (l.purchases || l.sales) out.linked.push(row); else out.deletable.push(row);
  });
  return out;
}

/**
 * Removes many items at once (owner only). Items linked to purchases or sales are kept
 * unless includeLinked is true — then they are removed too, but their purchase/sale rows
 * stay in the database and reports. Removal is a soft delete (deleted = TRUE in the sheet).
 */
function bulkDeleteItems_(ctx, args) {
  var ids = cleanIdList_(args.itemIds);
  var includeLinked = bool_(args.includeLinked);
  var res = withLock_(function () {
    var links = itemLinks_(ids);
    var r = { deleted: [], skippedLinked: [], notFound: [] };
    var now = nowIso_();
    var toDelete = [];
    ids.forEach(function (id) {
      if (!getLiveItem_(id)) { r.notFound.push(id); return; }
      var l = links[id];
      if ((l.purchases || l.sales) && !includeLinked) { r.skippedLinked.push({ itemId: id, purchases: l.purchases, sales: l.sales }); return; }
      toDelete.push(id);
    });
    if (toDelete.length) {
      dbUpdateWhere_('Items', function (it) { return toDelete.indexOf(it.itemId) !== -1 && !it.deleted; },
        function () { return { deleted: true, updatedAt: now, updatedBy: ctx.email }; });
    }
    r.deleted = toDelete;
    return r;
  });
  logAccess_(ctx, 'item.bulkDelete', res.deleted.length + ' items', 'ok',
    'deleted: ' + res.deleted.join(',') + (res.skippedLinked.length ? ' | kept (linked): ' + res.skippedLinked.map(function (x) { return x.itemId; }).join(',') : ''));
  return res;
}

/* ---------------- Purchases ---------------- */

function purchaseView_(p) {
  var o = plain_(p);
  o.itemCost = round2_(p.qty * p.unitCost);
  o.subtotal = o.itemCost;
  o.discount = round2_(discountOf_(p));
  o.discountType = p.discountType || '';
  o.discountValue = Number(p.discountValue) || 0;
  o.landedCost = round2_(purchaseLanded_(p));
  o.payable = o.landedCost;
  var it = dbGet_('Items', p.itemId);
  o.itemTitle = it ? it.title : 'ID not found';
  o.category = it ? it.category : '';
  return o;
}

function cleanPurchase_(input, lists) {
  var itemId = idStr_(input.itemId, 'Item ID');
  if (!getLiveItem_(itemId)) throw appError_('VALIDATION', 'Item ID ' + itemId + ' not found.');
  var status = str_(input.status || 'Received', 30);
  oneOf_(status, lists.purchaseStatus, 'Status');
  var o = {
    date: dateStr_(input.date || todayStr_(), 'Date'), invoiceNo: str_(input.invoiceNo, 80), seller: str_(input.seller, 120),
    itemId: itemId, platform: str_(input.platform, 80),
    qty: num_(input.qty, 'Qty', { min: 1, int: true }), unitCost: num_(input.unitCost, 'Unit cost', { min: 0 }),
    shipping: num_(input.shipping, 'Shipping', { min: 0 }), paymentMode: str_(input.paymentMode, 40),
    trackingNo: str_(input.trackingNo, 80), status: status, notes: str_(input.notes, 1000)
  };
  var d = cleanDiscount_(input, Number(o.qty) * Number(o.unitCost || 0));
  o.discountType = d.discountType; o.discountValue = d.discountValue; o.discount = d.discount;
  return o;
}

function listPurchases_(ctx, args) {
  args = args || {};
  return livePurchases_().filter(function (p) {
    return (!args.itemId || p.itemId === args.itemId) && (!args.from || p.date >= args.from) && (!args.to || p.date <= args.to);
  }).map(purchaseView_);
}

function savePurchase_(ctx, args) {
  var id = withLock_(function () {
    var o = cleanPurchase_(args.purchase || {}, getLists_());
    o.updatedAt = nowIso_(); o.updatedBy = ctx.email;
    if (args.purchaseId) {
      var ex = dbGet_('Purchases', args.purchaseId);
      if (!ex || ex.deleted) throw appError_('NOT_FOUND', 'Purchase not found.');
      dbUpdate_('Purchases', ex.purchaseId, o);
      return ex.purchaseId;
    }
    o.purchaseId = randomId_('P'); o.createdAt = o.updatedAt; o.deleted = false;
    dbInsert_('Purchases', o);
    return o.purchaseId;
  });
  logAccess_(ctx, args.purchaseId ? 'purchase.update' : 'purchase.create', id, 'ok');
  return purchaseView_(dbGet_('Purchases', id));
}

function deletePurchase_(ctx, args) {
  withLock_(function () {
    var ex = dbGet_('Purchases', String(args.purchaseId || ''));
    if (!ex) throw appError_('NOT_FOUND', 'Purchase not found.');
    dbUpdate_('Purchases', ex.purchaseId, { deleted: true, updatedAt: nowIso_(), updatedBy: ctx.email });
  });
  logAccess_(ctx, 'purchase.delete', args.purchaseId, 'ok');
  return { ok: true };
}

/* ---------------- Sales ---------------- */

function saleView_(s, stock) {
  var o = plain_(s);
  var m = saleMetrics_(s, stock || computeStock_());
  o.amount = m.amount; o.cogs = m.cogs; o.profit = m.profit;
  o.subtotal = m.subtotal; o.payable = m.payable;
  o.discount = round2_(discountOf_(s)); o.discountType = s.discountType || ''; o.discountValue = Number(s.discountValue) || 0;
  var it = dbGet_('Items', s.itemId);
  o.itemTitle = it ? it.title : 'ID not found';
  o.category = it ? it.category : '';
  return o;
}

function cleanSale_(input, lists) {
  var itemId = idStr_(input.itemId, 'Item ID');
  if (!getLiveItem_(itemId)) throw appError_('VALIDATION', 'Item ID ' + itemId + ' not found.');
  var orderStatus = str_(input.orderStatus || 'To Dispatch', 30);
  oneOf_(orderStatus, lists.saleStatus, 'Order status');
  var paymentStatus = str_(input.paymentStatus || 'Pending', 30);
  oneOf_(paymentStatus, lists.paymentStatus, 'Payment status');
  var o = {
    date: dateStr_(input.date || todayStr_(), 'Date'), orderNo: str_(input.orderNo, 80), buyer: str_(input.buyer, 120),
    itemId: itemId, channel: str_(input.channel, 60),
    qty: num_(input.qty, 'Qty', { min: 1, int: true }), unitPrice: num_(input.unitPrice, 'Selling price', { min: 0 }),
    shipCharged: num_(input.shipCharged, 'Shipping charged', { min: 0 }), shipCost: num_(input.shipCost, 'Shipping cost', { min: 0 }),
    fee: num_(input.fee, 'Fee', { min: 0 }), paymentStatus: paymentStatus, orderStatus: orderStatus,
    trackingNo: str_(input.trackingNo, 80), notes: str_(input.notes, 1000)
  };
  var d = cleanDiscount_(input, Number(o.qty) * Number(o.unitPrice || 0));
  o.discountType = d.discountType; o.discountValue = d.discountValue; o.discount = d.discount;
  return o;
}

function listSales_(ctx, args) {
  args = args || {};
  var stock = computeStock_();
  return liveSales_().filter(function (s) {
    return (!args.itemId || s.itemId === args.itemId) && (!args.from || s.date >= args.from) && (!args.to || s.date <= args.to);
  }).map(function (s) { return saleView_(s, stock); });
}

function saveSale_(ctx, args) {
  var id = withLock_(function () {
    var o = cleanSale_(args.sale || {}, getLists_());
    // Prevent overselling (counts only sales that consume stock).
    if (saleCounts_(o)) {
      var stock = computeStock_()[o.itemId];
      var available = stock.stock;
      if (args.saleId) {
        var prev = dbGet_('Sales', args.saleId);
        if (prev && !prev.deleted && prev.itemId === o.itemId && saleCounts_(prev)) available += prev.qty;
      }
      if (o.qty > available && !args.allowNegative) {
        throw appError_('VALIDATION', 'Only ' + available + ' in stock for ' + o.itemId + '. Record the purchase first (or tick "allow negative stock").');
      }
    }
    o.updatedAt = nowIso_(); o.updatedBy = ctx.email;
    if (args.saleId) {
      var ex = dbGet_('Sales', args.saleId);
      if (!ex || ex.deleted) throw appError_('NOT_FOUND', 'Sale not found.');
      dbUpdate_('Sales', ex.saleId, o);
      return ex.saleId;
    }
    o.saleId = randomId_('S'); o.createdAt = o.updatedAt; o.deleted = false;
    dbInsert_('Sales', o);
    return o.saleId;
  });
  logAccess_(ctx, args.saleId ? 'sale.update' : 'sale.create', id, 'ok');
  dbResetMemo_();
  return saleView_(dbGet_('Sales', id));
}

function deleteSale_(ctx, args) {
  withLock_(function () {
    var ex = dbGet_('Sales', String(args.saleId || ''));
    if (!ex) throw appError_('NOT_FOUND', 'Sale not found.');
    dbUpdate_('Sales', ex.saleId, { deleted: true, updatedAt: nowIso_(), updatedBy: ctx.email });
  });
  logAccess_(ctx, 'sale.delete', args.saleId, 'ok');
  return { ok: true };
}

/* ---------------- Collections ---------------- */

function listCollections_() {
  var items = liveItems_();
  return dbAll_('Collections').filter(function (c) { return !c.deleted; }).map(function (c) {
    var o = plain_(c);
    o.itemCount = items.filter(function (i) { return i.collectionId === c.collectionId; }).length;
    return o;
  });
}

function saveCollection_(ctx, args) {
  var name = str_(args.name, 100, 'Name');
  if (!name) throw appError_('VALIDATION', 'Collection name is required.');
  var desc = str_(args.description, 500, 'Description');
  var id = withLock_(function () {
    if (args.collectionId) {
      var ex = dbGet_('Collections', args.collectionId);
      if (!ex || ex.deleted) throw appError_('NOT_FOUND', 'Collection not found.');
      dbUpdate_('Collections', ex.collectionId, { name: name, description: desc, updatedAt: nowIso_() });
      return ex.collectionId;
    }
    var rec = { collectionId: randomId_('C'), name: name, description: desc, createdAt: nowIso_(), updatedAt: nowIso_(), deleted: false };
    dbInsert_('Collections', rec);
    return rec.collectionId;
  });
  // Optionally assign items to the collection
  if (Array.isArray(args.itemIds) && args.itemIds.length) {
    withLock_(function () {
      var ids = args.itemIds.map(function (x) { return idStr_(x, 'Item ID'); });
      dbUpdateWhere_('Items', function (it) { return ids.indexOf(it.itemId) !== -1 && !it.deleted; },
        function (it) { return { collectionId: id, updatedAt: nowIso_(), updatedBy: ctx.email, version: Number(it.version || 0) + 1 }; });
    });
  }
  logAccess_(ctx, 'collection.save', id, 'ok');
  return { collectionId: id };
}

function deleteCollection_(ctx, args) {
  var id = String(args.collectionId || '');
  withLock_(function () {
    var ex = dbGet_('Collections', id);
    if (!ex || ex.deleted) throw appError_('NOT_FOUND', 'Collection not found.');
    dbUpdate_('Collections', id, { deleted: true, updatedAt: nowIso_() });
    dbUpdateWhere_('Items', function (it) { return it.collectionId === id; }, function () { return { collectionId: '' }; });
  });
  logAccess_(ctx, 'collection.delete', id, 'ok');
  return { ok: true };
}

/* ---------------- Albums ---------------- */

function listAlbums_() {
  return dbAll_('Albums').filter(function (a) { return !a.deleted; }).map(function (a) {
    var o = plain_(a);
    o.itemIds = (a.itemIds || []).filter(function (id) { return !!getLiveItem_(id); });
    o.itemCount = o.itemIds.length;
    return o;
  });
}

function saveAlbum_(ctx, args) {
  var name = str_(args.name, 100, 'Name');
  if (!name) throw appError_('VALIDATION', 'Album name is required.');
  var desc = str_(args.description, 500, 'Description');
  var ids = (Array.isArray(args.itemIds) ? args.itemIds : []).map(function (x) { return idStr_(x, 'Item ID'); });
  if (ids.length > 2000) throw appError_('VALIDATION', 'Too many items in one album.');
  var id = withLock_(function () {
    ids.forEach(function (x) { if (!getLiveItem_(x)) throw appError_('VALIDATION', 'Unknown item ' + x); });
    if (args.albumId) {
      var ex = dbGet_('Albums', args.albumId);
      if (!ex || ex.deleted) throw appError_('NOT_FOUND', 'Album not found.');
      dbUpdate_('Albums', ex.albumId, { name: name, description: desc, itemIds: ids, updatedAt: nowIso_() });
      return ex.albumId;
    }
    var rec = { albumId: randomId_('A'), name: name, description: desc, itemIds: ids, createdAt: nowIso_(), updatedAt: nowIso_(), deleted: false };
    dbInsert_('Albums', rec);
    return rec.albumId;
  });
  logAccess_(ctx, 'album.save', id, 'ok');
  return { albumId: id };
}

function deleteAlbum_(ctx, args) {
  var id = String(args.albumId || '');
  withLock_(function () {
    var ex = dbGet_('Albums', id);
    if (!ex || ex.deleted) throw appError_('NOT_FOUND', 'Album not found.');
    dbUpdate_('Albums', id, { deleted: true, updatedAt: nowIso_() });
  });
  logAccess_(ctx, 'album.delete', id, 'ok');
  return { ok: true };
}

/* ---------------- Settings & lists (owner) ---------------- */

function getSettingsApi_() { return { settings: getSettings_(), lists: getLists_() }; }

function updateSettings_(ctx, args) {
  var s = args.settings || {};
  withLock_(function () {
    if (s.appName !== undefined) setSetting_('appName', str_(s.appName, 80, 'App name') || APP.NAME);
    if (s.lowStockThreshold !== undefined) setSetting_('lowStockThreshold', num_(s.lowStockThreshold, 'Low stock', { min: 0, int: true }));
    if (s.inviteExpiryDays !== undefined) setSetting_('inviteExpiryDays', num_(s.inviteExpiryDays, 'Invite expiry', { min: 1, int: true }));
    if (s.backupRetention !== undefined) setSetting_('backupRetention', num_(s.backupRetention, 'Retention', { min: 1, int: true }));
    if (s.googleClientId !== undefined) {
      var cid = str_(s.googleClientId, 200, 'Client ID');
      if (cid && !/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(cid)) throw appError_('VALIDATION', 'That does not look like a Google OAuth client ID.');
      setSetting_('googleClientId', cid);
    }
    if (s.currency !== undefined) setSetting_('currency', str_(s.currency, 5, 'Currency') || '₹');
    // v1.1: invoice header + WhatsApp number for public catalogue enquiries
    if (s.businessName !== undefined) setSetting_('businessName', str_(s.businessName, 120, 'Business name'));
    if (s.businessAddress !== undefined) setSetting_('businessAddress', str_(s.businessAddress, 400, 'Address'));
    if (s.businessPhone !== undefined) setSetting_('businessPhone', str_(s.businessPhone, 40, 'Phone'));
    if (s.businessEmail !== undefined) setSetting_('businessEmail', str_(s.businessEmail, 120, 'Business email'));
    if (s.taxId !== undefined) setSetting_('taxId', str_(s.taxId, 40, 'GSTIN / Tax ID'));
    if (s.invoiceTerms !== undefined) setSetting_('invoiceTerms', str_(s.invoiceTerms, 500, 'Invoice terms'));
    if (s.whatsappNumber !== undefined) {
      var wa = str_(s.whatsappNumber, 20, 'WhatsApp number').replace(/[\s()-]/g, '');
      if (wa && !/^\+?[0-9]{8,15}$/.test(wa)) throw appError_('VALIDATION', 'WhatsApp number: digits with country code, e.g. 919876543210.');
      setSetting_('whatsappNumber', wa.replace(/^\+/, ''));
    }
    if (args.lists) {
      var lists = {};
      Object.keys(DEFAULT_LISTS).forEach(function (k) {
        lists[k] = (Array.isArray(args.lists[k]) ? args.lists[k] : []).map(function (v) { return str_(v, 60); }).filter(String).slice(0, 100);
        if (!lists[k].length) lists[k] = DEFAULT_LISTS[k].slice();
      });
      saveLists_(lists);
    }
  });
  logAccess_(ctx, 'settings.update', '', 'ok');
  return getSettingsApi_();
}
