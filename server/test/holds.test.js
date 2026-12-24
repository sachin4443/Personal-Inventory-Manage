'use strict';
/* Phase 2 step 3: a shop order holds its one-off pieces while it waits for confirmation. Nobody else can order or
   bill a held piece; the hold ends when the order is invoiced or cancelled, or when its days run out. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let buyerA; let buyerB;
const SLUG = 'hold-coins';
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'hold@example.com', 'Ravi', 'Hold Coins');
  assert.equal((await owner.put('/api/business', { name: 'Hold Coins', shopSlug: SLUG })).ok, true);
  buyerA = new Client2(srv.base); buyerB = new Client2(srv.base);
  assert.equal((await buyerA.post('/api/auth/customer/register', { email: 'a@example.com', name: 'Asha', phone: '9876500011' })).ok, true);
  assert.equal((await buyerB.post('/api/auth/customer/register', { email: 'b@example.com', name: 'Bala', phone: '9876500012' })).ok, true);
});
test.after(() => srv.stop());

const item = async (b) => (await owner.post('/api/items', { salePrice: 100, inShop: true, openingStock: 1, ...b })).data;
const order = (who, id, qty = 1) => who.post(`/api/shop/${SLUG}/orders`, { lines: [{ itemId: id, qty }], name: 'Buyer', phone: '9876500011', address: 'MI Road, Jaipur' });
const sell = (id) => owner.post('/api/txns', { type: 'sale', paid: 100, lines: [{ itemId: id, qty: 1, rate: 100 }] });
const expire = (oid) => srv.db.q(`UPDATE order_holds SET until = now() - interval '1 second' WHERE order_id = $1`, [oid]);
const shopItem = async (id) => (await new Client2(srv.base).get(`/api/shop/${SLUG}/items/${id}`)).data.item;

test('an order holds its single piece: nobody else can order or bill it, and the shop shows it as reserved', async () => {
  const it = await item({ name: '1943 One Anna' });
  const a = await order(buyerA, it.id);
  assert.equal(a.ok, true, JSON.stringify(a.error));
  const b = await order(buyerB, it.id);
  assert.equal(b.status, 409);
  assert.equal(b.error.code, 'HELD');
  assert.match(b.error.message, /reserved for another customer/);
  assert.ok(!/ORD-/.test(b.error.message), 'another customer never sees the order number');
  const s = await sell(it.id);
  assert.equal(s.status, 409);
  assert.equal(s.error.code, 'HELD');
  assert.match(s.error.message, new RegExp(`held for order ${a.data.number} until`));
  const pub = await shopItem(it.id);
  assert.equal(pub.inStock, false);
  assert.equal(pub.reserved, true);
  assert.equal(pub.held, undefined);
  const staff = (await owner.get(`/api/items/${it.id}`)).data;
  assert.equal(staff.status_now, 'reserved');
  assert.equal(staff.hold.number, a.data.number);
  assert.equal(Number(staff.stock), 1, 'a hold does not change stock');
  const od = (await owner.get(`/api/orders/${a.data.id}`)).data;
  assert.equal(od.holds.length, 1);
  assert.equal(od.holds[0].active, true);
  const days = (new Date(od.holds[0].until) - Date.now()) / 864e5;
  assert.ok(days > 2.9 && days <= 3, `default 3 days, got ${days}`);
});

test('invoicing the order sells the piece and ends the hold', async () => {
  const it = await item({ name: 'Invoiced piece' });
  const a = (await order(buyerA, it.id)).data;
  const inv = await owner.post(`/api/orders/${a.id}/invoice`, { lines: [{ itemId: it.id, qty: 1, rate: 100 }] });
  assert.equal(inv.ok, true, JSON.stringify(inv.error));
  const od = (await owner.get(`/api/orders/${a.id}`)).data;
  assert.equal(od.holds[0].active, false);
  assert.equal(od.holds[0].released_why, 'invoiced');
  assert.equal(Number((await owner.get(`/api/items/${it.id}`)).data.stock), 0);
  assert.equal((await sell(it.id)).error.code, 'SOLD');
  // deleting the invoice puts the piece back and holds it for the order again
  const del = await owner.del(`/api/orders/${a.id}/invoice`); // signed in just now, so no extra "confirm it's you"
  assert.equal(del.ok, true, JSON.stringify(del.error));
  const again = (await owner.get(`/api/orders/${a.id}`)).data;
  assert.equal(again.holds[0].active, true, 'held again while it waits for a new invoice');
  assert.equal((await sell(it.id)).error.code, 'HELD');
});

test('cancelling the order ends the hold, so another customer can order the piece', async () => {
  const it = await item({ name: 'Cancelled piece' });
  const a = (await order(buyerA, it.id)).data;
  assert.equal((await order(buyerB, it.id)).error.code, 'HELD');
  assert.equal((await owner.put(`/api/orders/${a.id}/status`, { status: 'cancelled', reason: 'Buyer did not reply' })).ok, true);
  const b = await order(buyerB, it.id);
  assert.equal(b.ok, true, JSON.stringify(b.error));
  // reopening A: the piece is held for B now, so A cannot hold it – and says so
  const re = await owner.post(`/api/orders/${a.id}/reopen`, {});
  assert.equal(re.ok, true);
  assert.equal(re.data.held.length, 0);
  assert.match(re.data.notHeld[0].why, new RegExp(`held for order ${b.data.number}`));
});

test('when the days run out the hold ends by itself; "hold again" gives more time', async () => {
  const it = await item({ name: 'Expired piece' });
  const a = (await order(buyerA, it.id)).data;
  await expire(a.id);
  assert.equal((await shopItem(it.id)).inStock, true, 'free again in the shop');
  assert.equal((await owner.get(`/api/items/${it.id}`)).data.hold, null);
  const h = await owner.post(`/api/orders/${a.id}/hold`, {});
  assert.equal(h.ok, true, JSON.stringify(h.error));
  assert.equal(h.data.held.length, 1);
  assert.equal(h.data.holds[0].active, true);
  assert.equal((await sell(it.id)).error.code, 'HELD');
  // its own order can still invoice it
  assert.equal((await owner.post(`/api/orders/${a.id}/invoice`, { lines: [{ itemId: it.id, qty: 1, rate: 100 }] })).ok, true);
  assert.equal((await owner.post(`/api/orders/${a.id}/hold`, {})).status, 400, 'an invoiced order holds nothing');
});

test('an expired hold lets a counter sale through', async () => {
  const it = await item({ name: 'Counter piece' });
  const a = (await order(buyerA, it.id)).data;
  await expire(a.id);
  assert.equal((await sell(it.id)).ok, true);
});

test('quantity items are not held', async () => {
  const it = await item({ name: 'Bag of coins', openingStock: 10 });
  assert.equal(it.quantity_item, true);
  assert.equal((await order(buyerA, it.id, 2)).ok, true);
  assert.equal((await order(buyerB, it.id, 2)).ok, true);
  assert.equal((await sell(it.id)).ok, true);
  assert.equal((await owner.get(`/api/items/${it.id}`)).data.hold, null);
});

test('five customers ordering the same piece at once: exactly one gets it', async () => {
  const it = await item({ name: 'Race piece' });
  const buyers = [];
  for (let k = 0; k < 5; k++) {
    const c = new Client2(srv.base);
    assert.equal((await c.post('/api/auth/customer/register', { email: `race${k}@example.com`, name: 'Race', phone: '98765000' + (20 + k) })).ok, true);
    buyers.push(c);
  }
  const res = await Promise.all(buyers.map((c) => order(c, it.id)));
  assert.equal(res.filter((r) => r.ok).length, 1, JSON.stringify(res.map((r) => r.error && r.error.code)));
  assert.ok(res.filter((r) => !r.ok).every((r) => r.error.code === 'HELD'));
});

test('hold days: set in Business settings, 1 to 30', async () => {
  assert.equal((await owner.put('/api/business', { name: 'Hold Coins', orderHoldDays: 0 })).status, 400);
  assert.equal((await owner.put('/api/business', { name: 'Hold Coins', orderHoldDays: 31 })).status, 400);
  assert.equal((await owner.put('/api/business', { name: 'Hold Coins', orderHoldDays: 7 })).ok, true);
  const it = await item({ name: 'Seven day piece' });
  const a = (await order(buyerA, it.id)).data;
  const od = (await owner.get(`/api/orders/${a.id}`)).data;
  const days = (new Date(od.holds[0].until) - Date.now()) / 864e5;
  assert.ok(days > 6.9 && days <= 7, `7 days, got ${days}`);
  await owner.put('/api/business', { name: 'Hold Coins', orderHoldDays: 3 });
});

test('holds are in the backup and come back after a restore', async () => {
  const it = await item({ name: 'Backup piece' });
  const a = (await order(buyerA, it.id)).data;
  const b = await owner.post('/api/data/backups', {});
  assert.equal(b.ok, true, JSON.stringify(b.error));
  const n = (await srv.db.one('SELECT count(*)::int AS n FROM order_holds WHERE order_id = $1', [a.id])).n;
  const r = await owner.post(`/api/data/backups/${b.data.id}/restore`, { confirm: 'RESTORE' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const after = (await srv.db.one('SELECT count(*)::int AS n FROM order_holds h JOIN orders o ON o.id = h.order_id WHERE o.number = $1', [a.number])).n;
  assert.equal(after, n);
  assert.equal((await sell(it.id)).error.code, 'HELD', 'still held after the restore');
});
