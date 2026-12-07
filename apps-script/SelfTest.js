/**
 * SelfTest.js — live end-to-end security test on YOUR real Google infrastructure.
 * Run "runSelfTest" from the Apps Script editor after setupApp() and after deploying.
 *
 * It creates a temporary item, a tiny image, and a temporary shared user
 * (<you>+inventory-selftest@<your domain>; no emails are sent), then verifies:
 * private-by-default, owner-only routes, every share permission, expiry,
 * immediate revocation, deactivation, token spoofing and Drive privacy.
 * Everything it creates is removed/revoked at the end.
 */

function runSelfTest() {
  var owner = assertEditorOwner_();
  var results = [];
  function check(name, fn) {
    try { var r = fn(); results.push({ test: name, pass: r !== false }); }
    catch (e) { results.push({ test: name, pass: false, error: String(e.message || e) }); }
  }
  function expectDenied(fn) {
    try { fn(); } catch (e) { return e.appCode === 'FORBIDDEN' || e.appCode === 'UNAUTHENTICATED'; }
    return false;
  }
  function callApi(token, action, args) { return apiCall({ token: token, action: action, args: args || {} }); }

  var ownerCtx = { email: owner, role: 'owner', name: 'Owner', sessionHash: 'selftest' };
  var parts = owner.split('@');
  var testEmail = parts[0] + '+inventory-selftest@' + parts[1];
  var itemId = 'SELFTEST-' + Utilities.getUuid().slice(0, 6).toUpperCase();
  var png1x1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  var fileRec, userToken, share;

  // ---- arrange ----
  withLock_(function () { createItemRecord_(ownerCtx, { itemId: itemId, category: 'Indian Note', title: 'Self-test item', sellingPrice: 100, notes: 'secret note' }, getLists_()); });
  fileRec = uploadFile_(ownerCtx, { itemId: itemId, kind: 'image', name: 'dot.png', mimeType: 'image/png', base64: png1x1 });
  withLock_(function () { issueInvite_(ownerCtx, testEmail, 'Self Test', 'temporary'); });
  userToken = withLock_(function () { return completeLogin_(testEmail, 'selftest'); }).token;

  // ---- identity & routing ----
  check('Garbage token is rejected', function () { return callApi('deadbeef', 'shared.list').error.code === 'UNAUTHENTICATED'; });
  check('Browser-supplied email is ignored (no token → denied)', function () { return callApi('', 'items.list', { email: owner }).error.code === 'UNAUTHENTICATED'; });
  check('Shared user cannot call owner routes', function () { return callApi(userToken, 'items.list').error.code === 'FORBIDDEN'; });
  check('Shared user cannot invite users', function () { return callApi(userToken, 'users.invite', { email: 'x@example.com' }).error.code === 'FORBIDDEN'; });
  check('Shared user cannot run backups/restore', function () { return callApi(userToken, 'backup.restorePrepare', { backupId: 'x' }).error.code === 'FORBIDDEN'; });

  // ---- private by default ----
  check('New item is private by default', function () {
    var r = callApi(userToken, 'shared.list'); return r.ok && r.data.every(function (i) { return i.itemId !== itemId; });
  });
  check('Direct item access denied without share', function () { return callApi(userToken, 'shared.item', { itemId: itemId }).error.code === 'FORBIDDEN'; });
  check('Direct file access denied without share', function () { return callApi(userToken, 'files.get', { fileId: fileRec.fileId, mode: 'view' }).error.code === 'FORBIDDEN'; });

  // ---- granular permissions ----
  share = createShare_(ownerCtx, { granteeEmail: testEmail, scopeType: 'item', scopeIds: [itemId], perms: { viewDetails: true }, notify: false });
  check('viewDetails share: details visible', function () { var r = callApi(userToken, 'shared.item', { itemId: itemId }); return r.ok && r.data.title === 'Self-test item'; });
  check('viewDetails share: cost/notes never exposed', function () {
    var r = callApi(userToken, 'shared.item', { itemId: itemId }); var s = JSON.stringify(r.data);
    return s.indexOf('secret note') === -1 && s.indexOf('avgCost') === -1 && s.indexOf('driveFileId') === -1;
  });
  check('viewDetails share: image view denied', function () { return callApi(userToken, 'files.get', { fileId: fileRec.fileId, mode: 'view' }).error.code === 'FORBIDDEN'; });
  check('viewDetails share: edit denied', function () { return callApi(userToken, 'shared.update', { itemId: itemId, item: { title: 'hacked' } }).error.code === 'FORBIDDEN'; });

  updateShare_(ownerCtx, { shareId: share.shareId, perms: { viewDetails: true, viewImages: true } });
  check('viewImages: preview allowed', function () { var r = callApi(userToken, 'files.get', { fileId: fileRec.fileId, mode: 'view' }); return r.ok && r.data.mode === 'view'; });
  check('viewImages: original download denied', function () { return callApi(userToken, 'files.get', { fileId: fileRec.fileId, mode: 'download' }).error.code === 'FORBIDDEN'; });

  updateShare_(ownerCtx, { shareId: share.shareId, perms: { viewDetails: true, downloadImages: true, edit: true } });
  check('downloadImages: download allowed', function () { var r = callApi(userToken, 'files.get', { fileId: fileRec.fileId, mode: 'download' }); return r.ok && r.data.base64.length > 0; });
  check('edit: whitelisted field can be changed', function () { var r = callApi(userToken, 'shared.update', { itemId: itemId, item: { grade: 'AU' } }); return r.ok && r.data.grade === 'AU'; });
  check('edit: price/notes cannot be changed', function () { return callApi(userToken, 'shared.update', { itemId: itemId, item: { sellingPrice: 1 } }).error.code === 'FORBIDDEN'; });

  // ---- expiry & revocation ----
  withLock_(function () { dbUpdate_('Shares', share.shareId, { expiresAt: new Date(nowMs_() - 1000).toISOString() }); });
  check('Expired share gives no access', function () { return callApi(userToken, 'shared.item', { itemId: itemId }).error.code === 'FORBIDDEN'; });
  withLock_(function () { dbUpdate_('Shares', share.shareId, { expiresAt: '' }); });
  check('Un-expired share works again', function () { return callApi(userToken, 'shared.item', { itemId: itemId }).ok; });
  revokeShare_(ownerCtx, { shareId: share.shareId });
  check('Revoked share: access removed immediately', function () { return callApi(userToken, 'shared.item', { itemId: itemId }).error.code === 'FORBIDDEN'; });

  deactivateUser_(ownerCtx, { email: testEmail });
  check('Deactivated user: existing session rejected immediately', function () { return callApi(userToken, 'shared.list').error.code === 'UNAUTHENTICATED'; });

  // ---- drive privacy ----
  check('Uploaded file is private in Drive', function () {
    var f = DriveApp.getFileById(dbGet_('Files', fileRec.fileId).driveFileId);
    return f.getSharingAccess() === DriveApp.Access.PRIVATE && f.getViewers().length === 0 && f.getEditors().length === 0;
  });
  check('All app folders and files are private', function () { var r = verifyDrivePrivacy_(); if (!r.ok) throw new Error(JSON.stringify(r.problems)); return true; });
  check('Database spreadsheet not shared', function () {
    var f = DriveApp.getFileById(prop_(PROP.DB_ID));
    return f.getSharingAccess() === DriveApp.Access.PRIVATE && f.getEditors().length === 0 && f.getViewers().length === 0;
  });

  // ---- cleanup ----
  try {
    revokeUser_(ownerCtx, { email: testEmail });
    deleteFile_(ownerCtx, { fileId: fileRec.fileId });
    deleteItem_(ownerCtx, { itemId: itemId });
  } catch (e) { results.push({ test: 'cleanup', pass: false, error: String(e) }); }

  var failed = results.filter(function (r) { return !r.pass; });
  logAccess_({ email: owner, role: 'owner' }, 'selftest', '', failed.length ? 'error' : 'ok', (results.length - failed.length) + '/' + results.length + ' passed');
  console.log((failed.length ? 'FAILED ' : 'ALL PASSED ') + (results.length - failed.length) + '/' + results.length);
  results.forEach(function (r) { console.log((r.pass ? 'PASS ' : 'FAIL ') + r.test + (r.error ? ' — ' + r.error : '')); });
  return { passed: results.length - failed.length, total: results.length, results: results };
}
