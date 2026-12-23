'use strict';
/* Security headers a VAPT scan (OWASP ZAP) checks, on pages, files, API answers, errors and the HTTP→HTTPS redirect. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { startServer } = require('./helpers');

let srv;
test.before(async () => { srv = await startServer({ PUBLIC_URL: 'https://369numis.example' }); });
test.after(async () => { await srv.stop(); });

const H = (r, k) => r.headers.get(k);
function common(r, where) {
  const csp = H(r, 'content-security-policy') || '';
  assert.match(csp, /default-src 'self'/, where + ': CSP');
  assert.match(csp, /frame-ancestors 'self'/, where + ': frame-ancestors');
  assert.doesNotMatch(csp, /'unsafe-inline'|'unsafe-eval'|\*/, where + ': no unsafe-inline / wildcard');
  assert.equal(H(r, 'x-frame-options'), 'SAMEORIGIN', where + ': X-Frame-Options');
  assert.equal(H(r, 'x-content-type-options'), 'nosniff', where + ': nosniff');
  assert.match(H(r, 'strict-transport-security') || '', /max-age=31536000/, where + ': HSTS');
  assert.equal(H(r, 'x-powered-by'), null, where + ': no X-Powered-By');
  assert.equal(H(r, 'server'), null, where + ': no Server header');
}

test('security headers everywhere, SRI on scripts and styles, HTTP goes to HTTPS with the same headers', async () => {
  const https = { 'X-Forwarded-Proto': 'https' };
  for (const u of ['/', '/login', '/help', '/contact', '/api/settings/public', '/api/nope', '/brand/icon-192.png', '/manifest.webmanifest', '/theme-boot.js']) {
    const r = await fetch(srv.base + u, { headers: https, redirect: 'manual' });
    common(r, u);
  }
  // Subresource Integrity: every script and stylesheet of the page carries a correct sha384 hash
  const html = await (await fetch(srv.base + '/', { headers: https })).text();
  const tags = [...html.matchAll(/<(script|link)\b[^>]*(?:src|href)="(\/[^"]+\.(?:js|css))"[^>]*>/g)];
  assert.ok(tags.length >= 3, 'script / style tags found');
  for (const [tag, , url] of tags) {
    const m = /integrity="(sha384-[^"]+)"/.exec(tag);
    assert.ok(m, 'integrity on ' + url);
    const body = fs.readFileSync(path.join(__dirname, '..', 'public', url));
    assert.equal(m[1], 'sha384-' + crypto.createHash('sha384').update(body).digest('base64'), 'hash of ' + url);
  }
  // plain HTTP (IIS marks it X-Forwarded-Proto: http): permanent redirect to https, with the headers
  const r = await fetch(srv.base + '/shop/x?y=1', { headers: { 'X-Forwarded-Proto': 'http' }, redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(H(r, 'location'), 'https://369numis.example/shop/x?y=1');
  common(r, 'redirect');
  // the Windows installer: IIS keeps its own headers out, and sends HTTP to the app (not its own redirect)
  const ps = fs.readFileSync(path.join(__dirname, '..', '..', 'deploy', 'windows', 'install.ps1'), 'utf8');
  assert.match(ps, /<remove name="X-Powered-By" \/>/);
  assert.match(ps, /removeServerHeader="true"/);
  assert.match(ps, /arrResponseHeader/);
  assert.doesNotMatch(ps, /<action type="Redirect"/);
});

test('contact form: message reaches the admin, checks the fields, stops floods and bots', async () => {
  const { Client2, register } = require('./helpers');
  const admin = new Client2(srv.base);
  await register(srv, admin, 'boss@example.com', 'Boss', 'Boss Coins');
  const guest = new Client2(srv.base);
  const bad = await guest.req('POST', '/api/contact', { name: 'A', email: 'nope', subject: 'x', message: 'hello there friend' });
  assert.equal(bad.status, 400);
  const ok = await guest.post('/api/contact', { name: 'Ravi', email: 'ravi@example.com', phone: '9876543210', subject: '1947 coin', message: 'Is the 1947 half rupee still available?' });
  assert.equal(ok.ok, true);
  const n = (await admin.get('/api/notifications')).data.list;
  assert.ok(n.some((x) => /1947 coin/.test(x.title) && /ravi@example.com/.test(x.body)), 'admin notified');
  assert.ok(srv.mailer.outbox.some((m) => /Contact form: 1947 coin/.test(m.subject)), 'admin emailed');
  const before = (await admin.get('/api/notifications')).data.list.length;
  await guest.post('/api/contact', { name: 'Bot', email: 'b@example.com', subject: 'Win', message: 'cheap stuff cheap stuff', website: 'http://spam' });
  assert.equal((await admin.get('/api/notifications')).data.list.length, before, 'bot (hidden field) ignored');
  let limited = false;
  for (let k = 0; k < 6; k++) { const r = await guest.req('POST', '/api/contact', { name: 'Ravi', email: 'ravi@example.com', subject: 'again ' + k, message: 'another question here' }); if (r.status === 429) limited = true; }
  assert.ok(limited, 'rate limited');
});

test('Android app: download page info and the APK download', async () => {
  const info = (await (await fetch(srv.base + '/api/app-info')).json()).data;
  assert.equal(info.available, true);
  assert.match(info.version, /^\d+\.\d+\.\d+$/);
  assert.ok(info.sizeMB > 1);
  assert.equal(info.url, '/download/android');
  const r = await fetch(srv.base + '/download/android', { headers: { 'X-Forwarded-Proto': 'https' } });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition') || '', new RegExp(`369numis-${info.version.replace(/\./g, '\\.')}\\.apk`));
  const buf = Buffer.from(await r.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString(), 'PK', 'an APK (zip) file');
  assert.equal((await fetch(srv.base + '/app', { headers: { 'X-Forwarded-Proto': 'https' } })).status, 200, 'the /app page');
});

test('integrity still matches when a file was changed on the server (Windows line endings): no white page', async () => {
  const pub = path.join(__dirname, '..', 'public');
  const f = path.join(pub, 'theme-boot.js');
  const orig = fs.readFileSync(f);
  try {
    fs.writeFileSync(f, orig.toString('utf8').replace(/\r?\n/g, '\r\n')); // what git on Windows does
    const html = await (await fetch(srv.base + '/', { headers: { 'X-Forwarded-Proto': 'https' } })).text();
    const tag = /<script src="\/theme-boot\.js"[^>]*>/.exec(html)[0];
    const want = 'sha384-' + crypto.createHash('sha384').update(fs.readFileSync(f)).digest('base64');
    assert.ok(tag.includes(`integrity="${want}"`), 'hash of the file as it is now');
  } finally { fs.writeFileSync(f, orig); }
});
