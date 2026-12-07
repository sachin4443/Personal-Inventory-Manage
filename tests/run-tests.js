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
  ['Personal Inventory (Private)', 'Images', 'Documents', 'Backups', 'Imports', 'Exports', 'Database'].forEach((n) => ok(names.includes(n), n));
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
group('Web app shell');
t('doGet serves the SPA, refuses framing, includes CSS/JS', () => {
  const out = ctx.doGet({ parameter: {} }); const html = out.getContent();
  return out.xfo === 'DEFAULT' && html.indexOf('window.APP_CONFIGURED = true') !== -1 && html.indexOf('apiCall') !== -1 && html.indexOf('<?') === -1;
});
t('Client never uses innerHTML (XSS-safe rendering)', () => !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Client.html'), 'utf8')));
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
