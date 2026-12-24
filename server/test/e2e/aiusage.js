'use strict';
/* Admin → AI usage page: opens from the Admin cards, shows budget, saves prices; phone + desktop, no console errors. */
const path = require('path');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const a = new Client2(srv.base); await register(srv, a, 'x@example.com', 'X', 'Sita Coins');
  await srv.db.q(`INSERT INTO ai_usage(feature, provider, model, tokens_in, tokens_out, cost_inr) VALUES ('listing','gemini','gemini-2.5-flash',1200,300,0.25),('desc_check','gemini','gemini-2.5-flash',900,200,NULL)`);
  await srv.db.q(`INSERT INTO ai_usage(feature, provider, model, ok, error) VALUES ('caption','openai','gpt-5-mini',false,'429 quota')`);
  const fails = [];
  for (const [w, look] of [[412, 'glass'], [1366, 'royalgreen'], [360, 'royalblack']]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 860 }, isMobile: w < 800, hasTouch: w < 800 });
    await ctx.addCookies([{ name: 'sh_session', value: a.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message)); pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await pg.goto(srv.base + '/admin', { waitUntil: 'networkidle' });
    await pg.evaluate((l) => localStorage.setItem('sh_look', l), look).catch(() => {});
    await pg.getByText('AI usage', { exact: true }).first().click();
    await pg.waitForURL(/\/admin\/ai-usage$/);
    await pg.getByText('of ₹3,000 budget').waitFor();
    for (const t of ['Smart listing (photo)', 'Description check', '429 quota', 'no price']) if (!(await pg.getByText(t, { exact: false }).count())) fails.push(`${w}: missing "${t}"`);
    const over = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 1) fails.push(`${w}: page wider than screen by ${over}px`);
    if (w === 412) {
      await pg.getByPlaceholder('₹ per 1M tokens').first().fill('85');
      await pg.getByRole('button', { name: 'Save' }).click();
      await pg.getByText('Saved').waitFor();
      const s = (await a.get('/api/admin/ai-usage')).data.budget.rates.gemini;
      if (!s || s.in !== 85) fails.push('price not saved: ' + JSON.stringify(s));
    }
    if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `aiusage-${w}.png`), fullPage: true });
    if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'aiusage e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
