/**
 * Api.js — web-app entry points.
 *
 *   doGet(e)      serves the single-page app.
 *   apiCall(req)  the ONLY browser-callable data endpoint. It:
 *                   1. looks the action up in a fixed route table,
 *                   2. validates the session token server-side (never trusts an email from the browser),
 *                   3. enforces the route's role (public / user / owner),
 *                   4. calls the handler, which performs item-level checks itself,
 *                   5. returns {ok, data} or {ok:false, error} without leaking internals.
 */

function doGet(e) {
  var configured = !!prop_(PROP.DB_ID) && !!prop_(PROP.OWNER);
  var tpl = HtmlService.createTemplateFromFile('Index');
  tpl.configured = configured;
  tpl.version = APP.VERSION;
  var title = configured ? getSettings_().appName : APP.NAME;
  return tpl.evaluate()
    .setTitle(title)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT); // refuse framing by other sites
}

/** Template helper: inlines another HTML file. */
function include_(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function pub_(fn) { return function (ctx, args) { return fn(args); }; }

var ROUTES_MEMO_ = null;

/** Built lazily so it never depends on the order in which Apps Script loads files. */
function routes_() {
  if (ROUTES_MEMO_) return ROUTES_MEMO_;
  ROUTES_MEMO_ = {
  // ---- public (identity is being established) ----
  'auth.config':        { auth: 'public', fn: pub_(authConfig_) },
  'auth.requestOtp':    { auth: 'public', fn: pub_(requestOtp_) },
  'auth.verifyOtp':     { auth: 'public', fn: pub_(verifyOtp_) },
  'auth.inviteInfo':    { auth: 'public', fn: pub_(inviteInfo_) },
  'auth.googleAccount': { auth: 'public', fn: pub_(loginWithGoogleAccount_) },
  'auth.googleIdToken': { auth: 'public', fn: pub_(loginWithGoogleIdToken_) },
  // v1.1: public catalogue links — anonymous, view-only, limited to what the owner published
  'public.view':        { auth: 'public', fn: pub_(publicView_) },
  'public.image':       { auth: 'public', fn: pub_(publicImage_) },

  // ---- any signed-in user (item-level permission checks inside) ----
  'auth.me':            { auth: 'user', fn: me_ },
  'auth.logout':        { auth: 'user', fn: logout_ },
  'shared.list':        { auth: 'user', fn: sharedList_ },
  'shared.item':        { auth: 'user', fn: sharedItem_ },
  'shared.update':      { auth: 'user', fn: sharedUpdateItem_ },
  'shared.openLink':    { auth: 'user', fn: openShareLink_ },
  'files.get':          { auth: 'user', fn: getFile_ },

  // ---- owner only ----
  'auth.logoutEverywhere': { auth: 'owner', fn: logoutEverywhere_ },
  'dashboard':          { auth: 'owner', fn: dashboard_ },
  'items.list':         { auth: 'owner', fn: listItems_ },
  'items.get':          { auth: 'owner', fn: getItem_ },
  'items.create':       { auth: 'owner', fn: createItem_ },
  'items.update':       { auth: 'owner', fn: updateItem_ },
  'items.delete':       { auth: 'owner', fn: deleteItem_ },
  'items.bulkDeleteCheck': { auth: 'owner', fn: bulkDeleteCheck_ },
  'items.bulkDelete':   { auth: 'owner', fn: bulkDeleteItems_ },
  'purchases.list':     { auth: 'owner', fn: listPurchases_ },
  'purchases.save':     { auth: 'owner', fn: savePurchase_ },
  'purchases.delete':   { auth: 'owner', fn: deletePurchase_ },
  'sales.list':         { auth: 'owner', fn: listSales_ },
  'sales.save':         { auth: 'owner', fn: saveSale_ },
  'sales.delete':       { auth: 'owner', fn: deleteSale_ },
  'invoices.list':      { auth: 'owner', fn: listInvoices_ },
  'invoices.create':    { auth: 'owner', fn: createInvoice_ },
  'invoices.cancel':    { auth: 'owner', fn: cancelInvoice_ },
  'invoices.pdf':       { auth: 'owner', fn: invoicePdf_ },
  'collections.list':   { auth: 'owner', fn: function () { return listCollections_(); } },
  'collections.save':   { auth: 'owner', fn: saveCollection_ },
  'collections.delete': { auth: 'owner', fn: deleteCollection_ },
  'albums.list':        { auth: 'owner', fn: function () { return listAlbums_(); } },
  'albums.save':        { auth: 'owner', fn: saveAlbum_ },
  'albums.delete':      { auth: 'owner', fn: deleteAlbum_ },
  'files.upload':       { auth: 'owner', fn: uploadFile_ },
  'files.delete':       { auth: 'owner', fn: deleteFile_ },
  'users.list':         { auth: 'owner', fn: listUsers_ },
  'users.invite':       { auth: 'owner', fn: inviteUser_ },
  'users.resend':       { auth: 'owner', fn: resendInvite_ },
  'users.update':       { auth: 'owner', fn: updateUser_ },
  'users.deactivate':   { auth: 'owner', fn: deactivateUser_ },
  'users.activate':     { auth: 'owner', fn: activateUser_ },
  'users.revoke':       { auth: 'owner', fn: revokeUser_ },
  'shares.list':        { auth: 'owner', fn: listShares_ },
  'shares.create':      { auth: 'owner', fn: createShare_ },
  'shares.update':      { auth: 'owner', fn: updateShare_ },
  'shares.revoke':      { auth: 'owner', fn: revokeShare_ },
  'publicLinks.list':   { auth: 'owner', fn: listPublicLinks_ },
  'publicLinks.create': { auth: 'owner', fn: createPublicLink_ },
  'publicLinks.revoke': { auth: 'owner', fn: revokePublicLink_ },
  'import.upload':      { auth: 'owner', fn: importUpload_ },
  'import.analyze':     { auth: 'owner', fn: importAnalyze_ },
  'import.preview':     { auth: 'owner', fn: importPreview_ },
  'import.commit':      { auth: 'owner', fn: importCommit_ },
  'import.cancel':      { auth: 'owner', fn: importCancel_ },
  'reports.get':        { auth: 'owner', fn: getReport_ },
  'reports.export':     { auth: 'owner', fn: exportReport_ },
  'backup.list':        { auth: 'owner', fn: listBackups_ },
  'backup.run':         { auth: 'owner', fn: backupNow_ },
  'backup.schedule':    { auth: 'owner', fn: setBackupSchedule_ },
  'backup.restorePrepare': { auth: 'owner', fn: restorePrepare_ },
  'backup.restoreCommit':  { auth: 'owner', fn: restoreCommit_ },
  'settings.get':       { auth: 'owner', fn: function () { return getSettingsApi_(); } },
  'settings.update':    { auth: 'owner', fn: updateSettings_ },
  'data.clearPreview':  { auth: 'owner', fn: clearPreview_ },
  'data.clear':         { auth: 'owner', fn: clearData_ },
  'security.drive':     { auth: 'owner', fn: drivePrivacyReport_ }
  };
  return ROUTES_MEMO_;
}

var MAX_REQUEST_CHARS_ = 30 * 1024 * 1024;

function apiCall(req) {
  dbResetMemo_();
  var action = '';
  var ctx = null;
  try {
    if (!req || typeof req !== 'object') throw appError_('VALIDATION', 'Bad request.');
    action = String(req.action || '');
    var routes = routes_();
    if (!Object.prototype.hasOwnProperty.call(routes, action)) throw appError_('NOT_FOUND', 'Unknown action.');
    var route = routes[action];
    ensureSchema_(); // v1.1: one-time automatic sheet upgrade after deploying a new version
    var args = (req.args && typeof req.args === 'object' && !Array.isArray(req.args)) ? req.args : {};
    if (JSON.stringify(args).length > MAX_REQUEST_CHARS_) throw appError_('VALIDATION', 'Request too large.');

    if (route.auth !== 'public') {
      ctx = validateSession_(req.token);
      if (route.auth === 'owner' && ctx.role !== 'owner') {
        logAccess_(ctx, 'denied.route', action, 'denied');
        throw deny_();
      }
    }
    var data = route.fn(ctx, args);
    return { ok: true, data: data === undefined ? null : data };
  } catch (e) {
    if (e && e.appCode) return { ok: false, error: { code: e.appCode, message: e.message } };
    console.error('apiCall ' + action + ' failed: ' + (e && e.stack || e));
    try { logAccess_(ctx, 'error', action, 'error', String(e && e.message || e)); } catch (ignore) { /* ignore */ }
    return { ok: false, error: { code: 'ERROR', message: 'Unexpected server error. Please try again.' } };
  }
}
