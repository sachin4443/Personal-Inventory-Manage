'use strict';
/* Smart offers: reason, price source and date on every offer; owner approval; limits that always hold;
   recheck flags offers whose price, cost or market data moved. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let manager; let bizId;
const SLUG = 'offer-coins';
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'offer@example.com', 'Om', 'Offer Coins');
  assert.equal((await owner.put('/api/business', { name: 'Offer Coins', shopSlug: SLUG })).ok, true);
  bizId = (await srv.db.one(`SELECT id FROM businesses WHERE name = 'Offer Coins'`)).id;
  assert.equal((await owner.post('/api/team/invite', { email: 'mgr@example.com', role: 'manager' })).status, 200);
  manager = new Client2(srv.base);
  await register(srv, manager, 'mgr@example.com', 'Mona', '');
});
test.after(() => srv.stop());

const item = async (b) => (await owner.post('/api/items', { salePrice: 1000, costPrice: 700, inShop: true, openingStock: 1, ...b })).data;
const shopPrice = async (id) => (await new Client2(srv.base).get(`/api/shop/${SLUG}/items/${id}`)).data.item;

test('limits: no discount above the maximum, never below the margin – by hand, in bulk, shop-wide and in the shop', async () => {
  const a = await item({ name: 'Limit note' });
  // no limits yet: an old 30% discount still works as before
  assert.equal((await owner.put(`/api/items/${a.id}`, { discountPct: 30 })).ok, true);
  assert.equal((await shopPrice(a.id)).price, 700);
  assert.equal((await manager.put('/api/items/offers/limits', { maxDiscount: 20, minMargin: 15 })).status, 403, 'owner only');
  assert.equal((await owner.put('/api/items/offers/limits', { maxDiscount: 20, minMargin: 15, recheckDays: 30 })).ok, true);
  // the live price obeys the new limits at once: 20% max → 800, and 700/0.85 = 824 floor → 824
  const p = await shopPrice(a.id);
  assert.equal(p.price, 824); assert.equal(p.mrp, 1000);
  assert.equal(p._floor, undefined, 'the floor (and so the cost) never reaches the shop');
  assert.equal(p.cost_price, undefined);
  const bad1 = await owner.put(`/api/items/${a.id}`, { discountPct: 25 });
  assert.equal(bad1.status, 400); assert.equal(bad1.error.code, 'OFFER_LIMIT');
  const bad2 = await owner.put(`/api/items/${a.id}`, { discountPct: 18 });
  assert.equal(bad2.status, 400); assert.match(bad2.error.message, /margin/);
  assert.equal((await owner.put(`/api/items/${a.id}`, { discountPct: 10 })).ok, true);
  assert.equal((await owner.post('/api/items/bulk-update', { ids: [a.id], set: { discountPct: 19 } })).status, 400);
  assert.equal((await owner.put('/api/business/offer', { pct: 30, label: 'Big sale' })).status, 400);
  // a shop order is billed at the limited price
  await owner.put(`/api/items/${a.id}`, { discountPct: 0 });
  assert.equal((await owner.put('/api/business/offer', { pct: 20, label: 'Sale' })).ok, true);
  assert.equal((await shopPrice(a.id)).price, 824, 'shop-wide 20% would give 800: the margin floor wins');
  const buyer = new Client2(srv.base);
  await buyer.post('/api/auth/customer/register', { email: 'ob@example.com', name: 'Ola', phone: '9876500031' });
  const o = await buyer.post(`/api/shop/${SLUG}/orders`, { lines: [{ itemId: a.id, qty: 1 }], name: 'Ola', phone: '9876500031', address: 'Jaipur' });
  assert.equal(Number(o.data.total), 824);
  await owner.put('/api/business/offer', { on: false });
});

test('suggestions carry reason, source and date; only the owner approves; approval sets the discount', async () => {
  const m = await item({ name: 'Market note', salePrice: 2000, costPrice: 1000 });
  await srv.db.q(`INSERT INTO price_checks(business_id, item_id, found, low, high, typical, confidence, matches, note, by, our_price, checked_at)
    VALUES ($1,$2,true,1600,1900,1700,'medium',$3,'','Gemini',2000, now() - interval '2 days')`, [bizId, m.id, JSON.stringify([{ title: 'Similar note', url: 'https://example.com/x', price: 1700 }])]);
  const old = await item({ name: 'Old note', salePrice: 1000, costPrice: 500 });
  await srv.db.q(`UPDATE items SET acquired_on = CURRENT_DATE - 400 WHERE id = $1`, [old.id]);
  const s = await manager.post('/api/items/offers/suggest', {});
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.ok(s.data.made >= 2);
  const list = (await manager.get('/api/items/offers?status=pending')).data.list;
  const mp = list.find((x) => x.item_id === m.id); const op = list.find((x) => x.item_id === old.id);
  assert.equal(mp.source, 'market'); assert.equal(Number(mp.pct), 15, '2000→1700 is 15%, within the 20% cap');
  assert.match(mp.reason, /₹1,700/); assert.match(mp.reason, /Estimate, checked/); assert.ok(mp.source_date);
  assert.equal(mp.source_detail.label, 'estimate'); assert.equal(mp.source_detail.matches[0].url, 'https://example.com/x');
  assert.equal(op.source, 'ageing'); assert.match(op.reason, /In stock for 400 days/); assert.equal(Number(op.pct), 10);
  // suggesting again makes no duplicates
  assert.equal((await manager.post('/api/items/offers/suggest', {})).data.made, 0);
  // a manager cannot approve
  assert.equal((await manager.post(`/api/items/offers/${mp.id}/approve`, {})).status, 403);
  assert.equal((await owner.post(`/api/items/offers/${mp.id}/approve`, {})).ok, true);
  assert.equal(Number((await owner.get(`/api/items/${m.id}`)).data.discount_pct), 15);
  assert.equal((await shopPrice(m.id)).price, 1700);
  assert.equal((await manager.post(`/api/items/offers/${op.id}/reject`, { note: 'Keep the price' })).ok, true);
  assert.equal(Number((await owner.get(`/api/items/${old.id}`)).data.discount_pct), 0);
  // manual proposal needs a reason and passes the limits
  const n = await item({ name: 'Manual note', salePrice: 1000, costPrice: 800 });
  assert.equal((await manager.post('/api/items/offers', { itemId: n.id, pct: 10 })).status, 400, 'reason required');
  assert.equal((await manager.post('/api/items/offers', { itemId: n.id, pct: 10, reason: 'Festival' })).status, 400, 'margin limit');
  assert.equal((await manager.post('/api/items/offers', { itemId: n.id, pct: 5, reason: 'Festival week' })).ok, true);
});

test('recheck flags changed price or market data; a hand change ends the offer; results count sales', async () => {
  const a = await item({ name: 'Recheck note', salePrice: 2000, costPrice: 1000 });
  const b = await item({ name: 'Recheck note 2', salePrice: 2000, costPrice: 1000 });
  for (const it of [a, b]) {
    await srv.db.q(`INSERT INTO price_checks(business_id, item_id, found, low, high, typical, confidence, matches, note, by, our_price, checked_at)
      VALUES ($1,$2,true,1700,1900,1800,'medium','[]','','Gemini',2000, now() - interval '1 day')`, [bizId, it.id]);
  }
  await manager.post('/api/items/offers/suggest', {});
  const list = (await owner.get('/api/items/offers?status=pending')).data.list;
  const pa = list.find((x) => x.item_id === a.id); const pb = list.find((x) => x.item_id === b.id);
  await owner.post(`/api/items/offers/${pa.id}/approve`, {}); await owner.post(`/api/items/offers/${pb.id}/approve`, {});
  // market moves for a; nothing for b
  await srv.db.q(`UPDATE price_checks SET typical = 1400, checked_at = now() WHERE item_id = $1`, [a.id]);
  const r = (await manager.post('/api/items/offers/recheck', {})).data;
  assert.ok(r.flagged >= 1);
  const ra = (await owner.get('/api/items/offers?status=review')).data.list.find((x) => x.item_id === a.id);
  assert.match(ra.review_reason, /moved from ₹1,800 to ₹1,400/);
  assert.equal((await owner.get('/api/items/offers?status=approved')).data.list.some((x) => x.item_id === b.id), true);
  // sale counted in results
  await owner.post('/api/txns', { type: 'sale', partyName: 'Result buyer', lines: [{ itemId: b.id, qty: 1, rate: 1800 }] });
  const rb = (await owner.get('/api/items/offers?status=approved')).data.list.find((x) => x.item_id === b.id);
  assert.equal(Number(rb.sold_qty), 1); assert.equal(Number(rb.sold_amount), 1800);
  // a discount changed by hand ends the offer
  assert.equal((await owner.put(`/api/items/${a.id}`, { discountPct: 5 })).ok, true);
  const ea = (await owner.get('/api/items/offers?status=ended')).data.list.find((x) => x.item_id === a.id);
  assert.match(ea.decide_note, /by hand/);
  // the daily recheck runs once a day and tells the owner
  await srv.db.q(`UPDATE offer_proposals SET rechecked_at = now() - interval '40 days' WHERE business_id = $1 AND status = 'approved'`, [bizId]);
  await srv.db.q(`UPDATE items SET sale_price = 2100 WHERE id IN (SELECT item_id FROM offer_proposals WHERE business_id = $1 AND status = 'approved')`, [bizId]);
  await require('../src/services/offerplans').dailyRecheck();
  await require('../src/services/offerplans').dailyRecheck();
  const n = await srv.db.many(`SELECT n.title FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email = 'offer@example.com' AND n.title LIKE '%offer(s) need review'`);
  assert.equal(n.length, 1);
});
