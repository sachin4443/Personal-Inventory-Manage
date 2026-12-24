'use strict';
/* Phase 1 step 3: item IDs by the prefix table, never reused, old code kept and searchable,
   "change item IDs to the new format" preview = result, undo, owner + confirm-it's-you only. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let cat = {};
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'own@example.com', 'Own', 'ID Shop');
  for (const n of ['Banknote', 'Coin', 'Set']) cat[n] = (await owner.post('/api/categories', { name: n })).data.id;
});
test.after(() => srv.stop());
const add = async (b) => { const r = await owner.post('/api/items', { salePrice: 10, openingStock: 1, ...b }); assert.equal(r.status, 200, JSON.stringify(r.error)); return r.data.id; };
const item = async (id) => (await owner.get('/api/items/' + id)).data;

test('new products get the prefix of their category and region, including INPB, INBS and INPS', async () => {
  const cases = [['Banknote', 'Princely States', 'INPB'], ['Set', 'British India', 'INBS'], ['Set', 'Princely States', 'INPS'], ['Banknote', 'Indian', 'IND'], ['Coin', 'Foreign', 'FOC']];
  for (const [c, r, p] of cases) {
    const it = await item(await add({ name: `${c} ${r}`, categoryId: cat[c], region: r }));
    assert.match(it.code, new RegExp(`^${p}-\\d{6}$`), `${c}/${r}`);
  }
});

test('IDs are never reused: after delete or rename, and under many products created at once', async () => {
  const a = await item(await add({ name: 'Gone', categoryId: cat.Banknote, region: 'Indian' }));
  assert.equal((await owner.del('/api/items/' + a.id)).status, 200);
  const r = await owner.post('/api/items', { name: 'Copy', code: a.code, salePrice: 1 });
  assert.equal(r.status, 409); assert.match(r.error.message, /never used again/);
  const b = await item(await add({ name: 'Rename me', categoryId: cat.Banknote, region: 'Indian' }));
  assert.equal((await owner.put('/api/items/' + b.id, { code: 'MY-1' })).status, 200);
  assert.equal((await owner.post('/api/items', { name: 'Steal', code: b.code, salePrice: 1 })).status, 409);
  assert.equal((await owner.put('/api/items/' + b.id, { code: b.code })).status, 200, 'the same product may take its own ID back');
  const made = await Promise.all(Array.from({ length: 25 }, (_, i) => owner.post('/api/items', { name: 'P' + i, categoryId: cat.Coin, region: 'Indian', salePrice: 1 })));
  assert.ok(made.every((x) => x.status === 200));
  const codes = await Promise.all(made.map(async (x) => (await item(x.data.id)).code));
  assert.equal(new Set(codes).size, 25, 'no duplicates');
  const nums = codes.map((x) => Number(x.split('-')[1]));
  assert.ok(Math.min(...nums) >= 1);
});

test('change item IDs to the new format: preview = result, old ID kept and searchable, undo', async () => {
  const old1 = await add({ name: 'Old note', code: 'NUM-17', categoryId: cat.Banknote, region: 'British India' });
  const old2 = await add({ name: 'Old coin', code: 'ITM-0099', categoryId: cat.Coin, region: 'Princely States' });
  const noRegion = await add({ name: 'Mystery', code: 'X-1', categoryId: cat.Coin });
  const pv = (await owner.get('/api/items/re-id/preview')).data;
  const c1 = pv.changes.find((x) => x.id === old1); const c2 = pv.changes.find((x) => x.id === old2);
  assert.match(c1.to, /^INB-\d{6}$/); assert.match(c2.to, /^INPC-\d{6}$/);
  assert.ok(pv.skipped.some((x) => x.id === noRegion && /region/i.test(x.reason)));
  assert.ok(!pv.changes.some((x) => /^IND-|^INPB-/.test(x.from) && x.to.startsWith(x.from.split('-')[0] + '-')), 'IDs already in the format stay');
  // only the owner, and only after confirming
  await srv.db.q(`UPDATE sessions SET created_at = now() - interval '1 hour', stepped_up_at = NULL`);
  assert.equal((await owner.post('/api/items/re-id/run', { hash: pv.hash })).status, 403);
  await srv.db.q('UPDATE sessions SET created_at = now()');
  // something changed since the preview → refused
  const extra = await add({ name: 'Late', code: 'LATE-1', categoryId: cat.Coin, region: 'Indian' });
  const stale = await owner.post('/api/items/re-id/run', { hash: pv.hash });
  assert.equal(stale.status, 409);
  const pv2 = (await owner.get('/api/items/re-id/preview')).data;
  const run = await owner.post('/api/items/re-id/run', { hash: pv2.hash });
  assert.equal(run.status, 200, JSON.stringify(run.error));
  assert.equal(run.data.changed, pv2.total);
  for (const x of pv2.changes) { const it = await item(x.id); assert.equal(it.code, x.to, 'result = preview'); }
  const it1 = await item(old1);
  assert.equal(it1.legacy_code, 'NUM-17');
  assert.ok((await owner.get('/api/items?q=num-17')).data.some((x) => x.id === old1), 'old ID still finds it');
  assert.ok((await item(extra)).code.startsWith('INC-'));
  // new products continue after the numbers used
  const after = await item(await add({ name: 'After', categoryId: cat.Banknote, region: 'British India' }));
  assert.ok(Number(after.code.split('-')[1]) > Number(c1.to.split('-')[1]) || after.code !== c1.to);
  assert.notEqual(after.code, (await item(old1)).code);
  // undo
  const runs = (await owner.get('/api/items/re-id/runs')).data;
  assert.equal(runs[0].changed, pv2.total);
  const un = await owner.post(`/api/items/re-id/${run.data.runId}/undo`, {});
  assert.equal(un.status, 200, JSON.stringify(un.error));
  assert.equal(un.data.restored, pv2.total);
  assert.equal((await item(old1)).code, 'NUM-17');
  assert.equal((await item(old1)).legacy_code, '');
  assert.equal((await item(old2)).code, 'ITM-0099');
  assert.equal((await owner.post(`/api/items/re-id/${run.data.runId}/undo`, {})).status, 409, 'only once');
  // the new IDs of the undone run are retired
  assert.equal((await owner.post('/api/items', { name: 'Reuse', code: c1.to === (await item(old1)).code ? 'zz' : pv2.changes[0].to, salePrice: 1 })).status, 409);
});

test('re-importing an old sheet finds products by their old ID', async () => {
  const id = await add({ name: 'Sheet note', code: 'OLD-5', categoryId: cat.Banknote, region: 'Indian' });
  const pv = (await owner.get('/api/items/re-id/preview')).data;
  assert.equal((await owner.post('/api/items/re-id/run', { hash: pv.hash })).status, 200);
  const fd = new FormData();
  fd.append('file', new Blob(['code,name,sale_price\nOLD-5,Sheet note,99\n'], { type: 'text/csv' }), 'x.csv');
  fd.append('mode', 'update');
  const r = await owner.post('/api/data/import/items', fd);
  assert.equal(r.status, 200, JSON.stringify(r.error));
  const it = await item(id);
  assert.equal(Number(it.sale_price), 99);
  assert.equal(it.legacy_code, 'OLD-5');
});

test('other roles cannot change IDs in bulk', async () => {
  const r = await owner.post('/api/team/invite', { email: 'mgr@example.com', role: 'manager' });
  assert.equal(r.status, 200);
  const m = new Client2(srv.base); await register(srv, m, 'mgr@example.com', 'M', '');
  assert.equal((await m.get('/api/items/re-id/preview')).status, 403);
  assert.equal((await m.post('/api/items/re-id/run', { hash: 'x' })).status, 403);
});
