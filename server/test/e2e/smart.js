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

/** Draws the fake camera picture in a page and writes it as a .y4m video for Chrome's fake camera. */
async function makeVideo(browser, file) {
  const p = await browser.newPage();
  const { w, h, data } = await p.evaluate(() => {
    const W = 1280; const H = 720;
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = 'rgb(226,224,219)'; x.fillRect(0, 0, W, H);
    const g = x.getImageData(0, 0, W, H); let s = 7; // a light grain on the table
    for (let i = 0; i < g.data.length; i += 4) { s = (s * 16807) % 2147483647; const n = (s % 5) - 2; g.data[i] += n; g.data[i + 1] += n; g.data[i + 2] += n; }
    x.putImageData(g, 0, 0);
    x.save(); x.translate(W / 2 - 40, H / 2 + 10); x.rotate(-8 * Math.PI / 180);
    x.fillStyle = 'rgb(120,84,160)'; x.fillRect(-310, -145, 620, 290);
    x.strokeStyle = 'rgb(150,110,190)'; x.lineWidth = 3;
    for (let i = -290; i < 250; i += 14) { x.beginPath(); x.moveTo(i, -125); x.lineTo(i + 40, 125); x.stroke(); }
    x.fillStyle = 'rgb(205,180,120)'; x.beginPath(); x.arc(200, 0, 70, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgb(240,225,180)'; x.fillRect(-280, -105, 230, 50); x.fillRect(-280, 55, 170, 50);
    x.fillStyle = 'rgb(60,40,90)'; x.font = 'bold 30px serif'; x.fillText('10 RUPEES', -270, -70);
    x.restore();
    return { w: W, h: H, data: Array.from(x.getImageData(0, 0, W, H).data) };
  });
  await p.close();
  const Y = Buffer.alloc(w * h); const U = Buffer.alloc((w / 2) * (h / 2)); const V = Buffer.alloc((w / 2) * (h / 2));
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; const r = data[i]; const g = data[i + 1]; const b = data[i + 2];
    Y[y * w + x] = clamp(0.299 * r + 0.587 * g + 0.114 * b);
    if (y % 2 === 0 && x % 2 === 0) {
      const k = (y / 2) * (w / 2) + x / 2;
      U[k] = clamp(128 - 0.168736 * r - 0.331264 * g + 0.5 * b);
      V[k] = clamp(128 + 0.5 * r - 0.418688 * g - 0.081312 * b);
    }
  }
  const frame = Buffer.concat([Buffer.from('FRAME\n'), Y, U, V]);
  fs.writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F10:1 Ip A1:1 C420jpeg\n`), frame, frame, frame]));
}

(async () => {
  await new Promise((r) => gemini.listen(0, '127.0.0.1', r));
  const srv = await startServer({ GEMINI_BASE: `http://127.0.0.1:${gemini.address().port}` });
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'g'.repeat(33), order: ['gemini', 'claude', 'openai'] });
  await owner.post('/api/categories', { name: 'Banknote' });
  const errors = [];

  const video = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cam-')), 'note.y4m');
  const maker = await chromium.launch();
  await makeVideo(maker, video);
  await maker.close();
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true, permissions: ['camera'] });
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
  /** The edited photo: its size, where the note is, and how well the note fills its own box (1 = straight). */
  const measure = (sel) => page.evaluate(async (s) => {
    const img = document.querySelector(s); await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data;
    let x0 = 1e9; let y0 = 1e9; let x1 = -1; let y1 = -1; let n = 0; let white = 0;
    for (let y = 0; y < c.height; y += 2) for (let X = 0; X < c.width; X += 2) {
      const i = (y * c.width + X) * 4;
      if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) { n++; if (X < x0) x0 = X; if (X > x1) x1 = X; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    for (const [X, Y] of [[3, 3], [c.width - 4, 3], [3, c.height - 4], [c.width - 4, c.height - 4]]) { const i = (Y * c.width + X) * 4; if (d[i] > 245 && d[i + 1] > 245 && d[i + 2] > 245) white++; }
    const box = ((x1 - x0) / 2 + 1) * ((y1 - y0) / 2 + 1);
    return { w: c.width, h: c.height, fill: n / box, cx: (x0 + x1) / 2 / c.width, cy: (y0 + y1) / 2 / c.height, bw: (x1 - x0) / c.width, bh: (y1 - y0) / c.height, white };
  }, sel);
  const cameraReady = () => page.waitForFunction(() => { const v = document.querySelector('.scam video'); return v && v.videoWidth > 0; }, null, { timeout: 15000 });

  /* 1. Add Item → AI Smart Listing → the camera */
  await page.goto(srv.base + '/items/new');
  await page.waitForSelector('text=369numis AI Smart Listing');
  await page.locator('.ai-smart-btn').click();
  await page.waitForSelector('.scam .scam-frame');
  await cameraReady();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/smart-1-camera.png` });
  // too small (picked from the gallery inside the camera): asked for another photo, no way around it
  await page.locator('.scam input[type=file]:not([capture])').setInputFiles({ name: 'tiny.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await draw(220, 160, 'ok'), 'base64') });
  await page.waitForSelector('.scam-problem');
  const tiny = await page.locator('.scam-problem').innerText();
  if (!/too small \(220×160 px\)/.test(tiny)) errors.push('small photo message: ' + tiny);
  if (await page.locator('text=Use this photo anyway').count()) errors.push('too small must not be overridable');
  await page.getByRole('button', { name: 'Retake photo' }).click();
  // too dark: a soft problem, it can still be used
  await page.locator('.scam input[type=file]:not([capture])').setInputFiles({ name: 'dark.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await draw(1200, 900, 'dark'), 'base64') });
  await page.waitForSelector('.scam-problem');
  if (!/too dark/.test(await page.locator('.scam-problem').innerText())) errors.push('dark photo not caught: ' + await page.locator('.scam-problem').innerText());
  await page.screenshot({ path: `${OUT}/smart-2-problem.png` });
  if (!await page.locator('text=Use this photo anyway').count()) errors.push('soft problem has no "use anyway"');
  await page.getByRole('button', { name: 'Retake photo' }).click();

  // the real shot from the camera
  await cameraReady();
  await page.locator('.scam-shoot').click();
  await page.waitForSelector('.scam-up.done', { timeout: 30000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/smart-3-result.png` });
  const checks = await page.locator('.scam-checks').innerText();
  for (const t of ['Photo size', 'Item found', 'Whole item in the photo', 'Sharp', 'Light', 'Straightened', 'Cropped and centred', 'Original kept untouched', 'HD: light, colour, sharpness']) if (!checks.includes(t)) errors.push('check missing: ' + t);
  const m = await measure('.scam-preview img');
  if (m.w !== 2000 || m.h !== 1500) errors.push('edited canvas is not 2000×1500: ' + m.w + '×' + m.h);
  if (m.fill < 0.9) errors.push('note not straightened, fill ' + m.fill.toFixed(2));
  if (Math.abs(m.cx - 0.5) > 0.03 || Math.abs(m.cy - 0.5) > 0.03) errors.push('note not centred ' + m.cx.toFixed(2) + ',' + m.cy.toFixed(2));
  if (m.bw < 0.55) errors.push('note not fitted to the frame, width ' + m.bw.toFixed(2));
  if (m.white < 4) errors.push('background corners not clean');
  console.log('edited photo:', JSON.stringify(m));
  // the original is the camera picture as it was
  await page.getByRole('tab', { name: 'Original' }).click();
  const o = await page.evaluate(async () => { const i = document.querySelector('.scam-preview img'); await i.decode(); return [i.naturalWidth, i.naturalHeight]; });
  if (o[0] !== 1280 || o[1] !== 720) errors.push('original size ' + o.join('×'));
  await page.screenshot({ path: `${OUT}/smart-4-original.png` });
  await page.getByRole('button', { name: 'Done' }).click();
  await page.waitForSelector('.ai-smart-msg.done', { timeout: 20000 });
  if ((await page.getByLabel(/Item name/).inputValue()) !== '10 Rupees 1986 Banknote') errors.push('name not filled');
  if (await page.locator('.pending-photos .pp img').count() !== 1) errors.push('photo not kept for the new item');
  await page.screenshot({ path: `${OUT}/smart-5-filled.png`, fullPage: true });
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.waitForURL(/\/items\/\d+$/);
  const id = Number(/\/items\/(\d+)$/.exec(page.url())[1]);
  let item = (await owner.get('/api/items/' + id)).data;
  if (item.category !== 'Banknote' || item.grade !== 'UNC') errors.push('saved: ' + JSON.stringify({ c: item.category, g: item.grade }));
  if (item.files.length !== 1 || !item.files[0].original_id) errors.push('saved photo has no original: ' + JSON.stringify(item.files));
  else {
    const orig = await owner.get(`/api/files/${item.files[0].original_id}`, { raw: true });
    if (orig.status !== 200 || orig.buf.length < 5000) errors.push('original not downloadable');
    if (!item.files[0].meta || !item.files[0].meta.rotated) errors.push('meta: ' + JSON.stringify(item.files[0].meta));
  }

  /* 2. Item page → Add → Smart camera: saved at once; a dropped connection is retried without a second copy */
  let dropped = 0;
  await page.route('**/api/files', async (route) => {
    if (route.request().method() === 'POST' && dropped === 0) { dropped++; await route.fetch(); return route.abort('failed'); } // the server got it, the phone did not hear back
    return route.continue();
  });
  await page.locator('.gallery .g.add').first().click();
  await page.getByRole('button', { name: /Smart camera/ }).click();
  await cameraReady();
  await page.locator('.scam-shoot').click();
  await page.waitForSelector('.scam-up.done', { timeout: 40000 });
  if (!/edited photo \+ original/.test(await page.locator('.scam-up').innerText())) errors.push('upload status: ' + await page.locator('.scam-up').innerText());
  if (!dropped) errors.push('the connection was not dropped');
  item = (await owner.get('/api/items/' + id)).data;
  if (item.files.length !== 2) errors.push('retry made ' + item.files.length + ' photos (expected 2)');
  // Remove & retake: the saved photo goes away again
  await page.getByRole('button', { name: 'Remove & retake' }).click();
  await page.waitForSelector('.scam-shoot');
  item = (await owner.get('/api/items/' + id)).data;
  if (item.files.length !== 1) errors.push('remove & retake left ' + item.files.length + ' photos');
  await cameraReady();
  await page.locator('.scam-shoot').click();
  await page.waitForSelector('.scam-up.done', { timeout: 30000 });
  await page.getByRole('button', { name: 'Done' }).click();
  await page.waitForFunction(() => document.querySelector('.gallery').querySelectorAll('.g:not(.add)').length === 2);
  if (await page.locator('.gallery').first().locator('.g-ai').count() !== 2) errors.push('AI badge missing');
  // viewer: Edited / Original, make the second photo the main one
  item = (await owner.get('/api/items/' + id)).data;
  const secondId = item.files[1].id;
  await page.locator('.gallery').first().locator('.g:not(.add)').nth(1).click();
  await page.waitForSelector('.viewer .v-toggle');
  await page.locator('.viewer').getByRole('tab', { name: 'Original' }).click();
  await page.waitForSelector('.v-note');
  await page.screenshot({ path: `${OUT}/smart-6-viewer-original.png` });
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
  if (!/og:image" content="[^"]+\/api\/shop\/sita-coins\/photo\//.test(html)) errors.push('product link preview has no photo');
  const pub = (await new Client2(srv.base).get(`/api/shop/sita-coins/items/${id}`)).data.item;
  const originals = (await srv.db.many(`SELECT id FROM files WHERE kind = 'original'`)).map((r) => Number(r.id));
  if (pub.photos.some((p) => originals.includes(Number(p)))) errors.push('the shop lists an original');

  await browser.close(); await srv.stop(); gemini.close();
  if (errors.length) { console.error('FAIL\n' + errors.join('\n')); process.exit(1); }
  console.log('OK: AI Smart Photo (camera, checks, straighten/crop/centre, original kept, upload retry), Smart Listing, description check and sharing work');
})().catch((e) => { console.error(e); process.exit(1); });
