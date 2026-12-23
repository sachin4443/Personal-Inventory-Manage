/* Login timing on a phone over 4G (Playwright + Chrome DevTools throttling).
   Run:  DB_PASSWORD=... node test/perf/login-timing.js        (needs a local PostgreSQL)
   NET=fast4g for 9 Mbps / 60 ms, default "4G" = Lighthouse mobile: 1.6 Mbps down, 750 kbps up, 150 ms; CPU 4x slower.
   Measures, for a dealer and for a customer:
     1. tap "Login" on the shop  ->  the PIN screen can be used
     2. 6th PIN digit            ->  the screen after sign-in is shown, and when its data is in
   and prints every request made after the PIN, so a chain of requests (one waiting for another) shows. */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');

const NETS = {
  '4g': { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
  fast4g: { latency: 60, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 }
};
const NET = NETS[process.env.NET || '4g'];
const PIN = '482615';
const N_ITEMS = Number(process.env.ITEMS || 300);

async function picture(browser, hue) {
  const p = await browser.newPage({ viewport: { width: 1200, height: 620 } });
  await p.setContent(`<body style="margin:0"><div style="width:1200px;height:620px;background:linear-gradient(135deg,hsl(${hue},45%,82%),hsl(${hue},40%,52%));display:flex;align-items:center;justify-content:center;font:700 160px Georgia">${hue}</div></body>`);
  const b = await p.screenshot({ type: 'jpeg', quality: 90 }); await p.close(); return b;
}

async function phone(browser, base) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36' });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, ...NET });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPU || 4) });
  const reqs = [];
  page.on('request', (r) => reqs.push({ url: r.url().replace(base, ''), start: Date.now(), r }));
  page.on('requestfinished', async (r) => { const x = reqs.find((q) => q.r === r); if (x) { x.end = Date.now(); try { const s = await r.sizes(); x.kb = Math.round((s.responseBodySize + s.responseHeadersSize) / 1024); } catch (e) { /* */ } } });
  return { ctx, page, reqs };
}

/** First visit with an empty cache: open /login, until the PIN keys can be used. */
async function cold(browser, srv, email) {
  const { ctx, page, reqs } = await phone(browser, srv.base);
  await ctx.addInitScript(([e]) => { try { localStorage.setItem('sh_last_email', e); localStorage.setItem('sh_last_pin', '1'); localStorage.setItem('sh_pin_len', '6'); } catch (x) { /* */ } }, [email]);
  const t = Date.now();
  await page.goto(srv.base + '/login', { waitUntil: 'commit' });
  await page.waitForSelector('.ax-keys button', { state: 'visible', timeout: 60000 });
  const ms = Date.now() - t;
  await page.waitForTimeout(800);
  if (process.env.SHOW_COLD) for (const r of reqs) console.log(`   cold ${String(r.start - t).padStart(5)}–${r.end ? r.end - t : '…'} ${String(r.kb ?? '').padStart(5)} KB  ${r.url.slice(0, 70)}`);
  await ctx.close(); return ms;
}

/** Email OTP: tap "Continue with Email OTP" -> the code screen; type the code -> signed in. */
async function otp(browser, srv, email, usable) {
  const { ctx, page } = await phone(browser, srv.base);
  await page.goto(srv.base + '/login', { waitUntil: 'networkidle' });
  await page.fill('#ax-login', email);
  const t0 = Date.now();
  await page.click('button:has-text("Continue with Email OTP")');
  await page.waitForSelector('text=Verify Email OTP', { timeout: 60000 });
  const tCodeScreen = Date.now() - t0;
  await page.waitForFunction(() => !document.querySelector('.ax-go .spinner, .ax-go[disabled][aria-busy="true"]'), null, { timeout: 60000 });
  const tSent = Date.now() - t0;
  await page.waitForTimeout(400);
  const m = srv.mailer.outbox.filter((x) => x.to === email).pop();
  const code = /(\d{6})/.exec(m.subject)[1];
  const t1 = Date.now();
  for (const d of code) await page.keyboard.press(d);
  await page.waitForSelector(usable, { state: 'visible', timeout: 60000 });
  const tIn = Date.now() - t1;
  await ctx.close();
  return { tCodeScreen, tSent, tIn };
}

async function run(browser, srv, who, email, usable, dataDone) {
  const { ctx, page, reqs } = await phone(browser, srv.base);
  // the device has signed in before (email and "has PIN" remembered), like a returning customer or dealer
  await ctx.addInitScript(([e]) => { try { if (!localStorage.getItem('sh_last_email')) { localStorage.setItem('sh_last_email', e); localStorage.setItem('sh_last_pin', '1'); localStorage.setItem('sh_pin_len', '6'); localStorage.setItem('sh_fest_seen', 'all'); } } catch (x) { /* */ } }, [email]);
  await page.goto(srv.base + '/', { waitUntil: 'networkidle' });
  // 1. tap Login on the shop
  const t0 = Date.now();
  await page.locator('.store-login', { hasText: 'Login' }).first().click();
  await page.waitForSelector('.ax-keys button', { state: 'visible' });
  const tLoginScreen = Date.now() - t0;
  // 2. type the PIN (the 6th digit signs in)
  await page.waitForTimeout(300);
  reqs.length = 0;
  for (const d of PIN.slice(0, 5)) await page.keyboard.press(d);
  const t1 = Date.now();
  await page.keyboard.press(PIN[5]);
  await page.waitForSelector(usable, { state: 'visible', timeout: 60000 });
  const tShown = Date.now() - t1;
  await page.waitForFunction(dataDone, null, { timeout: 60000, polling: 50 });
  const tData = Date.now() - t1;
  await page.waitForTimeout(1500);
  const after = reqs.filter((r) => r.start >= t1).map((r) => ({ ms: `${r.start - t1}–${r.end ? r.end - t1 : '…'}`, kb: r.kb, url: r.url.slice(0, 70) }));
  await ctx.close();
  return { who, tLoginScreen, tShown, tData, after };
}

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  await owner.post('/api/auth/pin', { pin: PIN });
  await owner.post('/api/categories', { name: 'Banknote' }); await owner.post('/api/categories', { name: 'Coin' });
  const pics = []; for (let k = 0; k < 12; k++) pics.push(await picture(browser, k * 30));
  for (let k = 0; k < N_ITEMS; k++) {
    const it = (await owner.post('/api/items', { name: `Item ${k} 10 Rupees ${1950 + (k % 70)}`, salePrice: 100 + k * 7, costPrice: 60 + k * 5, openingStock: 2, published: true, category: k % 2 ? 'Coin' : 'Banknote', yearSeries: String(1950 + (k % 70)), grade: k % 3 ? 'UNC' : 'VF' })).data;
    if (k < 60) { const fd = new FormData(); fd.append('file', new Blob([pics[k % 12]]), `p${k}.jpg`); fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id)); await owner.post('/api/files', fd); }
  }
  for (let k = 0; k < 40; k++) await owner.post('/api/txns', { type: 'sale', partyName: 'Party ' + (k % 8), lines: [{ itemId: 1 + (k % 50), qty: 1, rate: 300 }], paid: 100 });
  const cust = new Client2(srv.base);
  await cust.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan Lal', phone: '9876500000', address: 'MI Road, Jaipur', pin: PIN });
  for (let k = 0; k < 5; k++) await cust.post('/api/shop/sita-coins/orders', { name: 'Mohan Lal', phone: '9876500000', address: 'MI Road, Jaipur', lines: [{ itemId: 2 + k, qty: 1 }] });

  const noSpin = () => !document.querySelector('.spinner, .skel, .skeleton, .boot') && document.readyState === 'complete';
  const out = [];
  for (const [who, email, sel] of [['dealer', 'owner@example.com', 'text=Quick Actions'], ['customer', 'buyer@example.com', '.portal-hi, .store-login[aria-label="My account"]']]) {
    const r = await run(browser, srv, who, email, sel, noSpin);
    r.cold = await cold(browser, srv, email);
    r.otp = await otp(browser, srv, email, sel);
    out.push(r);
  }
  console.log(`network ${process.env.NET || '4g'}, CPU x${process.env.CPU || 4}, ${N_ITEMS} products`);
  for (const r of out) {
    console.log(`\n== ${r.who}: first visit /login (empty cache) -> PIN keys usable ${r.cold} ms | tap Login on shop -> PIN screen ${r.tLoginScreen} ms | PIN -> screen shown ${r.tShown} ms | PIN -> data in ${r.tData} ms`);
    console.log(`   Email OTP: tap Continue -> code screen ${r.otp.tCodeScreen} ms (request done ${r.otp.tSent} ms) | code typed -> signed in ${r.otp.tIn} ms`);
    for (const x of r.after) console.log(`   ${x.ms.padEnd(12)} ${String(x.kb ?? '').padStart(5)} KB  ${x.url}`);
  }
  await browser.close(); await srv.stop(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
