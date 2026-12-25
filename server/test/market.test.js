'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
let srv; let admin; let partner; let pBiz; let aBiz;

test.before(async () => {
  srv = await startServer();
  admin = new Client2(srv.base);
  aBiz = (await register(srv, admin, 'admin@example.com', 'Admin', '369numis')).business;
});
test.after(async () => { await srv.stop(); });

const item = (c, name, price) => c.post('/api/items', { name, salePrice: price, openingStock: 1 });

test('plans: admin makes plans; anyone sees them under "Become a partner"', async () => {
  const basic = await admin.post('/api/admin/plans', { name: 'Basic', price: 499, days: 30, maxProducts: 2, features: 'Own shop page\nUp to 2 products', sort: 1 });
  assert.equal(basic.status, 200, JSON.stringify(basic));
  assert.deepEqual(basic.data.features, ['Own shop page', 'Up to 2 products']);
  await admin.post('/api/admin/plans', { name: 'Pro', price: 1999, days: 365, maxProducts: 0, features: ['No product limit', 'Top of the home page'], highlight: true, sort: 2 });
  await admin.post('/api/admin/plans', { name: 'Old', price: 1, days: 1, active: false });
  const pub = await new Client2(srv.base).get('/api/market/plans');
  assert.deepEqual(pub.data.plans.map((p) => p.name), ['Basic', 'Pro'], 'hidden plans are not shown');
  assert.equal(pub.data.plans[1].highlight, true);
  assert.equal((await new Client2(srv.base).get('/api/admin/plans')).status, 401);
});

test('partner registers with a plan; admin approves and the plan starts', async () => {
  const plans = (await new Client2(srv.base).get('/api/market/plans')).data.plans;
  partner = new Client2(srv.base);
  const s = await partner.post('/api/auth/otp/send', { email: 'dealer@example.com', purpose: 'register', name: 'Ravi', businessName: 'Ravi Coins', planId: plans[0].id, consent: true });
  assert.equal(s.status, 200, JSON.stringify(s));
  const { lastCode } = require('./helpers');
  const m = await partner.post('/api/auth/otp/verify', { email: 'dealer@example.com', purpose: 'register', code: lastCode(srv.mailer, 'dealer@example.com') });
  assert.equal(m.data.partner.status, 'pending');
  const reqs = (await admin.get('/api/admin/partners?status=pending')).data;
  assert.equal(reqs[0].plan_name, 'Basic');
  const ok = await admin.post(`/api/admin/partners/${reqs[0].id}/approve`, { planId: plans[0].id, paid: true });
  assert.equal(ok.status, 200, JSON.stringify(ok));
  const me = (await partner.get('/api/auth/me')).data;
  pBiz = me.business;
  assert.ok(pBiz);
  const plan = (await partner.get('/api/plan')).data;
  assert.equal(plan.subscription.plan_name, 'Basic');
  assert.equal(plan.limit, 2);
  assert.equal(plan.subscription.days_left, 29);
  assert.equal(plan.subscription.paid, true);
});

test('product limit of the plan; the admin has no limit', async () => {
  assert.equal((await item(partner, 'Note A', 100)).status, 200);
  assert.equal((await item(partner, 'Note B', 300)).status, 200);
  const over = await item(partner, 'Note C', 50);
  assert.equal(over.status, 400);
  assert.match(over.error.message, /allows 2 products/);
  for (let k = 0; k < 4; k++) assert.equal((await item(admin, 'Coin ' + k, 10 + k)).status, 200);
  // partner asks for a bigger plan; admin sees the request and gives it
  const plans = (await partner.get('/api/plan')).data.plans;
  const pro = plans.find((p) => p.name === 'Pro');
  const r = await partner.post('/api/plan/request', { planId: pro.id, note: 'Need more' });
  assert.equal(r.data.request.plan_name, 'Pro');
  const mk = (await admin.get('/api/admin/market')).data;
  const row = mk.partners.find((b) => b.id === pBiz.id);
  assert.equal(row.request.plan_name, 'Pro');
  assert.equal(row.limit, 2);
  const sub = await admin.post(`/api/admin/businesses/${pBiz.id}/subscriptions`, { planId: pro.id, paid: false });
  assert.equal(sub.data.plan_name, 'Pro');
  assert.equal((await item(partner, 'Note C', 50)).status, 200, 'no limit on Pro');
  assert.equal((await partner.get('/api/plan')).data.request, null, 'request closed');
  assert.equal((await partner.get('/api/admin/market')).status, 403);
});

test('home page: every partner, admin order, hide a partner, preview, shop logo', async () => {
  assert.equal((await partner.put('/api/business/logo', { image: PNG })).status, 200);
  const pub = new Client2(srv.base);
  let m = (await pub.get('/api/market')).data;
  assert.equal(m.enabled, true);
  assert.equal(m.items.length, 7);
  assert.deepEqual(m.shops.map((s) => s.name), ['369numis', 'Ravi Coins'], 'oldest first');
  assert.ok(m.shops[1].logo);
  assert.equal(m.items[0].shop, m.shops[0].slug, 'partner order: admin shop first');
  const logo = await fetch(srv.base + m.shops[1].logo);
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get('content-type'), 'image/png');

  // preview a new order without saving
  const pv = (await admin.post('/api/admin/market/preview', { order: 'partner', ranks: [pBiz.id, aBiz.id] })).data;
  assert.equal(pv.items[0].shop, m.shops[1].slug);
  assert.equal((await pub.get('/api/market')).data.items[0].shop, m.shops[0].slug, 'not saved yet');
  const mixed = (await admin.post('/api/admin/market/preview', { order: 'mixed', ranks: [pBiz.id, aBiz.id] })).data.items;
  assert.notEqual(mixed[0].shop, mixed[1].shop, 'mixed takes one from each partner in turn');

  // save: partner first
  assert.equal((await admin.put('/api/admin/market', { order: 'partner', ranks: [pBiz.id, aBiz.id] })).status, 200);
  m = (await pub.get('/api/market')).data;
  assert.equal(m.shops[0].name, 'Ravi Coins');
  assert.equal(m.items[0].shop, m.shops[0].slug);
  // hide the partner
  await admin.put('/api/admin/market', { hidden: [pBiz.id] });
  m = (await pub.get('/api/market')).data;
  assert.deepEqual(m.shops.map((s) => s.name), ['369numis']);
  assert.equal(m.items.length, 4);
  await admin.put('/api/admin/market', { hidden: [] });
  assert.equal((await pub.get('/api/market')).data.items.length, 7);
});

test('expired plan: products hidden only when the admin turns that on; report', async () => {
  const db = require('../src/db');
  await db.q(`UPDATE subscriptions SET starts_on = current_date - 60, ends_on = current_date - 9 WHERE business_id = $1`, [pBiz.id]); // past the 7 grace days
  const pub = new Client2(srv.base);
  assert.equal((await pub.get('/api/market')).data.items.length, 7);
  await admin.put('/api/admin/market', { hideExpired: true });
  assert.equal((await pub.get('/api/market')).data.items.length, 4);
  const st = (await partner.get('/api/plan')).data;
  assert.equal(st.subscription.expired, true);
  assert.equal(st.hiddenWhenExpired, true);
  await admin.put('/api/admin/market', { hideExpired: false, defaultLimit: 1 });
  assert.equal((await item(partner, 'Note D', 5)).status, 400, 'no plan in force: the default limit applies');

  const rep = (await admin.get('/api/admin/partners-report')).data;
  assert.equal(rep.totals.partners, 1);
  assert.equal(rep.totals.expired, 1);
  assert.equal(rep.totals.products, 7);
  assert.equal(rep.totals.plan_paid, 499);
  const ravi = rep.partners.find((b) => b.name === 'Ravi Coins');
  assert.equal(ravi.over_limit, true);
  assert.equal(ravi.plan.live, false);
  assert.ok(rep.months.length >= 1);
});

test('plan with partners is hidden, not deleted', async () => {
  const plans = (await admin.get('/api/admin/plans')).data;
  const basic = plans.find((p) => p.name === 'Basic');
  const d = await admin.del(`/api/admin/plans/${basic.id}`);
  assert.equal(d.data.hidden, true);
  const old = plans.find((p) => p.name === 'Old');
  assert.equal((await admin.del(`/api/admin/plans/${old.id}`)).data.hidden, false);
  assert.deepEqual((await admin.get('/api/admin/plans')).data.map((p) => p.name).sort(), ['Basic', 'Pro']);
});
