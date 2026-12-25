'use strict';
/* Phase 1 step 11: restore test of a backup (separate test area, live data untouched), broken backups reported as
   failed, monthly-test settings, off-site copy, and a real restore that includes the Phase 1 tables. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, Client2, register } = require('./helpers');

const JPEG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(400, 7), Buffer.from([0xFF, 0xD9])]);
const upload = async (c, id) => {
  const fd = new FormData(); fd.append('ownerType', 'item'); fd.append('ownerId', String(id)); fd.append('kind', 'photo');
  fd.append('file', new Blob([JPEG], { type: 'image/jpeg' }), 'p.jpg');
  return c.post('/api/files', fd);
};
let srv; let owner; let item;
const counts = async () => (await srv.db.one(`SELECT (SELECT count(*) FROM items)::int AS items, (SELECT count(*) FROM item_versions)::int AS versions,
  (SELECT count(*) FROM files)::int AS files, (SELECT count(*) FROM ref_entries)::int AS refs`));
const latestDir = async () => path.join(srv.dataDir, (await srv.db.one('SELECT path FROM backups ORDER BY id DESC LIMIT 1')).path);

test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base); await register(srv, owner, 'bk@example.com', 'Bina', 'Backup Shop');
  item = (await owner.post('/api/items', { name: 'India 1 Rupee 1943', country: 'India', denomination: '1 Rupee', year: '1943' })).data.id;
  await owner.post('/api/items', { name: 'India 10 Rupees 1970' });
  assert.equal((await upload(owner, item)).ok, true);
  await owner.put(`/api/items/${item}`, { name: 'India 1 Rupee 1943 (edited)' });
  await owner.post('/api/items/ref/entries', { kind: 'signatory', title: 'C.D. Deshmukh', source: 'Own notes', licence: 'Own work' });
});
test.after(() => srv.stop());

test('a good backup passes the restore test and the live data is not touched', async () => {
  assert.equal((await owner.post('/api/data/backups', {})).ok, true);
  const dir = await latestDir();
  const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.equal(man.counts.items, 2); assert.ok(man.counts.item_versions >= 3); assert.equal(man.counts.ref_entries, 1);
  assert.ok(Object.keys(man.files).length >= 1, 'file checksums in the manifest');
  const before = await counts();
  const r = await owner.post('/api/data/backups/test', {});
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.ok, true, r.data.summary);
  assert.match(r.data.summary, /^Passed: /);
  assert.equal(r.data.details.tables.items.restored, 2);
  assert.ok(r.data.details.files.ok >= 1);
  assert.deepEqual(await counts(), before, 'live tables unchanged');
  assert.equal((await srv.db.one(`SELECT count(*)::int AS n FROM information_schema.schemata WHERE schema_name LIKE 'restore_test_%'`)).n, 0, 'test area removed');
  const list = await owner.get('/api/data/backups/tests');
  assert.equal(list.data[0].ok, true);
});

test('broken backups are reported as failed', async () => {
  const dir = await latestDir();
  const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const f = Object.keys(man.files)[0];
  const at = path.join(dir, 'files', f);
  const good = fs.readFileSync(at);
  // 1. a damaged photo
  fs.writeFileSync(at, Buffer.from('not the photo'));
  let r = (await owner.post('/api/data/backups/test', {})).data;
  assert.equal(r.ok, false); assert.match(r.summary, /File changed or damaged/);
  // 2. a missing photo
  fs.rmSync(at);
  r = (await owner.post('/api/data/backups/test', {})).data;
  assert.equal(r.ok, false); assert.match(r.summary, /File missing in the backup/);
  fs.writeFileSync(at, good);
  assert.equal((await owner.post('/api/data/backups/test', {})).data.ok, true, 'passes again once repaired');
  // 3. data.json edited (a row removed) → checksum differs
  const dj = path.join(dir, 'data.json'); const raw = fs.readFileSync(dj, 'utf8');
  const doc = JSON.parse(raw); doc.data.items.pop(); fs.writeFileSync(dj, JSON.stringify(doc));
  r = (await owner.post('/api/data/backups/test', {})).data;
  assert.equal(r.ok, false); assert.match(r.summary, /changed after the backup/);
  // 4. truncated data.json
  fs.writeFileSync(dj, raw.slice(0, 50));
  r = (await owner.post('/api/data/backups/test', {})).data;
  assert.equal(r.ok, false); assert.match(r.summary, /cannot be read/);
  // 5. row counts don't match the manifest (manifest edited)
  fs.writeFileSync(dj, raw);
  const mj = path.join(dir, 'manifest.json'); const m2 = JSON.parse(fs.readFileSync(mj, 'utf8')); m2.counts.items = 5; fs.writeFileSync(mj, JSON.stringify(m2));
  r = (await owner.post('/api/data/backups/test', {})).data;
  assert.equal(r.ok, false); assert.match(r.summary, /items: 2 rows restored, 5 expected/);
  m2.counts.items = 2; fs.writeFileSync(mj, JSON.stringify(m2));
  assert.equal((await owner.post('/api/data/backups/test', {})).data.ok, true);
  const tests = (await owner.get('/api/data/backups/tests')).data;
  assert.ok(tests.filter((t) => !t.ok).length >= 5);
});

test('off-site copy folder and the monthly setting', async () => {
  const bad = await owner.put('/api/admin/features', { dailyBackup: true, backupKeep: 14, backupCopyDir: path.join(srv.dataDir, 'x') });
  assert.equal(bad.status, 400, 'inside the data folder is refused');
  assert.equal((await owner.put('/api/admin/features', { backupCopyDir: 'relative/folder' })).status, 400);
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'offsite-'));
  const ok = await owner.put('/api/admin/features', { dailyBackup: true, backupKeep: 14, monthlyRestoreTest: false, backupCopyDir: to });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.data.monthlyRestoreTest, false);
  const bk = (await owner.post('/api/data/backups', {})).data;
  const row = (await owner.get('/api/data/backups')).data.find((b) => b.id === bk.id);
  assert.equal(row.copied, true);
  const copyDir = (await srv.db.one('SELECT copied_to FROM backups WHERE id = $1', [bk.id])).copied_to;
  // the copy that leaves the server is encrypted: no readable data.json, only data.json.enc that the secret key opens
  assert.ok(!fs.existsSync(path.join(copyDir, 'data.json')), 'no plain data off the server');
  assert.ok(fs.existsSync(path.join(copyDir, 'data.json.enc')) && fs.existsSync(path.join(copyDir, 'manifest.json')));
  const sealed = fs.readFileSync(path.join(copyDir, 'data.json.enc'));
  assert.ok(!sealed.includes('"items"'), 'not readable without the key');
  const plain = require('../src/services/backup').openBackup(sealed);
  assert.equal(plain.toString(), fs.readFileSync(path.join(srv.dataDir, (await srv.db.one('SELECT path FROM backups WHERE id = $1', [bk.id])).path, 'data.json')).toString(), 'the key opens it, byte for byte');
  await owner.put('/api/admin/features', { dailyBackup: true, backupKeep: 14, backupCopyDir: '' });
  fs.rmSync(to, { recursive: true, force: true });
});

test('a real restore brings back the Phase 1 tables too', async () => {
  const bk = (await owner.post('/api/data/backups', {})).data;
  const before = await counts();
  await owner.post('/api/items', { name: 'Added after the backup' });
  await srv.db.q('DELETE FROM ref_entries');
  const res = await owner.post(`/api/data/backups/${bk.id}/restore`, { confirm: 'RESTORE' });
  assert.equal(res.ok, true, JSON.stringify(res));
  const after = await counts();
  assert.equal(after.items, before.items); assert.equal(after.refs, before.refs); assert.equal(after.files, before.files);
  assert.equal(after.versions, before.versions, 'product history is the backup\'s, not doubled by the trigger');
  const hist = await owner.get(`/api/items/${item}/versions`);
  assert.equal(hist.ok, true); assert.ok(hist.data.length >= 2, 'history of the edit is back');
});
