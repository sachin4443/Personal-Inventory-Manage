'use strict';
/* Phase 1 step 8: reference library – draft → approve needs source and licence; only approved entries go to the AI;
   "matched" is kept only with an approved entry the AI names; editing sends an entry back to draft.
   Grading guide – drafts are hidden; a photo needs source and licence; a new photo needs approval again. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { startServer, Client2, register } = require('./helpers');

let answer = null; let lastBody = '';
const ai = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => { lastBody = body; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] })); });
});
const JPEG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(200, 5), Buffer.from([0xFF, 0xD9])]);
const upload = async (c, type, id) => {
  const fd = new FormData(); fd.append('ownerType', type); fd.append('ownerId', String(id)); fd.append('kind', 'photo');
  fd.append('file', new Blob([JPEG], { type: 'image/jpeg' }), 'p.jpg');
  return c.post('/api/files', fd);
};
let srv; let owner; let staff; let item; let ref;
test.before(async () => {
  await new Promise((r) => ai.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${ai.address().port}`;
  srv = await startServer({ GEMINI_BASE: base, OPENAI_BASE: base });
  owner = new Client2(srv.base); await register(srv, owner, 'ref@example.com', 'Uma', 'Ref Shop');
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'f'.repeat(33), geminiModel: 'gemini-2.5-flash', order: ['gemini', 'claude', 'openai'] });
  await owner.post('/api/team/invite', { email: 'st@example.com', role: 'staff' });
  staff = new Client2(srv.base); await register(srv, staff, 'st@example.com', 'Sam', '');
  item = (await owner.post('/api/items', { name: 'Note', country: 'India', denomination: '10 Rupees', salePrice: 10, openingStock: 1 })).data.id;
  await upload(owner, 'item', item);
});
test.after(async () => { await srv.stop(); ai.closeAllConnections(); ai.close(); });

test('a draft needs source and licence to be approved; staff cannot approve', async () => {
  const r = await staff.post('/api/items/ref/entries', { kind: 'signatory', title: 'R.N. Malhotra, RBI Governor', country: 'India', yearFrom: 1985, yearTo: 1990, details: { governor: 'r.n. malhotra' } });
  assert.equal(r.status, 200, JSON.stringify(r.error)); ref = r.data.id;
  assert.equal((await staff.post(`/api/items/ref/entries/${ref}/approve`, {})).status, 403);
  const noSrc = await owner.post(`/api/items/ref/entries/${ref}/approve`, {});
  assert.equal(noSrc.status, 400); assert.match(noSrc.error.message, /source/);
  await owner.put(`/api/items/ref/entries/${ref}`, { title: 'R.N. Malhotra, RBI Governor', country: 'India', yearFrom: 1985, yearTo: 1990, details: { governor: 'R.N. Malhotra' }, source: 'Own records', licence: 'copied from a website' });
  assert.match((await owner.post(`/api/items/ref/entries/${ref}/approve`, {})).error.message, /Licence/);
  await owner.put(`/api/items/ref/entries/${ref}`, { title: 'R.N. Malhotra, RBI Governor', country: 'India', yearFrom: 1985, yearTo: 1990, details: { governor: 'R.N. Malhotra' }, source: 'Own records', licence: 'Own work' });
  assert.equal((await owner.post(`/api/items/ref/entries/${ref}/approve`, {})).status, 200);
  const e = (await owner.get('/api/items/ref/entries')).data[0];
  assert.equal(e.status, 'approved'); assert.equal(e.approved_by_name, 'Uma'); assert.equal(e.details.governor, 'R.N. Malhotra');
  assert.equal((await owner.put(`/api/items/ref/entries/${ref}`, { title: 'R.N. Malhotra', country: 'India', source: 'Own records', licence: 'Own work' })).status, 200);
  assert.equal((await owner.get('/api/items/ref/entries')).data[0].status, 'draft', 'edited: approve again');
});

test('only approved entries go to the AI; "matched" needs an entry it was given', async () => {
  answer = { fields: [{ field: 'governor', value: 'R.N. Malhotra', confidence: 0.9, basis: 'matched', ref }, { field: 'printer', value: 'Nasik', confidence: 0.9, basis: 'matched', ref: 999 }], defects: [], highlights: [], doubt: '' };
  await owner.post(`/api/items/${item}/ai-read`, {});
  assert.match(lastBody, /never use basis \\"matched\\"/, 'draft entry not given');
  let p = (await owner.get(`/api/items/${item}/ai-review`)).data.proposals;
  assert.equal(p.find((x) => x.field === 'governor').basis, 'inferred');
  await owner.post(`/api/items/ref/entries/${ref}/approve`, {});
  await owner.post(`/api/items/${item}/ai-read`, {});
  assert.match(lastBody, new RegExp(`#${ref} signatory: R\\.N\\. Malhotra`));
  p = (await owner.get(`/api/items/${item}/ai-review`)).data.proposals.filter((x) => x.status === 'pending');
  const g = p.find((x) => x.field === 'governor');
  assert.equal(g.basis, 'matched'); assert.equal(Number(g.ref_id), ref); assert.equal(g.ref_source, 'Own records');
  assert.equal(p.find((x) => x.field === 'printer').basis, 'inferred', 'unknown entry id: not matched');
  assert.equal((await owner.del(`/api/items/ref/entries/${ref}`)).status, 400, 'used by the AI: retire instead');
  assert.equal((await owner.post(`/api/items/ref/entries/${ref}/retire`, {})).status, 200);
});

test('grading guide: drafts hidden, photos need source and licence, a new photo needs approval again', async () => {
  let all = (await owner.get('/api/items/ref/grading')).data;
  assert.equal(all.length, 18); assert.ok(all.every((g) => g.status === 'empty'));
  const id = (await staff.put('/api/items/ref/grading/banknote/UNC', { description: 'No folds, sharp corners, original crispness.', source: '', licence: '' })).data.id;
  assert.equal((await upload(staff, 'grade_guide', id)).status, 200);
  assert.match((await owner.post(`/api/items/ref/grading/${id}/approve`, {})).error.message, /licence/);
  await owner.put('/api/items/ref/grading/banknote/UNC', { description: 'No folds, sharp corners, original crispness.', source: 'Our own stock, photographed by us', licence: 'Own work' });
  assert.equal((await owner.post(`/api/items/ref/grading/${id}/approve`, {})).status, 200);
  all = (await owner.get('/api/items/ref/grading?approved=1')).data;
  assert.equal(all.length, 1); assert.equal(all[0].photos.length, 1);
  await upload(owner, 'grade_guide', id);
  assert.equal((await owner.get('/api/items/ref/grading?approved=1')).data.length, 0, 'new photo: hidden until approved again');
  await owner.post(`/api/items/ref/grading/${id}/approve`, {});
  await srv.db.q(`UPDATE items SET item_type = 'banknote' WHERE id = $1`, [item]);
  const rv = (await owner.get(`/api/items/${item}/ai-review`)).data;
  assert.equal(rv.grading.length, 1); assert.equal(rv.grading[0].grade, 'UNC');
});
