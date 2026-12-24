'use strict';
/* Market intelligence: labelled prices with sources, value ranges, similar recent sales, rarity/demand tags,
   an offer suggestion within limits; branch transfers; owner dashboard (cost hidden from roles that cannot see it). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let staff; let a; let b; let c; let shopA; let shopB;
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'intel@example.com', 'Indu', 'Intel Coins');
  assert.equal((await owner.post('/api/team/invite', { email: 'istaff@example.com', role: 'staff' })).status, 200);
  staff = new Client2(srv.base);
  await register(srv, staff, 'istaff@example.com', 'Sam', '');
  const mk = (x) => owner.post('/api/items', { itemType: 'banknote', country: 'India', denomination: '1 Rupee', salePrice: 2000, costPrice: 900, openingStock: 1, ...x }).then((r) => r.data);
  a = await mk({ name: '1 Rupee 1966 A' });
  b = await mk({ name: '1 Rupee 1966 B' });
  c = await mk({ name: '10 Rupees 1970', denomination: '10 Rupees' });
  shopA = (await owner.post('/api/items/places', { name: 'Jaipur shop', kind: 'branch' })).data.id;
  shopB = (await owner.post('/api/items/places', { name: 'Delhi shop', kind: 'branch' })).data.id;
});
test.after(() => srv.stop());

test('prices are labelled and sourced; ranges, similar sales and signals', async () => {
  assert.equal((await staff.post(`/api/items/intel/${a.id}/prices`, { kind: 'confirmed_sale', amount: 1800 })).status, 400, 'a source is required');
  assert.equal((await staff.post(`/api/items/intel/${a.id}/prices`, { kind: 'confirmed_sale', amount: 1800, source: 'Auction', observedOn: '2999-01-01' })).status, 400, 'no future dates');
  await staff.post(`/api/items/intel/${a.id}/prices`, { kind: 'confirmed_sale', amount: 1800, source: 'Mumbai auction, lot 52', sourceUrl: 'https://example.com/lot52' });
  await staff.post(`/api/items/intel/${a.id}/prices`, { kind: 'estimate', amount: 2500, source: 'Dealer price list' });
  // a sale of a similar piece (same type, country, denomination)
  await owner.post('/api/txns', { type: 'sale', partyName: 'Walk-in', lines: [{ itemId: b.id, qty: 1, rate: 2100 }], paid: 2100 });
  await owner.post('/api/txns', { type: 'sale', partyName: 'Walk-in', lines: [{ itemId: c.id, qty: 1, rate: 9000 }], paid: 9000 });
  const m = (await staff.get(`/api/items/intel/${a.id}`)).data;
  assert.deepEqual(m.history.map((x) => x.kind).sort(), ['confirmed_sale', 'estimate']);
  assert.ok(m.history.every((x) => x.source));
  assert.deepEqual(m.range.confirmed, { low: 1800, high: 1800, count: 1 });
  assert.equal(m.range.estimate.high, 2500);
  assert.equal(m.similar.length, 1, 'the 10 rupee note is not similar'); assert.equal(m.similar[0].name, '1 Rupee 1966 B'); assert.equal(m.similar[0].kind, 'confirmed_sale');
  assert.equal((await owner.get(`/api/items/intel/${a.id}`)).data.item.costPrice, 900);
  assert.equal(m.signals.daysInStock, 0);
  // tags
  assert.equal((await staff.put(`/api/items/intel/${a.id}/tags`, { rarity: 'legendary' })).status, 400);
  assert.equal((await staff.put(`/api/items/intel/${a.id}/tags`, { rarity: 'scarce', demand: 'high' })).data.item.rarity, 'scarce');
  // staff cannot delete a price; a manager can
  const pid = m.history[0].id;
  assert.equal((await staff.del(`/api/items/intel/${a.id}/prices/${pid}`)).status, 403);
  assert.equal((await owner.del(`/api/items/intel/${a.id}/prices/${pid}`)).data.history.length, 1);
});

test('offer suggestion for one product follows its age and the limits; the owner still approves', async () => {
  await srv.db.q(`UPDATE items SET acquired_on = CURRENT_DATE - 400 WHERE id = $1`, [a.id]);
  await owner.put('/api/items/offers/limits', { maxDiscount: 20, minMargin: 15 });
  const r = (await owner.post(`/api/items/intel/${a.id}/suggest-offer`, {})).data;
  assert.equal(r.made, 1);
  assert.equal(r.view.offer.status, 'pending'); assert.equal(r.view.offer.source, 'ageing');
  assert.ok(Number(r.view.offer.price_after) >= 900 / 0.85 - 0.01, 'never below the margin floor');
  assert.equal((await staff.post(`/api/items/intel/${a.id}/suggest-offer`, {})).status, 403);
});

test('branch transfer: on the way, receive moves pieces; missing ones stay and are reported; no double sending', async () => {
  const d = await owner.post('/api/items', { name: 'Transfer coin', salePrice: 500, openingStock: 1, placeId: shopA });
  const e = await owner.post('/api/items', { name: 'Transfer note', salePrice: 700, openingStock: 1, placeId: shopA });
  const t = await staff.post('/api/items/transfers', { toPlace: shopB, itemIds: [d.data.id, e.data.id], note: 'For the Delhi fair' });
  assert.equal(t.ok, true, JSON.stringify(t));
  assert.equal(t.data.status, 'in_transit'); assert.equal(t.data.number, 'TR-0001'); assert.equal(t.data.from_name, 'Jaipur shop');
  assert.equal((await staff.post('/api/items/transfers', { toPlace: shopB, itemIds: [d.data.id] })).status, 409, 'already on the way');
  const got = (await staff.post(`/api/items/transfers/${t.data.id}/receive`, { missing: [e.data.id] })).data;
  assert.equal(got.status, 'received');
  const at = Object.fromEntries(got.lines.map((l) => [l.name, l.now_at]));
  assert.equal(at['Transfer coin'], 'Delhi shop'); assert.equal(at['Transfer note'], 'Jaipur shop');
  assert.ok(await srv.db.one(`SELECT 1 FROM notifications WHERE title LIKE '%Transfer arrived with pieces missing%'`));
  assert.equal((await staff.post(`/api/items/transfers/${t.data.id}/receive`, {})).status, 409, 'closed');
  const hist = await srv.db.many(`SELECT source FROM item_versions WHERE item_id = $1 ORDER BY id DESC LIMIT 1`, [d.data.id]);
  assert.match(hist[0].source, /transfer TR-0001/);
  assert.equal((await staff.post('/api/items/transfers', { toPlace: shopB, itemIds: [d.data.id] })).status, 400, 'already there');
});

test('owner dashboard: stock by place, ageing, sales, leads and to-dos; staff cannot open it; cost only for owner', async () => {
  const d = (await owner.get('/api/dashboard/owner')).data;
  assert.ok(d.byPlace.some((p) => p.place === 'Delhi shop'));
  assert.ok(d.byPlace[0].cost_value !== undefined);
  assert.ok(d.ageing.some((x) => x.bucket === 'over a year'));
  assert.equal(Number(d.sales.d30), 11100);
  assert.equal(typeof d.counts.need_price_check, 'number');
  assert.equal((await staff.get('/api/dashboard/owner')).status, 403);
});
