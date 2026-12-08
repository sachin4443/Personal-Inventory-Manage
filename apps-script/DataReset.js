/**
 * DataReset.js — v1.3 "Clear data": the OWNER removes chosen kinds of records (e.g. all test entries)
 * and can start fresh.
 *
 * Safety:
 *   - owner-only route; the browser must send confirm: "DELETE";
 *   - by default a full backup is taken FIRST (the same backup Restore uses), and nothing is deleted
 *     if that backup fails;
 *   - dependencies are added on the server, whatever the browser sent: deleting items also deletes
 *     their purchases, sales, invoices and files; deleting sales/purchases deletes their invoices/vouchers;
 *   - the owner account, settings, dropdown lists and backups are never touched;
 *   - Drive files are moved to the Drive trash (recoverable there for 30 days), not destroyed.
 */

var CLEAR_PARTS_ = ['items', 'purchases', 'sales', 'invoices', 'files', 'groups', 'sharing', 'users', 'logs'];

/** Adds the parts a selection depends on (so no record is left pointing at a deleted one). */
function clearResolveParts_(parts) {
  var set = {};
  (Array.isArray(parts) ? parts : []).forEach(function (p) { if (CLEAR_PARTS_.indexOf(p) !== -1) set[p] = true; });
  var auto = {};
  if (set.items) ['purchases', 'sales', 'invoices', 'files'].forEach(function (p) { if (!set[p]) { set[p] = true; auto[p] = 'items'; } });
  return { parts: CLEAR_PARTS_.filter(function (p) { return set[p]; }), auto: auto };
}

function clearCounts_() {
  var owner = String(prop_(PROP.OWNER) || '').toLowerCase();
  var inv = dbAll_('Invoices');
  return {
    items: liveItems_().length,
    purchases: livePurchases_().length,
    sales: liveSales_().length,
    invoices: inv.length,
    saleInvoices: inv.filter(function (i) { return i.type === 'sale'; }).length,
    purchaseInvoices: inv.filter(function (i) { return i.type === 'purchase'; }).length,
    files: dbAll_('Files').filter(function (f) { return !f.deleted; }).length,
    groups: dbAll_('Collections').filter(function (c) { return !c.deleted; }).length + dbAll_('Albums').filter(function (a) { return !a.deleted; }).length,
    sharing: dbAll_('Shares').length + dbAll_('PublicLinks').length,
    users: dbAll_('Users').filter(function (u) { return u.role !== 'owner' && String(u.email).toLowerCase() !== owner; }).length,
    logs: dbAll_('AccessLog').length
  };
}

function clearPreview_(ctx) {
  return { counts: clearCounts_(), parts: CLEAR_PARTS_ };
}

function clearData_(ctx, args) {
  args = args || {};
  if (String(args.confirm || '') !== 'DELETE') throw appError_('VALIDATION', 'Type DELETE to confirm.');
  var r = clearResolveParts_(args.parts);
  var parts = r.parts;
  if (!parts.length) throw appError_('VALIDATION', 'Choose at least one kind of data to remove.');
  var has = function (p) { return parts.indexOf(p) !== -1; };

  var backup = null;
  if (args.backupFirst !== false) {
    backup = runBackup_(ctx.email, 'pre-clear');
    if (backup.status !== 'ok') throw appError_('BACKUP_FAILED', 'Safety backup failed, nothing was deleted: ' + backup.detail);
  }

  var before = clearCounts_();
  var owner = String(prop_(PROP.OWNER) || '').toLowerCase();
  var trashed = 0;
  withLock_(function () {
    if (has('files')) {
      dbAll_('Files').forEach(function (f) {
        if (f.deleted || !f.driveFileId) return;
        try { DriveApp.getFileById(f.driveFileId).setTrashed(true); trashed++; } catch (e) { /* already gone */ }
      });
      dbReplaceAll_('Files', []);
    }
    if (has('invoices')) dbReplaceAll_('Invoices', []);
    else if (has('sales') || has('purchases')) {
      dbReplaceAll_('Invoices', dbAll_('Invoices').filter(function (i) {
        return !((has('sales') && i.type === 'sale') || (has('purchases') && i.type === 'purchase'));
      }).map(function (i) { return plain_(i); }));
    }
    if (has('purchases')) dbReplaceAll_('Purchases', []);
    if (has('sales')) dbReplaceAll_('Sales', []);
    if (has('items')) {
      dbReplaceAll_('Items', []);
      if (!has('groups')) dbUpdateWhere_('Albums', function (a) { return (a.itemIds || []).length > 0; }, function () { return { itemIds: [], updatedAt: nowIso_() }; });
    }
    if (has('groups')) {
      dbReplaceAll_('Collections', []);
      dbReplaceAll_('Albums', []);
      if (!has('items')) dbUpdateWhere_('Items', function (i) { return !!i.collectionId; }, function () { return { collectionId: '' }; });
    }
    if (has('sharing')) { dbReplaceAll_('Shares', []); dbReplaceAll_('PublicLinks', []); }
    if (has('users')) {
      var isOwner = function (row) { return row.role === 'owner' || String(row.email).toLowerCase() === owner; };
      dbReplaceAll_('Users', dbAll_('Users').filter(isOwner).map(function (u) { return plain_(u); }));
      dbReplaceAll_('Sessions', dbAll_('Sessions').filter(isOwner).map(function (s) { return plain_(s); }));
    }
    if (has('logs')) dbReplaceAll_('AccessLog', []);
  });
  dbResetMemo_();

  var removed = {};
  parts.forEach(function (p) { removed[p] = before[p]; });
  if (!has('invoices') && (has('sales') || has('purchases'))) {
    removed.invoices = (has('sales') ? before.saleInvoices : 0) + (has('purchases') ? before.purchaseInvoices : 0);
  }
  var detail = parts.map(function (p) { return p + ' ' + (removed[p] || 0); }).join(', ') + (backup ? '; backup ' + backup.name : '; NO backup');
  logAccess_(ctx, 'data.clear', parts.join(','), 'ok', detail);
  return { parts: parts, auto: r.auto, removed: removed, driveFilesTrashed: trashed, backup: backup ? { name: backup.name, backupId: backup.backupId } : null };
}
