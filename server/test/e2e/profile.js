/* Browser test: profile photo, username, ☀/🌙 switch next to the bell, quick PIN sign-in (the device remembers the account).
   Run: DB_PASSWORD=... node test/e2e/profile.js  (needs a local PostgreSQL). Screenshots go to $SHOTS. */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();

(async () => {
  const srv = await startServer();
  const code = () => /(\d{6})/.exec(srv.mailer.outbox.at(-1).text)[1];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 380, height: 800 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/401|404/.test(m.text())) errors.push(m.text()); });
  const shot = async (n) => { await page.waitForTimeout(350); await page.screenshot({ path: `${OUT}/profile-${n}.png` }); };

  await page.goto(srv.base + '/');
  await page.waitForSelector('text=Set up 369numis');
  await page.getByLabel('Full name').fill('Sachin Sharma');
  await page.getByLabel('Business / shop name').fill('369numis');
  await page.getByLabel('Email address').fill('owner@example.com');
  await page.click('text=Verify email & register');
  await page.waitForSelector('text=Verify Email OTP');
  await page.keyboard.type(code());
  await page.waitForSelector('text=Quick Actions');
  // the default 369Numis Glass theme: three circles next to the bell (no ☀/🌙), Pearl White first; picking one is kept on the account
  if (await page.getByRole('button', { name: /Switch to (dark|light) mode/ }).count()) errors.push('☀/🌙 switch shown on the Glass theme');
  if (await page.evaluate(() => document.documentElement.getAttribute('data-look')) !== 'pearl') errors.push('Glass theme does not start in Pearl White');
  await page.locator('.topbar .look-dot.lk-black').click();
  await page.waitForTimeout(400);
  if (await page.evaluate(() => [document.documentElement.dataset.look, document.documentElement.dataset.theme].join()) !== 'black,dark') errors.push('Luxury Black not applied');
  if (await page.evaluate(() => fetch('/api/auth/me').then((r) => r.json()).then((j) => j.data.user.theme_mode)) !== 'black') errors.push('look not saved on the account');
  await page.reload(); await page.waitForSelector('text=Quick Actions');
  if (await page.evaluate(() => document.documentElement.dataset.look) !== 'black') errors.push('look forgotten after reload');
  await page.evaluate(() => fetch('/api/admin/theme', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-SH': '1' }, body: JSON.stringify({ preset: 'royal-glass', radius: 16, defaultMode: 'light', glass: true }) }));
  await page.reload(); await page.waitForSelector('text=Quick Actions');

  // no photo yet: the initials of the name (Sachin Sharma → SS) + theme switch next to the bell
  if ((await page.locator('.topbar .user-avatar .user-initials').first().innerText().catch(() => '')) !== 'SS') errors.push('no initials in place of a photo');
  const before = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  await page.getByRole('button', { name: /Switch to (dark|light) mode/ }).click();
  const after = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  if (before === after) errors.push('theme switch did nothing');
  await shot('01-home-' + after);
  await page.getByRole('button', { name: /Switch to (dark|light) mode/ }).click();
  if (await page.evaluate(() => document.documentElement.getAttribute('data-theme')) !== before) errors.push('theme did not switch back');

  // profile: photo + username
  await page.goto(srv.base + '/settings/profile');
  await page.waitForSelector('text=Add photo');
  const photo = await (async () => {
    const p = await browser.newPage({ viewport: { width: 500, height: 400 } });
    await p.setContent('<body style="margin:0;background:linear-gradient(135deg,#f77b07,#3b1f9e);height:400px;display:grid;place-items:center;font:bold 120px sans-serif;color:#fff">SS</body>');
    const b = await p.screenshot({ type: 'jpeg' }); await p.close(); return b;
  })();
  await page.locator('.avatar-picker input[type=file]').setInputFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: photo });
  await page.waitForSelector('text=Change photo');
  if (!(await page.locator('.avatar-picker img').count())) errors.push('photo not shown');
  await page.getByLabel('Username (to sign in)').fill('sachin369');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(500);
  await shot('02-profile');
  await page.goto(srv.base + '/');
  await page.waitForSelector('text=Quick Actions');
  await page.waitForTimeout(500);
  if (!(await page.locator('.topbar .user-avatar img').count())) errors.push('photo not in top bar: ' + await page.locator('.topbar').innerHTML());
  await shot('02b-home-photo');

  // PIN + quick sign-in switch in Security
  await page.goto(srv.base + '/settings/security');
  await page.getByRole('button', { name: 'Set PIN' }).click();
  await page.getByLabel('New PIN', { exact: true }).fill('482613');
  await page.getByLabel('Repeat new PIN').fill('482613');
  await page.getByRole('button', { name: 'Save PIN' }).click();
  await page.waitForSelector('text=Only your PIN');
  await shot('03-security');

  // sign out → only the PIN is asked, with the name and the official 369numis logo (not the profile photo)
  await page.waitForTimeout(800); // the small photo copy is saved on the device
  await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'X-SH': '1' } }));
  await page.goto(srv.base + '/login');
  await page.waitForSelector('text=Welcome back, Sachin');
  if (!(await page.locator('img.ax-logo[src*="numis-coin-logo"]').count()) || (await page.locator('.ax .user-avatar').count())) errors.push('quick screen should show the 369numis logo, not the photo');
  await shot('04-quick-pin');
  for (const d of '482613') await page.locator('.ax-keys button', { hasText: d }).first().click();
  await page.waitForSelector('text=Quick Actions');

  // another account: email or username
  await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'X-SH': '1' } }));
  await page.goto(srv.base + '/login');
  await page.getByRole('button', { name: 'Use another account' }).click();
  if (await page.locator('.ax-pill').count()) await page.locator('.ax-pill').click();
  await page.getByRole('tab', { name: 'PIN' }).click();
  await page.locator('#ax-login').fill('sachin369');
  await page.getByRole('button', { name: /Continue with PIN/ }).click();
  await page.waitForSelector('.ax-dots');
  await page.keyboard.type('482613');
  if (await page.locator('.ax-dots').count()) await page.keyboard.press('Enter');
  await page.waitForSelector('text=Quick Actions');

  await browser.close(); await srv.stop();
  if (errors.length) { console.error('FAIL\n' + errors.join('\n')); process.exit(1); }
  console.log('OK: profile photo, username, theme switch and quick PIN sign-in work');
})().catch((e) => { console.error(e); process.exit(1); });
