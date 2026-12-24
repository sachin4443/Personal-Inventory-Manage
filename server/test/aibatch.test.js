'use strict';
/* Phase 1 step 6: whole-stock scan – estimate, one scan at a time, pause/resume/cancel, restart carries on without
   re-reading finished products, stops at the AI budget, skips products without photos, retries then fails. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { startServer, Client2, register } = require('./helpers');

let mode = 'ok'; let calls = 0;
const ai = http.createServer((req, res) => {
  req.resume(); req.on('end', () => {
    calls++;
    if (mode === 'fail') { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'bad image' } })); }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ fields: [{ field: 'denomination', value: '1 Rupee', confidence: 0.9, basis: 'read' }], defects: [], highlights: [], doubt: '' }) }] } }],
      usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100 } }));
  });
});
const JPEG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(200, 7), Buffer.from([0xFF, 0xD9])]);
let srv; let owner; let batch; const ids = [];
test.before(async () => {
  await new Promise((r) => ai.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${ai.address().port}`;
  srv = await startServer({ GEMINI_BASE: base, OPENAI_BASE: base });
  batch = require('../src/services/aibatch');
  owner = new Client2(srv.base);
  await register(srv, owner, 'scan-own@example.com', 'Asha', 'Scan Shop');
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 's'.repeat(33), geminiModel: 'gemini-2.5-flash', order: ['gemini', 'claude', 'openai'] });
  for (let n = 0; n < 6; n++) {
    const id = (await owner.post('/api/items', { name: 'Coin ' + n, salePrice: 50, openingStock: 1 })).data.id; ids.push(id);
    if (n < 5) { const fd = new FormData(); fd.append('ownerType', 'item'); fd.append('ownerId', String(id)); fd.append('kind', 'photo'); fd.append('file', new Blob([JPEG], { type: 'image/jpeg' }), 'a.jpg'); await owner.post('/api/files', fd); }
  }
});
test.after(async () => { batch.stop(); await srv.stop(); ai.closeAllConnections(); ai.close(); });
const drain = async (max = 50) => { for (let n = 0; n < max; n++) if (!(await batch.runOne())) return; };
const scans = async () => (await owner.get('/api/items/ai-scan')).data;

test('estimate counts products with photos; one scan at a time', async () => {
  const e = (await owner.post('/api/items/ai-scan/estimate', { scope: {} })).data;
  assert.equal(e.items, 5); assert.equal(e.noPhoto, 1); assert.equal(e.costInr, null, 'no prices entered: no cost guess');
  const r = await owner.post('/api/items/ai-scan', { scope: {} });
  assert.equal(r.status, 200, JSON.stringify(r.error)); assert.equal(r.data.total, 5);
  assert.equal((await owner.post('/api/items/ai-scan', { scope: {} })).status, 409);
});

test('pause stops work; a restart re-reads only the product that was cut off; resume finishes; notification', async () => {
  const id = (await scans())[0].id;
  await batch.runOne(); await batch.runOne();
  assert.equal((await scans())[0].done, 2);
  assert.equal((await owner.post(`/api/items/ai-scan/${id}/pause`, {})).data.status, 'paused');
  const before = calls;
  assert.equal(await batch.runOne(), false, 'paused: nothing to do');
  assert.equal(calls, before);
  // simulate a crash mid-product
  await srv.db.q(`UPDATE ai_batch_items SET status = 'working', tries = 1 WHERE batch_id = $1 AND item_id = $2`, [id, ids[2]]);
  assert.equal(await batch.recover(), 1);
  await owner.post(`/api/items/ai-scan/${id}/resume`, {});
  await drain();
  const s = (await scans())[0];
  assert.equal(s.status, 'done'); assert.equal(s.done, 5);
  assert.equal(calls - before, 3, 'only the 3 unfinished products were read');
  const runs = await srv.db.many('SELECT item_id, count(*)::int AS n FROM ai_runs WHERE batch_id = $1 GROUP BY item_id', [id]);
  assert.ok(runs.every((r) => r.n === 1), 'no product read twice');
  const n = await srv.db.one(`SELECT title FROM notifications WHERE title = 'AI scan finished'`);
  assert.ok(n);
  // products with pending suggestions are left out of the next scan
  assert.equal((await owner.post('/api/items/ai-scan/estimate', { scope: {} })).data.items, 0);
});

test('budget stop, resume refused while over budget; cancel', async () => {
  await srv.db.q(`UPDATE ai_proposals SET status = 'rejected'`);
  await owner.put('/api/admin/ai-budget', { capInr: 1, warnPct: 80, rates: { gemini: { in: 1000, out: 1000 } } });
  const r = await owner.post('/api/items/ai-scan', { scope: {} });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  await drain();
  const s = (await scans())[0];
  assert.equal(s.status, 'budget_stop'); assert.match(s.last_error, /budget/);
  assert.equal(s.done, 1, 'first read costs ₹1.1 and uses up the ₹1 budget');
  assert.equal((await owner.post(`/api/items/ai-scan/${s.id}/resume`, {})).status, 400);
  assert.equal((await owner.post(`/api/items/ai-scan/${s.id}/cancel`, {})).data.status, 'cancelled');
  await owner.put('/api/admin/ai-budget', { capInr: 0, warnPct: 80, rates: {} });
});

test('an AI error is retried, then the product is marked failed and the scan goes on', async () => {
  await srv.db.q(`UPDATE ai_proposals SET status = 'rejected'`);
  mode = 'fail';
  const r = await owner.post('/api/items/ai-scan', { scope: { notReadDays: 1 } });
  assert.equal(r.status, 400, 'all were read today'); 
  const r2 = await owner.post('/api/items/ai-scan', { scope: {} });
  assert.equal(r2.status, 200);
  await drain(100);
  const s = (await scans())[0];
  mode = 'ok';
  assert.equal(s.status, 'done'); assert.equal(s.failed, 5);
  const t = await srv.db.many('SELECT tries FROM ai_batch_items WHERE batch_id = $1', [s.id]);
  assert.ok(t.every((x) => x.tries === 3));
});

test('a scanner cannot start a scan', async () => {
  await owner.post('/api/team/invite', { email: 'sc2@example.com', role: 'scanner' });
  const c = new Client2(srv.base); await register(srv, c, 'sc2@example.com', 'S', '');
  assert.equal((await c.post('/api/items/ai-scan', { scope: {} })).status, 403);
  assert.equal((await c.get('/api/items/ai-scan')).status, 403);
});
