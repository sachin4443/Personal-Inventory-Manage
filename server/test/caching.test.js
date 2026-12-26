'use strict';
/* Speed without stale data: public shop answers may be kept by the browser but are checked with the server every time
   (no-cache + ETag → 304 with no body when unchanged; a change in stock or price gives the new answer at once);
   account, admin and order answers are never stored; shop pages start the product list with the page (preload). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let item;
// a conditional request like the browser's own cache makes (Node's fetch adds "Cache-Control: no-cache" to any request
// that carries If-None-Match, which forces a full answer, so plain http is used here)
const http = require('http');
const conditional = (u, tag) => new Promise((resolve, reject) => {
  http.get(srv.base + u, { headers: { 'If-None-Match': tag } }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
  }).on('error', reject);
});
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'cache@example.com', 'Ravi', 'Cache Coins');
  await owner.put('/api/business', { name: 'Cache Coins', shopSlug: 'cache-coins', shopEnabled: true });
  item = (await owner.post('/api/items', { name: '1 Rupee 1940', salePrice: 500, openingStock: 2, inShop: true, published: true })).data;
});
test.after(() => srv.stop());

test('shop answers: kept but always checked; a stock or price change shows at once', async () => {
  const visitor = new Client2(srv.base);
  for (const u of ['/api/market', '/api/shop/cache-coins', `/api/shop/cache-coins/items/${item.id}`, '/api/settings/public']) {
    const a = await visitor.get(u, { raw: true });
    assert.equal(a.status, 200, u);
    assert.equal(a.headers.get('cache-control'), 'private, no-cache', u);
    const tag = a.headers.get('etag');
    assert.ok(tag, 'an ETag on ' + u);
    const b = await conditional(u, tag);
    assert.equal(b.status, 304, 'unchanged: 304 on ' + u);
    assert.equal(b.body.length, 0);
  }
  // the price changes: the same tag no longer matches, the new price comes back
  const u = `/api/shop/cache-coins/items/${item.id}`;
  const tag = (await visitor.get(u, { raw: true })).headers.get('etag');
  assert.equal((await owner.put(`/api/items/${item.id}`, { name: '1 Rupee 1940', salePrice: 650 })).ok, true);
  const c = await conditional(u, tag);
  assert.equal(c.status, 200, 'changed: a full answer');
  assert.match(c.body, /650/);
});

test('accounts, admin and orders are never stored', async () => {
  for (const u of ['/api/auth/me', '/api/items', '/api/business', '/api/shop/my/orders']) {
    const r = await owner.get(u, { raw: true });
    assert.equal(r.headers.get('cache-control'), 'no-store', u);
  }
});

test('shop pages start the product list (and a product page its product) with the page', async () => {
  const anon = new Client2(srv.base);
  const home = (await anon.get('/', { raw: true })).buf.toString();
  assert.match(home, /<link rel="preload" href="\/api\/market" as="fetch" crossorigin="anonymous">/);
  assert.match(home, /href="\/api\/shop" as="fetch"/, 'the home shop');
  assert.match(home, /href="\/api\/auth\/me" as="fetch"/, 'who is signed in');
  const deal = (await anon.get('/deals/under-budget', { raw: true })).buf.toString();
  assert.match(deal, /href="\/api\/market" as="fetch"/);
  assert.match(deal, /rel="preload" as="image"[^>]*hero/, 'the banner on the deal pages too');
  const pdp = (await anon.get(`/shop/cache-coins/p/${item.id}`, { raw: true })).buf.toString();
  assert.match(pdp, new RegExp(`href="/api/shop/cache-coins/items/${item.id}" as="fetch"`));
  const login = (await anon.get('/login', { raw: true })).buf.toString();
  assert.ok(!/href="\/api\/market" as="fetch"/.test(login), 'no product list on other pages');
  assert.match(login, /href="\/api\/auth\/me" as="fetch"/, 'who is signed in: every page');
  assert.ok(!/href="\/api\/shop" as="fetch"/.test(pdp), 'a product page does not look up the home shop');
});
