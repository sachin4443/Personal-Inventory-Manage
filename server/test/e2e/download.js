'use strict';
/* Browser: /app download keeps the scroll position after 1 tap and after 5 fast taps on a slow network, starts one
   download, says "Download started"; a missing file shows "failed – Retry"; the in-app update notice. Chromium only here. */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const S = path.join(__dirname, '..', '..');
const { chromium, devices } = require('playwright');
const { startServer } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const apk = path.join(srv.dataDir, '369numis.apk');
  fs.writeFileSync(apk, crypto.randomBytes(2_000_000));
  fs.writeFileSync(path.join(srv.dataDir, '369numis-apk.txt'), '369numis-9.9.9.apk');
  const fails = [];
  for (const dev of [devices['Pixel 7'], { viewport: { width: 1366, height: 700 } }]) {
    const w = dev.viewport.width;
    for (const taps of [1, 5]) {
      const ctx = await b.newContext({ ...dev, acceptDownloads: true });
      const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      let downloads = 0; pg.on('download', () => { downloads++; });
      // slow network: every request to the APK waits 1.5 s
      await pg.route('**/download/android', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
      await pg.goto(`${srv.base}/app`, { waitUntil: 'networkidle' });
      await pg.setViewportSize({ width: w, height: 420 }); // short screen so the page can scroll
      await pg.evaluate(() => window.scrollTo(0, 120));
      await pg.waitForTimeout(200);
      const before = await pg.evaluate(() => window.scrollY);
      const btn = pg.getByRole('button', { name: /Download the app/ });
      for (let n = 0; n < taps; n++) await btn.click({ force: true, noWaitAfter: true, timeout: 3000 }).catch(() => {});
      await pg.getByText('Download started').waitFor({ timeout: 15000 });
      await pg.waitForTimeout(2500);
      const after = await pg.evaluate(() => window.scrollY);
      if (before !== after) fails.push(`${w} ${taps} tap(s): scroll ${before} → ${after}`);
      if (downloads !== 1) fails.push(`${w} ${taps} tap(s): ${downloads} downloads`);
      if (SHOTS && taps === 5) await pg.screenshot({ path: path.join(SHOTS, `dl-${w}.png`) });
      if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
      await ctx.close();
    }
  }
  // failure → Retry
  {
    const ctx = await b.newContext({ ...devices['Pixel 7'], acceptDownloads: true });
    const pg = await ctx.newPage();
    await pg.goto(`${srv.base}/app`, { waitUntil: 'networkidle' });
    await pg.route('**/download/android', (route) => route.fulfill({ status: 503, body: 'down' }));
    await pg.getByRole('button', { name: /Download the app/ }).click();
    await pg.getByText('Download failed. Check your internet and tap Retry.').waitFor();
    await pg.unroute('**/download/android');
    await pg.getByRole('button', { name: 'Retry download' }).click();
    await pg.getByText('Download started').waitFor({ timeout: 15000 });
    if (!(await pg.getByText('File check (SHA-256)').count())) fails.push('no checksum');
    await ctx.close();
  }
  // in the app: an older app version sees "update", a current one does not
  for (const [ver, want] of [['3.2.3', 1], ['9.9.9', 0]]) {
    const ctx = await b.newContext({ ...devices['Pixel 7'], userAgent: devices['Pixel 7'].userAgent + ' SeetaramApp/' + ver });
    await ctx.addInitScript(() => { window.SHNative = { isApp: true }; });
    const pg = await ctx.newPage();
    await pg.goto(`${srv.base}/`, { waitUntil: 'networkidle' });
    await pg.waitForTimeout(800);
    const n = await pg.getByText('is ready.').count();
    if (n !== want) fails.push(`update notice for ${ver}: ${n}`);
    if (n && SHOTS) await pg.screenshot({ path: path.join(SHOTS, 'update-notice.png') });
    await ctx.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'download e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
