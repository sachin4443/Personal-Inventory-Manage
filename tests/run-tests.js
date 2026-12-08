#!/usr/bin/env node
/**
 * Backend test-suite: runs the real apps-script/*.js code against gas-mock.js.
 * Usage: node tests/run-tests.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { createGas } = require('./gas-mock');

const OWNER = 'owner@example.com';
const ALICE = 'alice@example.com';
const BOB = 'bob@example.com';
const MALLORY = 'mallory@example.com';
const FIX = path.join(__dirname, 'fixtures');

let passed = 0, failed = 0, section = '';
function group(name) { section = name; console.log('\n▶ ' + name); }
function t(name, fn) {
  try { const r = fn(); if (r === false) throw new Error('returned false'); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n      ') : e)); }
}
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || 'not equal') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }
function ok(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }

const { ctx, state } = createGas({ owner: OWNER, verbose: !!process.env.VERBOSE });
const call = (token, action, args) => ctx.apiCall({ token, action, args: args || {} });
const okCall = (token, action, args) => { const r = call(token, action, args); if (!r.ok) throw new Error(action + ' failed: ' + JSON.stringify(r.error)); return r.data; };
const errCode = (r) => (r.ok ? 'OK' : r.error.code);
const lastOtp = (email) => { const m = state.outbox.filter((x) => x.to === email).pop(); return m && (/code: (\d{6})/.exec(m.subject) || [])[1]; };
const lastLink = (email, kind) => { const m = state.outbox.filter((x) => x.to === email && x.body.indexOf('?' + kind + '=') !== -1).pop(); return m && new RegExp('\\?' + kind + '=([a-f0-9]+)').exec(m.body)[1]; };
const advance = (ms) => { ctx.CLOCK_OFFSET_MS_ = (ctx.CLOCK_OFFSET_MS_ || 0) + ms; };
const b64 = (file) => fs.readFileSync(file).toString('base64');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64');
const otpLogin = (email) => { okCall(null, 'auth.requestOtp', { email }); return okCall(null, 'auth.verifyOtp', { email, code: lastOtp(email) }).token; };

/* ======================================================================= */
group('Setup: database + Drive folders (deliverables 3 & 4)');
let setup;
t('A stranger cannot run setupApp through google.script.run', () => {
  state.activeUser = ''; // Google reports no identity for an anonymous visitor
  try { ctx.setupApp(); return false; } catch (e) { return e.appCode === 'FORBIDDEN'; }
});
t('Owner runs setupApp from the editor', () => { state.activeUser = OWNER; setup = ctx.setupApp(); return setup.owner === OWNER; });
t('All database sheets created with headers', () => {
  const ss = ctx.SpreadsheetApp.openById(state.props.DB_SPREADSHEET_ID);
  Object.keys(ctx.SCHEMA).forEach((n) => { const sh = ss.getSheetByName(n); ok(sh, n + ' missing'); eq(sh.getRange(1, 1, 1, ctx.SCHEMA[n].cols.length).getValues()[0], ctx.SCHEMA[n].cols.map((c) => c[0])); });
  return !ss.getSheetByName('Sheet1');
});
t('Lists seeded from the uploaded workbook (categories, grades, low-stock=2)', () => {
  const L = ctx.getLists_(); eq(L.category, ['Indian Note', 'Indian Coin', 'Foreign Note', 'Foreign Coin']); return ctx.getSettings_().lowStockThreshold === 2;
});
t('Drive folder tree created and private', () => {
  const names = [...state.files.values()].filter((f) => f.folder).map((f) => f.name);
  ['Seetaram Hisab (Private)', 'Images', 'Documents', 'Backups', 'Imports', 'Exports', 'Database'].forEach((n) => ok(names.includes(n), n));
  return ctx.verifyDrivePrivacy_().ok;
});
t('Database spreadsheet moved into Database folder (not My Drive root)', () => {
  const f = state.files.get(state.props.DB_SPREADSHEET_ID); return !f.parents.has('root') && f.parents.size === 1;
});
t('setupApp is idempotent (re-run adds nothing, keeps data)', () => { const r = ctx.setupApp(); return Object.values(r.sheets).every((x) => x === 'ok'); });
t('Daily backup trigger installed', () => state.triggers.some((x) => x.getHandlerFunction() === 'scheduledBackup'));
t('Secret is server-side only (APP_SECRET in Script Properties)', () => state.props.APP_SECRET && state.props.APP_SECRET.length >= 128);
t('Works regardless of file load order (sources loaded alphabetically, Api.js first)', () => typeof ctx.routes_ === 'function' && !!ctx.routes_()['items.list']);

/* ======================================================================= */
group('Owner authentication (deliverable 5)');
let ownerToken;
t('Public routes reject protected actions without a session', () => errCode(call(null, 'items.list')) === 'UNAUTHENTICATED');
t('Unknown action rejected', () => errCode(call(null, 'setupApp')) === 'NOT_FOUND');
t('Internal (underscore) functions are not routable', () => errCode(call(null, 'createSession_')) === 'NOT_FOUND');
t('Browser-supplied email/role is ignored', () => errCode(call(null, 'items.list', { email: OWNER, role: 'owner' })) === 'UNAUTHENTICATED');
t('Garbage / forged tokens rejected', () => ['abc', 'a'.repeat(64), '../../etc', 12345, { email: OWNER }].every((tok) => errCode(call(tok, 'items.list')) === 'UNAUTHENTICATED'));
t('Owner login via Google account (Session.getActiveUser verified by Google)', () => {
  state.activeUser = OWNER; const r = okCall(null, 'auth.googleAccount'); ownerToken = r.token; return r.user.role === 'owner';
});
t('Anonymous visitor cannot use the Google-account login', () => { state.activeUser = ''; return errCode(call(null, 'auth.googleAccount')) === 'LOGIN_FAILED'; });
t('Owner login via email OTP', () => { const tok = otpLogin(OWNER); return okCall(tok, 'auth.me').role === 'owner'; });
t('OTP is single-use', () => {
  okCall(null, 'auth.requestOtp', { email: OWNER }); const code = lastOtp(OWNER);
  okCall(null, 'auth.verifyOtp', { email: OWNER, code }); return errCode(call(null, 'auth.verifyOtp', { email: OWNER, code })) === 'OTP_INVALID';
});
t('OTP expires after 10 minutes', () => {
  okCall(null, 'auth.requestOtp', { email: OWNER }); const code = lastOtp(OWNER); advance(11 * 60000);
  return errCode(call(null, 'auth.verifyOtp', { email: OWNER, code })) === 'OTP_INVALID';
});
t('OTP brute force locks the account after 5 wrong codes', () => {
  state.cache.clear();
  okCall(null, 'auth.requestOtp', { email: OWNER }); const code = lastOtp(OWNER);
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) call(null, 'auth.verifyOtp', { email: OWNER, code: wrong });
  return errCode(call(null, 'auth.verifyOtp', { email: OWNER, code })) === 'RATE_LIMITED';
});
t('OTP sending is rate limited per email', () => {
  state.cache.clear(); let last;
  for (let i = 0; i < 6; i++) last = call(null, 'auth.requestOtp', { email: 'nobody@example.com' });
  return errCode(last) === 'RATE_LIMITED';
});
t('Unknown email gets the same response and NO email is sent', () => {
  state.cache.clear(); const before = state.outbox.length;
  const r = okCall(null, 'auth.requestOtp', { email: 'stranger@example.com' }); return r.sent === true && state.outbox.length === before;
});
t('Stored OTP/session data are keyed hashes, never plaintext', () => {
  state.cache.clear(); okCall(null, 'auth.requestOtp', { email: OWNER }); const code = lastOtp(OWNER);
  const dump = JSON.stringify([...state.cache.entries()]); const tok = okCall(null, 'auth.verifyOtp', { email: OWNER, code }).token;
  const sheet = JSON.stringify(ctx.dbAll_('Sessions'));
  ownerToken = tok;
  return dump.indexOf(code) === -1 && sheet.indexOf(tok) === -1 && JSON.stringify([...state.cache.entries()]).indexOf(tok) === -1;
});
t('Sessions expire after idle timeout', () => {
  const tok = otpLogin(OWNER); advance(121 * 60000); return errCode(call(tok, 'auth.me')) === 'UNAUTHENTICATED';
});
t('Logout invalidates the session', () => { const tok = otpLogin(OWNER); okCall(tok, 'auth.logout'); return errCode(call(tok, 'auth.me')) === 'UNAUTHENTICATED'; });
ownerToken = otpLogin(OWNER);

/* ======================================================================= */
group('Inventory (workbook formulas reproduced)');
let col, album;
t('Owner creates items with auto IDs per category (INN-001…)', () => {
  const a = okCall(ownerToken, 'items.create', { item: { category: 'Indian Note', country: 'India', denomination: '₹20', yearSeries: '2025', title: '₹20 UNC 000101', serialRef: '000101', grade: 'UNC', sellingPrice: 385, notes: 'PRIVATE-NOTE' } });
  const b = okCall(ownerToken, 'items.create', { item: { category: 'Indian Note', title: '₹50 star', sellingPrice: 900 } });
  const c = okCall(ownerToken, 'items.create', { item: { category: 'Foreign Coin', country: 'UK', title: '£2 1997', sellingPrice: 900 } });
  return a.itemId === 'INN-001' && b.itemId === 'INN-002' && c.itemId === 'FRC-001';
});
t('Purchases/Sales compute stock, avg cost, profit exactly like the workbook', () => {
  okCall(ownerToken, 'purchases.save', { purchase: { date: '2026-12-05', itemId: 'INN-001', qty: 5, unitCost: 300, shipping: 80, status: 'Received' } });
  okCall(ownerToken, 'purchases.save', { purchase: { date: '2026-12-06', itemId: 'INN-001', qty: 2, unitCost: 310, shipping: 0, status: 'In Transit' } });
  const s = okCall(ownerToken, 'sales.save', { sale: { date: '2026-12-07', itemId: 'INN-001', qty: 1, unitPrice: 385, shipCharged: 50, shipCost: 40, fee: 10, paymentStatus: 'Paid', orderStatus: 'Delivered' } });
  const it = okCall(ownerToken, 'items.get', { itemId: 'INN-001' });
  eq([it.bought, it.sold, it.stock, it.onOrder, it.avgCost, it.stockValue, it.potentialValue, it.status], [5, 1, 4, 2, 316, 1264, 1540, 'In Stock']);
  return s.profit === 69 && s.cogs === 316;
});
t('Overselling is blocked unless explicitly allowed', () => errCode(call(ownerToken, 'sales.save', { sale: { itemId: 'INN-001', qty: 99, unitPrice: 1 } })) === 'VALIDATION');
t('Cancelled sale returns stock & zero profit', () => {
  const s = okCall(ownerToken, 'sales.save', { sale: { itemId: 'INN-001', qty: 3, unitPrice: 400, orderStatus: 'Cancelled', paymentStatus: 'Refunded' } });
  return s.profit === 0 && okCall(ownerToken, 'items.get', { itemId: 'INN-001' }).stock === 4;
});
t('Low stock / sold out status', () => {
  okCall(ownerToken, 'sales.save', { sale: { itemId: 'INN-001', qty: 2, unitPrice: 400, orderStatus: 'Delivered' } });
  return okCall(ownerToken, 'items.get', { itemId: 'INN-001' }).status === 'Low Stock' && okCall(ownerToken, 'items.get', { itemId: 'INN-002' }).status === 'Sold Out';
});
t('Dashboard totals', () => {
  const d = okCall(ownerToken, 'dashboard');
  return d.money.purchaseSpend === 2200 && d.stock.items === 3 && d.money.salesRevenue === 1185 && d.todo.awaitingDelivery === 1;
});
t('Collections and albums', () => {
  col = okCall(ownerToken, 'collections.save', { name: 'Indian notes', itemIds: ['INN-001', 'INN-002'] }).collectionId;
  album = okCall(ownerToken, 'albums.save', { name: 'Best of UK', itemIds: ['FRC-001'] }).albumId;
  return okCall(ownerToken, 'collections.list')[0].itemCount === 2 && okCall(ownerToken, 'albums.list')[0].itemCount === 1;
});
t('Formula injection is neutralised when writing to Sheets', () => {
  const before = state.injectedFormulas.length;
  const it = okCall(ownerToken, 'items.create', { item: { category: 'Foreign Note', title: '=IMPORTXML("http://evil","//a")' } });
  return state.injectedFormulas.length === before && okCall(ownerToken, 'items.get', { itemId: it.itemId }).title.startsWith('=IMPORTXML');
});
t('Validation: unknown category, negative price, bad item ID', () => [
  call(ownerToken, 'items.create', { item: { category: 'Gold bars', title: 'x' } }),
  call(ownerToken, 'items.create', { item: { title: 'x', sellingPrice: -5 } }),
  call(ownerToken, 'items.create', { item: { itemId: '<script>', title: 'x' } })
].every((r) => errCode(r) === 'VALIDATION'));
t('Optimistic locking rejects stale edits', () => {
  const it = okCall(ownerToken, 'items.get', { itemId: 'FRC-001' });
  okCall(ownerToken, 'items.update', { itemId: 'FRC-001', version: it.version, item: Object.assign({}, it, { grade: 'VF' }) });
  return errCode(call(ownerToken, 'items.update', { itemId: 'FRC-001', version: it.version, item: Object.assign({}, it, { grade: 'XF' }) })) === 'CONFLICT';
});
t('Every write took the LockService script lock', () => state.lock.tries > 10 && !state.lock.held);

/* ======================================================================= */
group('Files on Drive (private, streamed through the app)');
let img, doc;
t('Owner uploads an image and a PDF', () => {
  img = okCall(ownerToken, 'files.upload', { itemId: 'INN-001', kind: 'image', name: 'front.png', mimeType: 'image/png', base64: PNG, caption: 'Front' });
  doc = okCall(ownerToken, 'files.upload', { itemId: 'INN-001', kind: 'document', name: 'certificate.pdf', mimeType: 'application/pdf', base64: PDF });
  return img.fileId && doc.fileId;
});
t('Upload rejects disguised files and disallowed types', () =>
  errCode(call(ownerToken, 'files.upload', { itemId: 'INN-001', kind: 'image', name: 'x.png', mimeType: 'image/png', base64: PDF })) === 'VALIDATION' &&
  errCode(call(ownerToken, 'files.upload', { itemId: 'INN-001', kind: 'document', name: 'x.exe', mimeType: 'application/x-msdownload', base64: PDF })) === 'VALIDATION');
t('Uploaded Drive files are PRIVATE with no viewers/editors', () => [...state.files.values()].filter((f) => !f.folder).every((f) => f.sharing === 'PRIVATE' && !f.viewers.length && !f.editors.length));
t('API responses never contain Drive IDs, Drive URLs or the owner OAuth token', () => {
  const s = JSON.stringify([okCall(ownerToken, 'items.get', { itemId: 'INN-001' }), okCall(ownerToken, 'files.get', { fileId: img.fileId, mode: 'view' })]);
  const driveIds = [...state.files.keys()].filter((k) => k.startsWith('fi_'));
  return driveIds.every((id) => s.indexOf(id) === -1) && s.indexOf('drive.google.com') === -1 && s.indexOf(state.oauthToken) === -1;
});

/* ======================================================================= */
group('Invitations & OTP (deliverable 6)');
let aliceToken, aliceInvite;
t('Owner invites Alice; email contains a one-time invite link', () => {
  const r = okCall(ownerToken, 'users.invite', { email: ALICE, name: 'Alice' });
  aliceInvite = lastLink(ALICE, 'invite'); return r.emailed && aliceInvite && aliceInvite.length === 64;
});
t('Invite token is stored only as a keyed hash', () => JSON.stringify(ctx.dbAll_('Users')).indexOf(aliceInvite) === -1);
t('Invite info reveals only a masked email', () => { const i = okCall(null, 'auth.inviteInfo', { inviteToken: aliceInvite }); return i.valid && i.maskedEmail === 'al***@example.com'; });
t('OTP via invite link uses the SERVER-side email (browser email ignored)', () => {
  state.cache.clear(); const mBefore = state.outbox.filter((m) => m.to === MALLORY).length;
  okCall(null, 'auth.requestOtp', { inviteToken: aliceInvite, email: MALLORY });
  return state.outbox.filter((m) => m.to === MALLORY).length === mBefore && !!lastOtp(ALICE);
});
t('Alice accepts invitation with OTP → active', () => {
  aliceToken = okCall(null, 'auth.verifyOtp', { inviteToken: aliceInvite, code: lastOtp(ALICE) }).token;
  return okCall(ownerToken, 'users.list').find((u) => u.email === ALICE).status === 'active';
});
t('Used invite link cannot be reused', () => okCall(null, 'auth.inviteInfo', { inviteToken: aliceInvite }).valid === false);
t('Invitation expiry is enforced', () => {
  okCall(ownerToken, 'users.invite', { email: BOB, name: 'Bob' });
  advance(8 * 86400000); ownerToken = otpLogin(OWNER); aliceToken = otpLogin(ALICE);
  state.cache.clear();
  okCall(null, 'auth.requestOtp', { email: BOB });
  return !lastOtp(BOB) && okCall(ownerToken, 'users.list').find((u) => u.email === BOB).status === 'expired';
});
t('Re-sent invitation works', () => {
  okCall(ownerToken, 'users.resend', { email: BOB }); const tok = otpLogin(BOB); return okCall(tok, 'auth.me').role === 'user';
});
t('Uninvited person cannot sign in', () => { state.cache.clear(); okCall(null, 'auth.requestOtp', { email: MALLORY }); return !lastOtp(MALLORY); });
t('Google sign-in (ID token) verified server-side: audience, issuer, expiry, email_verified', () => {
  okCall(ownerToken, 'settings.update', { settings: { googleClientId: '1234-abc.apps.googleusercontent.com' } });
  const good = { aud: '1234-abc.apps.googleusercontent.com', iss: 'https://accounts.google.com', email: ALICE, email_verified: 'true', exp: String(Math.floor((Date.now() + ctx.CLOCK_OFFSET_MS_) / 1000) + 600) };
  let payload = good;
  state.fetchHandler = (url, o, resp) => (url.indexOf('tokeninfo') !== -1 ? resp(200, JSON.stringify(payload)) : resp(404, ''));
  const okLogin = call(null, 'auth.googleIdToken', { credential: 'x.y.z' });
  payload = Object.assign({}, good, { aud: 'someone-elses-client' }); const badAud = call(null, 'auth.googleIdToken', { credential: 'x.y.z' });
  payload = Object.assign({}, good, { email_verified: 'false' }); const unverified = call(null, 'auth.googleIdToken', { credential: 'x.y.z' });
  payload = Object.assign({}, good, { email: MALLORY }); const notInvited = call(null, 'auth.googleIdToken', { credential: 'x.y.z' });
  return okLogin.ok && okLogin.data.user.email === ALICE && [badAud, unverified, notInvited].every((r) => errCode(r) === 'LOGIN_FAILED');
});
t('Same-domain Google account (getActiveUser) works for invited users only', () => {
  state.activeUser = ALICE; const a = call(null, 'auth.googleAccount');
  state.activeUser = MALLORY; const m = call(null, 'auth.googleAccount');
  state.activeUser = ''; return a.ok && a.data.user.role === 'user' && errCode(m) === 'LOGIN_FAILED';
});

/* ======================================================================= */
group('Shared user is locked out of owner functions');
['items.list', 'items.get', 'items.create', 'items.update', 'purchases.list', 'sales.list', 'dashboard', 'users.list', 'users.invite', 'shares.create', 'shares.list',
  'files.upload', 'import.upload', 'reports.get', 'reports.export', 'backup.run', 'backup.restorePrepare', 'settings.get', 'settings.update', 'security.drive', 'auth.logoutEverywhere'
].forEach((a) => t('denied: ' + a, () => errCode(call(aliceToken, a, { itemId: 'INN-001', email: ALICE })) === 'FORBIDDEN'));
t('Denials are logged', () => ctx.dbAll_('AccessLog').filter((l) => l.email === ALICE && l.result === 'denied').length >= 10);

/* ======================================================================= */
group('Private by default + item-level sharing (deliverable 7)');
t('Nothing is visible before sharing', () => okCall(aliceToken, 'shared.list').length === 0);
t('Direct item/file access by ID is denied', () =>
  errCode(call(aliceToken, 'shared.item', { itemId: 'INN-001' })) === 'FORBIDDEN' && errCode(call(aliceToken, 'files.get', { fileId: img.fileId, mode: 'view' })) === 'FORBIDDEN');
let s1;
t('Share ONE item with view-details only', () => {
  s1 = okCall(ownerToken, 'shares.create', { granteeEmail: ALICE, scopeType: 'item', scopeIds: ['INN-001'], perms: { viewDetails: true } });
  const list = okCall(aliceToken, 'shared.list'); return list.length === 1 && list[0].itemId === 'INN-001';
});
t('Shared details exclude cost, profit, notes, storage, purchases and sales', () => {
  const d = okCall(aliceToken, 'shared.item', { itemId: 'INN-001' }); const s = JSON.stringify(d);
  return d.title && ['avgCost', 'PRIVATE-NOTE', 'stockValue', 'storageLocation', 'purchases', 'sales', 'unitCost', 'driveFileId'].every((k) => s.indexOf(k) === -1);
});
t('Files are hidden when no file permission', () => okCall(aliceToken, 'shared.item', { itemId: 'INN-001' }).files.length === 0);
t('view-details does not allow image view, download, docs or edit', () => [
  call(aliceToken, 'files.get', { fileId: img.fileId, mode: 'view' }), call(aliceToken, 'files.get', { fileId: img.fileId, mode: 'download' }),
  call(aliceToken, 'files.get', { fileId: doc.fileId, mode: 'view' }), call(aliceToken, 'shared.update', { itemId: 'INN-001', item: { grade: 'AU' } })
].every((r) => errCode(r) === 'FORBIDDEN'));
t('Other items remain private', () => errCode(call(aliceToken, 'shared.item', { itemId: 'INN-002' })) === 'FORBIDDEN');
t('viewImages → preview only, no original download', () => {
  okCall(ownerToken, 'shares.update', { shareId: s1.shareId, perms: { viewDetails: true, viewImages: true } });
  const v = okCall(aliceToken, 'files.get', { fileId: img.fileId, mode: 'view' });
  const files = okCall(aliceToken, 'shared.item', { itemId: 'INN-001' }).files;
  return v.mode === 'view' && errCode(call(aliceToken, 'files.get', { fileId: img.fileId, mode: 'download' })) === 'FORBIDDEN' &&
    files.length === 1 && files[0].kind === 'image' && files[0].canDownload === false;
});
t('downloadImages → original allowed; documents still hidden', () => {
  okCall(ownerToken, 'shares.update', { shareId: s1.shareId, perms: { viewImages: true, downloadImages: true } });
  const d = okCall(aliceToken, 'files.get', { fileId: img.fileId, mode: 'download' });
  return d.base64 === PNG && errCode(call(aliceToken, 'files.get', { fileId: doc.fileId, mode: 'view' })) === 'FORBIDDEN';
});
t('Without viewDetails the title is hidden (permissions are independent)', () => okCall(aliceToken, 'shared.item', { itemId: 'INN-001' }).title === 'Shared item');
t('viewDocs → PDF viewable inline; downloadDocs required to download', () => {
  okCall(ownerToken, 'shares.update', { shareId: s1.shareId, perms: { viewDocs: true } });
  const v = okCall(aliceToken, 'files.get', { fileId: doc.fileId, mode: 'view' });
  const denied = errCode(call(aliceToken, 'files.get', { fileId: doc.fileId, mode: 'download' })) === 'FORBIDDEN';
  okCall(ownerToken, 'shares.update', { shareId: s1.shareId, perms: { viewDocs: true, downloadDocs: true } });
  return v.inline && denied && okCall(aliceToken, 'files.get', { fileId: doc.fileId, mode: 'download' }).name === 'certificate.pdf';
});
t('edit → only whitelisted descriptive fields; price/notes/cost refused', () => {
  okCall(ownerToken, 'shares.update', { shareId: s1.shareId, perms: { viewDetails: true, edit: true } });
  const it = okCall(aliceToken, 'shared.item', { itemId: 'INN-001' });
  const r = okCall(aliceToken, 'shared.update', { itemId: 'INN-001', version: it.version, item: { grade: 'AU', title: 'Edited by Alice' } });
  const refused = ['sellingPrice', 'notes', 'storageLocation', 'collectionId', 'deleted', 'itemId'].every((f) => errCode(call(aliceToken, 'shared.update', { itemId: 'INN-001', item: { [f]: 'x' } })) === 'FORBIDDEN');
  const own = okCall(ownerToken, 'items.get', { itemId: 'INN-001' });
  return r.grade === 'AU' && refused && own.sellingPrice === 385 && own.notes === 'PRIVATE-NOTE' && own.updatedBy === ALICE;
});
t('Edit on one item does not grant edit on others', () => errCode(call(aliceToken, 'shared.update', { itemId: 'INN-002', item: { grade: 'F' } })) === 'FORBIDDEN');
t('Share MULTIPLE selected items', () => {
  okCall(ownerToken, 'shares.create', { granteeEmail: BOB, scopeType: 'items', scopeIds: ['INN-002', 'FRC-001'], perms: { viewDetails: true } });
  const bob = otpLogin(BOB); return okCall(bob, 'shared.list').map((i) => i.itemId).sort().join() === 'FRC-001,INN-002';
});
let sCol;
t('Share a COLLECTION — new items added later are covered automatically', () => {
  sCol = okCall(ownerToken, 'shares.create', { granteeEmail: ALICE, scopeType: 'collection', scopeIds: [col], perms: { viewImages: true } });
  const n = okCall(ownerToken, 'items.create', { item: { category: 'Indian Note', title: 'New ₹100', collectionId: col } });
  return okCall(aliceToken, 'shared.list').some((i) => i.itemId === n.itemId);
});
t('Permissions from several shares are combined per item (union)', () => {
  const p = okCall(aliceToken, 'shared.item', { itemId: 'INN-001' }).perms; return p.viewDetails && p.edit && p.viewImages && !p.downloadImages;
});
t('Share an ALBUM', () => {
  okCall(ownerToken, 'shares.create', { granteeEmail: ALICE, scopeType: 'album', scopeIds: [album], perms: { viewDetails: true } });
  return okCall(aliceToken, 'shared.list').some((i) => i.itemId === 'FRC-001');
});
t('Removing an item from an album removes access', () => {
  okCall(ownerToken, 'albums.save', { albumId: album, name: 'Best of UK', itemIds: [] });
  return errCode(call(aliceToken, 'shared.item', { itemId: 'FRC-001' })) === 'FORBIDDEN';
});
t('Share links are random and work only for the bound grantee', () => {
  const link = s1.link.split('?share=')[1]; ok(link && /^[a-f0-9]{64}$/.test(link));
  const bob = otpLogin(BOB);
  return okCall(aliceToken, 'shared.openLink', { token: link }).itemIds.length >= 1 && errCode(call(bob, 'shared.openLink', { token: link })) === 'FORBIDDEN';
});
t('Share expiry is enforced', () => {
  const e = okCall(ownerToken, 'shares.create', { granteeEmail: BOB, scopeType: 'item', scopeIds: ['INN-001'], perms: { viewDetails: true }, expiresAt: new Date(Date.now() + ctx.CLOCK_OFFSET_MS_ + 3600000).toISOString(), notify: false });
  const bob = otpLogin(BOB); const before = call(bob, 'shared.item', { itemId: 'INN-001' }).ok;
  advance(2 * 3600000); const bob2 = otpLogin(BOB); ownerToken = otpLogin(OWNER); aliceToken = otpLogin(ALICE);
  return before && errCode(call(bob2, 'shared.item', { itemId: 'INN-001' })) === 'FORBIDDEN' && okCall(ownerToken, 'shares.list', { includeInactive: true }).find((s) => s.shareId === e.shareId).state === 'expired';
});
t('Revocation is immediate (same session, next call)', () => {
  okCall(aliceToken, 'files.get', { fileId: img.fileId, mode: 'view' });
  okCall(ownerToken, 'shares.revoke', { shareId: sCol.shareId });
  okCall(ownerToken, 'shares.update', { shareId: s1.shareId, perms: { viewDetails: true } });
  return errCode(call(aliceToken, 'files.get', { fileId: img.fileId, mode: 'view' })) === 'FORBIDDEN';
});
t('Past expiry dates and empty permission sets are rejected', () =>
  errCode(call(ownerToken, 'shares.create', { granteeEmail: ALICE, scopeType: 'item', scopeIds: ['INN-001'], perms: { viewDetails: true }, expiresAt: '2001-01-01T00:00:00Z' })) === 'VALIDATION' &&
  errCode(call(ownerToken, 'shares.create', { granteeEmail: ALICE, scopeType: 'item', scopeIds: ['INN-001'], perms: {} })) === 'VALIDATION');
t('Deleted items disappear from every share', () => {
  const x = okCall(ownerToken, 'items.create', { item: { title: 'temp', category: 'Foreign Note', itemId: 'DEL-001' } });
  okCall(ownerToken, 'shares.create', { granteeEmail: ALICE, scopeType: 'item', scopeIds: [x.itemId], perms: { viewDetails: true }, notify: false });
  okCall(ownerToken, 'items.delete', { itemId: x.itemId });
  return errCode(call(aliceToken, 'shared.item', { itemId: x.itemId })) === 'FORBIDDEN';
});
t('Sharing with an un-invited person auto-invites them (no access until verified)', () => {
  const r = okCall(ownerToken, 'shares.create', { granteeEmail: 'carol@example.com', scopeType: 'item', scopeIds: ['INN-002'], perms: { viewDetails: true }, inviteIfNeeded: true });
  return r.state === 'active' && okCall(ownerToken, 'users.list').find((u) => u.email === 'carol@example.com').status === 'invited';
});

/* ======================================================================= */
group('User deactivation / revocation (immediate)');
t('Deactivated user: live session rejected on the very next call', () => {
  okCall(ownerToken, 'users.deactivate', { email: ALICE }); return errCode(call(aliceToken, 'shared.list')) === 'UNAUTHENTICATED';
});
t('Deactivated user cannot sign in again', () => { state.cache.clear(); okCall(null, 'auth.requestOtp', { email: ALICE }); const before = state.outbox.length; return !state.outbox.slice(before).length; });
t('Re-activated user regains their (kept) shares', () => {
  okCall(ownerToken, 'users.activate', { email: ALICE }); aliceToken = otpLogin(ALICE); return okCall(aliceToken, 'shared.list').some((i) => i.itemId === 'INN-001');
});
t('Revoked user: sessions killed and ALL shares revoked', () => {
  okCall(ownerToken, 'users.revoke', { email: ALICE });
  const shares = okCall(ownerToken, 'shares.list', { includeInactive: true, email: ALICE });
  return errCode(call(aliceToken, 'shared.list')) === 'UNAUTHENTICATED' && shares.every((s) => s.state === 'revoked');
});
t('Owner can "sign out everywhere"', () => {
  const bob = otpLogin(BOB); okCall(ownerToken, 'auth.logoutEverywhere');
  const r = errCode(call(bob, 'shared.list')) === 'UNAUTHENTICATED' && errCode(call(ownerToken, 'dashboard')) === 'UNAUTHENTICATED';
  ownerToken = otpLogin(OWNER); return r;
});

/* ======================================================================= */
group('Excel / CSV import (deliverable 8)');
function importFile(file, sheetPicks) {
  const up = okCall(ownerToken, 'import.upload', { name: path.basename(file), base64: b64(file) });
  return { up, results: sheetPicks.map((p) => {
    const a = okCall(ownerToken, 'import.analyze', { importId: up.importId, sheetName: p.sheet });
    const req = { importId: up.importId, sheetName: a.sheetName, target: a.target, headerRow: a.headerRow, mapping: a.mapping, dupMode: p.dupMode || 'skip' };
    const pre = okCall(ownerToken, 'import.preview', req);
    return { a, pre, req };
  }) };
}
t('Your blank Currency_Coin_Inventory.xlsx is read: sheets, headers & mapping recognised, 0 data rows', () => {
  const up = okCall(ownerToken, 'import.upload', { name: 'Currency_Coin_Inventory.xlsx', base64: b64(path.join(FIX, 'Currency_Coin_Inventory.xlsx')) });
  eq(up.sheets, ['Guide', 'Dashboard', 'Inventory', 'Purchases', 'Sales', 'Lists']);
  const inv = okCall(ownerToken, 'import.analyze', { importId: up.importId, sheetName: 'Inventory' });
  const pur = okCall(ownerToken, 'import.analyze', { importId: up.importId, sheetName: 'Purchases' });
  const sal = okCall(ownerToken, 'import.analyze', { importId: up.importId, sheetName: 'Sales' });
  eq(Object.keys(inv.mapping).sort(), ['category', 'country', 'denomination', 'grade', 'itemId', 'notes', 'sellingPrice', 'serialRef', 'storageLocation', 'title', 'yearSeries']);
  ok(pur.target === 'Purchases' && pur.mapping.unitCost === 8 && pur.mapping.shipping === 10 && pur.mapping.status === 14, 'purchases mapping ' + JSON.stringify(pur.mapping));
  ok(sal.target === 'Sales' && sal.mapping.unitPrice === 8 && sal.mapping.fee === 12 && sal.mapping.orderStatus === 16, 'sales mapping ' + JSON.stringify(sal.mapping));
  const pre = okCall(ownerToken, 'import.preview', { importId: up.importId, sheetName: 'Inventory', target: 'Inventory', headerRow: 1, mapping: inv.mapping });
  okCall(ownerToken, 'import.cancel', { importId: up.importId });
  return inv.totalRows === 0 && pre.counts.total === 0;
});
let invImport;
t('Filled workbook: preview detects new, in-file duplicate, existing ID and invalid category', () => {
  invImport = importFile(path.join(FIX, 'sample_filled_inventory.xlsx'), [{ sheet: 'Inventory' }]);
  const pre = invImport.results[0].pre; const by = (n) => pre.rows.find((r) => r.rowNum === n);
  // INN-001, FRN-001 and FRC-001 already exist in this test database (created above)
  eq(pre.counts, { total: 7, insert: 2, update: 0, skip: 4, error: 1 });
  return by(2).dup === 'existing' && by(4).dup === 'existing' && by(5).dup === 'existing' && by(7).dup === 'inFile' && by(8).action === 'error' && by(6).record.category === 'Indian Note';
});
t('Import requires explicit confirmation', () => errCode(call(ownerToken, 'import.commit', invImport.results[0].req)) === 'VALIDATION');
t('Commit (re-validated on server) writes to Google Sheets', () => {
  const r = okCall(ownerToken, 'import.commit', Object.assign({ confirm: true }, invImport.results[0].req));
  const ids = okCall(ownerToken, 'items.list').map((i) => i.itemId);
  const auto = okCall(ownerToken, 'items.list').find((i) => i.title === '₹10 brown series');
  return r.inserted === 2 && ['INC-001', 'FRN-001'].every((x) => ids.includes(x)) && /^INN-\d{3}$/.test(auto.itemId);
});
t('Same upload can then import its Purchases and Sales sheets', () => {
  const a = okCall(ownerToken, 'import.analyze', { importId: invImport.up.importId, sheetName: 'Purchases' });
  return a.target === 'Purchases' && a.totalRows === 4;
});
t('"Finish" trashes the uploaded workbook and converted copy', () => {
  okCall(ownerToken, 'import.cancel', { importId: invImport.up.importId });
  return [...state.files.values()].filter((f) => /IMPORT_TMP|sample_filled/.test(f.name)).every((f) => f.trashed);
});
t('Purchases + Sales sheets import with real dates and unknown-ID errors', () => {
  const r = importFile(path.join(FIX, 'sample_filled_inventory.xlsx'), [{ sheet: 'Purchases' }, { sheet: 'Sales' }]);
  const p = r.results[0].pre, s = r.results[1].pre;
  ok(p.counts.insert === 3 && p.counts.error === 1, 'purchases ' + JSON.stringify(p.counts));
  ok(p.rows[0].record.date === '2026-12-05', 'date ' + p.rows[0].record.date);
  okCall(ownerToken, 'import.commit', Object.assign({ confirm: true }, r.results[0].req));
  okCall(ownerToken, 'import.commit', Object.assign({ confirm: true }, r.results[1].req));
  okCall(ownerToken, 'import.cancel', { importId: r.up.importId });
  const inc = okCall(ownerToken, 'items.get', { itemId: 'INC-001' });
  return s.counts.insert === 1 && inc.stock === 2 && inc.avgCost === 800;
});
t('Import refuses to reuse the ID of a deleted item (IDs stay unique)', () => {
  const csv = Buffer.from('Item ID,Title\nDEL-001,reuse attempt\n').toString('base64');
  const up = okCall(ownerToken, 'import.upload', { name: 'reuse.csv', base64: csv });
  const a = okCall(ownerToken, 'import.analyze', { importId: up.importId, sheetName: 'CSV' });
  const pre = okCall(ownerToken, 'import.preview', { importId: up.importId, sheetName: 'CSV', target: 'Inventory', headerRow: 1, mapping: a.mapping });
  okCall(ownerToken, 'import.cancel', { importId: up.importId });
  return pre.counts.error === 1 && errCode(call(ownerToken, 'items.create', { item: { itemId: 'DEL-001', title: 'x' } })) === 'DUPLICATE';
});
t('Re-importing the same purchases is detected as duplicates', () => {
  const r = importFile(path.join(FIX, 'sample_filled_inventory.xlsx'), [{ sheet: 'Purchases' }]);
  return r.results[0].pre.counts.skip === 3 && r.results[0].pre.counts.insert === 0;
});
t('CSV import: header synonyms, ₹/comma numbers, opening stock, collections, formula injection', () => {
  const before = state.injectedFormulas.length;
  const r = importFile(path.join(FIX, 'sample_items.csv'), [{ sheet: 'CSV' }]);
  const pre = r.results[0].pre;
  ok(pre.counts.insert === 2 && pre.counts.skip === 1, JSON.stringify(pre.counts));
  okCall(ownerToken, 'import.commit', Object.assign({ confirm: true }, r.results[0].req));
  const c2 = okCall(ownerToken, 'items.get', { itemId: 'CSV-2' }), c1 = okCall(ownerToken, 'items.get', { itemId: 'CSV-1' });
  return c2.sellingPrice === 1200 && c1.stock === 3 && c1.avgCost === 90 && state.injectedFormulas.length === before &&
    okCall(ownerToken, 'collections.list').some((c) => c.name === 'Europe');
});
t('Malicious mapping (unknown field / out-of-range column) rejected', () => {
  const up = okCall(ownerToken, 'import.upload', { name: 'x.csv', base64: Buffer.from('a,b\n1,2').toString('base64') });
  return errCode(call(ownerToken, 'import.preview', { importId: up.importId, sheetName: 'CSV', target: 'Inventory', headerRow: 1, mapping: { deleted: 0 } })) === 'VALIDATION' &&
    errCode(call(ownerToken, 'import.preview', { importId: up.importId, sheetName: 'CSV', target: 'Inventory', headerRow: 1, mapping: { title: 99 } })) === 'VALIDATION';
});
t('Only xlsx / xls / csv accepted', () => errCode(call(ownerToken, 'import.upload', { name: 'evil.js', base64: 'YQ==' })) === 'VALIDATION');

/* ======================================================================= */
group('Reports (deliverable 9)');
['stock', 'lowStock', 'sales', 'purchases', 'monthly', 'category', 'sharing', 'access'].forEach((type) => t('report: ' + type, () => {
  const r = okCall(ownerToken, 'reports.get', { type }); return Array.isArray(r.columns) && Array.isArray(r.rows);
}));
t('Monthly report sums 2026-12', () => { const m = okCall(ownerToken, 'reports.get', { type: 'monthly' }).rows.find((r) => r.month === '2026-12'); return m && m.revenue > 0 && m.spend > 0; });
t('CSV export is escaped and formula-safe', () => {
  const r = okCall(ownerToken, 'reports.export', { type: 'stock', format: 'csv' }); const csv = Buffer.from(r.base64, 'base64').toString('utf8');
  return csv.indexOf("'=IMPORTXML") !== -1 && csv.indexOf('"1 Franc, Semeuse"') !== -1;
});
t('Google Sheet export lands in the private Exports folder', () => {
  const r = okCall(ownerToken, 'reports.export', { type: 'sales', format: 'sheet' });
  const id = r.url.split('/d/')[1]; const f = state.files.get(id);
  return f.parents.has(state.props.EXPORTS_FOLDER_ID) && !f.parents.has('root') && f.sharing === 'PRIVATE';
});
t('Access log records logins, shares, file views and denials', () => {
  const acts = new Set(ctx.dbAll_('AccessLog').map((l) => l.action));
  return ['login', 'share.create', 'share.revoke', 'file.view', 'file.download', 'denied.route', 'user.invite', 'import.commit'].every((a) => acts.has(a));
});

/* ======================================================================= */
group('Backup & restore (deliverable 10)');
let bk;
t('Manual backup: spreadsheet copy + metadata JSON + file-reference JSON', () => {
  bk = okCall(ownerToken, 'backup.run');
  const meta = JSON.parse(state.files.get(bk.metadataFileId).bytes.toString()), refs = JSON.parse(state.files.get(bk.fileRefsFileId).bytes.toString());
  return bk.status === 'ok' && meta.tables.Items.length >= 8 && refs.files.length === 2 && refs.files.every((f) => f.driveFileExists) &&
    [bk.spreadsheetFileId, bk.metadataFileId, bk.fileRefsFileId].every((id) => state.files.get(id).parents.has(state.props.BACKUPS_FOLDER_ID));
});
t('Backup log lists it; schedule can be changed', () => {
  const l = okCall(ownerToken, 'backup.schedule', { enabled: true, hour: 3 }); return l.backups[0].backupId === bk.backupId && l.scheduled;
});
t('Scheduled backup cannot be triggered by a stranger', () => {
  state.activeUser = ''; let denied = false;
  try { ctx.scheduledBackup({ triggerUid: 'forged' }); } catch (e) { denied = e.appCode === 'FORBIDDEN'; }
  return denied;
});
t('Genuine trigger event runs the scheduled backup', () => {
  const trig = state.triggers.find((x) => x.getHandlerFunction() === 'scheduledBackup');
  return ctx.scheduledBackup({ triggerUid: trig.getUniqueId() }) === 'ok';
});
t('Restore needs a server-issued token AND typing RESTORE', () => {
  okCall(ownerToken, 'items.delete', { itemId: 'FRN-001' });
  okCall(ownerToken, 'items.create', { item: { title: 'added after backup', category: 'Foreign Coin' } });
  const p = okCall(ownerToken, 'backup.restorePrepare', { backupId: bk.backupId });
  const noText = errCode(call(ownerToken, 'backup.restoreCommit', { backupId: bk.backupId, confirmToken: p.confirmToken, confirmText: 'restore' }));
  const badTok = errCode(call(ownerToken, 'backup.restoreCommit', { backupId: bk.backupId, confirmToken: 'f'.repeat(64), confirmText: 'RESTORE' }));
  const r = okCall(ownerToken, 'backup.restoreCommit', { backupId: bk.backupId, confirmToken: p.confirmToken, confirmText: 'RESTORE' });
  const reuse = errCode(call(ownerToken, 'backup.restoreCommit', { backupId: bk.backupId, confirmToken: p.confirmToken, confirmText: 'RESTORE' }));
  return noText === 'VALIDATION' && badTok === 'VALIDATION' && r.safetyBackupId && r.signedOut && reuse === 'UNAUTHENTICATED';
});
t('Restored data matches the backup; everyone was signed out', () => {
  ownerToken = otpLogin(OWNER);
  const ids = okCall(ownerToken, 'items.list').map((i) => i.itemId);
  return ids.includes('FRN-001') && !okCall(ownerToken, 'items.list').some((i) => i.title === 'added after backup');
});
t('Restore did NOT bring back Alice\'s revoked access (security tables opt-in)', () => {
  state.cache.clear(); const before = state.outbox.length; okCall(null, 'auth.requestOtp', { email: ALICE }); return state.outbox.length === before;
});
t('A pre-restore safety backup exists', () => okCall(ownerToken, 'backup.list').backups.some((b) => b.type === 'pre-restore' && b.status === 'ok'));
t('Restore refuses files outside the private Backups folder', () => {
  ctx.withLock_(() => ctx.dbInsert_('BackupLog', { backupId: 'B-EVIL', ts: new Date().toISOString(), type: 'manual', spreadsheetFileId: state.props.DB_SPREADSHEET_ID, status: 'ok' }));
  return errCode(call(ownerToken, 'backup.restorePrepare', { backupId: 'B-EVIL' })) === 'VALIDATION';
});


/* ======================================================================= */
group('v1.1 · Automatic schema upgrade of an existing (v1.0) database');
t('Old sheets without discount columns / Invoices / PublicLinks are upgraded on the first API call, data kept', () => {
  const g = createGas({ owner: OWNER });
  g.state.activeUser = OWNER; g.ctx.setupApp();
  const ss = g.ctx.SpreadsheetApp.openById(g.state.props.DB_SPREADSHEET_ID);
  // Rebuild the v1.0 layout: Purchases/Sales without the 3 discount columns, no Invoices / PublicLinks sheets.
  ['Purchases', 'Sales'].forEach((n) => {
    const sh = ss.getSheetByName(n); const hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    hdr.forEach((h, i) => { if (/^discount/.test(h)) sh.getRange(1, i + 1).setValue(''); });
  });
  ss.deleteSheet(ss.getSheetByName('Invoices')); ss.deleteSheet(ss.getSheetByName('PublicLinks'));
  g.state.props.SCHEMA_VERSION = '1';
  g.ctx.dbResetMemo_();
  g.ctx.withLock_(() => g.ctx.setSetting_('appName', 'Personal Inventory')); // the old default name
  g.ctx.withLock_(() => {
    g.ctx.dbInsert_('Items', { itemId: 'INN-001', category: 'Indian Note', title: 'Legacy', version: 1, deleted: false });
    g.ctx.dbInsert_('Purchases', { purchaseId: 'P-OLD', date: '2025-01-01', itemId: 'INN-001', qty: 2, unitCost: 100, shipping: 10, status: 'Received', deleted: false });
  });
  const tok = g.ctx.apiCall({ action: 'auth.googleAccount', args: {} }).data.token;
  const it = g.ctx.apiCall({ token: tok, action: 'items.get', args: { itemId: 'INN-001' } }).data;
  ok(g.state.props.SCHEMA_VERSION === '4', 'schema version ' + g.state.props.SCHEMA_VERSION);
  ok(g.ctx.getSettings_().appName === 'Seetaram Hisab', 'old default app name renamed: ' + g.ctx.getSettings_().appName);
  ok(ss.getSheetByName('Invoices') && ss.getSheetByName('PublicLinks'), 'new sheets created');
  const hdr = ss.getSheetByName('Purchases').getRange(1, 1, 1, ss.getSheetByName('Purchases').getLastColumn()).getValues()[0];
  ok(['discountType', 'discountValue', 'discount'].every((c) => hdr.includes(c)), 'discount columns added');
  eq([it.avgCost, it.purchases[0].discount, it.purchases[0].landedCost], [105, 0, 210]); // legacy row: identical figures
  // a sale with discount on the upgraded database
  const s2 = g.ctx.apiCall({ token: tok, action: 'sales.save', args: { sale: { itemId: 'INN-001', qty: 1, unitPrice: 300, discountType: 'percent', discountValue: 10, orderStatus: 'Delivered' } } }).data;
  return s2.discount === 30 && s2.amount === 270;
});

group('v1.1 · Discounts on purchases and sales (% and ₹)');
state.cache.clear(); state.activeUser = '';
ownerToken = otpLogin(OWNER);
let dItem;
t('Purchase with % discount: subtotal, discount, landed cost and average cost', () => {
  dItem = okCall(ownerToken, 'items.create', { item: { category: 'Indian Coin', title: 'Discount test coin', sellingPrice: 500 } }).itemId;
  const p = okCall(ownerToken, 'purchases.save', { purchase: { itemId: dItem, qty: 4, unitCost: 250, shipping: 40, discountType: 'percent', discountValue: 10, status: 'Received' } });
  eq([p.subtotal, p.discount, p.landedCost, p.payable], [1000, 100, 940, 940]);
  return okCall(ownerToken, 'items.get', { itemId: dItem }).avgCost === 235; // (1000 − 100 + 40) / 4
});
t('Sale with ₹ (fixed) discount: amount, payable and profit use the discounted price', () => {
  const s = okCall(ownerToken, 'sales.save', { sale: { itemId: dItem, qty: 2, unitPrice: 500, shipCharged: 60, shipCost: 50, fee: 20, discountType: 'amount', discountValue: 150, paymentStatus: 'Paid', orderStatus: 'Delivered' } });
  eq([s.subtotal, s.discount, s.amount, s.payable, s.cogs, s.profit], [1000, 150, 850, 910, 470, 370]); // 850+60−50−20−470
  return true;
});
t('Accepts "%" / "₹" as discount type aliases', () => {
  const a = okCall(ownerToken, 'sales.save', { sale: { itemId: dItem, qty: 1, unitPrice: 100, discountType: '%', discountValue: 5, orderStatus: 'Delivered' } });
  const b = okCall(ownerToken, 'sales.save', { sale: { itemId: dItem, qty: 1, unitPrice: 100, discountType: '₹', discountValue: 5, orderStatus: 'Cancelled' } });
  return a.discountType === 'percent' && a.discount === 5 && b.discountType === 'amount' && b.discount === 5;
});
t('Invalid discounts are rejected (>100 %, more than subtotal, negative, unknown type)', () => {
  const bad = [{ discountType: 'percent', discountValue: 101 }, { discountType: 'amount', discountValue: 5000 }, { discountType: 'amount', discountValue: -1 }, { discountType: 'bogus', discountValue: 1 }];
  return bad.every((d) => errCode(call(ownerToken, 'purchases.save', { purchase: Object.assign({ itemId: dItem, qty: 1, unitCost: 100, status: 'Received' }, d) })) === 'VALIDATION');
});
t('No discount → numbers identical to v1.0 (workbook formulas)', () => {
  const p = okCall(ownerToken, 'purchases.save', { purchase: { itemId: dItem, qty: 1, unitCost: 100, shipping: 5, status: 'Ordered' } });
  return p.discount === 0 && p.discountType === '' && p.landedCost === 105;
});
t('Dashboard spend and reports include discounts', () => {
  const rep = okCall(ownerToken, 'reports.get', { type: 'sales' });
  ok(rep.columns.includes('discount') && rep.columns.includes('payable'));
  const row = rep.rows.find((r) => r.itemId === dItem && r.discount === 150);
  return row && row.amount === 850 && okCall(ownerToken, 'reports.get', { type: 'purchases' }).columns.includes('discount');
});

group('v1.1 · Invoices (records + PDF)');
let inv1, saleForInv;
t('Owner sets business details used on invoices', () => {
  const r = okCall(ownerToken, 'settings.update', { settings: { businessName: 'Sharma Coins & Notes', businessAddress: 'Jaipur, Rajasthan', businessPhone: '+91 98765 43210', taxId: '08ABCDE1234F1Z5', whatsappNumber: '+91 98765-43210' } });
  return r.settings.businessName === 'Sharma Coins & Notes' && r.settings.whatsappNumber === '919876543210';
});
t('Invalid WhatsApp number rejected', () => errCode(call(ownerToken, 'settings.update', { settings: { whatsappNumber: 'call me' } })) === 'VALIDATION');
t('Invoice for a sale: sequential number and a snapshot of the discounted figures', () => {
  saleForInv = okCall(ownerToken, 'sales.list', { itemId: dItem }).find((s) => s.discount === 150);
  inv1 = okCall(ownerToken, 'invoices.create', { type: 'sale', refId: saleForInv.saleId });
  ok(/^INV-\d{4}-0001$/.test(inv1.invoiceNo), inv1.invoiceNo);
  eq([inv1.subtotal, inv1.discount, inv1.charges, inv1.total, inv1.status, inv1.created], [1000, 150, 60, 910, 'issued', true]);
  return true;
});
t('Asking again returns the SAME invoice (no duplicate numbers)', () => {
  const again = okCall(ownerToken, 'invoices.create', { type: 'sale', refId: saleForInv.saleId });
  return again.invoiceId === inv1.invoiceId && again.created === false;
});
t('Editing the sale does not change the issued invoice; re-issue cancels it and issues the next number', () => {
  okCall(ownerToken, 'sales.save', { saleId: saleForInv.saleId, sale: Object.assign({}, saleForInv, { discountType: 'amount', discountValue: 100 }) });
  const kept = okCall(ownerToken, 'invoices.list', { refId: saleForInv.saleId }).find((x) => x.invoiceId === inv1.invoiceId);
  ok(kept.total === 910, 'snapshot unchanged');
  const re = okCall(ownerToken, 'invoices.create', { type: 'sale', refId: saleForInv.saleId, reissue: true });
  const all = okCall(ownerToken, 'invoices.list', { refId: saleForInv.saleId });
  ok(/-0002$/.test(re.invoiceNo) && re.total === 960, re.invoiceNo + ' ' + re.total);
  return all.find((x) => x.invoiceId === inv1.invoiceId).status === 'cancelled';
});
t('Purchase voucher (PUR-…) for a purchase', () => {
  const p = okCall(ownerToken, 'purchases.list', { itemId: dItem }).find((x) => x.discount === 100);
  const v = okCall(ownerToken, 'invoices.create', { type: 'purchase', refId: p.purchaseId });
  return /^PUR-\d{4}-0001$/.test(v.invoiceNo) && v.total === 940 && v.party === p.seller;
});
t('Invoice PDF contains business details, invoice no, discount and total (values HTML-escaped)', () => {
  const r = okCall(ownerToken, 'invoices.pdf', { invoiceId: inv1.invoiceId });
  const txt = Buffer.from(r.base64, 'base64').toString('utf8');
  ok(r.mimeType === 'application/pdf' && r.name === inv1.invoiceNo + '.pdf' && txt.startsWith('%PDF'));
  ['Sharma Coins &amp; Notes', inv1.invoiceNo, '08ABCDE1234F1Z5', 'Discount', '150.00', '910.00', 'CANCELLED'].forEach((x) => ok(txt.includes(x), 'missing ' + x));
  return !txt.includes('Sharma Coins & Notes'); // raw "&" must be escaped
});
t('Invoice amounts use Indian digit grouping', () => ctx.fmtMoney_(1234567.5) === '12,34,567.50' && ctx.fmtMoney_(999) === '999.00');
t('Invoices for deleted / unknown transactions are refused', () => errCode(call(ownerToken, 'invoices.create', { type: 'sale', refId: 'S-NOPE' })) === 'NOT_FOUND');
t('Invoices report lists them', () => okCall(ownerToken, 'reports.get', { type: 'invoices' }).rows.length >= 3);

group('v1.1 · Bulk removal');
let bA, bB, bC;
t('Dry-run tells which items are linked to purchases/sales', () => {
  bA = okCall(ownerToken, 'items.create', { item: { category: 'Foreign Note', title: 'Bulk A' } }).itemId;
  bB = okCall(ownerToken, 'items.create', { item: { category: 'Foreign Note', title: 'Bulk B' } }).itemId;
  bC = okCall(ownerToken, 'items.create', { item: { category: 'Foreign Note', title: 'Bulk C (has purchase)' } }).itemId;
  okCall(ownerToken, 'purchases.save', { purchase: { itemId: bC, qty: 1, unitCost: 10, status: 'Received' } });
  const r = okCall(ownerToken, 'items.bulkDeleteCheck', { itemIds: [bA, bB, bC, 'NOPE-1'] });
  eq([r.deletable.map((x) => x.itemId), r.linked.map((x) => x.itemId), r.linked[0].purchases, r.notFound], [[bA, bB], [bC], 1, ['NOPE-1']]);
  return true;
});
t('Bulk delete removes unlinked items and KEEPS linked ones by default', () => {
  const r = okCall(ownerToken, 'items.bulkDelete', { itemIds: [bA, bB, bC] });
  eq([r.deleted, r.skippedLinked.map((x) => x.itemId)], [[bA, bB], [bC]]);
  const ids = okCall(ownerToken, 'items.list').map((i) => i.itemId);
  return !ids.includes(bA) && !ids.includes(bB) && ids.includes(bC);
});
t('Linked item removed only with explicit includeLinked; its purchase stays in reports', () => {
  const r = okCall(ownerToken, 'items.bulkDelete', { itemIds: [bC], includeLinked: true });
  return r.deleted[0] === bC && okCall(ownerToken, 'reports.get', { type: 'purchases' }).rows.some((p) => p.itemId === bC);
});
t('Soft delete: rows stay in the sheet with deleted = TRUE', () => [bA, bB, bC].every((id) => ctx.dbGet_('Items', id).deleted === true));
t('Bulk delete is logged', () => ctx.dbAll_('AccessLog').some((l) => l.action === 'item.bulkDelete' && l.detail.includes(bA)));
t('Validation: empty list, >500 items', () => errCode(call(ownerToken, 'items.bulkDelete', { itemIds: [] })) === 'VALIDATION' &&
  errCode(call(ownerToken, 'items.bulkDelete', { itemIds: Array.from({ length: 501 }, (_, i) => 'X-' + i) })) === 'VALIDATION');

group('v1.1 · Public catalogue links (commerce)');
const CAROL = 'carol@example.com';
let pubItem, pubLink, carolToken;
t('Owner creates a public link for selected items (price + images + stock shown)', () => {
  pubItem = okCall(ownerToken, 'items.create', { item: { category: 'Indian Note', title: '₹500 786786 fancy', serialRef: '786786', grade: 'UNC', sellingPrice: 2500, storageLocation: 'LOCKER-7', notes: 'SECRET-NOTE' } }).itemId;
  okCall(ownerToken, 'purchases.save', { purchase: { itemId: pubItem, qty: 3, unitCost: 1111, status: 'Received' } });
  okCall(ownerToken, 'files.upload', { itemId: pubItem, kind: 'image', name: 'front.png', mimeType: 'image/png', base64: PNG });
  okCall(ownerToken, 'files.upload', { itemId: pubItem, kind: 'document', name: 'invoice.pdf', mimeType: 'application/pdf', base64: PDF });
  pubLink = okCall(ownerToken, 'publicLinks.create', { title: 'Fancy notes for sale', scopeType: 'items', scopeIds: [pubItem, dItem], showPrice: true, showImages: true, showStock: true });
  return /\?pub=[a-f0-9]{64}$/.test(pubLink.link) && pubLink.itemCount === 2 && pubLink.state === 'active';
});
t('Anyone (no sign-in) sees only safe fields: no cost, notes, storage, documents or Drive IDs', () => {
  const v = okCall(null, 'public.view', { token: pubLink.token });
  const it = v.items.find((x) => x.itemId === pubItem);
  const raw = JSON.stringify(v);
  ['LOCKER-7', 'SECRET-NOTE', '1111', 'avgCost', 'driveFileId', 'invoice.pdf', 'profit', 'storageLocation', '"notes"'].forEach((x) => ok(!raw.includes(x), 'leaked ' + x));
  eq([it.title, it.serialRef, it.price, it.stock, it.available, it.images.length], ['₹500 786786 fancy', '786786', 2500, 3, true, 1]);
  return v.seller.name === 'Sharma Coins & Notes' && v.seller.whatsapp === '919876543210';
});
t('Public image = preview only, and only for images of items on the link', () => {
  const v = okCall(null, 'public.view', { token: pubLink.token });
  const img = okCall(null, 'public.image', { token: pubLink.token, fileId: v.items.find((x) => x.itemId === pubItem).images[0].fileId });
  ok(img.mimeType && img.base64);
  const docId = ctx.dbAll_('Files').find((f) => f.itemId === pubItem && f.kind === 'document').fileId;
  const otherImg = okCall(ownerToken, 'files.upload', { itemId: 'INN-001', kind: 'image', name: 'x.png', mimeType: 'image/png', base64: PNG });
  return errCode(call(null, 'public.image', { token: pubLink.token, fileId: docId })) === 'FORBIDDEN' &&
    errCode(call(null, 'public.image', { token: pubLink.token, fileId: otherImg.fileId })) === 'FORBIDDEN';
});
t('Price / stock / images hidden when the link does not allow them', () => {
  const l2 = okCall(ownerToken, 'publicLinks.create', { title: 'No prices', scopeType: 'item', scopeIds: [pubItem], showPrice: false, showImages: false, showStock: false });
  const it = okCall(null, 'public.view', { token: l2.token }).items[0];
  return it.price === undefined && it.stock === undefined && it.images.length === 0 &&
    errCode(call(null, 'public.image', { token: l2.token, fileId: 'F-anything' })) === 'FORBIDDEN';
});
t('Collection-scoped link follows the collection (dynamic), deleted items disappear', () => {
  const c = okCall(ownerToken, 'collections.save', { name: 'For sale', itemIds: [pubItem] });
  const l3 = okCall(ownerToken, 'publicLinks.create', { title: 'Collection', scopeType: 'collection', scopeIds: [c.collectionId] });
  ok(okCall(null, 'public.view', { token: l3.token }).items.length === 1);
  const tmp = okCall(ownerToken, 'items.create', { item: { category: 'Indian Note', title: 'joins later', collectionId: c.collectionId } }).itemId;
  ok(okCall(null, 'public.view', { token: l3.token }).items.length === 2);
  okCall(ownerToken, 'items.bulkDelete', { itemIds: [tmp] });
  return okCall(null, 'public.view', { token: l3.token }).items.length === 1;
});
t('Revoked, expired, unknown and malformed tokens all fail the same way', () => {
  const l4 = okCall(ownerToken, 'publicLinks.create', { title: 'temp', scopeType: 'item', scopeIds: [pubItem] });
  okCall(ownerToken, 'publicLinks.revoke', { linkId: l4.linkId });
  const l5 = okCall(ownerToken, 'publicLinks.create', { title: 'exp', scopeType: 'item', scopeIds: [pubItem], expiresAt: new Date(ctx.nowMs_() + 3600e3).toISOString() });
  advance(2 * 3600e3);
  const codes = [l4.token, l5.token, 'f'.repeat(64), 'abc', '../x', null].map((tk) => errCode(call(null, 'public.view', { token: tk })));
  advance(-2 * 3600e3);
  return codes.every((c) => c === 'FORBIDDEN');
});
t('Public views are logged and counted for the owner', () => {
  const l = okCall(ownerToken, 'publicLinks.list').find((x) => x.linkId === pubLink.linkId);
  return l.views === 2 && ctx.dbAll_('AccessLog').some((r) => r.action === 'public.view' && r.email === 'anonymous');
});
t('Public endpoints are rate-limited per link', () => {
  state.cache.clear();
  let code = 'OK';
  for (let i = 0; i < 605 && code === 'OK'; i++) code = errCode(call(null, 'public.image', { token: pubLink.token, fileId: 'F-x' })) === 'RATE_LIMIT' ? 'RATE_LIMIT' : 'OK';
  state.cache.clear();
  return code === 'RATE_LIMIT';
});
t('A public token is NOT an email share: it does not grant shared.* access to signed-in users', () => {
  okCall(ownerToken, 'users.invite', { email: CAROL, name: 'Carol' });
  carolToken = otpLogin(CAROL);
  return !okCall(carolToken, 'shared.list').some((i) => i.itemId === pubItem) && errCode(call(carolToken, 'shared.openLink', { token: pubLink.token })) === 'FORBIDDEN';
});
t('Shared / invited users cannot use any v1.1 owner action', () => ['invoices.create', 'invoices.pdf', 'invoices.list', 'items.bulkDelete', 'items.bulkDeleteCheck', 'publicLinks.create', 'publicLinks.list', 'publicLinks.revoke']
  .every((a) => errCode(call(carolToken, a, { itemIds: [pubItem], type: 'sale', refId: 'x', scopeType: 'item', scopeIds: [pubItem] })) === 'FORBIDDEN'));
t('Anonymous visitors cannot use owner v1.1 actions either', () => ['invoices.pdf', 'items.bulkDelete', 'publicLinks.list'].every((a) => errCode(call(null, a, {})) === 'UNAUTHENTICATED'));
t('Rename keeps a custom app name the owner chose', () => {
  const g = createGas({ owner: OWNER });
  g.state.activeUser = OWNER; g.ctx.setupApp();
  g.ctx.withLock_(() => g.ctx.setSetting_('appName', 'Sharma Collection'));
  g.state.props.SCHEMA_VERSION = '2';
  g.ctx.apiCall({ action: 'auth.config', args: {} });
  return g.state.props.SCHEMA_VERSION === '4' && g.ctx.getSettings_().appName === 'Sharma Collection';
});
t('v1.3: the v1.2 default name "Seetaram" becomes "Seetaram Hisab"', () => {
  const g = createGas({ owner: OWNER });
  g.state.activeUser = OWNER; g.ctx.setupApp();
  g.ctx.withLock_(() => g.ctx.setSetting_('appName', 'Seetaram'));
  g.state.props.SCHEMA_VERSION = '3';
  g.ctx.apiCall({ action: 'auth.config', args: {} });
  return g.state.props.SCHEMA_VERSION === '4' && g.ctx.getSettings_().appName === 'Seetaram Hisab';
});
t('New installs are named Seetaram Hisab', () => ctx.APP.NAME === 'Seetaram Hisab' && ctx.DEFAULT_SETTINGS.appName === 'Seetaram Hisab');
t('Public links are backed up and restore only as a security table (opt-in)', () => ctx.RESTORE_SECURITY_TABLES.includes('PublicLinks') && ctx.RESTORE_DATA_TABLES.includes('Invoices'));

/* ======================================================================= */
group('v1.3: inventory PDF & clear data');
t('Report PDF: inventory with labels, money, totals; HTML in data is escaped', () => {
  const html = ctx.reportPdfHtml_('stock', ctx.reportData_('stock', {}), {});
  ok(html.indexOf('Inventory - Stock &amp; Valuation') !== -1 || html.indexOf('Inventory - Stock & Valuation') !== -1, 'title');
  ok(html.indexOf('>Stock value<') !== -1 && html.indexOf('>Total<') !== -1, 'labels + total row');
  ok(html.indexOf('PRIVATE-NOTE') === -1, 'private notes never in the PDF');
  const evil = ctx.reportPdfHtml_('lowStock', { columns: ['itemId', 'title', 'category', 'stock', 'onOrder', 'status'], rows: [{ itemId: 'X', title: '<script>x</script>', stock: 0 }] }, {});
  return evil.indexOf('<script>x') === -1 && evil.indexOf('&lt;script&gt;') !== -1;
});
t('Every report exports as PDF (owner only)', () => {
  const tok = otpLogin(OWNER);
  ['stock', 'lowStock', 'sales', 'purchases', 'monthly', 'category', 'invoices', 'sharing', 'access'].forEach((type) => {
    const r = okCall(tok, 'reports.export', { type, format: 'pdf' });
    ok(r.mimeType === 'application/pdf' && /\.pdf$/.test(r.name) && r.base64.length > 10, type);
  });
  return errCode(call(carolToken, 'reports.export', { type: 'stock', format: 'pdf' })) === 'FORBIDDEN';
});
t('Clear data is owner-only (invited users / anonymous refused)', () =>
  ['data.clear', 'data.clearPreview'].every((a) => errCode(call(carolToken, a, { parts: ['items'], confirm: 'DELETE' })) === 'FORBIDDEN' && errCode(call(null, a, { parts: ['items'], confirm: 'DELETE' })) === 'UNAUTHENTICATED'));
{
  // A separate install, so the main data set used by the other groups is untouched.
  const g = createGas({ owner: OWNER });
  g.state.activeUser = OWNER; g.ctx.setupApp();
  const C = (action, args) => { const r = g.ctx.apiCall({ token: gTok, action, args: args || {} }); if (!r.ok) throw new Error(action + ': ' + JSON.stringify(r.error)); return r.data; };
  const E = (action, args) => { const r = g.ctx.apiCall({ token: gTok, action, args: args || {} }); return r.ok ? 'OK' : r.error.code; };
  let gTok = g.ctx.apiCall({ action: 'auth.googleAccount', args: {} }).data.token;
  const a = C('items.create', { item: { category: 'Indian Note', title: 'A', sellingPrice: 10 } });
  const b = C('items.create', { item: { category: 'Indian Coin', title: 'B', sellingPrice: 20 } });
  C('purchases.save', { purchase: { itemId: a.itemId, qty: 5, unitCost: 3, status: 'Received' } });
  const p2 = C('purchases.save', { purchase: { itemId: b.itemId, qty: 5, unitCost: 4, status: 'Received' } });
  const s1 = C('sales.save', { sale: { itemId: a.itemId, qty: 1, unitPrice: 10, orderStatus: 'Delivered' } });
  C('invoices.create', { type: 'sale', refId: s1.saleId });
  C('invoices.create', { type: 'purchase', refId: p2.purchaseId });
  const img = C('files.upload', { itemId: a.itemId, kind: 'image', name: 'a.png', mimeType: 'image/png', base64: PNG });
  C('collections.save', { name: 'Col', itemIds: [a.itemId] });
  C('users.invite', { email: ALICE, name: 'Alice', notify: false });
  C('publicLinks.create', { title: 'Cat', scopeType: 'items', scopeIds: [a.itemId, b.itemId], showPrice: true });
  C('settings.update', { settings: { businessName: 'Keep Me Shop' } });
  t('Clear data: preview shows counts per kind', () => {
    const c = C('data.clearPreview').counts;
    eq([c.items, c.purchases, c.sales, c.invoices, c.saleInvoices, c.purchaseInvoices, c.files, c.groups, c.sharing, c.users], [2, 2, 1, 2, 1, 1, 1, 1, 1, 1]);
    return c.logs > 0;
  });
  t('Clear data refuses without typed DELETE or with nothing chosen', () =>
    E('data.clear', { parts: ['sales'] }) === 'VALIDATION' && E('data.clear', { parts: ['sales'], confirm: 'delete' }) === 'VALIDATION' &&
    E('data.clear', { parts: [], confirm: 'DELETE' }) === 'VALIDATION' && E('data.clear', { parts: ['bogus'], confirm: 'DELETE' }) === 'VALIDATION' &&
    C('data.clearPreview').counts.sales === 1);
  t('Clear "sales" only: sales + sale invoices go, purchases/vouchers/items stay; backup taken first', () => {
    const r = C('data.clear', { parts: ['sales'], confirm: 'DELETE' });
    const c = C('data.clearPreview').counts;
    ok(r.backup && /pre-clear/.test(r.backup.name), 'backup ' + JSON.stringify(r.backup));
    ok(g.ctx.dbAll_('BackupLog').some((x) => x.type === 'pre-clear' && x.status === 'ok'), 'backup logged');
    eq([c.sales, c.saleInvoices, c.purchaseInvoices, c.purchases, c.items], [0, 0, 1, 2, 2]);
    eq(r.removed, { sales: 1, invoices: 1 });
    return C('items.get', { itemId: a.itemId }).stock === 5; // the sale no longer counts
  });
  t('Clear "items" also removes purchases, invoices and files (Drive file trashed); settings & lists kept', () => {
    const driveId = g.ctx.dbAll_('Files')[0].driveFileId;
    const r = C('data.clear', { parts: ['items'], confirm: 'DELETE', backupFirst: false });
    const c = C('data.clearPreview').counts;
    eq(Object.keys(r.auto).sort(), ['files', 'invoices', 'purchases', 'sales']);
    ok(r.backup === null, 'no backup when switched off');
    eq([c.items, c.purchases, c.sales, c.invoices, c.files], [0, 0, 0, 0, 0]);
    ok(g.state.files.get(driveId).trashed === true, 'drive file in trash');
    ok(E('files.get', { fileId: img.fileId, mode: 'view' }) !== 'OK', 'file no longer served');
    ok(C('settings.get').settings.businessName === 'Keep Me Shop', 'settings kept');
    ok(C('settings.get').lists.category.length > 0, 'lists kept');
    ok(c.groups === 1 && c.sharing === 1, 'groups and links untouched (not chosen)');
    // a new item starts numbering again
    return C('items.create', { item: { category: 'Indian Note', title: 'Fresh' } }).itemId === 'INN-001';
  });
  t('Clear users/sharing/groups/logs: invited users removed, owner stays signed in', () => {
    C('data.clear', { parts: ['users', 'sharing', 'groups', 'logs'], confirm: 'DELETE', backupFirst: false });
    const c = C('data.clearPreview').counts;
    eq([c.users, c.sharing, c.groups], [0, 0, 0]);
    ok(g.ctx.dbAll_('Users').some((u) => u.role === 'owner'), 'owner row kept');
    ok(g.ctx.dbAll_('AccessLog').some((l) => l.action === 'data.clear'), 'the clear itself is logged');
    return E('items.list') === 'OK';
  });
}

/* ======================================================================= */
group('Web app shell');
t('doGet serves the SPA, refuses framing, includes CSS/JS', () => {
  const out = ctx.doGet({ parameter: {} }); const html = out.getContent();
  return out.xfo === 'DEFAULT' && html.indexOf('window.APP_CONFIGURED = true') !== -1 && html.indexOf('apiCall') !== -1 && html.indexOf('<?') === -1;
});
t('Client and Mobile never use innerHTML (XSS-safe rendering)', () => ['Client.html', 'Mobile.html'].every((f) =>
  !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(fs.readFileSync(path.join(__dirname, '..', 'apps-script', f), 'utf8'))));
t('v1.2: page carries the version and loads the phone layout before Client', () => {
  const html = ctx.doGet({ parameter: {} }).getContent();
  return html.indexOf('data-version="' + ctx.APP.VERSION + '"') !== -1 && html.indexOf('window.PI_MOBILE') !== -1 &&
    html.indexOf('window.PI_MOBILE') < html.indexOf('var CORE');
});
t('v1.2: items list returns a thumbnail file for items with a photo', () => {
  const tok = otpLogin(OWNER);
  const list = okCall(tok, 'items.list');
  const withImg = list.filter((i) => i.imageCount > 0);
  ok(withImg.length > 0, 'fixture has an item with a photo');
  return withImg.every((i) => okCall(tok, 'items.get', { itemId: i.itemId }).files.some((f) => f.kind === 'image' && f.fileId === i.thumbFileId)) &&
    list.filter((i) => !i.imageCount).every((i) => !i.thumbFileId);
});
t('Only intended functions are public (all helpers end in "_")', () => {
  const src = fs.readdirSync(path.join(__dirname, '..', 'apps-script')).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(__dirname, '..', 'apps-script', f), 'utf8')).join('\n');
  const pub = [...src.matchAll(/^function ([A-Za-z0-9]+)\s*\(/gm)].map((m) => m[1]).sort();
  eq(pub, ['apiCall', 'doGet', 'runSelfTest', 'scheduledBackup', 'setupApp', 'showStatus', 'signOutEveryone']);
  return true;
});
t('Every public non-API function checks the owner via Google identity', () => {
  state.activeUser = '';
  return ['runSelfTest', 'showStatus', 'signOutEveryone', 'setupApp'].every((fn) => { try { ctx[fn](); return false; } catch (e) { return e.appCode === 'FORBIDDEN'; } });
});
t('Unexpected server errors do not leak internals', () => {
  const r = call(ownerToken, 'items.get', { itemId: null });
  return !r.ok && r.error.message.indexOf('at ') === -1;
});

/* ======================================================================= */
group('Live self-test (runSelfTest) also passes against the mock');
t('runSelfTest() all checks pass', () => {
  state.activeUser = OWNER; const r = ctx.runSelfTest();
  r.results.filter((x) => !x.pass).forEach((x) => console.log('      ' + x.test + ' ' + (x.error || '')));
  return r.passed === r.total && r.total >= 20;
});

console.log('\n' + (failed ? '✗' : '✓') + ' ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
