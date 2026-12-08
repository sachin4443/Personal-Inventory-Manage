#!/usr/bin/env node
/**
 * Screenshots for docs/Seetaram-Guide.pdf (phone layout, realistic sample data).
 * google.script.run to the real backend running on gas-mock, and drives it with
 * Playwright (Chromium) on a phone viewport with ?ui=mobile, as the OWNER.
 * Usage: node tests/doc-shots.js IMG_DIR OUT_DIR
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

const IMG = process.argv[2], SHOTS = process.argv[3] || path.join(OUT, 'doc');
fs.mkdirSync(SHOTS, { recursive: true });
(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch();
  const phone = async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    c.setDefaultTimeout(10000);
    await c.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = '*{animation:none!important;transition:none!important} .toast-root{display:none!important}';
      document.head.appendChild(s);
    }));
    const p = await c.newPage();
    p.on('pageerror', (e) => console.log('pageerror', e.message));
    failShots = [p];
    return p;
  };
  const otp = async (email) => (await (await fetch(base + '__test/otp?email=' + encodeURIComponent(email))).text());
  const shot = async (p, name) => { await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const api = async (p, action, args) => {
    const r = await p.evaluate(([a, x]) => new Promise((res) => google.script.run.withSuccessHandler(res)
      .apiCall({ token: sessionStorage.getItem('pi_session'), action: a, args: x || {} })), [action, args]);
    if (!r.ok) throw new Error(action + ': ' + JSON.stringify(r.error)); return r.data;
  };
  const tab = (p, label) => p.click('#mnav a:has-text("' + label + '")');
  const closeSheet = (p) => p.click('.modal-head button');
  const img = (f) => fs.readFileSync(path.join(IMG, f)).toString('base64');

  const m = await phone();
  await m.goto(base + '?ui=mobile');
  await step('login', async () => { await m.waitForSelector('text=Sign in with Email OTP'); await shot(m, '01-login'); });
  await step('otp', async () => {
    await m.fill('input[name=email]', OWNER); await m.click('button:has-text("Send OTP")'); await m.waitForSelector('.m-otp');
    await m.fill('.m-otp >> nth=0', '48'); await shot(m, '02-otp');
    await m.fill('.m-otp >> nth=0', await otp(OWNER)); await m.waitForSelector('.m-hello');
  });
  await step('seed', async () => {
    await api(m, 'settings.update', { settings: { businessName: 'Sharma Coins & Notes', businessAddress: 'Varanasi, Uttar Pradesh', businessPhone: '+91 98765 43210', whatsappNumber: '919876543210', invoiceTerms: 'Thank you for your purchase!' } });
    const data = [
      ['Indian Note', 'India', '₹500', '₹500 Gandhi 786786 Fancy No.', 'UNC', 2500, 'note.png', [[3, 1500, 'Coin Bazaar']], [[1, 2500, 'Ravi Kumar']]],
      ['Indian Coin', 'India', '₹1', '₹1 1950 Anna Series', 'XF', 900, 'coin1.png', [[5, 400, 'Numis Mart']], [[2, 900, 'Amit Shah']]],
      ['Foreign Coin', 'UK', '£2', '£2 1997 Bimetallic', 'AU', 750, 'coin2.png', [[2, 450, 'Coin Bazaar']], []]
    ];
    for (const d of data) {
      const it = await api(m, 'items.create', { item: { category: d[0], country: d[1], denomination: d[2], title: d[3], grade: d[4], sellingPrice: d[5] } });
      await api(m, 'files.upload', { itemId: it.itemId, kind: 'image', name: 'front.png', mimeType: 'image/png', base64: img(d[6]) });
      for (const p of d[7]) await api(m, 'purchases.save', { purchase: { itemId: it.itemId, date: '2026-12-01', qty: p[0], unitCost: p[1], seller: p[2], status: 'Received', paymentMode: 'UPI' } });
      for (const s of d[8]) await api(m, 'sales.save', { sale: { itemId: it.itemId, date: '2026-12-05', qty: s[0], unitPrice: s[1], buyer: s[2], paymentStatus: 'Paid', orderStatus: 'Delivered', channel: 'WhatsApp' } });
    }
    await m.evaluate(() => location.reload());
    await m.waitForSelector('.m-hello');
  });
  await step('home', async () => { await m.waitForTimeout(300); await shot(m, '03-home'); });
  await step('items', async () => { await tab(m, 'Items'); await m.waitForSelector('.m-item img'); await m.waitForTimeout(500); await shot(m, '04-items'); });
  await step('kebab', async () => { await m.click('.m-kebab >> nth=0'); await m.waitForSelector('.modal'); await shot(m, '06-item-menu'); await closeSheet(m); });
  await step('select', async () => {
    await m.click('.m-bar-btn[aria-label=Select]'); await m.click('.m-item >> nth=0'); await m.click('.m-item >> nth=1');
    await shot(m, '14-select'); await m.click('.m-bar-btn[aria-label=Select]');
  });
  await step('item', async () => { await m.click('.m-item >> nth=0'); await m.waitForSelector('.m-hero img'); await shot(m, '05-item'); });
  await step('share item', async () => { await m.click('.m-act:has-text("WhatsApp")'); await m.waitForSelector('.modal'); await shot(m, '13-share-item'); await closeSheet(m); });
  await step('sale', async () => {
    await m.click('.m-act:has-text("Sale")'); await m.waitForSelector('.m-title:text-is("New Sale")');
    await m.fill('input[name=buyer]', 'Priya Verma'); await m.selectOption('select[name=discountType]', 'percent'); await m.fill('input[name=discountValue]', '10');
    await m.selectOption('select[name=paymentStatus]', 'Paid'); await m.selectOption('select[name=channel]', 'WhatsApp');
    await shot(m, '09-sale');
    await m.click('.m-foot button:has-text("Save Sale")'); await m.waitForSelector('.modal:has-text("Sale saved")'); await shot(m, '10-sale-saved');
    await m.click('.modal-foot button:has-text("Create invoice")'); await m.waitForSelector('.modal:has-text("INV-")'); await shot(m, '11-invoice');
    await m.click('.modal-foot button:has-text("Share / WhatsApp")'); await m.waitForSelector('.modal .btn-wa:text-is("WhatsApp")'); await shot(m, '12-share-invoice');
    await closeSheet(m);
  });
  await step('add item', async () => {
    await tab(m, 'Home'); await m.click('.m-quick:has-text("Add Item")'); await m.waitForSelector('.m-title:text-is("Add Item")');
    await m.fill('input[name=title]', '₹10 1975 Coin'); await m.selectOption('select[name=category]', 'Indian Coin');
    await m.fill('input[name=country]', 'India'); await m.fill('input[name=denomination]', '₹10');
    await m.fill('input[name=__openingCost]', '120'); await m.fill('input[name=sellingPrice]', '250'); await m.fill('input[name=__openingQty]', '4');
    await shot(m, '07-add-item'); await m.click('.m-back');
  });
  await step('purchase', async () => {
    await m.waitForSelector('.m-hello'); await m.click('.m-quick:has-text("Purchase")'); await m.waitForSelector('.m-title:text-is("New Purchase")');
    await m.fill('input[name=seller]', 'Coin Bazaar'); await m.click('.m-add-dashed'); await m.click('.modal .m-row >> nth=1');
    await m.fill('input[name=qty]', '3'); await m.fill('input[name=unitCost]', '420'); await m.selectOption('select[name=paymentMode]', 'UPI');
    await m.setInputFiles('.m-tile:has-text("PDF") input', { name: 'Bill-CB-2231.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
    await m.fill('input[name=invoiceNo]', 'CB-2231');
    await m.waitForTimeout(200); await m.evaluate(() => document.querySelector('.m-bill').scrollIntoView({ block: 'center' }));
    await shot(m, '08-purchase'); await m.click('.m-back');
  });
  await step('public link', async () => {
    await tab(m, 'Items'); await m.waitForSelector('.m-item');
    await m.click('.m-bar-btn[aria-label=Select]'); await m.click('.m-sel-act:has-text("All")');
    await m.click('.m-sel-act:has-text("Public link")'); await m.waitForSelector('.modal:has-text("Public link")');
    await m.fill('.modal input[name=title]', 'Coins & Notes for sale'); await shot(m, '15-public-wizard');
    await m.click('.modal-foot button:has-text("Create public link")'); await m.waitForSelector('.modal:has-text("Public link ready")'); await shot(m, '16-public-ready');
    const link = await m.textContent('.modal pre');
    await m.click('.modal-foot button:has-text("Share / WhatsApp")'); await m.waitForSelector('.modal:has-text("Share catalogue")'); await shot(m, '17-share-catalogue'); await closeSheet(m);
    const v = await phone(); await v.goto(base + '?' + link.split('?')[1]); await v.waitForSelector('text=Enquire on WhatsApp'); await v.waitForTimeout(600); await shot(v, '18-catalogue-visitor');
    await m.click('.m-bar-btn[aria-label=Select]');
  });
  await step('transactions', async () => { await tab(m, 'Transactions'); await m.waitForSelector('.m-tx'); await shot(m, '19-transactions'); });
  await step('reports', async () => {
    await tab(m, 'Reports'); await m.waitForSelector('.m-report'); await shot(m, '20-reports');
    await m.click('.m-report:has-text("Stock Report")'); await m.waitForSelector('.m-page table'); await shot(m, '21-stock-report');
  });
  await step('more', async () => {
    await tab(m, 'More'); await m.waitForSelector('.m-profile'); await shot(m, '22-more');
    await m.click('.m-row:has-text("Vendors")'); await m.waitForSelector('.m-row:has-text("Coin Bazaar")'); await shot(m, '23-vendors'); await m.click('.m-back');
    await m.click('.m-row:has-text("Invoices")'); await m.waitForSelector('text=INV-'); await shot(m, '24-invoices'); await m.click('.m-back');
    await m.click('.m-row:has-text("Users & Invites")'); await m.waitForSelector('.m-title:text-is("Users & Invites")'); await shot(m, '25-users'); await m.click('.m-back');
    await m.click('.m-row:has-text("Shares & Public links")'); await m.waitForSelector('.m-title:has-text("Shares")'); await m.waitForTimeout(400); await shot(m, '26-sharing'); await m.click('.m-back');
    await m.click('.m-row:has-text("Backup")'); await m.waitForSelector('.m-title:has-text("Backup")'); await m.waitForTimeout(400); await shot(m, '27-backup'); await m.click('.m-back');
    await m.click('.m-row:has-text("Settings")'); await m.waitForSelector('text=Business details');
    await m.evaluate(() => { const e = [...document.querySelectorAll('h2,h3')].find((x) => /Business details/.test(x.textContent)); if (e) e.scrollIntoView(); window.scrollBy(0, -70); });
    await shot(m, '28-settings-business');
  });
  await step('bell', async () => { await tab(m, 'Home'); await m.waitForSelector('.m-hello'); await m.click('.m-bar-btn[aria-label=Notifications]'); await m.waitForTimeout(300); await shot(m, '29-bell'); });
  await browser.close(); server.close();
  console.log(passed + ' ok, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
