'use strict';
/* Customer profile & partner retention, in a real browser:
   - signed-out visitors get no "Recently viewed" / personal rails and nothing is kept on the device;
   - signed-in shoppers: recently viewed + "Great value" rails on the shop, account overview with grouped menu
     (Shopping / Account / Support), rails, complete-profile prompt and free-delivery progress;
   - a "Shop by category" icon filters and brings the first product of that category into view;
   - address book: PIN code fills city and state, default address; checkout offers saved addresses;
   - account deletion signs out and removes the login;
   - partner: plan ending soon → banner with Renew on My plan + slim reminder in the back office;
   - every account screen at 360 / 768 / 1366 px × Pearl / Green / Black × English / हिंदी / Hinglish: no page errors,
     no sideways scroll, menu rows ≥ 44 px, screenshots.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/retention.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register, lastCode } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();

async function picture(browser, hue, coin) {
  const p = await browser.newPage({ viewport: coin ? { width: 600, height: 600 } : { width: 900, height: 450 } });
  await p.setContent(`<body style="margin:0;background:#fff"><div style="margin:20px;height:${coin ? 560 : 410}px;${coin ? 'width:560px;border-radius:50%;' : ''}background:linear-gradient(135deg,hsl(${hue},45%,80%),hsl(${hue},40%,55%));display:grid;place-items:center;font:700 80px Georgia;color:hsl(${hue},40%,22%)">${coin ? '1 ₹' : 'RBI 10'}</div></body>`);
  const buf = await p.screenshot({ type: 'png' }); await p.close(); return buf;
}

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const ok = (c, m) => { if (!c) fails.push(m); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/admin/site', { homeLayout: 'list' }); // these checks use the long product list; the tile home page has its own test (e2e/tiles.js)
  await owner.put('/api/business', { name: '369numis', shopSlug: 'numis-main', shopEnabled: true, whatsapp: '919800000000', deliveryCharge: 100 });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass' });
  const cat = {};
  for (const c of ['British India Coin', 'India Notes', 'Foreign Notes']) cat[c] = (await owner.post('/api/categories', { name: c })).data.id;
  const rows = [
    ['1 Rupee 1940 King George VI', 'British India Coin', 1500, 0, true], ['Quarter Anna 1936', 'British India Coin', 450, 30, true],
    ['Half Rupee 1942', 'British India Coin', 900, 60, true], ['10 Rupees 1986 Fancy 786786', 'India Notes', 2100, 120, false],
    ['1 Rupee 1966 India', 'India Notes', 650, 150, false], ['2 Rupees 1977 India', 'India Notes', 300, 180, false],
    ['100 Yen Japan 1953', 'Foreign Notes', 1200, 210, false], ['1 Dollar USA 1957', 'Foreign Notes', 2600, 240, false]
  ];
  const ids = [];
  for (const [name, c, price, hue, coin] of rows) {
    const it = (await owner.post('/api/items', { name, salePrice: price, openingStock: 1, inShop: true, categoryId: cat[c], itemType: coin ? 'coin' : 'banknote' })).data;
    ids.push(it.id);
    const fd = new FormData(); fd.append('file', new Blob([await picture(browser, hue, coin)]), 'a.png'); fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id));
    await owner.post('/api/files', fd);
  }

  // ---- 1. signed out: no recently viewed, nothing on the device
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(`${srv.base}/shop/numis-main/p/${ids[0]}`, { waitUntil: 'networkidle' });
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' }); await pg.waitForTimeout(500);
    ok(!(await pg.getByRole('heading', { name: /Recently viewed/i }).count()), 'signed out: Recently viewed shown');
    ok(!(await pg.getByRole('heading', { name: /Recommended for you|Great value/i }).count()), 'signed out: personal rails shown');
    ok(await pg.evaluate(() => localStorage.getItem('sh_recent')) === null, 'signed out: history kept on the device');
    ok(!errs.length, 'signed out: page errors ' + errs.join(' | '));
    await ctx.close();
  }

  // ---- 2. a shopper signs in (account made through the API, cookie given to the browser)
  const buyer = new Client2(srv.base);
  await buyer.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan Lal', phone: '9876500000' });
  const cookie = [{ name: 'sh_session', value: buyer.cookie.split('=')[1], url: srv.base }];
  {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true });
    await ctx.addCookies(cookie);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    for (const id of [ids[3], ids[6]]) { await pg.goto(`${srv.base}/shop/numis-main/p/${id}`, { waitUntil: 'networkidle' }); await pg.waitForTimeout(300); }
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' }); await pg.waitForTimeout(700);
    const kept = (await srv.db.many(`SELECT item_id FROM recent_views rv JOIN users u ON u.id = rv.user_id WHERE u.email = 'buyer@example.com'`)).length;
    ok(kept === 2, `signed in: ${kept} views kept on the account`);
    await pg.locator('section[aria-label="Recently viewed"]').waitFor({ timeout: 4000 }).catch(() => {});
    const recent = pg.locator('section[aria-label="Recently viewed"] .rb-tile');
    ok(await recent.count() === 2, `signed in: recently viewed tiles = ${await recent.count()}`);
    ok(await pg.locator('section[aria-label="Great value"]').count() === 1, 'signed in: Great value rail missing');
    await pg.screenshot({ path: path.join(OUT, 'ret-home-signed-in-412.png'), fullPage: false });
    // category icon → filter + first product of that category in view
    await pg.evaluate(() => window.scrollTo(0, 0));
    const chip = pg.locator('.cat-ico', { hasText: 'Foreign Notes' }).first();
    await chip.click(); await pg.waitForTimeout(900);
    const first = await pg.evaluate(() => { const c = document.querySelector('#product-grid .p-card'); if (!c) return null; const r = c.getBoundingClientRect(); return { top: r.top, h: innerHeight, text: c.textContent }; });
    ok(first && first.top >= 0 && first.top < first.h * 0.6, `category: first product not in view ${JSON.stringify(first && { top: first.top, h: first.h })}`);
    ok(first && /Yen|Dollar/.test(first.text), 'category: first card is not a Foreign Notes product');
    await pg.screenshot({ path: path.join(OUT, 'ret-category-412.png') });
    // a piece in the cart → free-delivery progress (site default ₹5,000)
    await pg.goto(`${srv.base}/shop/numis-main/p/${ids[0]}`, { waitUntil: 'networkidle' });
    await pg.getByRole('button', { name: /Add to cart/i }).first().click(); await pg.waitForTimeout(400);
    await pg.goto(srv.base + '/cart', { waitUntil: 'networkidle' }); await pg.waitForTimeout(400);
    const fd = await pg.locator('.fd-bar').first().innerText().catch(() => '');
    ok(/₹3,500/.test(fd) && /free delivery/i.test(fd), `cart: free-delivery progress "${fd}"`);
    await pg.screenshot({ path: path.join(OUT, 'ret-cart-412.png') });
    ok(!errs.length, 'signed in shop: page errors ' + errs.join(' | '));
    await ctx.close();
  }

  // ---- 3. address book with PIN → city/state, then checkout offers saved addresses
  {
    const ctx = await browser.newContext({ viewport: { width: 768, height: 1000 } });
    await ctx.addCookies(cookie);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/account/addresses', { waitUntil: 'networkidle' });
    for (const [label, pin, line] of [['Home', '302001', '12 MI Road'], ['Office', '110001', '5 Connaught Place']]) {
      await pg.getByRole('button', { name: 'Add an address' }).click();
      await pg.locator('.sheet').getByRole('button', { name: label, exact: true }).click();
      await pg.locator('#addr-pin').fill(pin);
      await pg.waitForFunction(() => document.querySelector('#addr-city') && document.querySelector('#addr-city').value.trim().length > 0, null, { timeout: 5000 }).catch(() => {});
      const city = await pg.locator('#addr-city').inputValue(); const state = await pg.locator('#addr-state').inputValue();
      ok(city.length > 0 && state.length > 0, `PIN ${pin}: city/state not filled (${city} / ${state})`);
      await pg.locator('#addr-line').fill(line);
      await pg.getByRole('button', { name: 'Save address' }).click(); await pg.waitForTimeout(600);
    }
    ok(await pg.locator('.acct-addr').count() === 2, `addresses: ${await pg.locator('.acct-addr').count()} saved`);
    ok(await pg.locator('.acct-addr.def', { hasText: 'Home' }).count() === 1, 'addresses: Home is not the default');
    await pg.screenshot({ path: path.join(OUT, 'ret-addresses-768.png'), fullPage: true });
    await pg.goto(`${srv.base}/shop/numis-main/p/${ids[1]}`, { waitUntil: 'networkidle' });
    await pg.getByRole('button', { name: /Add to cart/i }).first().click(); await pg.waitForTimeout(300);
    await pg.goto(srv.base + '/shop/numis-main/cart', { waitUntil: 'networkidle' }); await pg.waitForTimeout(500);
    const chips = pg.getByRole('group', { name: 'Saved addresses' });
    ok(await chips.count() === 1, 'checkout: saved addresses not offered');
    if (await chips.count()) {
      await chips.getByRole('button', { name: /Office/ }).click(); await pg.waitForTimeout(200);
      ok(/Connaught/.test(await pg.locator('#addr-line').inputValue()), 'checkout: picking Office did not fill the address');
    }
    await pg.screenshot({ path: path.join(OUT, 'ret-checkout-768.png'), fullPage: true });
    ok(!errs.length, 'addresses: page errors ' + errs.join(' | '));
    await ctx.close();
  }

  // ---- 4. every account screen: 3 widths × 3 looks × 3 languages
  const screens = ['', 'orders', 'tracking', 'invoices', 'recent', 'profile', 'addresses', 'security', 'delete', 'sitemap'];
  let n = 0;
  for (const w of [360, 768, 1366]) {
    for (const look of ['pearl', 'green', 'black']) {
      for (const lang of ['en', 'hi', 'hl']) {
        const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, ...(w < 500 ? { isMobile: true, hasTouch: true } : {}) });
        await ctx.addCookies(cookie);
        await ctx.addInitScript(([lk, lg]) => { try { localStorage.setItem('sh_look', lk); localStorage.setItem('sh_lang', lg); } catch (e) { /* */ } }, [look, lang]);
        const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
        const list = lang === 'en' && look === 'pearl' ? screens : ['', 'addresses', 'delete'];
        for (const sc of list) {
          await pg.goto(`${srv.base}/account${sc ? '/' + sc : ''}`, { waitUntil: 'networkidle' }); await pg.waitForTimeout(250);
          const tag = `${w}-${look}-${lang}-${sc || 'overview'}`;
          const wide = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          ok(wide <= 1, `${tag}: wider than the screen by ${wide}px`);
          if (!sc) {
            const rowsVis = await pg.locator('.acct-menu .row:visible').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
            ok(rowsVis.length === 18, `${tag}: ${rowsVis.length} menu rows (17 incl. 3 collector, Give feedback + sign out)`);
            ok(rowsVis.every((h) => h >= 44), `${tag}: menu rows under 44px ${rowsVis.join(',')}`);
            if (lang === 'hi') ok(await pg.locator('.acct-group-t:visible', { hasText: 'खरीदारी' }).count() === 1, `${tag}: Hindi menu missing`);
          }
          if (w !== 768 || sc === '' || sc === 'addresses') await pg.screenshot({ path: path.join(OUT, `ret-acct-${tag}.png`), fullPage: sc === '' });
          n++;
        }
        ok(!errs.length, `${w}-${look}-${lang}: page errors ${errs.join(' | ')}`);
        await ctx.close();
      }
    }
  }

  // ---- 5. partner: plan ends in 3 days → banner + Renew; back-office reminder
  {
    const plan = (await owner.post('/api/admin/plans', { name: 'Fine', price: 199, days: 30, maxProducts: 25, sort: 1 })).data;
    const partner = new Client2(srv.base);
    await partner.post('/api/auth/otp/send', { email: 'dealer@example.com', purpose: 'register', name: 'Ravi', businessName: 'Ravi Coins', planId: plan.id, consent: true });
    await partner.post('/api/auth/otp/verify', { email: 'dealer@example.com', purpose: 'register', code: lastCode(srv.mailer, 'dealer@example.com') });
    const req = (await owner.get('/api/admin/partners?status=pending')).data[0];
    await owner.post(`/api/admin/partners/${req.id}/approve`, { planId: plan.id, paid: true });
    const biz = (await partner.get('/api/auth/me')).data.business;
    await srv.db.q(`UPDATE subscriptions SET ends_on = (now() AT TIME ZONE 'Asia/Kolkata')::date + 3 WHERE business_id = $1`, [biz.id]);
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 }, isMobile: true, hasTouch: true });
    await ctx.addCookies([{ name: 'sh_session', value: partner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/items', { waitUntil: 'networkidle' }); await pg.waitForTimeout(600);
    ok(await pg.locator('.plan-nudge', { hasText: '4 days left' }).count() === 1, 'partner: back-office reminder missing');
    await pg.screenshot({ path: path.join(OUT, 'ret-partner-nudge-412.png') });
    await pg.goto(srv.base + '/settings/plan', { waitUntil: 'networkidle' }); await pg.waitForTimeout(400);
    ok(await pg.locator('.plan-alert', { hasText: '4 days left' }).count() === 1, 'partner: My plan banner missing');
    ok(await pg.locator('.plan-hist').count() === 1, 'partner: plan history missing');
    await pg.locator('.plan-alert').getByRole('button', { name: /Renew/ }).click(); await pg.waitForTimeout(600);
    ok(await pg.locator('.plan-alert').getByRole('button', { name: /Asked/ }).count() === 1, 'partner: Renew did not send a request');
    await pg.screenshot({ path: path.join(OUT, 'ret-partner-plan-412.png'), fullPage: true });
    ok(!errs.length, 'partner: page errors ' + errs.join(' | '));
    await ctx.close();
  }

  // ---- 6. delete the account
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
    await ctx.addCookies(cookie);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/account/delete', { waitUntil: 'networkidle' });
    const btn = pg.getByRole('button', { name: 'Delete my account' });
    ok(await btn.isDisabled(), 'delete: button enabled before typing DELETE');
    await pg.getByLabel('Type DELETE to confirm').fill('DELETE');
    await btn.click();
    await pg.waitForURL((u) => !/\/account/.test(u.pathname), { timeout: 8000 }).catch(() => {});
    const me = await pg.evaluate(() => fetch('/api/auth/me').then(async (r) => (r.status === 401 ? null : ((await r.json()).data || {}).user || null)));
    ok(!me, `delete: still signed in (${JSON.stringify(me)})`);
    ok(!(await srv.db.one(`SELECT id FROM users WHERE email = 'buyer@example.com'`)), 'delete: login still in the database');
    ok(!errs.length, 'delete: page errors ' + errs.join(' | '));
    await ctx.close();
  }

  await browser.close(); await srv.stop();
  console.log(`checked ${n} account screens`);
  if (fails.length) { console.log('FAIL\n- ' + fails.join('\n- ')); process.exit(1); }
  console.log('retention e2e OK');
})().catch((e) => { console.error(e); process.exit(1); });
