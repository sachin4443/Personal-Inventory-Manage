'use strict';
/* Collector features:
   - new product fields (catalogue ref, condition note, genuine, provenance, one of a kind, offers ok) saved and shown in the shop;
   - saved searches / wantlist: signed-in only, matches now, alert on a new match and on a price drop (once each);
   - My Collection: delivered orders come in by themselves, manual pieces, stats, share link shows no prices or personal details;
   - make an offer: limits, seller accept / counter / decline, accepted price used once at checkout (one piece);
   - questions: asked by signed-in people, shown only once answered, hidden ones never;
   - badges / loyalty from real orders; early access holds new pieces for loyal collectors when switched on. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let admin; let buyer; let other; const ids = {};
const ORDER = { name: 'Mohan', phone: '9876500000', address: '12 MI Road, Jaipur, Rajasthan 302001' };

test.before(async () => {
  srv = await startServer();
  admin = new Client2(srv.base);
  await register(srv, admin, 'admin@example.com', 'Admin', 'Sita Coins');
  await admin.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  ids.a = (await admin.post('/api/items', { name: '10 Rupees 1975 Deshmukh', salePrice: 1000, openingStock: 1, inShop: true, country: 'India', governor: 'C. D. Deshmukh', yearSeries: '1975',
    catalogRef: 'Pick 60a', conditionNote: 'Two pinholes at left', genuine: true, provenance: 'From an old Jaipur collection', oneOfAKind: true, offersOk: true })).data.id;
  ids.b = (await admin.post('/api/items', { name: '1 Rupee 1940 George VI', salePrice: 900, openingStock: 3, inShop: true, country: 'India', itemType: 'coin', ruler: 'George VI', metal: 'Silver' })).data.id;
  buyer = new Client2(srv.base);
  await buyer.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan', phone: '9876500000' });
  other = new Client2(srv.base);
  await other.post('/api/auth/customer/register', { email: 'other@example.com', name: 'Asha', phone: '9876511111' });
});
test.after(() => srv.stop());

test('product fields are saved and shown in the shop and the home list', async () => {
  const it = (await admin.get(`/api/items/${ids.a}`)).data;
  assert.equal(it.catalog_ref, 'Pick 60a');
  assert.equal(it.genuine, true);
  assert.equal(it.one_of_a_kind, true);
  assert.ok(it.listed_at, 'listed time set when it went into the shop');
  const p = (await new Client2(srv.base).get(`/api/shop/sita-coins/items/${ids.a}`)).data.item;
  assert.equal(p.condition_note, 'Two pinholes at left');
  assert.equal(p.provenance, 'From an old Jaipur collection');
  assert.equal(p.offers_ok, true);
  const m = (await new Client2(srv.base).get('/api/market')).data;
  const b = m.items.find((x) => x.id === ids.b);
  assert.equal(b.ruler, 'George VI');
  assert.equal(b.metal, 'Silver');
  assert.equal(b.item_type, 'coin');
});

test('saved searches and wantlist: signed-in only; alert for a new match and a price drop, once each', async () => {
  const anon = new Client2(srv.base);
  assert.equal((await anon.post('/api/collector/watches', { kind: 'search', query: { governor: 'Deshmukh' } })).status, 401);
  assert.equal((await buyer.post('/api/collector/watches', { kind: 'search', query: {} })).status, 400, 'nothing to save');
  const w = await buyer.post('/api/collector/watches', { kind: 'search', query: { governor: 'C. D. Deshmukh' } });
  assert.equal(w.ok, true, JSON.stringify(w.data));
  assert.equal(w.data.matchesNow, 1);
  const want = await buyer.post('/api/collector/watches', { kind: 'want', query: { q: '5 rupees 1938' }, label: '5 Rupees 1938' });
  assert.equal(want.ok, true);
  assert.equal((await buyer.post('/api/collector/watches', { kind: 'want', query: { q: '5 rupees 1938' } })).data.id, want.data.id, 'no duplicates');
  assert.equal((await other.get('/api/collector/watches')).data.list.length, 0, 'own list only');
  const C = require('../src/services/collector');
  await srv.db.q("UPDATE collector_watches SET last_check = now() - interval '1 minute'");
  let r = await C.watchAlerts('');
  assert.equal(r.sent, 0, 'pieces there when saved are not told again');
  // a new piece matching the wantlist
  ids.c = (await admin.post('/api/items', { name: '5 Rupees 1938 King George VI', salePrice: 2500, openingStock: 1, inShop: true })).data.id;
  r = await C.watchAlerts('');
  assert.equal(r.sent, 1);
  let n = await srv.db.many("SELECT title, link FROM notifications WHERE user_id = (SELECT id FROM users WHERE email = 'buyer@example.com') ORDER BY id");
  assert.match(n.at(-1).title, /New match for 5 Rupees 1938/);
  assert.equal(n.at(-1).link, `/shop/sita-coins/p/${ids.c}`);
  assert.equal((await C.watchAlerts('')).sent, 0, 'told once');
  // price drop on a piece the search found
  await srv.db.q("UPDATE collector_watches SET last_check = now() - interval '1 minute'");
  await admin.put(`/api/items/${ids.a}`, { salePrice: 800 });
  r = await C.watchAlerts('');
  assert.equal(r.sent, 1);
  n = await srv.db.many("SELECT title FROM notifications WHERE user_id = (SELECT id FROM users WHERE email = 'buyer@example.com') ORDER BY id");
  assert.match(n.at(-1).title, /Price drop/);
  // alert off: nothing
  await buyer.put(`/api/collector/watches/${want.data.id}`, { alert: false });
  const f = (await buyer.get('/api/collector/following')).data;
  assert.ok(f.keys.includes(`sita-coins:${ids.c}`) && f.keys.includes(`sita-coins:${ids.a}`));
  assert.equal((await buyer.del(`/api/collector/watches/${w.data.id}`)).ok, true);
});

test('make an offer: limits, counter and accept; the price is used once at checkout', async () => {
  const anon = new Client2(srv.base);
  assert.equal((await anon.post('/api/collector/offers', { shop: 'sita-coins', itemId: ids.a, amount: 700 })).status, 401);
  assert.equal((await buyer.post('/api/collector/offers', { shop: 'sita-coins', itemId: ids.b, amount: 700 })).status, 400, 'seller does not take offers on b');
  assert.equal((await buyer.post('/api/collector/offers', { shop: 'sita-coins', itemId: ids.a, amount: 300 })).status, 400, 'below half');
  assert.equal((await buyer.post('/api/collector/offers', { shop: 'sita-coins', itemId: ids.a, amount: 800 })).status, 400, 'not below the price');
  const o = await buyer.post('/api/collector/offers', { shop: 'sita-coins', itemId: ids.a, amount: 600, message: 'Would you take 600?' });
  assert.equal(o.ok, true, JSON.stringify(o.data));
  assert.equal((await buyer.post('/api/collector/offers', { shop: 'sita-coins', itemId: ids.a, amount: 650 })).status, 409, 'one waiting offer per piece');
  const bids = (await admin.get('/api/bids')).data;
  assert.equal(bids.offers[0].amount, 600);
  assert.equal(bids.offers[0].buyer, 'Mohan');
  assert.ok([403, 404].includes((await other.get('/api/bids')).status), 'customers cannot see offers received');
  assert.equal((await admin.post(`/api/bids/offers/${o.data.id}`, { action: 'counter', counter: 900 })).status, 400, 'counter below the shop price');
  assert.equal((await admin.post(`/api/bids/offers/${o.data.id}`, { action: 'counter', counter: 700, reply: 'Best I can do' })).ok, true);
  assert.equal((await other.post(`/api/collector/offers/${o.data.id}/accept`)).status, 404, 'not theirs');
  assert.equal((await buyer.post(`/api/collector/offers/${o.data.id}/accept`)).ok, true);
  const mine = (await buyer.get('/api/collector/offers')).data.list[0];
  assert.equal(mine.status, 'accepted');
  assert.equal(mine.amount, 700);
  // checkout: one piece at 700
  const ord = await buyer.post('/api/shop/sita-coins/orders', { lines: [{ itemId: ids.a, qty: 1 }], ...ORDER });
  assert.equal(ord.ok, true, JSON.stringify(ord.data));
  const row = await srv.db.one('SELECT lines, items_total FROM orders WHERE id = $1', [ord.data.id || ord.data.order.id]);
  assert.equal(Number(row.lines[0].rate), 700);
  assert.equal((await buyer.get('/api/collector/offers')).data.list[0].status, 'used');
});

test('questions: shown only once answered; hidden ones never', async () => {
  const anon = new Client2(srv.base);
  assert.equal((await anon.post('/api/collector/questions', { shop: 'sita-coins', itemId: ids.b, question: 'Is the rim original?' })).status, 401);
  assert.equal((await buyer.post('/api/collector/questions', { shop: 'sita-coins', itemId: ids.b, question: 'Rim?' })).status, 400);
  assert.equal((await buyer.post('/api/collector/questions', { shop: 'sita-coins', itemId: ids.b, question: 'Is the rim original, no filing?' })).ok, true);
  assert.equal((await other.post('/api/collector/questions', { shop: 'sita-coins', itemId: ids.b, question: 'Spam spam spam spam' })).ok, true);
  assert.equal((await anon.get(`/api/collector-public/questions/sita-coins/${ids.b}`)).data.list.length, 0, 'nothing shown before an answer');
  const qs = (await admin.get('/api/bids')).data.questions;
  const real = qs.find((q) => /rim/.test(q.question));
  const spam = qs.find((q) => /Spam/.test(q.question));
  assert.equal((await admin.post(`/api/bids/questions/${real.id}`, { answer: 'Yes, original rim, no filing.' })).ok, true);
  assert.equal((await admin.post(`/api/bids/questions/${spam.id}`, { hide: true })).ok, true);
  const pub = (await anon.get(`/api/collector-public/questions/sita-coins/${ids.b}`)).data.list;
  assert.equal(pub.length, 1);
  assert.equal(pub[0].answer, 'Yes, original rim, no filing.');
  assert.equal(pub[0].by, 'Sita Coins');
  assert.equal(pub[0].asker, undefined, 'the asker is not shown');
});

test('My Collection: delivered orders come in, manual pieces, share link without prices', async () => {
  await srv.db.q(`UPDATE orders SET status = 'delivered', delivered_at = now() WHERE user_id = (SELECT id FROM users WHERE email = 'buyer@example.com')`);
  let c = (await buyer.get('/api/collector/collection')).data;
  assert.equal(c.list.length, 1, 'the delivered purchase');
  assert.equal(c.list[0].source, 'purchase');
  assert.equal(c.list[0].paid, 700);
  assert.equal(c.list[0].catalogRef, 'Pick 60a');
  assert.equal((await buyer.post('/api/collector/collection', { country: 'India' })).status, 400, 'a name is needed');
  const man = await buyer.post('/api/collector/collection', { name: '2 Annas 1918', itemType: 'coin', country: 'India', paid: 150, estValue: 300 });
  assert.equal(man.ok, true, JSON.stringify(man.data));
  await buyer.post('/api/collector/collection', { name: '100 Rupees 1949 Ashoka', status: 'wanted' });
  c = (await buyer.get('/api/collector/collection')).data;
  assert.equal(c.stats.owned, 2);
  assert.equal(c.stats.wanted, 1);
  assert.equal(c.stats.paid, 850);
  assert.equal((await other.get('/api/collector/collection')).data.list.length, 0, 'private');
  assert.equal((await other.put(`/api/collector/collection/${man.data.id}`, { note: 'x' })).status, 404);
  const sh = (await buyer.put('/api/collector/collection/share', { on: true })).data.showcase;
  assert.match(sh, /^\/c\/[A-Za-z0-9_-]+$/);
  const pub = (await new Client2(srv.base).get('/api/collector-public/showcase/' + sh.slice(3))).data;
  assert.equal(pub.owner, 'Mohan');
  assert.equal(pub.count, 2);
  assert.ok(!JSON.stringify(pub).includes('700') && !JSON.stringify(pub).includes('buyer@example.com'), 'no prices or email');
  await buyer.put('/api/collector/collection/share', { on: false });
  assert.equal((await new Client2(srv.base).get('/api/collector-public/showcase/' + sh.slice(3))).status, 404);
  // a bought piece removed stays removed after the next sync
  await buyer.del(`/api/collector/collection/${c.list.find((x) => x.source === 'purchase').id}`);
  assert.equal((await buyer.get('/api/collector/collection')).data.stats.owned, 1);
});

test('badges and early access from real orders', async () => {
  const st = (await buyer.get('/api/collector/me')).data;
  assert.equal(st.verified, true, 'one delivered order');
  assert.equal(st.tier, 'bronze');
  assert.equal(st.milestones.find((m) => m.key === 'first').done, true);
  assert.equal((await other.get('/api/collector/me')).data.verified, false);
  // early access on: a brand-new piece waits for loyal collectors
  assert.equal((await admin.put('/api/admin/site', { earlyAccessHours: 24 })).ok, true, 'admin sets it');
  await new Promise((ok) => setTimeout(ok, 5100));
  const fresh = (await admin.post('/api/items', { name: 'Fresh piece', salePrice: 500, openingStock: 1, inShop: true })).data.id;
  const r = await other.post('/api/shop/sita-coins/orders', { lines: [{ itemId: fresh, qty: 1 }], ...ORDER });
  assert.equal(r.status, 400);
  assert.match(r.error.message, /loyal collectors can order it first/);
  await srv.db.q("UPDATE items SET listed_at = now() - interval '2 days' WHERE id = $1", [fresh]);
  assert.equal((await other.post('/api/shop/sita-coins/orders', { lines: [{ itemId: fresh, qty: 1 }], ...ORDER })).ok, true, 'open to all after the hours');
  await admin.put('/api/admin/site', { earlyAccessHours: 0 });
});

test('digest: only for people who asked, once a week', async () => {
  const C = require('../src/services/collector');
  assert.equal((await C.digest('')).sent, 0, 'nobody asked');
  assert.equal((await buyer.put('/api/collector/digest', { on: true })).data.digest, true);
  // the mailer in tests keeps mail in memory
  const r = await C.digest('');
  assert.equal(r.sent, 1);
  assert.equal((await C.digest('')).sent, 0, 'once a week');
});
