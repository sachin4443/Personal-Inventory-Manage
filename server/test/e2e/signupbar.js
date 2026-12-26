/* Browser test: the header (top right) carries the account controls on every screen, in all three looks —
   signed out: Login + Sign up icons; signed in: Account + Logout (Logout asks first, then signs out).
   Sign up appears once per screen (no second copy in the banner or the bottom menu). It opens the create-account form straight away with generic placeholders (no sample name or email),
   and it is gone once signed in. Test database only.  Run: DB_PASSWORD=... node test/e2e/signupbar.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register, lastCode } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();

(async () => {
  const srv = await startServer();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Shop Owner', 'Test Coins');
  const cat = async (n) => (await owner.post('/api/categories', { name: n })).data.id;
  const notes = await cat('Banknotes'); const coins = await cat('Coins');
  for (const [name, c, y, p] of [['India 10 Rupees Gandhi Centenary', notes, '1969', 900], ['British India One Rupee', coins, '1940', 650], ['India 1943 One Anna', coins, '1943', 300], ['500 Rupees New Series', notes, '2017', 700], ['George VI Half Rupee', coins, '1946', 420], ['Estonia 5 Krooni', notes, '1994', 250]])
    await owner.post('/api/items', { name, categoryId: c, yearSeries: y, salePrice: p, openingStock: 2, published: true });
  const browser = await chromium.launch();
  const errors = [];
  const check = (ok, msg) => { if (!ok) errors.push(msg); };
  try {
    for (const [w, h, app] of [[412, 900, true], [360, 780, false], [1366, 900, false]]) {
      for (const look of ['pearl', 'green', 'black']) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h } });
        await ctx.addInitScript(([l, a]) => { localStorage.setItem('sh_look', l); if (a) window.SHNative = { isApp: true }; }, [look, app]);
        const page = await ctx.newPage();
        await page.goto(srv.base + '/');
        const bar = page.locator('.hd-acct a[href="/login?signup=1"]');
        await bar.waitFor({ timeout: 15000 });
        const info = await bar.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, right: r.right, h: r.height, w: r.width, vw: innerWidth, text: el.textContent };
        });
        check(info.top >= 0 && info.bottom <= 140, `${w} ${look}: Sign up is not at the top (top ${info.top})`);
        check(info.right <= info.vw + 1, `${w} ${look}: Sign up overflows`);
        check(info.h >= 44 && info.w >= 44, `${w} ${look}: Sign up is ${info.w}x${info.h}px`);
        check(/Sign up/.test(info.text), `${w} ${look}: no Sign up text`);
        check(await page.locator('.hd-acct a[href="/login"]').isVisible(), `${w} ${look}: no Login at the top`);
        const ups = await page.locator('a[href="/login?signup=1"]').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0).length);
        check(ups === 1, `${w} ${look}: ${ups} visible Sign up links (want 1)`);
        // the 369 NUMIS name is not squeezed by the icons
        const nameOk = await page.evaluate(() => { const b = document.querySelector('.store-brand'); const a = document.querySelector('.hd-acct'); return !b || !a || b.getBoundingClientRect().right <= a.getBoundingClientRect().left + 1; });
        check(nameOk, `${w} ${look}: header icons overlap the brand name`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        check(!overflow, `${w} ${look}: page scrolls sideways`);
        await page.screenshot({ path: `${OUT}/signupbar-${look}-${w}${app ? '-app' : ''}.png` });
        if (look === 'pearl') {
          await bar.click();
          await page.waitForSelector('#ax-name', { timeout: 15000 });
          const ph = await page.evaluate(() => ['ax-name', 'ax-email', 'ax-phone'].map((id) => document.getElementById(id)?.placeholder));
          check(ph[0] === 'Enter your name', `${w}: name placeholder "${ph[0]}"`);
          check(ph[1] === 'Enter your email (e.g. you@example.com)', `${w}: email placeholder "${ph[1]}"`);
          check(ph[2] === 'Enter your mobile number', `${w}: phone placeholder "${ph[2]}"`);
          const labels = await page.evaluate(() => ['ax-name', 'ax-email', 'ax-phone'].every((id) => document.querySelector(`label[for="${id}"]`)));
          check(labels, `${w}: a sign-up field has no label`);
          await page.screenshot({ path: `${OUT}/signupbar-form-${w}${app ? '-app' : ''}.png` });
        }
        await ctx.close();
      }
    }
    // signed in (a customer): Account + Logout at the top; Logout asks, then signs out
    const signedIn = async (email) => {
      const c = new Client2(srv.base);
      let r = await c.post('/api/auth/customer/register', { name: 'Test Buyer', email, phone: '9000000000', terms: true, consent: true });
      if (r.ok && !c.cookie) r = await c.post('/api/auth/otp/verify', { email, purpose: 'register', code: lastCode(srv.mailer, email) });
      check(!!c.cookie, 'could not make a signed-in customer ' + email);
      return c;
    };
    for (const [w, app] of [[412, true], [1366, false]]) {
      const cust = await signedIn(`buyer${w}@example.com`);
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
      await ctx.addInitScript((a) => { if (a) window.SHNative = { isApp: true }; }, app);
      const [k, ...v] = String(cust.cookie).split(';')[0].split('=');
      await ctx.addCookies([{ name: k, value: v.join('='), url: srv.base }]);
      const page = await ctx.newPage();
      await page.goto(srv.base + '/');
      await page.waitForSelector('.hd-acct button', { timeout: 15000 }).catch(() => {});
      const t = await page.locator('.hd-acct').textContent();
      check(/Account/.test(t) && /Logout/.test(t), `${w} signed in: header shows "${t}"`);
      check(await page.locator('a[href="/login?signup=1"]').count() === 0, `${w} signed in: Sign up still shown`);
      if (!/Logout/.test(t)) { await ctx.close(); continue; }
      await page.locator('.hd-acct button', { hasText: 'Logout' }).click();
      await page.getByRole('button', { name: 'Sign out' }).last().click();
      await page.waitForSelector('.hd-acct a[href="/login"]', { timeout: 15000 }).catch(() => check(false, `${w}: still signed in after Logout`));
      await ctx.close();
    }
  } finally {
    await browser.close();
    await srv.stop();
  }
  if (errors.length) { console.error('FAIL signupbar:\n' + errors.join('\n')); process.exit(1); }
  console.log('ok signupbar');
})().catch((e) => { console.error(e); process.exit(1); });
