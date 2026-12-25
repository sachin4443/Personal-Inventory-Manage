'use strict';
/* Authorization (IDOR): every record is checked against the signed-in account on the server. Shop A's owner and
   customer make records; shop B's owner and another customer try every id of them – read, change, delete – and must
   get "not found" (or "forbidden"), never the data, and the record must stay as it was. Runs on the test database only. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const ADDR = { pin: '302001', line: '12 MI Road', landmark: '', city: 'Jaipur', state: 'Rajasthan' };
let srv; const A = {}; const B = {};
const denied = (r, what) => assert.ok([401, 403, 404].includes(r.status), `${what}: expected 401/403/404, got ${r.status} ${JSON.stringify(r.data || r.error || '').slice(0, 160)}`);

test.before(async () => {
  srv = await startServer();
  // shop A: the site admin's business
  A.owner = new Client2(srv.base);
  await register(srv, A.owner, 'a-owner@example.com', 'Asha', 'Shop A');
  assert.equal((await A.owner.put('/api/business', { name: 'Shop A', shopSlug: 'shop-a', upiId: 'asha@okbank' })).ok, true);
  A.biz = (await srv.db.one(`SELECT id FROM businesses WHERE name = 'Shop A'`)).id;
  // shop B: a second business with its own owner
  B.owner = new Client2(srv.base);
  await register(srv, B.owner, 'b-owner@example.com', 'Bala', 'Shop B');
  const bUser = await srv.db.one(`SELECT id FROM users WHERE email = 'b-owner@example.com'`);
  await srv.db.tx(async (c) => { await c.q(`UPDATE users SET account_type = 'business' WHERE id = $1`, [bUser.id]); await require('../src/services/business').createBusiness(c, bUser.id, 'Shop B', {}); });
  B.biz = (await srv.db.one(`SELECT id FROM businesses WHERE name = 'Shop B'`)).id;
  assert.equal((await B.owner.put('/api/business', { name: 'Shop B', shopSlug: 'shop-b' })).ok, true);

  A.item = (await A.owner.post('/api/items', { name: 'A note', salePrice: 500, costPrice: 300, inShop: true, openingStock: 1 })).data;
  B.item = (await B.owner.post('/api/items', { name: 'B note', salePrice: 700, costPrice: 400, inShop: true, openingStock: 1 })).data;
  assert.ok(A.item.id && B.item.id);
  const fd = new FormData(); fd.append('file', new Blob([PNG]), 'a.png'); fd.append('ownerType', 'item'); fd.append('ownerId', String(A.item.id)); fd.append('kind', 'photo');
  A.file = (await A.owner.post('/api/files', fd)).data;
  assert.ok(A.file.id);

  // two customers
  A.cust = new Client2(srv.base);
  assert.equal((await A.cust.post('/api/auth/customer/register', { email: 'a-cust@example.com', name: 'Anil', phone: '9876500101' })).ok, true);
  B.cust = new Client2(srv.base);
  assert.equal((await B.cust.post('/api/auth/customer/register', { email: 'b-cust@example.com', name: 'Bina', phone: '9876500102' })).ok, true);
  const o = await A.cust.post('/api/shop/shop-a/orders', { lines: [{ itemId: A.item.id, qty: 1 }], name: 'Anil', phone: '9876500101', address: 'MI Road, Jaipur 302001' });
  assert.equal(o.ok, true, JSON.stringify(o));
  A.order = o.data;
  const ad = await A.cust.post('/api/me/addresses', { label: 'Home', name: 'Anil', phone: '9876500101', parts: ADDR });
  assert.equal(ad.ok, true, JSON.stringify(ad));
  A.addr = ad.data;
});
test.after(() => srv.stop());

test("a customer cannot open, change or delete another customer's orders and addresses", async () => {
  denied(await B.cust.get(`/api/shop/my/orders/${A.order.id}`), 'other order');
  denied(await B.cust.get(`/api/shop/my/orders/${A.order.id}/pdf`, { raw: true }), 'other order pdf');
  assert.ok(!(await B.cust.get('/api/shop/my/orders')).data.some((x) => x.id === A.order.id), 'not in my list');
  denied(await B.cust.put(`/api/me/addresses/${A.addr.id}`, { label: 'X', name: 'X', phone: '9000000000', parts: { ...ADDR, line: 'Taken over' } }), 'change other address');
  denied(await B.cust.post(`/api/me/addresses/${A.addr.id}/default`), 'make other address default');
  denied(await B.cust.del(`/api/me/addresses/${A.addr.id}`), 'delete other address');
  const still = (await A.cust.get('/api/me/addresses')).data;
  assert.equal(still.find((x) => x.id === A.addr.id).address, A.addr.address, 'unchanged');
  assert.equal((await A.cust.get(`/api/shop/my/orders/${A.order.id}`)).ok, true, 'the owner of the order still sees it');
});

test('a customer has no access to business records at all', async () => {
  for (const u of [`/api/items/${A.item.id}`, '/api/items', `/api/files/${A.file.id}`, `/api/orders/${A.order.id}`, '/api/documents', '/api/parties']) {
    denied(await B.cust.get(u, { raw: true }), 'customer ' + u);
  }
  denied(await B.cust.put(`/api/orders/${A.order.id}/status`, { status: 'cancelled' }), 'customer changes order status');
  denied(await B.cust.get('/api/admin/users'), 'customer opens admin');
});

test("another shop's owner cannot read or change shop A's products, photos and orders, even naming shop A", async () => {
  for (const hdr of [{}, { 'X-Business': String(A.biz) }]) { // naming a business you are not part of falls back to your own
    const o = { headers: hdr };
    denied(await B.owner.get(`/api/items/${A.item.id}`, o), 'read item');
    denied(await B.owner.put(`/api/items/${A.item.id}`, { name: 'Hijacked', salePrice: 1 }, o), 'change item');
    denied(await B.owner.post(`/api/items/${A.item.id}/adjust`, { qty: -1, reason: 'x' }, o), 'adjust stock');
    denied(await B.owner.del(`/api/items/${A.item.id}`, undefined, o), 'delete item');
    denied(await B.owner.get(`/api/files/${A.file.id}`, { ...o, raw: true }), 'read photo');
    denied(await B.owner.put(`/api/files/${A.file.id}`, { caption: 'x' }, o), 'change photo');
    denied(await B.owner.del(`/api/files/${A.file.id}`, undefined, o), 'delete photo');
    denied(await B.owner.get(`/api/orders/${A.order.id}`, o), 'read order');
    denied(await B.owner.put(`/api/orders/${A.order.id}/status`, { status: 'cancelled' }, o), 'cancel order');
    denied(await B.owner.post(`/api/orders/${A.order.id}/invoice/preview`, {}, { ...o, raw: true }), 'invoice preview');
    assert.ok(!((await B.owner.get('/api/items', o)).data || []).some((x) => x.id === A.item.id), 'not in B list');
  }
  // shop B's public pages do not serve shop A's photo or product
  denied(await new Client2(srv.base).get(`/api/shop/shop-b/photo/${A.file.id}?full=1`, { raw: true }), 'photo through another shop');
  denied(await new Client2(srv.base).get(`/api/shop/shop-b/items/${A.item.id}`), 'product through another shop');
  // a business owner who is not the site admin cannot open the admin area
  denied(await B.owner.get('/api/admin/users'), 'B opens admin');
  // nothing changed
  const it = (await A.owner.get(`/api/items/${A.item.id}`)).data;
  assert.equal(it.name, 'A note'); assert.equal(it.stock, 1);
  assert.equal((await A.owner.get(`/api/orders/${A.order.id}`)).data.status, 'new');
  assert.equal((await A.owner.get(`/api/files/${A.file.id}`, { raw: true })).status, 200);
});

test('unknown admin addresses look the same as real ones to strangers (no route discovery)', async () => {
  const anon = new Client2(srv.base);
  const real = await anon.get('/api/admin/users');
  const fake = await anon.get('/api/admin/does-not-exist');
  assert.equal(real.status, 401); assert.equal(fake.status, 401);
  assert.equal((await B.cust.get('/api/admin/does-not-exist')).status, 403, 'signed in, not admin: refused before any route is looked up');
});
