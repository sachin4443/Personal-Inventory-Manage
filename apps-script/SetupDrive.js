/**
 * SetupDrive.js — Google Drive folder creation and privacy verification.
 *
 *   Personal Inventory (Private)/
 *     ├── Database/     (master spreadsheet)
 *     ├── Images/       (item images)
 *     ├── Documents/    (certificates, invoices, PDFs)
 *     ├── Backups/      (spreadsheet copies + JSON exports)
 *     ├── Imports/      (temporary uploaded import files)
 *     └── Exports/      (report exports)
 *
 * All folders are created in the owner's My Drive and forced to PRIVATE.
 * Nothing in this project ever calls setSharing(ANYONE...) or addViewer/addEditor.
 */

function driveLayout_() {
  return [
  [PROP.IMAGES, 'Images'], [PROP.DOCS, 'Documents'], [PROP.BACKUPS, 'Backups'],
  [PROP.IMPORTS, 'Imports'], [PROP.EXPORTS, 'Exports']
  ];
}

function getOrCreateFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function existingFolder_(key) {
  var id = prop_(key);
  if (!id) return null;
  try { var f = DriveApp.getFolderById(id); return f.isTrashed() ? null : f; } catch (e) { return null; }
}

function makePrivate_(fileOrFolder) {
  try {
    if (fileOrFolder.getSharingAccess() !== DriveApp.Access.PRIVATE) {
      fileOrFolder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    }
  } catch (e) {
    // Workspace policies can block changing sharing; reported by verifyDrivePrivacy_().
  }
}

/** Creates (or re-uses) the folder tree and stores folder IDs in Script Properties. */
function createDriveFolders_() {
  var props = PropertiesService.getScriptProperties();
  var root = existingFolder_(PROP.ROOT);
  if (!root) {
    root = DriveApp.createFolder('Personal Inventory (Private)');
    props.setProperty(PROP.ROOT, root.getId());
  }
  makePrivate_(root);
  driveLayout_().forEach(function (pair) {
    var f = existingFolder_(pair[0]);
    if (!f) {
      f = getOrCreateFolder_(root, pair[1]);
      props.setProperty(pair[0], f.getId());
    }
    makePrivate_(f);
  });
  var dbFolder = getOrCreateFolder_(root, 'Database');
  makePrivate_(dbFolder);
  return { rootId: root.getId(), rootUrl: root.getUrl(), databaseFolder: dbFolder };
}

/**
 * Walks the app's folders and reports anything that is not private or has
 * extra editors/viewers. Used by the Security page and runSelfTest().
 */
function verifyDrivePrivacy_() {
  var problems = [];
  var checked = 0;
  function check(f, label) {
    checked++;
    var access = f.getSharingAccess();
    var viewers = f.getViewers().length, editors = f.getEditors().length;
    if (access !== DriveApp.Access.PRIVATE || viewers > 0 || editors > 0) {
      problems.push({ name: label + f.getName(), access: String(access), viewers: viewers, editors: editors });
    }
  }
  var root = existingFolder_(PROP.ROOT);
  if (!root) return { ok: false, checked: 0, problems: [{ name: 'root folder missing' }] };
  check(root, '');
  driveLayout_().forEach(function (pair) {
    var folder = existingFolder_(pair[0]);
    if (!folder) { problems.push({ name: pair[1] + ' folder missing' }); return; }
    check(folder, '');
    var files = folder.getFiles();
    var n = 0;
    while (files.hasNext() && n < 2000) { check(files.next(), pair[1] + '/'); n++; }
  });
  try { check(DriveApp.getFileById(prop_(PROP.DB_ID)), 'Database/'); } catch (e) { problems.push({ name: 'database missing' }); }
  return { ok: problems.length === 0, checked: checked, problems: problems };
}

/** Owner API: privacy report + optional fix (re-applies PRIVATE). */
function drivePrivacyReport_(ctx, args) {
  if (args && args.fix) {
    var root = existingFolder_(PROP.ROOT);
    if (root) makePrivate_(root);
    driveLayout_().forEach(function (pair) {
      var folder = existingFolder_(pair[0]); if (!folder) return;
      makePrivate_(folder);
      var files = folder.getFiles();
      while (files.hasNext()) {
        var f = files.next();
        makePrivate_(f);
        f.getViewers().forEach(function (u) { try { f.removeViewer(u); } catch (e) { /* ignore */ } });
        f.getEditors().forEach(function (u) { try { f.removeEditor(u); } catch (e) { /* ignore */ } });
      }
    });
    logAccess_(ctx, 'drive.privacyFix', '', 'ok');
  }
  return verifyDrivePrivacy_();
}
