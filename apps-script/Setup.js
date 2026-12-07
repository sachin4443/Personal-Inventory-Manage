/**
 * Setup.js — one-time installation, run by the OWNER from the Apps Script editor.
 *
 *   1. Select "setupApp" in the editor toolbar and press Run.
 *   2. Approve the permissions (this is your own script, running as you).
 *   3. Deploy → New deployment → Web app (see DEPLOYMENT.md).
 *
 * These functions have public names so they appear in the editor's Run menu.
 * Because public functions can also be reached through google.script.run, each
 * one first calls assertEditorOwner_(), which only passes when Google reports the
 * active user as the script owner.
 */

function setupApp() {
  var owner = assertEditorOwner_();
  var props = PropertiesService.getScriptProperties();
  var existingOwner = props.getProperty(PROP.OWNER);
  if (existingOwner && existingOwner.toLowerCase() !== owner) {
    throw deny_('This installation already belongs to ' + existingOwner + '.');
  }
  props.setProperty(PROP.OWNER, owner);
  if (!props.getProperty(PROP.SECRET)) props.setProperty(PROP.SECRET, randomToken_() + randomToken_());
  if (!props.getProperty(PROP.GLOBAL_EPOCH)) props.setProperty(PROP.GLOBAL_EPOCH, '0');

  var drive = createDriveFolders_();
  var db = initDatabase_(drive.databaseFolder);
  withLock_(function () { seedDatabase_(owner); });
  makePrivate_(DriveApp.getFileById(db.spreadsheetId));
  installBackupTrigger_(true, Number(getSettings_().backupHour) || APP.BACKUP_HOUR);

  var result = {
    owner: owner, databaseUrl: db.url, driveFolderUrl: drive.rootUrl, sheets: db.sheets,
    nextStep: 'Deploy → New deployment → Web app (Execute as: Me). Then open the web-app URL and sign in.'
  };
  logAccess_({ email: owner, role: 'owner' }, 'setup', '', 'ok', JSON.stringify(db.sheets));
  console.log(JSON.stringify(result, null, 2));
  return result;
}

/** Editor helper: prints current configuration and privacy status. */
function showStatus() {
  assertEditorOwner_();
  var status = {
    owner: prop_(PROP.OWNER), database: prop_(PROP.DB_ID), rootFolder: prop_(PROP.ROOT), webAppUrl: appUrl_(),
    triggers: ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }),
    drivePrivacy: verifyDrivePrivacy_()
  };
  console.log(JSON.stringify(status, null, 2));
  return status;
}

/** Editor helper: emergency sign-out of every session (owner included). */
function signOutEveryone() {
  assertEditorOwner_();
  bumpGlobalEpoch_();
  logAccess_({ email: prop_(PROP.OWNER), role: 'owner' }, 'sessions.revokeAll', 'editor', 'ok');
  console.log('All sessions invalidated.');
}
