/**
 * Sharing.js — item-level sharing (single item, selected items, collection, album)
 * with six independently configurable permissions, expiry and instant revocation.
 *
 * Every share is bound to ONE grantee email. The random share token in a share link
 * only tells the app which share to open; access still requires that grantee to be
 * signed in (verified identity) and the share to be un-revoked and unexpired.
 * Effective permissions are always recomputed on the server from the Shares sheet.
 */

var SCOPE_TYPES = ['item', 'items', 'collection', 'album'];

function PERMS_NONE_() { return { viewDetails: false, viewImages: false, downloadImages: false, viewDocs: false, downloadDocs: false, edit: false }; }
function PERMS_ALL_() { return { viewDetails: true, viewImages: true, downloadImages: true, viewDocs: true, downloadDocs: true, edit: true }; }

function shareActive_(s) { return !s.revoked && !isPast_(s.expiresAt); }

/** Item IDs covered by a share, resolved NOW (collections/albums are dynamic). */
function shareItemIds_(s) {
  var ids = Array.isArray(s.scopeIds) ? s.scopeIds : [];
  if (s.scopeType === 'item' || s.scopeType === 'items') return ids;
  if (s.scopeType === 'collection') {
    var cols = ids.filter(function (cid) { var c = dbGet_('Collections', cid); return c && !c.deleted; });
    return liveItems_().filter(function (it) { return cols.indexOf(it.collectionId) !== -1; }).map(function (it) { return it.itemId; });
  }
  if (s.scopeType === 'album') {
    var out = [];
    ids.forEach(function (aid) {
      var a = dbGet_('Albums', aid);
      if (a && !a.deleted) (a.itemIds || []).forEach(function (x) { if (out.indexOf(x) === -1) out.push(x); });
    });
    return out;
  }
  return [];
}

/** Map itemId → union of permissions for the caller. Owner gets everything. */
function permissionMap_(ctx) {
  var memoKey = '__perm:' + ctx.email;
  if (DB_MEMO_[memoKey]) return DB_MEMO_[memoKey];
  var map = {};
  if (ctx.role === 'owner') {
    liveItems_().forEach(function (it) { map[it.itemId] = PERMS_ALL_(); });
  } else {
    dbAll_('Shares').forEach(function (s) {
      if (s.granteeEmail !== ctx.email || !shareActive_(s)) return;
      shareItemIds_(s).forEach(function (id) {
        if (!getLiveItem_(id)) return;
        var p = map[id] || (map[id] = PERMS_NONE_());
        PERM_KEYS.forEach(function (k) { if (s[k]) p[k] = true; });
      });
    });
  }
  DB_MEMO_[memoKey] = map;
  return map;
}

function permsFor_(ctx, itemId) {
  return permissionMap_(ctx)[itemId] || PERMS_NONE_();
}

function hasAnyPerm_(p) { return PERM_KEYS.some(function (k) { return p[k]; }); }

/** Throws unless the caller holds `perm` on the item. Logs denials. */
function requireItemPerm_(ctx, itemId, perm) {
  var p = permsFor_(ctx, itemId);
  if (!p[perm]) {
    logAccess_(ctx, 'denied.' + perm, itemId, 'denied');
    throw deny_('You do not have "' + perm + '" access to this item.');
  }
  return p;
}

/* ---------------- Owner: manage shares ---------------- */

function cleanPerms_(p) {
  var out = {};
  PERM_KEYS.forEach(function (k) { out[k] = bool_(p && p[k]); });
  if (!hasAnyPerm_(out)) throw appError_('VALIDATION', 'Select at least one permission.');
  return out;
}

function cleanScope_(scopeType, scopeIds) {
  oneOf_(scopeType, SCOPE_TYPES, 'Share type');
  var ids = (Array.isArray(scopeIds) ? scopeIds : [scopeIds]).filter(Boolean).map(function (x) { return idStr_(x, 'ID'); });
  if (!ids.length) throw appError_('VALIDATION', 'Select what to share.');
  if (scopeType === 'item' && ids.length !== 1) throw appError_('VALIDATION', 'Choose exactly one item (or use "Selected items").');
  if (ids.length > 2000) throw appError_('VALIDATION', 'Too many selections.');
  ids.forEach(function (id) {
    var ok = (scopeType === 'item' || scopeType === 'items') ? !!getLiveItem_(id)
      : scopeType === 'collection' ? (function () { var c = dbGet_('Collections', id); return c && !c.deleted; })()
        : (function () { var a = dbGet_('Albums', id); return a && !a.deleted; })();
    if (!ok) throw appError_('VALIDATION', 'Not found: ' + id);
  });
  return ids;
}

function shareView_(s) {
  var o = plain_(s);
  o.active = shareActive_(s);
  o.state = s.revoked ? 'revoked' : (isPast_(s.expiresAt) ? 'expired' : 'active');
  o.itemCount = shareItemIds_(s).length;
  o.link = appUrl_() ? appUrl_() + '?share=' + s.token : '';
  return o;
}

function listShares_(ctx, args) {
  args = args || {};
  return dbAll_('Shares').filter(function (s) {
    return (!args.email || s.granteeEmail === args.email) && (args.includeInactive || shareActive_(s));
  }).map(shareView_);
}

function createShare_(ctx, args) {
  var email = normEmail_(args.granteeEmail);
  if (isOwnerEmail_(email)) throw appError_('VALIDATION', 'You cannot share with yourself.');
  var perms = cleanPerms_(args.perms);
  var expiresAt = isoOrEmpty_(args.expiresAt, 'Expiry');
  if (expiresAt && isPast_(expiresAt)) throw appError_('VALIDATION', 'Expiry must be in the future.');
  var note = str_(args.note, 300, 'Note');
  var invited = null;

  var share = withLock_(function () {
    var ids = cleanScope_(args.scopeType, args.scopeIds);
    var user = getUser_(email);
    if (!user || user.status === 'revoked' || user.status === 'deactivated' ||
      (user.status === 'invited' && isPast_(user.inviteExpiresAt))) {
      if (!args.inviteIfNeeded) throw appError_('VALIDATION', 'This person has no active access. Tick "invite them" or invite them from Users first.');
      if (user && user.status === 'deactivated') throw appError_('VALIDATION', 'This user is deactivated. Re-activate them first.');
      invited = issueInvite_(ctx, email, str_(args.granteeName, 100), '');
    }
    var rec = {
      shareId: randomId_('SH'), token: randomToken_(), granteeEmail: email, scopeType: args.scopeType, scopeIds: ids,
      expiresAt: expiresAt, revoked: false, revokedAt: '', createdAt: nowIso_(), createdBy: ctx.email, note: note
    };
    PERM_KEYS.forEach(function (k) { rec[k] = perms[k]; });
    dbInsert_('Shares', rec);
    return rec;
  });

  if (invited && invited.link) sendInviteEmail_(email, invited.link, invited.expiresAt);
  if (args.notify !== false) {
    var link = appUrl_() ? appUrl_() + '?share=' + share.token : '';
    var s = getSettings_();
    if (link) {
      sendMail_(email, s.appName + ': items shared with you',
        'Items have been shared with you. Open: ' + link + (invited ? '\n(Accept your invitation email first.)' : ''),
        '<p>Items have been shared with you in <b>' + escHtml_(s.appName) + '</b>.</p><p><a href="' + escHtml_(link) +
        '">Open shared items</a></p>' + (invited ? '<p>Please accept your invitation email first.</p>' : '') +
        '<p>You will be asked to verify your email.</p>');
    }
  }
  logAccess_(ctx, 'share.create', share.shareId, 'ok', email + ' ' + share.scopeType + ':' + share.scopeIds.join(','));
  return shareView_(share);
}

function updateShare_(ctx, args) {
  var id = String(args.shareId || '');
  var out = withLock_(function () {
    var s = dbGet_('Shares', id);
    if (!s) throw appError_('NOT_FOUND', 'Share not found.');
    if (s.revoked) throw appError_('VALIDATION', 'Revoked shares cannot be changed. Create a new share.');
    var patch = {};
    if (args.perms) { var p = cleanPerms_(args.perms); PERM_KEYS.forEach(function (k) { patch[k] = p[k]; }); }
    if (args.expiresAt !== undefined) {
      patch.expiresAt = isoOrEmpty_(args.expiresAt, 'Expiry');
      if (patch.expiresAt && isPast_(patch.expiresAt)) throw appError_('VALIDATION', 'Expiry must be in the future.');
    }
    if (args.scopeIds) patch.scopeIds = cleanScope_(s.scopeType, args.scopeIds);
    if (args.note !== undefined) patch.note = str_(args.note, 300, 'Note');
    return dbUpdate_('Shares', id, patch);
  });
  logAccess_(ctx, 'share.update', id, 'ok');
  return shareView_(out);
}

function revokeShare_(ctx, args) {
  var id = String(args.shareId || '');
  withLock_(function () {
    var s = dbGet_('Shares', id);
    if (!s) throw appError_('NOT_FOUND', 'Share not found.');
    dbUpdate_('Shares', id, { revoked: true, revokedAt: nowIso_() });
  });
  logAccess_(ctx, 'share.revoke', id, 'ok');
  return { ok: true };
}

/* ---------------- Shared-user views ---------------- */

/** What a shared user may see of an item — never cost, profit, storage, notes or Drive IDs. */
function sharedItemView_(it, p) {
  var o = { itemId: it.itemId, perms: p };
  if (p.viewDetails) SHARED_VISIBLE_FIELDS.forEach(function (k) { o[k] = it[k]; });
  else o.title = 'Shared item';
  if (p.edit) { SHARED_EDITABLE_FIELDS.forEach(function (k) { o[k] = it[k]; }); o.version = it.version; }
  var files = dbAll_('Files').filter(function (f) { return f.itemId === it.itemId && !f.deleted; });
  o.imageCount = (p.viewImages || p.downloadImages) ? files.filter(function (f) { return f.kind === 'image'; }).length : 0;
  o.docCount = (p.viewDocs || p.downloadDocs) ? files.filter(function (f) { return f.kind === 'document'; }).length : 0;
  return o;
}

function sharedList_(ctx) {
  var map = permissionMap_(ctx);
  var out = [];
  Object.keys(map).forEach(function (id) {
    var it = getLiveItem_(id);
    if (it && hasAnyPerm_(map[id])) out.push(sharedItemView_(it, map[id]));
  });
  logAccess_(ctx, 'shared.list', '', 'ok', out.length + ' items');
  return out;
}

function sharedItem_(ctx, args) {
  var id = idStr_(args.itemId, 'Item ID');
  var it = getLiveItem_(id);
  var p = permsFor_(ctx, id);
  if (!it || !hasAnyPerm_(p)) { logAccess_(ctx, 'denied.item', id, 'denied'); throw deny_('This item is not shared with you.'); }
  var view = sharedItemView_(it, p);
  view.files = listItemFiles_(id, p);
  logAccess_(ctx, 'shared.item', id, 'ok');
  return view;
}

/** Shared editor update: requires explicit "edit"; only whitelisted descriptive fields. */
function sharedUpdateItem_(ctx, args) {
  var id = idStr_(args.itemId, 'Item ID');
  requireItemPerm_(ctx, id, 'edit');
  var patch = {};
  var input = args.item || {};
  Object.keys(input).forEach(function (k) {
    if (SHARED_EDITABLE_FIELDS.indexOf(k) === -1) {
      logAccess_(ctx, 'denied.editField', id + ':' + k, 'denied');
      throw deny_('You cannot change "' + k + '".');
    }
  });
  var limits = { country: 80, denomination: 80, yearSeries: 80, title: 300, serialRef: 120, grade: 40 };
  SHARED_EDITABLE_FIELDS.forEach(function (k) { if (input[k] !== undefined) patch[k] = str_(input[k], limits[k], k); });
  withLock_(function () {
    requireItemPerm_(ctx, id, 'edit'); // re-check under lock (share may have been revoked meanwhile)
    var it = getLiveItem_(id);
    if (!it) throw appError_('NOT_FOUND', 'Item not found.');
    if (args.version !== undefined && Number(args.version) !== Number(it.version)) throw appError_('CONFLICT', 'Item changed by someone else. Reload.');
    patch.updatedAt = nowIso_(); patch.updatedBy = ctx.email; patch.version = Number(it.version || 0) + 1;
    dbUpdate_('Items', id, patch);
  });
  logAccess_(ctx, 'shared.edit', id, 'ok', Object.keys(patch).join(','));
  dbResetMemo_();
  return sharedItem_(ctx, { itemId: id });
}

/** Opens a share link. Only the bound grantee may use it. */
function openShareLink_(ctx, args) {
  var token = String(args.token || '');
  if (!/^[a-f0-9]{40,128}$/.test(token)) throw deny_('Invalid share link.');
  var s = null;
  dbAll_('Shares').forEach(function (x) { if (safeEqual_(x.token, token)) s = x; });
  if (!s || (ctx.role !== 'owner' && s.granteeEmail !== ctx.email)) {
    logAccess_(ctx, 'denied.shareLink', s ? s.shareId : '', 'denied');
    throw deny_('This share link is not for your account.');
  }
  if (!shareActive_(s)) throw deny_('This share has expired or been revoked.');
  logAccess_(ctx, 'share.open', s.shareId, 'ok');
  return { shareId: s.shareId, scopeType: s.scopeType, itemIds: shareItemIds_(s).filter(function (id) { return !!getLiveItem_(id); }), expiresAt: s.expiresAt };
}
