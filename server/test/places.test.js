'use strict';
/* Phase 2 step 1: places, inventory fields on products, and the "locations → places" step with preview, run and undo. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let scanner; let biz;
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base); await register(srv, owner, 'pl@example.com', 'Pooja', 'Place Shop');
  biz = (await srv.db.one('SELECT id FROM businesses ORDER BY id LIMIT 1')).id;
});
test.after(() => srv.stop());

test('places: nested, no duplicates, no loops, only empty ones deleted', async () => {
  const vault = (await owner.post('/api/items/places', { name: 'Vault A' })).data.id;
  const album = (await owner.post('/api/items/places', { name: 'Album 3', parentId: vault })).data.id;
  const page = (await owner.post('/api/items/places', { name: 'Page 12', parentId: album })).data.id;
  assert.equal((await owner.post('/api/items/places', { name: 'album 3', parentId: vault })).status, 409);
  assert.equal((await owner.put(`/api/items/places/${vault}`, { name: 'Vault A', parentId: page })).status, 400, 'loop refused');
  const list = (await owner.get('/api/items/places')).data;
  const p = list.find((x) => x.id === page);
  assert.equal(p.path, 'Vault A › Album 3 › Page 12'); assert.equal(p.kind, 'page');
  assert.equal(list.find((x) => x.id === vault).kind, 'vault');
  const it = (await owner.post('/api/items', { name: 'India 1 Rupee 1966', placeId: page, acquiredFrom: 'Auction lot 44', acquiredOn: '2026-03-01', openingStock: 1 })).data;
  const got = (await owner.get('/api/items/' + it.id)).data;
  assert.equal(got.place, 'Vault A › Album 3 › Page 12'); assert.equal(got.acquired_from, 'Auction lot 44');
  assert.equal((await owner.del(`/api/items/places/${album}`)).status, 409, 'not empty');
  // filter by a place includes everything inside it
  assert.deepEqual((await owner.get(`/api/items?place=${vault}`)).data.map((x) => x.id), [it.id]);
  assert.equal((await owner.get('/api/items?place=none')).data.length, 0);
  // another business's place is refused
  const other = new Client2(srv.base); await register(srv, other, 'pl2@example.com', 'Other', 'Other Shop');
  assert.notEqual((await other.post('/api/items', { name: 'X', placeId: page })).status, 200);
  assert.equal((await srv.db.one(`SELECT count(*)::int AS n FROM items WHERE name = 'X'`)).n, 0);
});

test('scanner sees the place but not the supplier or consignor, and cannot set them', async () => {
  const inv = await owner.post('/api/team/invite', { email: 'scan@example.com', role: 'scanner' });
  assert.equal(inv.status, 200);
  scanner = new Client2(srv.base); await register(srv, scanner, 'scan@example.com', 'Sanjay', '');
  const it = (await owner.get('/api/items')).data[0];
  const seen = await scanner.get('/api/items/' + it.id);
  assert.equal(seen.status, 200);
  assert.ok(seen.data.place); assert.equal(seen.data.acquired_from, undefined); assert.equal(seen.data.cost_price, undefined);
  assert.equal((await scanner.put('/api/items/' + it.id, { acquiredFrom: 'changed', name: 'India 1 Rupee 1966' })).status, 200);
  assert.equal((await owner.get('/api/items/' + it.id)).data.acquired_from, 'Auction lot 44', 'scanner cannot change it');
  assert.equal((await scanner.post('/api/items/places', { name: 'Hidden box' })).status, 403);
});

test('locations → places: preview, run exactly as previewed, undo', async () => {
  for (const [n, loc] of [['A', 'Album 7, Page 2'], ['B', 'album 7 , page 2'], ['C', 'Vault A > Box 1'], ['D', 'Shelf 2']]) {
    await owner.post('/api/items', { name: 'Note ' + n, location: loc, openingStock: 1 });
  }
  const pv = (await owner.get('/api/items/places/from-text')).data;
  assert.equal(pv.products, 4);
  assert.deepEqual(pv.lines.map((l) => [l.path, l.count, l.isNew]), [['Album 7 › Page 2', 2, true], ['Shelf 2', 1, true], ['Vault A › Box 1', 1, true]]);
  assert.ok(pv.newPlaces.includes('Vault A › Box 1') && !pv.newPlaces.includes('Vault A'), 'existing Vault A reused');
  const before = await srv.db.one('SELECT count(*)::int AS n FROM places');
  // a change after the preview makes the run refuse
  await owner.post('/api/items', { name: 'Note E', location: 'Shelf 2', openingStock: 1 });
  assert.equal((await owner.post('/api/items/places/from-text', { hash: pv.hash })).status, 409);
  const pv2 = (await owner.get('/api/items/places/from-text')).data;
  const run = await owner.post('/api/items/places/from-text', { hash: pv2.hash });
  assert.equal(run.status, 200, JSON.stringify(run.error));
  assert.equal(run.data.products, 5);
  const rows = await srv.db.many(`SELECT name, location, place_path(place_id) AS path FROM items WHERE name LIKE 'Note %' ORDER BY name`);
  assert.deepEqual(rows.map((r) => r.path), ['Album 7 › Page 2', 'Album 7 › Page 2', 'Vault A › Box 1', 'Shelf 2', 'Shelf 2']);
  assert.equal(rows[0].location, 'Album 7, Page 2', 'free text kept');
  assert.equal((await owner.get('/api/items/places/from-text')).data.products, 0);
  // undo: a product moved by hand since keeps its new place
  const d = await srv.db.one(`SELECT id FROM items WHERE name = 'Note D'`);
  const vault = await srv.db.one(`SELECT id FROM places WHERE name = 'Vault A'`);
  await owner.put('/api/items/' + d.id, { placeId: vault.id });
  const u = await owner.post(`/api/items/places/from-text/${run.data.runId}/undo`, {});
  assert.equal(u.status, 200); assert.equal(u.data.restored, 4); assert.equal(u.data.moved, 1);
  assert.equal((await srv.db.one('SELECT count(*)::int AS n FROM places')).n, before.n, 'places it made are gone again');
  assert.equal((await owner.post(`/api/items/places/from-text/${run.data.runId}/undo`, {})).status, 409);
});

test('places survive a backup: restore test passes and a restore puts them back with their paths', async () => {
  // a place moved under a place made later must still come back
  const late = (await owner.post('/api/items/places', { name: 'Safe Z' })).data.id;
  const early = await srv.db.one(`SELECT id FROM places WHERE name = 'Vault A'`);
  assert.equal((await owner.put(`/api/items/places/${early.id}`, { name: 'Vault A', parentId: late })).status, 200);
  const before = (await owner.get('/api/items/places')).data.map((p) => p.path).sort();
  assert.ok(before.includes('Safe Z › Vault A › Album 3 › Page 12'));
  const bk = await owner.post('/api/data/backups', {});
  assert.equal(bk.ok, true);
  const t = await owner.post('/api/data/backups/test', {});
  assert.equal(t.data.ok, true, JSON.stringify(t.data));
  await owner.post('/api/items/places', { name: 'After backup' });
  const id = (await owner.get('/api/data/backups')).data[0].id;
  const r = await owner.post(`/api/data/backups/${id}/restore`, { confirm: 'RESTORE' });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  assert.deepEqual((await owner.get('/api/items/places')).data.map((p) => p.path).sort(), before);
});
