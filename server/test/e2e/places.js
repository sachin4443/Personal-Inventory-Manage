'use strict';
/* Browser: Items → Places: add a place inside another; product form sets a place; product shows its path; the place
   filter lists it; "Make places from typed locations" preview → run. Phone and desktop width. */
const path = require('path');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'pe@example.com', 'Boss', 'Numis House');
  const fails = [];
  for (const w of [412, 1366]) {
    await srv.db.q('UPDATE items SET place_id = NULL; DELETE FROM place_runs; DELETE FROM places; DELETE FROM items');
    await owner.post('/api/items', { name: 'Typed one', location: 'Box 9, Tray 2', openingStock: 1 });
    const ctx = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: w < 800, hasTouch: w < 800 });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    try {
      await pg.goto(`${srv.base}/items`, { waitUntil: 'networkidle' });
      await pg.getByRole('button', { name: 'Import / photos' }).click();
      await pg.getByRole('button', { name: /^Places/ }).click();
      await pg.waitForURL(/\/items\/places$/);
      await pg.getByRole('button', { name: 'New place' }).click();
      await pg.getByLabel('Name').fill('Vault A'); await pg.getByRole('button', { name: 'Save' }).click();
      await pg.getByText('Vault A', { exact: true }).waitFor();
      await pg.getByRole('button', { name: 'New place' }).click();
      await pg.getByLabel('Name').fill('Album 3');
      await pg.getByLabel('Inside').selectOption({ label: 'Vault A' });
      await pg.getByRole('button', { name: 'Save' }).click();
      await pg.getByText('Album 3', { exact: true }).waitFor();
      // typed locations → places
      await pg.getByRole('button', { name: 'Make places from typed locations' }).click();
      await pg.getByText('Box 9 › Tray 2').waitFor();
      await pg.getByRole('button', { name: /Make 2 place\(s\), give 1 product/ }).click();
      await pg.getByText('Undo').waitFor();
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `places-fromtext-${w}.png`) });
      await pg.keyboard.press('Escape');
      // product form: choose the place
      await pg.goto(`${srv.base}/items/new`, { waitUntil: 'networkidle' });
      await pg.getByLabel('Item name').fill('India 1 Rupee 1966');
      await pg.getByLabel('Place', { exact: true }).selectOption({ label: 'Vault A › Album 3' });
      await pg.getByLabel('Acquired from (private)').fill('Auction lot 44');
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `places-form-${w}.png`), fullPage: true });
      await pg.getByRole('button', { name: /^Save/ }).first().click();
      await pg.waitForURL(/\/items\/\d+$/);
      await pg.getByText(/Vault A › Album 3/).first().waitFor();
      await pg.getByText(/From Auction lot 44/).waitFor();
      // filter by the top place finds it (it is inside)
      const vault = await srv.db.one(`SELECT id FROM places WHERE name = 'Vault A'`);
      await pg.goto(`${srv.base}/items?place=${vault.id}`, { waitUntil: 'networkidle' });
      await pg.getByText('Place: Vault A').waitFor();
      await pg.getByText(/^1 item\(s\)/).waitFor();
      const html = await pg.content();
      if (!html.includes('India 1 Rupee 1966') || html.includes('Typed one')) fails.push(`${w}: place filter shows the wrong products`);
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `places-list-${w}.png`) });
    } catch (e) { fails.push(`${w}: ${e.message.split('\n')[0]}`); if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `places-fail-${w}.png`) }); }
    if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'places e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
