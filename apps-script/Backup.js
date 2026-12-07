/**
 * Backup.js — scheduled and manual backups, backup log, and two-step restore.
 *
 * Each backup creates, inside the private Backups folder:
 *   1. a full copy of the database spreadsheet,
 *   2. an inventory-metadata JSON export (all business tables),
 *   3. a file-references JSON (every app file ↔ Drive file ID, with existence check).
 * Restore requires a one-time confirmation token + typing RESTORE, takes an automatic
 * "pre-restore" safety backup first, never restores Sessions, restores Users/Shares only
 * when explicitly requested, and signs everybody out afterwards.
 */

var BACKUP_TABLES_ = ['Config', 'Users', 'Items', 'Purchases', 'Sales', 'Collections', 'Albums', 'Files', 'Shares', 'Lists', 'BackupLog', 'Invoices', 'PublicLinks'];

function runBackup_(by, type) {
  var stamp = Utilities.formatDate(new Date(nowMs_()), APP.TZ, 'yyyy-MM-dd_HHmmss');
  var folder = DriveApp.getFolderById(folderId_(PROP.BACKUPS));
  var backupId = randomId_('B');
  var name = 'InventoryBackup_' + stamp + '_' + type;
  var log = { backupId: backupId, ts: nowIso_(), type: type, spreadsheetFileId: '', metadataFileId: '', fileRefsFileId: '', name: name, status: 'running', detail: '', by: by };
  try {
    SpreadsheetApp.flush();
    var copy = DriveApp.getFileById(prop_(PROP.DB_ID)).makeCopy(name, folder);
    log.spreadsheetFileId = copy.getId();

    var meta = { app: APP.NAME, version: APP.VERSION, createdAt: log.ts, tables: {} };
    ['Config', 'Items', 'Purchases', 'Sales', 'Collections', 'Albums', 'Lists', 'Invoices'].forEach(function (t) {
      meta.tables[t] = dbAll_(t).map(function (r) { return plain_(r); });
    });
    log.metadataFileId = folder.createFile(Utilities.newBlob(JSON.stringify(meta), 'application/json', name + '_metadata.json')).getId();

    var refs = { createdAt: log.ts, folders: {}, files: [] };
    [PROP.ROOT, PROP.IMAGES, PROP.DOCS, PROP.BACKUPS, PROP.IMPORTS, PROP.EXPORTS].forEach(function (k) { refs.folders[k] = prop_(k); });
    dbAll_('Files').forEach(function (f) {
      var exists = false;
      try { exists = !DriveApp.getFileById(f.driveFileId).isTrashed(); } catch (e) { exists = false; }
      var o = plain_(f); o.driveFileExists = exists;
      refs.files.push(o);
    });
    log.fileRefsFileId = folder.createFile(Utilities.newBlob(JSON.stringify(refs), 'application/json', name + '_file_refs.json')).getId();
    var missing = refs.files.filter(function (f) { return !f.deleted && !f.driveFileExists; }).length;
    log.status = 'ok';
    log.detail = 'items ' + meta.tables.Items.length + ', files ' + refs.files.length + (missing ? ', MISSING drive files ' + missing : '');
  } catch (e) {
    log.status = 'failed';
    log.detail = String(e && e.message || e).slice(0, 400);
  }
  withLock_(function () { dbInsert_('BackupLog', log); });
  if (log.status === 'ok') applyRetention_();
  return log;
}

function applyRetention_() {
  var keep = Number(getSettings_().backupRetention) || APP.BACKUP_RETENTION;
  var ok = dbAll_('BackupLog').filter(function (b) { return b.status === 'ok'; }).sort(function (a, b) { return a.ts < b.ts ? 1 : -1; });
  ok.slice(keep).forEach(function (b) {
    [b.spreadsheetFileId, b.metadataFileId, b.fileRefsFileId].forEach(function (id) {
      try { if (id) DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* ignore */ }
    });
    withLock_(function () { dbUpdate_('BackupLog', b.backupId, { status: 'expired', detail: b.detail + ' (removed by retention)' }); });
  });
}

/* ---------------- API ---------------- */

function backupNow_(ctx) {
  var log = runBackup_(ctx.email, 'manual');
  logAccess_(ctx, 'backup.run', log.backupId, log.status === 'ok' ? 'ok' : 'error', log.detail);
  if (log.status !== 'ok') throw appError_('BACKUP_FAILED', 'Backup failed: ' + log.detail);
  return plain_(log);
}

function listBackups_(ctx) {
  var triggers = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'scheduledBackup'; });
  return {
    backups: dbAll_('BackupLog').map(function (b) { return plain_(b); }).sort(function (a, b) { return a.ts < b.ts ? 1 : -1; }),
    scheduled: triggers.length > 0,
    backupHour: getSettings_().backupHour,
    retention: getSettings_().backupRetention
  };
}

function setBackupSchedule_(ctx, args) {
  var enabled = bool_(args.enabled);
  var hour = num_(args.hour === undefined ? getSettings_().backupHour : args.hour, 'Hour', { min: 0, int: true });
  if (hour > 23) throw appError_('VALIDATION', 'Hour must be 0–23.');
  withLock_(function () { setSetting_('backupHour', hour); });
  installBackupTrigger_(enabled, hour);
  logAccess_(ctx, 'backup.schedule', enabled ? 'daily@' + hour : 'off', 'ok');
  return listBackups_(ctx);
}

function installBackupTrigger_(enabled, hour) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'scheduledBackup') ScriptApp.deleteTrigger(t); });
  if (enabled) ScriptApp.newTrigger('scheduledBackup').timeBased().everyDays(1).atHour(hour).inTimezone(APP.TZ).create();
}

/** Verifies a backup belongs to this app's private Backups folder. */
function backupRecord_(backupId) {
  var b = dbGet_('BackupLog', String(backupId || ''));
  if (!b || b.status !== 'ok') throw appError_('NOT_FOUND', 'Backup not found or not usable.');
  var file = DriveApp.getFileById(b.spreadsheetFileId);
  var inFolder = false;
  var parents = file.getParents();
  while (parents.hasNext()) if (parents.next().getId() === folderId_(PROP.BACKUPS)) inFolder = true;
  if (!inFolder || file.isTrashed()) throw appError_('VALIDATION', 'Backup file is not in the private Backups folder.');
  return b;
}

function restorePrepare_(ctx, args) {
  var b = backupRecord_(args.backupId);
  var ss = SpreadsheetApp.openById(b.spreadsheetFileId);
  var summary = {};
  RESTORE_DATA_TABLES.concat(RESTORE_SECURITY_TABLES).forEach(function (t) {
    var sh = ss.getSheetByName(t);
    summary[t] = sh ? Math.max(0, sh.getLastRow() - 1) : null;
  });
  var token = randomToken_();
  CacheService.getScriptCache().put('RESTORE:' + hmacHex_(token), JSON.stringify({ backupId: b.backupId, session: ctx.sessionHash }), 600);
  logAccess_(ctx, 'restore.prepare', b.backupId, 'ok');
  return { backupId: b.backupId, name: b.name, ts: b.ts, rowCounts: summary, confirmToken: token,
    warning: 'Restoring replaces current inventory data with this backup. A safety backup is taken first. Everyone will be signed out.' };
}

function restoreCommit_(ctx, args) {
  if (String(args.confirmText || '') !== 'RESTORE') throw appError_('VALIDATION', 'Type RESTORE to confirm.');
  var cache = CacheService.getScriptCache();
  var key = 'RESTORE:' + hmacHex_(String(args.confirmToken || ''));
  var raw = cache.get(key);
  if (!raw) throw appError_('VALIDATION', 'Confirmation expired. Start the restore again.');
  var pending = JSON.parse(raw);
  if (pending.backupId !== args.backupId || pending.session !== ctx.sessionHash) throw deny_('Confirmation does not match this restore.');
  cache.remove(key); // single use

  var b = backupRecord_(args.backupId);
  var safety = runBackup_(ctx.email, 'pre-restore');
  if (safety.status !== 'ok') throw appError_('BACKUP_FAILED', 'Safety backup failed; restore aborted: ' + safety.detail);

  var tables = RESTORE_DATA_TABLES.slice();
  if (bool_(args.includeSecurity)) tables = tables.concat(RESTORE_SECURITY_TABLES);
  var restored = {};
  withLock_(function () {
    var src = SpreadsheetApp.openById(b.spreadsheetFileId);
    tables.forEach(function (t) {
      var sh = src.getSheetByName(t);
      if (!sh) return;
      var lr = sh.getLastRow(), lc = sh.getLastColumn();
      var vals = lr > 1 ? sh.getRange(1, 1, lr, lc).getValues() : [];
      var headers = lr >= 1 ? sh.getRange(1, 1, 1, lc).getValues()[0].map(String) : [];
      var types = colTypes_(t);
      var objs = vals.slice(1).filter(function (r) { return r.some(function (v) { return v !== ''; }); }).map(function (r) {
        var o = {};
        headers.forEach(function (h, i) { if (types[h]) o[h] = fromCell_(r[i], types[h]); });
        return o;
      });
      if (t === 'Users') objs.forEach(function (u) { u.sessionEpoch = Number(u.sessionEpoch || 0) + 1000; }); // invalidate old sessions
      dbReplaceAll_(t, objs);
      restored[t] = objs.length;
    });
  });
  bumpGlobalEpoch_(); // everyone (including the owner) signs in again
  logAccess_(ctx, 'restore.commit', b.backupId, 'ok', 'safety ' + safety.backupId + ' ' + JSON.stringify(restored));
  return { restored: restored, safetyBackupId: safety.backupId, signedOut: true };
}

/* ---------------- Trigger entry point (public name required by ScriptApp triggers) ---------------- */

/**
 * Daily scheduled backup + housekeeping. Accepts only a genuine trigger event
 * (its triggerUid must belong to this project) or the owner in the editor.
 */
function scheduledBackup(e) {
  var genuine = false;
  if (e && e.triggerUid) {
    genuine = ScriptApp.getProjectTriggers().some(function (t) { return t.getUniqueId() === String(e.triggerUid); });
  }
  if (!genuine) assertEditorOwner_();
  var log = runBackup_('scheduler', 'scheduled');
  try { withLock_(function () { purgeSessions_(); trimLog_(); }); cleanupStaleImports_(); } catch (err) { console.error(err); }
  logAccess_({ email: 'scheduler', role: 'system' }, 'backup.scheduled', log.backupId, log.status, log.detail);
  return log.status;
}
