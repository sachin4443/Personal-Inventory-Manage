'use strict';
/* 369numis AI Smart Photo (original kept untouched next to the edited photo, safe retries, main photo) and the AI description check (approve / reject / undo). */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { startServer, Client2, register } = require('./helpers');

const JPEG = (n) => Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(300, n), Buffer.from([0xFF, 0xD9])]);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/* fake Google Gemini: answers the description check */
const seen = []; const rotateCalls = []; const imageCalls = []; const searchCalls = []; const keyCalls = []; const gptCalls = []; let imageMode = 'ok';
const ai = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    seen.push(body);
    if (/^\/v1\/models/.test(req.url)) return send(200, { data: [{ id: 'gpt-old' }, { id: 'gpt-5-mini' }, { id: 'gpt-4o-mini-tts' }] });
    if (/^\/v1\/chat\/completions/.test(req.url)) { // ChatGPT
      const model = (/"model":"([\w.-]+)"/.exec(body) || [])[1];
      gptCalls.push(model);
      if (/NO-CREDIT/.test(body)) return send(429, { error: { message: 'You exceeded your current quota, please check your plan and billing details.', type: 'insufficient_quota', code: 'insufficient_quota' } });
      if (model === 'gpt-retired') return send(404, { error: { code: 'model_not_found', message: 'The model `gpt-retired` does not exist or you do not have access to it.' } });
      return send(200, { choices: [{ message: { content: JSON.stringify({ changed: true, description: 'Fixed by GPT.', reason: 'spelling', notes: [] }) } }] });
    }
    if (/GONE-ALL/.test(body)) return send(404, { error: { code: 404, status: 'NOT_FOUND', message: 'models/x is not found for API version v1beta.' } });
    if (/GPT-SWITCH/.test(body)) return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: m, quota id: GenerateRequestsPerDayPerProjectPerModel-FreeTier.' } });
    if (/LIMITED-ONE/.test(body)) return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests, limit: 10, model: gemini-x. Please retry in 7.5s.' } });
    if (req.method === 'GET' && /\/models/.test(req.url)) return send(200, { models: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-helium', 'gemini-4-neon'].map((n) => ({ name: 'models/' + n, supportedGenerationMethods: ['generateContent'] })) });
    if (/ROTATE-ONE/.test(body)) {
      const model = (/models\/([\w.-]+):generateContent/.exec(req.url) || [])[1] || (/"model":"([\w.-]+)"/.exec(body) || [])[1];
      rotateCalls.push(model);
      if (model === 'gemini-4-hydrogen') return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: gemini-4-hydrogen, quota id: GenerateRequestsPerDayPerProjectPerModel-FreeTier.' } });
      if (model === 'gemini-3.8-flash') return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 5, model: gemini-3.8-flash, quota id: GenerateRequestsPerMinutePerProjectPerModel-FreeTier. Please retry in 30s.' } });
      if (model === 'gemini-4-neon') return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded, limit: 0, model: gemini-4-neon, quota id: GenerateRequestsPerDayPerProjectPerModel-FreeTier.' } });
    }
    if (/TWOKEYS/.test(body)) {
      keyCalls.push(req.headers['x-goog-api-key'].slice(-4));
      if (req.headers['x-goog-api-key'].startsWith('AIzaSyg')) return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric: generate_requests_with_search, limit: 20, model: m, quota id: GenerateRequestsPerDayPerProjectPerModel-FreeTier.' } });
    }
    if (/google_search/.test(body) && /SEARCH(ROT|NONE)/.test(body)) { // one model after another
      const model = (/models\/([\w.-]+):generateContent/.exec(req.url) || [])[1];
      searchCalls.push(model);
      if (model === 'gemini-4-hydrogen' || model === 'gemini-4-neon') return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: `Quota exceeded for metric: generate_requests_with_search, limit: 0, model: ${model}, quota id: GenerateRequestsPerDayPerProjectPerModel-FreeTier.` } });
      if (model === 'gemini-3.8-flash' || /SEARCHNONE/.test(body)) return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: `Quota exceeded for metric: generate_requests_with_search, limit: 20, model: ${model}, quota id: GenerateRequestsPerDayPerProjectPerModel-FreeTier.` } });
    }
    if (/google_search/.test(body)) { // market price check (web search)
      if (/NOMATCH-NOTE/.test(body)) return send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ found: false, matches: [], note: 'No listing found.' }) }] } }] });
      const ans = { found: true, low: 900, high: 1500, typical: 1200, confidence: 'high', note: 'UNC fetches more.',
        matches: [{ site: 'eBay', title: '10 Rupees 1986 UNC', price: 1200, currency: 'INR', condition: 'UNC', url: 'https://www.ebay.com/itm/123' },
          { site: 'Made up shop', title: 'Same note', price: 1500, currency: 'INR', condition: 'UNC', url: 'https://made-up.example/x' }] };
      return send(200, { candidates: [{ content: { parts: [{ text: 'Found these.\n' + JSON.stringify(ans) }] }, groundingMetadata: { groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc', title: 'ebay.com' } }] } }] });
    }
    if (/responseModalities/.test(body)) { // AI HD (image model)
      imageCalls.push(req.url);
      if (imageMode === 'zero') return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 0, model: gemini-3-pro-image' } });
      return send(200, { candidates: [{ content: { parts: [{ text: 'Here it is' }, { inlineData: { mimeType: 'image/png', data: PNG.toString('base64') } }] } }] });
    }
    if (/\/interactions/.test(req.url)) return send(404, { error: { code: 404, message: 'not found' } }); // this fake answers only on generateContent
    if (/careful editor and numismatist/.test(body)) {
      return send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ changed: true, description: 'Note received in UNC condition.', reason: 'spelling', notes: ['Grade looks fine.'] }) }] } }] });
    }
    if (/DAILY-MODEL/.test(body) && /gemini-2\.5-flash/.test(req.url)) return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: gemini-2.5-flash, quota id: GenerateRequestsPerDayPerProjectPerModel-FreeTier.' } });
    if (/DAILY-ONE/.test(body)) return send(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota. Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 50, quota id: GenerateRequestsPerDayPerProjectPerModel-FreeTier.' } });
    if (/SLOW-ONE/.test(body)) { setTimeout(() => { try { send(200, { candidates: [] }); } catch (e) { /* gone */ } }, 3000); return; } // never answers in time
    const ids = [...body.matchAll(/\\"id\\":(\d+)/g)].map((m) => Number(m[1]));
    const items = ids.map((id) => {
      const desc = (new RegExp(`\\\\"id\\\\":${id},\\\\"details\\\\":\\\\"(?:[^\\\\]|\\\\[^"])*\\\\",\\\\"description\\\\":\\\\"((?:[^\\\\]|\\\\[^"])*)\\\\"`).exec(body) || [])[1] || '';
      if (/recieved/.test(desc)) return { id, changed: true, description: desc.replace('recieved', 'received').replace('1987', '1986'), reason: 'spelling; year did not match the details' };
      if (!desc) return { id, changed: true, description: 'A 5 Rupees coin from India.', reason: 'written from the details' };
      return { id, changed: false, description: desc, reason: '' };
    });
    send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ items }) }] } }] });
  });
});

let srv; let owner; let base;
test.before(async () => {
  await new Promise((r) => ai.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${ai.address().port}`;
  srv = await startServer({ GEMINI_BASE: base, OPENAI_BASE: base });
  owner = new Client2(srv.base);
  await register(srv, owner, 'photo@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
});
test.after(async () => { await srv.stop(); ai.closeAllConnections(); ai.close(); });

function form(itemId, extra = {}) {
  const fd = new FormData();
  fd.append('ownerType', 'item'); fd.append('ownerId', String(itemId)); fd.append('kind', 'photo');
  fd.append('file', new Blob([extra.file || JPEG(1)]), 'note.jpg');
  if (extra.original) fd.append('original', new Blob([extra.original]), 'IMG_2041.jpg');
  if (extra.key) fd.append('uploadKey', extra.key);
  if (extra.meta) fd.append('meta', JSON.stringify(extra.meta));
  return fd;
}

test('AI Smart Photo: the original is kept untouched next to the edited photo', async () => {
  const item = (await owner.post('/api/items', { name: '10 Rupees 1986', salePrice: 350, openingStock: 1 })).data;
  const first = await owner.post('/api/files', form(item.id, { file: PNG }));
  assert.equal(first.status, 200, JSON.stringify(first.error));
  // a camera photo: edited display photo + the original, byte for byte
  const original = Buffer.concat([JPEG(9), Buffer.from('EXIF-and-everything-else')]);
  let r = await owner.post('/api/files', form(item.id, { original, key: 'cap-1', meta: { smart: 1, trimmed: true, size: [1600, 1200] } }));
  assert.equal(r.status, 200, JSON.stringify(r.error));
  const shot = r.data;
  assert.ok(shot.original_id, 'linked to its original');
  assert.deepEqual(shot.meta, { smart: 1, trimmed: true, size: [1600, 1200] });
  // the original is downloadable for the team, exactly as it was sent
  const got = await owner.get(`/api/files/${shot.original_id}`, { raw: true });
  assert.equal(got.status, 200);
  assert.ok(got.buf.equals(original), 'the original is not changed');
  // the item lists the photos only (the original rides along), the shop never shows the original
  let it = (await owner.get(`/api/items/${item.id}`)).data;
  assert.deepEqual(it.files.map((f) => f.id), [first.data.id, shot.id]);
  assert.equal(it.files[1].original_id, shot.original_id);
  const pub = (await new Client2(srv.base).get(`/api/shop/sita-coins/items/${item.id}`)).data.item;
  assert.deepEqual(pub.photos.map(Number), [first.data.id, shot.id].map(Number));
  assert.equal((await fetch(`${srv.base}/api/shop/sita-coins/photo/${shot.original_id}?full=1`)).status, 404);

  // a retry (network dropped after the server saved it) does not make a second copy
  r = await owner.post('/api/files', form(item.id, { original, key: 'cap-1' }));
  assert.equal(r.status, 200);
  assert.equal(r.data.id, shot.id);
  assert.equal(r.data.duplicate, true);
  it = (await owner.get(`/api/items/${item.id}`)).data;
  assert.equal(it.files.length, 2);
  const n = await srv.db.one(`SELECT count(*)::int AS n FROM files WHERE owner_id = $1 AND kind = 'original'`, [item.id]);
  assert.equal(n.n, 1);

  // make it the main photo: first in the app, in the shop and in the product preview
  assert.equal((await owner.post(`/api/files/${shot.id}/primary`, {})).status, 200);
  it = (await owner.get(`/api/items/${item.id}`)).data;
  assert.equal(it.files[0].id, shot.id);
  const pub2 = (await new Client2(srv.base).get(`/api/shop/sita-coins/items/${item.id}`)).data.item;
  assert.equal(Number(pub2.photos[0]), Number(shot.id));
  const list = (await owner.get('/api/items?q=10%20Rupees')).data;
  assert.equal(Number((list.items || list).find((x) => x.id === item.id).thumb_id), Number(shot.id));

  // the original must be a photo
  r = await owner.post('/api/files', form(item.id, { original: Buffer.from('%PDF-1.4 not a photo') }));
  assert.equal(r.status, 400);

  // removing the photo removes its original too (record and file on disk)
  const row = await srv.db.one('SELECT path FROM files WHERE id = $1', [shot.original_id]);
  const disk = path.join(srv.dataDir, row.path);
  assert.ok(fs.existsSync(disk));
  assert.equal((await owner.del(`/api/files/${shot.id}`)).status, 200);
  assert.equal(await srv.db.one('SELECT id FROM files WHERE id = $1', [shot.original_id]), null);
  assert.ok(!fs.existsSync(disk), 'original file removed from disk');
});

test('AI description check: suggestions only, approve / reject / undo, nothing changes by itself', async () => {
  const a = (await owner.post('/api/items', { name: '10 Rupees 1986', yearSeries: '1986', denomination: '10 Rupees', description: 'Note recieved from 1987 lot, UNC.', salePrice: 350 })).data;
  const b = (await owner.post('/api/items', { name: '1 Rupee 1990', description: 'Clean coin, good shine.', salePrice: 50 })).data;
  const c = (await owner.post('/api/items', { name: '5 Rupees coin', denomination: '5 Rupees', country: 'India', description: '', salePrice: 30 })).data;
  // without an AI key: a clear message
  let r = await owner.post('/api/agent/desc-check/run', { after: 0 });
  assert.equal(r.status, 400);
  assert.match(r.error.message, /needs an AI key/);
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'g'.repeat(33), geminiModel: 'gemini-2.5-flash', order: ['gemini', 'claude', 'openai'] });
  // run in steps until done
  let after = 0; let total = 0; let steps = 0;
  for (;;) {
    r = await owner.post('/api/agent/desc-check/run', { after, size: 2 });
    assert.equal(r.status, 200, JSON.stringify(r.error));
    total += r.data.suggested; after = r.data.next; steps++;
    if (r.data.done) break;
    assert.ok(steps < 10);
  }
  assert.equal(total, 1, 'only the wrong description gets a suggestion');
  assert.match(seen.join(''), /recieved/, 'descriptions were sent to the AI');
  // nothing changed yet
  assert.equal((await owner.get(`/api/items/${a.id}`)).data.description, 'Note recieved from 1987 lot, UNC.');
  let page = (await owner.get('/api/agent/desc-check')).data;
  assert.equal(page.list.length, 1);
  const s = page.list[0];
  assert.equal(s.item_id, a.id);
  assert.equal(s.old_value, 'Note recieved from 1987 lot, UNC.');
  assert.equal(s.new_value, 'Note received from 1986 lot, UNC.');
  assert.match(s.reason, /spelling/);
  assert.match(s.by_ai, /Gemini/);
  // a second run does not suggest the same item again while one is waiting
  r = await owner.post('/api/agent/desc-check/run', { after: 0, size: 10 });
  assert.equal(r.data.suggested, 0);

  // approve: applied, and can be undone
  r = await owner.post(`/api/agent/desc-check/${s.id}/approve`, {});
  assert.equal(r.status, 200, JSON.stringify(r.error));
  assert.equal(r.data.status, 'approved');
  assert.equal((await owner.get(`/api/items/${a.id}`)).data.description, 'Note received from 1986 lot, UNC.');
  r = await owner.post(`/api/agent/desc-check/${s.id}/undo`, {});
  assert.equal(r.status, 200, JSON.stringify(r.error));
  assert.equal(r.data.status, 'undone');
  assert.equal((await owner.get(`/api/items/${a.id}`)).data.description, 'Note recieved from 1987 lot, UNC.');

  // empty descriptions are written only when asked; approve with the owner's own edit
  r = await owner.post('/api/agent/desc-check/run', { after: 0, size: 10, writeEmpty: true });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  page = (await owner.get('/api/agent/desc-check')).data;
  const forC = page.list.find((x) => x.item_id === c.id);
  assert.ok(forC);
  r = await owner.post(`/api/agent/desc-check/${forC.id}/approve`, { value: 'A 5 Rupees coin from India, 2019.' });
  assert.equal(r.status, 200);
  assert.equal((await owner.get(`/api/items/${c.id}`)).data.description, 'A 5 Rupees coin from India, 2019.');

  // reject: nothing changes
  const forA = page.list.find((x) => x.item_id === a.id);
  r = await owner.post(`/api/agent/desc-check/${forA.id}/reject`, {});
  assert.equal(r.data.status, 'rejected');
  assert.equal((await owner.get(`/api/items/${a.id}`)).data.description, 'Note recieved from 1987 lot, UNC.');

  // edited by hand after the check: approving does not overwrite it
  await owner.post('/api/agent/desc-check/run', { after: 0, size: 10 });
  const again = (await owner.get('/api/agent/desc-check')).data.list.find((x) => x.item_id === a.id);
  await owner.put(`/api/items/${a.id}`, { ...(await owner.get(`/api/items/${a.id}`)).data, description: 'Typed by hand.' });
  r = await owner.post('/api/agent/desc-check/approve', { ids: [again.id] });
  assert.equal(r.data.approved, 0);
  assert.equal(r.data.failed.length, 1);
  assert.equal((await owner.get(`/api/items/${a.id}`)).data.description, 'Typed by hand.');
  page = (await owner.get('/api/agent/desc-check?status=done')).data;
  assert.ok(page.list.some((x) => x.id === again.id && x.status === 'stale'));
  assert.ok(page.counts.undone >= 1 && page.counts.rejected >= 1);
  assert.equal(b.description, 'Clean coin, good shine.');
});

test('AI description check: a slow AI does not break the check – a clear "try again" answer in time, and the item can be skipped', async () => {
  const agent = require('../src/services/agent');
  agent.setRequestLimit(1500);
  try {
    // only the slow item is left to check (the others already have suggestions or are done)
    await srv.db.q(`UPDATE items SET active = false`);
    const slow = (await owner.post('/api/items', { name: 'SLOW-ONE note', description: 'A note.', salePrice: 10 })).data;
    const ok = (await owner.post('/api/items', { name: 'Fine coin', description: 'Clean coin, good shine.', salePrice: 10 })).data;
    const t0 = Date.now();
    let r = await owner.post('/api/agent/desc-check/run', { after: 0, size: 4 });
    assert.ok(Date.now() - t0 < 2900, 'answers within the time limit, not after the AI gives up');
    assert.equal(r.status, 400);
    assert.match(r.error.message, /timeout/);
    assert.equal(r.error.extra.transient, true, 'marked as "try again", so the page retries instead of stopping');
    // the page then skips the one item that keeps failing, and goes on with the next
    r = await owner.post('/api/agent/desc-check/run', { after: 0, skip: true });
    assert.equal(r.status, 200);
    assert.equal(r.data.skipped.id, slow.id);
    assert.equal(r.data.done, false);
    r = await owner.post('/api/agent/desc-check/run', { after: r.data.next, size: 4 });
    assert.equal(r.status, 200, JSON.stringify(r.error));
    assert.equal(r.data.checked, 1);
    assert.equal(r.data.done, true);
    assert.equal((await owner.get(`/api/items/${ok.id}`)).data.description, 'Clean coin, good shine.');
  } finally { agent.setRequestLimit(80_000); }
});

test('AI description check: the free limit per minute says how long to wait; the limit for the day stops the check', async () => {
  await srv.db.q(`UPDATE items SET active = false`);
  const lim = (await owner.post('/api/items', { name: 'LIMITED-ONE note', description: 'A note.', salePrice: 10 })).data;
  let r = await owner.post('/api/agent/desc-check/run', { after: 0 });
  assert.equal(r.status, 400);
  assert.match(r.error.message, /limit per minute/);
  assert.deepEqual([r.error.extra.rateLimit, r.error.extra.transient], [true, true]);
  assert.ok(r.error.extra.retryAfter >= 8 && r.error.extra.retryAfter <= 10, 'wait as long as Google says: ' + r.error.extra.retryAfter);
  require('../src/services/agent').resetGeminiRest();
  await owner.put(`/api/items/${lim.id}`, { ...(await owner.get(`/api/items/${lim.id}`)).data, active: false });
  await owner.post('/api/items', { name: 'DAILY-ONE note', description: 'A note.', salePrice: 10 });
  r = await owner.post('/api/agent/desc-check/run', { after: 0 });
  assert.equal(r.status, 400);
  assert.match(r.error.message, /All \d+ Gemini models of this key were tried.*today's limit used.*start again tomorrow/);
  assert.equal(r.error.extra.transient, false, 'the page stops instead of trying again all day');
  require('../src/services/agent').resetGeminiRest();
});

test('AI description check: when one Gemini model has used its limit for the day, another model of the same key is used', async () => {
  await srv.db.q(`UPDATE items SET active = false`);
  await owner.post('/api/items', { name: 'DAILY-MODEL note', description: 'Note recieved in UNC.', salePrice: 10 });
  const r = await owner.post('/api/agent/desc-check/run', { after: 0 });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  assert.equal(r.data.checked, 1);
  assert.doesNotMatch(r.data.by, /gemini-2\.5-flash/);
});

test('Gemini: a used-up model is switched by itself, and left alone afterwards (no wasted requests)', async () => {
  const agent = require('../src/services/agent');
  agent.resetGeminiRest();
  await owner.put('/api/admin/agent', { geminiModel: 'gemini-4-hydrogen' });
  await srv.db.q(`UPDATE items SET active = false`);
  await owner.post('/api/items', { name: 'ROTATE-ONE note', description: 'Note recieved in UNC.', salePrice: 10 });
  let r = await owner.post('/api/agent/desc-check/run', { after: 0 });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  assert.match(r.data.by, /gemini-helium/, 'the model with free limit left answered');
  assert.deepEqual(rotateCalls, ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-helium']);
  // the next request goes straight to the model that works: the used-up ones are not asked again
  rotateCalls.length = 0;
  await srv.db.q(`DELETE FROM ai_suggestions`);
  r = await owner.post('/api/agent/desc-check/run', { after: 0 });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  assert.deepEqual(rotateCalls, ['gemini-helium']);
  agent.resetGeminiRest();
});

test('AI check of an item being edited: a suggestion and notes, nothing saved', async () => {
  require('../src/services/agent').resetGeminiRest();
  await owner.put('/api/admin/agent', { geminiModel: 'gemini-4-hydrogen' });
  const it = (await owner.post('/api/items', { name: 'Edit check note', salePrice: 50, description: 'Note recieved in UNC condition.' })).data;
  const r = await owner.post('/api/items/ai-check', { name: it.name, description: it.description, grade: 'UNC' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.changed, true);
  assert.equal(r.data.description, 'Note received in UNC condition.');
  assert.deepEqual(r.data.notes, ['Grade looks fine.']);
  assert.equal((await owner.get('/api/items/' + it.id)).data.description, 'Note recieved in UNC condition.');
  assert.equal((await owner.post('/api/items/ai-check', {})).status, 400);
});

test('AI HD: a new display photo from the image model; original kept; undo puts the old one back', async () => {
  require('../src/services/agent').resetGeminiRest();
  const it = (await owner.post('/api/items', { name: 'HD note', salePrice: 50 })).data;
  const up = await owner.post('/api/files', form(it.id, { original: JPEG(7) }));
  assert.equal(up.status, 200, JSON.stringify(up.data));
  const photoId = up.data.id; const origId = up.data.original_id;
  assert.ok(origId);
  imageMode = 'zero';
  const z = await owner.post(`/api/files/${photoId}/ai-hd`, {});
  assert.equal(z.status, 400);
  assert.match(z.error.message, /billing/);
  imageMode = 'ok';
  const hd = await owner.post(`/api/files/${photoId}/ai-hd`, {});
  assert.equal(hd.status, 200, JSON.stringify(hd.data));
  assert.equal(hd.data.original_id, origId);
  assert.match(hd.data.meta.aiHd, /Gemini/);
  const photos = async () => (await owner.get(`/api/items/${it.id}`)).data.files.filter((f) => f.kind === 'photo');
  let list = await photos();
  assert.deepEqual(list.map((f) => f.id), [hd.data.id]);
  const got = await owner.get(`/api/files/${hd.data.id}`, { raw: true });
  assert.equal(got.buf.subarray(1, 4).toString(), 'PNG');
  const og = await owner.get(`/api/files/${origId}`, { raw: true });
  assert.ok(og.buf.equals(JPEG(7))); // the original is untouched
  const u = await owner.post(`/api/files/${hd.data.id}/ai-hd/undo`, {});
  assert.equal(u.status, 200, JSON.stringify(u.data));
  list = await photos();
  assert.deepEqual(list.map((f) => [f.id, f.original_id]), [[photoId, origId]]);
  // AI HD again, then delete the photo: the original and the kept old photo go too
  const hd2 = await owner.post(`/api/files/${photoId}/ai-hd`, {});
  assert.equal(hd2.status, 200);
  assert.equal((await owner.del(`/api/files/${hd2.data.id}`)).status, 200);
  for (const id of [photoId, origId]) assert.equal((await owner.get(`/api/files/${id}`, { raw: true })).status, 404);
});

test('Market prices: the AI searches other portals; unverified links are marked; the price changes only when asked', async () => {
  require('../src/services/agent').resetGeminiRest();
  const it = (await owner.post('/api/items', { name: '10 Rupees 1986 note', salePrice: 700, grade: 'UNC' })).data;
  const other = (await owner.post('/api/items', { name: 'Rare token NOMATCH-NOTE', salePrice: 50 })).data;
  let r = await owner.post('/api/agent/price-check/run', { id: it.id });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.data.found, true);
  assert.equal(Number(r.data.typical), 1200);
  assert.deepEqual(r.data.matches.map((m) => [m.site, m.verified]), [['eBay', true], ['Made up shop', false]]);
  assert.equal((await owner.get('/api/items/' + it.id)).data.sale_price, 700); // nothing changed by itself
  r = await owner.post('/api/agent/price-check/run', { id: other.id });
  assert.equal(r.data.found, false);
  assert.equal(r.data.typical, null);
  const list = (await owner.get('/api/agent/price-check')).data.list;
  const row = list.find((x) => x.id === it.id);
  assert.equal(Number(row.low), 900);
  assert.equal(Number(row.high), 1500);
  assert.equal(list.find((x) => x.id === other.id).found, false);
  r = await owner.post(`/api/agent/price-check/${it.id}/apply`, { price: 1200 });
  assert.equal(r.status, 200);
  assert.equal((await owner.get('/api/items/' + it.id)).data.sale_price, 1200);
  assert.equal((await owner.post(`/api/agent/price-check/${it.id}/apply`, { price: 0 })).status, 400);
});

test('Market prices: when one Gemini model cannot search (not free / used up), the key\'s other models are tried', async () => {
  const agent = require('../src/services/agent'); agent.resetGeminiRest();
  await owner.put('/api/admin/agent', { geminiModel: 'gemini-4-hydrogen' });
  const a = (await owner.post('/api/items', { name: 'SEARCHROT note', salePrice: 100 })).data;
  let r = await owner.post('/api/agent/price-check/run', { id: a.id });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.match(r.data.by, /gemini-helium/);
  assert.deepEqual(searchCalls, ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-helium']);
  // the used-up ones are left alone next time
  searchCalls.length = 0;
  r = await owner.post('/api/agent/price-check/run', { id: a.id });
  assert.equal(r.status, 200);
  assert.deepEqual(searchCalls, ['gemini-helium']);
  // every model used up: one clear message naming them, and the page stops for today
  agent.resetGeminiRest(); searchCalls.length = 0;
  const b = (await owner.post('/api/items', { name: 'SEARCHNONE note', salePrice: 100 })).data;
  r = await owner.post('/api/agent/price-check/run', { id: b.id });
  assert.equal(r.status, 400);
  assert.equal(r.error.extra.daily, true);
  assert.match(r.error.message, /All 4 Gemini models/);
  assert.match(r.error.message, /hydrogen: not in the free plan/);
  assert.match(r.error.message, /helium: today's limit used/);
  // plain (non-search) requests keep their own limits
  agent.resetGeminiRest();
});


test('AI is only for the users the admin turned it on for (the admin always has it)', async () => {
  const inv = await owner.post('/api/team/invite', { email: 'ai-staff@example.com', role: 'manager' });
  assert.equal(inv.status, 200, JSON.stringify(inv));
  const staff = new Client2(srv.base);
  const me = await register(srv, staff, 'ai-staff@example.com', 'Lakhan', '');
  assert.equal(me.user.ai, false);
  assert.equal((await owner.get('/api/auth/me')).data.user.ai, true, 'the admin always has AI');
  const body = { name: 'A note', description: 'Note recieved.' };
  for (const [m, u, b] of [['post', '/api/items/ai-check', body], ['post', '/api/items/ai-listing', { mime: 'image/jpeg', image: 'x' }], ['get', '/api/agent/status'], ['get', '/api/agent/price-check'], ['post', '/api/agent/desc-check/run', {}], ['post', '/api/agent/write', {}]]) {
    const r = await staff[m](u, b);
    assert.equal(r.status, 403, `${u} without AI: ${r.status}`);
    assert.match(r.error.message, /AI features are not turned on/);
  }
  const users = (await owner.get('/api/admin/users')).data;
  const u = users.find((x) => x.email === 'ai-staff@example.com');
  assert.equal(u.ai_enabled, false);
  assert.equal((await owner.put('/api/admin/users/' + u.id, { aiEnabled: true })).status, 200);
  assert.equal((await staff.get('/api/auth/me')).data.user.ai, true);
  assert.equal((await staff.post('/api/items/ai-check', body)).status, 200);
  assert.equal((await staff.get('/api/agent/status')).status, 200);
  await owner.put('/api/admin/users/' + u.id, { aiEnabled: false });
  assert.equal((await staff.post('/api/items/ai-check', body)).status, 403);
  // an approval link from the email still opens without signing in
  assert.notEqual((await new Client2(srv.base).get('/api/agent/approval/' + 'a'.repeat(40))).status, 403);
});

test('Gemini used up → ChatGPT answers at once, without telling the user; a retired ChatGPT model is replaced by itself', async () => {
  const agent = require('../src/services/agent');
  agent.resetGeminiRest();
  await owner.put('/api/admin/agent', { openaiKey: 'sk-' + 'o'.repeat(40), openaiModel: 'GPT-Retired', order: ['gemini', 'openai', 'claude'] }); // typed in capitals: saved in lower case
  await owner.put('/api/admin/agent', { order: ['gemini', 'openai', 'claude'] });
  gptCalls.length = 0;
  const t0 = Date.now();
  const r = await owner.post('/api/items/ai-check', { name: 'GPT-SWITCH note', description: 'Note recieved.' });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.data.description, 'Fixed by GPT.');
  assert.ok(Date.now() - t0 < 15000, 'no waiting before ChatGPT');
  assert.deepEqual(gptCalls, ['gpt-retired', 'gpt-5-mini']);
  assert.equal((await owner.get('/api/admin/agent')).data.ai.openai.model, 'gpt-5-mini', 'the working model is saved');
  const { by, ...shown } = r.data; assert.ok(by); // kept for the record, not shown in the app
  assert.ok(!JSON.stringify(shown).match(/Gemini|instead|ChatGPT/), 'no switch notice: ' + JSON.stringify(shown));
  const nc = await owner.post('/api/items/ai-check', { name: 'GPT-SWITCH NO-CREDIT note', description: 'Note recieved.' });
  assert.match(nc.error.message, /OpenAI API account has no credit.*separately from a ChatGPT Plus/);
  await owner.put('/api/admin/agent', { clearOpenaiKey: true, order: ['gemini', 'claude', 'openai'] });
});

test('Gemini Auto: the key\'s model list for Admin; Auto tries every model; when none is found, one clear message', async () => {
  require('../src/services/agent').resetGeminiRest();
  assert.equal((await owner.put('/api/admin/agent', { geminiModel: 'Auto' })).status, 200);
  assert.equal((await owner.get('/api/admin/agent')).data.ai.gemini.model, 'auto');
  const ms = (await owner.get('/api/admin/agent/gemini-models')).data.models;
  assert.ok(ms.includes('gemini-3.8-flash') && ms.includes('gemini-helium'), JSON.stringify(ms));
  const ok = await owner.post('/api/items/ai-check', { name: 'Auto note', description: 'Note recieved in UNC condition.' });
  assert.equal(ok.status, 200, JSON.stringify(ok));
  assert.equal((await owner.get('/api/admin/agent')).data.ai.gemini.model, 'auto', 'Auto stays Auto');
  const gone = await owner.post('/api/items/ai-check', { name: 'GONE-ALL note', description: 'x' });
  assert.notEqual(gone.status, 200);
  assert.match(gone.error.message, /None of the 4 Gemini models of this key could answer/);
  await owner.put('/api/admin/agent', { geminiModel: 'gemini-4-hydrogen' });
});
