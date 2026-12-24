'use strict';
/* Browser: in the Android app (simulated bridge), Items shows "Photograph products" and the draft counts; tapping it
   asks the app to open its camera screen for this business. Outside the app it is not shown. */
const path = require('path');
const S = path.join(__dirname, '..', '..');
const { chromium, devices } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'os@example.com', 'Om', 'Scan Shop');
  await owner.post('/api/items', { name: 'India 2 Rupees 1985', salePrice: 20, openingStock: 1 });
  const biz = (await srv.db.one('SELECT id FROM businesses ORDER BY id LIMIT 1')).id;
  const fails = [];
  for (const inApp of [true, false]) {
    const ctx = await b.newContext({ ...devices['Pixel 7'] });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    if (inApp) await ctx.addInitScript(() => { window.__scans = []; window.SHNative = { isApp: true, scan: (o) => window.__scans.push(o), drafts: () => Promise.resolve({ waiting: 2, conflicts: 1 }) }; });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`${srv.base}/items`, { waitUntil: 'networkidle' });
    const btn = pg.getByRole('button', { name: 'Photograph products' });
    if (inApp) {
      await btn.waitFor();
      await pg.getByText('2 waiting to sync · 1 need attention').waitFor();
      await btn.click();
      const scans = await pg.evaluate(() => window.__scans);
      if (scans.length !== 1 || Number(scans[0].biz) !== Number(biz)) fails.push('scan not asked for this business: ' + JSON.stringify(scans));
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, 'offline-scan.png') });
    } else if (await btn.count()) fails.push('button shown outside the app');
    if (errs.length) fails.push(errs.join(' | '));
    await ctx.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'offline scan e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
