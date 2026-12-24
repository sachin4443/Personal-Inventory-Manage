'use strict';
/* Phase 1 step 5: AI read of a product → per-field proposals; nothing changes until staff accept; reject leaves it;
   edit; stale when the product changed; accept-all-high skips grade; history shows AI / edited; doubt → expert flag. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { startServer, Client2, register } = require('./helpers');

const JPEG = (n) => Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(300, n), Buffer.from([0xFF, 0xD9])]);
let answer = null; const calls = [];
const ai = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => {
    calls.push({ url: req.url, images: (body.match(/inline_data/g) || []).length, body });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 200 } }));
  });
});
let srv; let owner; let item; let base;
test.before(async () => {
  await new Promise((r) => ai.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${ai.address().port}`;
  srv = await startServer({ GEMINI_BASE: base, OPENAI_BASE: base });
  owner = new Client2(srv.base);
  await register(srv, owner, 'own@example.com', 'Meera', 'Read Shop');
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'r'.repeat(33), geminiModel: 'gemini-2.5-flash', order: ['gemini', 'claude', 'openai'] });
  const cat = (await owner.post('/api/categories', { name: 'Banknote' })).data.id;
  item = (await owner.post('/api/items', { name: 'Old note', categoryId: cat, country: 'India', salePrice: 500, openingStock: 1 })).data.id;
});
test.after(async () => { await srv.stop(); ai.closeAllConnections(); ai.close(); });

const photo = async (id, n) => {
  const fd = new FormData();
  fd.append('ownerType', 'item'); fd.append('ownerId', String(id)); fd.append('kind', 'photo');
  fd.append('file', new Blob([JPEG(n)], { type: 'image/jpeg' }), `p${n}.jpg`);
  const r = await owner.post('/api/files', fd); assert.equal(r.status, 200, JSON.stringify(r.error));
};
const ANSWER = {
  fields: [
    { field: 'denomination', value: '10 Rupees', confidence: 0.97, basis: 'read' },
    { field: 'year_series', value: '1986', confidence: 0.9, basis: 'read' },
    { field: 'governor', value: 'r.n. malhotra', confidence: 0.88, basis: 'matched' },
    { field: 'serial_no', value: '', confidence: 0, basis: 'unknown' },
    { field: 'country', value: 'India', confidence: 0.99, basis: 'read' },
    { field: 'grade', value: 'VF', confidence: 0.9, basis: 'inferred' },
    { field: 'printer', value: 'Nasik', confidence: 0.6, basis: 'inferred' }
  ],
  defects: ['two folds', 'small stain'], highlights: ['star'], doubt: 'Colours look flat, possibly a colour copy.'
};

test('a read needs a photo; then proposals are made from all photos and nothing on the product changes', async () => {
  answer = ANSWER;
  const none = await owner.post(`/api/items/${item}/ai-read`, {});
  assert.equal(none.status, 400); assert.match(none.error.message, /photo/i);
  await photo(item, 1); await photo(item, 2);
  const before = (await owner.get('/api/items/' + item)).data;
  const r = await owner.post(`/api/items/${item}/ai-read`, {});
  assert.equal(r.status, 200, JSON.stringify(r.error));
  assert.equal(calls.at(-1).images, 2, 'front and back sent');
  assert.match(calls.at(-1).body, /never say an item is genuine/i);
  const rv = (await owner.get(`/api/items/${item}/ai-review`)).data;
  const by = Object.fromEntries(rv.proposals.map((p) => [p.field, p]));
  assert.ok(!by.country, 'same as now: no proposal');
  assert.ok(!by.serial_no, 'unknown: no proposal');
  assert.equal(by.governor.proposed, 'R.N. Malhotra');
  assert.equal(by.governor.basis, 'inferred', 'no reference library: never "matched"');
  assert.match(by.grade.note, /two folds/);
  assert.equal(by.expert_flag.proposed, 'doubtful');
  assert.match(by.expert_flag.note, /copy/);
  assert.deepEqual(JSON.parse(by.highlights.proposed), ['star']);
  assert.ok(rv.run.raw_output.fields.length === 7, 'raw answer kept');
  const after = (await owner.get('/api/items/' + item)).data;
  for (const k of ['denomination', 'year_series', 'governor', 'grade', 'expert_flag', 'printer']) assert.equal(after[k], before[k], k + ' unchanged');
  const q = (await owner.get('/api/items/ai-review')).data;
  assert.equal(q.length, 1); assert.equal(q[0].pending, rv.proposals.length); assert.equal(q[0].doubtful, true);
});

test('accept all high-confidence skips grade, highlights, doubt and low ones; reject; edit; history', async () => {
  const hi = await owner.post(`/api/items/${item}/ai-accept-high`, {});
  assert.equal(hi.data.accepted, 2, 'denomination, year (governor is only a guess without a library entry)');
  let it = (await owner.get('/api/items/' + item)).data;
  assert.equal(it.denomination, '10 Rupees'); assert.equal(it.governor, ''); assert.equal(it.grade, '');
  await owner.post(`/api/items/ai-proposals/${(await owner.get(`/api/items/${item}/ai-review`)).data.proposals.find((x) => x.field === 'governor' && x.status === 'pending').id}`, { action: 'accept' });
  const rv = (await owner.get(`/api/items/${item}/ai-review`)).data;
  const p = (f) => rv.proposals.find((x) => x.field === f && x.status === 'pending');
  assert.equal((await owner.post(`/api/items/ai-proposals/${p('printer').id}`, { action: 'reject' })).data.status, 'rejected');
  assert.equal((await owner.get('/api/items/' + item)).data.printer, '', 'reject leaves it');
  assert.equal((await owner.post(`/api/items/ai-proposals/${p('grade').id}`, { action: 'edit', value: 'XF' })).data.status, 'edited');
  assert.equal((await owner.post(`/api/items/ai-proposals/${p('expert_flag').id}`, { action: 'accept' })).status, 200);
  assert.equal((await owner.post(`/api/items/ai-proposals/${p('expert_flag').id}`, { action: 'accept' })).status, 409, 'once only');
  it = (await owner.get('/api/items/' + item)).data;
  assert.equal(it.grade, 'XF'); assert.equal(it.expert_flag, 'doubtful'); assert.match(it.expert_note, /copy/);
  const h = (await owner.get(`/api/items/${item}/versions`)).data;
  assert.ok(h.some((v) => v.source === 'ai' && v.changes.some((c) => c.field === 'governor')), 'history: AI');
  assert.ok(h.some((v) => v.source === 'ai_edited' && v.changes.some((c) => c.field === 'grade' && c.to === 'XF')), 'history: edited');
  assert.ok(h.filter((v) => v.source.startsWith('ai')).every((v) => v.by === 'Meera'), 'who approved');
});

test('a proposal is stale when the product changed since the read; a new read replaces undecided ones', async () => {
  answer = { fields: [{ field: 'printer', value: 'Dewas', confidence: 0.95, basis: 'read' }, { field: 'metal', value: 'Paper', confidence: 0.4, basis: 'inferred' }], defects: [], highlights: [], doubt: '' };
  await owner.post(`/api/items/${item}/ai-read`, {});
  let rv = (await owner.get(`/api/items/${item}/ai-review`)).data;
  const pr = rv.proposals.find((x) => x.field === 'printer' && x.status === 'pending');
  await owner.put('/api/items/' + item, { printer: 'Salboni' });
  const r = await owner.post(`/api/items/ai-proposals/${pr.id}`, { action: 'accept' });
  assert.equal(r.status, 409);
  assert.equal((await owner.get('/api/items/' + item)).data.printer, 'Salboni');
  await owner.post(`/api/items/${item}/ai-read`, {});
  rv = (await owner.get(`/api/items/${item}/ai-review`)).data;
  assert.equal(rv.proposals.filter((x) => x.status === 'pending' && x.field === 'metal').length, 1, 'no duplicates');
  assert.match(rv.summaryDraft, /10 Rupees banknote, India, 1986; signed by R\.N\. Malhotra/);
});

test('roles: a scanner can ask for a read but cannot decide; AI usage is logged', async () => {
  await owner.post('/api/team/invite', { email: 'scan@example.com', role: 'scanner' });
  const s = new Client2(srv.base); await register(srv, s, 'scan@example.com', 'S', '');
  await srv.db.q('UPDATE users SET ai_enabled = true WHERE email = $1', ['scan@example.com']);
  assert.equal((await s.post(`/api/items/${item}/ai-read`, {})).status, 200);
  const pid = (await owner.get(`/api/items/${item}/ai-review`)).data.proposals.find((x) => x.status === 'pending').id;
  assert.equal((await s.post(`/api/items/ai-proposals/${pid}`, { action: 'accept' })).status, 403);
  assert.equal((await s.get('/api/items/ai-review')).status, 403);
  const u = (await owner.get('/api/admin/ai-usage')).data;
  assert.ok(u.byFeature.some((f) => f.feature === 'item_read' && f.calls >= 4));
});
