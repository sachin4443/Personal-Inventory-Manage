/* Admin top bar: Home (opens the website at /store) on every page, Back on every page but the dashboard;
   the website's logo stays on the website and its Dashboard button returns to admin. Desktop and phone. */
const S = require('path').join(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.argv[2] || require('os').tmpdir(); const fails = []; const check = (c, m) => { if (!c) fails.push(m); };
(async () => {
  const srv = await startServer(); const browser = await chromium.launch();
  try {
    const owner = new Client2(srv.base);
    await register(srv, owner, 'aa@example.com', 'D', '369numis');
    await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
    await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
    await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass', homeShop: 'sita-coins', homeLayout: 'tiles' });
    for (let k = 0; k < 4; k++) await owner.post('/api/items', { name: `Note ${k}`, salePrice: 300 + k * 200, openingStock: 1, inShop: true });
    for (const [w, h, tag] of [[1366, 900, 'desk'], [390, 844, 'phone']]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700 });
      await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
      await ctx.addInitScript(() => { localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); window.SH_E2E_NO_NUDGE = true; });
      const pg = await ctx.newPage();
      await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
      check(await pg.locator('.topbar .tb-home').count() === 1, tag + ': Home on dashboard');
      check(await pg.locator('.topbar .tb-back').count() === 0, tag + ': no Back on dashboard');
      await pg.goto(srv.base + '/items', { waitUntil: 'networkidle' });
      check(await pg.locator('.topbar .tb-back').isVisible(), tag + ': Back on Items');
      const hb = await pg.locator('.topbar .tb-home').boundingBox(); check(hb && hb.height >= 44 && hb.width >= 44, tag + ': Home tap size ' + JSON.stringify(hb));
      await pg.screenshot({ path: `${OUT}/items-${tag}.png` });
      await pg.locator('.fab').click(); await pg.waitForURL(/\/items\/new/);
      await pg.locator('.topbar .tb-back').click(); await pg.waitForTimeout(500);
      check(new URL(pg.url()).pathname === '/items', tag + ': Back returns to Items, got ' + pg.url());
      // a page opened directly: Back goes to the dashboard
      const p2 = await ctx.newPage(); await p2.goto(srv.base + '/categories', { waitUntil: 'networkidle' });
      await p2.locator('.topbar .tb-back').click(); await p2.waitForTimeout(500);
      check(new URL(p2.url()).pathname === '/more', tag + ': Back without history goes to the parent page, got ' + p2.url()); await p2.close();
      await pg.locator('.topbar .tb-home').click(); await pg.waitForTimeout(1200);
      check(new URL(pg.url()).pathname === '/store', tag + ': Home opens /store, got ' + pg.url());
      check(await pg.locator('.store').count() > 0, tag + ': website shown');
      await pg.screenshot({ path: `${OUT}/store-${tag}.png` });
      await pg.locator('.store-brand').first().click(); await pg.waitForTimeout(500);
      check(new URL(pg.url()).pathname === '/store', tag + ': logo stays on the website');
      await pg.locator('.store-login, .hd-ic', { hasText: 'Dashboard' }).first().click(); await pg.waitForTimeout(800);
      check(new URL(pg.url()).pathname === '/' && await pg.locator('.topbar').count() > 0, tag + ': Dashboard button returns to admin');
      await ctx.close();
    }
  } catch (e) { fails.push('ERR ' + e.message.slice(0, 300)); }
  console.log(fails.length ? 'FAIL adminnav:\n - ' + fails.join('\n - ') : 'OK: admin Home + Back, website round trip on desktop and phone'); process.exitCode = fails.length ? 1 : 0;
  await browser.close(); await srv.stop();
})();
