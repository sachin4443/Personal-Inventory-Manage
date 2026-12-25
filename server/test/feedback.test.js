'use strict';
/* Feedback (F1–F5) and the shop privacy fix (P2):
   - anonymous /api/shop/<slug> and the product page carry no seller email or UPI id (only upiOk); signed-in callers do;
   - anyone can send a problem / suggestion (with a checked screenshot) or an experience rating; limits and checks hold;
   - a one-tap rating only for the shopper's own delivered order, once per order (again = change);
   - the admin list, filters, close / reopen with a note, screenshot; non-admins are refused;
   - deleting the account removes the link to the person and the screenshot. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let admin; let buyer; let anon; const ids = {};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SHOT = 'data:image/png;base64,' + PNG.toString('base64');

test.before(async () => {
  srv = await startServer();
  admin = new Client2(srv.base);
  await register(srv, admin, 'admin@example.com', 'Admin', 'Sita Coins');
  await admin.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true, upiId: 'sita@okbank', email: 'shop@example.com' });
  ids.a = (await admin.post('/api/items', { name: '10 Rupees 1975', salePrice: 1000, openingStock: 2, inShop: true })).data.id;
  buyer = new Client2(srv.base);
  await buyer.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan', phone: '9876500000' });
  anon = new Client2(srv.base);
});
test.after(() => srv.stop());

test('P2: anonymous shop answers carry no seller email or UPI id; signed-in ones do', async () => {
  for (const url of ['/api/shop/sita-coins', `/api/shop/sita-coins/items/${ids.a}`]) {
    const r = await anon.get(url);
    assert.equal(r.ok, true, url);
    assert.equal(r.data.shop.upi, undefined, url);
    assert.equal(r.data.shop.email, undefined, url);
    assert.equal(r.data.shop.upiOk, true, url);
    const raw = JSON.stringify(r.data);
    assert.ok(!raw.includes('sita@okbank'), 'UPI id nowhere in the anonymous answer: ' + url);
  }
  const me = await buyer.get('/api/shop/sita-coins');
  assert.equal(me.data.shop.upi, 'sita@okbank');
});

test('anyone can send feedback; checks and limits hold', async () => {
  assert.equal((await anon.post('/api/feedback', { kind: 'bug', message: 'x' })).status, 400, 'too short');
  assert.equal((await anon.post('/api/feedback', { kind: 'purchase', rating: 5 })).status, 400, 'purchase kind is not for this route');
  assert.equal((await anon.post('/api/feedback', { kind: 'sentiment' })).status, 400, 'a rating is needed');
  assert.equal((await anon.post('/api/feedback', { kind: 'bug', message: 'Picture', screenshot: 'data:image/png;base64,' + Buffer.from('not a picture').toString('base64') })).status, 400, 'bytes are checked');
  const r = await anon.post('/api/feedback', { kind: 'bug', message: 'The filter does not close on my phone', page: '/shop/sita-coins', screenshot: SHOT, lang: 'hi' });
  assert.equal(r.ok, true, JSON.stringify(r.data));
  ids.bug = r.data.id;
  const s = await buyer.post('/api/feedback', { kind: 'sentiment', rating: 4, message: 'Nice pieces', contactOk: true });
  assert.equal(s.ok, true);
  ids.sent = s.data.id;
  const sug = await buyer.post('/api/feedback', { kind: 'suggestion', message: 'Please add a sort by year', contactOk: true, screenshot: SHOT });
  ids.sug = sug.data.id;
  // the 8-an-hour limit per person
  let last;
  for (let k = 0; k < 8; k++) last = await anon.post('/api/feedback', { kind: 'other', message: 'Message number ' + k });
  assert.equal(last.status, 429);
});

test('one-tap order rating: own delivered order only, once per order', async () => {
  const o = await buyer.post('/api/shop/sita-coins/orders', { lines: [{ itemId: ids.a, qty: 1 }], name: 'Mohan', phone: '9876500000', address: '12 MI Road, Jaipur, Rajasthan 302001' });
  assert.equal(o.ok, true, JSON.stringify(o.data));
  ids.order = o.data.id;
  assert.equal((await buyer.post(`/api/feedback/order/${ids.order}`, { rating: 5 })).status, 404, 'not delivered yet');
  await srv.db.q("UPDATE orders SET status = 'delivered', delivered_at = now() WHERE id = $1", [ids.order]);
  assert.equal((await anon.post(`/api/feedback/order/${ids.order}`, { rating: 5 })).status, 401);
  assert.equal((await admin.post(`/api/feedback/order/${ids.order}`, { rating: 5 })).status, 404, 'someone else’s order');
  assert.equal((await buyer.post(`/api/feedback/order/${ids.order}`, { rating: 9 })).status, 400);
  assert.equal((await buyer.post(`/api/feedback/order/${ids.order}`, { rating: 3 })).ok, true);
  assert.equal((await buyer.post(`/api/feedback/order/${ids.order}`, { rating: 5 })).ok, true, 'change it');
  assert.deepEqual((await buyer.get('/api/feedback/orders')).data, { [ids.order]: 5 });
  const n = await srv.db.one("SELECT count(*)::int AS n FROM feedback WHERE kind = 'purchase'");
  assert.equal(n.n, 1, 'once per order');
});

test('admin: list, filter, close with a note, screenshot; others refused', async () => {
  assert.equal((await buyer.get('/api/feedback/admin')).status, 403);
  assert.equal((await anon.get('/api/feedback/admin')).status, 401);
  const all = (await admin.get('/api/feedback/admin?status=open')).data;
  assert.ok(all.rows.length >= 4);
  const bug = all.rows.find((r) => r.id === ids.bug);
  assert.equal(bug.user, null, 'anonymous');
  assert.equal(bug.screenshot, true);
  assert.equal(bug.lang, 'hi');
  const sent = all.rows.find((r) => r.id === ids.sent);
  assert.equal(sent.user.email, 'buyer@example.com', 'agreed to be contacted');
  assert.equal((await admin.get('/api/feedback/admin?kind=sentiment')).data.rows.length, 1);
  assert.equal((await admin.get('/api/feedback/admin?q=filter')).data.rows[0].id, ids.bug);
  const shot = await admin.req('GET', `/api/feedback/admin/${ids.bug}/screenshot`, undefined, { raw: true });
  assert.equal(shot.status, 200);
  assert.equal(shot.type, 'image/png');
  assert.equal((await buyer.req('GET', `/api/feedback/admin/${ids.bug}/screenshot`, undefined, { raw: true })).status, 403);
  const c = await admin.put(`/api/feedback/admin/${ids.bug}`, { status: 'closed', note: 'Fixed in the next update' });
  assert.equal(c.data.status, 'closed');
  assert.ok(c.data.closedAt);
  assert.equal(c.data.note, 'Fixed in the next update');
  assert.ok(!(await admin.get('/api/feedback/admin?status=open')).data.rows.some((r) => r.id === ids.bug));
  assert.equal((await admin.put(`/api/feedback/admin/${ids.bug}`, { status: 'open' })).data.closedAt, null, 'reopened');
});

test('account deletion forgets the sender and deletes their screenshot', async () => {
  // the delivered order is no blocker; deleting needs a recent sign-in (step-up) like the real flow
  const fs = require('fs'); const path = require('path');
  const before = await srv.db.one('SELECT screenshot FROM feedback WHERE id = $1', [ids.sug]);
  assert.ok(before.screenshot);
  const file = path.join(srv.cfg.dataDir, 'feedback', before.screenshot);
  assert.ok(fs.existsSync(file));
  const r = await buyer.post('/api/me/delete', { confirm: 'DELETE' });
  assert.equal(r.ok, true, JSON.stringify(r.data));
  const after = await srv.db.many('SELECT user_id, screenshot, contact_ok, message FROM feedback WHERE id = ANY($1)', [[ids.sug, ids.sent]]);
  for (const x of after) { assert.equal(x.user_id, null); assert.equal(x.screenshot, null); assert.equal(x.contact_ok, false); assert.ok(x.message); }
  assert.ok(!fs.existsSync(file), 'screenshot file deleted');
});
