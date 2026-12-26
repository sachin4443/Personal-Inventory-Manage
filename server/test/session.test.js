'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register, lastCode } = require('./helpers');
const db = require('../src/db');

let srv;
test.before(async () => { srv = await startServer(); await register(srv, new Client2(srv.base), 'admin@example.com', 'Admin', 'Shop'); });
test.after(async () => { await srv.stop(); });

async function signUp(email, remember) {
  const res = await fetch(srv.base + '/api/auth/customer/register', {
    method: 'POST',
    headers: { 'X-SH': '1', 'Content-Type': 'application/json', ...(remember ? { 'X-Remember': '1' } : {}) },
    body: JSON.stringify({ email, name: 'Buyer', phone: '9876500000', pin: '482613' })
  });
  assert.equal(res.status, 200);
  const all = res.headers.getSetCookie();
  const sc = all.find((x) => x.startsWith('sh_session=')); // the session cookie (the trusted-device cookie sh_td always lasts)
  const c = new Client2(srv.base); c.cookie = /sh_session=[^;]*/.exec(sc)[0];
  const td = all.find((x) => x.startsWith('sh_td=')); if (td) c.td = /sh_td=[^;]*/.exec(td)[0];
  return { sc, c };
}

test('without "Keep me signed in": session cookie, ends after time without use', async () => {
  const { sc, c } = await signUp('a@example.com', false);
  assert.doesNotMatch(sc, /Max-Age/i, 'browser drops it when closed');
  assert.ok((await c.get('/api/auth/me')).data.user, 'signed in');
  // 40 minutes without use (default limit 30)
  await db.q("UPDATE sessions SET last_seen_at = now() - interval '40 minutes' WHERE remember = false");
  assert.equal((await c.get('/api/auth/me')).data.user, null, 'signed out');
});

test('with "Keep me signed in": lasting cookie, survives a long pause', async () => {
  const { sc, c } = await signUp('b@example.com', true);
  assert.match(sc, /Max-Age=\d+/);
  await db.q("UPDATE sessions SET last_seen_at = now() - interval '3 days' WHERE remember = true AND user_id = (SELECT id FROM users WHERE email = 'b@example.com')");
  assert.ok((await c.get('/api/auth/me')).data.user, 'signed in');
});

test('the admin can change the time limit', async () => {
  const { c } = await signUp('c@example.com', false);
  await db.q("UPDATE sessions SET last_seen_at = now() - interval '40 minutes' WHERE user_id = (SELECT id FROM users WHERE email = 'c@example.com')");
  const settings = require('../src/services/settings');
  await settings.set('auth', { idleMinutes: 120 });
  assert.ok((await c.get('/api/auth/me')).data.user, 'signed in');
});

test('username: set in profile, then sign in with it (PIN and email code)', async () => {
  const { c } = await signUp('d@example.com', false);
  assert.equal((await c.post('/api/auth/me', { username: 'bad name' })).status, 400);
  assert.equal((await c.post('/api/auth/me', { username: '12345' })).status, 400);
  const m = await c.post('/api/auth/me', { username: 'Collector_369' });
  assert.equal(m.data.user.username, 'Collector_369');
  const other = (await signUp('e@example.com', false)).c;
  assert.equal((await other.post('/api/auth/me', { username: 'collector_369' })).status, 409, 'taken (any case)');

  assert.equal((await new Client2(srv.base).post('/api/auth/pin/login', { email: 'collector_369', pin: '482613' })).status, 403, 'PIN refused on a new device');
  const fresh = new Client2(srv.base); fresh.td = c.td; // the browser that made the account
  assert.equal((await fresh.post('/api/auth/pin/login', { email: 'collector_369', pin: '1111' })).status, 400, 'wrong PIN');
  const ok = await fresh.post('/api/auth/pin/login', { email: 'COLLECTOR_369', pin: '482613' });
  assert.equal(ok.data.user.email, 'd@example.com');
  assert.equal((await fresh.post('/api/auth/pin/login', { email: 'nobody_here', pin: '482613' })).status, 403); // same refusal as for a real account: no hint whether the username exists

  // email code with the username: sent to the account's email, shown masked
  const s = await new Client2(srv.base).post('/api/auth/otp/send', { email: 'collector_369', purpose: 'login' });
  assert.equal(s.data.to, ''); // a username never gets the account's email back (it would confirm the username exists)
  assert.equal(srv.mailer.outbox.at(-1).to, 'd@example.com');
  const code = /(\d{6})/.exec(srv.mailer.outbox.at(-1).text)[1];
  const v = await new Client2(srv.base).post('/api/auth/otp/verify', { email: 'collector_369', purpose: 'login', code });
  assert.equal(v.data.user.email, 'd@example.com');
});

test('profile photo: upload, shown only to signed-in users, remove', async () => {
  const { c } = await signUp('f@example.com', false);
  assert.equal((await c.put('/api/auth/me/avatar', { image: 'data:text/plain;base64,aGVsbG8=' })).status, 400);
  assert.equal((await c.put('/api/auth/me/avatar', { image: 'data:image/jpeg;base64,' + Buffer.from('not a photo at all').toString('base64') })).status, 400);
  // a real photo with a GPS-like tag in its EXIF: the saved copy is made again from the pixels, square, without metadata
  const jpeg = await require('sharp')({ create: { width: 900, height: 600, channels: 3, background: '#a63' } }).jpeg().withMetadata({ exif: { IFD0: { Copyright: 'gps-secret-28.6' } } }).toBuffer();
  assert.ok(jpeg.includes('gps-secret-28.6'));
  const m = await c.put('/api/auth/me/avatar', { image: 'data:image/jpeg;base64,' + jpeg.toString('base64') });
  assert.match(m.data.user.avatar_url, /^\/api\/auth\/avatar\/\d+\?v=1$/);
  const got = await c.get(m.data.user.avatar_url, { raw: true });
  assert.equal(got.status, 200);
  assert.equal(got.type, 'image/jpeg');
  assert.ok(!got.buf.includes('gps-secret-28.6'), 'no metadata kept');
  const meta = await require('sharp')(got.buf).metadata();
  assert.equal(meta.width, 512); assert.equal(meta.height, 512); assert.equal(meta.exif, undefined);
  // someone else (not in the same business, not the admin) cannot open it
  const other = (await signUp('f2@example.com', false)).c;
  assert.equal((await other.get(m.data.user.avatar_url, { raw: true })).status, 404);
  assert.equal((await new Client2(srv.base).get(m.data.user.avatar_url, { raw: true })).status, 401, 'needs a sign-in');
  const r = await c.del('/api/auth/me/avatar');
  assert.equal(r.data.user.avatar_url, null);
  assert.equal((await c.get(m.data.user.avatar_url, { raw: true })).status, 404);
});

test('6-digit PINs; an old short PIN asks for a new one; "Forgot PIN" via email code needs no old PIN', async () => {
  const { c } = await signUp('six@example.com', false);
  assert.equal((await c.get('/api/auth/me')).data.user.pin_upgrade, false);
  assert.equal((await c.post('/api/auth/pin', { pin: '4826', currentPin: '482613' })).status, 400, '4 digits refused');
  // an old 4-digit PIN (made before this change) still signs in, and the app is told to ask for a new one
  const { hashPin } = require('../src/lib/security');
  await db.q("UPDATE users SET pin_hash = $1, pin_len = NULL WHERE email = 'six@example.com'", [hashPin('4826')]);
  const old = new Client2(srv.base); old.td = c.td;
  assert.equal((await old.post('/api/auth/pin/login', { email: 'six@example.com', pin: '4826' })).ok, true);
  assert.equal((await old.get('/api/auth/me')).data.user.pin_upgrade, true);
  assert.equal((await old.post('/api/auth/pin', { pin: '593172' })).status, 400, 'signed in with the PIN: the old PIN is needed');
  assert.equal((await old.post('/api/auth/pin', { pin: '593172', currentPin: '4826' })).ok, true);
  assert.equal((await old.get('/api/auth/me')).data.user.pin_upgrade, false);
  // forgot PIN: email code, then a new PIN without the old one
  const f = new Client2(srv.base);
  await f.post('/api/auth/otp/send', { email: 'six@example.com', purpose: 'login' });
  assert.equal((await f.post('/api/auth/otp/verify', { email: 'six@example.com', purpose: 'login', code: lastCode(srv.mailer, 'six@example.com') })).ok, true);
  assert.equal((await f.post('/api/auth/pin', { pin: '718293' })).ok, true);
  const again = new Client2(srv.base); again.td = f.td; // the email code made this browser trusted
  assert.equal((await again.post('/api/auth/pin/login', { email: 'six@example.com', pin: '718293' })).ok, true);
});

test('link previews: every page has the site name, tagline and logo, never the old "Inventory…" text', async () => {
  for (const p of ['/login', '/', '/partner']) {
    const html = await (await fetch(srv.base + p)).text();
    assert.doesNotMatch(html, /Inventory, purchases/);
    assert.match(html, /property="og:image" content="[^"]+\/og\/site\.jpg\?v=/); // the 1200×630 cover (logo + products)
    assert.equal((html.match(/name="description"/g) || []).length, 1, p + ': one description');
  }
});
