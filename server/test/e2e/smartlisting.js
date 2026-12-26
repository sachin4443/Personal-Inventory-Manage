/* Browser test of the guided 369numis AI Smart Listing (product form): 9 steps with progress, the AI's reading
   (faked here – no real AI) with "needs verification", the photo studio (edited copy, original kept untouched),
   a front/back collage, the bottom-left watermark on the shop copy, condition, SEO, new wording, price suggestion
   from real items, the preview checklist with a duplicate warning, a draft kept on the device and resumed after a
   reload, Save as draft → "Drafts to review", and the bulk page. Phone and computer sizes, all three looks, no layout
   shift. Run: node test/e2e/smartlisting.js. Screenshots go to $SHOTS. */
const path = require('path');
const fs = require('fs');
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
  const coin = (await owner.post('/api/categories', { name: 'Coin' })).data;
  await srv.db.q('UPDATE users SET ai_enabled = true WHERE email = $1', ['owner@example.com']);
  // already in stock: the same denomination and year (duplicate warning) and a priced item (price suggestion)
  await owner.post('/api/items', { name: 'India 1 Rupee 1918 (old)', country: 'India', denomination: '1 Rupee', yearSeries: '1918', salePrice: 1800, categoryId: coin.id });
  const errors = [];
  const browser = await chromium.launch();
  const front = { name: 'front.png', mimeType: 'image/png', buffer: bigPhoto(640, 640, [150, 120, 60]) };
  const back = { name: 'back.png', mimeType: 'image/png', buffer: bigPhoto(640, 640, [90, 90, 120]) };
  async function open(viewport, look) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const page = await ctx.newPage();
    page.on('pageerror', (x) => errors.push('page error: ' + x.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (4\d\d|500)/.test(m.text())) errors.push('console: ' + m.text()); });
    await page.addInitScript((l) => {
      try { if (l) localStorage.setItem('sh_mode', l); } catch (e) { /* ignore */ }
      window.__cls = 0;
      new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    }, look || '');
    let aiBody = null; let regen = null;
    await page.route('**/api/items/ai-listing', async (route) => {
      const b = JSON.parse(route.request().postData());
      if (b.regenerate) { regen = b; return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, data: { by: 'Test AI', regenerate: b.regenerate, fields: { name: 'India One Rupee 1918 – King George V', seoTitle: 'India One Rupee 1918' } } }) }); }
      aiBody = b;
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, data: { by: 'Test AI', photos: b.images.length, confidence: 'high',
        fields: { name: 'India 1 Rupee 1918 George V', categoryId: coin.id, country: 'India', denomination: '1 Rupee', yearSeries: '1918', itemType: 'coin',
          summary: 'One Rupee 1918, King George V.', description: 'One Rupee of King George V dated 1918.\n\nFront: Bust of King George V.', seoTitle: 'India 1 Rupee 1918 George V',
          seoDescription: 'India 1 Rupee coin of 1918.', altText: 'India 1 Rupee 1918 coin', tags: ['india', '1 rupee', '1918'] },
        maybe: { ruler: 'George V', metal: 'Silver', grade: 'VF', conditionNote: 'Even wear. Visible: light wear. (Preliminary visual note – not a certified grade.)' },
        extra: { period: 'British India', currency: 'Indian Rupee', script: 'English', obverse: 'Bust of King George V.', reverse: 'Value in a wreath.', condition: ['light wear'], categoryName: '' },
        checks: [{ key: 'blurry', msg: 'A photo looks blurred – take it again, holding the phone still.' }] } }) });
    });
    return { ctx, page, ai: () => aiBody, regen: () => regen };
  }

  /* 1. phone: the whole guided flow */
  {
    const { ctx, page, ai, regen } = await open({ width: 412, height: 860 });
    await page.goto(srv.base + '/items/new');
    await page.waitForSelector('.sl-steps');
    const steps = await page.locator('.sl-step').allInnerTexts();
    if (steps.length !== 9 || !/Photos/.test(steps[0]) || !/Publish/.test(steps[8])) errors.push('9 steps: ' + steps.join(' | '));
    await page.waitForTimeout(600);
    if (await page.evaluate(() => window.__cls) > 0.1) errors.push('layout shift while the form loads');
    await page.locator('.pg input[type=file][multiple]').setInputFiles([front, back]);
    await page.waitForFunction(() => document.querySelectorAll('.pg-tile').length === 2);
    await page.getByLabel('What photo 2 shows').selectOption('back');
    await page.waitForSelector('.sl-verify');
    if (!ai() || ai().images.length !== 2) errors.push('the AI did not get both photos');
    if (await page.getByLabel('Item name', { exact: false }).first().inputValue() !== 'India 1 Rupee 1918 George V') errors.push('name not filled');
    // unsure answers are offered, not filled in
    const verify = await page.locator('.sl-verify').innerText();
    if (!/Metal:\s*Silver/.test(verify) || !/Grade:\s*VF/.test(verify) || !/Ruler:\s*George V/.test(verify)) errors.push('needs verification list: ' + verify);
    if (!/Confidence: high/.test(await page.locator('.sl-conf').innerText())) errors.push('confidence not shown');
    if (!/blurred/.test(await page.locator('.sl-checks').innerText())) errors.push('photo check not shown');
    if (!/British India/.test(await page.locator('.sl-facts').innerText())) errors.push('period not shown');
    await page.getByRole('button', { name: 'Dismiss Metal' }).click();
    await page.getByRole('button', { name: 'Use Grade', exact: true }).click();
    if (await page.getByLabel('Grade', { exact: true }).inputValue() !== 'VF') errors.push('Use did not set the grade');
    if (/Metal/.test(await page.locator('.sl-verify').innerText())) errors.push('dismissed suggestion still listed');
    await page.screenshot({ path: `${OUT}/sl-1-recognise.png`, fullPage: true });

    // studio: an edited copy, the original kept
    await page.getByRole('button', { name: 'Edit photo 1 in the studio', exact: true }).first().click();
    await page.waitForSelector('.ps-pic img');
    await page.getByRole('button', { name: 'Rotate right' }).click();
    await page.getByLabel('Brightness', { exact: true }).fill('20');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/sl-2-studio.png` });
    await page.getByRole('button', { name: 'Save edited copy' }).click();
    await page.waitForSelector('.pg-edited');
    // collage of front and back
    await page.getByRole('button', { name: 'Make a collage' }).first().click();
    await page.waitForSelector('.ps-collage img');
    await page.getByRole('radio', { name: 'Grid of four' }).click();
    await page.getByRole('radio', { name: 'Side by side' }).click();
    await page.getByRole('button', { name: 'Add collage to photos' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pg-tile').length === 3);
    if (await page.getByLabel('What photo 3 shows').inputValue() !== 'collage') errors.push('collage not tagged');

    // condition and SEO
    if (!/light wear/.test(await page.locator('#sl-condition').innerText())) errors.push('condition observations not shown');
    if (await page.getByLabel('Search title', { exact: true }).inputValue() !== 'India 1 Rupee 1918 George V') errors.push('SEO title not filled');
    await page.locator('.sl-regen').getByRole('button', { name: 'Title' }).click();
    await page.waitForFunction(() => /One Rupee/.test(document.querySelector('#sl-text input')?.value || '') || /King George V/.test([...document.querySelectorAll('input')].map((i) => i.value).join('|')));
    if (!regen() || regen().regenerate !== 'title' || !regen().context) errors.push('new wording request: ' + JSON.stringify(regen()));
    if (await page.getByLabel('Item name', { exact: false }).first().inputValue() !== 'India One Rupee 1918 – King George V') errors.push('new title not used');

    // price: a suggestion from the item already in stock, with its source
    await page.getByLabel('Sale price', { exact: true }).fill('');
    await page.getByRole('button', { name: 'Suggest a price from similar items' }).click();
    await page.waitForSelector('.sl-price-box');
    const pr = await page.locator('.sl-price-box').innerText();
    if (!/1,800/.test(pr)) errors.push('price suggestion: ' + pr);
    await page.locator('.sl-price-box').getByRole('button', { name: /Use/ }).click();
    if (await page.getByLabel('Sale price', { exact: true }).inputValue() !== '1800') errors.push('suggested price not used');

    // preview: checklist and the duplicate warning
    await page.locator('.sl-step', { hasText: 'Preview' }).click();
    await page.waitForSelector('.sl-dups', { timeout: 8000 }).catch(() => errors.push('no duplicate warning'));
    const chk = await page.locator('.sl-check').innerText();
    if (!/Front and back photos/.test(chk) || !/still need verification/.test(chk)) errors.push('checklist: ' + chk);
    await page.screenshot({ path: `${OUT}/sl-3-preview.png`, fullPage: true });

    // the draft is kept on this device: reload and resume
    await page.waitForTimeout(1200);
    await page.reload();
    await page.waitForSelector('.sl-draft');
    await page.getByRole('button', { name: 'Resume' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pg-tile').length === 3);
    if (await page.getByLabel('Item name', { exact: false }).first().inputValue() !== 'India One Rupee 1918 – King George V') errors.push('resumed name');
    if (!await page.locator('.pg-edited').count()) errors.push('the edited copy was not resumed');

    // one step at a time, then save as a draft
    await page.getByRole('button', { name: 'One step at a time' }).click();
    const shown = await page.locator('.sl-sec:not([hidden])').count();
    if (shown !== 1) errors.push('one step at a time shows ' + shown);
    await page.locator('.sl-step', { hasText: 'Publish' }).click();
    await page.getByRole('button', { name: 'Save as draft' }).click();
    await page.waitForURL(/\/items\/\d+$/, { timeout: 20000 });
    const id = Number(page.url().split('/').pop());
    const it = (await owner.get('/api/items/' + id)).data;
    if (it.in_shop || it.status !== 'under_review') errors.push(`draft: in_shop ${it.in_shop} status ${it.status}`);
    if (it.seo_title !== 'India One Rupee 1918' || !(it.tags || []).includes('1918')) errors.push('SEO fields not saved: ' + it.seo_title + ' ' + JSON.stringify(it.tags));
    if (it.grade !== 'VF' || it.metal) errors.push(`grade ${it.grade} metal ${it.metal}`);
    // photos: 3 shop copies; the two photos keep their untouched originals; every shop copy is watermarked (differs)
    const rows = await srv.db.many(`SELECT id, kind, path, original_id, meta FROM files WHERE owner_type = 'item' AND owner_id = $1 ORDER BY id`, [id]);
    const shop = rows.filter((r) => r.kind === 'photo'); const origs = rows.filter((r) => r.kind === 'original');
    if (shop.length !== 3) errors.push('shop photos ' + shop.length);
    if (origs.length !== 2) errors.push('originals ' + origs.length);
    const bytes = origs.map((r) => fs.readFileSync(path.join(srv.dataDir, r.path)));
    if (!bytes.some((b) => b.equals(front.buffer)) || !bytes.some((b) => b.equals(back.buffer))) errors.push('an original was changed');
    for (const r of shop) { if (!r.meta || !r.meta.watermark) errors.push('shop copy without the watermark: ' + r.id); }
    if (!shop.find((r) => r.meta && r.meta.studio)) errors.push('studio edit not recorded');
    // the draft is listed under "Drafts to review"
    await page.goto(srv.base + '/items?status=under_review');
    await page.waitForSelector(`text=India One Rupee 1918`, { timeout: 8000 }).catch(() => errors.push('draft not in Drafts to review'));
    await ctx.close();
  }

  /* 2. computer + the three looks: the steps fit, nothing shifts */
  for (const look of ['', 'green', 'black']) {
    const { ctx, page } = await open({ width: 1366, height: 900 }, look);
    await page.goto(srv.base + '/items/new');
    await page.waitForSelector('.sl-steps');
    await page.waitForTimeout(700);
    const cls = await page.evaluate(() => window.__cls);
    if (cls > 0.1) errors.push(`layout shift ${look || 'pearl'} ${cls.toFixed(3)}`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    if (over) errors.push('page wider than the screen ' + look);
    await page.screenshot({ path: `${OUT}/sl-4-desktop-${look || 'pearl'}.png` });
    await ctx.close();
  }

  /* 3. bulk: 4 photos → 2 drafts (front + back), each reviewed later */
  {
    const { ctx, page } = await open({ width: 412, height: 860 });
    await page.goto(srv.base + '/items/bulk-smart');
    await page.waitForSelector('.ai-smart-txt');
    await page.locator('input[type=file][multiple]').setInputFiles([front, back, { ...front, name: 'f2.png', buffer: bigPhoto(620, 620, [30, 120, 60]) }, { ...back, name: 'b2.png', buffer: bigPhoto(620, 620, [120, 30, 60]) }]);
    await page.waitForSelector('.bl-row >> nth=1');
    await page.getByRole('button', { name: 'Start' }).click();
    await page.waitForSelector('text=2 of 2 drafts ready', { timeout: 30000 }).catch(() => errors.push('bulk did not finish'));
    const drafts = await srv.db.many(`SELECT id, in_shop, status FROM items WHERE status = 'under_review' ORDER BY id`);
    if (drafts.length !== 3 || drafts.some((d) => d.in_shop)) errors.push('bulk drafts: ' + JSON.stringify(drafts));
    await page.screenshot({ path: `${OUT}/sl-5-bulk.png`, fullPage: true });
    await ctx.close();
  }

  await browser.close();
  await srv.stop();
  if (errors.length) { console.log('FAIL\n' + errors.join('\n')); process.exit(1); }
  console.log('OK – guided smart listing, studio, collage, watermark, drafts, bulk');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
