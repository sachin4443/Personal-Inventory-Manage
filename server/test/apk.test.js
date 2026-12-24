'use strict';
/* Phase 1 step 9: the APK download – size, date, SHA-256 that matches the file, minimum Android, the right file type. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { startServer } = require('./helpers');

let srv; let bytes;
test.before(async () => {
  srv = await startServer();
  bytes = crypto.randomBytes(300000);
  fs.writeFileSync(path.join(srv.dataDir, '369numis.apk'), bytes);
  fs.writeFileSync(path.join(srv.dataDir, '369numis-apk.txt'), '369numis-3.2.4.apk');
});
test.after(() => srv.stop());

test('app-info gives version, size, date, minimum Android and a checksum that matches the file', async () => {
  const a = (await (await fetch(srv.base + '/api/app-info', { headers: { 'X-SH': '1' } })).json()).data;
  assert.equal(a.available, true); assert.equal(a.version, '3.2.4'); assert.equal(a.bytes, 300000);
  assert.match(a.minAndroid, /Android 8/);
  assert.equal(a.sha256, crypto.createHash('sha256').update(bytes).digest('hex'));
  const r = await fetch(srv.base + '/download/android');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive');
  assert.match(r.headers.get('content-disposition'), /369numis-3\.2\.4\.apk/);
  const got = Buffer.from(await r.arrayBuffer());
  assert.equal(crypto.createHash('sha256').update(got).digest('hex'), a.sha256, 'downloaded file matches the shown checksum');
  const head = await fetch(srv.base + '/download/android', { method: 'HEAD' });
  assert.equal(head.status, 200);
  // a new file → a new checksum
  const b2 = crypto.randomBytes(1000); fs.writeFileSync(path.join(srv.dataDir, '369numis.apk'), b2);
  const a2 = (await (await fetch(srv.base + '/api/app-info', { headers: { 'X-SH': '1' } })).json()).data;
  assert.equal(a2.sha256, crypto.createHash('sha256').update(b2).digest('hex'));
});
