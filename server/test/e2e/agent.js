/* Browser test of the AI Agent: "Make one for me", themes, schedule, approval page from the email, connections, admin settings, phone fit.
   Run: node test/e2e/agent.js (needs a local PostgreSQL). Screenshots go to $SHOTS. */
const path = require('path');
const os = require('os');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || os.tmpdir();

async function productPhoto(browser, label, hue) {
  const p = await browser.newPage({ viewport: { width: 600, height: 600 } });
  await p.setContent(`<body style="margin:0;display:grid;place-items:center;height:600px;background:#f4efe6">
    <div style="width:420px;height:420px;border-radius:50%;background:radial-gradient(circle at 35% 30%,hsl(${hue},70%,78%),hsl(${hue},60%,40%) 70%,hsl(${hue},55%,25%));
    box-shadow:0 20px 40px rgba(0,0,0,.35),inset 0 0 0 14px rgba(255,255,255,.25);display:grid;place-items:center;font:bold 64px Georgia;color:rgba(255,255,255,.9);text-shadow:0 3px 6px rgba(0,0,0,.4)">${label}</div></body>`);
  const buf = await p.screenshot({ type: 'png' });
  await p.close();
  return buf;
}

(async () => {
  // fake AI services: Claude says "credit too low", Gemini writes the caption
  const http = require('http');
  const fakeAi = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url.startsWith('/v1/messages')) { res.statusCode = 400; return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } })); }
      if (req.url.includes(':generateContent')) return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ headline: 'A coin from 1947', caption: 'Freedom year collectors piece! 🇮🇳\nOrder on WhatsApp.', hashtags: ['coins', 'india1947'] }) }] } }] }));
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise((r) => fakeAi.listen(0, '127.0.0.1', r));
  const aiBase = `http://127.0.0.1:${fakeAi.address().port}`;
  process.env.ANTHROPIC_BASE_URL = aiBase;
  const srv = await startServer({ GEMINI_BASE: aiBase, OPENAI_BASE: aiBase });
  const agent = require(S + '/src/services/agent');
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  const browser = await chromium.launch();
  const mk = async (b) => (await owner.post('/api/items', { openingStock: 1, ...b })).data;
  const a = await mk({ name: '1 Rupee 1947 King George VI', salePrice: 1850, grade: 'XF', country: 'India', yearSeries: '1947' });
  const b = await mk({ name: '1/2 Anna 1835 East India Company', salePrice: 950 });
  for (const [it, label, hue] of [[a, '1947', 40], [b, '1835', 20]]) {
    const fd = new FormData(); fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id)); fd.append('kind', 'photo');
    fd.append('file', new Blob([await productPhoto(browser, label, hue)], { type: 'image/png' }), 'p.png');
    await owner.req('POST', '/api/files', fd);
  }

  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const page = await ctx.newPage();
  page.on('pageerror', (x) => errors.push('page error: ' + x.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 4\d\d/.test(m.text())) errors.push('console: ' + m.text()); });
  const shot = (p, n) => p.screenshot({ path: path.join(OUT, `agent-${n}.png`) });

  // 1. side menu → AI Agent
  await page.goto(srv.base + '/');
  await page.locator('.sidebar').getByRole('link', { name: /AI Agent/ }).click();
  await page.waitForSelector('.agent-hero');
  await shot(page, '01-empty');

  // 2. "Make one for me": product, photo, AI text and a time are filled in
  await page.getByRole('button', { name: 'Make one for me' }).first().click();
  await page.waitForURL(/\/agent\/new/);
  await page.waitForFunction(() => document.querySelector('textarea')?.value.includes('/shop/'));
  await page.waitForFunction(() => !document.querySelector('.agent-busy'));
  await page.waitForTimeout(400);
  const caption = await page.locator('textarea').inputValue();
  if (!/#/.test(caption)) errors.push('caption has no hashtags');
  if (!(await page.locator('input[type="datetime-local"]').inputValue())) errors.push('no time suggested');
  await page.locator('.theme-sw').filter({ hasText: 'Royal' }).click();
  await page.locator('input[placeholder="NEW · RARE · SALE"]').fill('RARE');
  await page.waitForTimeout(300);
  await shot(page, '02-editor');

  // 3. themes
  for (const t of ['Dark luxe', 'Festive', 'Classic white']) {
    await page.locator('.theme-sw').filter({ hasText: t }).click();
    await page.waitForTimeout(200);
    await page.locator('.agent-canvas').screenshot({ path: path.join(OUT, `agent-03-theme-${t.split(' ')[0].toLowerCase()}.png`) });
  }
  await page.locator('.theme-sw').filter({ hasText: 'Royal' }).click();

  // 4. Write with AI sheet
  await page.getByRole('button', { name: 'Write with AI' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Festive' }).click();
  await page.getByLabel('Occasion (optional)').fill('Independence Day');
  await shot(page, '04-ai-sheet');
  await page.getByRole('button', { name: 'Write it' }).click();
  await page.waitForFunction(() => !document.querySelector('.sheet'));

  // 5. schedule 40 minutes ahead → approval asked at once
  const t = new Date(Date.now() + 40 * 60e3); t.setMinutes(t.getMinutes() - t.getTimezoneOffset());
  await page.locator('input[type="datetime-local"]').fill(t.toISOString().slice(0, 16));
  await page.getByRole('button', { name: 'Schedule' }).click();
  await page.waitForURL(/\/agent\/\d+$/);
  await page.waitForSelector('text=Waiting approval');
  await shot(page, '05-detail');
  const posts = (await owner.get('/api/agent/posts?tab=approval')).data;
  if (posts.length !== 1) errors.push('approval list: ' + posts.length);
  const img = await owner.get(`/api/agent/posts/${posts[0].id}/image`, { raw: true });
  if (img.buf[0] !== 0xFF || img.buf.length < 20000) errors.push('post picture looks wrong: ' + img.buf.length);
  const mail = srv.mailer.outbox.filter((m) => /Approve post/.test(m.subject)).pop();
  if (!mail) errors.push('no approval email');

  // 6. the approval page from the email (no sign-in)
  const anon = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const ap = await anon.newPage();
  const link = /https?:\/\/[^"]+\/approve-post\/[a-f0-9]{48}/.exec(mail.html)[0].replace(/^https?:\/\/[^/]+/, srv.base);
  await ap.goto(link);
  await ap.waitForSelector('img.agent-canvas');
  await ap.waitForFunction(() => document.querySelector('img.agent-canvas').complete && document.querySelector('img.agent-canvas').naturalWidth > 0);
  await ap.screenshot({ path: path.join(OUT, 'agent-06-approve.png'), fullPage: true });
  await ap.getByRole('button', { name: /Approve/ }).tap();
  await ap.waitForSelector('text=Approved. It will be published');
  if ((await owner.get(`/api/agent/posts/${posts[0].id}`)).data.status !== 'approved') errors.push('not approved');

  // 7. connections + admin settings
  await page.goto(srv.base + '/agent/connections');
  await page.waitForSelector('text=Connect your page');
  await page.getByRole('button', { name: 'Enter Page ID and token' }).click();
  await shot(page, '07-connections');
  // the site admin switches on "Continue with Facebook" right here (3 steps)
  await page.waitForSelector('text=Switch on “Continue with Facebook”');
  const fs = page.locator('.fb-setup');
  await fs.getByLabel('App ID').fill('123456789012');
  await fs.getByLabel('App secret').fill('0123456789abcdef0123456789abcdef');
  await fs.getByRole('button', { name: 'Save' }).click();
  await page.waitForSelector('button:has-text("Continue with Facebook")');
  await shot(page, '07b-connections-ready');
  await page.goto(srv.base + '/admin');
  await page.locator('.adm-tile', { hasText: 'AI Agent' }).click();
  await page.locator('.section-title', { hasText: 'AI Agent' }).waitFor();
  await shot(page, '08-admin');
  await page.getByLabel(/^Claude API key/).fill('sk-ant-api03-' + 'x'.repeat(40));
  await page.getByLabel(/^Google Gemini API key/).fill('AIzaSy' + 'g'.repeat(33));
  await page.getByLabel('App ID').fill('123456789012');
  await page.getByRole('button', { name: 'Save AI Agent settings' }).click();
  await page.waitForSelector('text=Claude API key – saved ✓');
  await page.waitForSelector('text=Google Gemini API key – saved ✓');
  await page.getByRole('button', { name: 'Test Claude' }).click();
  await page.waitForSelector('.danger-box:has-text("credit")');
  await page.getByRole('button', { name: 'Test Google Gemini' }).click();
  await page.waitForSelector('text=✓ Written by Google Gemini');
  await page.getByRole('button', { name: 'Move Google Gemini up' }).click();
  await page.getByRole('button', { name: 'Move Google Gemini down' }).click();
  await page.locator('.ai-card').first().scrollIntoViewIfNeeded();
  await shot(page, '08b-admin-ai');

  // 8. the list, and the editor on a phone (no sideways scroll)
  await page.goto(srv.base + '/agent');
  await page.getByRole('tab', { name: 'Upcoming' }).click();
  await page.waitForSelector('.agent-row');
  await page.waitForFunction(() => [...document.querySelectorAll('.agent-thumb img')].every((i) => i.complete && i.naturalWidth));
  await shot(page, '09-list');
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await phone.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const pp = await phone.newPage();
  pp.on('pageerror', (x) => errors.push('phone page error: ' + x.message));
  for (const u of ['/agent', '/agent/new?auto=1', `/agent/${posts[0].id}`, '/agent/connections']) {
    await pp.goto(srv.base + u);
    await pp.waitForTimeout(u.includes('auto') ? 1500 : 700);
    const wide = await pp.evaluate(() => document.documentElement.scrollWidth);
    if (wide > 361) errors.push(`${u} is wider than the phone: ${wide}`);
  }
  await pp.goto(srv.base + '/agent/new?auto=1');
  await pp.waitForFunction(() => document.querySelector('textarea')?.value.startsWith('Freedom year'), null, { timeout: 15000 }).catch(async (e) => { await pp.screenshot({ path: path.join(OUT, 'agent-debug.png') }); console.log(await pp.evaluate(() => document.body.innerText.slice(0, 600))); throw e; });
  await pp.waitForTimeout(500);
  // switching from Claude (no credit) to Gemini is silent: the owner asked not to see which AI wrote it
  if (await pp.getByText(/no credit|credit \/ free limit/).count()) errors.push('a warning showed although another AI wrote the caption');
  await pp.screenshot({ path: path.join(OUT, 'agent-10-phone-editor.png') });
  await pp.goto(srv.base + '/agent');
  await pp.waitForSelector('.agent-hero');
  await pp.waitForTimeout(400);
  await pp.screenshot({ path: path.join(OUT, 'agent-11-phone-list.png') });

  // 9. Android app: "Continue with Facebook" opens in the phone's browser; the app waits and reloads when it comes back
  await owner.put('/api/admin/agent', { appId: '123456789012', appSecret: 'secret-value-123' });
  const app = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  await app.addInitScript(() => { const noop = () => {}; window.SHNative = new Proxy({ isApp: true }, { get: (t, k) => (k in t ? t[k] : noop) }); });
  await app.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const ap2 = await app.newPage();
  ap2.on('pageerror', (x) => errors.push('app page error: ' + x.message));
  let fbUrl = null;
  // like the app's WebView: the page stays, the URL goes to the phone's browser (a 204 answer keeps the page)
  await ap2.route('https://www.facebook.com/**', (r) => { fbUrl = r.request().url(); r.fulfill({ status: 204, body: '' }); });
  await ap2.goto(srv.base + '/agent/connections');
  await ap2.getByRole('button', { name: 'Continue with Facebook' }).tap();
  await ap2.waitForSelector('text=Facebook opened in your browser', { timeout: 6000 }).catch(async (e) => { console.log('FB', fbUrl, await ap2.evaluate(() => location.href + ' | ' + document.body.innerText.slice(0, 500))); throw e; });
  await ap2.waitForTimeout(500);
  if (!fbUrl || !/state=\d+\.\d+\.\d+\.1\./.test(decodeURIComponent(fbUrl))) errors.push('app login did not mark the state as from the app: ' + fbUrl);
  await ap2.screenshot({ path: path.join(OUT, 'agent-12-app-waiting.png') });
  // the phone's browser comes back (not signed in): it is told to go back to the app
  const phoneBrowser = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true });
  const pb = await phoneBrowser.newPage();
  const st = new URL(fbUrl).searchParams.get('state');
  await pb.goto(`${srv.base}/api/agent/meta/callback?error=access_denied&error_description=Permissions+error&state=${encodeURIComponent(st)}`);
  await pb.waitForSelector('text=Could not connect');
  await pb.goto(`${srv.base}/agent-connected?connected=1&pages=1`);
  await pb.waitForSelector('text=Facebook connected');
  await pb.screenshot({ path: path.join(OUT, 'agent-13-browser-done.png') });
  await app.close(); await phoneBrowser.close();

  await browser.close();
  await srv.stop();
  fakeAi.close();
  void agent;
  if (errors.length) { console.error('FAILED:\n' + errors.join('\n')); process.exit(1); }
  console.log('agent e2e ok, screenshots in', OUT);
})().catch((e) => { console.error(e); process.exit(1); });
