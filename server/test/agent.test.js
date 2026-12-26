'use strict';
/* AI Agent: captions (Claude, faked here), connection to Facebook / Instagram (a fake Graph API server), posts, schedule, approval, publishing. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { startServer, Client2, register } = require('./helpers');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(200, 7), Buffer.from([0xFF, 0xD9])]);

/* ---- fake Graph API ---- */
const calls = [];
const fake = { failIg: false, failToken: false, gemini: 'ok', openai: 'ok' };
const aiCalls = [];
const graph = http.createServer((req, res) => {
  let body = Buffer.alloc(0);
  req.on('data', (c) => { body = Buffer.concat([body, c]); });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const path = u.pathname.replace(/^\/v24\.0\//, '');
    const q = Object.fromEntries(u.searchParams);
    const form = (req.headers['content-type'] || '').startsWith('application/x-www-form-urlencoded') ? Object.fromEntries(new URLSearchParams(body.toString())) : {};
    calls.push({ method: req.method, path, q, form, raw: body.toString('latin1'), type: req.headers['content-type'] || '' });
    const send = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
    // fake Google Gemini and OpenAI
    if (fake.gemini === 'retired' && /gemini-2\.5-flash/.test(u.pathname + body.toString())) { aiCalls.push({ who: 'gemini', path: u.pathname }); return send(404, { error: { code: 404, message: 'models/gemini-2.5-flash is not found for API version v1beta', status: 'NOT_FOUND' } }); }
    if (fake.gemini === 'busy' && /gemini-2\.5-flash/.test(u.pathname + body.toString())) { aiCalls.push({ who: 'gemini', path: u.pathname, busy: true }); return send(503, { error: { code: 503, message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.', status: 'UNAVAILABLE' } }); }
    if (u.pathname === '/v1beta/models' && req.method === 'GET') {
      aiCalls.push({ who: 'gemini', path: u.pathname });
      return send(200, { models: ['gemini-4-live', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'text-embedding-005', 'gemini-4-carbon'].map((n) => ({ name: 'models/' + n, supportedGenerationMethods: /embed/.test(n) ? ['embedContent'] : ['generateContent'] })) });
    }
    if (u.pathname === '/v1beta/interactions') {
      const b = JSON.parse(body.toString());
      aiCalls.push({ who: 'gemini', path: u.pathname, key: req.headers['x-goog-api-key'], body: b });
      if (fake.gemini === 'quota') return send(429, { error: { code: 429, message: 'Resource has been exhausted (e.g. check quota).', status: 'RESOURCE_EXHAUSTED' } });
      return send(200, { id: 'i1', object: 'interaction', status: 'completed', model: b.model, steps: [{ type: 'user_input', content: [{ type: 'text', text: b.input }] }, { type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ headline: 'Hydrogen headline', caption: 'Written by Gemini 4', hashtags: ['coins'] }) }] }] });
    }
    if (/^\/v1beta\/models\/[^/]+:generateContent$/.test(u.pathname)) {
      aiCalls.push({ who: 'gemini', path: u.pathname, key: req.headers['x-goog-api-key'], body: JSON.parse(body.toString()) });
      if (fake.gemini === 'quota') return send(429, { error: { code: 429, message: 'Resource has been exhausted (e.g. check quota).', status: 'RESOURCE_EXHAUSTED' } });
      if (/inline_data/.test(body.toString())) {
        return send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(fake.listing || { name: '10 Rupees 1986 Banknote', category: 'banknote', subcategory: 'Republic India', region: 'indian', country: 'India', denomination: '10 Rupees', yearSeries: '1986', governor: 'R.N. Malhotra', serialNo: '', grade: 'unc', metal: '', description: 'An Indian 10 Rupees note.', confidence: 'High' }) }] } }] });
      }
      return send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ headline: 'Gemini headline', caption: 'Written by Gemini', hashtags: ['coins'] }) }] } }] });
    }
    if (u.pathname === '/v1/chat/completions') {
      aiCalls.push({ who: 'openai', key: req.headers.authorization, body: JSON.parse(body.toString()) });
      if (fake.openai === 'quota') return send(429, { error: { message: 'You exceeded your current quota, please check your plan and billing details.', type: 'insufficient_quota' } });
      return send(200, { choices: [{ message: { role: 'assistant', content: '```json\n' + JSON.stringify({ headline: 'GPT headline', caption: 'Written by ChatGPT', hashtags: ['notes', '#old coins'] }) + '\n```' } }] });
    }
    const token = q.access_token || form.access_token || (/name="access_token"\r\n\r\n([^\r]+)/.exec(body.toString('latin1')) || [])[1];
    if (fake.failToken && token) return send(400, { error: { message: 'Error validating access token: Session has expired', code: 190 } });
    if (path === 'perm-test') return send(400, { error: { message: "(#200) Any of the pages_read_engagement, pages_manage_metadata, pages_read_user_content, pages_manage_ads, pages_show_list or pages_messaging permission(s) must be granted before impersonating a user's page.", code: 200 } });
    if (path === 'debug_token') return send(200, { data: { scopes: fake.scopes || ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'instagram_basic', 'instagram_content_publish'] } });
    if (path === 'oauth/access_token') return send(200, { access_token: q.code ? 'short-user' : 'long-user' });
    if (path === 'me/accounts') return send(200, { data: [{ id: '111', name: 'Page A', access_token: 'pt-a' }, { id: '222', name: 'Page B', access_token: 'pt-b', instagram_business_account: { id: '999', username: 'page_b_ig' } }] });
    if (req.method === 'GET' && /^\d+$/.test(path)) return send(200, { id: path, name: 'Sita Coins Page', instagram_business_account: { id: '1789', username: 'sitacoins' } });
    if (req.method === 'POST' && /^\d+\/photos$/.test(path)) return send(200, { id: 'photo1', post_id: path.split('/')[0] + '_post1' });
    if (req.method === 'POST' && /^\d+\/media$/.test(path)) return fake.failIg ? send(400, { error: { message: 'Only photo or video can be accepted as media type.', code: 9004 } }) : send(200, { id: 'cont1' });
    if (req.method === 'GET' && path === 'cont1') return send(200, { status_code: 'FINISHED' });
    if (req.method === 'POST' && /^\d+\/media_publish$/.test(path)) return send(200, { id: 'igmedia1' });
    return send(404, { error: { message: 'Unknown path ' + path } });
  });
});

let srv; let owner; let other; let agent; let gbase; let itemId; let claudeParams = null;

test.before(async () => {
  await new Promise((r) => graph.listen(0, '127.0.0.1', r));
  gbase = `http://127.0.0.1:${graph.address().port}`;
  srv = await startServer({ GRAPH_BASE: gbase, FACEBOOK_BASE: 'https://fb.example', GEMINI_BASE: gbase, OPENAI_BASE: gbase });
  agent = require('../src/services/agent');
  owner = new Client2(srv.base); other = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/business', { shopSlug: 'sita-coins', shopEnabled: true, whatsapp: '919876543210' });
  itemId = (await owner.post('/api/items', { name: '10 Rupees 1986', denomination: '10 Rupees', country: 'India', yearSeries: '1986', grade: 'UNC', salePrice: 350, openingStock: 1 })).data.id;
  const fd = new FormData(); fd.append('file', new Blob([PNG]), 'a.png'); fd.append('ownerType', 'item'); fd.append('ownerId', String(itemId));
  await owner.post('/api/files', fd);
});
test.after(async () => { await srv.stop(); graph.close(); });

function postForm(data, img = JPEG) {
  const fd = new FormData();
  fd.append('data', JSON.stringify(data));
  if (img) fd.append('image', new Blob([img], { type: 'image/jpeg' }), 'post.jpg');
  return fd;
}

test('AI agent: captions, connection, schedule, approval email, publish to Facebook + Instagram', async () => {
  // only managers / owners; a user without the business cannot use it
  await register(srv, other, 'other@example.com', 'Other', 'Other Shop');
  assert.equal((await other.get('/api/agent/posts/1')).status, 403, 'AI is off for a new user');
  const otherId = (await owner.get('/api/admin/users')).data.find((u) => u.email === 'other@example.com').id;
  await owner.put('/api/admin/users/' + otherId, { aiEnabled: true }); // with AI on, another business still sees nothing of this one
  assert.equal((await other.get('/api/agent/posts/1')).status, 404);

  let st = (await owner.get('/api/agent/status')).data;
  assert.equal(st.ai.configured, false);
  assert.equal(st.account.connected, false);

  // without a Claude key: a template caption with the product link and hashtags
  let w = (await owner.post('/api/agent/write', { itemIds: [itemId], tone: 'premium', language: 'hinglish' })).data;
  assert.equal(w.source, 'template');
  assert.match(w.caption, /10 Rupees 1986/);
  assert.match(w.caption, new RegExp(`/shop/[a-z0-9-]+/p/${itemId}`));
  assert.match(w.caption, /#numismatics/);
  assert.equal((await owner.post('/api/agent/write', { itemIds: [] })).status, 400);

  // with a key (admin): Claude writes it – the request asks for JSON, uses the set model and fallbacks
  assert.equal((await owner.put('/api/admin/agent', { apiKey: 'not-a-key' })).status, 400);
  assert.equal((await owner.put('/api/admin/agent', { apiKey: 'sk-ant-api03-' + 'x'.repeat(30), model: 'claude-opus-5-5', effort: 'low' })).ok, true);
  const adm = (await owner.get('/api/admin/agent')).data;
  assert.equal(adm.ai.hasKey, true);
  assert.ok(!JSON.stringify(adm).includes('xxxxxxxx'), 'the key is never sent back');
  agent.setClaudeFactory((key) => ({
    beta: { messages: { create: async (p) => { claudeParams = { ...p, key }; return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ headline: 'Rare 786 note', caption: 'Collectors, look at this!\nOrder today.', hashtags: ['#coins', 'indian notes', 'numismatics'] }) }] }; } } }
  }));
  w = (await owner.post('/api/agent/write', { itemIds: [itemId], tone: 'festive', language: 'en', occasion: 'Diwali' })).data;
  assert.equal(w.source, 'ai');
  assert.equal(w.headline, 'Rare 786 note');
  assert.match(w.caption, /^Collectors, look at this!/);
  assert.match(w.caption, /#coins #indiannotes #numismatics$/);
  assert.equal(claudeParams.model, 'claude-opus-5-5');
  assert.equal(claudeParams.fallbacks, 'default');
  assert.deepEqual(claudeParams.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(claudeParams.output_config.format.type, 'json_schema');
  assert.match(claudeParams.messages[0].content, /Diwali/);
  assert.match(claudeParams.messages[0].content, /grade UNC/);
  assert.ok(claudeParams.key.startsWith('sk-ant-api03-'));
  agent.setClaudeFactory(() => ({ beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } } }));
  w = (await owner.post('/api/agent/write', { itemIds: [itemId] })).data;
  assert.equal(w.source, 'template', 'a refusal falls back to the ready-made caption');
  assert.match(w.warning, /Claude: declined/);

  // suggestion: a product with a photo and an evening time
  const sug = (await owner.get('/api/agent/suggest')).data;
  assert.equal(sug.item.id, itemId);
  assert.ok(new Date(sug.scheduledAt) > new Date());

  // connect by pasting a page token: checked against Facebook, Instagram found
  assert.equal((await owner.put('/api/agent/meta/manual', { pageId: 'abc', pageToken: 'x' })).status, 400);
  const acc = (await owner.put('/api/agent/meta/manual', { pageId: '12345', pageToken: 'PAGE-TOKEN' })).data;
  assert.equal(acc.connected, true);
  assert.equal(acc.fbPageName, 'Sita Coins Page');
  assert.equal(acc.igUsername, 'sitacoins');
  assert.equal((await srv.db.one('SELECT page_token_enc FROM social_accounts')).page_token_enc.includes('PAGE-TOKEN'), false, 'token stored encrypted');

  // a post: JPEG only
  assert.equal((await owner.post('/api/agent/posts', postForm({ itemIds: [itemId], caption: 'x' }, PNG))).status, 400);
  const p1 = (await owner.post('/api/agent/posts', postForm({ itemIds: [itemId], headline: 'Rare 786 note', caption: 'Caption one #coins', design: { theme: 'royal' }, platforms: ['facebook', 'instagram'] }))).data;
  assert.equal(p1.status, 'draft');
  assert.equal(p1.has_image, true);
  assert.equal(p1.approval_token, undefined);

  // schedule 30 minutes ahead: approval is asked at once (email + notification), by a link that works without signing in
  assert.equal((await owner.post(`/api/agent/posts/${p1.id}/schedule`, { scheduledAt: new Date(Date.now() - 60e3).toISOString() })).status, 400);
  const s1 = (await owner.post(`/api/agent/posts/${p1.id}/schedule`, { scheduledAt: new Date(Date.now() + 30 * 60e3).toISOString() })).data;
  assert.equal(s1.status, 'scheduled');
  assert.ok(s1.approval_sent_at);
  const mail = srv.mailer.outbox.filter((m) => /Approve post/.test(m.subject)).pop();
  assert.ok(mail, 'approval email sent');
  const token = /approve-post\/([a-f0-9]{48})/.exec(mail.html)[1];
  const media = /\/api\/agent\/media\/(\d+)\/([A-Za-z0-9_-]+)\.jpg/.exec(mail.html);
  assert.ok(media, 'email shows the picture');
  const img = await new Client2(srv.base).get(`/api/agent/media/${media[1]}/${media[2]}.jpg`, { raw: true });
  assert.equal(img.status, 200);
  assert.equal(img.buf[0], 0xFF);
  assert.equal((await new Client2(srv.base).get(`/api/agent/media/${media[1]}/wrongsignature.jpg`, { raw: true })).status, 404);
  assert.match((await owner.get('/api/notifications')).data.list[0].title, /Approve/);
  const anon = new Client2(srv.base);
  const prev = (await anon.get(`/api/agent/approval/${token}`)).data;
  assert.equal(prev.business, 'Sita Coins');
  assert.equal(prev.status, 'scheduled');
  assert.equal((await anon.get('/api/agent/approval/' + 'a'.repeat(48))).status, 404);
  assert.equal((await anon.post(`/api/agent/approval/${token}`, {})).data.status, 'approved');
  assert.equal((await anon.post(`/api/agent/approval/${token}`, {})).status, 409);

  // changing an approved post needs approval again
  const e1 = (await owner.put(`/api/agent/posts/${p1.id}`, postForm({ itemIds: [itemId], headline: 'Rare 786 note', caption: 'Caption one, edited #coins', platforms: ['facebook', 'instagram'] }, null))).data;
  assert.equal(e1.status, 'scheduled');
  assert.equal(e1.caption, 'Caption one, edited #coins');
  assert.equal((await owner.post(`/api/agent/posts/${p1.id}/approve`, {})).data.status, 'approved');

  // the time comes: the scheduler publishes it to the page (photo upload) and Instagram (picture address + publish)
  await srv.db.q(`UPDATE social_posts SET scheduled_at = now() - interval '10 seconds' WHERE id = $1`, [p1.id]);
  calls.length = 0;
  await agent.runDue();
  let p = (await owner.get(`/api/agent/posts/${p1.id}`)).data;
  assert.equal(p.status, 'published', p.error);
  assert.equal(p.fb_post_id, '12345_post1');
  assert.equal(p.ig_media_id, 'igmedia1');
  const photo = calls.find((c) => c.path === '12345/photos');
  assert.match(photo.type, /^multipart\/form-data/);
  assert.match(photo.raw, /Caption one, edited #coins/);
  assert.match(photo.raw, /PAGE-TOKEN/);
  const igc = calls.find((c) => c.path === '1789/media');
  assert.match(igc.form.image_url, new RegExp(`^http://localhost/api/agent/media/${p1.id}/[A-Za-z0-9_-]+\\.jpg$`));
  assert.equal(igc.form.caption, 'Caption one, edited #coins');
  assert.equal(calls.find((c) => c.path === '1789/media_publish').form.creation_id, 'cont1');
  assert.equal((await owner.put(`/api/agent/posts/${p1.id}`, postForm({ caption: 'again' }, null))).status, 409);

  // not approved in time → "missed", nothing is published; Publish now: Instagram fails → "partly"; again → only Instagram is retried
  const p2 = (await owner.post('/api/agent/posts', postForm({ itemIds: [itemId], caption: 'Second post' }))).data;
  await owner.post(`/api/agent/posts/${p2.id}/schedule`, { scheduledAt: new Date(Date.now() + 3 * 3600e3).toISOString() });
  assert.equal((await owner.get(`/api/agent/posts/${p2.id}`)).data.approval_sent_at, null, 'asked only 1 hour before');
  await srv.db.q(`UPDATE social_posts SET scheduled_at = now() - interval '5 minutes' WHERE id = $1`, [p2.id]);
  calls.length = 0;
  await agent.runDue();
  assert.equal((await owner.get(`/api/agent/posts/${p2.id}`)).data.status, 'missed');
  assert.equal(calls.filter((c) => c.method === 'POST').length, 0);
  fake.failIg = true;
  p = (await owner.post(`/api/agent/posts/${p2.id}/publish-now`, {})).data;
  assert.equal(p.status, 'partly');
  assert.match(p.error, /Instagram|photo or video/);
  fake.failIg = false;
  calls.length = 0;
  p = (await owner.post(`/api/agent/posts/${p2.id}/publish-now`, {})).data;
  assert.equal(p.status, 'published');
  assert.equal(calls.filter((c) => c.path.endsWith('/photos')).length, 0, 'Facebook not posted twice');

  // an expired token: the post fails with a clear message
  const p3 = (await owner.post('/api/agent/posts', postForm({ itemIds: [itemId], caption: 'Third', platforms: ['facebook'] }))).data;
  fake.failToken = true;
  p = (await owner.post(`/api/agent/posts/${p3.id}/publish-now`, {})).data;
  fake.failToken = false;
  assert.equal(p.status, 'failed');
  assert.match(p.error, /expired/);
  assert.equal((await owner.post('/api/agent/meta/check', {})).data.ok, true);

  // lists, copy, unschedule, delete
  assert.equal((await owner.get('/api/agent/posts?tab=published')).data.length, 2);
  assert.equal((await owner.get('/api/agent/posts?tab=problems')).data.length, 1);
  const cp = (await owner.post(`/api/agent/posts/${p1.id}/copy`, {})).data;
  assert.equal(cp.status, 'draft');
  assert.equal(cp.has_image, true);
  await owner.post(`/api/agent/posts/${cp.id}/schedule`, { scheduledAt: new Date(Date.now() + 86400e3).toISOString(), approve: true });
  assert.equal((await owner.get(`/api/agent/posts/${cp.id}`)).data.status, 'approved');
  assert.equal((await owner.post(`/api/agent/posts/${cp.id}/unschedule`, {})).data.status, 'draft');
  assert.equal((await owner.del(`/api/agent/posts/${cp.id}`)).ok, true);
  assert.equal((await owner.get(`/api/agent/posts/${cp.id}`)).status, 404);
  assert.equal((await other.get(`/api/agent/posts/${p1.id}`)).status, 404, 'another business cannot see it');
});

test('AI agent: Connect with Facebook (login → pages → choose one)', async () => {
  assert.equal((await owner.get('/api/agent/meta/connect')).status, 400, 'needs the Facebook app first');
  assert.equal((await owner.put('/api/admin/agent', { appId: '1234567890', appSecret: 'app-secret-value', graphVersion: 'v24.0' })).ok, true);
  const url = new URL((await owner.get('/api/agent/meta/connect')).data.url);
  assert.equal(url.origin, 'https://fb.example');
  assert.equal(url.searchParams.get('client_id'), '1234567890');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://localhost/api/agent/meta/callback');
  assert.match(url.searchParams.get('scope'), /instagram_content_publish/);
  const state = url.searchParams.get('state');
  // Login for Business: a configuration ID replaces the scope list
  assert.equal((await owner.put('/api/admin/agent', { configId: 'abc' })).status, 400);
  assert.equal((await owner.put('/api/admin/agent', { configId: '987654321' })).ok, true);
  const u2 = new URL((await owner.get('/api/agent/meta/connect')).data.url);
  assert.equal(u2.searchParams.get('config_id'), '987654321');
  assert.equal(u2.searchParams.get('scope'), null);
  assert.equal((await owner.put('/api/admin/agent', { configId: '' })).ok, true);
  const st0 = (await owner.get('/api/agent/status')).data.meta;
  assert.equal(st0.appConfigured, true);
  assert.equal(st0.appId, '1234567890');

  // a forged state is refused; the real one works without our cookie (the browser may be outside the app)
  let r = await fetch(`${srv.base}/api/agent/meta/callback?code=c1&state=${encodeURIComponent(state.replace(/.$/, 'x'))}`, { redirect: 'manual' });
  assert.match(r.headers.get('location'), /error=/);
  calls.length = 0;
  r = await fetch(`${srv.base}/api/agent/meta/callback?code=c1&state=${encodeURIComponent(state)}`, { redirect: 'manual' });
  assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /^\/agent\/connections\?connected=1&pages=2$/);
  assert.equal(calls[0].q.client_secret, 'app-secret-value');
  assert.equal(calls[1].q.grant_type, 'fb_exchange_token');
  let st = (await owner.get('/api/agent/status')).data;
  assert.equal(st.account.pages.length, 2);
  assert.ok(!JSON.stringify(st).includes('pt-b'), 'page tokens never sent to the browser');
  const acc = (await owner.post('/api/agent/meta/page', { pageId: '222' })).data;
  assert.equal(acc.fbPageName, 'Page B');
  assert.equal(acc.igUsername, 'page_b_ig');
  // from the Android app: Facebook opens in the phone's browser, which comes back to a "go back to the app" page
  const appUrl = new URL((await owner.get('/api/agent/meta/connect?app=1')).data.url);
  r = await fetch(`${srv.base}/api/agent/meta/callback?code=c2&state=${encodeURIComponent(appUrl.searchParams.get('state'))}`, { redirect: 'manual' });
  assert.match(r.headers.get('location'), /^\/agent-connected\?connected=1&pages=2$/);
  r = await fetch(`${srv.base}/api/agent/meta/callback?error=access_denied&error_description=Cancelled&state=${encodeURIComponent(appUrl.searchParams.get('state'))}`, { redirect: 'manual' });
  assert.match(r.headers.get('location'), /^\/agent-connected\?error=Cancelled$/);
  r = await fetch(`${srv.base}/api/agent/meta/callback?error=access_denied&error_description=Permissions+error`, { redirect: 'manual' });
  assert.match(r.headers.get('location'), /error=Permissions/);
  assert.equal((await owner.del('/api/agent/meta')).ok, true);
  st = (await owner.get('/api/agent/status')).data;
  assert.equal(st.account.connected, false);
});

test('AI agent: Claude, Gemini, ChatGPT – the next one is used when one fails, else a ready-made caption', async () => {
  const write = async () => (await owner.post('/api/agent/write', { itemIds: [itemId], language: 'en' })).data;
  // Claude's credit is used up
  agent.setClaudeFactory(() => ({ beta: { messages: { create: async () => { const Anthropic = require('@anthropic-ai/sdk'); throw new Anthropic.APIError(400, { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, 'Your credit balance is too low', new Headers()); } } } }));
  assert.equal((await owner.put('/api/admin/agent', { geminiKey: 'bad key!' })).status, 400);
  // the newer Google AI Studio keys start with "AQ." (with a dot)
  assert.equal((await owner.put('/api/admin/agent', { geminiKey: 'AQ.' + 'Ab8RN6' + 'k'.repeat(40) })).ok, true);
  assert.equal((await owner.put('/api/admin/agent', { openaiKey: 'nope' })).status, 400);
  assert.equal((await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'g'.repeat(33), openaiKey: 'sk-proj-' + 'o'.repeat(40), geminiModel: 'gemini-2.5-flash', openaiModel: 'gpt-4o-mini', order: ['claude', 'gemini', 'openai'] })).ok, true);
  const adm = (await owner.get('/api/admin/agent')).data;
  assert.equal(adm.ai.gemini.hasKey, true);
  assert.equal(adm.ai.openai.hasKey, true);
  assert.equal(adm.ai.hasKey, true, 'the Claude key is kept');
  assert.equal(adm.meta.appId, '1234567890', 'Facebook app details are kept');
  assert.ok(!JSON.stringify(adm).includes('gggggggg') && !JSON.stringify(adm).includes('oooooooo'), 'keys never sent back');
  assert.deepEqual((await owner.get('/api/agent/status')).data.ai.providers, ['Claude', 'Google Gemini', 'ChatGPT (OpenAI)']);

  aiCalls.length = 0;
  let w = await write();
  assert.equal(w.provider, 'gemini');
  assert.equal(w.headline, 'Gemini headline');
  assert.match(w.caption, /^Written by Gemini/);
  assert.match(w.warning, /Claude: the Anthropic API account has no credit/);
  assert.equal(aiCalls[0].key, 'AIzaSy' + 'g'.repeat(33));
  assert.match(aiCalls[0].path, /gemini-2\.5-flash:generateContent$/);
  assert.equal(aiCalls[0].body.generationConfig.responseMimeType, 'application/json');

  // Gemini's free limit is used up too → ChatGPT (its answer in a ```json block is read too)
  fake.gemini = 'quota'; require('../src/services/agent').resetGeminiRest();
  w = await write();
  assert.equal(w.provider, 'openai');
  assert.match(w.caption, /^Written by ChatGPT/);
  assert.match(w.caption, /#notes #oldcoins$/);
  assert.match(w.warning, /Google Gemini: credit \/ free limit is used up/);
  const oc = aiCalls.find((c) => c.who === 'openai');
  assert.equal(oc.key, 'Bearer sk-proj-' + 'o'.repeat(40));
  assert.equal(oc.body.model, 'gpt-4o-mini');
  assert.equal(oc.body.response_format.type, 'json_object');

  // Google retired the saved model ("model not found") → a working one is found from Google's list, used and saved
  fake.gemini = 'retired'; require('../src/services/agent').resetGeminiRest();
  await owner.put('/api/admin/agent', { order: ['gemini', 'openai', 'claude'] });
  aiCalls.length = 0;
  w = await write();
  assert.equal(w.provider, 'gemini');
  assert.match(w.caption, /^Written by Gemini 4/);
  assert.equal(w.modelChanged, 'gemini-4-hydrogen');
  const ic = aiCalls.find((c) => c.path === '/v1beta/interactions' && c.body);
  assert.equal(ic.body.model, 'gemini-4-hydrogen');
  assert.match(ic.body.system_instruction, /\S/);
  assert.equal((await owner.get('/api/admin/agent')).data.ai.gemini.model, 'gemini-4-hydrogen');
  aiCalls.length = 0;
  assert.equal((await write()).modelChanged, undefined, 'next time the saved model is used straight away');
  assert.equal(aiCalls.length, 1);

  // the order can be changed: ChatGPT first
  fake.gemini = 'ok'; require('../src/services/agent').resetGeminiRest();
  await owner.put('/api/admin/agent', { order: ['openai', 'gemini', 'claude'] });
  assert.equal((await write()).provider, 'openai');

  // all fail → still a post, with a ready-made caption and the reasons
  fake.gemini = 'quota'; fake.openai = 'quota'; require('../src/services/agent').resetGeminiRest();
  w = await write();
  assert.equal(w.source, 'template');
  assert.match(w.caption, /10 Rupees 1986/);
  assert.match(w.warning, /ChatGPT \(OpenAI\): the OpenAI API account has no credit/);
  assert.match(w.warning, /ready-made caption/);

  // Admin "Test" checks one service and shows its error
  const t = await owner.post('/api/admin/agent/test', { provider: 'openai' });
  assert.equal(t.status, 400);
  assert.match(t.error.message, /OpenAI/);
  fake.openai = 'ok';
  assert.equal((await owner.post('/api/admin/agent/test', { provider: 'openai' })).data.provider, 'openai');

  // remove keys: back to Claude only, then nothing
  await owner.put('/api/admin/agent', { clearGeminiKey: true, clearOpenaiKey: true, clearKey: true });
  w = await write();
  assert.equal(w.source, 'template');
  assert.equal(w.warning, undefined, 'no AI set up: no warning');
  assert.equal((await owner.get('/api/agent/status')).data.ai.configured, false);
});

test('AI Smart Listing: product details from a photo', async () => {
  const jpg = (fill) => Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(3000, fill)]).toString('base64');
  const img = jpg(9);
  // no AI key: a clear message
  await owner.put('/api/admin/agent', { clearGeminiKey: true, clearOpenaiKey: true, clearKey: true });
  let r = await owner.post('/api/items/ai-listing', { mime: 'image/jpeg', image: img });
  assert.equal(r.status, 400);
  assert.match(r.error.message, /needs an AI key/);
  // bad input
  assert.equal((await owner.post('/api/items/ai-listing', { mime: 'image/gif', image: img })).status, 400);
  assert.equal((await owner.post('/api/items/ai-listing', { mime: 'image/jpeg', image: 'abc' })).status, 400);
  // Gemini reads the photo; category, grade, region and governor are matched to the shop's own lists
  const cat = (await owner.post('/api/categories', { name: 'Banknote' })).data;
  const sub = (await owner.post('/api/categories', { name: 'Republic India', parentId: cat.id })).data;
  fake.gemini = 'ok'; require('../src/services/agent').resetGeminiRest();
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'g'.repeat(33), geminiModel: 'gemini-2.5-flash', order: ['gemini', 'openai', 'claude'] });
  aiCalls.length = 0;
  r = await owner.post('/api/items/ai-listing', { mime: 'image/jpeg', image: img });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  const f = r.data.fields;
  assert.equal(f.categoryId, cat.id);
  assert.equal(f.subcategoryId, undefined, 'sub categories are not used any more');
  assert.equal(f.grade, undefined, 'the AI never fills in the grade');
  assert.equal(r.data.maybe.grade, 'UNC', 'it is offered for the seller to confirm');
  assert.equal(f.region, 'Indian');
  assert.equal(f.governor, 'R.N. Malhotra');
  assert.equal(f.denomination, '10 Rupees');
  assert.equal(r.data.confidence, 'high');
  assert.match(r.data.by, /Gemini/);
  const sent = aiCalls.find((c) => c.who === 'gemini' && c.body);
  assert.equal(sent.body.contents[0].parts[0].inline_data.data, img, 'the photo is sent to the AI');
  assert.match(JSON.stringify(sent.body), /Banknote/, 'the shop\'s categories are in the prompt');
  assert.doesNotMatch(JSON.stringify(sent.body), /Republic India|sub categor/i, 'sub categories are not used any more');
  // Gemini busy ("high demand"): wait a moment, then another Gemini model reads it; the saved model is kept
  agent.setBusyWait(10);
  fake.gemini = 'busy'; aiCalls.length = 0; require('../src/services/agent').resetGeminiRest();
  r = await owner.post('/api/items/ai-listing', { mime: 'image/jpeg', image: jpg(77) }); // a new photo (the same one is not read twice)
  assert.equal(r.status, 200, JSON.stringify(r.error));
  assert.equal(aiCalls.filter((c) => c.busy).length, 2, 'tried the saved model twice');
  assert.match(r.data.by, /Gemini \(gemini-/);
  assert.equal((await owner.get('/api/admin/agent')).data.ai.gemini.model, 'gemini-2.5-flash');
  fake.gemini = 'ok'; require('../src/services/agent').resetGeminiRest();
  // a gallery: front, back and a detail go to the AI together, in order, with what each one shows
  aiCalls.length = 0;
  const front = jpg(1); const back = jpg(2); const detail = jpg(3);
  r = await owner.post('/api/items/ai-listing', { images: [{ mime: 'image/jpeg', image: front, role: 'front' }, { mime: 'image/jpeg', image: back, role: 'back' }, { mime: 'image/jpeg', image: detail, role: 'detail' }] });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  assert.equal(r.data.photos, 3);
  const g = aiCalls.find((c) => c.who === 'gemini' && c.body);
  assert.deepEqual(g.body.contents[0].parts.filter((x) => x.inline_data).map((x) => x.inline_data.data), [front, back, detail], 'all photos, in order');
  assert.match(JSON.stringify(g.body), /photo 1: front, photo 2: back, photo 3: close-up detail/);
  // checked on the server, not only in the form: at most 6, real photos only (an SVG or a script named .jpg is refused)
  const seven = Array.from({ length: 7 }, (_, n) => ({ mime: 'image/jpeg', image: jpg(n + 1) }));
  assert.match((await owner.post('/api/items/ai-listing', { images: seven })).error.message, /up to 6 photos/);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script>' + ' '.repeat(2000) + '</svg>').toString('base64');
  r = await owner.post('/api/items/ai-listing', { images: [{ mime: 'image/jpeg', image: front }, { mime: 'image/jpeg', image: svg }] });
  assert.equal(r.status, 400);
  assert.match(r.error.message, /Photo 2: This is not a JPG, PNG or WebP photo/);
  assert.equal((await owner.post('/api/items/ai-listing', { images: [] })).status, 400);
  // staff of another shop cannot use it without a business
  assert.equal((await new Client2(srv.base).post('/api/items/ai-listing', { mime: 'image/jpeg', image: img })).status, 401);
  await owner.put('/api/admin/agent', { clearGeminiKey: true });
});

test('AI Smart Listing: authenticity rules, needs-verification, cache, new wording, admin settings, price, duplicates, SEO fields', async () => {
  const jpg = (fill) => Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(3000, fill)]).toString('base64');
  fake.gemini = 'ok'; require('../src/services/agent').resetGeminiRest();
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'h'.repeat(33), geminiModel: 'gemini-2.5-flash', order: ['gemini', 'openai', 'claude'] });
  await owner.put('/api/admin/ai-listing', { template: 'Ships in a protective sleeve ({country}).' });
  fake.listing = {
    name: 'x', title: 'Rare Silver India 1 Rupee 1918 George V – Genuine', category: 'Coin', region: 'British India', country: 'India', denomination: '1 Rupee',
    yearSeries: '1918', governor: '', serialNo: '', prefix: '', grade: 'VF', metal: 'Silver', confidence: 'high', itemType: 'coin', period: 'British India',
    ruler: 'George V', issuer: '', currency: 'Indian Rupee', script: 'English', mintMark: '', obverse: 'Bust of King George V.', reverse: 'Value in a wreath.',
    description: 'A genuine and certified coin. One Rupee of King George V dated 1918. Struck in pure silver.', summary: 'One Rupee 1918, King George V. A great investment.',
    history: 'Issued during the reign of George V. Very rare today.', conditionNotes: 'light wear, toning, sparkly', conditionSummary: 'Even wear on the high points.',
    keywords: 'india, 1 rupee, 1918, george v, rare coin', seoTitle: 'India 1 Rupee 1918 George V', seoDescription: 'India 1 Rupee coin of 1918 with King George V.',
    altText: 'India 1 Rupee 1918 coin, front', lowFields: 'ruler', photoChecks: 'blurry, made_up'
  };
  const front = jpg(41);
  aiCalls.length = 0;
  let r = await owner.post('/api/items/ai-listing', { images: [{ mime: 'image/jpeg', image: front, role: 'front' }] });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  const d = r.data;
  // claims the photos cannot prove never reach the listing
  assert.equal(d.fields.name, 'India 1 Rupee 1918 George V');
  assert.doesNotMatch(d.fields.description, /genuine|certified|silver/i);
  assert.match(d.fields.description, /One Rupee of King George V dated 1918\./);
  assert.match(d.fields.description, /Front: Bust of King George V\./);
  assert.match(d.fields.description, /Background: Issued during the reign of George V\./);
  assert.doesNotMatch(d.fields.description, /rare/i);
  assert.match(d.fields.description, /Ships in a protective sleeve \(India\)\./, 'the admin template is added');
  assert.equal(d.fields.summary, 'One Rupee 1918, King George V.');
  // unsure, grade and a precious metal from looks: offered, never filled in
  assert.equal(d.fields.ruler, undefined); assert.equal(d.maybe.ruler, 'George V');
  assert.equal(d.fields.metal, undefined); assert.equal(d.maybe.metal, 'Silver');
  assert.equal(d.fields.grade, undefined); assert.equal(d.maybe.grade, 'VF');
  assert.match(d.maybe.conditionNote, /Even wear.*Visible: light wear, toning\..*not a certified grade/);
  assert.deepEqual(d.extra.condition, ['light wear', 'toning']);
  assert.equal(d.fields.country, 'India'); assert.equal(d.fields.itemType, 'coin');
  assert.deepEqual(d.fields.tags, ['india', '1 rupee', '1918', 'george v'], 'claim words are not tags');
  assert.equal(d.fields.seoTitle, 'India 1 Rupee 1918 George V');
  assert.deepEqual(d.checks.map((c) => c.key), ['blurry', 'back_missing'], 'only known checks; the missing back is noticed');
  assert.equal(d.extra.categoryName, 'Coin', 'unknown category is suggested, not invented');
  // the same photos are not read twice
  const calls = aiCalls.length;
  r = await owner.post('/api/items/ai-listing', { images: [{ mime: 'image/jpeg', image: front, role: 'front' }] });
  assert.equal(r.data.cached, true); assert.equal(aiCalls.length, calls);
  // new wording for one part only
  fake.listing = { ...fake.listing, title: 'India One Rupee 1918 – King George V' };
  r = await owner.post('/api/items/ai-listing', { images: [{ mime: 'image/jpeg', image: front, role: 'front' }], regenerate: 'title', context: { name: 'India 1 Rupee 1918' } });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  assert.deepEqual(Object.keys(r.data.fields).sort(), ['name', 'seoTitle']);
  assert.equal(r.data.fields.name, 'India One Rupee 1918 – King George V');
  assert.match(JSON.stringify(aiCalls[aiCalls.length - 1].body), /fresh, different wording only for: title, name/);
  assert.equal((await owner.post('/api/items/ai-listing', { images: [{ mime: 'image/jpeg', image: front, role: 'front' }], regenerate: 'everything' })).data.cached, true, 'unknown regenerate = a normal reading');
  // below the admin's confidence level: nothing is identified for sure
  await owner.put('/api/admin/ai-listing', { threshold: 'high', template: '' });
  fake.listing = { ...fake.listing, confidence: 'medium', lowFields: '' };
  r = await owner.post('/api/items/ai-listing', { images: [{ mime: 'image/jpeg', image: jpg(42) }] });
  assert.equal(r.data.fields.country, undefined); assert.equal(r.data.maybe.country, 'India'); assert.equal(r.data.maybe.denomination, '1 Rupee');
  // admin switches and limits
  await owner.put('/api/admin/ai-listing', { threshold: 'medium', seo: false, descriptions: false, condition: false });
  r = await owner.post('/api/items/ai-listing', { images: [{ mime: 'image/jpeg', image: jpg(43) }] });
  assert.equal(r.data.fields.seoTitle, undefined); assert.equal(r.data.fields.description, undefined); assert.equal(r.data.maybe.conditionNote, undefined);
  await owner.put('/api/admin/ai-listing', { recognition: false });
  assert.match((await owner.post('/api/items/ai-listing', { images: [{ mime: 'image/jpeg', image: jpg(44) }] })).error.message, /turned off by the admin/);
  await owner.put('/api/admin/ai-listing', { recognition: true, perUserDaily: 1, aiPhotos: 2 });
  assert.match((await owner.post('/api/items/ai-listing', { images: [1, 2, 3].map((n) => ({ mime: 'image/jpeg', image: jpg(50 + n) })) })).error.message, /up to 2 photos/);
  r = await owner.post('/api/items/ai-listing', { images: [{ mime: 'image/jpeg', image: jpg(45) }] });
  assert.equal(r.status, 429); assert.match(r.error.message, /today's 1 AI Smart Listing readings/);
  const conf = (await owner.get('/api/admin/ai-listing')).data;
  assert.equal(conf.perUserDaily, 1); assert.ok(conf.usage.find((u) => u.action === 'item.ai_listing' && u.n >= 3));
  assert.equal((await owner.put('/api/admin/ai-listing', { maxPhotos: 99, watermark: 'x', watermarkText: '<b>X</b>' })).data.maxPhotos, 10);
  const cfg = (await owner.get('/api/items/ai-listing-config')).data;
  assert.equal(cfg.watermark, 'on'); assert.equal(cfg.watermarkText, 'bX/b', 'no markup in the watermark');
  await owner.put('/api/admin/ai-listing', { perUserDaily: 100, aiPhotos: 6, seo: true, descriptions: true, condition: true, watermarkText: '369NUMIS' });
  assert.equal((await new Client2(srv.base).get('/api/admin/ai-listing')).status, 401);
  // AI photo enhancement: checked like every upload, and the admin can turn it off
  assert.equal((await owner.post('/api/items/ai-enhance-photo', { mime: 'image/jpeg', image: 'abc' })).status, 400);
  await owner.put('/api/admin/ai-listing', { enhancement: false });
  assert.match((await owner.post('/api/items/ai-enhance-photo', { mime: 'image/jpeg', image: jpg(60) })).error.message, /turned off/);
  await owner.put('/api/admin/ai-listing', { enhancement: true });
  delete fake.listing;
  // SEO fields and tags are saved with the product; a draft waits in "Drafts to review"
  const it = (await owner.post('/api/items', { name: 'India 1 Rupee 1918', country: 'India', denomination: '1 Rupee', yearSeries: '1918', grade: 'VF', serialNo: '12A 345678', salePrice: 1500,
    seoTitle: 'India 1 Rupee 1918 George V', seoDescription: 'A 1918 rupee.', altText: 'Coin front', tags: ['India', ' 1918 ', 'india', '<x>'], inShop: false, status: 'under_review' })).data;
  const got = (await owner.get('/api/items/' + it.id)).data;
  assert.equal(got.seo_title, 'India 1 Rupee 1918 George V'); assert.equal(got.alt_text, 'Coin front'); assert.deepEqual(got.tags, ['india', '1918', 'x']);
  const drafts = (await owner.get('/api/items?status=under_review')).data;
  assert.ok((drafts.items || drafts).some((x) => x.id === it.id));
  // price suggestion: only from real items, with sources and dates; nothing similar = no number
  await owner.post('/api/items', { name: 'India 1 Rupee 1918 b', country: 'India', denomination: '1 rupee', yearSeries: '1918', salePrice: 2500 });
  let p = (await owner.get('/api/items/price-suggest?denomination=1%20Rupee&country=India&yearSeries=1918&exclude=' + it.id)).data;
  assert.equal(p.count, 1); assert.equal(p.median, 2500); assert.equal(p.sources[0].label, 'Your listing'); assert.match(p.sources[0].date, /^\d{4}-\d{2}-\d{2}$/);
  p = (await owner.get('/api/items/price-suggest?denomination=7%20Annas')).data;
  assert.equal(p.count, 0); assert.match(p.note, /No similar items/); assert.equal(p.median, undefined);
  // duplicates: the same serial number (spaces ignored) or the same denomination + year
  let dup = (await owner.get('/api/items/dup-check?serialNo=12A345678')).data.matches;
  assert.equal(dup[0].id, it.id); assert.equal(dup[0].strong, true);
  dup = (await owner.get('/api/items/dup-check?denomination=1%20Rupee&yearSeries=1918&grade=VF&exclude=' + it.id)).data.matches;
  assert.equal(dup.length, 1); assert.equal(dup[0].why, 'same denomination and year');
  assert.equal((await owner.get('/api/items/dup-check?serialNo=12A345678&exclude=' + it.id)).data.matches.length, 0);
  await owner.put('/api/admin/agent', { clearGeminiKey: true });
});

test('Facebook: a missing page permission gets a clear message; Check lists the permissions Facebook did not give', async () => {
  const agent = require('../src/services/agent');
  await assert.rejects(agent.graph('GET', 'perm-test', {}), /does not have the page permissions \(pages_show_list, pages_read_engagement, pages_manage_posts\).*Connect again/);
  const st = (await owner.get('/api/agent/status')).data;
  if (st.account.connected) {
    fake.scopes = ['pages_show_list'];
    const c = (await owner.post('/api/agent/meta/check', {})).data;
    assert.equal(c.ok, false);
    assert.match(c.error, /did not give these permissions: pages_read_engagement, pages_manage_posts/);
    fake.scopes = null;
    assert.equal((await owner.post('/api/agent/meta/check', {})).data.ok, true);
  }
});
