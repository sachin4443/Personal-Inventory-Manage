'use strict';
/* Browser: product → Market & value (add a sourced price, see it labelled), Places → Transfers → new transfer →
   Received, Reports → Owner dashboard. Phone and desktop, no page errors. */
const path = require('path');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'ie@example.com', 'Boss', 'Intel House');
  const from = (await owner.post('/api/items/places', { name: 'Jaipur shop', kind: 'branch' })).data.id;
  const to = (await owner.post('/api/items/places', { name: 'Delhi shop', kind: 'branch' })).data.id;
  const fails = [];
  for (const w of [412, 1366]) {
    const it = (await owner.post('/api/items', { name: `Market note ${w}`, itemType: 'banknote', country: 'India', denomination: '5 Rupees', salePrice: 1500, openingStock: 1, placeId: from })).data;
    const mobile = w < 800;
    const ctx = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: mobile, hasTouch: mobile });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    try {
      await pg.goto(`${srv.base}/items/${it.id}`, { waitUntil: 'networkidle' });
      await pg.getByRole('button', { name: 'Market & value' }).click();
      await pg.getByText('Confirmed sales').first().waitFor();
      await pg.getByRole('button', { name: /Add a price/ }).click();
      await pg.getByLabel('Price (₹) *').fill('1400');
      await pg.getByLabel('Where you saw it *').fill('Jaipur coin fair');
      await pg.getByRole('button', { name: 'Save', exact: true }).click();
      await pg.getByText('Jaipur coin fair').first().waitFor();
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `intel-market-${w}.png`) });
      await pg.goto(`${srv.base}/items/places`, { waitUntil: 'networkidle' });
      await pg.getByRole('button', { name: 'Transfers' }).click();
      await pg.waitForURL(/\/items\/transfers$/);
      await pg.getByRole('button', { name: 'New transfer' }).click();
      await pg.getByLabel('Send to').selectOption(String(to));
      await pg.getByLabel('Find pieces').fill(`Market note ${w}`);
      await pg.getByRole('button', { name: new RegExp(`Market note ${w}`) }).click();
      await pg.getByRole('button', { name: /Send 1 piece/ }).click();
      await pg.waitForURL(/\/items\/transfers\/\d+$/);
      await pg.getByRole('button', { name: 'Received' }).click();
      await pg.getByText(/now at Delhi shop/).first().waitFor();
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `intel-transfer-${w}.png`) });
      await pg.goto(`${srv.base}/reports`, { waitUntil: 'networkidle' });
      await pg.getByRole('button', { name: /Owner dashboard/ }).click();
      await pg.getByText('Stock by place').waitFor();
      await pg.getByText('Delhi shop').first().waitFor();
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `intel-dashboard-${w}.png`), fullPage: true });
    } catch (e) { fails.push(`${w}: ${e.message.split('\n')[0]}`); if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `intel-fail-${w}.png`) }); }
    if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close(); await srv.stop();
  if (fails.length) { console.log('FAIL\n' + fails.join('\n')); process.exit(1); }
  console.log('ok: market, transfers and owner dashboard at 412 and 1366');
})().catch((e) => { console.error(e); process.exit(1); });
