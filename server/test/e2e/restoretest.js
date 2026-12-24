'use strict';
/* Browser: Backup & data → Restore test, at phone and desktop width. Passed, then a damaged backup shows Failed. */
const path = require('path');
const fs = require('fs');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'rt@example.com', 'Ravi', 'Restore Shop');
  await owner.post('/api/items', { name: 'India 5 Rupees 1975', salePrice: 50, openingStock: 1 });
  const fails = [];
  for (const w of [412, 1366]) {
    await srv.db.q('DELETE FROM backup_tests');
    await owner.post('/api/data/backups', {});
    const ctx = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: w < 800, hasTouch: w < 800 });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`${srv.base}/settings/data`, { waitUntil: 'networkidle' });
    await pg.getByText('Not tested yet.').waitFor();
    await pg.getByRole('button', { name: 'Test latest backup' }).click();
    await pg.getByText(/^Passed · /).waitFor();
    // damage the newest backup's data.json
    const p = (await srv.db.one('SELECT path FROM backups ORDER BY id DESC LIMIT 1')).path;
    const dj = path.join(srv.dataDir, p, 'data.json'); fs.writeFileSync(dj, fs.readFileSync(dj, 'utf8') + ' ');
    await pg.getByRole('button', { name: 'Test latest backup' }).click();
    await pg.getByText(/^Failed · /).waitFor();
    if (!(await pg.getByText('The last restore test failed.').count())) fails.push(w + ': no failure advice');
    const over = await pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    if (over) fails.push(w + ': page wider than the screen');
    if (SHOTS) { await pg.getByText('Restore test').first().scrollIntoViewIfNeeded(); await pg.screenshot({ path: path.join(SHOTS, `restore-${w}.png`) }); }
    if (errs.length) fails.push(w + ': ' + errs.join(' | '));
    await ctx.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'restore test e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
