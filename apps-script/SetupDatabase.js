/**
 * SetupDatabase.js — creates / migrates the master Google Sheets database.
 * Idempotent: re-running adds missing sheets and missing columns without
 * touching existing data.
 */

function initDatabase_(databaseFolder) {
  var props = PropertiesService.getScriptProperties();
  var ss = null;
  var id = props.getProperty(PROP.DB_ID);
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; }
  }
  var created = false;
  if (!ss) {
    ss = SpreadsheetApp.create(APP.NAME + ' — DATABASE (private, do not share)');
    props.setProperty(PROP.DB_ID, ss.getId());
    created = true;
    if (databaseFolder) {
      var file = DriveApp.getFileById(ss.getId());
      databaseFolder.addFile(file);
      DriveApp.getRootFolder().removeFile(file);
    }
  }
  ss.setSpreadsheetTimeZone(APP.TZ);
  dbResetMemo_();

  var report = {};
  Object.keys(SCHEMA).forEach(function (name) {
    report[name] = ensureSheet_(ss, name);
  });
  if (created) {
    var def = ss.getSheetByName('Sheet1');
    if (def && ss.getSheets().length > 1) ss.deleteSheet(def);
  }
  ['Sessions', 'AccessLog', 'BackupLog', 'Config', 'Lists'].forEach(function (n) {
    ss.getSheetByName(n).setTabColor('#999999');
  });
  dbResetMemo_();
  props.setProperty(PROP.SCHEMA_VERSION, String(APP.SCHEMA_VERSION));
  return { spreadsheetId: ss.getId(), url: ss.getUrl(), created: created, sheets: report };
}

/** Creates a sheet with schema headers or appends any missing columns. */
function ensureSheet_(ss, name) {
  var cols = SCHEMA[name].cols;
  var sh = ss.getSheetByName(name);
  var action = 'ok';
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, cols.length).setValues([cols.map(function (c) { return c[0]; })]);
    action = 'created';
  } else {
    var lastCol = Math.max(sh.getLastColumn(), 1);
    var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
    var missing = cols.filter(function (c) { return headers.indexOf(c[0]) === -1; });
    if (missing.length) {
      var start = headers.filter(String).length + 1;
      sh.getRange(1, start, 1, missing.length).setValues([missing.map(function (c) { return c[0]; })]);
      action = 'added ' + missing.map(function (c) { return c[0]; }).join(',');
    }
  }
  // Header style + plain-text format for text/JSON columns (keeps IDs/dates literal).
  var hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  sh.getRange(1, 1, 1, hdr.length).setFontWeight('bold').setBackground('#1f2937').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  var maxRows = sh.getMaxRows();
  cols.forEach(function (c) {
    var idx = hdr.indexOf(c[0]);
    if (idx === -1 || maxRows < 2) return;
    var rng = sh.getRange(2, idx + 1, maxRows - 1, 1);
    if (c[1] === 's' || c[1] === 'j') rng.setNumberFormat('@');
    else if (c[1] === 'n') rng.setNumberFormat('0.##');
  });
  return action;
}

/** Seeds settings, dropdown lists and the owner row (only when empty). */
function seedDatabase_(ownerEmail) {
  dbResetMemo_();
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
    if (!dbGet_('Config', k)) dbInsert_('Config', { key: k, value: String(DEFAULT_SETTINGS[k]), updatedAt: nowIso_() });
  });
  if (!dbAll_('Lists').length) saveLists_(DEFAULT_LISTS);
  if (!getUser_(ownerEmail)) {
    dbInsert_('Users', { email: ownerEmail, name: 'Owner', role: 'owner', status: 'active', inviteTokenHash: '', inviteExpiresAt: '',
      invitedAt: '', invitedBy: '', activatedAt: nowIso_(), lastLoginAt: '', sessionEpoch: 0, notes: 'Primary owner account', updatedAt: nowIso_() });
  }
}

/**
 * v1.1: automatic, idempotent schema upgrade. Runs once on the first API call after a new
 * version is deployed (adds missing sheets/columns only; never changes existing data),
 * so the owner does not have to run setupApp again.
 */
function ensureSchema_() {
  if (!prop_(PROP.DB_ID)) return;
  if (Number(prop_(PROP.SCHEMA_VERSION) || 1) >= APP.SCHEMA_VERSION) return;
  withLock_(function () {
    if (Number(prop_(PROP.SCHEMA_VERSION) || 1) >= APP.SCHEMA_VERSION) return;
    var ss = db_();
    var report = {};
    Object.keys(SCHEMA).forEach(function (n) { report[n] = ensureSheet_(ss, n); });
    // v3/v4: the app was renamed ("Seetaram", then "Seetaram Hisab"). Only an old DEFAULT name is replaced; a custom name is kept.
    var name = dbGet_('Config', 'appName');
    if (name && (name.value === 'Personal Inventory' || name.value === 'Seetaram')) setSetting_('appName', APP.NAME);
    PropertiesService.getScriptProperties().setProperty(PROP.SCHEMA_VERSION, String(APP.SCHEMA_VERSION));
    console.log('Schema upgraded to v' + APP.SCHEMA_VERSION + ': ' + JSON.stringify(report));
  });
  dbResetMemo_();
}
