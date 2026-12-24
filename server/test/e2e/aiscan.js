'use strict';
/* Browser: review page → Scan all stock → check → start → pause → "restart" → resume → finished, with the real background runner. */
const path = require('path');
const http = require('http');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
const JPEG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(200, 3), Buffer.from([0xFF, 0xD9])]);
const ai = http.createServer((req, res) => { req.resume(); req.on('end', () => setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ fields: [{ field: 'metal', value: 'Silver', confidence: 0.7, basis: 'inferred' }], defects: [], highlights: [], doubt: '' }) }] } }] })); }, 300)); });
(async () => {
  await new Promise((r) => ai.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${ai.address().port}`;
  const srv = await startServer({ GEMINI_BASE: base, OPENAI_BASE: base }); const b = await chromium.launch();
  const batch = require(S + '/src/services/aibatch');
  const owner = new Client2(srv.base); await register(srv, owner, 'scan@example.com', 'Boss', 'Numis House');
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'q'.repeat(33), geminiModel: 'gemini-2.5-flash', order: ['gemini', 'claude', 'openai'] });
  for (let n = 0; n < 8; n++) {
    const id = (await owner.post('/api/items', { name: 'Coin ' + n, salePrice: 50, openingStock: 1 })).data.id;
    const fd = new FormData(); fd.append('ownerType', 'item'); fd.append('ownerId', String(id)); fd.append('kind', 'photo'); fd.append('file', new Blob([JPEG], { type: 'image/jpeg' }), 'a.jpg'); await owner.post('/api/files', fd);
  }
  const fails = [];
  const ctx = await b.newContext({ viewport: { width: 412, height: 900 }, isMobile: true, hasTouch: true });
  await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(`${srv.base}/items/review`, { waitUntil: 'networkidle' });
  await pg.getByRole('button', { name: 'Check how many' }).click();
  await pg.getByText('products to read').waitFor();
  if (!/8\s*products to read/.test(await pg.locator('.scan-est').innerText())) fails.push('estimate is not 8');
  if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, 'scan-est.png') });
  await batch.start({ delayMs: 100, idleMs: 200 });
  await pg.getByRole('button', { name: 'Start scan' }).click();
  await pg.getByRole('button', { name: 'Pause' }).waitFor();
  await new Promise((r) => setTimeout(r, 1200));
  await pg.getByRole('button', { name: 'Pause' }).click();
  await pg.getByText('Paused').first().waitFor();
  if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, 'scan-paused.png') });
  batch.stop(); // the server "restarts"
  await new Promise((r) => setTimeout(r, 800));
  const mid = (await owner.get('/api/items/ai-scan')).data[0];
  await batch.start({ delayMs: 100, idleMs: 200 });
  await pg.getByRole('button', { name: 'Resume' }).click();
  await pg.getByText(/Last scan: Finished/).waitFor({ timeout: 30000 });
  const end = (await owner.get('/api/items/ai-scan')).data[0];
  if (end.done !== 8) fails.push('done ' + end.done);
  const twice = await srv.db.one('SELECT count(*)::int AS n FROM (SELECT item_id FROM ai_runs GROUP BY item_id HAVING count(*) > 1) x');
  if (twice.n) fails.push(twice.n + ' products read twice');
  if (!(mid.done > 0 && mid.done < 8)) fails.push('pause did not stop mid-way: ' + mid.done);
  if ((await pg.locator('.list .row').count()) !== 8) fails.push('queue rows ' + (await pg.locator('.list .row').count()));
  if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, 'scan-done.png'), fullPage: true });
  if (errs.length) fails.push(errs.join(' | '));
  batch.stop(); await b.close(); await srv.stop(); ai.close();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'ai scan e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
