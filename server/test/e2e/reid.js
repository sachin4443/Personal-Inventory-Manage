'use strict';
/* Browser: Items → ⋯ → "Item IDs in the new format": preview shows old → new, Change runs it, Undo puts the old IDs back. */
const path = require('path');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'boss@example.com', 'Boss', 'Numis House');
  const cat = (await owner.post('/api/categories', { name: 'Banknote' })).data.id;
  const id = (await owner.post('/api/items', { name: '1 Rupee 1940', code: 'OLD-7', categoryId: cat, region: 'British India', salePrice: 100, openingStock: 1 })).data.id;
  await owner.post('/api/items', { name: 'No region', code: 'X-9', salePrice: 1 });
  const fails = [];
  for (const w of [412, 1366]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 860 }, isMobile: w < 800, hasTouch: w < 800 });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/items', { waitUntil: 'networkidle' });
    await pg.getByRole('button', { name: /Import \/ photos/ }).first().click();
    await pg.getByText('Item IDs in the new format').click();
    await pg.getByText('will change').waitFor();
    const body = await pg.locator('.sheet').last().innerText();
    if (!/OLD-7/.test(body) || !(w === 412 ? /INB-000001/ : /INB-000002/).test(body)) fails.push(`${w}: preview does not show the next unused INB number`);
    if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `reid-preview-${w}.png`) });
    await pg.getByRole('button', { name: /Change 1 item ID$/ }).click();
    await pg.getByRole('button', { name: 'Change IDs' }).click();
    await pg.getByText('1 item ID changed', { exact: false }).first().waitFor({ timeout: 8000 });
    let it = (await owner.get('/api/items/' + id)).data;
    if (it.code !== 'INB-000001' && w === 412) fails.push(`${w}: code is ${it.code}`);
    if (it.legacy_code !== 'OLD-7') fails.push(`${w}: old ID not kept (${it.legacy_code})`);
    await pg.getByRole('button', { name: /Undo/ }).first().click();
    await pg.getByRole('button', { name: 'Undo', exact: true }).last().click();
    await pg.waitForTimeout(800);
    it = (await owner.get('/api/items/' + id)).data;
    if (it.code !== 'OLD-7') fails.push(`${w}: undo did not restore (${it.code})`);
    if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `reid-after-${w}.png`) });
    if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'reid e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
