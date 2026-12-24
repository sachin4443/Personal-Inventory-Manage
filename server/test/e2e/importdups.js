'use strict';
/* Browser: Items → Import → check file → mapping, duplicates (toggle), bad row → import; phone and desktop. */
const path = require('path');
const fs = require('fs');
const os = require('os');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
const CSV = ['name,category,country,denomination,year_series,prefix,serial_no,colour,qty',
  'A,Banknote,India,10 Rupees,1986,78A,000786,red,1', 'B,Banknote,India,10 Rupees,1986,78A,000786,,1', 'C,Banknote,India,5 Rupees,1970,12B,111,,x'].join('\n');
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'impx@example.com', 'Boss', 'Numis House');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'imp-')), 'stock.csv'); fs.writeFileSync(file, CSV);
  const fails = [];
  for (const w of [412, 1366]) {
    await srv.db.q('DELETE FROM items');
    const ctx = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: w < 800, hasTouch: w < 800 });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`${srv.base}/items`, { waitUntil: 'networkidle' });
    await pg.getByRole('button', { name: 'Import / photos' }).click();
    await pg.getByText('Import items from Excel / CSV').click();
    await pg.locator('input[type=file][accept*=".xlsx"]').setInputFiles(file);
    await pg.getByRole('button', { name: 'Check file' }).click();
    await pg.getByText('Possible duplicates (1)').waitFor();
    if (!(await pg.getByText('Row 3: same as row 2 of this file').count())) fails.push(w + ': dup line');
    if (!(await pg.getByText(/Row 4: qty/).count())) fails.push(w + ': bad row');
    await pg.getByText(/Columns: \d+ used, 1 not used/).click();
    if (!(await pg.getByText('not used').count())) fails.push(w + ': mapping');
    if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `imp-${w}.png`), fullPage: true });
    if ((await srv.db.one('SELECT count(*)::int AS n FROM items')).n !== 0) fails.push(w + ': check saved items');
    await pg.getByRole('tab', { name: 'Import them too' }).click();
    await pg.getByRole('button', { name: /Import 2 row/ }).waitFor();
    await pg.getByRole('tab', { name: 'Skip them' }).click();
    await pg.getByRole('button', { name: /Import 1 row/ }).click();
    await pg.getByText(/Done:/).waitFor();
    const n = (await srv.db.one('SELECT count(*)::int AS n FROM items')).n;
    if (n !== 1) fails.push(w + ': imported ' + n);
    if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'import duplicates e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
