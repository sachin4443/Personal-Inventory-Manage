/* Browser test: sign-in, create-account and the PIN screen (after logout) fit on one screen with no scrolling — desktop,
   laptop and phones (app) — and no button or link text is cut or wrapped. Test database only.
   Run: DB_PASSWORD=... node test/e2e/loginfit.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();
(async () => {
  const bad = [];
  const srv = await startServer();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Shop Owner', 'Test Coins');
  const browser = await chromium.launch();
  const views = [['desk', 1366, 768, false], ['lap', 1280, 720, false], ['app', 412, 800, true], ['small', 360, 720, true]];
  for (const [vn, w, h, app] of views.concat([['p390', 390, 844, true], ['p375', 375, 667, true]])) {
    for (const scr of ['login', 'signup', 'pin']) {
      const look = ['pearl', 'green', 'black'][(vn.length + scr.length) % 3];
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      await ctx.addInitScript(([a, pin, look]) => { localStorage.setItem('sh_look', look); if (a) window.SHNative = { isApp: true };
        if (pin) { localStorage.setItem('sh_last_email', 'sachin@example.com'); localStorage.setItem('sh_last_name', 'Sachin Sharma'); localStorage.setItem('sh_last_pin', '1'); } }, [app, scr === 'pin', look]);
      const page = await ctx.newPage();
      if (scr === 'pin') await page.route('**/api/auth/pin/available', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, data: { pin: true } }) }));
      await page.goto(srv.base + (scr === 'signup' ? '/login?signup=1' : '/login'));
      await page.waitForSelector('.ax-card', { timeout: 15000 }); await page.waitForTimeout(700);
      const m = await page.evaluate(() => ({ sh: document.documentElement.scrollHeight, ih: innerHeight, cardH: Math.round(document.querySelector('.ax-card').getBoundingClientRect().height) }));
      const cut = await page.evaluate(() => [...document.querySelectorAll('.ax-chip span, .ax-foot-line > *')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().height > 48).map((e) => e.textContent));
      if (m.sh > m.ih + 1) bad.push(`${vn} ${scr}: scrolls ${m.sh - m.ih}px`);
      if (cut.length) bad.push(`${vn} ${scr}: text cut or wrapped: ${cut.join(' | ')}`);
      await page.screenshot({ path: `${OUT}/loginfit-${vn}-${scr}.png`, fullPage: true });
      await ctx.close();
    }
  }
  await browser.close(); await srv.stop();
  if (bad.length) { console.error('FAIL loginfit:\n' + bad.join('\n')); process.exit(1); }
  console.log('ok loginfit (login, sign-up, PIN screen × 6 screen sizes)');
})().catch((e) => { console.error(e); process.exit(1); });
