/* Browser test: offers (product % off, shop-wide sale), festival pop-up (big once, then a corner card), royal glass theme,
   and one-tap delete on a phone. Run: node test/e2e/offers.js (needs a local PostgreSQL). Screenshots go to $SHOTS. */
const path = require('path');
const os = require('os');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium, devices } = require('playwright');
const OUT = process.env.SHOTS || os.tmpdir();
const POSTER = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/58BAwAI/AL+hc2rNAAAAABJRU5ErkJggg==';

(async () => {
  const srv = await startServer();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/admin/site', { homeLayout: 'list' }); // these checks use the long product list; the tile home page has its own test (e2e/tiles.js)
  await owner.put('/api/admin/theme', { preset: 'royal-glass', radius: 16, defaultMode: 'light', glass: true }); // this test checks the glass look
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopNote: 'Rare notes and coins' });
  const mk = async (b) => (await owner.post('/api/items', { openingStock: 1, ...b })).data;
  const a = await mk({ name: '10 Rupees 1986 fancy', salePrice: 1000, discountPct: 15, grade: 'UNC' });
  const b = await mk({ name: '1 Rupee 1985', salePrice: 500 });
  await mk({ name: 'Old coin set', salePrice: 1200 });
  await owner.put('/api/business/offer', { on: true, pct: 10, label: 'Diwali sale' });
  await owner.put('/api/admin/festival/image', { image: POSTER });
  await owner.put('/api/admin/festival', { on: true, title: 'Diwali Dhamaka', text: 'Extra 10% off on every note and coin', code: 'DIWALI', endsAt: new Date(Date.now() + 2 * 864e5).toISOString() });

  const browser = await chromium.launch();
  const errors = [];
  const watch = (p) => { p.on('pageerror', (x) => errors.push('page error: ' + x.message)); p.on('console', (m) => { if (m.type() === 'error' && !/status of 40[49]/.test(m.text())) errors.push('console: ' + m.text()); }); };

  // ---- visitor on a phone
  const phone = await browser.newContext({ ...devices['Pixel 7'] });
  const pg = await phone.newPage(); watch(pg);
  await pg.goto(srv.base + '/');
  await pg.waitForSelector('.fest-card', { timeout: 8000 });
  if (!/Diwali Dhamaka/.test(await pg.locator('.fest-card').innerText())) errors.push('festival title missing');
  await pg.screenshot({ path: path.join(OUT, 'offers-01-festival.png') });
  await pg.getByRole('button', { name: 'Close offer' }).tap();
  await pg.waitForSelector('.fest-mini');
  const cardA = pg.locator('.p-card', { hasText: '10 Rupees 1986' });
  if (!/15% OFF/.test(await cardA.innerText())) errors.push('product offer not shown');
  if (!/₹850/.test(await cardA.innerText())) errors.push('product price after offer: ' + await cardA.innerText());
  const cardB = pg.locator('.p-card', { hasText: '1 Rupee 1985' });
  if (!/₹450/.test(await cardB.innerText()) || !/10% OFF/.test(await cardB.innerText())) errors.push('shop sale not shown: ' + await cardB.innerText());
  if (!await pg.locator('.offer-pill').count()) errors.push('sale ribbon missing');
  await pg.waitForTimeout(500);
  await pg.screenshot({ path: path.join(OUT, 'offers-02-home-phone.png') });
  // seen once: a reload shows only the small card
  await pg.reload();
  await pg.waitForSelector('.fest-mini');
  await pg.waitForTimeout(1200);
  if (await pg.locator('.fest-card').count()) errors.push('festival shown big a second time');
  await pg.locator('.fest-mini-open').tap();
  await pg.waitForSelector('.fest-card');
  await pg.getByRole('button', { name: 'Close offer' }).tap();
  await cardA.locator('.p-name').tap();
  await pg.waitForSelector('.pv-price');
  if (!/₹1,000/.test(await pg.locator('.pv-price-row').innerText())) errors.push('old price not struck in product view');
  await pg.screenshot({ path: path.join(OUT, 'offers-03-product.png') });

  // ---- Help and T&C from the footer of the home page
  await pg.goto(srv.base + '/');
  await pg.waitForSelector('.store-foot-links');
  await pg.locator('.store-foot-links a', { hasText: 'Terms' }).tap();
  await pg.waitForURL((u) => u.pathname === '/terms');
  await pg.waitForSelector('.rich h2');
  if (!/Returns/.test(await pg.locator('.rich').innerText())) errors.push('default terms text missing');
  await pg.screenshot({ path: path.join(OUT, 'offers-08-terms.png') });
  await owner.put('/api/admin/pages', { terms: '# Our rules\n- Pay after the invoice' });
  await pg.reload();
  await pg.waitForSelector('text=Our rules');
  await pg.locator('.info-tabs a', { hasText: 'Help' }).tap();
  await pg.waitForURL((u) => u.pathname === '/help');
  await pg.waitForSelector('text=How to buy');

  // ---- desktop home (top of the page)
  const desk = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const dp = await desk.newPage(); watch(dp);
  await dp.goto(srv.base + '/');
  await dp.waitForSelector('.fest-card');
  await dp.getByRole('button', { name: 'Close offer' }).click();
  await dp.waitForTimeout(700);
  await dp.screenshot({ path: path.join(OUT, 'offers-04-home-desktop.png') });

  // ---- owner on a computer: sidebar + offers page
  const dOwn = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  await dOwn.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const dop = await dOwn.newPage(); watch(dop);
  await dop.goto(srv.base + '/settings/offers');
  await dop.waitForSelector('.offer-card');
  if (await dop.evaluate(() => { const s = document.querySelector('.sidebar'); return s.scrollWidth > s.clientWidth + 1 || s.scrollLeft > 0; })) errors.push('sidebar scrolls sideways');
  await dop.screenshot({ path: path.join(OUT, 'offers-07-offers-desktop.png') });
  await dOwn.close();

  // ---- owner on a phone: offers page, item form, one-tap delete
  const own = await browser.newContext({ ...devices['Pixel 7'] });
  await own.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const op = await own.newPage(); watch(op);
  await op.goto(srv.base + '/settings/offers');
  await op.waitForSelector('.offer-card');
  if (await op.evaluate(() => document.documentElement.getAttribute('data-glass')) !== '1') errors.push('glass theme not on');
  await op.screenshot({ path: path.join(OUT, 'offers-05-offers-page.png'), fullPage: true });
  await op.goto(srv.base + `/items/${b.id}/edit`);
  await op.waitForSelector('.offer-field');
  await op.locator('.offer-field').scrollIntoViewIfNeeded();
  await op.screenshot({ path: path.join(OUT, 'offers-06-item-form.png') });

  await op.goto(srv.base + '/items');
  await op.waitForSelector(`text=${b.name}`);
  const before = await op.evaluate(() => history.length);
  await op.locator(`text=${b.name}`).first().tap();
  await op.waitForSelector('text=Delete item');
  await op.getByRole('button', { name: 'Delete item' }).tap();
  await op.waitForURL((u) => u.pathname === '/items');
  await op.waitForTimeout(600);
  if (await op.locator(`text=${b.name}`).count()) errors.push('deleted item still in the list');
  if (await op.evaluate(() => history.length) > before + 1) errors.push('delete left an extra page behind (Back would show it)');
  await op.waitForTimeout(5600);
  if ((await owner.get('/api/items/' + b.id)).status !== 404) errors.push('item not deleted on the server');

  await browser.close();
  await srv.stop();
  if (errors.length) { console.error('FAIL\n' + errors.join('\n')); process.exit(1); }
  console.log('OK: offers, festival pop-up, glass theme and one-tap delete work');
})().catch((e) => { console.error(e); process.exit(1); });
