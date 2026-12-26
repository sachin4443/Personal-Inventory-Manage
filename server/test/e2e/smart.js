/* Browser test: 369numis AI Smart Photo + Smart Listing.
   - the camera opens inside the page with a guide frame (a fake camera shows a tilted note on a plain table)
   - the photo is checked, straightened, cropped and centred; the original is kept untouched; both are uploaded
   - a dropped connection is retried without a second copy; Remove & retake; main photo; Edited / Original view
   - too small / too dark photos ask for another photo; AI (Gemini, faked) fills in the details
   - AI description check: suggestions, approve, undo
   - sharing a product photo without signing in
   Run: DB_PASSWORD=... node test/e2e/smart.js  (needs a local PostgreSQL). Screenshots go to $SHOTS. */
const path = require('path');
const http = require('http');
const fs = require('fs');
const os = require('os');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || os.tmpdir();

let slowAnswers = 0;
const gemini = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    let answer;
    if (/google_search/.test(body)) { // market price check
      const low = /Spare/.test(body) ? 40 : 900;
      const ans = /Spare/.test(body) ? { found: false, matches: [], note: 'No listing of this exact note was found.' }
        : { found: true, low, high: 1500, typical: 1200, confidence: 'high', note: 'UNC notes with this signature fetch about double of circulated ones.',
          matches: [{ site: 'eBay', title: '10 Rupees 1986 Malhotra UNC', price: 1200, currency: 'INR', condition: 'UNC', url: 'https://www.ebay.com/itm/1' },
            { site: 'Mintage World', title: '10 Rupees 1986 R.N. Malhotra', price: 900, currency: 'INR', condition: 'aUNC', url: 'https://www.mintageworld.com/x' },
            { site: 'Numista', title: '10 Rupees (1986)', price: 18, currency: 'USD', condition: 'UNC', url: 'https://en.numista.com/y' }] };
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(ans) }] }, groundingMetadata: { groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/r/1', title: 'ebay.com' } }, { web: { uri: 'https://vertexaisearch.cloud.google.com/r/2', title: 'mintageworld.com' } }] } }] }));
    }
    if (/careful editor/.test(body) && slowAnswers > 0) { slowAnswers--; setTimeout(() => { try { res.end('{}'); } catch (e) { /* gone */ } }, 3000); return; } // a slow AI
    if (/careful editor and numismatist/.test(body)) { // one item, from the edit form
      answer = { changed: true, description: 'Note received in UNC condition, signed by R.N. Malhotra.', reason: 'spelling', notes: ['R.N. Malhotra signed notes from 1985 to 1990 – the year fits.'] };
    } else if (/careful editor/.test(body)) {
      const ids = [...body.matchAll(/\\"id\\":(\d+)/g)].map((m) => Number(m[1]));
      answer = { items: ids.map((id) => (/recieved/.test(body) ? { id, changed: true, description: 'Note received in UNC condition, signed by R.N. Malhotra.', reason: 'spelling' } : { id, changed: false, description: '', reason: '' })) };
    } else {
      answer = { name: '10 Rupees 1986 Banknote', category: 'Banknote', subcategory: '', region: 'Indian', country: 'India', denomination: '10 Rupees', yearSeries: '1986',
        governor: 'R.N. Malhotra', serialNo: '', grade: 'UNC', metal: '', description: 'Note recieved in UNC condition, signed by R.N. Malhotra.', confidence: 'medium' };
    }
    const text = JSON.stringify(answer);
    // the newer Interactions API (Gemini 4 models) and the older generateContent
    if (/\/interactions/.test(req.url)) res.end(JSON.stringify({ id: 'i1', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] }));
    else res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));
  });
});

(async () => {
  await new Promise((r) => gemini.listen(0, '127.0.0.1', r));
  const srv = await startServer({ GEMINI_BASE: `http://127.0.0.1:${gemini.address().port}` });
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/admin/ai-listing', { watermark: 'off' }); // these checks compare the shop copy with the photo taken (the watermark has its own test: smartlisting.js)
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'g'.repeat(33), order: ['gemini', 'claude', 'openai'] });
  await owner.post('/api/categories', { name: 'Banknote' });
  const errors = [];

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true });
  await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const page = await ctx.newPage();
  page.on('pageerror', (x) => errors.push('page error: ' + x.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 40[049]|net::ERR_FAILED/.test(m.text())) errors.push('console: ' + m.text()); });
  const draw = (w, h, kind) => page.evaluate(([W, H, K]) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = K === 'dark' ? '#0b0b0b' : '#fff'; x.fillRect(0, 0, W, H);
    x.fillStyle = K === 'dark' ? '#2a2018' : '#6b4a2b'; x.fillRect(W * 0.3, H * 0.3, W * 0.4, H * 0.4);
    x.fillStyle = K === 'dark' ? '#333' : '#fff'; x.font = '40px serif'; x.fillText('10 RUPEES', W * 0.38, H * 0.52);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1];
  }, [w, h, kind]);
  /* 1. Add Item → AI Smart Listing: the phone's own camera; the photo is saved exactly as taken and AI fills in the details */
  await page.goto(srv.base + '/items/new');
  await page.waitForSelector('text=369numis AI Smart Listing');
  // the gallery's Camera button opens the phone's camera
  const listIn = page.locator('.ai-smart .pg input[type=file][capture]');
  if (await listIn.getAttribute('capture') !== 'environment') errors.push('Smart Listing does not open the camera');
  await listIn.setInputFiles({ name: 'tiny.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await draw(220, 160, 'ok'), 'base64') });
  await page.getByText(/too small \(220×160 px\)/).first().waitFor();
  if (await page.locator('.pg-tile').count()) errors.push('a too small photo was added');
  const shotBuf = Buffer.from(await draw(1600, 1200, 'ok'), 'base64');
  await listIn.setInputFiles({ name: 'note.jpg', mimeType: 'image/jpeg', buffer: shotBuf });
  await page.waitForSelector('.ai-smart-msg.done', { timeout: 20000 });
  if ((await page.getByLabel(/Item name/).inputValue()) !== '10 Rupees 1986 Banknote') errors.push('name not filled');
  if (await page.locator('.pg-tile img').count() !== 1) errors.push('photo not kept for the new item');
  await page.screenshot({ path: `${OUT}/smart-5-filled.png`, fullPage: true });
  // the AI only offers a grade; the seller confirms it
  await page.getByRole('button', { name: 'Use Grade', exact: true }).click();
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.waitForURL(/\/items\/\d+$/);
  const id = Number(/\/items\/(\d+)$/.exec(page.url())[1]);
  let item = (await owner.get('/api/items/' + id)).data;
  if (item.category !== 'Banknote' || item.grade !== 'UNC') errors.push('saved: ' + JSON.stringify({ c: item.category, g: item.grade }));
  if (item.files.length !== 1) errors.push('saved photos: ' + item.files.length);
  else {
    const got = await owner.get(`/api/files/${item.files[0].id}`, { raw: true });
    if (!got.buf.equals(shotBuf)) errors.push(`photo was changed: ${got.buf.length} bytes, taken ${shotBuf.length}`);
  }

  /* 2. Item page → Add → Camera: saved at once; a dropped connection is retried without a second copy */
  let dropped = 0;
  await page.route('**/api/files', async (route) => {
    if (route.request().method() === 'POST' && dropped === 0) { dropped++; await route.fetch(); return route.abort('failed'); } // the server got it, the phone did not hear back
    return route.continue();
  });
  await page.locator('.gallery .g.add').first().click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /^Camera/ }).click()]);
  await chooser.setFiles({ name: 'second.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await draw(1400, 1000, 'ok'), 'base64') });
  await page.waitForFunction(() => document.querySelector('.gallery').querySelectorAll('.g:not(.add)').length === 2, null, { timeout: 30000 });
  if (!dropped) errors.push('the connection was not dropped');
  item = (await owner.get('/api/items/' + id)).data;
  if (item.files.length !== 2) errors.push('retry made ' + item.files.length + ' photos (expected 2)');
  // make the second photo the main one
  const secondId = item.files[1].id;
  await page.locator('.gallery').first().locator('.g:not(.add)').nth(1).click();
  await page.waitForSelector('.viewer');
  if (await page.getByRole('button', { name: 'AI HD' }).count()) errors.push('AI HD button still shown');
  await page.getByRole('button', { name: 'Main photo' }).click();
  await page.waitForSelector('.viewer', { state: 'detached' });
  item = (await owner.get('/api/items/' + id)).data;
  if (item.files[0].id !== secondId) errors.push('main photo not changed');

  /* 3. AI description check from the AI Agent menu */
  await page.goto(srv.base + '/agent');
  await page.getByText('Check product descriptions').click();
  await page.waitForSelector('text=AI description check');
  // the AI is slow twice: the page tries again by itself (with fewer items) instead of stopping with an error
  const agentSvc = require(S + '/src/services/agent');
  agentSvc.setRequestLimit(1500); slowAnswers = 2;
  await page.getByRole('button', { name: 'Check all descriptions' }).click();
  await page.waitForSelector('.note-box:has-text("trying again")', { timeout: 10000 });
  await page.screenshot({ path: `${OUT}/smart-7a-desc-retry.png` });
  await page.waitForSelector('.desc-sug', { timeout: 40000 }).catch(async (e) => { console.log('PAGE:', (await page.locator('.page').innerText()).slice(0, 800)); throw e; });
  agentSvc.setRequestLimit(80_000);
  if (slowAnswers !== 0) errors.push('the slow answers were not retried');
  if (await page.locator('.danger-box').count()) errors.push('error shown after retry: ' + await page.locator('.danger-box').innerText());
  await page.screenshot({ path: `${OUT}/smart-7-desc-check.png`, fullPage: true });
  if ((await owner.get('/api/items/' + id)).data.description !== 'Note recieved in UNC condition, signed by R.N. Malhotra.') errors.push('description changed before approval');
  await page.locator('.desc-sug').getByRole('button', { name: 'Approve', exact: true }).click();
  await page.waitForSelector('text=Nothing to review');
  if ((await owner.get('/api/items/' + id)).data.description !== 'Note received in UNC condition, signed by R.N. Malhotra.') errors.push('approve did not change the description');
  await page.getByText('History', { exact: true }).click();
  await page.waitForSelector('.desc-sug .pill');
  await page.locator('.desc-sug').getByRole('button', { name: 'Undo' }).click();
  await page.waitForSelector('.desc-sug .pill:text("Undone")');
  if ((await owner.get('/api/items/' + id)).data.description !== 'Note recieved in UNC condition, signed by R.N. Malhotra.') errors.push('undo did not put the old description back');

  /* 3b. AI check while editing an item: a suggestion with the changes marked, used only when asked */
  await page.goto(`${srv.base}/items/${id}/edit`);
  await page.getByRole('button', { name: 'Check with AI' }).click();
  await page.waitForSelector('.ai-check-box');
  if (!/R\.N\. Malhotra signed notes/.test(await page.locator('.ai-check-box').innerText())) errors.push('AI notes missing');
  await page.locator('.ai-check-box').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/smart-8-ai-check.png` });
  if ((await owner.get('/api/items/' + id)).data.description !== 'Note recieved in UNC condition, signed by R.N. Malhotra.') errors.push('AI check saved by itself');
  await page.getByRole('button', { name: 'Use this' }).click();
  if ((await page.getByLabel('Description (shown in the shop)').inputValue()) !== 'Note received in UNC condition, signed by R.N. Malhotra.') errors.push('Use this did not fill the description');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForURL((u) => !/\/edit$/.test(String(u)));
  if ((await owner.get('/api/items/' + id)).data.description !== 'Note received in UNC condition, signed by R.N. Malhotra.') errors.push('description not saved');

  /* 3c. deleting with one tap: Undo brings it back; otherwise it is deleted a few seconds later. Typing first (phone keyboard open) does not matter */
  const spare = (await owner.post('/api/items', { name: 'Spare note', salePrice: 5, description: 'x' })).data;
  await page.goto(`${srv.base}/items/${spare.id}`);
  await page.getByRole('button', { name: 'Delete item' }).click();
  await page.waitForSelector('.toast .toast-act');
  if (await page.locator('.overlay').count()) errors.push('a question was asked before deleting');
  await page.screenshot({ path: `${OUT}/smart-9-delete-undo.png` });
  await page.locator('.toast .toast-act').click();
  await page.waitForTimeout(6000);
  if ((await owner.get('/api/items/' + spare.id)).status !== 200) errors.push('Undo did not keep the item');
  await page.goto(`${srv.base}/items`);
  await page.waitForSelector(`text=${spare.code}`);
  await page.goto(`${srv.base}/items/${spare.id}`);
  await page.getByRole('button', { name: 'Delete item' }).click();
  await page.waitForURL(/\/items$/);
  await page.waitForTimeout(800);
  if (await page.evaluate((code) => { const c = document.body.cloneNode(true); c.querySelectorAll('.toasts').forEach((t) => t.remove()); return c.innerText.includes(code); }, spare.code)) errors.push('deleted item still in the list');
  await page.waitForTimeout(6000);
  if ((await owner.get('/api/items/' + spare.id)).status !== 404) errors.push('item not deleted after the undo time');

  /* 3d. market prices: compare with other portals; nothing changes until "Set price" */
  await owner.post('/api/items', { name: 'Spare 2 Rupees note', salePrice: 30 });
  await owner.post(`/api/agent/price-check/${id}/apply`, { price: 500 });
  await page.goto(`${srv.base}/prices`);
  await page.getByRole('button', { name: /^Check (all|unchecked)/ }).click();
  await page.waitForSelector('text=· done', { timeout: 60000 });
  await page.locator('.price-card.ps-below .price-head').first().click();
  await page.waitForSelector('.price-matches');
  await page.screenshot({ path: `${OUT}/smart-10-prices.png` });
  if (!/not verified/.test(await page.locator('.price-matches').innerText())) errors.push('unverified link not marked');
  await page.getByRole('button', { name: /Set price/ }).click();
  await page.locator('.sheet-foot .btn').last().click();
  await page.waitForSelector('text=Price updated');
  if (Number((await owner.get('/api/items/' + id)).data.sale_price) !== 1200) errors.push('price not set from the market price');

  /* 4. without signing in: sharing a product sends its photo; the shop never shows an original */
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
  const html = await (await fetch(`${srv.base}/shop/sita-coins/p/${id}`)).text();
  // the link preview is the product's own 1200×630 picture made from its photo
  const og = /og:image" content="([^"]+)"/.exec(html);
  if (!og || !/\/og\/p\/sita-coins\/\d+\.jpg/.test(og[1])) errors.push('product link preview has no photo: ' + (og && og[1]));
  else if (!/^image\/jpeg/.test((await fetch(og[1].replace(/^https?:\/\/[^/]+/, srv.base))).headers.get('content-type') || '')) errors.push('link preview picture does not load');
  const pub = (await new Client2(srv.base).get(`/api/shop/sita-coins/items/${id}`)).data.item;
  const originals = (await srv.db.many(`SELECT id FROM files WHERE kind = 'original'`)).map((r) => Number(r.id));
  if (pub.photos.some((p) => originals.includes(Number(p)))) errors.push('the shop lists an original');

  await browser.close(); await srv.stop(); gemini.close();
  if (errors.length) { console.error('FAIL\n' + errors.join('\n')); process.exit(1); }
  console.log('OK: photos saved as taken (camera, upload retry), Smart Listing, description check, prices and sharing work');
})().catch((e) => { console.error(e); process.exit(1); });
