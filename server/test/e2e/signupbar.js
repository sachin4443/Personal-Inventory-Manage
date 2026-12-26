/* Browser test: the home page shows a "Sign up" bar to signed-out visitors (Android app and phone/desktop web, all
   three looks), it opens the create-account form straight away with generic placeholders (no sample name or email),
   and it is gone once signed in. Test database only.  Run: DB_PASSWORD=... node test/e2e/signupbar.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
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
        const bar = page.locator('.signup-bar');
        await bar.waitFor({ timeout: 15000 });
        const info = await bar.evaluate((el) => {
          const r = el.getBoundingClientRect(); const b = el.querySelector('.signup-go').getBoundingClientRect();
          return { top: r.top, w: r.width, right: r.right, btnH: b.height, btnRight: b.right, vw: innerWidth, text: el.textContent };
        });
        check(info.top < h, `${w} ${look}: sign-up bar is below the first screen (top ${info.top})`);
        check(info.right <= info.vw + 1 && info.btnRight <= info.vw + 1, `${w} ${look}: bar overflows`);
        check(info.btnH >= 44, `${w} ${look}: button ${info.btnH}px high`);
        check(/Sign up/.test(info.text), `${w} ${look}: no Sign up text`);
        await page.screenshot({ path: `${OUT}/signupbar-${look}-${w}${app ? '-app' : ''}.png` });
        if (look === 'pearl') {
          await bar.locator('.signup-go').click();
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
    // signed in: no bar
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    const r = await owner.get('/api/auth/me').catch(() => null);
    const cookie = owner.cookie || (owner.jar && owner.jar.header && owner.jar.header());
    if (cookie) {
      const [name, ...v] = String(cookie).split(';')[0].split('=');
      await ctx.addCookies([{ name, value: v.join('='), url: srv.base }]);
      const page = await ctx.newPage();
      await page.goto(srv.base + '/shop');
      await page.waitForTimeout(2500);
      check(await page.locator('.signup-bar').count() === 0, 'signed-in user still sees the sign-up bar');
    } else void r;
    await ctx.close();
  } finally {
    await browser.close();
    await srv.stop();
  }
  if (errors.length) { console.error('FAIL signupbar:\n' + errors.join('\n')); process.exit(1); }
  console.log('ok signupbar');
})().catch((e) => { console.error(e); process.exit(1); });
