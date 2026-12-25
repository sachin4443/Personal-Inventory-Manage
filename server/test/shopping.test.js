'use strict';
/* Shopping: real 404s, seller delivery terms in the shop and cart data, collections, Admin data check. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let anon; let slug; let gone;
const page = async (u) => { const r = await fetch(srv.base + u, { redirect: 'manual' }); return { status: r.status, html: await r.text(), csp: r.headers.get('content-security-policy') }; };

test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base); anon = new Client2(srv.base);
  await register(srv, owner, 'shopper-owner@example.com', 'Owner', 'Sita Coins');
  const notes = (await owner.post('/api/categories', { name: 'Banknotes' })).data.id;
  const coins = (await owner.post('/api/categories', { name: 'Coins' })).data.id;
  await owner.post('/api/items', { name: '1943 India One Anna', categoryId: coins, country: 'India', yearSeries: '1943', denomination: '1 Anna', grade: 'XF', salePrice: 300, openingStock: 1 });
  await owner.post('/api/items', { name: '10 Rupees Gandhi Centenary', categoryId: notes, country: 'India', yearSeries: '1969', denomination: '10 Rupees', grade: 'UNC', salePrice: 1200, openingStock: 2 });
  await owner.post('/api/items', { name: '500 Rupees 2017', categoryId: notes, country: 'India', yearSeries: '2017', denomination: '500 Rupees', grade: 'UNC', salePrice: 700, openingStock: 1 });
  await owner.post('/api/items', { name: 'Old note without details', categoryId: notes, salePrice: 100, openingStock: 1 });
  gone = (await owner.post('/api/items', { name: 'Sold and removed', categoryId: notes, country: 'India', yearSeries: '1950', salePrice: 100, openingStock: 1 })).data;
  await owner.del(`/api/items/${gone.id}`);
  slug = (await anon.get('/api/market')).data.shops[0].slug;
});
test.after(async () => { await srv.stop(); });

test('unknown addresses get a real 404 (with the app page and its "not found" flag); real pages stay 200', async () => {
  for (const u of ['/no-such-page', '/shop/nope-shop', `/shop/${slug}/p/${gone.id}`, '/collection/nothing-here', '/wp-login.php']) {
    const p = await page(u);
    assert.equal(p.status, 404, u);
    assert.match(p.html, /id="root"/, `${u}: the app still draws (Page not found / item no longer available)`);
    assert.ok(p.csp, 'security headers kept on 404 pages');
  }
  assert.match((await page('/no-such-page')).html, /"notFound":"\/no-such-page"/);
  for (const u of ['/', '/login', '/cart', '/wishlist', '/partner', '/help', '/terms', '/learn', `/shop/${slug}`, `/shop/${slug}/cart`, '/items', '/settings/business', '/admin/data-check', '/account/orders']) {
    const p = await page(u);
    assert.equal(p.status, 200, u);
    assert.doesNotMatch(p.html, /"notFound"/, u);
  }
  assert.equal((await fetch(srv.base + '/api/nothing')).status, 404, 'the API keeps its own 404');
});

test('seller delivery terms: own charge, else the site default (₹100); GST option', async () => {
  let shop = (await anon.get(`/api/shop/${slug}`)).data.shop;
  assert.deepEqual(shop.delivery, { charge: 100, freeAbove: 5000, freeIsDefault: true, time: null, isDefault: true }, 'site default delivery & handling, site free-delivery amount (₹5,000)');
  assert.equal(shop.gst, null, 'no GST unless the seller sets it');
  await owner.put('/api/business', { name: 'Sita Coins', deliveryCharge: '80', freeDeliveryAbove: '999', deliveryTime: 'Dispatched in 2 days', gstPercent: '3', gstIncluded: false });
  shop = (await anon.get(`/api/shop/${slug}`)).data.shop;
  assert.deepEqual(shop.delivery, { charge: 80, freeAbove: 999, time: 'Dispatched in 2 days', isDefault: false });
  assert.deepEqual(shop.gst, { percent: 3, included: false });
  assert.equal((await owner.put('/api/business', { name: 'Sita Coins', gstPercent: '60' })).status, 400, 'GST % up to 50');
  const card = (await anon.get('/api/market')).data.shops.find((s) => s.slug === slug);
  assert.deepEqual([card.delivery, card.gst], [shop.delivery, shop.gst]);
  const bad = await owner.put('/api/business', { name: 'Sita Coins', deliveryCharge: '-5' });
  assert.equal(bad.status, 400, 'no negative delivery charge');
  await owner.put('/api/business', { name: 'Sita Coins', deliveryCharge: '', freeDeliveryAbove: '', deliveryTime: '', gstPercent: '' });
  shop = (await anon.get(`/api/shop/${slug}`)).data.shop;
  assert.deepEqual([shop.delivery, shop.gst], [{ charge: 100, freeAbove: 5000, freeIsDefault: true, time: null, isDefault: true }, null], 'cleared: back to the site defaults, no GST');
  // the admin changes or removes the default
  await owner.put('/api/admin/market', { deliveryDefault: '' });
  assert.deepEqual((await anon.get(`/api/shop/${slug}`)).data.shop.delivery, { charge: null, freeAbove: 5000, freeIsDefault: true, time: null, isDefault: false }, 'no default: confirmed on the invoice');
  await owner.put('/api/admin/market', { deliveryDefault: 100 });
});

test('collection pages follow country, year and type', async () => {
  const hist = await page('/collection/old-banknotes');
  assert.equal(hist.status, 200);
  assert.match(hist.html, /Gandhi Centenary/);
  assert.doesNotMatch(hist.html, /500 Rupees 2017/, 'a 2017 note is not historical');
  assert.equal((await page('/collection/foreign-coins-banknotes')).status, 200);
});

test('Admin data check lists products with missing details (read only), and as CSV', async () => {
  const r = await owner.get('/api/admin/data-check');
  assert.equal(r.status, 200);
  const d = r.data;
  assert.equal(d.total, 4);
  const row = d.rows.find((x) => x.name === 'Old note without details');
  assert.ok(row, 'the product without country or year is listed');
  assert.ok(row.problems.some((p) => p.field === 'country') && row.problems.some((p) => p.field === 'year'));
  assert.ok(!d.rows.some((x) => x.name === '1943 India One Anna'), 'complete products are not listed');
  assert.equal(d.collections.find((c) => c.key === 'notes').count, 1);
  const csv = await owner.get('/api/admin/data-check?format=csv', { raw: true });
  assert.equal(csv.status, 200);
  assert.match(csv.type, /text\/csv/);
  assert.match(csv.buf.toString('utf8'), /Old note without details/);
  assert.ok([401, 403].includes((await anon.get('/api/admin/data-check')).status), 'not for visitors');
});
