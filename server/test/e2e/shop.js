/* Browser test of the shop features: Excel import, item form, photos by file name, shop → cart → customer register → order → owner sees it.
   Run: node test/e2e/shop.js  (needs a local PostgreSQL). Screenshots go to $SHOTS (default: the temp folder). */
const path = require('path');
const fs = require('fs');
const os = require('os');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const ExcelJS = require('exceljs');
const OUT = process.env.SHOTS || os.tmpdir();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAHklEQVR42mP4z8DAQAkGMWiCYAqGRwEMg0YBDAMAo0wL9WuQ8+0AAAAASUVORK5CYII=', 'base64');

(async () => {
  const srv = await startServer();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-e2e-'));
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Inventory');
  ws.addRow(['item_id', 'category', 'region', 'country', 'denomination', 'year_or_series', 'governor', 'serial_no', 'fancy_type', 'grade', 'qty', 'cost_price', 'selling_price', 'location', 'image', 'notes']);
  ws.addRow(['', 'Banknote', 'Indian', 'India', '10 Rupees', '1986-1990', 'R.N. Malhotra', '78A 000786', '786', 'UNC', 1, 120, 350, 'Album 3', 'IND-000001.jpg', '']);
  ws.addRow(['', 'Coin', 'Indian', 'India', '1 Rupee', '1985', '', '', '', 'XF', 5, 15, 40, 'Box 1', '', '']);
  const xlsx = path.join(tmp, 'stock.xlsx'); fs.writeFileSync(xlsx, Buffer.from(await wb.xlsx.writeBuffer()));
  const img1 = path.join(tmp, 'IND-000001.png'); fs.writeFileSync(img1, PNG);
  const img2 = path.join(tmp, 'IND-000001_2.png'); fs.writeFileSync(img2, PNG);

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
  if (note.photo_count !== 2) errors.push('photos by file name: expected 2, got ' + note.photo_count);
  const slug = (await owner.get('/api/business')).data.shop_slug;

  // 4. customer: product page (more products below, multi-select) → cart → quick sign-up → order
  const cctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
  const cp = await cctx.newPage(); watch(cp);
  // the website home page is the shop, with a Login button
  await cp.goto(srv.base + '/');
  await cp.waitForSelector('text=Shop now');
  await cp.waitForSelector('a:has-text("Login")');
  await shot(cp, '05b-store-home');
  await cp.goto(`${srv.base}/shop/${slug}/p/${note.id}`);
  await cp.waitForSelector('text=Buy now');
  const og = await cp.$eval('meta[property="og:image"]', (m) => m.content);
  if (!/\/api\/shop\/.+\/photo\/\d+\?full=1/.test(og)) errors.push('og:image missing: ' + og);
  if (await cp.locator('.pb-stack.n2 .pb-photo').count() !== 2) errors.push('both photos of the note should show together');
  await shot(cp, '06-product');
  await cp.getByRole('button', { name: 'Zoom photo 2' }).click();
  await cp.waitForSelector('.lightbox');
  await cp.keyboard.press('Escape');
  // close the product: the whole store is behind it; select many products there
  await cp.getByRole('button', { name: 'Back to all products' }).click();
  await cp.waitForSelector('text=Shop now');
  await cp.getByRole('button', { name: /^Select 1 Rupee/ }).click();
  await cp.getByRole('button', { name: /^Select 10 Rupees/ }).click();
  await cp.waitForSelector('text=2 selected');
  await shot(cp, '06b-select');
  await cp.getByRole('button', { name: 'Buy all' }).click();
  await cp.waitForSelector('text=Your cart');
  await cp.getByLabel('Your name *').fill('Mohan Lal');
  await cp.getByLabel('Mobile number *').fill('9876500000');
  await cp.getByLabel('Email *').fill('buyer@example.com');
  await shot(cp, '07a-signup');
  await cp.getByRole('button', { name: 'Continue' }).click();
  await cp.waitForSelector('text=Delivery details');
  await cp.getByLabel('Full address with PIN code *').fill('MI Road, Jaipur 302001');
  await shot(cp, '07-checkout');
  await cp.getByRole('button', { name: /Place order/ }).click();
  await cp.waitForSelector('text=Order ORD-0001 placed');
  await shot(cp, '08-done');
  await cp.getByRole('link', { name: 'My orders' }).click();
  await cp.waitForSelector('text=Waiting for Sita Coins to confirm');
  await shot(cp, '09-customer-waiting');

  // 5. the owner makes the invoice (GST + delivery), previews, publishes
  await page.goto(srv.base + '/');
  await page.waitForSelector('text=1 new online order');
  await shot(page, '11-dashboard');
  await page.goto(srv.base + '/orders/1');
  await page.waitForSelector('text=Waiting for your confirmation');
  await page.getByText('Add GST', { exact: true }).click();
  await page.getByText('Delivery charge', { exact: true }).click();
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
  await page.goto(srv.base + '/admin/analytics');
  await page.waitForSelector('text=Registrations');
  await shot(page, '14-analytics');

  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'OK: shop flow works without errors');
  if (errors.length) process.exitCode = 1;
  await browser.close(); await srv.stop(); process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
