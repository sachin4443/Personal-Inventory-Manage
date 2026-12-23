/* Browser test (Playwright): run with  DB_PASSWORD=... node test/e2e/android-bridge.js  (needs a local PostgreSQL). */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const fs = require('fs');
const { startServer } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const bridge = fs.readFileSync(path.resolve(S, '..', 'android', 'app', 'src', 'main', 'assets', 'bridge.js'), 'utf8');
// fake native side: answers bio requests, records other messages
const fake = `
window.__sent = []; window.__store = JSON.parse(localStorage.getItem('fakebio') || 'null');
window.SHAndroid = { postMessage(s) {
  const m = JSON.parse(s); window.__sent.push(m);
  const reply = (ok, data, error) => setTimeout(() => this.onmessage({ data: JSON.stringify({ t: 'reply', id: m.id, ok, data, error }) }), 10);
  if (m.t === 'bio') {
    if (m.op === 'status') reply(true, { available: true, enrolled: !!window.__store });
    if (m.op === 'enroll') { window.__store = m.data; localStorage.setItem('fakebio', JSON.stringify(m.data)); reply(true, {}); }
    if (m.op === 'unlock') window.__store ? reply(true, window.__store) : reply(false, null, 'not set');
    if (m.op === 'clear') { window.__store = null; localStorage.removeItem('fakebio'); reply(true, {}); }
  }
}, onmessage: null };`;
(async () => {
  const srv = await startServer();
  const code = () => /(\d{6})/.exec(srv.mailer.outbox[srv.mailer.outbox.length - 1].text)[1];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
  await ctx.addInitScript(fake + '\n' + bridge);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(srv.base + '/');
  await page.getByLabel('Full name').fill('Ram');
  await page.getByLabel('Business / shop name').fill('Shop');
  await page.getByLabel('Email address').fill('ram@example.com');
  await page.click('text=Verify email & register');
  await page.waitForSelector('text=Verify Email OTP');
  for (const d of code()) await page.locator('.ax-keys').getByRole('button', { name: d, exact: true }).click();
  await page.waitForSelector('text=Quick Actions');
  const kinds = await page.evaluate(() => window.__sent.map((m) => m.t));
  console.log('app-ready sent:', kinds.includes('app-ready'), 'theme sent:', kinds.includes('theme'), 'reminders sent:', kinds.includes('reminders'));
  await page.goto(srv.base + '/settings/security');
  await page.waitForSelector('text=Fingerprint on this phone');
  await page.click('button:has-text("Turn on")');
  await page.waitForSelector('text=Fingerprint turned on for this phone');
  console.log('stored credential:', await page.evaluate(() => !!(window.__store && window.__store.secret)));
  // the app opened again with the session over: the fingerprint is asked for at once, no tap needed
  await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'X-SH': '1' } }));
  await page.goto(srv.base + '/login');
  await page.waitForSelector('text=Quick Actions', { timeout: 8000 });
  console.log('fingerprint asked for by itself: OK');
  // after pressing Sign out: no pop-up; the fingerprint button (right of 0 on the keypad) signs in
  await page.evaluate(() => fetch('/api/auth/pin', { method: 'POST', headers: { 'X-SH': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: '482615' }) }));
  await page.evaluate(() => { localStorage.setItem('sh_last_pin', '1'); localStorage.setItem('sh_pin_len', '6'); });
  await page.evaluate(() => { sessionStorage.setItem('sh_signed_out', '1'); return fetch('/api/auth/logout', { method: 'POST', headers: { 'X-SH': '1' } }); });
  await page.goto(srv.base + '/login');
  const fp = page.locator('button[aria-label="Use fingerprint"], button:has-text("Fingerprint")').first();
  await fp.waitFor();
  await page.waitForTimeout(1200);
  if (await page.locator('text=Quick Actions').count()) throw new Error('signed in by itself right after Sign out');
  const keys = await page.locator('.ax-keys > *').evaluateAll((els) => els.slice(9).map((e) => e.getAttribute('aria-label') || e.textContent));
  if (keys[2] !== 'Use fingerprint') throw new Error('keypad bottom row: ' + JSON.stringify(keys));
  await page.screenshot({ path: (process.env.SHOTS || require('os').tmpdir()) + '/app-quick-pin.png' });
  await fp.click();
  await page.waitForSelector('text=Quick Actions', { timeout: 8000 });
  console.log('fingerprint login: OK');
  await page.screenshot({ path: (process.env.SHOTS || require('os').tmpdir()) + '/app-home.png' });
  // reminders handed to the phone
  await page.evaluate(() => fetch('/api/reminders', { method: 'POST', headers: { 'X-SH': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Pay rent', dueAt: new Date(Date.now() + 3600e3).toISOString() }) }));
  await page.goto(srv.base + '/reminders'); await page.waitForSelector('text=Pay rent');
  await page.goto(srv.base + '/'); await page.waitForSelector('text=Quick Actions'); await page.waitForTimeout(500);
  const rem = await page.evaluate(() => window.__sent.filter((m) => m.t === 'reminders').pop());
  console.log('reminders to phone:', JSON.stringify(rem && rem.list.map((r) => r.title)));
  // back button: open a sheet then press back
  await page.goto(srv.base + '/khata'); await page.waitForSelector('.fab'); await page.click('.fab'); await page.waitForSelector('.sheet');
  const back = await page.evaluate(() => new Promise((res) => { const o = window.SHAndroid.postMessage.bind(window.SHAndroid); window.SHAndroid.postMessage = (s) => { const m = JSON.parse(s); if (m.t === 'back-result') res(m); o(s); }; window.SHAndroid.onmessage({ data: JSON.stringify({ t: 'back', id: 9 }) }); }));
  await page.waitForTimeout(400);
  console.log('back closes sheet:', back.handled, 'sheet gone:', !(await page.$('.sheet')), await page.locator('.sheet').allInnerTexts().then((t) => t.map((x) => x.slice(0, 60))));
  console.log('errors:', errors);
  await browser.close(); await srv.stop(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
