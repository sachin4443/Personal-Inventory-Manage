'use strict';
/* Phase 1 step 2: the four new roles (scanner, catalog editor, sales, accountant), cost prices hidden from scanners,
   no access to another business, and "confirm it's you" before sensitive actions. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register, lastCode } = require('./helpers');

let srv; let owner; let itemId; let otherItemId;
const users = {};
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'boss@example.com', 'Boss', 'Numis House');
  itemId = (await owner.post('/api/items', { name: '1 Rupee 1917', costPrice: 400, salePrice: 900, openingStock: 1 })).data.id;
  for (const role of ['scanner', 'editor', 'sales', 'accountant']) {
    const r = await owner.post('/api/team/invite', { email: `${role}@example.com`, role });
    assert.equal(r.status, 200, JSON.stringify(r.data || r.error));
    users[role] = new Client2(srv.base);
    const me = await register(srv, users[role], `${role}@example.com`, role, '');
    assert.equal(me.role, role);
    assert.equal(me.business.name, 'Numis House');
  }
  // another approved partner with its own product
  const other = new Client2(srv.base);
  await register(srv, other, 'partner@example.com', 'Partner', 'Partner Coins');
  const req = (await owner.get('/api/admin/partners?status=pending')).data[0];
  assert.equal((await owner.post(`/api/admin/partners/${req.id}/approve`, {})).status, 200);
  await other.post('/api/auth/switch-business', {});
  otherItemId = (await other.post('/api/items', { name: 'Partner note', salePrice: 50, openingStock: 1 })).data.id;
  assert.ok(otherItemId);
});
test.after(() => srv.stop());

const st = async (p) => (await p).status;

test('scanner: adds products and photos, never sees cost prices, no bills, customers or reports', async () => {
  const s = users.scanner;
  const add = await s.post('/api/items', { name: 'Scanned note', salePrice: 10, openingStock: 1 });
  assert.equal(add.status, 200, JSON.stringify(add.error));
  const list = await s.get('/api/items');
  assert.equal(list.status, 200);
  assert.ok(list.data.length >= 2);
  assert.ok(list.data.every((i) => !('cost_price' in i)), 'no cost price in the list');
  const one = await s.get('/api/items/' + itemId);
  assert.equal(one.status, 200);
  assert.ok(!JSON.stringify(one.data).includes('"cost_price"'), 'no cost price in the item');
  assert.equal(Number((await owner.get('/api/items/' + itemId)).data.cost_price), 400, 'the owner still sees it');
  for (const u of ['/api/txns', '/api/parties', '/api/reports', '/api/dashboard', '/api/expenses', '/api/data/export/items.csv', '/api/orders']) assert.equal(await st(s.get(u)), 403, u);
  const ed = await s.put('/api/items/' + itemId, { name: '1 Rupee 1917', costPrice: '', salePrice: 900 });
  assert.equal(ed.status, 200, JSON.stringify(ed.error));
  assert.equal(Number((await owner.get('/api/items/' + itemId)).data.cost_price), 400, 'a scanner edit never changes the cost price');
  assert.equal(await st(s.post('/api/items/bulk-delete', { ids: [itemId] })), 403);
  assert.equal(await st(s.post('/api/data/import/items', 'name\nx')), 403, 'no import');
});

test('catalog editor: edits and bulk-edits products; no bills, customers or orders', async () => {
  const e = users.editor;
  assert.equal(await st(e.put('/api/items/' + itemId, { name: '1 Rupee 1917 (George V)', salePrice: 900 })), 200);
  assert.equal(await st(e.get('/api/items/' + itemId)), 200);
  for (const u of ['/api/txns', '/api/parties', '/api/orders', '/api/expenses', '/api/reports']) assert.equal(await st(e.get(u)), 403, u);
  assert.equal(await st(e.post('/api/data/import/parties', 'name\nx')), 403);
});

test('sales: customers, bills and orders; sees products but cannot change them', async () => {
  const s = users.sales;
  assert.equal(await st(s.get('/api/items')), 200);
  assert.ok('cost_price' in (await s.get('/api/items/' + itemId)).data, 'sales sees cost (for margins)');
  assert.equal(await st(s.post('/api/items', { name: 'No' })), 403);
  assert.equal(await st(s.put('/api/items/' + itemId, { name: 'No' })), 403);
  assert.equal(await st(s.get('/api/parties')), 200);
  const sale = await s.post('/api/txns', { type: 'sale', partyName: 'Walk-in', lines: [{ itemId, qty: 1, rate: 900 }] });
  assert.equal(sale.status, 200, JSON.stringify(sale.error));
  assert.equal(await st(s.get('/api/orders')), 200);
  assert.equal(await st(s.get('/api/data/preview')), 403);
});

test('accountant: reads and downloads, changes nothing', async () => {
  const a = users.accountant;
  for (const u of ['/api/txns', '/api/parties', '/api/items', '/api/expenses', '/api/reports', '/api/orders', '/api/data/export/items.csv']) assert.equal(await st(a.get(u)), 200, u);
  assert.equal(await st(a.post('/api/txns', { type: 'sale', partyName: 'X', lines: [{ itemId, qty: 1, rate: 1 }] })), 403);
  assert.equal(await st(a.post('/api/expenses', { amount: 5 })), 403);
  assert.equal(await st(a.post('/api/items', { name: 'No' })), 403);
});

test('nobody reaches another business by id or header', async () => {
  for (const [role, c] of Object.entries(users)) {
    const r = await c.get('/api/items/' + otherItemId);
    assert.ok([403, 404].includes(r.status), role + ' got ' + r.status);
    const h = await c.req('GET', '/api/items/' + otherItemId, undefined, { headers: { 'X-Business': '999999' } });
    assert.ok([403, 404].includes(h.status), role + ' with header got ' + h.status);
  }
  for (const c of Object.values(users)) assert.equal(await st(c.put('/api/team/1', { role: 'owner' })), 403, 'only the owner manages the team');
});

test('confirm it is you: sensitive actions need a fresh sign-in, email code, fingerprint or passkey', async () => {
  const team = (await owner.get('/api/team')).data.members;
  const salesId = team.find((m) => m.email === 'sales@example.com').id;
  await srv.db.q(`UPDATE sessions SET created_at = now() - interval '1 hour', stepped_up_at = NULL`);
  let r = await owner.put(`/api/team/${salesId}`, { role: 'viewer' });
  assert.equal(r.status, 403);
  assert.equal(r.error.code, 'STEP_UP');
  assert.equal((await owner.get('/api/auth/step-up')).data.fresh, false);
  // email code: bound to this session only
  assert.equal(await st(owner.post('/api/auth/step-up/otp/send', {})), 200);
  assert.equal(await st(owner.post('/api/auth/step-up/otp/send', {})), 429, 'a new code only after 60 seconds');
  const code = lastCode(srv.mailer, 'boss@example.com');
  const second = new Client2(srv.base); second.cookie = owner.cookie; // same session cookie = same session
  assert.equal(await st(owner.post('/api/auth/step-up/otp/verify', { code: code === '000000' ? '111111' : '000000' })), 400, 'wrong code');
  assert.equal(await st(owner.post('/api/auth/step-up/otp/verify', { code })), 200);
  assert.equal(await st(owner.post('/api/auth/step-up/otp/verify', { code })), 400, 'used once');
  r = await owner.put(`/api/team/${salesId}`, { role: 'viewer' });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  // fingerprint (Android device key) of another user does not count
  await srv.db.q(`UPDATE sessions SET created_at = now() - interval '1 hour', stepped_up_at = NULL`);
  const theirs = (await users.editor.post('/api/auth/device/register', { name: 'Editor phone' })).data;
  assert.equal(await st(owner.post('/api/auth/step-up/device', { deviceId: theirs.deviceId, secret: theirs.secret })), 401);
  const mine = (await owner.post('/api/auth/device/register', { name: 'Boss phone' })).data;
  assert.equal(await st(owner.post('/api/auth/step-up/device', { deviceId: mine.deviceId, secret: mine.secret })), 200);
  assert.equal(await st(owner.put(`/api/team/${salesId}`, { role: 'sales' })), 200);
  // a code asked for in another session cannot be used here
  await srv.db.q(`UPDATE sessions SET created_at = now() - interval '1 hour', stepped_up_at = NULL`);
  await srv.db.q(`UPDATE otp_codes SET created_at = now() - interval '2 minutes' WHERE purpose = 'step-up'`);
  const other = new Client2(srv.base);
  await other.post('/api/auth/otp/send', { email: 'boss@example.com' });
  await other.post('/api/auth/otp/verify', { email: 'boss@example.com', code: lastCode(srv.mailer, 'boss@example.com') });
  await srv.db.q(`UPDATE sessions SET created_at = now() - interval '1 hour', stepped_up_at = NULL`);
  await other.post('/api/auth/step-up/otp/send', {});
  const c2 = lastCode(srv.mailer, 'boss@example.com');
  assert.equal(await st(owner.post('/api/auth/step-up/otp/verify', { code: c2 })), 400);
  assert.equal(await st(owner.put(`/api/team/${salesId}`, { role: 'viewer' })), 403);
  assert.equal(await st(owner.put('/api/admin/ai-budget', { capInr: 100 })), 403, 'admin settings too');
});

test('team: the new roles can be given and the owner role cannot', async () => {
  await srv.db.q('UPDATE sessions SET created_at = now()');
  assert.equal(await st(owner.post('/api/team/invite', { email: 'x@example.com', role: 'owner' })), 400);
  assert.equal(await st(owner.post('/api/team/invite', { email: 'x@example.com', role: 'accountant' })), 200);
});
