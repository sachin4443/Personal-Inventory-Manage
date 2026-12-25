'use strict';
/* Browser: a scanner sees only Items (no Home dashboard, Bills, Khata); "Confirm it's you" opens by itself before a
   role change, and the change goes through after the email code. Phone and desktop. */
const path = require('path');
const S = path.join(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register, lastCode } = require(S + '/test/helpers');
const SHOTS = process.env.SHOTS || '';
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const owner = new Client2(srv.base); await register(srv, owner, 'boss@example.com', 'Boss', 'Numis House');
  await owner.post('/api/items', { name: 'Test note', salePrice: 10, costPrice: 4, openingStock: 1 });
  await owner.post('/api/team/invite', { email: 'scan@example.com', role: 'scanner' });
  const scan = new Client2(srv.base); await register(srv, scan, 'scan@example.com', 'Sonu', '');
  const fails = [];
  const open = async (client, w) => {
    const ctx = await b.newContext({ viewport: { width: w, height: 860 }, isMobile: w < 800, hasTouch: w < 800 });
    await ctx.addCookies([{ name: 'sh_session', value: client.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    return { ctx, pg, errs };
  };
  for (const w of [412, 1366]) {
    // scanner
    let { ctx, pg, errs } = await open(scan, w);
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    if (!/\/items$/.test(pg.url())) fails.push(`${w}: scanner home is ${pg.url()}`);
    const navSel = w < 800 ? '.bottomnav' : '.sidebar';
    const labels = await pg.$$eval(navSel + ' a', (as) => as.filter((a) => a.offsetParent).map((a) => a.textContent.trim()));
    for (const no of ['Home', 'Bills', 'Khata', 'Reports', 'Expenses']) if (labels.includes(no)) fails.push(`${w}: scanner sees ${no} in the menu`);
    if (!labels.includes('Items') && !labels.includes('Products')) fails.push(`${w}: scanner has no Items / Products`); // phone: Items, desktop menu: Products
    const body = await pg.textContent('body');
    if (/₹\s?4\b|Cost/.test(await pg.locator('.main').innerText())) fails.push(`${w}: cost visible to scanner`);
    if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `roles-scanner-${w}.png`) });
    if (errs.length) fails.push(`${w} scanner: ${errs.join(' | ')}`);
    await ctx.close();
    // owner: role change asks to confirm it's you
    await srv.db.q(`UPDATE sessions SET created_at = now() - interval '1 hour', stepped_up_at = NULL`);
    await srv.db.q(`UPDATE otp_codes SET created_at = now() - interval '2 minutes'`);
    ({ ctx, pg, errs } = await open(owner, w));
    await pg.goto(srv.base + '/settings/team', { waitUntil: 'networkidle' });
    const want = w < 800 ? 'accountant' : 'scanner';
    await pg.locator('select.input').first().selectOption(want);
    await pg.getByText("Confirm it's you").waitFor({ timeout: 8000 });
    if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, `roles-stepup-${w}.png`) });
    await pg.getByRole('button', { name: /Email me a code/ }).click();
    await pg.getByText(/Enter the 6-digit code/).waitFor();
    const code = lastCode(srv.mailer, 'boss@example.com');
    await pg.keyboard.type(code);
    await pg.getByText("Confirm it's you").waitFor({ state: 'detached', timeout: 8000 });
    await pg.waitForTimeout(500);
    // "confirm it's you" gives the browser a new session token (the old one stops working): use the new one here
    const fresh = (await ctx.cookies()).find((c) => c.name === 'sh_session');
    if (!fresh || 'sh_session=' + fresh.value === owner.cookie) fails.push(`${w}: session token not renewed after confirming`);
    else owner.cookie = 'sh_session=' + fresh.value;
    const team = (await owner.get('/api/team')).data.members;
    const role = team.find((m) => m.email === 'scan@example.com').role;
    if (role !== want) fails.push(`${w}: role not changed after confirming (${role})`);
    if (errs.length) fails.push(`${w} owner: ${errs.join(' | ')}`);
    await ctx.close();
    const back = await owner.put(`/api/team/${team.find((m) => m.email === 'scan@example.com').id}`, { role: 'scanner' });
    if (!back.ok) fails.push(`${w}: role not set back: ${back.status} ${JSON.stringify(back.error)}`);
  }
  await b.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'roles e2e ok');
  process.exit(fails.length ? 1 : 0);
})();
