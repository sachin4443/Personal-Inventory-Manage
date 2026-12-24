'use strict';
/* Browser: product page → AI read → Review item: accept, edit, reject; the queue; phone and desktop. AI is a fake Gemini. */
const path = require('path');
const http = require('http');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
const answer = { fields: [{ field: 'denomination', value: '10 Rupees', confidence: 0.96, basis: 'read' }, { field: 'year_series', value: '1986', confidence: 0.9, basis: 'read' },
  { field: 'grade', value: 'VF', confidence: 0.7, basis: 'inferred' }, { field: 'printer', value: 'Nasik', confidence: 0.5, basis: 'inferred' }], defects: ['one fold'], highlights: [], doubt: 'Paper looks too white.' };
const ai = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] })); }); });
(async () => {
  await new Promise((r) => ai.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${ai.address().port}`;
  const srv = await startServer({ GEMINI_BASE: base, OPENAI_BASE: base }); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'boss@example.com', 'Boss', 'Numis House');
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'e'.repeat(33), geminiModel: 'gemini-2.5-flash', order: ['gemini', 'claude', 'openai'] });
  const cat = (await owner.post('/api/categories', { name: 'Banknote' })).data.id;
  const fails = [];
  for (const w of [412, 1366]) {
    const id = (await owner.post('/api/items', { name: 'Note ' + w, categoryId: cat, salePrice: 100, openingStock: 1 })).data.id;
    for (const n of [1, 2]) { const fd = new FormData(); fd.append('ownerType', 'item'); fd.append('ownerId', String(id)); fd.append('kind', 'photo'); fd.append('file', new Blob([JPEG], { type: 'image/jpeg' }), `p${n}.jpg`); await owner.post('/api/files', fd); }
    const ctx = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: w < 800, hasTouch: w < 800 });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`${srv.base}/items/${id}`, { waitUntil: 'networkidle' });
    await pg.getByRole('button', { name: 'AI read' }).click();
    await pg.waitForURL(new RegExp(`/items/${id}/review$`), { timeout: 15000 });
    await pg.getByText('AI suggests').first().waitFor();
    if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `aiv-${w}.png`), fullPage: true });
    if ((await owner.get('/api/items/' + id)).data.denomination) fails.push(`${w}: product changed before accepting`);
    await pg.getByRole('button', { name: /Accept 2 high-confidence/ }).click();
    await pg.getByText('2 accepted').waitFor({ timeout: 8000 });
    const card = (label) => pg.locator('.aiv-p', { hasText: label });
    await card('Grade').getByRole('button', { name: 'Edit' }).click();
    await pg.getByLabel('New value for Grade').fill('XF');
    await card('Grade').getByRole('button', { name: 'Save' }).click();
    await pg.waitForTimeout(500);
    await card('Printer').getByRole('button', { name: 'Reject' }).click();
    await pg.waitForTimeout(500);
    const it = (await owner.get('/api/items/' + id)).data;
    if (it.denomination !== '10 Rupees' || it.year_series !== '1986' || it.grade !== 'XF' || it.printer !== '') fails.push(`${w}: product is ${JSON.stringify([it.denomination, it.year_series, it.grade, it.printer])}`);
    const doubt = await card('Expert check').innerText();
    if (!/fake or genuine/.test(doubt)) fails.push(`${w}: doubt wording missing`);
    await pg.goto(`${srv.base}/items/review`, { waitUntil: 'networkidle' });
    if (!(await pg.getByText('Note ' + w).count())) fails.push(`${w}: not in the queue (expert check still open)`);
    if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `aiq-${w}.png`) });
    if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close(); await srv.stop(); ai.close();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'ai review e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
