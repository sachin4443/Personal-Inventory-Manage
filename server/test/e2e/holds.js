'use strict';
/* Browser: a piece held for a shop order shows "Reserved" in the shop and can't be added to the cart; the staff product
   page says "Held for order …"; the sale bill picker marks it "Held"; the order page lists its held pieces;
   Business settings has the hold days. Phone and desktop. */
const path = require('path');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'he@example.com', 'Boss', 'Numis House');
  await owner.put('/api/business', { name: 'Numis House', shopSlug: 'numis-house' });
  const buyer = new Client2(srv.base);
  await buyer.post('/api/auth/customer/register', { email: 'hb@example.com', name: 'Asha', phone: '9876500031' });
  const fails = [];
  for (const w of [412, 1366]) {
    const it = (await owner.post('/api/items', { name: `Held note ${w}`, salePrice: 500, openingStock: 1, inShop: true })).data;
    const o = await buyer.post('/api/shop/numis-house/orders', { lines: [{ itemId: it.id, qty: 1 }], name: 'Asha', phone: '9876500031', address: 'MI Road, Jaipur' });
    if (!o.ok) { fails.push(`${w}: order failed ${JSON.stringify(o.error)}`); continue; }
    const mobile = w < 800;
    // a visitor in the shop
    const vctx = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: mobile, hasTouch: mobile });
    const vp = await vctx.newPage(); const errs = []; vp.on('pageerror', (e) => errs.push('shop: ' + e.message));
    try {
      await vp.goto(`${srv.base}/shop/numis-house/p/${it.id}`, { waitUntil: 'networkidle' });
      await vp.getByText('Reserved – on hold for another order').first().waitFor();
      if (await vp.getByRole('button', { name: /Add to cart/ }).count()) fails.push(`${w}: reserved piece has Add to cart`);
      if ((await vp.content()).includes(o.data.number)) fails.push(`${w}: the shop shows the order number`);
      if (SHOTS) await vp.screenshot({ path: path.join(SHOTS, `holds-shop-${w}.png`) });
    } catch (e) { fails.push(`${w} shop: ${e.message.split('\n')[0]}`); if (SHOTS) await vp.screenshot({ path: path.join(SHOTS, `holds-fail-shop-${w}.png`) }); }
    await vctx.close();
    // staff
    const ctx = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: mobile, hasTouch: mobile });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); pg.on('pageerror', (e) => errs.push(e.message));
    try {
      await pg.goto(`${srv.base}/items/${it.id}`, { waitUntil: 'networkidle' });
      const box = pg.getByRole('button', { name: new RegExp(`Held for order ${o.data.number}`) });
      await box.waitFor();
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `holds-item-${w}.png`) });
      await box.click();
      await pg.waitForURL(new RegExp(`/orders/${o.data.id}$`));
      await pg.getByText('Held for this order').waitFor();
      await pg.getByText(/until /).first().waitFor();
      await pg.getByRole('button', { name: 'Give more time' }).waitFor();
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `holds-order-${w}.png`), fullPage: true });
      await pg.goto(`${srv.base}/bills/new?type=sale`, { waitUntil: 'networkidle' });
      await pg.getByRole('button', { name: 'Add item' }).click();
      await pg.getByPlaceholder('Search items').fill(`Held note ${w}`);
      const row = pg.getByRole('button', { name: new RegExp(`Held note ${w}`) });
      await row.waitFor();
      if (!(await row.isDisabled())) fails.push(`${w}: held piece can be picked for a bill`);
      if (!(await row.textContent()).includes(`Held for order ${o.data.number}`)) fails.push(`${w}: picker does not say which order holds it`);
      await pg.goto(`${srv.base}/settings/business`, { waitUntil: 'networkidle' });
      await pg.getByLabel(/Hold a single piece for a new order/).waitFor();
    } catch (e) { fails.push(`${w}: ${e.message.split('\n')[0]}`); if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `holds-fail-${w}.png`) }); }
    if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'holds e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
