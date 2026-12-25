'use strict';
/* Customer profile & partner retention:
   - recently viewed is kept per account (members only), newest first, only live products;
   - address book: several addresses, one default that also fills users.address; PIN code + state checked;
   - "for you" inputs: recent, bought, wishlist;
   - free delivery: one site threshold (default ₹5000) used when the seller has none; the seller's own wins;
   - account deletion: blocked by open orders / owning a business; needs "DELETE" and a fresh confirm; removes the login
     and personal data, unlinks orders (kept for the seller), signs out;
   - partner plans: grace days keep the plan's limits, history and PDF statement, reminders at 7/3/1/0 days and end of grace (once each). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let admin; let buyer; let ids = {};
const ADDR = { pin: '302001', line: '12 MI Road', landmark: '', city: 'Jaipur', state: 'Rajasthan' };

test.before(async () => {
  srv = await startServer();
  admin = new Client2(srv.base);
  await register(srv, admin, 'admin@example.com', 'Admin', 'Sita Coins');
  await admin.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  for (const [k, name, price] of [['a', '10 Rupees 1975', 400], ['b', '1 Rupee 1940', 900], ['c', '5 Rupees 1938', 2500]]) {
    ids[k] = (await admin.post('/api/items', { name, salePrice: price, openingStock: 1, inShop: true })).data.id;
  }
  buyer = new Client2(srv.base);
  assert.equal((await buyer.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan', phone: '9876500000' })).ok, true);
});
test.after(() => srv.stop());

test('recently viewed: signed-in only, newest first, live products only', async () => {
  const anon = new Client2(srv.base);
  assert.equal((await anon.post('/api/me/recent', { shop: 'sita-coins', id: ids.a })).status, 401, 'nothing kept for signed-out visitors');
  assert.equal((await anon.get('/api/me/recent')).status, 401);
  for (const k of ['a', 'b', 'a']) assert.equal((await buyer.post('/api/me/recent', { shop: 'sita-coins', id: ids[k] })).data.ok, true);
  let r = (await buyer.get('/api/me/recent')).data;
  assert.deepEqual(r.map((x) => x.key), [`sita-coins:${ids.a}`, `sita-coins:${ids.b}`], 'newest first, no repeats');
  await admin.put(`/api/items/${ids.b}`, { inShop: false });
  r = (await buyer.get('/api/me/recent')).data;
  assert.deepEqual(r.map((x) => x.key), [`sita-coins:${ids.a}`], 'hidden products drop out');
  await admin.put(`/api/items/${ids.b}`, { inShop: true });
  assert.equal((await buyer.post('/api/me/recent', { shop: 'sita-coins', id: 999999 })).data.ok, false);
  const other = new Client2(srv.base);
  await other.post('/api/auth/customer/register', { email: 'other@example.com', name: 'Asha', phone: '9876511111' });
  assert.deepEqual((await other.get('/api/me/recent')).data, [], 'each account sees only its own history');
  const fy = (await buyer.get('/api/me/for-you')).data;
  assert.ok(fy.recent.includes(`sita-coins:${ids.a}`));
  assert.deepEqual(fy.bought, []);
});

test('address book: several addresses, one default, users.address follows the default; bad PIN refused', async () => {
  assert.equal((await buyer.post('/api/me/addresses', { label: 'Home', parts: { ...ADDR, pin: '12345' } })).status, 400, '6-digit PIN code');
  const home = await buyer.post('/api/me/addresses', { label: 'Home', name: 'Mohan', phone: '9876500000', parts: ADDR });
  assert.equal(home.ok, true, JSON.stringify(home));
  assert.equal(home.data.isDefault, true, 'first address is the default');
  const office = (await buyer.post('/api/me/addresses', { label: 'Office', parts: { ...ADDR, line: '5 Tonk Road', pin: '302015' } })).data;
  assert.equal(office.isDefault, false);
  let me = (await buyer.get('/api/auth/me')).data;
  assert.match(me.user.address, /MI Road/);
  const list = (await buyer.post(`/api/me/addresses/${office.id}/default`)).data;
  assert.equal(list[0].id, office.id);
  me = (await buyer.get('/api/auth/me')).data;
  assert.match(me.user.address, /Tonk Road/, 'checkout uses the new default');
  const left = (await buyer.del(`/api/me/addresses/${office.id}`)).data;
  assert.equal(left.length, 1);
  assert.equal(left[0].isDefault, true, 'another address becomes the default');
  const other = new Client2(srv.base);
  await other.post('/api/auth/customer/register', { email: 'peek@example.com', name: 'Peek', phone: '9876522222' });
  assert.equal((await other.put(`/api/me/addresses/${home.data.id}`, { parts: ADDR })).status, 404, 'cannot touch another account’s address');
});

test('free delivery: one site threshold (₹5000) unless the seller sets their own', async () => {
  let shop = (await new Client2(srv.base).get('/api/shop/sita-coins')).data;
  assert.equal(shop.shop.delivery.freeAbove, 5000);
  assert.equal(shop.shop.delivery.freeIsDefault, true);
  assert.equal((await admin.put('/api/admin/market', { freeDeliveryDefault: 3000 })).ok, true);
  await new Promise((ok) => setTimeout(ok, 5100)); // settings cache
  shop = (await new Client2(srv.base).get('/api/shop/sita-coins')).data;
  assert.equal(shop.shop.delivery.freeAbove, 3000);
  const pub = (await new Client2(srv.base).get('/api/settings/public')).data;
  assert.equal(pub.freeDelivery, 3000);
  const put = await admin.put('/api/business', { name: 'Sita Coins', freeDeliveryAbove: 999 });
  assert.equal(put.ok, true, JSON.stringify(put.error));
  shop = (await new Client2(srv.base).get('/api/shop/sita-coins')).data;
  assert.equal(shop.shop.delivery.freeAbove, 999, 'the seller’s own threshold wins');
  await admin.put('/api/business', { name: 'Sita Coins', freeDeliveryAbove: '' });
});

test('account deletion: blocked by open orders; needs DELETE and a fresh confirm; removes the login, keeps the order for the seller', async () => {
  const o = await buyer.post('/api/shop/sita-coins/orders', { lines: [{ itemId: ids.c, qty: 1 }], name: 'Mohan', phone: '9876500000', address: '12 MI Road, Jaipur, Rajasthan - 302001' });
  assert.equal(o.ok, true, JSON.stringify(o));
  let d = (await buyer.get('/api/me/delete')).data;
  assert.match(d.blockers[0], /open order/);
  assert.equal((await buyer.post('/api/me/delete', { confirm: 'DELETE' })).status, 409);
  assert.equal((await admin.put(`/api/orders/${o.data.id}/status`, { status: 'cancelled', reason: 'Test' })).ok, true);
  assert.equal((await srv.db.one('SELECT status FROM orders WHERE id = $1', [o.data.id])).status, 'cancelled');
  assert.equal((await buyer.post('/api/me/delete', { confirm: 'yes' })).status, 400, 'must type DELETE');
  // an old session must confirm it is you first
  const uid = (await buyer.get('/api/auth/me')).data.user.id;
  await srv.db.q(`UPDATE sessions SET created_at = now() - interval '2 hours', stepped_up_at = NULL WHERE user_id = $1`, [uid]);
  const stale = await buyer.post('/api/me/delete', { confirm: 'DELETE' });
  assert.equal(stale.status, 403);
  assert.equal(stale.error.code, 'STEP_UP');
  await srv.db.q('UPDATE sessions SET stepped_up_at = now() WHERE user_id = $1', [uid]);
  const ok = await buyer.post('/api/me/delete', { confirm: 'DELETE' });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(await srv.db.one('SELECT id FROM users WHERE id = $1', [uid]), null, 'the login is gone');
  assert.equal(Number((await srv.db.one('SELECT count(*)::int AS n FROM user_addresses WHERE user_id = $1', [uid])).n), 0);
  assert.equal(Number((await srv.db.one('SELECT count(*)::int AS n FROM recent_views WHERE user_id = $1', [uid])).n), 0);
  const kept = await srv.db.one('SELECT user_id, number FROM orders WHERE id = $1', [o.data.id]);
  assert.ok(kept && kept.user_id === null, 'the seller keeps the order, no longer linked to the account');
  const after = await buyer.get('/api/auth/me');
  assert.ok(after.status === 401 || !after.data.user, 'signed out');
  assert.equal(Number((await srv.db.one('SELECT count(*)::int AS n FROM sessions WHERE user_id = $1', [uid])).n), 0);
  assert.equal((await new Client2(srv.base).post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan', phone: '9876500000' })).ok, true, 'the email can sign up again as a new account');
  // a business owner must close the business first
  assert.match((await admin.get('/api/me/delete')).data.blockers.join(' '), /site admin|own the business/);
});

test('partner plans: grace days, history, statement PDF, reminders 7/3/1/0 days and end of grace (once each)', async () => {
  const plan = (await admin.post('/api/admin/plans', { name: 'Fine', price: 199, days: 30, maxProducts: 1, sort: 1 })).data;
  const partner = new Client2(srv.base);
  await partner.post('/api/auth/otp/send', { email: 'dealer@example.com', purpose: 'register', name: 'Ravi', businessName: 'Ravi Coins', planId: plan.id, consent: true });
  await partner.post('/api/auth/otp/verify', { email: 'dealer@example.com', purpose: 'register', code: require('./helpers').lastCode(srv.mailer, 'dealer@example.com') });
  const req = (await admin.get('/api/admin/partners?status=pending')).data[0];
  assert.equal((await admin.post(`/api/admin/partners/${req.id}/approve`, { planId: plan.id, paid: true })).ok, true);
  const biz = (await partner.get('/api/auth/me')).data.business;
  const sub = await srv.db.one('SELECT id FROM subscriptions WHERE business_id = $1', [biz.id]);
  const plans = require('../src/services/plans');
  const setEnd = (days) => srv.db.q(`UPDATE subscriptions SET starts_on = (now() AT TIME ZONE 'Asia/Kolkata')::date - 40, ends_on = (now() AT TIME ZONE 'Asia/Kolkata')::date + $2::int WHERE id = $1`, [sub.id, days]);
  const bell = async () => (await srv.db.many(`SELECT title FROM notifications WHERE business_id = $1 AND title LIKE '⏳%' ORDER BY id`, [biz.id])).map((x) => x.title);
  for (const [d, re] of [[7, /ends in 7 days/], [3, /ends in 3 days/], [1, /ends in 1 day$/], [0, /ends today/]]) {
    await setEnd(d);
    await plans.expiryAlerts('http://x');
    await plans.expiryAlerts('http://x');
    const b = await bell();
    assert.match(b[b.length - 1], re);
  }
  assert.equal((await bell()).length, 4, 'each reminder once');
  // in grace: the plan's limits still apply and the status says so
  await setEnd(-2);
  let st = (await partner.get('/api/plan')).data;
  assert.equal(st.subscription.in_grace, true);
  assert.equal(st.subscription.expired, false);
  assert.equal(st.limit, 1);
  // grace over: "no plan" limits, nothing deleted, one last reminder
  await setEnd(-8); // the 7 grace days are over
  await plans.expiryAlerts('http://x');
  assert.match((await bell()).pop(), /fully ended/);
  st = (await partner.get('/api/plan')).data;
  assert.equal(st.subscription.expired, true);
  const hist = (await partner.get('/api/plan/history')).data;
  assert.equal(hist.length, 1);
  assert.equal(hist[0].state, 'ended');
  const pdf = await partner.get(`/api/plan/statement/${sub.id}.pdf`, { raw: true });
  assert.equal(pdf.status, 200);
  assert.match(pdf.buf.slice(0, 5).toString(), /%PDF/);
  assert.equal((await admin.get(`/api/plan/statement/${sub.id}.pdf`, { raw: true })).status, 404, 'another business cannot read it');
  // one-click renew = a request for the same plan and billing
  const renew = await partner.post('/api/plan/request', { planId: plan.id, billing: 'monthly' });
  assert.equal(renew.data.request.plan_name, 'Fine');
});
