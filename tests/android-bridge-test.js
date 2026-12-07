#!/usr/bin/env node
/**
 * Verifies the Android app's bridge (android/app/src/main/assets/bridge.js) against the
 * REAL, unmodified web app (Index/Styles/Client HTML + backend on gas-mock), in Chromium —
 * the same Blink engine Android System WebView uses.
 *
 * The page structure reproduces Apps Script's HtmlService exactly as observed on the live
 * deployment:
 *   top page (script.google.com, origin A)
 *     └ iframe#sandboxFrame  (cross-origin "…-script.googleusercontent.com", origin B, sandboxed)
 *         └ iframe#userHtmlFrame src="/blank" (origin B), then the app HTML is document.write()-n into it
 *
 * The bridge is injected at document start into origin-B frames only (what
 * WebViewCompat.addDocumentStartJavaScript does with the "https://*.googleusercontent.com" rule),
 * and a fake "PIAndroid" object routes messages to this script, which plays the native side
 * (token store, chunk re-assembly, back button, clipboard).
 *
 * Usage: node tests/android-bridge-test.js   (screenshots → tests/output/android-*.png)
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { createGas } = require('./gas-mock');

const OWNER = 'owner@example.com';
const ALICE = 'alice@example.com';
const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });
const BRIDGE = process.env.NO_BRIDGE ? 'window.__piBridgeInstalled=false;' : fs.readFileSync(path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'assets', 'bridge.js'), 'utf8');
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UQ1A.240205.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';
const SANDBOX = 'allow-downloads allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts allow-top-navigation-by-user-activation allow-storage-access-by-user-activation';

const { ctx, state } = createGas({ owner: OWNER });
state.activeUser = OWNER; ctx.setupApp(); state.activeUser = '';

// google.script.run / google.script.url shim (same as ui-test.js). getLocation reads the TOP page's
// query, which the harness forwards to the frames, as Apps Script does.
const SHIM = `<script>
window.google = { script: {
  run: (function make(ok, ko) {
    return new Proxy({}, { get: function (t, fn) {
      if (fn === 'withSuccessHandler') return function (f) { return make(f, ko); };
      if (fn === 'withFailureHandler') return function (f) { return make(ok, f); };
      return function () {
        var args = Array.prototype.slice.call(arguments);
        fetch('/rpc', { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) }).then(function (r) { return r.json(); })
          .then(function (j) { if (j.error) { ko && ko(new Error(j.error)); } else { ok && ok(j.result); } });
      };
    } });
  })(null, null),
  url: { getLocation: function (cb) { var p = {}; new URLSearchParams(location.search).forEach(function (v, k) { p[k] = v; }); cb({ parameter: p }); } }
} };
</script>`;

// ---- origin A: the "script.google.com" top page ----
const top = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/exec') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(`<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style></head>
<body><iframe id="sandboxFrame" sandbox="${SANDBOX}" allow="camera; clipboard-write"
src="${sandboxBase}/userCodeAppPanel${url.search}"></iframe></body></html>`);
  }
  res.writeHead(404); res.end();
});

// ---- origin B: the "…-script.googleusercontent.com" sandbox ----
const sandbox = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const html = (s) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(s); };
  if (url.pathname === '/userCodeAppPanel') {
    // Like Apps Script: an inner frame loads /blank, then the user HTML is written into it.
    return html(`<!DOCTYPE html><html><head><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style></head>
<body><iframe id="userHtmlFrame" src="/blank${url.search}" title="app"></iframe>
<script>
  var f = document.getElementById('userHtmlFrame');
  f.addEventListener('load', function once() {
    f.removeEventListener('load', once);
    fetch('/userhtml').then(function (r) { return r.text(); }).then(function (t) {
      var d = f.contentDocument; d.open(); d.write(t); d.close();
    });
  });
</script></body></html>`);
  }
  if (url.pathname === '/blank') return html('<!DOCTYPE html><html><head></head><body></body></html>');
  if (url.pathname === '/userhtml') {
    return html(ctx.doGet({ parameter: {} }).getContent().replace('<script>\n    window.APP_CONFIGURED', SHIM + '\n  <script>\n    window.APP_CONFIGURED'));
  }
  if (url.pathname === '/__test/otp') {
    const m = state.outbox.filter((x) => x.to === url.searchParams.get('email')).pop();
    res.writeHead(200); return res.end(m ? (/code: (\d{6})/.exec(m.subject) || [])[1] || '' : '');
  }
  if (req.method === 'POST' && url.pathname === '/rpc') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const { fn, args } = JSON.parse(body);
      let out;
      try {
        if (/_$/.test(fn) || typeof ctx[fn] !== 'function') throw new Error('Script function not found: ' + fn);
        out = { result: JSON.parse(JSON.stringify(ctx[fn].apply(null, args)) || 'null') };
      } catch (e) { out = { error: e.message }; }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
    });
    return;
  }
  res.writeHead(404); res.end();
});
let sandboxBase = '';

// ---- the "native" side (mirrors MainActivity.onBridgeMessage) ----
class FakeNative {
  constructor(token) { this.token = token || null; this.messages = []; this.files = []; this.copies = []; this.pending = {}; this.appFrame = null; this.errors = []; this.backResults = []; this.shares = []; this.themes = []; }
  handle(frame, raw) {
    const m = JSON.parse(raw);
    this.messages.push({ frame: frame.url(), m });
    if (m.t === 'hello' && this.token) this.reply(frame, { t: 'restore', token: this.token });
    else if (m.t === 'app-ready') this.appFrame = frame;
    else if (m.t === 'session') this.token = m.token;
    else if (m.t === 'copy') this.copies.push(m.text);
    else if (m.t === 'error') this.errors.push(m.message);
    else if (m.t === 'back-result') this.backResults.push(m);
    else if (m.t === 'shareText') this.shares.push({ text: m.text, target: m.target });
    else if (m.t === 'theme') this.themes.push(m.color);
    else if (m.t === 'file') {
      const p = this.pending[m.id] || (this.pending[m.id] = { parts: [], n: 0, m });
      if (p.parts[m.seq] === undefined) { p.parts[m.seq] = m.data; p.n++; }
      if (p.n === m.total) { delete this.pending[m.id]; this.files.push({ kind: m.kind, name: m.name, mime: m.mime, chunks: m.total, text: m.text, target: m.target, bytes: Buffer.from(p.parts.join(''), 'base64') }); }
    }
  }
  reply(frame, obj) { return frame.evaluate((s) => window.PIAndroid.onmessage({ data: s }), JSON.stringify(obj)).catch(() => {}); }
  async back() {
    const n = this.backResults.length;
    const id = Date.now() % 100000;
    await this.reply(this.appFrame, { t: 'back', id });
    const t0 = Date.now();
    while (this.backResults.length === n && Date.now() - t0 < 400) await new Promise((r) => setTimeout(r, 10));
    const r = this.backResults[n];
    if (!r || r.id !== id) throw new Error('no back-result within 400 ms');
    return r.handled;
  }
}

let passed = 0, failed = 0, shots = [];
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) {
    failed++; console.log('  ✗ ' + name + '\n      ' + String(e.message || e).split('\n')[0]);
    for (const p of shots) { try { await p.screenshot({ path: path.join(OUT, 'android-FAIL-' + failed + '.png') }); } catch (x) { /* ignore */ } }
  }
}
function expect(c, m) { if (!c) throw new Error(m || 'expectation failed'); }
const until = async (fn, ms, what) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 5000)) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); } throw new Error('timeout: ' + (what || '')); };

function makePdf(padBytes) {
  // A minimal valid one-page PDF; optional padding (a PDF comment) makes it large enough to need several chunks.
  const pad = padBytes ? '%' + 'P'.repeat(padBytes) + '\n' : '';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>'];
  let s = '%PDF-1.4\n' + pad; const offs = [];
  objs.forEach((o, i) => { offs.push(s.length); s += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const x = s.length;
  s += 'xref\n0 4\n0000000000 65535 f \n' + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF\n';
  return Buffer.from(s, 'latin1');
}

(async () => {
  await new Promise((r) => top.listen(0, '127.0.0.1', r));
  await new Promise((r) => sandbox.listen(0, '127.0.0.1', r));
  const topBase = 'http://127.0.0.1:' + top.address().port;        // origin A
  sandboxBase = 'http://localhost:' + sandbox.address().port;      // origin B (different site)
  const sandboxHost = 'localhost:' + sandbox.address().port;
  const browser = await chromium.launch();
  const jsErrors = [];

  /** One "app install": a browser context with the bridge injected and a fake native side. */
  async function openApp(native, query, opts) {
    opts = opts || {};
    const c = await browser.newContext({ userAgent: ANDROID_UA, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
    await c.exposeBinding('__piNativePost', (source, raw) => native.handle(source.frame, raw));
    // Emulates addDocumentStartJavaScript(origin rule = the sandbox origin) + addWebMessageListener("PIAndroid").
    await c.addInitScript({ content: `if (location.host === ${JSON.stringify(sandboxHost)}) {
        window.__PI_BRIDGE_TEST__ = true;
        ${opts.mobile ? '' : "try { localStorage.setItem('pi_ui', 'classic'); } catch (e) {}"} // v1.0/v1.1 steps drive the classic layout
        window.PIAndroid = { postMessage: function (s) { window.__piNativePost(s); }, onmessage: null };
        ${BRIDGE}
      }` });
    const p = await c.newPage();
    c.setDefaultTimeout(8000);
    p.on('pageerror', (e) => jsErrors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') jsErrors.push(m.text()); });
    const downloads = [];
    p.on('download', (d) => downloads.push(d));
    shots = [p];
    await p.goto(topBase + '/exec' + (query || ''));
    if (process.env.NO_BRIDGE) { // negative control: find the app frame ourselves
      native.appFrame = await until(async () => { for (const fr of p.frames()) { if (/\/blank/.test(fr.url()) && await fr.$('#modalRoot').catch(() => null)) return fr; } return null; }, 10000, 'app frame');
    } else await until(() => native.appFrame, 10000, 'app-ready');
    return { c, p, f: native.appFrame, downloads };
  }
  const otp = async (email) => (await (await fetch(sandboxBase + '/__test/otp?email=' + encodeURIComponent(email))).text());
  const shot = (p, name) => p.screenshot({ path: path.join(OUT, 'android-' + name + '.png') });
  const menu = async (f, label) => {
    if (await f.isVisible('#menuBtn')) { await f.click('#menuBtn'); }
    await f.click('#sidenav a:text-is("' + label + '")');
  };

  console.log('\n▶ Bridge set-up (Android WebView emulation)');
  const ownerNative = new FakeNative();
  const { c: ownerCtx, p: ownerPage, f: app } = await openApp(ownerNative);
  await step('Bridge runs in the app frame after document.write (hooks survive)', async () => {
    expect(app.parentFrame() && app.parentFrame().parentFrame() === ownerPage.mainFrame(), 'app frame must be 2 levels deep');
    expect(await app.evaluate(() => window.__piBridgeInstalled === true), 'bridge flag');
    expect(await app.evaluate(() => String(URL.createObjectURL).indexOf('blobs.set') > -1), 'createObjectURL hook lost after document.write');
    expect(!(await ownerPage.mainFrame().evaluate(() => !!window.__piBridgeInstalled)), 'bridge must not run in the top page');
    expect(ownerNative.messages.filter((x) => x.m.t === 'hello').length >= 2, 'hello from the sandbox frames');
  });
  await step('Login: only email-code sign-in is shown (Google buttons hidden)', async () => {
    await app.waitForSelector('input[name=email]');
    const g = await app.$('button:has-text("Continue with my Google account")');
    expect(!g || !(await g.isVisible()), 'Google button should be hidden');
    expect(await app.isVisible('button:has-text("Email me a sign-in code")'));
    await shot(ownerPage, '01-login');
  });

  console.log('\n▶ Owner');
  await step('Owner signs in with email OTP; token mirrored to native store', async () => {
    await app.fill('input[name=email]', OWNER);
    await app.click('button:has-text("Email me a sign-in code")');
    await app.waitForSelector('input[name=code]');
    expect(await ownerNative.back() === true, 'back on code step should go back to the email step');
    await app.waitForSelector('input[name=email]');
    await app.fill('input[name=email]', OWNER);
    await app.click('button:has-text("Email me a sign-in code")');
    await app.waitForSelector('input[name=code]');
    await app.fill('input[name=code]', await otp(OWNER));
    await app.click('button:has-text("Verify & sign in")');
    await app.waitForSelector('h1:has-text("Dashboard")');
    expect(/^[a-f0-9]{64}$/.test(ownerNative.token || ''), 'token ' + ownerNative.token);
    await shot(ownerPage, '02-dashboard');
  });
  let itemId;
  await step('Add inventory item + purchase (forms work on a phone screen)', async () => {
    await menu(app, 'Inventory');
    await app.click('button:has-text("+ Add item")');
    expect(await ownerNative.back() === true); // Back closes the dialog
    expect(!(await app.$('.modal')), 'modal should be closed by Back');
    await app.click('button:has-text("+ Add item")');
    await app.selectOption('.modal select[name=category]', 'Indian Note');
    await app.fill('.modal input[name=country]', 'India');
    await app.fill('.modal input[name=denomination]', '₹100');
    await app.fill('.modal input[name=title]', '₹100 Lion Capital');
    await app.click('.modal-foot button:has-text("Save")');
    await app.waitForSelector('h1:has-text("INN-")');
    itemId = (await app.textContent('h1')).match(/INN-\d+/)[0];
    await app.click('button:has-text("+ Purchase")');
    await app.fill('.modal input[name=qty]', '2');
    await app.fill('.modal input[name=unitCost]', '300');
    await app.click('.modal-foot button:has-text("Save")');
    await app.waitForFunction(() => /Stock in hand\s*2/.test(document.body.innerText));
  });
  const jpeg = await app.evaluate(() => { const c = document.createElement('canvas'); c.width = 64; c.height = 48; const g = c.getContext('2d'); g.fillStyle = '#c90'; g.fillRect(0, 0, 64, 48); return c.toDataURL('image/jpeg', 0.9).split(',')[1]; });
  await step('Camera photo upload (file as returned by the native chooser)', async () => {
    await app.setInputFiles('input[type=file][accept="image/*"]', { name: 'photo_20261207_101500.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
    await app.click('button:has-text("Upload") >> nth=0');
    await app.waitForSelector('.gimg img');
  });
  const smallPdf = makePdf(0);
  const bigPdf = makePdf(1500 * 1024); // ~1.5 MB → 4 chunks of 512 KB base64
  await step('PDF invoice upload (small + 1.5 MB)', async () => {
    await app.setInputFiles('input[type=file][accept^=".pdf"]', [
      { name: 'invoice.pdf', mimeType: 'application/pdf', buffer: smallPdf },
      { name: 'big-invoice.pdf', mimeType: 'application/pdf', buffer: bigPdf }]);
    await app.click('button:has-text("Upload") >> nth=1');
    await app.waitForSelector('td:has-text("big-invoice.pdf")');
    await shot(ownerPage, '03-item');
  });
  await step('View PDF → bytes handed to the native PDF viewer; WebView iframe suppressed', async () => {
    const n = ownerNative.files.length;
    await app.click('tr:has-text("big-invoice.pdf") button:has-text("View")');
    const f = await until(() => ownerNative.files[n], 8000, 'view file');
    expect(f.kind === 'view' && f.name === 'big-invoice.pdf' && f.mime === 'application/pdf', JSON.stringify({ k: f.kind, n: f.name, m: f.mime }));
    expect(f.chunks > 1, 'expected several chunks, got ' + f.chunks);
    expect(Buffer.compare(f.bytes, bigPdf) === 0, 'PDF bytes differ');
    await app.waitForSelector('.modal button:has-text("Open PDF again")');
    expect(!(await app.$('.modal iframe[src^="blob:"]')), 'blob iframe must not load');
    await app.click('.modal button:has-text("Open PDF again")');
    await until(() => ownerNative.files[n + 1], 5000, 're-open');
    await shot(ownerPage, '04-pdf-view');
    expect(await ownerNative.back() === true); // closes the viewer dialog
  });
  await step('Download original PDF → saved by native (no WebView download)', async () => {
    const n = ownerNative.files.length;
    await app.click('tr:has-text("invoice.pdf"):not(:has-text("big")) button[title="Download original"]');
    const f = await until(() => ownerNative.files[n], 5000, 'download');
    expect(f.kind === 'download' && f.name === 'invoice.pdf', f.kind + ' ' + f.name);
    expect(Buffer.compare(f.bytes, smallPdf) === 0, 'bytes differ');
  });
  await step('Download original image', async () => {
    const n = ownerNative.files.length;
    await app.click('.gimg button[title="Download original"]');
    const f = await until(() => ownerNative.files[n], 5000, 'download');
    expect(f.kind === 'download' && f.mime === 'image/jpeg' && f.bytes[0] === 0xff && f.bytes[1] === 0xd8, f.name + ' ' + f.mime);
  });
  await step('v1.1 Share a document → native share to WhatsApp (bytes + caption)', async () => {
    const n = ownerNative.files.length;
    await app.click('tr:has-text("invoice.pdf"):not(:has-text("big")) button[title^="Share"]');
    await app.waitForSelector('.modal .share-sheet');
    await app.click('.modal-foot button:has-text("WhatsApp")');
    const f = await until(() => ownerNative.files[n], 5000, 'share');
    expect(f.kind === 'share' && f.target === 'whatsapp' && f.name === 'invoice.pdf' && f.mime === 'application/pdf', JSON.stringify({ k: f.kind, t: f.target, n: f.name }));
    expect(Buffer.compare(f.bytes, smallPdf) === 0, 'bytes differ');
    expect(!(await app.$('.modal')), 'share sheet closes');
  });
  await step('v1.1 Sale with ₹ discount → invoice PDF → WhatsApp / other apps / native viewer', async () => {
    await app.click('button:has-text("+ Sale")');
    await app.fill('.modal input[name=unitPrice]', '500');
    await app.fill('.modal input[name=buyer]', 'Meera');
    await app.selectOption('.modal select[name=discountType]', 'amount');
    await app.fill('.modal input[name=discountValue]', '50');
    await app.waitForFunction(() => /Buyer pays ₹450/.test(document.querySelector('.modal .calc').textContent));
    await shot(ownerPage, '04b-sale-discount');
    await app.click('.modal-foot button:has-text("Save")');
    await app.waitForSelector('tr:has-text("Meera") button:has-text("Invoice")');
    await app.click('tr:has-text("Meera") button:has-text("Invoice")');
    await app.waitForSelector('.modal h2:has-text("INV-")');
    await shot(ownerPage, '04c-invoice');
    let n = ownerNative.files.length;
    await app.click('.modal-foot button:has-text("Share / WhatsApp")');
    await app.waitForSelector('.modal .share-sheet');
    await app.click('.modal-foot button:has-text("WhatsApp")');
    let f = await until(() => ownerNative.files[n], 5000, 'invoice share');
    expect(f.kind === 'share' && f.target === 'whatsapp' && /^INV-\d{4}-\d{4}\.pdf$/.test(f.name) && f.bytes.slice(0, 4).toString() === '%PDF', f.name);
    expect(/Total payable: ₹450/.test(f.text) && /Discount: −₹50/.test(f.text), f.text);
    await app.click('tr:has-text("Meera") button:has-text("Invoice")');
    await app.click('.modal-foot button:has-text("Share / WhatsApp")');
    await app.waitForSelector('.modal .share-sheet');
    n = ownerNative.files.length;
    await app.click('.modal-foot button:has-text("Other apps")');
    f = await until(() => ownerNative.files[n], 5000, 'invoice share any');
    expect(f.kind === 'share' && f.target === 'any', f.target);
    await app.click('tr:has-text("Meera") button:has-text("Invoice")');
    n = ownerNative.files.length;
    await app.click('.modal-foot button:has-text("View PDF")');
    f = await until(() => ownerNative.files[n], 5000, 'invoice view');
    expect(f.kind === 'view' && /^INV-/.test(f.name), f.kind + ' ' + f.name);
    expect(await ownerNative.back() === true);
  });
  await step('v1.1 Item details → WhatsApp as text (no file)', async () => {
    const n = ownerNative.shares.length;
    await app.click('button.btn-wa:has-text("WhatsApp")');
    await app.click('.modal-foot button:has-text("WhatsApp")');
    const sh = await until(() => ownerNative.shares[n], 5000, 'shareText');
    expect(sh.target === 'whatsapp' && sh.text.includes('₹100 Lion Capital') && sh.text.includes(itemId), JSON.stringify(sh));
  });
  await step('Back: item page → Inventory → Dashboard → exit', async () => {
    expect(await ownerNative.back() === true);
    await app.waitForSelector('h1:has-text("Inventory")');
    expect(await ownerNative.back() === true);
    await app.waitForSelector('h1:has-text("Dashboard")');
    expect(await ownerNative.back() === false, 'on the home screen Back should exit');
  });
  await step('Mobile menu: Back closes it', async () => {
    await app.click('#menuBtn');
    expect(await app.evaluate(() => document.getElementById('sidenav').classList.contains('open')));
    await shot(ownerPage, '05-menu');
    expect(await ownerNative.back() === true);
    expect(!(await app.evaluate(() => document.getElementById('sidenav').classList.contains('open'))));
  });
  await step('Report CSV export → native download', async () => {
    const n = ownerNative.files.length;
    await menu(app, 'Reports');
    await app.waitForSelector('button:has-text("Export CSV")');
    await app.click('button:has-text("Export CSV")');
    const f = await until(() => ownerNative.files[n], 5000, 'csv');
    expect(/\.csv$/.test(f.name) && /itemId/.test(f.bytes.toString('utf8')), f.name);
  });
  let inviteLink;
  await step('Invite Alice → "Copy link" goes to the Android clipboard', async () => {
    await menu(app, 'Users & Invitations');
    await app.fill('.card input[name=email]', ALICE);
    await app.click('button:has-text("Invite")');
    await app.waitForSelector('.modal pre');
    inviteLink = (await app.textContent('.modal pre')).trim();
    await app.click('.modal button:has-text("Copy link")');
    await until(() => ownerNative.copies.length, 3000, 'copy');
    expect(ownerNative.copies[0] === inviteLink, ownerNative.copies[0]);
    await app.waitForSelector('.toast:has-text("Copied")');
    await app.click('.modal-foot button:has-text("Close")');
  });
  await step('Share the item with Alice: view details + view documents (no download)', async () => {
    await menu(app, 'Sharing');
    await app.click('button:has-text("+ New share")');
    await app.fill('.modal input[name=granteeEmail]', ALICE);
    await app.selectOption('.modal select[name=scope]', itemId);
    await app.check('.modal input[name=perm_viewDocs]');
    await app.click('.modal-foot button:has-text("Create share")');
    await app.waitForSelector('td:has-text("alice@example.com")');
  });
  await step('App restart: session restored from the native store (no new OTP)', async () => {
    const tokenBefore = ownerNative.token;
    await ownerCtx.close(); // new context = empty sessionStorage, like a killed app
    const n2 = new FakeNative(tokenBefore);
    const r = await openApp(n2);
    await r.f.waitForSelector('h1:has-text("Dashboard")', { timeout: 8000 });
    expect(!(await r.f.$('input[name=email]')), 'should not show login');
    // sign out → native store cleared
    await r.f.click('#logoutBtn');
    await r.f.waitForSelector('input[name=email]');
    await until(() => n2.token === null, 3000, 'token cleared');
    await r.c.close();
  });
  await step('Stale/invalid restored token → falls back to login', async () => {
    const n3 = new FakeNative('ab'.repeat(32));
    const r = await openApp(n3);
    await r.f.waitForSelector('input[name=email]', { timeout: 8000 });
    await until(() => n3.token === null, 3000, 'stale token cleared');
    await r.c.close();
  });

  console.log('\n▶ Invited user (deep link with ?invite=)');
  const aliceNative = new FakeNative();
  const { p: alicePage, f: aapp, downloads: aliceDownloads } = await openApp(aliceNative, '?' + inviteLink.split('?')[1]);
  await step('Invite link opens the invitation; OTP sign-in', async () => {
    await aapp.waitForSelector('text=You were invited as');
    await aapp.click('button:has-text("Email me a code")');
    await aapp.waitForSelector('input[name=code]');
    await aapp.fill('input[name=code]', await otp(ALICE));
    await aapp.click('button:has-text("Verify & sign in")');
    await aapp.waitForSelector('h1:has-text("Shared with me")');
    expect(/^[a-f0-9]{64}$/.test(aliceNative.token || ''));
    await shot(alicePage, '06-alice-shared');
  });
  await step('Alice sees only the shared item; no owner data; PDF view-only', async () => {
    expect((await aapp.$$('.tile')).length === 1);
    await aapp.click('.tile');
    await aapp.waitForSelector('.modal td:has-text("invoice.pdf")');
    const txt = await aapp.textContent('.modal');
    expect(!txt.includes('300') || !/Unit cost|Avg/.test(txt), 'no purchase cost');
    expect(!(await aapp.$('.modal button[title="Download original"]')), 'no download button');
    const n = aliceNative.files.length;
    await aapp.click('.modal tr:has-text("invoice.pdf"):not(:has-text("big")) button:has-text("View")');
    const f = await until(() => aliceNative.files[n], 5000, 'view');
    expect(f.kind === 'view', 'must be view-only (native viewer blocks screenshots, no share/save)');
    expect(Buffer.compare(f.bytes, smallPdf) === 0, 'bytes');
    await shot(alicePage, '07-alice-pdf');
    expect(await aliceNative.back() === true);
  });
  await step('Server still enforces permissions for the app (owner API refused)', async () => {
    const r = await aapp.evaluate(() => new Promise((res) => google.script.run.withSuccessHandler(res)
      .apiCall({ token: sessionStorage.getItem('pi_session'), action: 'items.list', args: {} })));
    expect(r.ok === false && r.error.code === 'FORBIDDEN', JSON.stringify(r));
  });
  console.log('\n▶ v1.2 phone layout inside the app');
  const phoneNative = new FakeNative();
  const { p: phonePage, f: ph } = await openApp(phoneNative, '', { mobile: true });
  await step('App opens the phone layout by default (OTP login, white status bar)', async () => {
    await ph.waitForSelector('.m-login >> text=Sign in with Email OTP');
    expect(await ph.$('body.m'), 'body.m');
    await until(() => phoneNative.themes.includes('#FFFFFF'), 3000, 'white theme');
    await shot(phonePage, 'm-login');
  });
  await step('OTP boxes sign in; status bar turns blue', async () => {
    await ph.fill('input[name=email]', 'owner@example.com');
    await ph.click('button:has-text("Send OTP")');
    await ph.waitForSelector('.m-otp');
    await ph.fill('.m-otp >> nth=0', await otp('owner@example.com'));
    await ph.waitForSelector('.m-hello');
    await until(() => phoneNative.themes[phoneNative.themes.length - 1] === '#1E4FD8', 3000, 'blue theme');
    expect(phoneNative.token && /^[a-f0-9]{40,128}$/.test(phoneNative.token), 'token mirrored');
    await shot(phonePage, 'm-home');
  });
  await step('Native Back uses the phone back stack (Items → Home → exit)', async () => {
    await ph.click('#mnav a:has-text("Items")');
    await ph.waitForSelector('.m-title:text-is("Items")');
    await ph.click('.m-item >> nth=0');
    await ph.waitForSelector('.m-hero');
    expect(await phoneNative.back() === true); await ph.waitForSelector('.m-title:text-is("Items")');
    expect(await phoneNative.back() === true); await ph.waitForSelector('.m-hello');
    expect(await phoneNative.back() === false, 'Back on Home closes the app');
  });
  await step('Purchase "Camera" tile asks the native chooser for the camera (capture)', async () => {
    await ph.click('.m-quick:has-text("Purchase")');
    await ph.waitForSelector('.m-title:text-is("New Purchase")');
    expect(await ph.$('.m-tile:has-text("Camera") input[type=file][capture=environment][accept="image/*"]'), 'camera input');
    expect(await ph.$('.m-tile:has-text("PDF") input[type=file][accept="application/pdf"]'), 'pdf input');
    await shot(phonePage, 'm-purchase');
    expect(await phoneNative.back() === true); await ph.waitForSelector('.m-hello');
  });

  await step('No WebView-level downloads and no bridge errors', async () => {
    expect(aliceDownloads.length === 0, 'downloads went to WebView');
    expect(!ownerNative.errors.length && !aliceNative.errors.length, ownerNative.errors.concat(aliceNative.errors).join(' | '));
  });
  await step('No JavaScript errors', async () => { expect(!jsErrors.length, jsErrors.join(' | ')); });

  await browser.close(); top.close(); sandbox.close();
  console.log('\n' + (failed ? '✗' : '✓') + ' ' + passed + ' passed, ' + failed + ' failed  (screenshots in tests/output/android-*.png)');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
