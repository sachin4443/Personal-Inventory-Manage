/* Browser test: 369numis AI Smart Listing (photo check + automatic trim + AI details, Gemini faked) and sharing a product photo without signing in.
   Run: DB_PASSWORD=... node test/e2e/smart.js  (needs a local PostgreSQL). Screenshots go to $SHOTS. */
const path = require('path');
const http = require('http');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();

const seen = [];
const gemini = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    seen.push(req.url);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      name: '10 Rupees 1986 Banknote', category: 'Banknote', subcategory: '', region: 'Indian', country: 'India', denomination: '10 Rupees', yearSeries: '1986',
      governor: 'R.N. Malhotra', serialNo: '', grade: 'UNC', metal: '', description: 'An Indian 10 Rupees note signed by R.N. Malhotra.', confidence: 'medium' }) }] } }] }));
  });
});

(async () => {
  await new Promise((r) => gemini.listen(0, '127.0.0.1', r));
  const srv = await startServer({ GEMINI_BASE: `http://127.0.0.1:${gemini.address().port}` });
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'g'.repeat(33), order: ['gemini', 'claude', 'openai'] });
  await owner.post('/api/categories', { name: 'Banknote' });

  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true });
  await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const page = await ctx.newPage();
  page.on('pageerror', (x) => errors.push('page error: ' + x.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 40[049]/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(srv.base + '/items/new');
  await page.waitForSelector('text=369numis AI Smart Listing');
  // test photos drawn in the page: a tiny one, and a note on a wide white background
  const draw = (w, h, item) => page.evaluate(([W, H, I]) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    if (I) { x.fillStyle = '#6b4a2b'; x.fillRect(W * 0.3, H * 0.3, W * 0.4, H * 0.4); x.fillStyle = '#fff'; x.font = '40px serif'; x.fillText('10 RUPEES', W * 0.38, H * 0.52); }
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  }, [w, h, item]);
  const small = Buffer.from(await draw(220, 160, false), 'base64');
  const note = Buffer.from(await draw(1400, 1000, true), 'base64');

  const input = page.locator('.ai-smart input[type=file]');
  await input.setInputFiles({ name: 'tiny.jpg', mimeType: 'image/jpeg', buffer: small });
  await page.waitForSelector('.ai-smart-msg.error');
  const tiny = await page.locator('.ai-smart-msg').innerText();
  if (!/too small \(220×160 px\)/.test(tiny)) errors.push('small photo message: ' + tiny);
  await page.screenshot({ path: `${OUT}/smart-1-too-small.png` });

  await input.setInputFiles({ name: 'note.jpg', mimeType: 'image/jpeg', buffer: note });
  await page.waitForSelector('.ai-smart-msg.done', { timeout: 20000 });
  const msg = await page.locator('.ai-smart-msg').innerText();
  if (!/Google Gemini/.test(msg)) errors.push('done message: ' + msg);
  const val = (label) => page.getByLabel(label, { exact: true }).inputValue();
  if ((await page.getByLabel(/Item name/).inputValue()) !== '10 Rupees 1986 Banknote') errors.push('name not filled');
  if ((await val('Denomination')) !== '10 Rupees') errors.push('denomination not filled');
  if ((await val('Year / series')) !== '1986') errors.push('year not filled');
  if (!(await page.locator('.pending-photos .pp img').count())) errors.push('adjusted photo not kept');
  // the kept photo was trimmed to the note (not the whole 1400×1000 white picture)
  const dims = await page.evaluate(async () => {
    const img = document.querySelector('.pending-photos .pp img'); await img.decode(); return [img.naturalWidth, img.naturalHeight];
  });
  if (!(dims[0] < 1000 && dims[1] < 700)) errors.push('photo not trimmed: ' + dims.join('×'));
  await page.screenshot({ path: `${OUT}/smart-2-filled.png`, fullPage: true });
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.waitForURL(/\/items\/\d+$/);
  const id = Number(/\/items\/(\d+)$/.exec(page.url())[1]);
  const saved = (await owner.get('/api/items/' + id)).data;
  if (saved.category !== 'Banknote' || saved.grade !== 'UNC' || saved.governor !== 'R.N. Malhotra') errors.push('saved: ' + JSON.stringify({ c: saved.category, g: saved.grade, gov: saved.governor }));
  if (!seen.some((u) => /generateContent/.test(u))) errors.push('Gemini not asked');

  // without signing in: sharing a product sends its photo
  const bz = await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  if (!bz.ok) errors.push('business: ' + JSON.stringify(bz.error));
  await owner.put('/api/items/' + id, { salePrice: 350, inShop: true });
  const anon = await browser.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true });
  const ap = await anon.newPage();
  ap.on('pageerror', (x) => errors.push('shop page error: ' + x.message));
  await ap.addInitScript(() => {
    window.__shared = null;
    navigator.canShare = () => true;
    navigator.share = async (d) => { window.__shared = { text: d.text, files: (d.files || []).map((f) => [f.name, f.type, f.size]) }; };
  });
  await ap.goto(`${srv.base}/shop/sita-coins/p/${id}`);
  await ap.waitForSelector('text=10 Rupees 1986 Banknote');
  await ap.locator('button[aria-label="Share"]').first().click();
  await ap.waitForFunction(() => window.__shared);
  const sh = await ap.evaluate(() => window.__shared);
  if (!sh.files.length || !/image\/jpeg/.test(sh.files[0][1]) || sh.files[0][2] < 1000) errors.push('no photo shared: ' + JSON.stringify(sh));
  if (!/\/shop\/sita-coins\/p\//.test(sh.text)) errors.push('no link in shared text');
  // link preview of the product page
  const html = await (await fetch(`${srv.base}/shop/sita-coins/p/${id}`)).text();
  if (!/og:image" content="[^"]+\/api\/shop\/sita-coins\/photo\//.test(html)) errors.push('product link preview has no photo');

  await browser.close(); await srv.stop(); gemini.close();
  if (errors.length) { console.error('FAIL\n' + errors.join('\n')); process.exit(1); }
  console.log('OK: AI Smart Listing (check, trim, AI details) and photo sharing without sign-in work');
})().catch((e) => { console.error(e); process.exit(1); });
