'use strict';
/* Phase 1 step 10: an offline draft sent twice (lost connection, retry, two at once) makes one product only. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner;
test.before(async () => { srv = await startServer(); owner = new Client2(srv.base); await register(srv, owner, 'ck@example.com', 'Kiran', 'Key Shop'); });
test.after(() => srv.stop());

test('same clientKey returns the first product; different keys make new ones', async () => {
  const body = { name: 'Draft from phone', clientKey: '6f1c2a9e-1b2c-4d5e-8f90-aaaaaaaaaaaa', openingStock: 1, itemType: 'banknote' };
  const a = await owner.post('/api/items', body);
  assert.equal(a.ok, true, JSON.stringify(a));
  const b = await owner.post('/api/items', body);
  assert.equal(b.data.id, a.data.id); assert.equal(b.data.again, true);
  const both = await Promise.all([1, 2, 3].map(() => owner.post('/api/items', { ...body, clientKey: 'k-same-time' })));
  assert.ok(both.every((r) => r.ok), JSON.stringify(both.map((r) => r.status)));
  assert.equal(new Set(both.map((r) => r.data.id)).size, 1, 'three at once → one product');
  const n = (await srv.db.one(`SELECT count(*)::int AS n FROM items WHERE name = 'Draft from phone'`)).n;
  assert.equal(n, 2);
  // photos with uploadKey are not duplicated either
  const JPEG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(300, 9), Buffer.from([0xFF, 0xD9])]);
  const up = () => { const fd = new FormData(); fd.append('ownerType', 'item'); fd.append('ownerId', String(a.data.id)); fd.append('kind', 'photo'); fd.append('uploadKey', body.clientKey + '-0'); fd.append('file', new Blob([JPEG], { type: 'image/jpeg' }), 'front.jpg'); return owner.post('/api/files', fd); };
  const p1 = await up(); const p2 = await up();
  assert.equal(p1.ok, true); assert.equal(p2.data.id, p1.data.id);
  // the key does not leak into history as a change
  const v = await owner.get(`/api/items/${a.data.id}/versions`);
  assert.equal(v.data.length, 1);
});
