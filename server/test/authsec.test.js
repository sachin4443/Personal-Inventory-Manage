'use strict';
/* Sign-in security on the test database (never the live site): email codes (5 minutes, single use, 5 tries, daily
   cap, never in an answer or a log), rate limits and growing lockouts, the PIN only on a trusted device, the second
   step for admins and sellers, sessions ended on sign-out and on PIN / passkey changes, sign-up checks, upload
   metadata, security.txt. */
const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { startServer, Client2, register, lastCode } = require('./helpers');

let srv; let admin;
const mw = () => require('../src/middleware');
const fresh = () => { mw().resetLimits(); require('../src/services/authguard').reset(); };
const unwait = (email) => srv.db.q(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE email = $1`, [email]); // past the 60 s resend wait

test.before(async () => {
  srv = await startServer({ strictAuth: true });
  admin = new Client2(srv.base);
  await register(srv, admin, 'boss@example.com', 'Boss', 'Boss Coins');
});
test.after(() => srv.stop());
test.beforeEach(fresh);

test('email codes: 5 minutes, single use, 5 wrong tries end the code, a new code ends the old one, never in an answer or a log', async () => {
  const logs = [];
  const keep = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(keep)) console[k] = (...a) => { logs.push(a.join(' ')); keep[k](...a); };
  let s;
  try { s = await new Client2(srv.base).post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' }); } finally { Object.assign(console, keep); }
  assert.equal(s.data.minutes, 5);
  const code = lastCode(srv.mailer, 'boss@example.com');
  assert.ok(!JSON.stringify(s).includes(code), 'not in the answer');
  assert.ok(!logs.some((l) => l.includes(code)), 'not in the server log');
  const row = await srv.db.one(`SELECT code_hash, extract(epoch FROM expires_at - created_at)::int AS secs FROM otp_codes WHERE email = 'boss@example.com' ORDER BY id DESC LIMIT 1`);
  assert.ok(row.secs >= 295 && row.secs <= 305, 'about 5 minutes');
  assert.ok(!row.code_hash.includes(code), 'stored hashed');

  // single use
  const c1 = new Client2(srv.base);
  assert.equal((await c1.post('/api/auth/otp/verify', { email: 'boss@example.com', purpose: 'login', code })).ok, true);
  assert.equal((await new Client2(srv.base).post('/api/auth/otp/verify', { email: 'boss@example.com', purpose: 'login', code })).status, 400, 'used once only');

  // 5 wrong tries end the code, even the right code after that
  await unwait('boss@example.com');
  await new Client2(srv.base).post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' });
  const good = lastCode(srv.mailer, 'boss@example.com');
  const wrong = good === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await new Client2(srv.base).post('/api/auth/otp/verify', { email: 'boss@example.com', purpose: 'login', code: wrong })).status, 400);
  assert.equal((await new Client2(srv.base).post('/api/auth/otp/verify', { email: 'boss@example.com', purpose: 'login', code: good })).status, 400, 'code ended after 5 wrong tries');

  // a new code ends the old one
  await unwait('boss@example.com');
  await new Client2(srv.base).post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' });
  const first = lastCode(srv.mailer, 'boss@example.com');
  await unwait('boss@example.com');
  await new Client2(srv.base).post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' });
  const second = lastCode(srv.mailer, 'boss@example.com');
  if (first !== second) assert.equal((await new Client2(srv.base).post('/api/auth/otp/verify', { email: 'boss@example.com', purpose: 'login', code: first })).status, 400, 'old code ended');
  assert.equal((await new Client2(srv.base).post('/api/auth/otp/verify', { email: 'boss@example.com', purpose: 'login', code: second })).ok, true);
  // an expired code is refused
  await unwait('boss@example.com');
  await new Client2(srv.base).post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' });
  await srv.db.q(`UPDATE otp_codes SET expires_at = now() - interval '1 second' WHERE email = 'boss@example.com' AND consumed_at IS NULL`);
  assert.equal((await new Client2(srv.base).post('/api/auth/otp/verify', { email: 'boss@example.com', purpose: 'login', code: lastCode(srv.mailer, 'boss@example.com') })).status, 400, 'expired');
});

test('resend wait, daily cap and rate limits per email and per network', async () => {
  await unwait('boss@example.com');
  const c = new Client2(srv.base);
  assert.equal((await c.post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' })).ok, true);
  assert.equal((await c.post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' })).status, 429, '60 s wait');
  // 10 codes a day for one email
  await srv.db.q(`INSERT INTO otp_codes(email, purpose, code_hash, payload, expires_at, created_at)
    SELECT 'boss@example.com', 'login', 'x', '{}', now(), now() - interval '2 hours' FROM generate_series(1, 10)`);
  await unwait('boss@example.com');
  fresh();
  const cap = await c.post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' });
  assert.equal(cap.status, 429); assert.match(cap.error.message, /today/);
  await srv.db.q(`DELETE FROM otp_codes WHERE code_hash = 'x'`);
  // wrong codes for one email from many networks: limited per email
  fresh();
  await unwait('boss@example.com');
  await c.post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' });
  let last;
  for (let i = 0; i < 16; i++) last = await new Client2(srv.base).post('/api/auth/otp/verify', { email: 'boss@example.com', purpose: 'login', code: String(100000 + i) });
  assert.equal(last.status, 429, 'per-email limit on code checks');
  // many wrong codes from one network: limited per network, and the admins are told
  fresh();
  await srv.db.q(`DELETE FROM notifications`);
  const statuses = [];
  for (let i = 0; i < 32; i++) statuses.push((await c.post('/api/auth/otp/verify', { email: `nobody${i}@example.com`, purpose: 'login', code: '123456' })).status);
  assert.ok(statuses.includes(429), 'per-network limit');
  // passkey and PIN endpoints are limited per network too
  fresh();
  let wa;
  for (let i = 0; i < 31; i++) wa = await c.post('/api/auth/webauthn/login/options', {});
  assert.equal(wa.status, 429);
});

test('failed sign-ins from one network alert the site admins', async () => {
  await srv.db.q(`DELETE FROM notifications`);
  const g = require('../src/services/authguard');
  const req = { ip: '203.0.113.9' };
  for (let i = 0; i < 20; i++) g.fail(req, 'PIN');
  await new Promise((r) => setTimeout(r, 100));
  const n = await srv.db.many(`SELECT n.title, n.body FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email = 'boss@example.com'`);
  assert.equal(n.length, 1); assert.match(n[0].body, /203\.0\.113\.9/);
  for (let i = 0; i < 25; i++) g.fail(req, 'PIN');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await srv.db.many(`SELECT 1 FROM notifications`)).length, 1, 'at most one alert an hour for the same reason');
});

test('PIN: only on a trusted device, hashed with scrypt, lockouts grow 15 → 30 → 60 minutes', async () => {
  const cust = new Client2(srv.base);
  await cust.post('/api/auth/customer/register', { email: 'pin@example.com', name: 'Pinky', phone: '9876500301', pin: '482613' });
  assert.equal((await cust.post('/api/auth/otp/verify', { email: 'pin@example.com', purpose: 'register', code: lastCode(srv.mailer, 'pin@example.com') })).ok, true);
  const u = await srv.db.one(`SELECT pin_hash FROM users WHERE email = 'pin@example.com'`);
  assert.match(u.pin_hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/, 'per-user salt, scrypt hash');
  assert.ok(cust.td, 'the device that confirmed the email is trusted');
  // a new device: never a sign-in with the PIN, and it learns nothing
  const stranger = new Client2(srv.base);
  assert.equal((await stranger.post('/api/auth/pin/login', { email: 'pin@example.com', pin: '482613' })).status, 403);
  assert.equal((await stranger.post('/api/auth/pin/available', { email: 'pin@example.com' })).data.pin, false);
  // another account's trusted cookie does not unlock this one
  const other = new Client2(srv.base); other.td = admin.td;
  assert.equal((await other.post('/api/auth/pin/login', { email: 'pin@example.com', pin: '482613' })).status, 403);
  // the trusted device
  const dev = new Client2(srv.base); dev.td = cust.td;
  assert.equal((await dev.post('/api/auth/pin/available', { email: 'pin@example.com' })).data.pin, true);
  assert.equal((await dev.post('/api/auth/pin/login', { email: 'pin@example.com', pin: '482613' })).ok, true);
  const lockFor = async () => Math.round((await srv.db.one(`SELECT extract(epoch FROM pin_locked_until - now()) / 60 AS m FROM users WHERE email = 'pin@example.com'`)).m);
  for (const want of [15, 30, 60]) {
    fresh();
    for (let i = 0; i < 4; i++) assert.equal((await dev.post('/api/auth/pin/login', { email: 'pin@example.com', pin: '999999' })).status, 400);
    const fifth = await dev.post('/api/auth/pin/login', { email: 'pin@example.com', pin: '999999' });
    assert.match(fifth.error.message, /locked/);
    assert.equal(await lockFor(), want, `lock ${want} min`);
    assert.equal((await dev.post('/api/auth/pin/login', { email: 'pin@example.com', pin: '482613' })).status, 429, 'locked: even the right PIN');
    await srv.db.q(`UPDATE users SET pin_locked_until = now() - interval '1 second' WHERE email = 'pin@example.com'`);
  }
  fresh();
  assert.equal((await dev.post('/api/auth/pin/login', { email: 'pin@example.com', pin: '482613' })).ok, true);
  assert.equal((await srv.db.one(`SELECT pin_lock_level FROM users WHERE email = 'pin@example.com'`)).pin_lock_level, 0, 'a right PIN resets the lockout');
  // per-account limit: many wrong PINs over time from rotating devices are slowed down too
  fresh();
  let r;
  for (let i = 0; i < 11; i++) {
    await srv.db.q(`UPDATE users SET pin_failed = 0, pin_locked_until = NULL WHERE email = 'pin@example.com'`);
    r = await dev.post('/api/auth/pin/login', { email: 'pin@example.com', pin: '999999' });
  }
  assert.equal(r.status, 429, 'at most 10 PIN tries per account in 15 minutes');
});

test('admins and sellers: email code + second step (PIN); the business stays closed until it is done', async () => {
  fresh();
  assert.equal((await admin.post('/api/auth/pin', { pin: '715391' })).ok, true);
  const mfa = (await admin.get('/api/auth/me')).data.mfa;
  assert.equal(mfa.required, true); assert.equal(mfa.setup, false);
  await unwait('boss@example.com');
  const c = new Client2(srv.base);
  await c.post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' });
  const v = await c.post('/api/auth/otp/verify', { email: 'boss@example.com', purpose: 'login', code: lastCode(srv.mailer, 'boss@example.com') });
  assert.equal(v.data.mfa.pending, true);
  assert.equal(c.td, '', 'no trusted device before the second step');
  for (const u of ['/api/items', '/api/admin/users', '/api/business', '/api/auth/sessions']) assert.equal((await c.get(u)).status, 401, u + ' closed while waiting');
  assert.equal((await c.get('/api/auth/me')).data.mfa.pending, true, '/me says a second step is waiting');
  assert.equal((await c.post('/api/auth/mfa/pin', { pin: '111111' })).status, 400, 'wrong PIN');
  const before = c.cookie;
  const done = await c.post('/api/auth/mfa/pin', { pin: '715391' });
  assert.equal(done.ok, true); assert.equal(done.data.mfa.pending, false);
  assert.notEqual(c.cookie, before, 'a new session token after the second step');
  assert.ok(c.td, 'now trusted');
  assert.equal((await c.get('/api/items')).status, 200);
  const old = new Client2(srv.base); old.cookie = before;
  assert.equal((await old.get('/api/auth/me')).data.user, null, 'the token from before the second step no longer works');
  // a customer signing in with an email code needs no second step
  const cust = new Client2(srv.base);
  await cust.post('/api/auth/otp/send', { email: 'pin@example.com', purpose: 'login' });
  const cv = await cust.post('/api/auth/otp/verify', { email: 'pin@example.com', purpose: 'login', code: lastCode(srv.mailer, 'pin@example.com') });
  assert.equal(cv.data.mfa.pending, false);
  // the admin can switch the rule off
  await require('../src/services/settings').set('auth', { adminMfa: false });
  await unwait('boss@example.com');
  const d = new Client2(srv.base);
  await d.post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' });
  assert.equal((await d.post('/api/auth/otp/verify', { email: 'boss@example.com', purpose: 'login', code: lastCode(srv.mailer, 'boss@example.com') })).data.mfa.pending, false);
  await require('../src/services/settings').set('auth', { adminMfa: true });
});

test('sessions: HttpOnly + SameSite cookies, ended server-side on sign-out, on PIN change and by "sign out other devices"', async () => {
  fresh();
  const res = await fetch(srv.base + '/api/auth/customer/register', { method: 'POST', headers: { 'X-SH': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'sess@example.com', name: 'Sess', phone: '9876500401' }) });
  assert.equal((await res.json()).data.verify, true);
  const a = new Client2(srv.base);
  const vr = await fetch(srv.base + '/api/auth/otp/verify', { method: 'POST', headers: { 'X-SH': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'sess@example.com', purpose: 'register', code: lastCode(srv.mailer, 'sess@example.com') }) });
  const cookies = vr.headers.getSetCookie();
  const s = cookies.find((x) => x.startsWith('sh_session='));
  const t = cookies.find((x) => x.startsWith('sh_td='));
  assert.match(s, /HttpOnly/); assert.match(s, /SameSite=Lax/); assert.match(s, /Path=\//);
  assert.match(t, /HttpOnly/); assert.match(t, /SameSite=Strict/); assert.match(t, /Path=\/api\/auth/, 'the device cookie goes only to sign-in addresses');
  a.cookie = /sh_session=[^;]*/.exec(s)[0]; a.td = /sh_td=[^;]*/.exec(t)[0];
  await a.post('/api/auth/pin', { pin: '284619' });
  // a second device (its own trusted cookie after its own email-code sign-in)
  const b = new Client2(srv.base);
  await unwait('sess@example.com');
  await b.post('/api/auth/otp/send', { email: 'sess@example.com', purpose: 'login' });
  assert.equal((await b.post('/api/auth/otp/verify', { email: 'sess@example.com', purpose: 'login', code: lastCode(srv.mailer, 'sess@example.com') })).ok, true);
  assert.ok(b.td && b.td !== a.td);
  await b.post('/api/auth/logout');
  assert.equal((await b.post('/api/auth/pin/login', { email: 'sess@example.com', pin: '284619' })).ok, true);
  // changing the PIN on device a signs device b out
  assert.equal((await a.post('/api/auth/pin', { pin: '846291', currentPin: '284619' })).ok, true);
  assert.equal((await b.get('/api/auth/me')).data.user, null, 'other session ended');
  assert.ok((await a.get('/api/auth/me')).data.user, 'this one kept (with a new token)');
  // sign out other devices
  assert.equal((await b.post('/api/auth/pin/login', { email: 'sess@example.com', pin: '846291' })).ok, true);
  assert.equal((await a.post('/api/auth/logout-all')).ok, true);
  assert.equal((await b.get('/api/auth/me')).data.user, null);
  assert.equal((await b.post('/api/auth/pin/login', { email: 'sess@example.com', pin: '846291' })).status, 403, 'b is no longer a trusted device');
  // sign-out ends the session on the server: the old cookie is useless
  const stolen = a.cookie;
  await a.post('/api/auth/logout');
  const thief = new Client2(srv.base); thief.cookie = stolen;
  assert.equal((await thief.get('/api/auth/me')).data.user, null);
  // cross-site form posts are still refused
  assert.equal((await new Client2(srv.base).post('/api/auth/otp/send', { email: 'boss@example.com', purpose: 'login' }, { noCsrf: true })).status, 403);
});

test('sign-up: email confirmed before the account exists, throw-away inboxes and bots refused', async () => {
  fresh();
  const c = new Client2(srv.base);
  const r = await c.post('/api/auth/customer/register', { email: 'newbie@example.com', name: 'Newbie', phone: '9876500501', pin: '593174', address: '' });
  assert.equal(r.data.verify, true);
  assert.equal(await srv.db.one(`SELECT 1 FROM users WHERE email = 'newbie@example.com'`), null, 'no account before the code');
  assert.equal((await c.get('/api/auth/me')).data.user, null, 'not signed in');
  const v = await c.post('/api/auth/otp/verify', { email: 'newbie@example.com', purpose: 'register', code: lastCode(srv.mailer, 'newbie@example.com') });
  assert.equal(v.ok, true); assert.equal(v.data.user.account_type, 'customer'); assert.equal(v.data.user.has_pin, true);
  assert.ok((await srv.db.one(`SELECT email_verified_at FROM users WHERE email = 'newbie@example.com'`)).email_verified_at);
  assert.equal((await new Client2(srv.base).post('/api/auth/customer/register', { email: 'x@mailinator.com', name: 'X', phone: '9876500502' })).status, 400, 'throw-away inbox');
  assert.equal((await new Client2(srv.base).post('/api/auth/otp/send', { email: 'y@yopmail.com', purpose: 'register', name: 'Y', accountType: 'customer' })).status, 400);
  assert.equal((await new Client2(srv.base).post('/api/auth/customer/register', { email: 'bot@example.com', name: 'Bot', phone: '9876500503', website: 'http://spam' })).status, 400, 'honeypot');
  assert.equal(await srv.db.one(`SELECT 1 FROM users WHERE email IN ('x@mailinator.com', 'bot@example.com')`), null);
  // sign-ups from one network are throttled
  fresh();
  let last;
  for (let i = 0; i < 11; i++) last = await new Client2(srv.base).post('/api/auth/customer/register', { email: `flood${i}@example.com`, name: 'F', phone: '9876500510' });
  assert.equal(last.status, 429);
});

test('uploads: metadata (GPS / EXIF) removed without re-encoding, the image data unchanged; non-images refused', async () => {
  fresh();
  const item = (await admin.post('/api/items', { name: 'Meta note', salePrice: 100, openingStock: 1 })).data;
  const shot = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#4a7' } }).jpeg({ quality: 92 })
    .withMetadata({ orientation: 6, exif: { IFD0: { Copyright: 'GPS 28.61N 77.20E secret' } } }).toBuffer();
  const fd = new FormData();
  fd.append('file', new Blob([shot]), 'note.jpg'); fd.append('original', new Blob([shot]), 'camera.jpg');
  fd.append('ownerType', 'item'); fd.append('ownerId', String(item.id)); fd.append('kind', 'photo');
  const up = await admin.post('/api/files', fd);
  assert.equal(up.ok, true, JSON.stringify(up));
  for (const id of [up.data.id, up.data.original_id]) {
    const got = await admin.get(`/api/files/${id}`, { raw: true });
    assert.equal(got.status, 200);
    assert.ok(!got.buf.includes('secret'), 'no hidden metadata');
    assert.equal((await sharp(got.buf).metadata()).orientation, 6, 'orientation kept so the photo is not sideways');
    assert.ok((await sharp(got.buf).raw().toBuffer()).equals(await sharp(shot).raw().toBuffer()), 'pixels exactly the same');
  }
  const svg = new FormData();
  svg.append('file', new Blob([Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')]), 'x.svg');
  svg.append('ownerType', 'item'); svg.append('ownerId', String(item.id)); svg.append('kind', 'photo');
  assert.equal((await admin.post('/api/files', svg)).status, 400, 'SVG refused');
  const html = new FormData();
  html.append('file', new Blob([Buffer.from('<html><script>alert(1)</script></html>')]), 'x.jpg');
  html.append('ownerType', 'item'); html.append('ownerId', String(item.id)); html.append('kind', 'photo');
  assert.equal((await admin.post('/api/files', html)).status, 400, 'a renamed non-image is refused');
  const served = await admin.get(`/api/files/${up.data.id}`, { raw: true });
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
});

test('security.txt, health without version details, admin settings never return the Turnstile secret', async () => {
  const st = await fetch(srv.base + '/.well-known/security.txt');
  assert.equal(st.status, 200);
  const body = await st.text();
  assert.match(body, /^Contact: /m); assert.match(body, /^Expires: \d{4}-\d\d-\d\dT/m);
  assert.ok(new Date(/Expires: (.+)/.exec(body)[1]) > new Date(), 'not expired');
  const hl = await (await fetch(srv.base + '/api/health')).json();
  assert.equal(hl.data.status, 'ok'); assert.equal(hl.data.version, undefined);
  const saved = await admin.put('/api/admin/auth', { turnstileSiteKey: '0x4AAAAAAAtestSiteKey', turnstileSecret: '0x4AAAAAAAtestSecretKey123' });
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.equal(saved.data.turnstileSecretEnc, undefined); assert.equal(saved.data.hasTurnstileSecret, true);
  assert.ok(!JSON.stringify(await admin.get('/api/admin/settings')).includes('testSecretKey'));
  const pub = await (await fetch(srv.base + '/api/settings/public')).json();
  assert.equal(pub.data.auth.turnstile, '0x4AAAAAAAtestSiteKey');
  const page = await fetch(srv.base + '/login');
  assert.match(page.headers.get('content-security-policy'), /script-src[^;]*challenges\.cloudflare\.com/, 'Turnstile allowed only once keys are saved');
  // sign-up now needs the check (Cloudflare is not reached from tests: no token, refused before any network call)
  assert.equal((await new Client2(srv.base).post('/api/auth/customer/register', { email: 'ts@example.com', name: 'T', phone: '9876500601' })).status, 403);
  assert.equal((await admin.put('/api/admin/auth', { turnstileSiteKey: '', clearTurnstile: true })).ok, true);
  assert.doesNotMatch((await fetch(srv.base + '/login')).headers.get('content-security-policy'), /cloudflare/);
});

test('sign-in never tells a stranger whether an email or username has an account', async () => {
  await admin.post('/api/auth/me', { username: 'boss_369' });
  await srv.db.q(`DELETE FROM otp_codes WHERE email = 'boss@example.com'`); // earlier tests used up today's 10 codes (test database)
  const out = srv.mailer.outbox;
  const ask = async (who) => {
    fresh(); await srv.db.q(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes'`); // past the resend wait
    const before = out.length;
    const s = await new Client2(srv.base).post('/api/auth/otp/send', { email: who, purpose: 'login' });
    return { status: s.status, keys: Object.keys(s.data || {}).sort().join(), minutes: s.data && s.data.minutes, to: s.data && s.data.to, mailed: out.length - before, msg: s.error && s.error.message };
  };
  // email: same answer, only the real account gets mail
  const real = await ask('boss@example.com'); const none = await ask('nobody-here@example.com');
  assert.deepEqual({ ...none, mailed: 0, to: 'x' }, { ...real, mailed: 0, to: 'x' }, 'same answer for a real and an unknown email');
  assert.equal(real.mailed, 1); assert.equal(none.mailed, 0, 'no mail to an unknown address');
  // username: same answer, and never the account's (masked) email back
  const realU = await ask('boss_369'); const noneU = await ask('nobody_369');
  assert.deepEqual({ ...noneU, mailed: 0 }, { ...realU, mailed: 0 }, 'same answer for a real and an unknown username');
  assert.equal(realU.to, '', 'a username does not get the email back');
  // wrong codes: the same messages, tries counted the same way
  const wrong = async (who) => { const r = []; for (let i = 0; i < 2; i++) { fresh(); const v = await new Client2(srv.base).post('/api/auth/otp/verify', { email: who, purpose: 'login', code: '000000' }); r.push([v.status, v.error && v.error.message]); } return r; };
  // the stored code is random, so 000000 is (almost surely) wrong for both
  assert.deepEqual(await wrong('nobody-here@example.com'), await wrong('boss@example.com'), 'same wrong-code answers');
  // PIN on a new device: the same refusal
  fresh();
  const p1 = await new Client2(srv.base).post('/api/auth/pin/login', { email: 'boss@example.com', pin: '715391' });
  const p2 = await new Client2(srv.base).post('/api/auth/pin/login', { email: 'nobody-here@example.com', pin: '715391' });
  assert.deepEqual([p2.status, p2.error.message], [p1.status, p1.error.message], 'same PIN refusal');
  // passkey: the options never list an account's passkeys
  fresh();
  const w1 = await new Client2(srv.base).post('/api/auth/webauthn/login/options', { email: 'boss@example.com' });
  const w2 = await new Client2(srv.base).post('/api/auth/webauthn/login/options', { email: 'nobody-here@example.com' });
  assert.equal(w1.status, 200); assert.equal(w2.status, 200);
  assert.deepEqual(w1.data.options.allowCredentials || [], []); assert.deepEqual(w2.data.options.allowCredentials || [], []);
});
