/* Browser test: home page with every partner, partner filter + price filter, cart from two shops, become a partner (plans),
   admin: partner order with preview, plans, report; partner: My plan, shop logo.
   Run: DB_PASSWORD=... node test/e2e/market.js  (needs a local PostgreSQL). Screenshots go to $SHOTS. */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register, lastCode } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();

async function picture(browser, text, bg) {
  const p = await browser.newPage({ viewport: { width: 640, height: 320 } });
  await p.setContent(`<body style="margin:0;background:${bg};height:320px;display:grid;place-items:center;font:bold 72px Georgia;color:#fff;text-shadow:0 2px 6px #0006">${text}</body>`);
  const b = await p.screenshot({ type: 'jpeg', quality: 80 }); await p.close(); return b;
}
async function addItem(c, browser, name, price, cat, bg) {
  const it = (await c.post('/api/items', { name, salePrice: price, openingStock: 2, category: cat })).data;
  const fd = new FormData();
  fd.append('file', new Blob([await picture(browser, name.split(' ').slice(0, 2).join(' '), bg)], { type: 'image/jpeg' }), 'p.jpg');
  fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id)); fd.append('kind', 'photo');
  const r = await c.post('/api/files', fd);
  if (!r.ok) throw new Error('photo: ' + JSON.stringify(r));
  return it;
}

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const errors = [];

  // ---- data: admin shop, a plan, a partner with a plan and a logo ----
  const admin = new Client2(srv.base);
  await register(srv, admin, 'admin@example.com', 'Sachin', '369numis');
  await admin.put('/api/admin/site', { homeLayout: 'list' }); // these checks use the long product list; the tile home page has its own test (e2e/tiles.js)
  await admin.put('/api/business', { name: '369numis', shopNote: 'Rare notes and coins, checked one by one.', whatsapp: '919800000000', currency: '₹', invoicePrefix: 'INV-', purchasePrefix: 'PUR-' });
  const basic = (await admin.post('/api/admin/plans', { name: 'Starter', price: 499, days: 30, maxProducts: 50, features: 'Own shop page with logo\nProducts on the home page', sort: 1 })).data;
  await admin.post('/api/admin/plans', { name: 'Pro', price: 3999, days: 365, maxProducts: 0, features: 'Unlimited products\nAI posts on Facebook & Instagram\nTop of the home page', highlight: true, sort: 2 });
  for (const [n, p, c, bg] of [['1 Rupee 1985 Coin', 40, 'Coin', '#8a6d1d'], ['10 Rupees 786 Note', 350, 'Banknote', '#0e7a5f'], ['5 Rupees Tractor Note', 1200, 'Banknote', '#7a2e0e']]) await addItem(admin, browser, n, p, c, bg);

  const partner = new Client2(srv.base);
  await partner.post('/api/auth/otp/send', { email: 'ravi@example.com', purpose: 'register', name: 'Ravi', businessName: 'Ravi Numismatics', planId: basic.id, consent: true });
  await partner.post('/api/auth/otp/verify', { email: 'ravi@example.com', purpose: 'register', code: lastCode(srv.mailer, 'ravi@example.com') });
  const req = (await admin.get('/api/admin/partners?status=pending')).data[0];
  await admin.post(`/api/admin/partners/${req.id}/approve`, { planId: basic.id, paid: true });
  await partner.get('/api/auth/me');
  const logo = await picture(browser, 'RN', 'linear-gradient(135deg,#1f4fd8,#7b2ff7)');
  await partner.put('/api/business/logo', { image: 'data:image/jpeg;base64,' + logo.toString('base64') });
  await partner.put('/api/business', { name: 'Ravi Numismatics', shopNote: 'British India coins and error notes.', currency: '₹', invoicePrefix: 'RN-', purchasePrefix: 'P-' });
  for (const [n, p, c, bg] of [['George V Rupee 1918', 2600, 'Coin', '#555'], ['Error Note 100 Rupees', 9000, 'Banknote', '#38306b'], ['Victoria Quarter Anna', 220, 'Coin', '#6b4b30']]) await addItem(partner, browser, n, p, c, bg);

  const watch = (p, tag) => {
    p.on('pageerror', (e) => errors.push(tag + ' PAGEERROR ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(tag + ' ' + m.text()); });
    p.on('response', (r) => { if (r.status() >= 500) errors.push(`${tag} ${r.status()} ${r.url()}`); });
  };

  // ---- customer on a phone ----
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage(); watch(page, 'phone');
  const shot = async (n, p = page) => { await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/market-${n}.png` }); };
  await page.goto(srv.base + '/');
  await page.waitForSelector('.store-grid .p-card');
  if (await page.locator('.partner-strip').count()) errors.push('partner tabs still on the home page');
  if (await page.locator('.p-card').count() !== 6) errors.push('products on home: ' + await page.locator('.p-card').count());
  if (!(await page.locator('.p-shop', { hasText: 'Ravi Numismatics' }).count())) errors.push('no shop name on cards');
  await shot('01-home');
  // one partner
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.locator('.store-filters select').selectOption({ label: 'Ravi Numismatics' });
  await page.getByRole('button', { name: /^Show \d+/ }).click();
  await page.waitForTimeout(200);
  if (await page.locator('.p-card').count() !== 3) errors.push('partner filter: ' + await page.locator('.p-card').count());
  if (!(await page.locator('.hero-shop h1', { hasText: 'Ravi Numismatics' }).count())) errors.push('partner hero missing');
  await shot('02-partner');
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByRole('button', { name: /^Show \d+/ }).click();
  // price filter
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByRole('button', { name: '₹500 – 2,000' }).click();
  await page.waitForTimeout(200);
  if (await page.locator('.p-card').count() !== 1) errors.push('price filter: ' + await page.locator('.p-card').count());
  await shot('03-filters');
  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByRole('button', { name: /^Show \d+/ }).click();
  // add one from each shop
  await page.getByRole('button', { name: 'Add 10 Rupees 786 Note to cart' }).click();
  await page.getByRole('button', { name: 'Add George V Rupee 1918 to cart' }).click();
  await page.waitForSelector('.cart-float');
  if (!/2 shops/.test(await page.locator('.cart-float').innerText())) errors.push('cart float: ' + await page.locator('.cart-float').innerText());
  // product view: sold by
  await page.getByRole('button', { name: 'Open Error Note 100 Rupees' }).click();
  await page.waitForSelector('.pv-seller');
  if (!/Ravi Numismatics/.test(await page.locator('.pv-seller').innerText())) errors.push('sold by');
  await shot('04-product');
  await page.getByRole('button', { name: 'Back to all products' }).click();
  await page.waitForSelector('.store-grid .p-card');
  if (new URL(page.url()).pathname !== '/') errors.push('back went to ' + page.url());
  await page.locator('.cart-float').click();
  await page.waitForSelector('.cart-shop');
  if (await page.locator('.cart-shop').count() !== 2) errors.push('cart shops: ' + await page.locator('.cart-shop').count());
  await shot('05-cart');
  await page.locator('.cart-shop', { hasText: 'Ravi Numismatics' }).getByRole('link', { name: 'Checkout' }).click();
  await page.waitForURL(/\/shop\/[a-z0-9-]+\/cart/);
  await page.waitForSelector('text=George V Rupee 1918');
  // direct product link opens the home page with the product over it
  const ravi = (await (await fetch(srv.base + '/api/market')).json()).data.shops.find((s) => s.name === 'Ravi Numismatics');
  const it = (await (await fetch(srv.base + '/api/market')).json()).data.items.find((i) => i.name === 'Victoria Quarter Anna');
  await page.goto(`${srv.base}/shop/${ravi.slug}/p/${it.id}`);
  await page.waitForSelector('.pv-seller');
  await page.getByRole('button', { name: 'Back to all products' }).click();
  await page.waitForSelector('.store-grid .p-card');
  if (new URL(page.url()).pathname !== '/') errors.push('product link close went to ' + page.url());
  // shop link: that partner only
  await page.goto(`${srv.base}/shop/${ravi.slug}`);
  await page.waitForSelector('.hero-shop');
  if (await page.locator('.p-card').count() !== 3) errors.push('shop link: ' + await page.locator('.p-card').count());
  // become a partner
  await page.goto(srv.base + '/partner');
  await page.waitForSelector('.plan-card');
  if (await page.locator('.plan-card').count() !== 2) errors.push('plans: ' + await page.locator('.plan-card').count());
  await shot('06-partner-plans');
  await page.getByRole('button', { name: 'Choose Pro' }).click();
  await page.waitForURL(/partner=1/);
  await page.waitForSelector('#reg-plan');
  if (await page.locator('#reg-plan').inputValue() === '') errors.push('plan not chosen on register');
  await shot('07-register-plan');

  // ---- admin on a computer ----
  const actx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  await actx.addCookies([{ name: 'sh_session', value: admin.cookie.split('=')[1], url: srv.base }]);
  const ap = await actx.newPage(); watch(ap, 'admin');
  await ap.goto(srv.base + '/admin/market');
  await ap.waitForSelector('.ma-tile');
  const firstShop = async () => (await ap.locator('.ma-tile .ma-shop .ellipsis').first().innerText()).trim();
  if (await firstShop() !== '369numis') errors.push('preview first: ' + await firstShop());
  await ap.getByRole('button', { name: 'Move Ravi Numismatics up' }).click();
  await ap.waitForTimeout(700);
  if (await firstShop() !== 'Ravi Numismatics') errors.push('preview after move: ' + await firstShop());
  await shot('08-admin-order', ap);
  await ap.getByRole('button', { name: 'Save home page' }).click();
  await ap.waitForSelector('text=Home page saved');
  const m = (await (await fetch(srv.base + '/api/market')).json()).data;
  if (m.items[0].shop !== ravi.slug) errors.push('saved order not used');
  await ap.getByRole('button', { name: 'Plan of Ravi Numismatics' }).click();
  await ap.waitForSelector('text=History');
  await shot('09-admin-plan', ap);
  await ap.keyboard.press('Escape');
  await ap.goto(srv.base + '/admin/market/plans');
  await ap.waitForSelector('.plan-card');
  await shot('10-admin-plans', ap);
  await ap.goto(srv.base + '/admin/market/report');
  await ap.waitForSelector('.rep-table');
  await shot('11-admin-report', ap);

  // ---- partner: my plan + logo in business details ----
  const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await pctx.addCookies([{ name: 'sh_session', value: partner.cookie.split('=')[1], url: srv.base }]);
  const pp = await pctx.newPage(); watch(pp, 'partner');
  await pp.goto(srv.base + '/settings/plan');
  await pp.waitForSelector('.plan-now');
  if (!/Starter/.test(await pp.locator('.plan-now').innerText())) errors.push('my plan');
  if (!/3 \/ 50/.test(await pp.locator('.plan-now').innerText())) errors.push('usage: ' + await pp.locator('.plan-now').innerText());
  await shot('12-my-plan', pp);
  await pp.getByRole('button', { name: /^(Ask for this plan|Upgrade|Downgrade)$/ }).last().click();
  await pp.waitForSelector('text=You asked for');
  await pp.goto(srv.base + '/settings/business');
  await pp.waitForSelector('.logo-pick img');
  await shot('13-business-logo', pp);

  // desktop home
  const dctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  const dp = await dctx.newPage(); watch(dp, 'desktop');
  await dp.goto(srv.base + '/');
  await dp.waitForSelector('.store-grid .p-card');
  await shot('14-home-desktop', dp);
  // horizontal overflow check on the phone
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (wide) errors.push('phone page wider than screen');

  await browser.close();
  await srv.stop();
  if (errors.length) { console.log('ERRORS:\n' + errors.join('\n')); process.exit(1); }
  console.log('market e2e OK');
})().catch((e) => { console.error(e); process.exit(1); });
