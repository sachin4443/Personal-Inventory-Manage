'use strict';
/* Browser: Items → ⋯ → Print QR labels and the product page "QR label" make a PDF; a scanned label address (/q/…)
   opens the product page for the owner, the shop page for a visitor (published), "not available" otherwise. */
const path = require('path');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'le@example.com', 'Boss', 'Numis House');
  await owner.put('/api/business', { name: 'Numis House', shopSlug: 'numis-house' });
  const pub = (await owner.post('/api/items', { name: 'Shop label note', salePrice: 500, openingStock: 1 })).data;
  const priv = (await owner.post('/api/items', { name: 'Private label note', salePrice: 500, openingStock: 1, inShop: false })).data;
  const tok = async (id) => (await srv.db.one('SELECT qr_token FROM items WHERE id = $1', [id])).qr_token;
  const fails = [];
  for (const w of [412, 1366]) {
    const mobile = w < 800;
    const ctx = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: mobile, hasTouch: mobile });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    try {
      await pg.goto(`${srv.base}/items`, { waitUntil: 'networkidle' });
      await pg.getByRole('button', { name: 'Import / photos' }).click();
      await pg.getByRole('button', { name: /Print QR labels/ }).click();
      await pg.getByText('Print QR labels').first().waitFor();
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `labels-sheet-${w}.png`) });
      const resp = pg.waitForResponse((r) => r.url().endsWith('/api/items/labels'));
      await pg.getByRole('button', { name: 'Make labels' }).click();
      const r = await resp;
      if (r.status() !== 200 || !(r.headers()['content-type'] || '').includes('pdf')) fails.push(`${w}: labels PDF ${r.status()}`);
      await pg.getByRole('button', { name: 'Download' }).waitFor();
      // one product
      await pg.goto(`${srv.base}/items/${priv.id}`, { waitUntil: 'networkidle' });
      await pg.getByRole('button', { name: 'QR label' }).click();
      await pg.getByRole('button', { name: 'Make labels' }).click();
      await pg.getByRole('button', { name: 'Download' }).waitFor();
      // scanned as the owner → product page
      await pg.goto(`${srv.base}/q/${await tok(priv.id)}`);
      await pg.waitForURL(new RegExp(`/items/${priv.id}$`));
    } catch (e) { fails.push(`${w}: ${e.message.split('\n')[0]}`); if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `labels-fail-${w}.png`) }); }
    await ctx.close();
    // a visitor
    const v = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: mobile, hasTouch: mobile });
    const vp = await v.newPage(); vp.on('pageerror', (e) => errs.push('visitor: ' + e.message));
    try {
      await vp.goto(`${srv.base}/q/${await tok(pub.id)}`);
      await vp.waitForURL(new RegExp(`/shop/numis-house/p/${pub.id}$`));
      await vp.getByText('Shop label note').first().waitFor();
      await vp.goto(`${srv.base}/q/${await tok(priv.id)}`);
      await vp.getByText('This product is not available').waitFor();
      if ((await vp.content()).includes('Private label note')) fails.push(`${w}: private product name shown to a visitor`);
      if (SHOTS) await vp.screenshot({ path: path.join(SHOTS, `labels-notavail-${w}.png`) });
    } catch (e) { fails.push(`${w} visitor: ${e.message.split('\n')[0]}`); if (SHOTS) await vp.screenshot({ path: path.join(SHOTS, `labels-fail-v-${w}.png`) }); }
    if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
    await v.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'labels e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
