/* Compression: API JSON (catalogue, search, collections, settings) goes out as Brotli or gzip like pages and assets,
   with "Vary: Accept-Encoding"; photos (already compressed) are not compressed again. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const zlib = require('zlib');
const { startServer, Client2, register } = require('./helpers');
const { bigPhoto } = require('./e2e/photo');

let srv; let photoId;
// Node's fetch would quietly unpack the answer: plain http shows what was really sent
const raw = (u, enc) => new Promise((resolve, reject) => {
  http.get(srv.base + u, { headers: { 'Accept-Encoding': enc } }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  }).on('error', reject);
});
test.before(async () => {
  srv = await startServer();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'zip@example.com', 'Ravi', 'Zip Coins');
  await owner.put('/api/business', { name: 'Zip Coins', shopSlug: 'zip-coins', shopEnabled: true });
  for (let n = 0; n < 12; n++) { // enough products for a catalogue of a few KB
    const it = (await owner.post('/api/items', { name: `1 Rupee 19${40 + n} King George VI silver coin`, salePrice: 500 + n, openingStock: 1, inShop: true, published: true, description: 'A clear silver coin with sharp details on both sides.' })).data;
    if (!n) {
      const fd = new FormData(); fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id)); fd.append('kind', 'photo');
      fd.append('file', new Blob([bigPhoto(800, 640)], { type: 'image/jpeg' }), 'p.jpg');
      photoId = (await owner.req('POST', '/api/files', fd)).data.id;
    }
  }
});
test.after(() => srv.stop());

test('API JSON is sent with Brotli (or gzip), with Vary: Accept-Encoding', async () => {
  for (const u of ['/api/market', '/api/shop/zip-coins', '/api/settings/public', '/api/tools/search?limit=20']) {
    const br = await raw(u, 'br, gzip');
    assert.equal(br.status, 200, u);
    assert.equal(br.headers['content-encoding'], 'br', 'Brotli on ' + u);
    assert.match(br.headers.vary || '', /Accept-Encoding/i, 'Vary on ' + u);
    assert.equal(JSON.parse(zlib.brotliDecompressSync(br.body)).ok, true, 'unpacks to the same JSON');
    const gz = await raw(u, 'gzip');
    assert.equal(gz.headers['content-encoding'], 'gzip', 'gzip fallback on ' + u);
    assert.equal(JSON.parse(zlib.gunzipSync(gz.body)).ok, true);
    const plain = await raw(u, 'identity');
    assert.equal(plain.headers['content-encoding'], undefined, 'plain for a client without compression');
    assert.equal(JSON.parse(plain.body).ok, true);
  }
});

test('answers under 1 KB go out as they are (compressing them would only add work)', async () => {
  const small = await raw('/api/learn', 'br, gzip');
  assert.equal(small.status, 200);
  assert.ok(small.body.length < 1024);
  assert.equal(small.headers['content-encoding'], undefined);
});

test('pages and assets stay compressed; photos are not compressed again', async () => {
  const page = await raw('/', 'br, gzip');
  assert.equal(page.headers['content-encoding'], 'br');
  const js = /\/assets\/index-[^"]+\.js/.exec(zlib.brotliDecompressSync(page.body).toString())[0];
  const asset = await raw(js, 'br, gzip');
  assert.equal(asset.headers['content-encoding'], 'br', 'app code');
  const img = await raw(`/api/shop/zip-coins/photo/${photoId}?w=480`, 'br, gzip');
  assert.equal(img.status, 200);
  assert.match(img.headers['content-type'], /^image\//);
  assert.equal(img.headers['content-encoding'], undefined, 'a photo is sent as it is');
});
