'use strict';
/* Google sign-in: server-side token check, linking by verified email, one-time tickets bound to the starting browser. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');
const { startServer, Client2, register } = require('./helpers');

const CLIENT_ID = '123456-abcdef.apps.googleusercontent.com';
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function sign(claims, key = privateKey, kid = 'k1') {
  const head = b64({ alg: 'RS256', kid, typ: 'JWT' }) + '.' + b64(claims);
  return head + '.' + crypto.sign('RSA-SHA256', Buffer.from(head), key).toString('base64url');
}

let srv; let fake; let next = null; const seen = [];
test.before(async () => {
  fake = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/certs') return res.end(JSON.stringify({ keys: [jwk] }));
      if (req.url === '/token') { seen.push(new URLSearchParams(body)); return res.end(JSON.stringify({ id_token: next() })); }
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const g = `http://127.0.0.1:${fake.address().port}`;
  srv = await startServer({ GOOGLE_AUTH_URL: 'https://accounts.example/auth', GOOGLE_TOKEN_URL: g + '/token', GOOGLE_CERTS_URL: g + '/certs' });
});
test.after(async () => { await srv.stop(); fake.close(); });

/** begin → callback → (ticket); claims(nonce) builds the ID token Google would return */
async function flow(claims, { app = false } = {}) {
  const b = await fetch(srv.base + '/api/auth/google/begin', { method: 'POST', headers: { 'X-SH': '1', 'content-type': 'application/json' }, body: JSON.stringify({ app }) });
  const bj = await b.json();
  if (!b.ok) return { begin: b.status, error: bj };
  const bind = /sh_gb=([^;]+)/.exec(b.headers.getSetCookie().join(';'))[1];
  const u = new URL(bj.data.url);
  next = () => (typeof claims === 'function' ? claims(u.searchParams.get('nonce')) : claims);
  const cb = await fetch(srv.base + '/api/auth/google/callback?code=c1&state=' + u.searchParams.get('state'), { redirect: 'manual' });
  return { url: u, bind, state: u.searchParams.get('state'), status: cb.status, location: cb.headers.get('location') || '', html: cb.status === 200 ? await cb.text() : '' };
}
async function exchange(ticket, bind) {
  const r = await fetch(srv.base + '/api/auth/google/ticket', { method: 'POST', headers: { 'X-SH': '1', 'content-type': 'application/json', ...(bind ? { cookie: 'sh_gb=' + bind } : {}) }, body: JSON.stringify({ ticket }) });
  const sc = r.headers.getSetCookie().join(';');
  return { status: r.status, body: await r.json(), cookie: (/sh_session=([^;]+)/.exec(sc) || [])[1] };
}
const now = () => Math.floor(Date.now() / 1000);
const good = (sub, email, extra = {}) => (nonce) => sign({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub, email, email_verified: true, name: 'Asha Verma', nonce, iat: now(), exp: now() + 600, ...extra });
const gt = (loc) => new URL(loc, 'http://x').searchParams.get('gt');
const gerr = (loc) => new URL(loc, 'http://x').searchParams.get('gerr');

test('Google sign-in: off by default, admin turns it on, secret never shown', async () => {
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Owner', 'Coins');
  assert.equal((await owner.get('/api/settings/public')).data.auth.google, false);
  assert.equal((await flow(good('x', 'x@example.com'))).begin, 403);
  assert.equal((await owner.put('/api/admin/auth', { google: true, googleClientId: 'not-a-client-id' })).status, 400);
  const s = await owner.put('/api/admin/auth', { google: true, googleClientId: CLIENT_ID, googleSecret: 'GOCSPX-test_secret-123' });
  assert.equal(s.status, 200, JSON.stringify(s));
  assert.equal(s.data.hasGoogleSecret, true);
  assert.ok(!JSON.stringify(s).includes('GOCSPX'));
  const a = await owner.get('/api/admin/settings');
  assert.ok(!JSON.stringify(a).includes('GOCSPX') && !JSON.stringify(a).includes('googleSecretEnc'));
  assert.equal((await new Client2(srv.base).get('/api/settings/public')).data.auth.google, true);
});

test('Google sign-in: PKCE + minimal scopes, new account, ticket single-use and bound to the browser', async () => {
  const f = await flow(good('sub-new', 'Asha@Example.com'));
  assert.equal(f.url.searchParams.get('scope'), 'openid email profile');
  assert.equal(f.url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(f.url.searchParams.get('client_id'), CLIENT_ID);
  assert.equal(f.url.searchParams.get('redirect_uri'), 'http://localhost/api/auth/google/callback');
  const sent = seen[seen.length - 1];
  assert.equal(sent.get('client_secret'), 'GOCSPX-test_secret-123'); // only server to Google
  assert.equal(crypto.createHash('sha256').update(sent.get('code_verifier')).digest('base64url'), f.url.searchParams.get('code_challenge'));
  assert.equal(f.status, 302);
  const t = gt(f.location);
  assert.ok(t);
  assert.equal((await exchange(t, 'wrong-cookie-value')).status, 401); // another browser cannot use it
  const f2 = await flow(good('sub-new', 'asha@example.com'));
  const t2 = gt(f2.location);
  const ok = await exchange(t2, f2.bind);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.data.user.email, 'asha@example.com');
  assert.equal((await exchange(t2, f2.bind)).status, 401); // single use
  const u = await srv.db.one('SELECT account_type, google_sub, email_verified_at, name FROM users WHERE email = $1', ['asha@example.com']);
  assert.equal(u.account_type, 'customer'); assert.equal(u.google_sub, 'sub-new'); assert.ok(u.email_verified_at); assert.equal(u.name, 'Asha Verma');
  const me = new Client2(srv.base); me.cookie = 'sh_session=' + ok.cookie;
  assert.equal((await me.get('/api/auth/me')).data.user.email, 'asha@example.com');
  const s = await srv.db.one(`SELECT method FROM sessions ORDER BY id DESC LIMIT 1`);
  assert.equal(s.method, 'google');
});

test('Google sign-in: links an existing account by verified email, never a duplicate', async () => {
  const before = (await srv.db.one('SELECT count(*)::int AS n FROM users')).n;
  const f = await flow(good('sub-owner', 'owner@example.com'));
  const r = await exchange(gt(f.location), f.bind);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.user.email, 'owner@example.com');
  assert.equal((await srv.db.one('SELECT count(*)::int AS n FROM users')).n, before);
  assert.equal((await srv.db.one('SELECT google_sub FROM users WHERE email = $1', ['owner@example.com'])).google_sub, 'sub-owner');
  // later sign-ins find the account by the Google id even if the Google email changed
  const f2 = await flow(good('sub-owner', 'renamed@gmail.com'));
  assert.equal((await exchange(gt(f2.location), f2.bind)).body.data.user.email, 'owner@example.com');
  // another Google account with the same email cannot take it over
  assert.equal(gerr((await flow(good('sub-intruder', 'owner@example.com'))).location), 'conflict');
});

test('Google sign-in: rejects unverified email, bad signature, wrong audience, wrong nonce, expired, reused state', async () => {
  assert.equal(gerr((await flow(good('s2', 'new2@example.com', { email_verified: false }))).location), 'unverified');
  assert.equal(gerr((await flow((n) => sign({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 's3', email: 'a3@example.com', email_verified: true, nonce: n, iat: now(), exp: now() + 600 }, other.privateKey))).location), 'failed');
  assert.equal(gerr((await flow(good('s4', 'a4@example.com', { aud: '999-zzz.apps.googleusercontent.com' }))).location), 'failed');
  assert.equal(gerr((await flow(good('s5', 'a5@example.com', { nonce: 'not-the-nonce' }))).location), 'failed');
  assert.equal(gerr((await flow(good('s6', 'a6@example.com', { exp: now() - 3600 }))).location), 'failed');
  assert.equal(gerr((await flow(good('s7', 'a7@example.com', { iss: 'https://evil.example' }))).location), 'failed');
  const f = await flow(good('s8', 'a8@example.com'));
  const again = await fetch(srv.base + '/api/auth/google/callback?code=c1&state=' + f.state, { redirect: 'manual' });
  assert.equal(gerr(again.headers.get('location')), 'state');
  assert.equal(gerr((await fetch(srv.base + '/api/auth/google/callback?error=access_denied&state=' + (await flow(good('s9', 'a9@example.com'))).state, { redirect: 'manual' })).headers.get('location')), 'state'); // state already used
  assert.equal((await srv.db.one(`SELECT count(*)::int AS n FROM users WHERE email LIKE 'a_@example.com' OR email = 'new2@example.com'`)).n, 2); // only a8 and a9 (both valid) made
});

test('Google sign-in: the app gets a return page with the app link; registration closed blocks new accounts', async () => {
  const f = await flow(good('sub-app', 'app@example.com'), { app: true });
  assert.equal(f.status, 200);
  const m = /intent:\/\/login\?gt=([A-Za-z0-9_-]+)#Intent;scheme=numis369;package=com\.personalinventory\.app;end/.exec(f.html);
  assert.ok(m, f.html);
  assert.equal((await exchange(m[1], f.bind)).status, 200);
  const owner = new Client2(srv.base);
  const o = await flow(good('sub-owner', 'owner@example.com'));
  owner.cookie = 'sh_session=' + (await exchange(gt(o.location), o.bind)).cookie;
  assert.equal((await owner.put('/api/admin/auth', { registrationOpen: false, google: true })).status, 200);
  assert.equal(gerr((await flow(good('sub-late', 'late@example.com'))).location), 'closed');
  assert.equal((await owner.put('/api/admin/auth', { registrationOpen: true, google: false })).status, 200);
  assert.equal((await flow(good('sub-x', 'x@example.com'))).begin, 403);
});
