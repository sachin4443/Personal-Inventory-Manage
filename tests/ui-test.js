#!/usr/bin/env node
/**
 * Browser end-to-end test: serves the real Index/Styles/Client HTML, bridges
 * google.script.run to the real backend running on gas-mock, and drives it with
 * Playwright (Chromium) as the OWNER and as an INVITED USER.
 * Usage: node tests/ui-test.js   (screenshots → tests/output/)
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

const { ctx, state } = createGas({ owner: OWNER });
state.activeUser = OWNER; ctx.setupApp(); state.activeUser = '';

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

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET' && url.pathname === '/') {
    const html = ctx.doGet({ parameter: {} }).getContent().replace('<script>\n    window.APP_CONFIGURED', SHIM + '\n  <script>\n    window.APP_CONFIGURED');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(html);
  }
  if (req.method === 'GET' && url.pathname === '/__test/otp') { // test-only: read the "email" the mock sent
    const m = state.outbox.filter((x) => x.to === url.searchParams.get('email')).pop();
    res.writeHead(200); return res.end(m ? (/code: (\d{6})/.exec(m.subject) || [])[1] || '' : '');
  }
  if (req.method === 'POST' && url.pathname === '/rpc') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const { fn, args } = JSON.parse(body);
      // Like google.script.run: ANY top-level function without a trailing "_" is callable.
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

let passed = 0, failed = 0;
let failShots = [];
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) {
    failed++; console.log('  ✗ ' + name + '\n      ' + String(e.message || e).split('\n')[0]);
    for (const p of failShots) { try { await p.screenshot({ path: path.join(OUT, 'FAIL-' + failed + '.png') }); } catch (x) { /* ignore */ } }
  }
}
function expect(c, m) { if (!c) throw new Error(m || 'expectation failed'); }

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const consoleErrors = [];
  const newPage = async (ctxOpts) => {
    const c = await browser.newContext(Object.assign({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 }, ctxOpts || {}));
    const p = await c.newPage();
    p.on('pageerror', (e) => consoleErrors.push(e.message));
    failShots = [p];
    p.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    return p;
  };
  const otp = async (email) => (await (await fetch(base + '__test/otp?email=' + encodeURIComponent(email))).text());
  const shot = (p, name) => p.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true });
  const navTo = (p, label) => p.click('#sidenav a:text-is("' + label + '")');

  console.log('\n▶ Owner (browser)');
  const owner = await newPage();
  const ownerPage = owner;
  await owner.goto(base);
  await step('Login screen renders', async () => { await owner.waitForSelector('input[name=email]'); await shot(owner, '01-login'); });
  await step('Owner signs in with email OTP', async () => {
    await owner.fill('input[name=email]', OWNER);
    await owner.click('button:has-text("Email me a sign-in code")');
    await owner.waitForSelector('input[name=code]');
    await owner.fill('input[name=code]', await otp(OWNER));
    await owner.click('button:has-text("Verify & sign in")');
    await owner.waitForSelector('h1:has-text("Dashboard")');
    expect((await owner.textContent('#whoami')).includes('Owner'));
  });
  await step('Owner adds an inventory item', async () => {
    await navTo(owner, 'Inventory');
    await owner.click('button:has-text("+ Add item")');
    await owner.selectOption('.modal select[name=category]', 'Indian Note');
    await owner.fill('.modal input[name=country]', 'India');
    await owner.fill('.modal input[name=denomination]', '₹500');
    await owner.fill('.modal input[name=title]', '₹500 Mahatma Gandhi 786786 <b>bold?</b>');
    await owner.selectOption('.modal select[name=grade]', 'UNC');
    await owner.fill('.modal input[name=sellingPrice]', '2500');
    await owner.fill('.modal textarea[name=notes]', 'OWNER-ONLY-NOTE');
    await owner.click('.modal-foot button:has-text("Save")');
    await owner.waitForSelector('h1:has-text("INN-001")');
    expect(!(await owner.$('h1 b')), 'HTML in data must not render as markup');
  });
  await step('Owner records a purchase (stock updates)', async () => {
    await owner.click('button:has-text("+ Purchase")');
    await owner.fill('.modal input[name=qty]', '3');
    await owner.fill('.modal input[name=unitCost]', '1500');
    await owner.click('.modal-foot button:has-text("Save")');
    await owner.waitForSelector('text=Stock in hand');
    await owner.waitForFunction(() => /Stock in hand\s*3/.test(document.body.innerText));
  });
  await step('Owner uploads an image to private Drive', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    await owner.setInputFiles('input[type=file][accept="image/*"]', { name: 'front.png', mimeType: 'image/png', buffer: png });
    await owner.click('button:has-text("Upload") >> nth=0');
    await owner.waitForSelector('.gimg img');
    await shot(owner, '02-owner-item');
  });
  let inviteLink;
  await step('Owner invites Alice (invite link shown)', async () => {
    await navTo(owner, 'Users & Invitations');
    await owner.fill('.card input[name=email]', ALICE);
    await owner.fill('.card input[name=name]', 'Alice');
    await owner.click('button:has-text("Invite")');
    await owner.waitForSelector('.modal pre');
    inviteLink = await owner.textContent('.modal pre');
    expect(/\?invite=[a-f0-9]{64}$/.test(inviteLink), inviteLink);
    await owner.click('.modal-foot button:has-text("Close")');
  });
  await step('Owner shares the item: details + image preview only', async () => {
    await navTo(owner, 'Sharing');
    await owner.click('button:has-text("+ New share")');
    await owner.fill('.modal input[name=granteeEmail]', ALICE);
    await owner.selectOption('.modal select[name=scope]', 'INN-001');
    await owner.click('.modal-foot button:has-text("Create share")');
    await owner.waitForSelector('td:has-text("alice@example.com")');
    await shot(owner, '03-owner-sharing');
  });

  console.log('\n▶ Invited user (separate browser)');
  const alice = await newPage();
  await step('Alice opens invitation link → OTP → signed in', async () => {
    await alice.goto(base + '?' + inviteLink.split('?')[1]);
    await alice.waitForSelector('text=You were invited as');
    expect((await alice.textContent('.center-card')).includes('al***@example.com'));
    await alice.click('button:has-text("Email me a code")');
    await alice.waitForSelector('input[name=code]');
    await alice.fill('input[name=code]', await otp(ALICE));
    await alice.click('button:has-text("Verify & sign in")');
    await alice.waitForSelector('h1:has-text("Shared with me")');
  });
  await step('Alice sees only the shared item, with no owner menus', async () => {
    const tiles = await alice.$$('.tile');
    expect(tiles.length === 1, 'tiles ' + tiles.length);
    expect((await alice.$$('#sidenav a')).length === 1);
  });
  await step('Item detail: details + image preview, no download, no private data', async () => {
    await alice.click('.tile');
    await alice.waitForSelector('.modal .gimg img');
    const txt = await alice.textContent('.modal');
    expect(txt.includes('₹500 Mahatma Gandhi') && !txt.includes('OWNER-ONLY-NOTE') && !txt.includes('1,500'), 'leak check');
    expect(!(await alice.$('.modal button[title="Download original"]')), 'download button must not exist');
    await shot(alice, '04-alice-item');
    await alice.click('.modal-head button');
  });
  await step('Alice cannot call owner APIs directly from the browser console', async () => {
    const r = await alice.evaluate(() => new Promise((res) => google.script.run.withSuccessHandler(res)
      .apiCall({ token: sessionStorage.getItem('pi_session'), action: 'items.list', args: {} })));
    expect(r.ok === false && r.error.code === 'FORBIDDEN', JSON.stringify(r));
    const r2 = await alice.evaluate(() => new Promise((res) => google.script.run.withSuccessHandler(res).withFailureHandler((e) => res({ thrown: e.message })).setupApp()));
    expect(r2.thrown && /owner/.test(r2.thrown), JSON.stringify(r2));
  });
  await step('Owner revokes → Alice loses access immediately', async () => {
    await owner.click('button:has-text("Revoke")');
    await owner.waitForSelector('text=Revoked');
    await alice.reload();
    await alice.waitForSelector('text=Nothing has been shared with you yet');
  });

  console.log('\n▶ Owner modules (browser)');
  await step('Import your workbook layout: upload → map → preview → confirm', async () => {
    await navTo(owner, 'Import (Excel/CSV)');
    await owner.setInputFiles('input[type=file]', path.join(__dirname, 'fixtures', 'sample_filled_inventory.xlsx'));
    await owner.click('button:has-text("Upload & analyse")');
    await owner.waitForSelector('select[name=sheet]');
    await owner.selectOption('select[name=sheet]', 'Inventory');
    await owner.waitForFunction(() => /data row\(s\) found/.test(document.body.innerText) && document.querySelector('select[name=target]').value === 'Inventory');
    await shot(owner, '05-import-mapping');
    await owner.click('button:has-text("Preview import")');
    await owner.waitForSelector('button:has-text("Confirm import")');
    await shot(owner, '06-import-preview');
    await owner.click('button:has-text("Confirm import")');
    await owner.click('.modal-foot button:has-text("Import")');
    await owner.waitForSelector('text=Import complete');
    await owner.click('button:has-text("Import another sheet from this file")');
    await owner.waitForFunction(() => document.querySelector('select[name=target]') && document.querySelector('select[name=target]').value === 'Purchases');
    await owner.click('button:has-text("Preview import")');
    await owner.click('button:has-text("Confirm import")');
    await owner.click('.modal-foot button:has-text("Import")');
    await owner.waitForSelector('text=Import complete');
    await owner.click('button:has-text("Finish (delete uploaded file)")');
  });
  await step('Dashboard reflects imported data', async () => {
    await navTo(owner, 'Dashboard');
    await owner.waitForSelector('h2:has-text("By category")');
    await shot(owner, '07-dashboard');
  });
  await step('Reports render and export', async () => {
    await navTo(owner, 'Reports');
    await owner.waitForSelector('table th:has-text("itemId")');
    const [dl] = await Promise.all([owner.waitForEvent('download'), owner.click('button:has-text("Export CSV")')]);
    expect(/stock_.*\.csv$/.test(dl.suggestedFilename()));
  });
  await step('Backup now + restore dialog requires RESTORE', async () => {
    await navTo(owner, 'Backup & Restore');
    await owner.click('button:has-text("Back up now")');
    await owner.waitForSelector('button:has-text("Restore…")');
    await owner.click('button:has-text("Restore…")');
    await owner.waitForSelector('.modal input[name=confirm]');
    await shot(owner, '08-restore-dialog');
    await owner.click('.modal-foot button:has-text("Restore now")');
    await owner.waitForSelector('.toast.error');
    await owner.click('.modal-foot button:has-text("Cancel")');
  });
  await step('Settings: Drive privacy check is green', async () => {
    await navTo(owner, 'Settings & Security');
    await owner.click('button:has-text("Check Drive privacy")');
    await owner.waitForSelector('text=all private');
  });
  await step('Mobile layout renders', async () => {
    const m = await newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await m.goto(base); await m.waitForSelector('input[name=email]'); await shot(m, '09-mobile-login');
  });
  await step('No JavaScript errors in any page', async () => { expect(!consoleErrors.length, consoleErrors.join(' | ')); });

  await browser.close(); server.close();
  console.log('\n' + (failed ? '✗' : '✓') + ' ' + passed + ' passed, ' + failed + ' failed  (screenshots in tests/output/)');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
