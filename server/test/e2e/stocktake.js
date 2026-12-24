'use strict';
/* Browser: Items → ⋯ → Stock-take → New → scan (typed like a USB scanner: text + Enter) → Finish → resolve as owner;
   a scanner can scan but not resolve. Phone and desktop. */
const path = require('path');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'ste@example.com', 'Boss', 'Numis House');
  await owner.post('/api/team/invite', { email: 'scan@example.com', role: 'scanner' });
  const scanner = new Client2(srv.base); await register(srv, scanner, 'scan@example.com', 'Sunil', '');
  const fails = [];
  for (const w of [412, 1366]) {
    const mobile = w < 800;
    const place = (await owner.post('/api/items/places', { name: `Album ${w}`, kind: 'album' })).data.id;
    const other = (await owner.post('/api/items/places', { name: `Box ${w}`, kind: 'box' })).data.id;
    const mk = async (name, pid, extra = {}) => (await owner.post('/api/items', { name, salePrice: 100, openingStock: 1, placeId: pid, ...extra })).data;
    const a = await mk('Note A', place); const bb = await mk('Note B', place); const c = await mk('Note C', place);
    const q = await mk('Coin lot', place, { quantityItem: true, openingStock: 10 });
    const stray = await mk('Stray note', other);
    const tok = async (id) => (await srv.db.one('SELECT qr_token FROM items WHERE id = $1', [id])).qr_token;
    const ctxFor = async (cl) => { const ctx = await b.newContext({ viewport: { width: w, height: 900 }, isMobile: mobile, hasTouch: mobile }); await ctx.addCookies([{ name: 'sh_session', value: cl.cookie.split('=')[1], url: srv.base }]); return ctx; };
    // scanner runs it
    const sc = await ctxFor(scanner); const pg = await sc.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    let stId;
    try {
      await pg.goto(`${srv.base}/items`, { waitUntil: 'networkidle' });
      await pg.getByRole('button', { name: 'Import / photos' }).click();
      await pg.getByRole('button', { name: /^Stock-take/ }).click();
      await pg.waitForURL(/\/items\/stocktake$/);
      await pg.getByRole('button', { name: 'New stock-take' }).click();
      await pg.getByLabel('Place to check').selectOption({ label: `Album ${w}` });
      await pg.getByRole('button', { name: 'Start scanning' }).click();
      await pg.waitForURL(/\/items\/stocktake\/\d+$/);
      stId = pg.url().split('/').pop();
      const box = pg.getByLabel('Scan a label or type a product ID');
      if (!(await box.evaluate((el) => el === document.activeElement))) fails.push(`${w}: scan box not focused`);
      // like a USB scanner: types fast, then Enter, without clicking
      await pg.keyboard.type(`${srv.base}/q/${await tok(a.id)}`, { delay: 2 }); await pg.keyboard.press('Enter');
      await pg.getByRole('status').filter({ hasText: 'Note A' }).waitFor();
      await pg.keyboard.type(await tok(a.id)); await pg.keyboard.press('Enter');
      await pg.getByRole('status').filter({ hasText: 'already scanned' }).waitFor();
      await pg.keyboard.type(bb.code); await pg.keyboard.press('Enter');
      await pg.getByRole('status').filter({ hasText: 'Note B' }).waitFor();
      await pg.keyboard.type(stray.code); await pg.keyboard.press('Enter');
      await pg.getByRole('status').filter({ hasText: `recorded in Box ${w}` }).waitFor();
      await pg.keyboard.type(q.code); await pg.keyboard.press('Enter');
      await pg.getByLabel('Pieces counted').fill('8');
      await pg.getByRole('button', { name: 'Save count' }).click();
      await pg.getByRole('status').filter({ hasText: '8 counted' }).waitFor();
      await pg.getByText('Not scanned yet (1)').waitFor();
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `st-scan-${w}.png`), fullPage: true });
      await pg.getByRole('button', { name: 'Finish' }).click();
      await pg.getByRole('dialog').getByRole('button', { name: 'Finish' }).click();
      await pg.getByText('Missing (1)').waitFor();
      if (await pg.getByRole('button', { name: 'Decide' }).count()) fails.push(`${w}: scanner can decide lines`);
      await pg.getByText('The owner or a manager decides each line.').waitFor();
    } catch (e) { fails.push(`${w} scanner: ${e.message.split('\n')[0]}`); if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `st-fail-${w}.png`), fullPage: true }); }
    if (errs.length) fails.push(`${w}: ${errs.join(' | ')}`);
    await sc.close();
    // owner resolves
    const oc = await ctxFor(owner); const op = await oc.newPage(); op.on('pageerror', (e) => fails.push(`${w} owner: ${e.message}`));
    try {
      await op.goto(`${srv.base}/items/stocktake/${stId}`, { waitUntil: 'networkidle' });
      for (const want of ['Missing (1)', 'Wrong count (1)', 'Not expected here (1)']) await op.getByText(want).waitFor();
      if (SHOTS) await op.screenshot({ path: path.join(SHOTS, `st-report-${w}.png`), fullPage: true });
      // missing: Note C
      await op.locator('.st-line', { hasText: 'Note C' }).getByRole('button', { name: 'Decide' }).click();
      await op.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
      await op.locator('.st-line', { hasText: 'Note C' }).getByText('Mark missing').waitFor();
      await op.locator('.st-line', { hasText: 'Coin lot' }).getByRole('button', { name: 'Decide' }).click();
      await op.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
      await op.locator('.st-line', { hasText: 'Coin lot' }).getByText('Correct the stock').waitFor();
      await op.locator('.st-line', { hasText: 'Stray note' }).getByRole('button', { name: 'Decide' }).click();
      await op.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
      await op.getByText('All lines resolved.').waitFor();
      const r = await srv.db.one('SELECT (SELECT stock FROM items WHERE id = $1) AS c, (SELECT stock FROM items WHERE id = $2) AS q, (SELECT place_id FROM items WHERE id = $3) AS p', [c.id, q.id, stray.id]);
      if (Number(r.c) !== 0 || Number(r.q) !== 8 || Number(r.p) !== place) fails.push(`${w}: after resolve ${JSON.stringify(r)}`);
      await op.goto(`${srv.base}/items/stocktake`, { waitUntil: 'networkidle' });
      await op.getByText('Closed', { exact: false }).first().waitFor();
    } catch (e) { fails.push(`${w} owner: ${e.message.split('\n')[0]}`); if (SHOTS) await op.screenshot({ path: path.join(SHOTS, `st-fail-o-${w}.png`), fullPage: true }); }
    await oc.close();
  }
  // inside the Android app (3.4.0): the camera buttons hand over to native scanning
  {
    const it = (await owner.post('/api/items', { name: 'App scan note', salePrice: 100, openingStock: 1 })).data;
    const tk = (await srv.db.one('SELECT qr_token FROM items WHERE id = $1', [it.id])).qr_token;
    const ctx = await b.newContext({ viewport: { width: 412, height: 900 }, isMobile: true, hasTouch: true });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    await ctx.addInitScript(([base, tok]) => {
      window.__qrCalls = [];
      window.SHNative = { isApp: true, theme() {}, reminders() {}, qr(o) { window.__qrCalls.push(o); return Promise.resolve(o.mode === 'find' ? { text: base + '/q/' + tok } : { scanned: 2, waiting: 1, conflicts: 0 }); } };
    }, [srv.base, tk]);
    const pg = await ctx.newPage(); pg.on('pageerror', (e) => fails.push('app: ' + e.message));
    try {
      await pg.goto(`${srv.base}/items`, { waitUntil: 'networkidle' });
      await pg.getByRole('button', { name: 'Scan a label' }).click();
      await pg.waitForURL(new RegExp(`/items/${it.id}$`));
      const st = (await owner.post('/api/items/stocktakes', {})).data;
      await pg.goto(`${srv.base}/items/stocktake/${st.id}`, { waitUntil: 'networkidle' });
      await pg.getByRole('button', { name: 'Scan with the phone camera' }).click();
      await pg.getByText('2 scanned with the camera · 1 waiting to send (no signal)').waitFor();
      const calls = await pg.evaluate(() => window.__qrCalls);
      if (calls.length !== 1 || calls[0].mode !== 'stocktake' || calls[0].st !== Number(st.id)) fails.push('app: stocktake call ' + JSON.stringify(calls));
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, 'st-app-412.png'), fullPage: true });
    } catch (e) { fails.push(`app: ${e.message.split('\n')[0]}`); if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, 'st-fail-app.png'), fullPage: true }); }
    await ctx.close();
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'stocktake e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
