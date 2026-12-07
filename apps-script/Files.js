/**
 * Files.js — private Google Drive storage for item images and documents.
 *
 * Files live in the owner's private folders and are NEVER shared through Drive
 * (no setSharing, no addViewer). Browsers never receive Drive file IDs or URLs;
 * they get an opaque app fileId and the bytes are streamed through the script
 * after item-level permission checks:
 *   - viewImages     → resized preview (≤ IMAGE_PREVIEW_PX) — no download button
 *   - downloadImages → original file
 *   - viewDocs       → PDF inline / first-page preview for other types
 *   - downloadDocs   → original file
 * Note: anything shown in a browser can be screen-captured; "view only" is a
 * deterrent, not DRM.
 */

function folderId_(key) {
  var id = prop_(key);
  if (!id) throw appError_('NOT_SETUP', 'Drive folders missing. Run setupApp().');
  return id;
}

function listItemFiles_(itemId, perms) {
  return dbAll_('Files').filter(function (f) {
    if (f.itemId !== itemId || f.deleted) return false;
    if (f.kind === 'image') return perms.viewImages || perms.downloadImages;
    return perms.viewDocs || perms.downloadDocs;
  }).map(function (f) {
    var canView = f.kind === 'image' ? perms.viewImages : perms.viewDocs;
    var canDownload = f.kind === 'image' ? perms.downloadImages : perms.downloadDocs;
    // Deliberately no driveFileId / URL here.
    return { fileId: f.fileId, kind: f.kind, name: f.name, mimeType: f.mimeType, size: f.size, caption: f.caption,
      createdAt: f.createdAt, canView: !!canView, canDownload: !!canDownload };
  });
}

function cleanFileName_(name) {
  var s = str_(name, 150, 'File name').replace(/[\\\/:*?"<>|]/g, '_');
  return s || 'file';
}

function uploadFile_(ctx, args) {
  var itemId = idStr_(args.itemId, 'Item ID');
  var kind = oneOf_(String(args.kind || ''), ['image', 'document'], 'Kind');
  var mime = String(args.mimeType || '').toLowerCase();
  var allowed = kind === 'image' ? APP.IMAGE_MIME : APP.DOC_MIME;
  if (allowed.indexOf(mime) === -1) throw appError_('VALIDATION', 'File type not allowed: ' + (mime || 'unknown'));
  var b64 = String(args.base64 || '');
  if (!b64 || b64.length > Math.ceil(APP.MAX_UPLOAD_BYTES * 4 / 3) + 8) throw appError_('VALIDATION', 'File is empty or larger than 10 MB.');
  var bytes = Utilities.base64Decode(b64);
  if (bytes.length > APP.MAX_UPLOAD_BYTES) throw appError_('VALIDATION', 'File is larger than 10 MB.');
  if (kind === 'image' && !looksLikeImage_(bytes, mime)) throw appError_('VALIDATION', 'File content is not a valid image.');
  var name = cleanFileName_(args.name);
  var caption = str_(args.caption, 200, 'Caption');

  var rec = withLock_(function () {
    if (!getLiveItem_(itemId)) throw appError_('NOT_FOUND', 'Item not found.');
    var folder = DriveApp.getFolderById(folderId_(kind === 'image' ? PROP.IMAGES : PROP.DOCS));
    var blob = Utilities.newBlob(bytes, mime, itemId + '__' + name);
    var file = folder.createFile(blob);
    file.setDescription('Inventory item ' + itemId + ' (private — served only through the app)');
    var r = { fileId: randomId_('F'), itemId: itemId, kind: kind, driveFileId: file.getId(), name: name, mimeType: mime,
      size: bytes.length, caption: caption, createdAt: nowIso_(), createdBy: ctx.email, deleted: false };
    dbInsert_('Files', r);
    return r;
  });
  logAccess_(ctx, 'file.upload', itemId + '/' + rec.fileId, 'ok', name + ' ' + rec.size + 'B');
  return listItemFiles_(itemId, PERMS_ALL_()).filter(function (f) { return f.fileId === rec.fileId; })[0];
}

/** Magic-byte check so a disguised file is not stored as an "image". */
function looksLikeImage_(bytes, mime) {
  var b = bytes.slice(0, 12).map(function (x) { return x < 0 ? x + 256 : x; });
  if (mime === 'image/jpeg') return b[0] === 0xFF && b[1] === 0xD8;
  if (mime === 'image/png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;
  if (mime === 'image/gif') return b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46;
  if (mime === 'image/webp') return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57;
  return true; // HEIC: container check skipped
}

function deleteFile_(ctx, args) {
  var id = String(args.fileId || '');
  withLock_(function () {
    var f = dbGet_('Files', id);
    if (!f || f.deleted) throw appError_('NOT_FOUND', 'File not found.');
    try { DriveApp.getFileById(f.driveFileId).setTrashed(true); } catch (e) { /* already gone */ }
    dbUpdate_('Files', id, { deleted: true });
  });
  logAccess_(ctx, 'file.delete', id, 'ok');
  return { ok: true };
}

/**
 * Streams a file to an authorised caller.
 * mode = 'view' (preview) or 'download' (original). Permission is checked against
 * the item the file belongs to, on every call.
 */
function getFile_(ctx, args) {
  var id = String(args.fileId || '');
  var mode = oneOf_(String(args.mode || 'view'), ['view', 'download'], 'Mode');
  var f = dbGet_('Files', id);
  if (!f || f.deleted) { logAccess_(ctx, 'denied.file', id, 'denied', 'not found'); throw deny_('File not available.'); }
  var perm = (f.kind === 'image' ? (mode === 'view' ? 'viewImages' : 'downloadImages') : (mode === 'view' ? 'viewDocs' : 'downloadDocs'));
  requireItemPerm_(ctx, f.itemId, perm);

  var file = DriveApp.getFileById(f.driveFileId);
  var out;
  if (mode === 'download') {
    out = { name: f.name, mimeType: f.mimeType, base64: Utilities.base64Encode(file.getBlob().getBytes()), mode: 'download' };
  } else if (f.kind === 'image') {
    var preview = drivePreview_(f.driveFileId, APP.IMAGE_PREVIEW_PX);
    if (!preview) { var t = file.getThumbnail(); preview = t ? { bytes: t.getBytes(), mime: t.getContentType() || 'image/png' } : null; }
    if (!preview) throw appError_('UNAVAILABLE', 'Preview not ready yet. Try again shortly.');
    out = { name: f.name, mimeType: preview.mime, base64: Utilities.base64Encode(preview.bytes), mode: 'view' };
  } else if (f.mimeType === 'application/pdf') {
    out = { name: f.name, mimeType: 'application/pdf', base64: Utilities.base64Encode(file.getBlob().getBytes()), mode: 'view', inline: true };
  } else {
    var p = drivePreview_(f.driveFileId, 1200);
    if (!p) throw appError_('UNAVAILABLE', 'No preview available for this document type.');
    out = { name: f.name, mimeType: p.mime, base64: Utilities.base64Encode(p.bytes), mode: 'view', previewOnly: true };
  }
  logAccess_(ctx, 'file.' + mode, f.itemId + '/' + id, 'ok', f.name);
  return out;
}

/**
 * Fetches a resized rendition via the Drive API thumbnail link. The owner's OAuth
 * token is used server-side only and is never returned to the browser.
 */
function drivePreview_(driveFileId, px) {
  try {
    var meta = Drive.Files.get(driveFileId, { fields: 'thumbnailLink' });
    if (!meta || !meta.thumbnailLink) return null;
    var url = meta.thumbnailLink.replace(/=s\d+$/, '') + '=s' + px;
    var res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    var blob = res.getBlob();
    return { bytes: blob.getBytes(), mime: blob.getContentType() || 'image/jpeg' };
  } catch (e) {
    return null;
  }
}
