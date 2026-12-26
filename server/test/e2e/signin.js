/* Browser test of the sign-in security: passkey button first, the PIN tab only on a trusted device, the admin's second
   step (PIN keypad) after an email code, the business staying closed until then, the reminder to add a second step,
   and quick sign-up asking for an email code. Test database only.
   Run: DB_PASSWORD=... node test/e2e/signin.js   Screenshots go to $SHOTS. */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();

(async () => {
  const srv = await startServer({ strictAuth: true });
  const code = (to) => /(\d{6})/.exec(srv.mailer.outbox.filter((m) => !to || m.to === to).at(-1).text)[1];
  const unwait = () => srv.db.q(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes'`);
  const browser = await chromium.launch();
  const errors = [];
  const open = async (w, h) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
    // 400 = "Wrong PIN" (this test types wrong PINs on purpose); 401/403/429 = refused, as intended
    page.on('console', (m) => { if (m.type() === 'error' && !/400|401|403|404|429/.test(m.text())) errors.push(m.text()); });
    return { ctx, page };
  };
  const shot = async (page, n) => { await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/signin-${n}.png` }); };
  const check = (ok, msg) => { if (!ok) errors.push(msg); };

  // 1. first admin sets up the site and a PIN
  const A = await open(412, 860);
  let page = A.page;
  await page.goto(srv.base + '/');
  await page.waitForSelector('text=Set up 369numis');
  await page.getByLabel('Full name').fill('Sachin Sharma');
  await page.getByLabel('Business / shop name').fill('369numis');
  await page.getByLabel('Email address').fill('owner@example.com');
  await page.click('text=Verify email & register');
  await page.waitForSelector('text=Verify Email OTP');
  await page.keyboard.type(code());
  await page.waitForSelector('text=Quick Actions');
  check(await page.locator('.mfa-nudge').count() === 1, 'no reminder to add a second step');
  await shot(page, '1-admin-reminder');
  check((await page.evaluate(() => fetch('/api/auth/pin', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SH': '1' }, body: JSON.stringify({ pin: '715391' }) }).then((r) => r.status))) === 200, 'PIN not saved');
  await page.reload(); await page.waitForSelector('text=Quick Actions');
  check(await page.locator('.mfa-nudge').count() === 0, 'reminder still shown after the PIN');

  // 2. a new browser: email code, then the second step; the business stays closed until the PIN
  const B = await open(412, 860);
  page = B.page;
  await page.goto(srv.base + '/login');
  await page.waitForSelector('text=Welcome, Collector');
  check(await page.locator('[role=tab]', { hasText: 'PIN' }).count() === 0, 'PIN tab shown on a new device');
  await shot(page, '2-new-device');
  await unwait();
  await page.locator('#ax-login').fill('owner@example.com');
  await page.click('text=Continue with Email OTP');
  await page.waitForSelector('text=Verify Email OTP');
  await page.keyboard.type(code('owner@example.com'));
  await page.waitForSelector('text=One more step');
  check(await page.evaluate(() => fetch('/api/items').then((r) => r.status)) === 401, 'business open before the second step');
  await shot(page, '3-second-step');
  for (const d of '111111') await page.locator('.ax-keys button', { hasText: new RegExp(`^${d}$`) }).first().click();
  await page.waitForTimeout(800);
  check(await page.locator('text=One more step').count() === 1, 'wrong PIN let the admin in');
  for (const d of '715391') await page.locator('.ax-keys button', { hasText: new RegExp(`^${d}$`) }).first().click();
  await page.waitForSelector('text=Quick Actions', { timeout: 10000 });
  check(await page.evaluate(() => fetch('/api/items').then((r) => r.status)) === 200, 'business closed after the second step');
  // this browser is now trusted: signed out, the PIN tab is offered
  await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'X-SH': '1' } }));
  await page.goto(srv.base + '/login');
  // a trusted device that was signed out: "Welcome back" with the PIN pad (quick unlock), not the email box
  await page.waitForSelector('text=Welcome back, Sachin');
  check(await page.locator('.ax-keys').count() === 1, 'trusted device: no PIN pad');
  await shot(page, '4-trusted-device');
  for (const d of '222222') await page.locator('.ax-keys button', { hasText: new RegExp(`^${d}$`) }).first().click();
  await page.waitForTimeout(800);
  check(await page.locator('text=Welcome back, Sachin').count() === 1, 'trusted device: wrong PIN let the admin in');
  check(await page.evaluate(() => fetch('/api/items').then((r) => r.status)) === 401, 'trusted device: business open after a wrong PIN');
  for (const d of '715391') await page.locator('.ax-keys button', { hasText: new RegExp(`^${d}$`) }).first().click();
  await page.waitForSelector('text=Quick Actions', { timeout: 10000 });
  check(await page.evaluate(() => fetch('/api/items').then((r) => r.status)) === 200, 'trusted device: PIN did not unlock');
  // "Use another account" goes back to the email box
  await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'X-SH': '1' } }));
  await page.goto(srv.base + '/login');
  await page.click('text=Use another account');
  await page.waitForSelector('#ax-login');
  check(await page.locator('#ax-login').isVisible(), 'Use another account: no email box');
  // the PIN pad is never offered to a device that is not trusted (a fresh browser, same account)
  {
    const D = await open(412, 860);
    await D.page.goto(srv.base + '/login');
    await D.page.waitForSelector('#ax-login');
    check(await D.page.locator('text=Welcome back').count() === 0 && await D.page.locator('.ax-keys').count() === 0, 'untrusted device shows the PIN pad');
    await D.ctx.close();
  }

  // 3. quick shop sign-up asks for an email code; the hidden bot field is not visible
  const C = await open(360, 780);
  page = C.page;
  await page.goto(srv.base + '/login');
  await page.click('text=Create Account');
  await page.waitForTimeout(600);
  const hp = page.locator('.ax-hp');
  // the bot trap: off-screen, see-through, out of the Tab order and hidden from screen readers (Playwright's isVisible
  // counts an off-screen 1 px box as "visible", so measure it instead)
  check(await hp.count() === 1, 'no bot field on sign-up');
  const hpInfo = await hp.evaluate((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return { off: r.right <= 0 || r.left >= innerWidth, op: s.opacity, tab: e.tabIndex, aria: e.getAttribute('aria-hidden') }; });
  check(hpInfo.off && hpInfo.op === '0' && hpInfo.tab === -1 && hpInfo.aria === 'true', 'bot field can be seen or reached ' + JSON.stringify(hpInfo));
  await shot(page, '5-signup');
  check(/6-digit code/.test(await page.content()), 'sign-up does not say a code is emailed');

  await browser.close();
  await srv.stop();
  if (errors.length) { console.log('FAIL\n' + errors.join('\n')); process.exit(1); }
  console.log('signin: ok');
})().catch((e) => { console.error(e); process.exit(1); });
