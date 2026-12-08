#!/usr/bin/env node
/**
 * Phone-layout (v1.2) end-to-end test: serves the real Index/Styles/Mobile/Client HTML, bridges
 * google.script.run to the real backend running on gas-mock, and drives it with
 * Playwright (Chromium) on a phone viewport with ?ui=mobile, as the OWNER.
 * Usage: node tests/mobile-ui-test.js   (screenshots → tests/output/m-*.png)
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
  const phone = async (extra) => {
    const c = await browser.newContext(Object.assign({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, extra || {}));
    c.setDefaultTimeout(8000);
    const p = await c.newPage();
    p.on('pageerror', (e) => consoleErrors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    failShots = [p];
    return p;
  };
  const otp = async (email) => (await (await fetch(base + '__test/otp?email=' + encodeURIComponent(email))).text());
  const shot = (p, name) => p.screenshot({ path: path.join(OUT, 'm-' + name + '.png') });
  const api = (p, action, args) => p.evaluate(([a, x]) => new Promise((res) => google.script.run.withSuccessHandler(res)
    .apiCall({ token: sessionStorage.getItem('pi_session'), action: a, args: x || {} })), [action, args]);
  const tab = (p, label) => p.click('#mnav a:has-text("' + label + '")');
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

  console.log('\n▶ Phone layout (owner)');
  const m = await phone();
  await m.goto(base + '?ui=mobile');
  await step('Login: logo, "Sign in with Email OTP", email field', async () => {
    await m.waitForSelector('.m-login >> text=Sign in with Email OTP');
    expect(await m.$('body.m'), 'phone layout active');
    expect(await m.$('.m-login img.logo'), 'logo');
    expect(await m.isHidden('#topbar'), 'desktop top bar hidden');
    await shot(m, '01-login');
  });
  await step('Verify OTP: six boxes, pasted code fills them and signs in', async () => {
    await m.fill('input[name=email]', OWNER);
    await m.click('button:has-text("Send OTP")');
    await m.waitForSelector('.m-otp');
    expect((await m.$$('.m-otp')).length === 6, 'six boxes');
    expect(/Resend OTP in 00:\d\d/.test(await m.textContent('.m-resend')), 'resend countdown');
    await shot(m, '02-otp');
    await m.fill('.m-otp >> nth=0', await otp(OWNER)); // like a paste / SMS autofill into the first box
    await m.waitForSelector('.m-hello');
    expect((await m.textContent('.m-hello')).startsWith('Hi, Owner'), await m.textContent('.m-hello'));
  });
  await step('Home: stat cards, quick actions, bottom navigation', async () => {
    expect((await m.$$('.m-stat')).length === 4, 'stats');
    expect((await m.$$('.m-quick')).length === 6, 'quick actions');
    const tabs = await m.$$eval('#mnav a', (as) => as.map((a) => a.textContent));
    expect(JSON.stringify(tabs) === JSON.stringify(['Home', 'Items', 'Transactions', 'Reports', 'More']), JSON.stringify(tabs));
    expect(await m.isVisible('#mnav'));
    await shot(m, '03-home');
  });
  await step('Add Item (full screen) with opening stock + purchase price', async () => {
    await m.click('.m-quick:has-text("Add Item")');
    await m.waitForSelector('.m-title:text-is("Add Item")');
    expect(await m.isHidden('#mnav'), 'bottom nav hidden on full-screen form');
    await m.fill('input[name=title]', '₹500 Gandhi 786786 <b>x</b>');
    await m.selectOption('select[name=category]', 'Indian Note');
    await m.fill('input[name=__openingCost]', '1000');
    await m.fill('input[name=sellingPrice]', '2500');
    await m.fill('input[name=__openingQty]', '3');
    await shot(m, '04-add-item');
    await m.click('.m-foot button:has-text("Save")');
    await m.waitForSelector('.m-title:text-is("INN-001")');
    expect(!(await m.$('.m-item-head h2 b')), 'no markup from data');
    expect(/Stock\s*3/.test(await m.textContent('.m-kvs')), await m.textContent('.m-kvs'));
  });
  await step('New Purchase: vendor, item picker, discount, bill (PDF) upload', async () => {
    await tab(m, 'Home');
    await m.click('.m-quick:has-text("Purchase")');
    await m.waitForSelector('.m-title:text-is("New Purchase")');
    await m.fill('input[name=seller]', 'Coin Bazaar');
    await m.click('.m-add-dashed');
    await m.click('.modal .m-row >> nth=0');
    await m.waitForSelector('.m-item-chosen');
    await m.fill('input[name=qty]', '2');
    await m.fill('input[name=unitCost]', '150');
    await m.selectOption('select[name=discountType]', 'percent');
    await m.fill('input[name=discountValue]', '10');
    await m.waitForFunction(() => /270/.test(document.querySelector('.m-total-amt').textContent));
    await m.setInputFiles('.m-tile:has-text("PDF") input', { name: 'bill-77.pdf', mimeType: 'application/pdf', buffer: PDF });
    await m.waitForSelector('.m-chip:has-text("bill-77.pdf")');
    expect(await m.$('.m-tile:has-text("Camera") input[capture=environment]'), 'camera tile captures');
    await shot(m, '05-purchase');
    await m.click('.m-foot button:has-text("Save Purchase")');
    await m.waitForSelector('.m-hello'); // back to where it was opened from
    const it = await api(m, 'items.get', { itemId: 'INN-001' });
    expect(it.ok && it.data.stock === 5, 'stock ' + (it.data && it.data.stock));
    expect(it.data.files.some((f) => f.kind === 'document' && f.name === 'bill-77.pdf'), 'bill saved to the item documents');
    const p = it.data.purchases.filter((x) => x.seller === 'Coin Bazaar')[0];
    expect(p && p.discount === 30 && p.landedCost === 270, JSON.stringify(p));
  });
  await step('New Sale → "Sale saved" sheet → Create invoice', async () => {
    await tab(m, 'Items');
    await m.click('.m-item');
    await m.click('.m-act:has-text("Sale")');
    await m.waitForSelector('.m-title:text-is("New Sale")');
    expect((await m.inputValue('input[name=unitPrice]')) === '2500', 'price prefilled from item');
    await m.fill('input[name=buyer]', 'Ravi');
    await m.selectOption('select[name=discountType]', 'amount');
    await m.fill('input[name=discountValue]', '100');
    await shot(m, '06-sale');
    await m.click('.m-foot button:has-text("Save Sale")');
    await m.waitForSelector('.modal:has-text("Sale saved")');
    expect((await m.textContent('.modal')).includes('2,400'), await m.textContent('.modal'));
    await m.click('.modal-foot button:has-text("Create invoice")');
    await m.waitForSelector('.modal:has-text("INV-")');
    await shot(m, '07-invoice');
    await m.click('.modal-foot button:has-text("Share / WhatsApp")');
    await m.waitForSelector('.modal .btn-wa:text-is("WhatsApp")');
    await shot(m, '07b-share-invoice');
    await m.click('.modal-head button');
  });
  await step('Items: card with stock + price, search, kebab action sheet', async () => {
    await tab(m, 'Items');
    await m.waitForSelector('.m-item');
    expect((await m.textContent('.m-item')).includes('Stock: 4'), await m.textContent('.m-item'));
    await m.fill('.m-search-row input', 'zzz');
    await m.waitForSelector('text=No items match your search.');
    await m.fill('.m-search-row input', 'gandhi');
    await m.waitForSelector('.m-item');
    await shot(m, '08-items');
    await m.click('.m-kebab');
    await m.waitForSelector('.modal .m-row:has-text("Share on WhatsApp")');
    await m.click('.modal-head button');
  });
  await step('Transactions: segmented list (All / Purchases / Sales)', async () => {
    await tab(m, 'Transactions');
    await m.waitForSelector('.m-tx');
    expect((await m.$$('.m-tx')).length === 3, 'all three');
    await m.click('.m-seg button:has-text("Sales")');
    expect((await m.$$('.m-tx')).length === 1, 'sales only');
    await shot(m, '09-transactions');
  });
  await step('Reports list → Stock Report table', async () => {
    await tab(m, 'Reports');
    await m.waitForSelector('.m-report:has-text("Stock Report")');
    await shot(m, '10-reports');
    await m.click('.m-report:has-text("Stock Report")');
    await m.waitForSelector('.m-page table');
  });
  await step('More → Vendors (from purchases), Settings in app bar', async () => {
    await tab(m, 'More');
    await m.waitForSelector('.m-profile');
    await shot(m, '11-more');
    await m.click('.m-row:has-text("Vendors")');
    await m.waitForSelector('.m-row:has-text("Coin Bazaar")');
    await m.click('.m-back');
    await m.click('.m-row:has-text("Settings")');
    await m.waitForSelector('.m-title:text-is("Settings")');
  });
  await step('Android Back (window.PIBack): sheet → previous page → Home → exit', async () => {
    await tab(m, 'Items');
    await m.waitForSelector('.m-item');
    await m.click('.m-item');
    await m.waitForSelector('.m-title:text-is("INN-001")');
    await m.click('.m-act:has-text("WhatsApp")');
    await m.waitForSelector('.modal');
    await shot(m, '13-share-item');
    expect(await m.evaluate(() => window.PIBack()) === true && !(await m.$('.modal')), 'closes sheet');
    expect(await m.evaluate(() => window.PIBack()) === true);
    await m.waitForSelector('.m-title:text-is("Items")');
    expect(await m.evaluate(() => window.PIBack()) === true);
    await m.waitForSelector('.m-hello');
    expect(await m.evaluate(() => window.PIBack()) === false, 'Back on Home lets the app close');
  });
  await step('Bulk select on Items → Delete keeps linked item (warning)', async () => {
    await tab(m, 'Items');
    await m.click('.m-bar-btn[aria-label=Select]');
    await m.click('.m-item');
    await m.waitForSelector('.m-selbar:has-text("1 selected")');
    await shot(m, '12-select');
    await m.click('.m-sel-act:has-text("Delete")');
    await m.waitForSelector('.modal');
    await m.click('.modal-head button');
  });
  await step('v1.3 Inventory PDF from Items → share sheet with the PDF', async () => {
    await tab(m, 'Items');
    await m.click('.m-bar-btn[aria-label="Export PDF"]');
    await m.waitForSelector('.modal:has-text("Inventory PDF")');
    expect(/Inventory_Stock_Valuation_.*\.pdf/.test(await m.textContent('.modal')), await m.textContent('.modal'));
    expect(await m.$('.modal .btn-wa'), 'WhatsApp option');
    await shot(m, '14-inventory-pdf');
    await m.click('.modal-head button');
  });
  await step('v1.3 Clear data: counts, dependencies, typed DELETE, only transactions', async () => {
    await tab(m, 'More');
    await m.click('.m-row:has-text("Clear data")');
    await m.waitForSelector('.modal:has-text("Clear data")');
    const btn = '.modal button:has-text("Delete selected data")';
    expect(await m.isDisabled(btn), 'disabled before choosing');
    await m.check('input[name=clear_items]');
    expect(await m.isDisabled('input[name=clear_purchases]') && await m.isChecked('input[name=clear_purchases]'), 'items pulls in purchases');
    await m.click('.modal button:has-text("Only transactions (keep items)")');
    expect(!(await m.isChecked('input[name=clear_items]')) && await m.isChecked('input[name=clear_sales]'), 'preset');
    await m.fill('.modal input[name=confirm]', 'DELETE');
    await shot(m, '15-clear-data');
    await m.click(btn);
    await m.waitForSelector('.m-hello');
    const r = await api(m, 'data.clearPreview', {});
    expect(r.data.counts.sales === 0 && r.data.counts.purchases === 0 && r.data.counts.items === 1, JSON.stringify(r.data.counts));
  });
  await step('Sign out returns to the OTP login', async () => {
    await tab(m, 'More');
    await m.click('.m-row:has-text("Sign out")');
    await m.click('.modal-foot button:has-text("Sign out")');
    await m.waitForSelector('text=Sign in with Email OTP');
    expect(await m.isHidden('#mnav'));
  });

  console.log('\n▶ Browsers keep the classic layout');
  await step('Without ?ui=mobile (and no Android app) the desktop layout is used', async () => {
    const d = await phone({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
    await d.goto(base);
    await d.waitForSelector('button:has-text("Email me a sign-in code")');
    expect(!(await d.$('body.m')) && !(await d.$('#mnav')), 'classic');
  });
  await step('No page errors', async () => { expect(!consoleErrors.length, consoleErrors.join(' | ')); });

  await browser.close(); server.close();
  console.log('\n' + (failed ? '✗' : '✓') + ' ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
