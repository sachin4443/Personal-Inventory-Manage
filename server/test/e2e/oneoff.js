'use strict';
/* Browser: a sold one-off piece shows "Sold" and cannot be picked in a sale bill; a single piece in stock has qty fixed
   at 1; the product page says "Sold · single piece"; Adjust stock offers one piece in or out. Phone and desktop. */
const path = require('path');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'oe@example.com', 'Boss', 'Numis House');
  const fails = [];
  for (const w of [412, 1366]) {
    const sold = (await owner.post('/api/items', { name: `Sold note ${w}`, salePrice: 500, openingStock: 1 })).data;
    await owner.post('/api/txns', { type: 'sale', paid: 500, lines: [{ itemId: sold.id, qty: 1, rate: 500 }] });
    const free = (await owner.post('/api/items', { name: `Free note ${w}`, salePrice: 300, openingStock: 1 })).data;
    const ctx = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: w < 800, hasTouch: w < 800 });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    try {
      await pg.goto(`${srv.base}/bills/new?type=sale`, { waitUntil: 'networkidle' });
      await pg.getByRole('button', { name: 'Add item' }).click();
      await pg.getByPlaceholder('Search items').fill(`note ${w}`);
      const soldRow = pg.getByRole('button', { name: new RegExp(`Sold note ${w}`) });
      await soldRow.waitFor();
      if (!(await soldRow.isDisabled())) fails.push(`${w}: sold piece can be picked`);
      if (!(await soldRow.textContent()).includes('Sold')) fails.push(`${w}: no "Sold" label`);
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `oneoff-picker-${w}.png`) });
      await pg.getByRole('button', { name: new RegExp(`Free note ${w}`) }).click();
      await pg.getByText('1 · single piece').waitFor();
      await pg.getByRole('button', { name: 'Add item' }).click();
      await pg.getByPlaceholder('Search items').fill(`Free note ${w}`);
      await pg.getByRole('button', { name: new RegExp(`Free note ${w}`) }).click();
      await pg.getByText(/is a single piece – it is already on the bill/).waitFor();
      // product page of the sold piece
      await pg.goto(`${srv.base}/items/${sold.id}`, { waitUntil: 'networkidle' });
      await pg.getByText('single piece').first().waitFor();
      await pg.getByRole('button', { name: 'Adjust stock' }).click();
      await pg.getByText(/This single piece is not in stock/).waitFor();
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `oneoff-adjust-${w}.png`) });
    } catch (e) { fails.push(`${w}: ${e.message.split('\n')[0]}`); if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `oneoff-fail-${w}.png`) }); }
    if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'oneoff e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
