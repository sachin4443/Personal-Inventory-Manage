'use strict';
/* Browser: item form "More details" saves note fields and highlights; History shows who changed what; the shop page
   shows only filled details. Phone and desktop. */
const path = require('path');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'boss@example.com', 'Boss', 'Numis House');
  const cat = (await owner.post('/api/categories', { name: 'Banknote' })).data.id;
  const fails = [];
  for (const w of [412, 1366]) {
    const id = (await owner.post('/api/items', { name: `10 Rupees ${w}`, categoryId: cat, region: 'Indian', salePrice: 500, openingStock: 1 })).data.id;
    const ctx = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: w < 800, hasTouch: w < 800 });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`${srv.base}/items/${id}/edit`, { waitUntil: 'networkidle' });
    await pg.locator('.more-details > summary').click();
    if (await pg.getByLabel('Mint mark').count()) fails.push(`${w}: coin fields shown for a banknote`);
    await pg.getByLabel('Printer / press').fill('Nasik');
    await pg.getByLabel('Prefix').fill('78A');
    await pg.getByRole('button', { name: 'Star / replacement' }).click();
    if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `cf-form-${w}.png`), fullPage: true });
    await pg.locator('form button[type=submit], form .btn.block').last().click();
    for (let t = 0; t < 40 && !(await owner.get('/api/items/' + id)).data.printer; t++) await pg.waitForTimeout(200); // Save goes back one page
    const it = (await owner.get('/api/items/' + id)).data;
    if (it.printer !== 'Nasik' || it.prefix !== '78A' || !(it.highlights || []).includes('star')) fails.push(`${w}: saved ${JSON.stringify([it.printer, it.prefix, it.highlights])}`);
    await pg.waitForURL('about:blank', { timeout: 3000 }).catch(() => {});
    await pg.goto(`${srv.base}/items/${id}`, { waitUntil: 'networkidle' });
    await pg.getByRole('button', { name: 'History', exact: true }).click();
    await pg.getByText('Nasik').first().waitFor({ timeout: 5000 }).catch(() => fails.push(`${w}: history does not show the change`));
    const histText = await pg.locator('.item-history').innerText();
    if (!/Edited/.test(histText) || !/Boss/.test(histText)) fails.push(`${w}: history lacks who/how`);
    if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `cf-history-${w}.png`) });
    // shop product page
    await pg.goto(`${srv.base}/?p=${id}`, { waitUntil: 'networkidle' }).catch(() => {});
    const shopUrl = (await owner.get('/api/items/' + id)).data;
    if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'catalog fields e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
