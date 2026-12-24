'use strict';
/* Phase 1 step 4: banknote and coin fields, and a version of the product record on every save path. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let cat;
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'own@example.com', 'Ravi', 'Hist Shop');
  cat = { note: (await owner.post('/api/categories', { name: 'Banknote' })).data.id, coin: (await owner.post('/api/categories', { name: 'Coin' })).data.id };
});
test.after(() => srv.stop());

test('new fields are saved, checked and returned; type follows the category', async () => {
  const r = await owner.post('/api/items', { name: '1 Rupee 1917', categoryId: cat.coin, salePrice: 900, openingStock: 1,
    ruler: 'George V', mintMark: 'B', metal: 'Silver', weightG: '11.66', diameterMm: 30.6, highlights: ['commemorative'], summary: 'Silver rupee.' });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  const it = (await owner.get('/api/items/' + r.data.id)).data;
  assert.equal(it.item_type, 'coin');
  assert.equal(it.ruler, 'George V'); assert.equal(it.mint_mark, 'B'); assert.equal(Number(it.weight_g), 11.66); assert.deepEqual(it.highlights, ['commemorative']);
  assert.equal(it.status_now, 'listed');
  assert.equal((await owner.put('/api/items/' + r.data.id, { highlights: ['shiny'] })).status, 400);
  assert.equal((await owner.put('/api/items/' + r.data.id, { status: 'sold' })).status, 400, 'sold comes from stock, not by hand');
  assert.equal((await owner.put('/api/items/' + r.data.id, { status: 'under_review', expertFlag: 'doubtful', expertNote: 'Edge looks filed' })).status, 200);
  const it2 = (await owner.get('/api/items/' + r.data.id)).data;
  assert.equal(it2.status_now, 'under_review'); assert.equal(it2.expert_flag, 'doubtful');
  assert.equal((await owner.put('/api/items/' + r.data.id, { status: '' })).status, 200);
  assert.equal((await owner.get('/api/items/' + r.data.id)).data.status_now, 'listed', 'back to automatic');
  assert.equal((await owner.put('/api/items/' + r.data.id, { categoryId: cat.note })).status, 200);
  assert.equal((await owner.get('/api/items/' + r.data.id)).data.item_type, 'banknote');
});

test('a version is written on every save path, with who and how', async () => {
  const id = (await owner.post('/api/items', { name: 'Hist note', categoryId: cat.note, salePrice: 50, openingStock: 2 })).data.id;
  await owner.put('/api/items/' + id, { salePrice: 60, printer: 'Nasik' });
  await owner.put('/api/items/' + id, { salePrice: 60 }); // no change → no new version
  await owner.post('/api/items/bulk-update', { ids: [id], set: { grade: 'VF' } });
  const fd = new FormData();
  const code = (await owner.get('/api/items/' + id)).data.code;
  fd.append('file', new Blob([`code,name,sale_price\n${code},Hist note,75\n`], { type: 'text/csv' }), 'x.csv'); fd.append('mode', 'update');
  assert.equal((await owner.post('/api/data/import/items', fd)).status, 200);
  // a sale changes the stock only: no new version
  const sale = await owner.post('/api/txns', { type: 'sale', partyName: 'Walk-in', lines: [{ itemId: id, qty: 1, rate: 75 }] });
  assert.equal(sale.status, 200, JSON.stringify(sale.error));
  // a change made by a background job (no user)
  await srv.db.q('UPDATE items SET notes = $2 WHERE id = $1', [id, 'job']);
  const h = (await owner.get(`/api/items/${id}/versions`)).data;
  assert.deepEqual(h.map((x) => x.source), ['system', 'import', 'staff', 'staff', 'staff']);
  assert.equal(h[4].changes, null, 'first version');
  assert.equal(h[4].by, 'Ravi');
  const priceChange = h[3].changes.find((c) => c.field === 'sale_price');
  assert.equal(Number(priceChange.from), 50); assert.equal(Number(priceChange.to), 60);
  assert.ok(h[3].changes.some((c) => c.field === 'printer' && c.to === 'Nasik'));
  assert.ok(h[2].changes.some((c) => c.field === 'grade' && c.to === 'VF'));
  assert.ok(h[1].changes.some((c) => c.field === 'sale_price' && Number(c.to) === 75));
  assert.equal(h[1].by, 'Ravi');
  assert.ok(!h.some((x) => (x.changes || []).some((c) => c.field === 'stock')));
});

test('history stays after a product is deleted; other businesses cannot read it', async () => {
  const id = (await owner.post('/api/items', { name: 'Short life', salePrice: 1 })).data.id;
  await owner.del('/api/items/' + id);
  const rows = await srv.db.many('SELECT version FROM item_versions WHERE item_id = $1', [id]);
  assert.equal(rows.length, 1);
  const other = new Client2(srv.base);
  await register(srv, other, 'x@example.com', 'X', 'Other');
  const keep = (await owner.post('/api/items', { name: 'Mine', salePrice: 1 })).data.id;
  assert.notEqual((await other.get(`/api/items/${keep}/versions`)).status, 200);
});

test('scanner sees history without cost prices', async () => {
  const id = (await owner.post('/api/items', { name: 'Costly', salePrice: 10, costPrice: 4 })).data.id;
  await owner.put('/api/items/' + id, { costPrice: 5 });
  await owner.post('/api/team/invite', { email: 's@example.com', role: 'scanner' });
  const s = new Client2(srv.base); await register(srv, s, 's@example.com', 'S', '');
  const h = await s.get(`/api/items/${id}/versions`);
  assert.equal(h.status, 200);
  assert.ok(!JSON.stringify(h.data).includes('cost_price'));
});
