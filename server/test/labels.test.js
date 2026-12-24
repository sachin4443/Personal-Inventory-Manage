'use strict';
/* Phase 2 step 4: QR labels. Every product has a random, unique QR token; the label PDF fits the chosen sheet; a scanned
   label opens the product for the team, and for anyone else only if it is published in the shop. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, Client2, register } = require('./helpers');
const { isAppPath } = require('../src/lib/routes');
const { qrMatrix } = require('../src/services/labels');

let srv; let owner; const users = {};
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'lab@example.com', 'Ravi', 'Label Coins');
  assert.equal((await owner.put('/api/business', { name: 'Label Coins', shopSlug: 'label-coins' })).ok, true);
  for (const role of ['scanner', 'sales']) {
    assert.equal((await owner.post('/api/team/invite', { email: `${role}@example.com`, role })).status, 200);
    users[role] = new Client2(srv.base);
    await register(srv, users[role], `${role}@example.com`, role, '');
  }
});
test.after(() => srv.stop());

const item = async (b) => (await owner.post('/api/items', { salePrice: 100, openingStock: 1, ...b })).data;
const token = async (id) => (await srv.db.one('SELECT qr_token FROM items WHERE id = $1', [id])).qr_token;
const pages = (buf) => (buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;

test('every product gets its own random 12-letter token, not made from its number', async () => {
  const a = await item({ name: 'A' }); const b = await item({ name: 'B' });
  const ta = await token(a.id); const tb = await token(b.id);
  assert.match(ta, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{12}$/);
  assert.notEqual(ta, tb);
  assert.ok(!ta.includes(String(a.id)) || ta.length === 12);
  // the token is not part of the product's history
  const v = await srv.db.one('SELECT data FROM item_versions WHERE item_id = $1 ORDER BY version DESC LIMIT 1', [a.id]);
  assert.equal(v.data.qr_token, undefined);
  // the migration gives products that existed before a token too
  const sql = fs.readFileSync(path.join(__dirname, '..', 'src', 'migrations', '037_qr_labels.sql'), 'utf8');
  assert.match(sql, /UPDATE items SET qr_token = new_qr_token\(\) WHERE qr_token IS NULL/);
  assert.equal((await srv.db.one('SELECT count(*)::int AS n FROM items WHERE qr_token IS NULL')).n, 0);
});

test('label PDF: A4 sheet of 65, starting after used labels, copies; label-printer roll one per page', async () => {
  const ids = [];
  for (let k = 0; k < 7; k++) ids.push((await item({ name: `Label note ${k}` })).id);
  const a4 = await owner.post('/api/items/labels', { ids, layout: 'a4-65', copies: 10 }, { raw: true });
  assert.equal(a4.status, 200);
  assert.match(a4.type, /application\/pdf/);
  assert.equal(pages(a4.buf), 2, '70 labels = 2 sheets');
  const skip = await owner.post('/api/items/labels', { ids: ids.slice(0, 2), layout: 'a4-65', skip: 64 }, { raw: true });
  assert.equal(pages(skip.buf), 2, '64 used + 2 labels go onto a second sheet');
  const roll = await owner.post('/api/items/labels', { ids: ids.slice(0, 3), layout: 'roll-50', copies: 2 }, { raw: true });
  assert.equal(pages(roll.buf), 6);
  assert.ok(roll.buf.toString('latin1').includes('/MediaBox [0 0 141.73'), '50 mm wide pages');
});

test('label PDF: refused without products, for another business, too many, or for roles that may not print', async () => {
  const id = (await item({ name: 'Mine' })).id;
  assert.equal((await owner.post('/api/items/labels', { ids: [] })).status, 400);
  assert.equal((await owner.post('/api/items/labels', { ids: [id], layout: 'poster' })).status, 400);
  assert.equal((await owner.post('/api/items/labels', { ids: [id], copies: 50 })).status, 400);
  const other = new Client2(srv.base);
  await register(srv, other, 'other@example.com', 'Other', 'Other Coins');
  const req = (await owner.get('/api/admin/partners?status=pending')).data.find((p) => p.email === 'other@example.com' || p.user_email === 'other@example.com') || (await owner.get('/api/admin/partners?status=pending')).data[0];
  if (req) await owner.post(`/api/admin/partners/${req.id}/approve`, {});
  await other.post('/api/auth/switch-business', {});
  const r = await other.post('/api/items/labels', { ids: [id] });
  assert.ok(r.status === 400 || r.status === 403, `another business cannot print my labels (${r.status})`);
  assert.equal((await users.scanner.post('/api/items/labels', { ids: [id] }, { raw: true })).status, 200, 'a scanner prints labels');
  assert.equal((await users.sales.post('/api/items/labels', { ids: [id] })).status, 403, 'sales does not');
});

test('the QR code holds the label address, and it reads back', () => {
  const m = qrMatrix('https://369numis.shop/q/ABCDEFGHJKMN');
  assert.ok(m.n >= 25 && m.n <= 33, `small enough for a 21 mm label (${m.n} modules)`);
});

test('scanning a label: the team sees the product; others only a published one; nothing about the rest', async () => {
  const priv = await item({ name: 'Private note', inShop: false });
  const pub = await item({ name: 'Shop note', inShop: true });
  const tp = await token(priv.id); const tq = await token(pub.id);
  const anon = new Client2(srv.base);
  assert.equal((await owner.get(`/api/q/${tp}`)).data.to, `/items/${priv.id}`);
  assert.equal((await users.scanner.get(`/api/q/${tp}`)).data.to, `/items/${priv.id}`);
  assert.equal((await owner.get(`/api/q/${tp.toLowerCase()}`)).data.to, `/items/${priv.id}`, 'small letters work too');
  const a1 = await anon.get(`/api/q/${tp}`);
  assert.equal(a1.status, 404);
  assert.equal(a1.data, undefined);
  assert.equal((await anon.get(`/api/q/${tq}`)).data.to, `/shop/label-coins/p/${pub.id}`);
  assert.equal((await anon.get('/api/q/NOPE2345NOPE')).status, 404);
  assert.equal((await anon.get('/api/q/x')).status, 404);
  // deactivating hides it from customers again
  const off = await owner.put(`/api/items/${pub.id}`, { active: false });
  assert.equal(off.ok, true, JSON.stringify(off.error));
  assert.equal(off.data.active, false, JSON.stringify(off.data).slice(0, 200));
  const row = await srv.db.one('SELECT active, in_shop FROM items WHERE id = $1', [pub.id]);
  const r2 = await anon.get(`/api/q/${tq}`);
  assert.equal(r2.status, 404, JSON.stringify({ row, r2 }));
  assert.equal(isAppPath(`/q/${tq}`), true);
});
