/* Browser test of the shop features: Excel import, item form, photos by file name, shop → cart → customer register → order → owner sees it.
   Run: node test/e2e/shop.js  (needs a local PostgreSQL). Screenshots go to $SHOTS (default: the temp folder). */
const path = require('path');
const fs = require('fs');
const os = require('os');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register, lastCode } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const ExcelJS = require('exceljs');
const OUT = process.env.SHOTS || os.tmpdir();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAHklEQVR42mP4z8DAQAkGMWiCYAqGRwEMg0YBDAMAo0wL9WuQ8+0AAAAASUVORK5CYII=', 'base64');

(async () => {
  const srv = await startServer();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/admin/site', { homeLayout: 'list' }); // these checks use the long product list; the tile home page has its own test (e2e/tiles.js)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-e2e-'));
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Inventory');
  ws.addRow(['item_id', 'category', 'region', 'country', 'denomination', 'year_or_series', 'governor', 'serial_no', 'fancy_type', 'grade', 'qty', 'cost_price', 'selling_price', 'location', 'image', 'notes']);
  ws.addRow(['', 'Banknote', 'Indian', 'India', '10 Rupees', '1986-1990', 'R.N. Malhotra', '78A 000786', '786', 'UNC', 1, 120, 350, 'Album 3', 'IND-000001.jpg', '']);
  ws.addRow(['', 'Coin', 'Indian', 'India', '1 Rupee', '1985', '', '', '', 'XF', 5, 15, 40, 'Box 1', '', '']);
  const xlsx = path.join(tmp, 'stock.xlsx'); fs.writeFileSync(xlsx, Buffer.from(await wb.xlsx.writeBuffer()));
  const img1 = path.join(tmp, 'IND-000001.png'); fs.writeFileSync(img1, require('./photo').bigPhoto());
  const img2 = path.join(tmp, 'IND-000001_2.png'); fs.writeFileSync(img2, require('./photo').bigPhoto(520, 640, [40, 60, 120]));

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
  await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const page = await ctx.newPage();
  const errors = [];
  // a 404 from "send login code" is expected for a new customer (then the register form shows)
  const watch = (p) => {
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(p.url() + ' :: ' + m.text()); });
    p.on('pageerror', (e) => errors.push(p.url() + ' :: PAGEERROR ' + e.message));
    p.on('response', (r) => { if (r.status() >= 400 && !(r.status() === 404 && r.url().endsWith('/api/auth/otp/send'))) errors.push(`${r.status()} ${r.url()}`); });
  };
  watch(page);
  const shot = async (p, name) => { await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/shop-${name}.png` }); };

  // 1. import from Excel with a preview first
  await page.goto(srv.base + '/items');
  await page.getByRole('button', { name: 'Import / photos' }).click();
  await page.getByText('Import items from Excel / CSV').click();
  await page.setInputFiles('input[type=file][accept^=".xlsx"]', xlsx);
  await page.getByRole('button', { name: 'Check file' }).click();
  await page.waitForSelector('text=2 new');
  await shot(page, '01-import-preview');
  await page.getByRole('button', { name: /Import 2 row/ }).click();
  await page.waitForSelector('text=Done:');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.waitForSelector('text=IND-000001');
  await shot(page, '02-items');

  // 2. many photos, matched by file name
  await page.getByRole('button', { name: 'Import / photos' }).click();
  await page.getByText('Add many photos at once').click();
  await page.waitForSelector('text=Choose photos');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Choose photos' }).click()]);
  await chooser.setFiles([img1, img2]);
  await page.waitForSelector('text=Upload 2 photo(s)');
  await shot(page, '03-photo-match');
  await page.getByRole('button', { name: 'Upload 2 photo(s)' }).click();
  await page.waitForSelector('text=2 photo(s) uploaded');

  // 3. manual item with coin / note details
  await page.goto(srv.base + '/items/new');
  await page.getByRole('button', { name: 'Coin / note details' }).click();
  await page.getByLabel('Denomination').fill('2 Annas');
  await page.getByLabel('Year / series').fill('1942');
  await page.getByLabel('Grade').selectOption('VF');
  await page.getByLabel('Sale price').fill('99');
  await page.getByLabel('Opening stock (qty)').fill('2');
  await shot(page, '04-item-form');
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.waitForSelector('text=Published on website');
  await shot(page, '05-item-detail');

  const items = (await owner.get('/api/items?sort=code')).data;
  const note = items.find((i) => i.code === 'IND-000001');
  const coin = items.find((i) => Number(i.stock) >= 2) || note;
  if (note.photo_count !== 2) errors.push('photos by file name: expected 2, got ' + note.photo_count);
  const slug = (await owner.get('/api/business')).data.shop_slug;

  // 4. customer: product page (more products below, multi-select) → cart → quick sign-up → order
  const cctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
  const cp = await cctx.newPage(); watch(cp);
  // the website home page is the shop, with a Login button
  await cp.goto(srv.base + '/');
  await cp.waitForSelector('.store-grid .p-card');
  await cp.waitForSelector('a:has-text("Login")');
  if (await cp.locator('text=Shop now').count()) errors.push('the home page still has a Shop now button');
  if (await cp.locator('.store-hero h1').count()) errors.push('the home page still has the big heading');
  // wishlist: the heart keeps the product on this device
  await cp.getByRole('button', { name: /^Save 1 Rupee.* to wishlist$/ }).first().click();
  await cp.waitForSelector('.store-wish .cart-count');
  // Help and T&C are in the footer
  if (!(await cp.locator('.sf-legal-links a, .store-foot-links a', { hasText: 'Terms' }).count())) errors.push('T&C link missing in the footer');
  await shot(cp, '05b-store-home');
  await cp.goto(`${srv.base}/shop/${slug}/p/${note.id}`);
  await cp.waitForSelector('text=Buy now');
  const og = await cp.$eval('meta[property="og:image"]', (m) => m.content);
  if (!/\/og\/p\/.+\/\d+\.jpg\?v=/.test(og)) errors.push('og:image missing: ' + og);
  else { const r = await fetch(og.replace(/^https?:\/\/[^/]+/, srv.base)); if (r.status !== 200 || r.headers.get('content-type') !== 'image/jpeg') errors.push('og:image not served: ' + r.status); }
  if (await cp.locator('.pb-slider .pb-slide').count() !== 2) errors.push('the note should have a 2-photo slider');
  { // the first photo fits whole in the screen
    const box = await cp.locator('.pb-slide img').first().boundingBox(); const vh = cp.viewportSize().height;
    if (!box || box.y + box.height > vh) errors.push('the first photo is not fully visible: ' + JSON.stringify(box));
  }
  await shot(cp, '06-product');
  await cp.getByRole('button', { name: 'Next photo' }).click();
  await cp.waitForFunction(() => document.querySelector('.pb-zoom')?.textContent.includes('2/2'));
  await shot(cp, '06a-product-photo2');
  await cp.getByRole('button', { name: 'Front', exact: true }).click();
  await cp.waitForFunction(() => document.querySelector('.pb-zoom')?.textContent.includes('1/2'));
  await cp.getByRole('button', { name: 'Zoom front' }).click();
  await cp.waitForSelector('.lightbox');
  await cp.locator('.lightbox .lb-img').dblclick();
  await cp.waitForSelector('.lightbox .lb-img.zoomed');
  await shot(cp, '06c-zoomed');
  await cp.keyboard.press('Escape');
  // close the product: the whole store is behind it; select many products there
  await cp.getByRole('button', { name: 'Back to all products' }).click();
  await cp.waitForSelector('.store-grid .p-card');
  await cp.getByRole('button', { name: /^Add 1 Rupee.* to cart$/ }).first().click();
  await cp.getByRole('button', { name: /^Add 10 Rupees.* to cart$/ }).first().click();
  await cp.waitForSelector('.cart-float');
  await shot(cp, '06b-two-in-cart');
  await cp.goto(`${srv.base}/wishlist`);
  await cp.waitForSelector('.wish-head');
  if (await cp.locator('.p-card').count() !== 1) errors.push('wishlist shows ' + await cp.locator('.p-card').count());
  await shot(cp, '06d-wishlist');
  await cp.goto(`${srv.base}/shop/${slug}/cart`);
  await cp.waitForSelector('text=Your cart');
  // checkout: one form makes the account (by email) and places the order
  await cp.getByLabel('Your name *').fill('Mohan Lal');
  await cp.getByLabel('Mobile number *').fill('9876500000');
  await cp.getByLabel('Email *').fill('buyer@example.com');
  await cp.locator('#addr-pin').fill('302001');
  await cp.waitForFunction(() => document.getElementById('addr-city').value === 'Jaipur');
  await cp.locator('#addr-line').fill('MI Road');
  await cp.locator('#co-pin').fill('482613');
  await shot(cp, '07-checkout');
  await cp.getByRole('button', { name: /^Place order · ₹/ }).click();
  await cp.waitForSelector('text=Order ORD-0001 placed');
  await shot(cp, '08-done');
  await cp.getByRole('link', { name: 'My orders' }).click();
  await cp.waitForSelector('text=Waiting for Sita Coins to confirm');
  await cp.waitForSelector('text=Namaste, Mohan');
  await shot(cp, '09-customer-waiting');

  // 5. the owner makes the invoice (GST + delivery), previews, publishes
  await page.goto(srv.base + '/');
  await page.waitForSelector('text=1 new online order');
  await shot(page, '11-dashboard');
  await page.goto(srv.base + '/orders/1');
  await page.waitForSelector('text=Waiting for your confirmation');
  await page.getByText('Add GST', { exact: true }).click();
  // a new invoice starts with the delivery & handling the buyer saw (site default ₹100)
  if (await page.getByLabel('Delivery charge').inputValue() !== '100') errors.push('invoice did not start with the ₹100 delivery & handling');
  await page.getByRole('button', { name: '₹80' }).click();
  await shot(page, '12a-invoice-editor');
  await page.getByRole('button', { name: 'Preview' }).click();
  await page.waitForSelector('text=Invoice preview');
  await page.waitForSelector('button:has-text("Download")');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Generate invoice' }).click();
  await page.waitForSelector('text=ready – not sent yet');
  await shot(page, '12b-invoice-ready');
  await page.getByRole('button', { name: 'Publish to customer' }).click();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.waitForSelector('text=published');
  await shot(page, '12-order');
  const od = (await owner.get('/api/orders/1')).data;
  // 350 + 40 = 390; GST 18% = 70.2; delivery 80 → 540.2
  if (Math.abs(od.invoice.total - 540.2) > 0.001) errors.push('invoice total ' + od.invoice.total);

  await cp.reload();
  await cp.waitForSelector('text=Invoice INV-');
  await shot(cp, '13-customer-invoice');
  await cp.goto(srv.base + '/account/invoices'); // "Billing & invoices" in the account menu
  await cp.waitForSelector('text=INV-');
  await shot(cp, '13a-portal-invoices');
  await cp.goto(srv.base + '/account/addresses');
  await cp.waitForSelector('.acct-addr');
  const prof = await cp.locator('.acct-addr.def').innerText();
  if (!/MI Road, Jaipur, Rajasthan - 302001/.test(prof)) errors.push('address not saved in the address book: ' + prof);
  await shot(cp, '13b-portal-addresses');
  // next order: the checkout is filled from the account
  await cp.goto(`${srv.base}/shop/${slug}/p/${coin.id}`);
  await cp.getByRole('button', { name: 'Add to cart' }).first().click();
  await cp.goto(`${srv.base}/shop/${slug}/cart`);
  await cp.waitForSelector('text=Delivery details');
  const back = await cp.evaluate(() => ['addr-pin', 'addr-city', 'addr-state', 'addr-line'].map((id) => document.getElementById(id).value).join('|'));
  if (back !== '302001|Jaipur|Rajasthan|MI Road') errors.push('checkout not filled from the account: ' + back);
  // sign out, sign in again with the PIN from the login page (Customer tab)
  await cp.goto(srv.base + '/account/security');
  await cp.locator('.portal-actions').getByRole('button', { name: 'Sign out' }).click(); // top of "My account"
  await cp.locator('.modal, [role=dialog]').getByRole('button', { name: 'Sign out' }).click();
  await cp.waitForSelector('a:has-text("Login")');
  await cp.goto(srv.base + '/login');
  // this phone remembers the customer (they have a PIN): only the PIN is asked; "Use another account" shows the full form
  await cp.waitForSelector('text=Welcome back, Mohan');
  await cp.getByRole('button', { name: 'Use another account' }).click();
  await cp.getByRole('tab', { name: 'PIN' }).click();
  await cp.locator('#ax-login').fill('buyer@example.com');
  await shot(cp, '13c-login-customer');
  await cp.getByRole('button', { name: /Continue with PIN/ }).click();
  await cp.waitForSelector('.ax-dots');
  await cp.keyboard.type('482613');
  await cp.keyboard.press('Enter');
  await cp.waitForSelector('a[aria-label="My account"]');

  // 5b. the deal is not done: the owner cancels from the orders list with a reason; the customer sees it; the owner reopens
  await page.goto(srv.base + '/orders');
  await page.getByRole('button', { name: 'Cancel order ORD-', exact: false }).first().click().catch(async () => { await page.locator('.row-cancel').first().click(); });
  await page.waitForSelector('text=Keep order');
  await page.getByRole('button', { name: 'Payment not received' }).click();
  await shot(page, '14a-cancel-sheet');
  await page.locator('.sheet-foot .btn.danger').click();
  await page.waitForSelector('text=Cancelled: Payment not received');
  await shot(page, '14b-orders-cancelled');
  const oc = (await owner.get('/api/orders/1')).data;
  if (oc.status !== 'cancelled' || oc.cancel_reason !== 'Payment not received') errors.push('cancel from the list: ' + oc.status + ' ' + oc.cancel_reason);
  if (oc.invoice) errors.push('invoice not removed on cancel');
  await cp.goto(srv.base + '/account/orders');
  await cp.waitForSelector('text=Reason: Payment not received');
  await shot(cp, '14c-customer-cancelled');
  await page.goto(srv.base + '/orders/1');
  await page.waitForSelector('text=Order cancelled');
  await page.getByRole('button', { name: 'Reopen order' }).click();
  await page.getByRole('button', { name: 'Reopen', exact: true }).click();
  await page.waitForSelector('text=Waiting for your confirmation');
  if ((await owner.get('/api/orders/1')).data.status !== 'new') errors.push('reopen');

  // 6. a partner registers: no business until the admin approves
  const pp = await browser.newPage({ viewport: { width: 400, height: 860 } });
  pp.on('pageerror', (e) => errors.push('partner page error: ' + e.message));
  await pp.goto(srv.base + '/login');
  await pp.locator('.ax-pill').click();
  await pp.getByRole('button', { name: 'Register as partner' }).click();
  await pp.getByLabel('Full name').fill('Ravi Dealer');
  await pp.getByLabel('Business / shop name').fill('Ravi Coins');
  await pp.getByLabel('Mobile').fill('9811122233');
  await pp.getByLabel('Email address').fill('ravi@example.com');
  await pp.locator('.consent-ok input').check();
  await shot(pp, '15-partner-register');
  await pp.getByRole('button', { name: /send request/ }).click();
  await pp.waitForSelector('text=Verify Email OTP');
  const code = lastCode(srv.mailer, 'ravi@example.com');
  await pp.locator('input').first().click();
  await pp.keyboard.type(code);
  await pp.waitForSelector('text=waiting for approval');
  await shot(pp, '16-partner-waiting');
  if (await pp.evaluate(() => fetch('/api/items', { headers: { 'X-SH': '1' } }).then((r) => r.status)) === 200) errors.push('pending partner can read items');
  await page.goto(srv.base + '/admin');
  await page.waitForSelector('.adm-tile:has-text("Partner requests") .pill:has-text("1")');
  await page.goto(srv.base + '/admin/partners');
  await page.waitForSelector('text=Ravi Coins');
  await shot(page, '17-admin-partners');
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('button', { name: 'Approve & open the business' }).click();
  await page.waitForSelector('text=No requests waiting');
  await pp.goto(srv.base + '/');
  await pp.waitForSelector('text=Ravi Coins', { state: 'attached' });
  if (await pp.evaluate(() => fetch('/api/items', { headers: { 'X-SH': '1' } }).then((r) => r.status)) !== 200) errors.push('approved partner cannot open items');
  await shot(pp, '18-partner-approved');
  await page.goto(srv.base + '/admin/analytics');
  await page.waitForSelector('text=Registrations');
  await shot(page, '14-analytics');

  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'OK: shop flow works without errors');
  if (errors.length) process.exitCode = 1;
  await browser.close(); await srv.stop(); process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
