/* Browser test: the 369 Numis price guides (/library). Signed out → sign in; signed in → the two books, search across
   both, open a result, next / previous (buttons, arrow keys), page jump, contents, zoom; the link in the account menu;
   and the chat answering a price question with a link that opens the right page. Phone (app) and desktop, all looks.
   Run: DB_PASSWORD=... node test/e2e/priceguides.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();
const ok = (c, m) => { if (!c) throw new Error(m); };
(async () => {
  const srv = await startServer();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Shop Owner', 'Test Coins');
  await owner.put('/api/business', { name: 'Test Coins', shopSlug: 'test-coins', shopEnabled: true });
  const browser = await chromium.launch();
  const views = [['phone', 412, 860, true, 'green'], ['desk', 1366, 900, false, 'pearl'], ['small', 360, 740, true, 'black']];
  let n = 0;
  for (const [vn, w, h, app, look] of views) {
    const cust = new Client2(srv.base);
    const r = await cust.post('/api/auth/customer/register', { email: `reader${n++}@example.com`, name: 'Kiran', phone: '98765000' + (80 + n), terms: true, consent: true });
    ok(r.ok, JSON.stringify(r));
    // signed out: the sign-in screen
    const anon = await browser.newContext({ viewport: { width: w, height: h } });
    const ap = await anon.newPage();
    await ap.goto(srv.base + '/library');
    await ap.waitForSelector('.ax-card', { timeout: 15000 });
    await anon.close();
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    await ctx.addCookies([{ name: 'sh_session', value: cust.cookie.split('=')[1].split(';')[0], url: srv.base }]);
    await ctx.addInitScript(([a, l]) => { localStorage.setItem('sh_look', l); if (a) window.SHNative = { isApp: true }; }, [app, look]);
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(srv.base + '/library');
    await page.waitForSelector('.lib-book img', { timeout: 15000 });
    await page.waitForFunction(() => [...document.querySelectorAll('.lib-book img')].every((i) => i.complete && i.naturalWidth > 0));
    ok((await page.locator('.lib-book').count()) === 2, 'two books');
    ok(/British India Coins/.test(await page.textContent('.lib-books')) && /Republic India Coins/.test(await page.textContent('.lib-books')), 'book titles');
    await page.screenshot({ path: `${OUT}/guides-${vn}-home.png` });
    // search across both books → open the result
    await page.fill('.lib-search input', 'george vi one rupee 1947');
    await page.waitForSelector('.lib-results button', { timeout: 10000 });
    await page.screenshot({ path: `${OUT}/guides-${vn}-search.png` });
    await page.locator('.lib-results button').filter({ hasText: 'Page 36' }).first().click();
    await page.waitForURL(/\/library\/british-india\?p=36/);
    await page.waitForSelector('.lib-sheet.ready', { timeout: 15000 });
    ok((await page.inputValue('.lib-jump input')) === '36', 'page 36');
    await page.screenshot({ path: `${OUT}/guides-${vn}-page.png` });
    // next, previous, arrow keys, jump
    await page.click('.lib-nav[aria-label="Next page"]'); await page.waitForURL(/p=37/);
    await page.click('.lib-nav[aria-label="Previous page"]'); await page.waitForURL(/p=36/);
    if (!app) { await page.keyboard.press('ArrowRight'); await page.waitForURL(/p=37/); }
    await page.fill('.lib-jump input', '4'); await page.press('.lib-jump input', 'Enter'); await page.waitForURL(/p=4\b/);
    // contents → a heading
    await page.click('.lib-tool:has-text("Contents")');
    await page.waitForSelector('.lib-contents button');
    await page.screenshot({ path: `${OUT}/guides-${vn}-contents.png` });
    await page.locator('.lib-contents button').filter({ hasText: 'GEORGE V - 1/12 ANNA' }).first().click();
    await page.waitForURL(/p=8\b/);
    // zoom
    await page.waitForSelector('.lib-sheet.ready');
    await page.click('.lib-tool:has-text("Zoom")');
    ok(await page.locator('.lib-view.zoom').count() === 1, 'zoomed');
    const sw = await page.evaluate(() => document.querySelector('.lib-sheet').getBoundingClientRect().width);
    ok(sw > Math.min(w, 860) * 1.3, 'zoom makes the page bigger: ' + sw);
    await page.click('.lib-tool:has-text("Fit")');
    // no horizontal scroll in fit mode; tap targets 44px
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, small: [...document.querySelectorAll('.lib-nav, .lib-tool, .lib-jump input')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 40; }).length }));
    ok(m.sw <= m.iw + 1, `${vn}: horizontal scroll ${m.sw} > ${m.iw}`);
    ok(!m.small, `${vn}: small tap targets`);
    // account menu link
    await page.goto(srv.base + '/account');
    await page.locator('a[href="/library"]:visible').first().waitFor({ timeout: 15000 });
    ok(errors.length === 0, 'page errors: ' + errors.join(' | '));
    await ctx.close();
    console.log(`${vn} ok`);
  }
  // the chat: a price question gets the guide's estimate and a link to the page
  {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 } });
    const cust = new Client2(srv.base);
    await cust.post('/api/auth/customer/register', { email: 'chatreader@example.com', name: 'Uma', phone: '9876500099', terms: true, consent: true });
    await ctx.addCookies([{ name: 'sh_session', value: cust.cookie.split('=')[1].split(';')[0], url: srv.base }]);
    await ctx.addInitScript(() => { localStorage.setItem('sh_look', 'green'); window.SHNative = { isApp: true }; });
    const page = await ctx.newPage();
    await page.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await page.click('.shop-chat-btn');
    await page.waitForSelector('.shop-chat-form input', { timeout: 15000 });
    await page.fill('.shop-chat-form input', 'What is the price of a George VI one rupee 1947?');
    await page.keyboard.press('Enter');
    await page.waitForSelector('text=/UNC ₹1,000/', { timeout: 15000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/guides-chat.png` });
    const link = page.locator('a[href="/library/british-india?p=36"]').first();
    await link.click();
    await page.waitForURL(/\/library\/british-india\?p=36/);
    await page.waitForSelector('.lib-sheet.ready', { timeout: 15000 });
    await ctx.close();
    console.log('chat ok');
  }
  await browser.close(); await srv.stop();
  console.log('ok priceguides');
})().catch((e) => { console.error(e); process.exit(1); });
