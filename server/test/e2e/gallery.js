/* Browser test of the AI Smart Listing photo gallery (product form): add several photos from the gallery and add more
   later, reorder, cover, Front/Back tags, remove, the 10-photo limit, the AI reading all photos (its answer is faked
   here: no real AI), per-photo upload with a failed photo retried (no duplicate), and the form without AI.
   Phone and computer sizes, all three looks, no layout shift. Run: node test/e2e/gallery.js. Screenshots go to $SHOTS. */
const path = require('path');
const os = require('os');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const { bigPhoto } = require('./photo');
const OUT = process.env.SHOTS || os.tmpdir();

(async () => {
  const srv = await startServer();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/admin/ai-listing', { watermark: 'off' }); // these checks compare the shop copy with the photo taken (the watermark has its own test: smartlisting.js)
  await owner.post('/api/categories', { name: 'Banknote' });
  const errors = [];
  const browser = await chromium.launch();
  const photo = (n) => ({ name: `p${n}.jpg`, mimeType: 'image/jpeg', buffer: bigPhoto(600 + n * 10, 480, [40 + n * 20, 70, 90]) });
  const filesOf = async (id) => (await owner.get('/api/items/' + id)).data.files.filter((f) => f.kind === 'photo');

  async function open(viewport, look, who = owner) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    await ctx.addCookies([{ name: 'sh_session', value: who.cookie.split('=')[1], url: srv.base }]);
    const page = await ctx.newPage();
    page.on('pageerror', (x) => errors.push('page error: ' + x.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (4\d\d|500)/.test(m.text())) errors.push('console: ' + m.text()); });
    await page.addInitScript((l) => {
      try { if (l) localStorage.setItem('sh_mode', l); } catch (e) { /* ignore */ }
      window.__cls = 0;
      new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    }, look || '');
    return { ctx, page };
  }

  /* 1. with AI: gallery, then the AI reads all photos */
  await srv.db.q('UPDATE users SET ai_enabled = true WHERE email = $1', ['owner@example.com']);
  {
    const { ctx, page } = await open({ width: 412, height: 860 });
    let aiBody = null;
    await page.route('**/api/items/ai-listing', async (route) => {
      aiBody = JSON.parse(route.request().postData());
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, data: { by: 'Test AI', photos: aiBody.images.length, confidence: 'high',
        fields: { name: '10 Rupees 1986', country: 'India', denomination: '10 Rupees', yearSeries: '1986', grade: 'UNC', serialNo: '', prefix: '5AK', categoryId: '', categoryName: '' } } }) });
    });
    await page.goto(srv.base + '/items/new');
    await page.waitForSelector('.pg-drop');
    const gallery = page.locator('.pg input[type=file][multiple]');
    await page.waitForTimeout(800);
    const loadCls = await page.evaluate(() => window.__cls);
    if (loadCls > 0.1) errors.push('layout shift while the form loads ' + loadCls.toFixed(3));
    await gallery.setInputFiles([photo(1), photo(2)]);
    // the photos the seller just picked appear (that is their own action); from then on, the photos decoding and the
    // AI's answer must not move anything
    await page.waitForFunction(() => document.querySelectorAll('.pg-tile').length === 2);
    await page.waitForTimeout(150); // the shift of the photos appearing is reported a moment later: let it arrive first
    await page.evaluate(() => { window.__cls = 0; });
    // added at once: the AI reads them by itself
    await page.waitForSelector('.ai-filled');
    if (!aiBody || aiBody.images.length !== 2) errors.push('AI did not get both photos: ' + (aiBody && aiBody.images.length));
    else if (aiBody.images[0].role !== 'front') errors.push('the cover goes to the AI as the front: ' + aiBody.images[0].role);
    if (await page.getByLabel('Item name', { exact: false }).first().inputValue() !== '10 Rupees 1986') errors.push('AI name not filled');
    const note = await page.locator('.ai-smart-msg').innerText();
    if (!/review each field/i.test(note)) errors.push('no review note: ' + note);
    await page.waitForTimeout(600);
    const aiCls = await page.evaluate(() => window.__cls);
    if (aiCls > 0.1) errors.push('layout shift while photos load and the AI fills in ' + aiCls.toFixed(3));
    // the seller clears one suggestion
    await page.getByRole('button', { name: 'Clear the AI suggestion for Country' }).click();
    if (await page.getByLabel('Country').first().inputValue() !== '') errors.push('clearing a suggestion did not empty the field');

    // add more later (appended, not replaced); tag, reorder, cover, remove
    await gallery.setInputFiles([photo(3), photo(4)]);
    await page.waitForFunction(() => document.querySelectorAll('.pg-tile').length === 4);
    await page.getByLabel('What photo 2 shows').selectOption('back');
    await page.getByRole('button', { name: 'Make photo 3 the cover' }).click();
    const names = await page.locator('.pg-tile img').evaluateAll((im) => im.map((i) => i.alt));
    if (!/^Photo 1/.test(names[0])) errors.push('alt texts: ' + names.join(' | '));
    await page.getByRole('button', { name: 'Move photo 4 earlier' }).focus();
    await page.keyboard.press('Enter'); // keyboard works
    await page.getByRole('button', { name: 'Remove photo 4' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pg-tile').length === 3);
    if (!await page.locator('.pg-tile').nth(0).locator('.pg-cover').count()) errors.push('no cover badge on the first photo');
    const small = await page.locator('.pg-tools button, .pg-role, .pg-x').evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect()).filter((r) => r.height < 44 || r.width < 30).length);
    if (small) errors.push(small + ' gallery controls smaller than 44 px');
    await page.screenshot({ path: path.join(OUT, 'gallery-01-phone.png') });

    // save: the first upload fails once, is retried, and the product ends with 3 photos (no duplicate)
    let failOnce = true;
    await page.route('**/api/files', async (route) => {
      if (failOnce && route.request().method() === 'POST') { failOnce = false; await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: { code: 'X', message: 'Upload failed on the server.' } }) }); return; }
      await route.continue();
    });
    await page.getByLabel('Sale price').fill('350');
    await page.locator('.sticky-bar button[type=submit]').click();
    await page.waitForSelector('.pg-err');
    await page.screenshot({ path: path.join(OUT, 'gallery-02-retry.png') });
    if (!/\/items\/new$/.test(page.url())) errors.push('left the form with a failed photo');
    await page.locator('.pg-err button').click();
    await page.waitForFunction(() => document.querySelectorAll('.pg-tile.done').length === 3, null, { timeout: 30000 });
    await page.locator('.sticky-bar button[type=submit]').click(); // second save: same product, then opens it
    await page.waitForURL(/\/items\/\d+$/);
    const id = Number(page.url().match(/(\d+)$/)[1]);
    const list = (await owner.get('/api/items?limit=50')).data;
    const made = (list.items || list).filter((i) => i.name === '10 Rupees 1986');
    if (made.length !== 1) errors.push('products made: ' + made.length);
    const files = await filesOf(id);
    if (files.length !== 3) errors.push('photos saved: ' + files.length);
    await ctx.close();
  }

  /* 2. the 10-photo limit, computer size, every look */
  for (const look of ['light', 'dark']) {
    const { ctx, page } = await open({ width: 1366, height: 900 }, look);
    await page.route('**/api/items/ai-listing', (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ ok: false, error: { code: 'BAD', message: 'AI Smart Listing needs an AI key.' } }) }));
    await page.goto(srv.base + '/items/new');
    await page.waitForSelector('.pg-drop');
    await page.locator('.pg input[type=file][multiple]').setInputFiles(Array.from({ length: 12 }, (_, n) => photo(n)));
    await page.waitForFunction(() => document.querySelectorAll('.pg-tile').length === 10);
    // AI unavailable: a clear message, the photos stay, the form works
    await page.waitForFunction(() => /fill in the details yourself/.test((document.querySelector('.ai-smart-msg') || {}).textContent || ''));
    if (!await page.getByText('limit reached').count()) errors.push('no limit message');
    if (!await page.getByRole('button', { name: 'Gallery' }).isDisabled()) errors.push('Gallery not disabled at the limit');
    await page.screenshot({ path: path.join(OUT, `gallery-03-desktop-${look}.png`) });
    await ctx.close();
  }

  /* 3. without AI (a seller the admin has not given AI, here the same shop with admin and AI taken away): no AI part */
  await srv.db.q('UPDATE users SET is_admin = false, ai_enabled = false WHERE email = $1', ['owner@example.com']);
  const seller = owner;
  {
    const { ctx, page } = await open({ width: 360, height: 760 }, '', seller);
    await page.goto(srv.base + '/items/new');
    await page.waitForSelector('.pg-drop');
    if (await page.locator('.ai-smart-btn').count()) errors.push('AI button shown without AI');
    await page.locator('.pg input[type=file][multiple]').setInputFiles([photo(1)]);
    await page.waitForFunction(() => document.querySelectorAll('.pg-tile').length === 1);
    await page.getByLabel('Item name *').fill('1 Rupee 1985');
    await page.locator('.sticky-bar button[type=submit]').click();
    await page.waitForURL(/\/items\/\d+$/);
    const id = Number(page.url().match(/(\d+)$/)[1]);
    const got = (await seller.get('/api/items/' + id)).data.files.filter((f) => f.kind === 'photo');
    if (got.length !== 1) errors.push('no-AI photo not saved');
    await page.screenshot({ path: path.join(OUT, 'gallery-04-noai.png') });
    await ctx.close();
  }

  /* 4. Hindi: the gallery speaks Hindi (Devanagari) */
  {
    const { ctx, page } = await open({ width: 412, height: 800 });
    await page.addInitScript(() => { try { localStorage.setItem('sh_lang', 'hi'); } catch (e) { /* ignore */ } });
    await page.goto(srv.base + '/items/new');
    await page.waitForSelector('.pg-drop');
    if (!await page.getByRole('button', { name: 'गैलरी' }).count()) errors.push('no Hindi Gallery button');
    if (!/आगे, पीछे/.test(await page.locator('.pg-drop-txt').innerText())) errors.push('drop zone not in Hindi');
    await page.screenshot({ path: path.join(OUT, 'gallery-05-hindi.png') });
    await ctx.close();
  }

  await browser.close();
  await srv.stop();
  if (errors.length) { console.error('gallery: FAIL\n- ' + errors.join('\n- ')); process.exit(1); }
  console.log('gallery: ok');
})().catch((e) => { console.error(e); process.exit(1); });
