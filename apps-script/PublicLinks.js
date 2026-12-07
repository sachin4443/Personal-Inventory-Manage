/**
 * PublicLinks.js — v1.1: public catalogue links for selling.
 *
 * The owner can publish a VIEW-ONLY link to one item, selected items, a collection or an
 * album. Anyone who has the link can see — without signing in — only:
 *   • descriptive fields (PUBLIC_ITEM_FIELDS: title, country, denomination, year, grade, serial, category),
 *   • the selling price      (only if the link has "show price"),
 *   • availability / stock   (only if the link has "show stock"),
 *   • image PREVIEWS ≤1000px (only if the link has "show images").
 * Never: purchase cost, profit, sales, notes, storage location, documents, original files or Drive IDs.
 * Links can expire and can be revoked instantly; access is rate-limited and logged.
 * Email shares (Sharing.js) are unchanged and still need a verified sign-in.
 */

var PUBLIC_TOKEN_RE_ = /^[a-f0-9]{64}$/;

function publicLinkActive_(l) { return !l.revoked && !isPast_(l.expiresAt); }
function publicLinkItemIds_(l) { return shareItemIds_(l).filter(function (id) { return !!getLiveItem_(id); }); }

function publicLinkView_(l, views) {
  var o = plain_(l);
  o.state = l.revoked ? 'revoked' : (isPast_(l.expiresAt) ? 'expired' : 'active');
  o.itemCount = publicLinkItemIds_(l).length;
  o.link = appUrl_() ? appUrl_() + '?pub=' + l.token : '';
  o.views = views ? (views[l.linkId] || 0) : 0;
  return o;
}

function listPublicLinks_(ctx, args) {
  args = args || {};
  var views = {};
  dbAll_('AccessLog').forEach(function (r) { if (r.action === 'public.view' && r.result === 'ok') views[r.target] = (views[r.target] || 0) + 1; });
  return dbAll_('PublicLinks').filter(function (l) { return args.includeInactive || publicLinkActive_(l); })
    .map(function (l) { return publicLinkView_(l, views); }).reverse();
}

function createPublicLink_(ctx, args) {
  var title = str_(args.title, 120, 'Title') || 'Catalogue';
  var message = str_(args.message, 500, 'Message');
  var expiresAt = isoOrEmpty_(args.expiresAt, 'Expiry');
  if (expiresAt && isPast_(expiresAt)) throw appError_('VALIDATION', 'Expiry must be in the future.');
  var rec = withLock_(function () {
    var ids = cleanScope_(args.scopeType, args.scopeIds);
    var r = {
      linkId: randomId_('PL'), token: randomToken_(), title: title, message: message, scopeType: args.scopeType, scopeIds: ids,
      showPrice: bool_(args.showPrice), showImages: args.showImages === undefined ? true : bool_(args.showImages), showStock: bool_(args.showStock),
      expiresAt: expiresAt, revoked: false, revokedAt: '', createdAt: nowIso_(), createdBy: ctx.email
    };
    dbInsert_('PublicLinks', r);
    return r;
  });
  logAccess_(ctx, 'public.create', rec.linkId, 'ok', rec.scopeType + ':' + rec.scopeIds.join(','));
  return publicLinkView_(rec);
}

function revokePublicLink_(ctx, args) {
  var id = String(args.linkId || '');
  withLock_(function () {
    var l = dbGet_('PublicLinks', id);
    if (!l) throw appError_('NOT_FOUND', 'Link not found.');
    dbUpdate_('PublicLinks', id, { revoked: true, revokedAt: nowIso_() });
  });
  logAccess_(ctx, 'public.revoke', id, 'ok');
  return { ok: true };
}

/* ---------------- Anonymous (public) endpoints ---------------- */

/** Finds an ACTIVE link for a token, with rate limiting. Same error for unknown / revoked / expired. */
function publicLinkForToken_(token) {
  token = String(token || '');
  if (!PUBLIC_TOKEN_RE_.test(token)) throw deny_('This link is not valid.');
  if (!rateHit_('pub:all', 5000, 3600) || !rateHit_('pub:' + token, 600, 3600)) {
    throw appError_('RATE_LIMIT', 'Too many requests. Please try again later.');
  }
  var link = null;
  dbAll_('PublicLinks').forEach(function (l) { if (safeEqual_(l.token, token)) link = l; });
  if (!link || !publicLinkActive_(link)) {
    logAccess_(null, 'public.view', link ? link.linkId : '', 'denied', link ? 'inactive' : 'unknown token');
    throw deny_('This link has expired or is no longer available.');
  }
  return link;
}

function publicView_(args) {
  var link = publicLinkForToken_(args.token);
  var s = getSettings_();
  var stock = link.showStock ? computeStock_() : null;
  var files = link.showImages ? dbAll_('Files').filter(function (f) { return !f.deleted && f.kind === 'image'; }) : [];
  var items = publicLinkItemIds_(link).slice(0, 500).map(function (id) {
    var it = getLiveItem_(id);
    var o = {};
    PUBLIC_ITEM_FIELDS.forEach(function (k) { o[k] = it[k]; });
    if (link.showPrice && it.sellingPrice !== '' && it.sellingPrice !== null) o.price = Number(it.sellingPrice) || 0;
    if (stock) { o.stock = Math.max(0, stock[id] ? stock[id].stock : 0); o.available = o.stock > 0; }
    o.images = files.filter(function (f) { return f.itemId === id; }).map(function (f) { return { fileId: f.fileId, caption: f.caption || '' }; });
    return o;
  });
  logAccess_(null, 'public.view', link.linkId, 'ok', items.length + ' items');
  return {
    title: link.title, message: link.message, expiresAt: link.expiresAt, currency: s.currency || '₹',
    link: appUrl_() ? appUrl_() + '?pub=' + link.token : '',
    seller: { name: s.businessName || s.appName, whatsapp: String(s.whatsappNumber || '').replace(/[^0-9]/g, '') },
    showPrice: link.showPrice, showStock: link.showStock, showImages: link.showImages, items: items
  };
}

/** Image PREVIEW (≤1000px rendition, never the original) for an image of an item covered by the link. */
function publicImage_(args) {
  var link = publicLinkForToken_(args.token);
  if (!link.showImages) throw deny_('Images are not shared on this link.');
  var f = dbGet_('Files', String(args.fileId || ''));
  if (!f || f.deleted || f.kind !== 'image' || publicLinkItemIds_(link).indexOf(f.itemId) === -1) {
    logAccess_(null, 'public.image', link.linkId, 'denied', String(args.fileId || '').slice(0, 40));
    throw deny_('Image not available.');
  }
  var preview = drivePreview_(f.driveFileId, APP.IMAGE_PREVIEW_PX);
  if (!preview) {
    var t = DriveApp.getFileById(f.driveFileId).getThumbnail();
    preview = t ? { bytes: t.getBytes(), mime: t.getContentType() || 'image/png' } : null;
  }
  if (!preview) throw appError_('UNAVAILABLE', 'Preview not ready yet.');
  return { mimeType: preview.mime, base64: Utilities.base64Encode(preview.bytes) };
}
