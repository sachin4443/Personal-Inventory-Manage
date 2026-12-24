'use strict';
/* Product photos for the screen: smaller copies are made from the uploaded photo, the uploaded photo itself never changes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner;
test.before(async () => { srv = await startServer(); owner = new Client2(srv.base); });
test.after(async () => { await srv.stop(); });

test('photos: screen-size copies, the original stays byte for byte, copies go when the photo is deleted; speed in Admin → System', async (t) => {
  const sharp = (() => { try { return require('sharp'); } catch (e) { return null; } })();
  if (!sharp) return t.skip('sharp not installed');
  await register(srv, owner, 'img@example.com', 'Img', 'Img Coins');
  const it = (await owner.post('/api/items', { name: '10 Rupees 1975', salePrice: 500, openingStock: 1 })).data;
  // a 3000×2000 camera-like JPEG
  const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 30 } } }).jpeg({ quality: 92 }).toBuffer();
  const fd = new FormData();
  fd.append('file', new Blob([big], { type: 'image/jpeg' }), 'front.jpg');
  fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id)); fd.append('kind', 'photo');
  const f = (await owner.post('/api/files', fd)).data;
  const slug = (await owner.get('/api/business')).data.shop_slug;
  const guest = new Client2(srv.base);

  const webp = await guest.get(`/api/shop/${slug}/photo/${f.id}?w=1080`, { raw: true, headers: { Accept: 'image/webp,image/*' } });
  assert.equal(webp.status, 200);
  assert.equal(webp.type, 'image/webp');
  const meta = await sharp(webp.buf).metadata();
  assert.equal(Math.max(meta.width, meta.height), 1080);
  assert.ok(webp.buf.length < big.length / 2, 'the copy is much smaller');
  const jpg = await guest.get(`/api/shop/${slug}/photo/${f.id}?w=480`, { raw: true, headers: { Accept: 'image/jpeg' } });
  assert.equal(jpg.type, 'image/jpeg');
  assert.equal((await sharp(jpg.buf).metadata()).width, 480);
  // true sizes: 160 and 320 are different files; AVIF when the browser takes it; no size = a small copy, never the camera photo
  const s160 = await guest.get(`/api/shop/${slug}/photo/${f.id}?w=160`, { raw: true, headers: { Accept: 'image/avif,image/webp,image/*' } });
  const s320 = await guest.get(`/api/shop/${slug}/photo/${f.id}?w=320`, { raw: true, headers: { Accept: 'image/avif,image/webp,image/*' } });
  assert.equal(s160.type, 'image/avif');
  assert.deepEqual([(await sharp(s160.buf).metadata()).width, (await sharp(s320.buf).metadata()).width], [160, 320]);
  assert.ok(s160.buf.length < s320.buf.length, 'the 160 px copy is smaller');
  const none = await guest.get(`/api/shop/${slug}/photo/${f.id}`, { raw: true, headers: { Accept: 'image/webp' } });
  assert.equal((await sharp(none.buf).metadata()).width, 320, 'no size: the 320 px copy');
  // the photo as uploaded, for zoom: unchanged
  const full = await guest.get(`/api/shop/${slug}/photo/${f.id}?full=1`, { raw: true });
  assert.ok(full.buf.equals(big), 'original unchanged');
  const row = await srv.db.one('SELECT path FROM files WHERE id = $1', [f.id]);
  assert.ok(fs.readFileSync(path.join(srv.dataDir, row.path)).equals(big), 'original on disk unchanged');
  // the owner's own view gets copies too
  const own = await owner.get(`/api/files/${f.id}?w=720`, { raw: true, headers: { Accept: 'image/webp' } });
  assert.equal(own.type, 'image/webp');
  // copies are kept on disk and removed with the photo
  const cache = path.join(srv.dataDir, 'cache', 'img');
  assert.ok(fs.readdirSync(cache).length >= 3);
  const del = await owner.req('DELETE', `/api/files/${f.id}`); assert.equal(del.ok, true, JSON.stringify(del));
  assert.equal(fs.readdirSync(cache).length, 0, 'copies removed with the photo');

  // speed report for the site admin (the first user is the admin)
  const sys = (await owner.get('/api/admin/system')).data;
  assert.ok(sys.speed.requests > 0);
  assert.ok(sys.speed.routes.some((r) => r.route.startsWith('GET /api/shop/:slug/photo')), JSON.stringify(sys.speed.routes.map((r) => r.route)));
  assert.ok(!JSON.stringify(sys.speed).includes(slug), 'no shop keys / values in the report');
});
