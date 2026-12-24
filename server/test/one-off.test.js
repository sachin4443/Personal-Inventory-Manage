'use strict';
/* Phase 2 step 2: a one-off piece (not a "quantity item") has stock 0 or 1 and is never sold twice – in a bill,
   a shop invoice, a stock adjustment or an import – and two sales at the same moment cannot both win. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner;
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'oo@example.com', 'Ravi', 'One Off Coins');
});
test.after(() => srv.stop());

const item = async (b) => (await owner.post('/api/items', { salePrice: 100, ...b })).data;
const sell = (id, extra = {}) => owner.post('/api/txns', { type: 'sale', paid: 100, lines: [{ itemId: id, qty: 1, rate: 100 }], ...extra });
const stock = async (id) => Number((await owner.get(`/api/items/${id}`)).data.stock);

test('opening stock above 1 makes a quantity item; a single piece is a one-off', async () => {
  assert.equal((await item({ name: 'Single', openingStock: 1 })).quantity_item, false);
  assert.equal((await item({ name: 'Bundle', openingStock: 5 })).quantity_item, true);
  assert.equal((await item({ name: 'Chosen', openingStock: 1, quantityItem: true })).quantity_item, true);
  // a purchase that quick-adds a new product with 10 of it
  const p = await owner.post('/api/txns', { type: 'purchase', paid: 100, lines: [{ itemName: 'Ten bags', qty: 10, rate: 10 }] });
  assert.equal(p.ok, true, JSON.stringify(p.error));
  const added = (await owner.get('/api/items?q=Ten%20bags')).data[0];
  assert.equal(added.quantity_item, true);
  assert.equal(Number(added.stock), 10);
});

test('a sold piece cannot be sold again, even with "save anyway"', async () => {
  const it = await item({ name: '1943 One Anna', openingStock: 1 });
  assert.equal((await sell(it.id)).ok, true);
  assert.equal(await stock(it.id), 0);
  for (const extra of [{}, { allowNegative: true }]) {
    const r = await sell(it.id, extra);
    assert.equal(r.status, 409);
    assert.equal(r.error.code, 'SOLD');
    assert.match(r.error.message, /already sold/);
  }
  // the same piece twice on one bill
  const two = await item({ name: 'Two lines', openingStock: 1 });
  const r = await owner.post('/api/txns', { type: 'sale', paid: 200, lines: [{ itemId: two.id, qty: 1, rate: 100 }, { itemId: two.id, qty: 1, rate: 100 }] });
  assert.equal(r.status, 409);
  assert.equal(await stock(two.id), 1, 'nothing changed');
  // a quantity item still offers "save anyway" (old behaviour kept)
  const q = await item({ name: 'Common coin', openingStock: 2 });
  const short = await owner.post('/api/txns', { type: 'sale', paid: 300, lines: [{ itemId: q.id, qty: 3, rate: 100 }] });
  assert.equal(short.error.extra.code, 'STOCK');
});

test('five sales of the same piece at the same moment: exactly one wins', async () => {
  const it = await item({ name: 'Fancy 786786', openingStock: 1 });
  const before = (await owner.get('/api/txns?type=sale')).data.length;
  const out = await Promise.all([1, 2, 3, 4, 5].map(() => sell(it.id, { allowNegative: true })));
  assert.equal(out.filter((r) => r.ok).length, 1, JSON.stringify(out.map((r) => r.status)));
  assert.ok(out.filter((r) => !r.ok).every((r) => r.status === 409));
  assert.equal(await stock(it.id), 0);
  assert.equal((await owner.get('/api/txns?type=sale')).data.length, before + 1);
});

test('a one-off cannot get a second copy by purchase, adjustment or edit; quantity item can be switched', async () => {
  const it = await item({ name: 'Unique note', openingStock: 1 });
  const p = await owner.post('/api/txns', { type: 'purchase', paid: 50, lines: [{ itemId: it.id, qty: 1, rate: 50 }] });
  assert.equal(p.status, 409);
  assert.equal(p.error.code, 'ONE_OFF');
  assert.match(p.error.message, /Quantity item/);
  assert.equal((await owner.post(`/api/items/${it.id}/adjust`, { qty: 1 })).status, 409);
  assert.equal((await owner.post(`/api/items/${it.id}/adjust`, { qty: -1, reason: 'Lost' })).ok, true);
  assert.equal((await owner.post(`/api/items/${it.id}/adjust`, { qty: -1 })).error.code, 'SOLD', 'cannot go below 0');
  assert.equal(await stock(it.id), 0);
  // turning on "quantity item" allows more
  assert.equal((await owner.put(`/api/items/${it.id}`, { name: 'Unique note', quantityItem: true })).ok, true);
  assert.equal((await owner.post(`/api/items/${it.id}/adjust`, { qty: 3 })).ok, true);
  // and it cannot go back to one-off while it has 3
  const back = await owner.put(`/api/items/${it.id}`, { name: 'Unique note', quantityItem: false });
  assert.equal(back.status, 409);
  assert.equal(back.error.code, 'QUANTITY_ITEM');
  assert.equal((await owner.post(`/api/items/${it.id}/adjust`, { qty: -2 })).ok, true);
  assert.equal((await owner.put(`/api/items/${it.id}`, { name: 'Unique note', quantityItem: false })).ok, true, 'at 1 it can');
});

test('deleting or editing a bill keeps the rule: the sale comes back, a sold purchase cannot be deleted', async () => {
  const p = await owner.post('/api/txns', { type: 'purchase', paid: 50, lines: [{ itemName: 'Bought one', qty: 1, rate: 50 }] });
  const id = (await owner.get('/api/items?q=Bought%20one')).data[0].id;
  assert.equal(await stock(id), 1);
  const s = (await sell(id)).data;
  assert.equal((await owner.del(`/api/txns/${p.data.id}`)).status, 409, 'the piece bought on it is already sold');
  assert.equal((await owner.put(`/api/txns/${s.id}`, { paid: 120, lines: [{ itemId: id, qty: 1, rate: 120 }] })).ok, true, 'editing the sale works');
  assert.equal(await stock(id), 0);
  assert.equal((await owner.del(`/api/txns/${s.id}`)).ok, true);
  assert.equal(await stock(id), 1, 'deleting the sale puts it back');
});

test('shop: a sold piece cannot be ordered, and an order whose piece was sold meanwhile cannot be invoiced', async () => {
  await owner.put('/api/business', { name: 'One Off Coins', shopSlug: 'one-off-coins' });
  const it = await item({ name: 'Shop note', openingStock: 1 });
  const customer = new Client2(srv.base);
  assert.equal((await customer.post('/api/auth/customer/register', { email: 'buy@example.com', name: 'Mohan', phone: '9876500001' })).ok, true);
  const o = await customer.post('/api/shop/one-off-coins/orders', { lines: [{ itemId: it.id, qty: 1 }], name: 'Mohan', phone: '9876500001', address: 'MI Road, Jaipur' });
  assert.equal(o.ok, true, JSON.stringify(o.error));
  const oid = (await owner.get('/api/orders')).data[0].id;
  await srv.db.q(`UPDATE order_holds SET until = now() - interval '1 second' WHERE order_id = $1`, [oid]); // its hold ran out (step 3)
  assert.equal((await sell(it.id)).ok, true, 'sold over the counter meanwhile');
  const inv = await owner.post(`/api/orders/${oid}/invoice`, { lines: [{ itemId: it.id, qty: 1, rate: 100 }], allowNegative: true });
  assert.equal(inv.status, 409);
  assert.equal(inv.error.code, 'SOLD');
  const again = await customer.post('/api/shop/one-off-coins/orders', { lines: [{ itemId: it.id, qty: 1 }], name: 'Mohan', phone: '9876500001', address: 'MI Road, Jaipur' });
  assert.equal(again.ok, false);
  assert.match(again.error.message, /sold out/);
});

test('import: a count above 1 marks the product a quantity item; 1 or 0 keeps it a one-off', async () => {
  const a = await item({ name: 'Imp A', code: 'IMP-A', openingStock: 1 });
  const b = await item({ name: 'Imp B', code: 'IMP-B', openingStock: 1 });
  const csv = ['item_id,name,qty', 'IMP-A,Imp A,4', 'IMP-B,Imp B,0', ',Imp C,3', ',Imp D,1'].join('\n');
  const r = await owner.post('/api/data/import/items?mode=update', csv);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const got = async (id) => (await owner.get(`/api/items/${id}`)).data;
  assert.equal((await got(a.id)).quantity_item, true);
  assert.equal(Number((await got(a.id)).stock), 4);
  assert.equal((await got(b.id)).quantity_item, false);
  assert.equal(Number((await got(b.id)).stock), 0);
  const list = (await owner.get('/api/items?q=Imp')).data;
  assert.equal(list.find((x) => x.name === 'Imp C').quantity_item, true);
  assert.equal(list.find((x) => x.name === 'Imp D').quantity_item, false);
});

test('existing products: the update marks those with more than 1 as quantity items', async () => {
  // simulate a product saved before this update, then run the migration's marking step again
  const it = await item({ name: 'Old count', openingStock: 1 });
  await srv.db.q('ALTER TABLE items DISABLE TRIGGER items_one_off');
  await srv.db.q('UPDATE items SET stock = 7 WHERE id = $1', [it.id]);
  await srv.db.q('ALTER TABLE items ENABLE TRIGGER items_one_off');
  const sql = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'migrations', '035_one_off.sql'), 'utf8');
  await srv.db.q(/^UPDATE items SET quantity_item.*;$/m.exec(sql)[0]);
  assert.equal((await owner.get(`/api/items/${it.id}`)).data.quantity_item, true);
});
