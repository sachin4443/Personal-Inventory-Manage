/*
 * Builds the user guide PDF with real screenshots of the app (demo data, a throw-away test database).
 *   cd server && node ../docs/guide/build-guide.js
 * Needs a local PostgreSQL (same as the tests) and Playwright. Writes:
 *   docs/369numis-User-Guide.pdf  and  web/public/docs/user-guide.pdf (served at /docs/user-guide.pdf after the web build)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const ROOT = path.resolve(__dirname, '..', '..');
const SERVER = path.join(ROOT, 'server');
const { startServer, Client2, register } = require(path.join(SERVER, 'test', 'helpers'));
const { chromium } = require(require.resolve('playwright', { paths: [SERVER, process.cwd()] }));
const ExcelJS = require(require.resolve('exceljs', { paths: [SERVER] }));
const { SECTIONS } = require('./content');

const W = 390; const H = 844;

(async () => {
  const srv = await startServer();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-'));
  const browser = await chromium.launch();

  /* ---------- demo data ---------- */
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sitaram Sharma', '369numis Coins & Notes');
  await owner.put('/api/business', {
    name: '369numis Coins & Notes', address: 'Johari Bazar, Jaipur 302003', phone: '9876543210', whatsapp: '919876543210', email: 'shop@example.com',
    invoicePrefix: 'INV-', purchasePrefix: 'PUR-', currency: '₹', invoiceTerms: 'Thank you! Goods once sold will not be taken back.',
    upiId: 'seetaram@okbank', shopNote: 'Rare Indian & foreign banknotes and coins. Free delivery above ₹999.', shopSlug: 'seetaram'
  });
  for (const c of ['Banknote', 'Coin', 'Set']) await owner.post('/api/categories', { name: c });
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Inventory');
  ws.addRow(['item_id', 'category', 'region', 'country', 'denomination', 'year_or_series', 'governor', 'serial_no', 'fancy_type', 'grade', 'qty', 'cost_price', 'selling_price', 'location', 'image', 'notes']);
  const rows = [
    ['Banknote', 'Indian', 'India', '10 Rupees', '1986-1990', 'R.N. Malhotra', '78A 000786', '786', 'UNC', 1, 120, 350, 'Album 3, Page 2'],
    ['Banknote', 'Indian', 'India', '100 Rupees', '1996', 'C. Rangarajan', '5AB 123456', 'Ladder', 'AU', 1, 400, 950, 'Album 1, Page 8'],
    ['Banknote', 'British India', 'India', '1 Rupee', '1940', 'Other / Not applicable', 'K/70 123123', 'Repeater', 'XF', 1, 900, 1800, 'Album 5'],
    ['Coin', 'Indian', 'India', '1 Rupee', '1985', '', '', '', 'XF', 12, 15, 40, 'Box 1'],
    ['Coin', 'British India', 'India', '1/4 Anna', '1939', '', '', '', 'VF', 6, 30, 75, 'Box 2'],
    ['Banknote', 'Foreign', 'Nepal', '10 Rupees', '2002', 'Other / Not applicable', 'AB 777777', 'Solid', 'UNC', 1, 60, 220, 'Album 7'],
    ['Coin', 'Foreign', 'USA', '1 Cent', '1990', '', '', '', 'XF', 8, 10, 30, 'Box 3']
  ];
  rows.forEach((r) => ws.addRow(['', ...r, '', '']));
  const xlsx = path.join(tmp, 'Stock-December.xlsx');
  fs.writeFileSync(xlsx, Buffer.from(await wb.xlsx.writeBuffer()));
  const fd0 = new FormData(); fd0.append('file', new Blob([fs.readFileSync(xlsx)]), 'stock.xlsx');
  await owner.post('/api/data/import/items', fd0);
  const items = (await owner.get('/api/items?sort=code')).data;
  // sub categories
  const cats = (await owner.get('/api/categories')).data;
  const catId = (n) => cats.find((c) => c.name === n).id;
  const rep = (await owner.post('/api/categories', { name: 'Republic India', parentId: catId('Banknote') })).data;
  await owner.post('/api/categories', { name: 'Fancy number', parentId: catId('Banknote') });
  const bic = (await owner.post('/api/categories', { name: 'British India', parentId: catId('Coin') })).data;
  await owner.post('/api/items/bulk-update', { ids: items.filter((i) => /^IND-/.test(i.code)).map((i) => i.id), set: { subcategoryId: rep.id } });
  await owner.post('/api/items/bulk-update', { ids: items.filter((i) => /^INBC-/.test(i.code)).map((i) => i.id), set: { subcategoryId: bic.id } });

  // photos: drawn notes/coins
  const art = await browser.newPage({ viewport: { width: 640, height: 320 }, deviceScaleFactor: 1 });
  const colors = { '10 Rupees': ['#7a4b9c', '#c9a6e0'], '100 Rupees': ['#3a6f8f', '#a9d3ea'], '1 Rupee': ['#5b7d3a', '#cfe3b5'], '1/4 Anna': ['#8c6a2f', '#e8d3a2'], '1 Cent': ['#9a5a34', '#e7b48f'] };
  async function picture(it, back) {
    const [c1, c2] = colors[it.denomination] || ['#555', '#ccc'];
    const coin = /coin/i.test(it.category);
    await art.setContent(`<body style="margin:0;display:grid;place-items:center;height:320px;background:#f4f1ea;font-family:DejaVu Serif,serif">
      ${coin
    ? `<div style="width:270px;height:270px;border-radius:50%;background:radial-gradient(circle at 35% 30%,${c2},${c1});box-shadow:0 8px 20px rgba(0,0,0,.35),inset 0 0 0 10px rgba(255,255,255,.25);display:grid;place-items:center;color:#fff;text-align:center">
          <div><div style="font-size:22px;letter-spacing:2px">${it.country.toUpperCase()}</div><div style="font-size:46px;font-weight:bold">${it.denomination}</div><div style="font-size:24px">${it.year_series}</div></div></div>`
    : `<div style="width:600px;height:280px;border-radius:10px;background:linear-gradient(135deg,${c1},${c2});box-shadow:0 8px 20px rgba(0,0,0,.3);position:relative;color:#fff;overflow:hidden">
          <div style="position:absolute;inset:14px;border:3px solid rgba(255,255,255,.55);border-radius:6px"></div>
          <div style="position:absolute;left:36px;top:30px;font-size:22px;letter-spacing:3px">${it.region === 'Foreign' ? 'NEPAL RASTRA BANK' : 'RESERVE BANK OF INDIA'}</div>
          <div style="position:absolute;left:36px;top:80px;font-size:64px;font-weight:bold">${back ? 'Back' : it.denomination}</div>
          <div style="position:absolute;left:36px;bottom:34px;font-size:22px;font-family:monospace;background:rgba(0,0,0,.25);padding:4px 10px;border-radius:4px">${it.serial_no || ''}</div>
          <div style="position:absolute;right:46px;top:60px;width:150px;height:150px;border-radius:50%;background:rgba(255,255,255,.28)"></div>
          <div style="position:absolute;right:40px;bottom:30px;font-size:20px">${it.year_series}</div></div>`}</body>`);
    return art.screenshot({ type: 'jpeg', quality: 85 });
  }
  for (const it of items) {
    if (it.code === 'FOR-000001') continue; // one item left without a photo for the guide
    for (const back of /banknote/i.test(it.category) ? [false, true] : [false]) {
      const buf = await picture(it, back);
      const fd = new FormData();
      fd.append('file', new Blob([buf], { type: 'image/jpeg' }), `${it.code}${back ? '_2' : ''}.jpg`);
      fd.append('thumb', new Blob([buf], { type: 'image/jpeg' }), 'thumb.jpg');
      fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id)); fd.append('kind', 'photo');
      await owner.post('/api/files', fd);
    }
  }
  const by = (code) => items.find((i) => i.code === code);
  const today = new Date().toISOString().slice(0, 10);
  await owner.post('/api/parties', { name: 'Gupta Numismatics', type: 'vendor', phone: '9811122233', openingBalance: -2000 });
  await owner.post('/api/txns', { type: 'purchase', partyName: 'Gupta Numismatics', lines: [{ itemId: by('INC-000001').id, qty: 10, rate: 15 }], paid: 0, date: today });
  await owner.post('/api/txns', { type: 'sale', partyName: 'Ramesh Jain', lines: [{ itemId: by('INB-000001').id, qty: 1, rate: 1800 }, { itemId: by('INC-000001').id, qty: 2, rate: 40 }], paid: 1000, date: today });
  await owner.post('/api/expenses', { category: 'Packing', amount: 350, note: 'Bubble wrap, covers' });
  await owner.post('/api/expenses', { category: 'Transport', amount: 220, note: 'Courier' });
  await owner.post('/api/reminders', { title: 'Collect balance from Ramesh Jain', dueAt: new Date(Date.now() + 2 * 86400e3).toISOString(), amount: 880 });
  await owner.put(`/api/items/${by('FOC-000001').id}`, { active: false });

  // a shop customer orders, and a few visits are counted
  const cust = new Client2(srv.base);
  await cust.post('/api/auth/customer/register', { email: 'mohan@example.com', name: 'Mohan Lal', phone: '9876500000', address: '12, MI Road, Jaipur 302001', pin: '482613' });
  await cust.post('/api/shop/seetaram/orders', { lines: [{ itemId: by('IND-000001').id, qty: 1 }, { itemId: by('INBC-000001').id, qty: 2 }], name: 'Mohan Lal', phone: '9876500000', address: '12, MI Road, Jaipur 302001', note: 'Please pack well' });
  // the owner makes order 1's invoice (GST 18% + delivery) and publishes it; order 2 waits
  await owner.post('/api/orders/1/invoice', { lines: [{ itemId: by('IND-000001').id, qty: 1, rate: 350 }, { itemId: by('INBC-000001').id, qty: 2, rate: 75 }], taxType: 'gst', taxPercent: 18, delivery: 80 });
  await owner.post('/api/orders/1/invoice/publish', {});
  const cust2 = new Client2(srv.base);
  await cust2.post('/api/auth/customer/register', { email: 'sunita@example.com', name: 'Sunita Verma', phone: '9811000222' });
  await cust2.post('/api/shop/seetaram/orders', { lines: [{ itemId: by('IND-000002').id, qty: 1 }, { itemId: by('INC-000001').id, qty: 3 }], name: 'Sunita Verma', phone: '9811000222', address: '45, Civil Lines, Ajmer 305001' });
  // a dealer asks to become a partner: waits for the admin's approval
  const dealer = new Client2(srv.base);
  await register(srv, dealer, 'vikas@example.com', 'Vikas Agarwal', 'Agarwal Coin House');
  for (const [ref, p] of [['https://www.facebook.com/', '/shop/seetaram'], ['https://instagram.com/', `/shop/seetaram/p/${by('IND-000002').id}`], ['', '/shop/seetaram'], ['https://google.com/', '/login']]) {
    await new Client2(srv.base).post('/api/track', { path: p, ref });
  }

  /* ---------- screenshots ---------- */
  const shots = {};
  const ctxOpts = { viewport: { width: W, height: H }, deviceScaleFactor: 2 };
  const ownerCtx = await browser.newContext(ctxOpts);
  await ownerCtx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const page = await ownerCtx.newPage();
  async function snap(name, url, prep) {
    if (url) { await page.goto(srv.base + url); await page.waitForLoadState('networkidle'); }
    if (prep) await prep(page);
    await page.waitForTimeout(500);
    shots[name] = (await page.screenshot({ type: 'jpeg', quality: 72 })).toString('base64');
  }
  const p2 = async (ctx, name, url, prep) => {
    const pg = await ctx.newPage(); await pg.goto(srv.base + url); await pg.waitForLoadState('networkidle');
    if (prep) await prep(pg);
    await pg.waitForTimeout(500);
    shots[name] = (await pg.screenshot({ type: 'jpeg', quality: 72 })).toString('base64');
    await pg.close();
  };

  const anon = await browser.newContext(ctxOpts);
  await p2(anon, 'login-customer', '/login', async (pg) => {
    await pg.locator('#ax-login').fill('mohan@example.com');
  });
  await p2(anon, 'register', '/login', async (pg) => {
    if (await pg.locator('.ax-pill').count()) await pg.locator('.ax-pill').click();
    await pg.locator('#ax-login').fill('sitaram@example.com');
  });
  // a phone that knows the account: only the PIN is asked
  const known = await browser.newContext(ctxOpts);
  await known.addInitScript(() => { localStorage.setItem('sh_last_email', 'sitaram@example.com'); localStorage.setItem('sh_last_name', 'Sitaram Sharma'); localStorage.setItem('sh_last_pin', '1'); });
  await p2(known, 'quick-pin', '/login', async (pg) => { await pg.waitForSelector('text=Welcome back'); });
  await known.close();
  await p2(anon, 'partner-register', '/login', async (pg) => {
    if (await pg.locator('.ax-pill').count()) await pg.locator('.ax-pill').click();
    await pg.getByRole('button', { name: 'Register as partner' }).click();
    await pg.getByLabel('Full name').fill('Vikas Agarwal');
    await pg.getByLabel('Business / shop name').fill('Agarwal Coin House');
  });
  await snap('home', '/');
  await snap('profile', '/settings/profile');
  await snap('items', '/items');
  await snap('item-form', '/items/new', async (pg) => {
    await pg.getByLabel('Category', { exact: true }).selectOption({ label: 'Banknote' });
    await pg.getByLabel('Sub category').selectOption({ label: 'Republic India' });
    await pg.getByRole('button', { name: 'Coin / note details' }).click();
    await pg.getByLabel('Region').selectOption('Indian');
    await pg.getByLabel('Country').fill('India');
    await pg.getByLabel('Denomination').fill('20 Rupees');
    await pg.getByLabel('Year / series').fill('2002');
    await pg.getByLabel('Grade').selectOption('UNC');
    await pg.getByText('Coin / note details').scrollIntoViewIfNeeded();
  });
  await snap('item-detail', `/items/${by('IND-000001').id}`);
  await snap('item-detail-2', null, async (pg) => { await pg.getByText('Published on website').scrollIntoViewIfNeeded(); });
  await snap('import-menu', '/items', async (pg) => { await pg.getByRole('button', { name: 'Import / photos' }).click(); });
  await snap('import-sheet', null, async (pg) => { await pg.getByText('Import items from Excel / CSV').click(); });
  // preview with a file that has one new and one existing row
  const wb2 = new ExcelJS.Workbook(); const ws2 = wb2.addWorksheet('Inventory');
  ws2.addRow(['item_id', 'category', 'region', 'country', 'denomination', 'year_or_series', 'governor', 'serial_no', 'fancy_type', 'grade', 'qty', 'cost_price', 'selling_price']);
  ws2.addRow(['', 'Banknote', 'Indian', 'India', '50 Rupees', '1997', 'Bimal Jalan', '', '', 'UNC', 1, 150, 400]);
  ws2.addRow(['IND-000001', 'Banknote', 'Indian', 'India', '10 Rupees', '1986-1990', '', '', '', 'UNC', 1, 120, 375]);
  const x2 = path.join(tmp, 'new-stock.xlsx'); fs.writeFileSync(x2, Buffer.from(await wb2.xlsx.writeBuffer()));
  await snap('import-preview', null, async (pg) => {
    await pg.setInputFiles('input[type=file][accept^=".xlsx"]', x2);
    await pg.getByRole('tab', { name: 'Update it' }).click();
    await pg.getByRole('button', { name: 'Check file' }).click();
    await pg.waitForSelector('text=Preview');
  });
  await snap('photo-match', '/items?show=nophoto', async (pg) => {
    await pg.getByRole('button', { name: 'Import / photos' }).click();
    await pg.getByText('Add many photos at once').click();
    const img = path.join(tmp, 'FOR-000001.jpg'); fs.writeFileSync(img, await picture(by('FOR-000001'), false));
    const other = path.join(tmp, 'IMG_2041.jpg'); fs.writeFileSync(other, await picture(by('FOR-000001'), false));
    const [ch] = await Promise.all([pg.waitForEvent('filechooser'), pg.getByRole('button', { name: 'Choose photos' }).click()]);
    await ch.setFiles([img, other]);
    await pg.waitForSelector('text=Upload 1 photo(s)');
  });
  await snap('items-filter', '/items', async (pg) => {
    await pg.getByRole('button', { name: 'Filters' }).click();
    await pg.waitForSelector('text=Date added');
    await pg.getByRole('button', { name: '₹100–500' }).click();
    await pg.waitForTimeout(400);
  });
  await snap('items-filter-2', null, async (pg) => {
    await pg.getByText('Date added').scrollIntoViewIfNeeded();
  });
  await snap('items-table', '/items', async (pg) => {
    await pg.evaluate(() => localStorage.setItem('sh_items_view', 'table'));
    await pg.reload(); await pg.waitForSelector('.itable');
  });
  await page.evaluate(() => localStorage.removeItem('sh_items_view'));
  await snap('categories', '/categories', async (pg) => { await pg.waitForSelector('text=Republic India'); });
  await snap('items-select', '/items?show=all', async (pg) => {
    await pg.getByRole('button', { name: 'Select' }).click();
    await pg.getByText('1 Cent').click(); await pg.getByText('1 Rupee · India · 1985').click();
  });
  const sale = (await owner.get('/api/txns?type=sale')).data.find((t) => t.payment_mode !== 'online order');
  await snap('bills', '/bills');
  await snap('bill-detail', `/bills/${sale.id}`);
  await snap('bill-new', '/bills/new?type=sale');
  await snap('khata', '/khata');
  await snap('expenses', '/expenses');
  await snap('reminders', '/reminders');
  await snap('reports', '/reports');
  await snap('business-shop', '/settings/business', async (pg) => { await pg.getByText('Shop is open').scrollIntoViewIfNeeded(); });
  await snap('orders', '/orders');
  await snap('order-detail', '/orders/1', async (pg) => { await pg.getByText('Invoice INV-').first().scrollIntoViewIfNeeded(); });
  await snap('order-new', '/orders/2', async (pg) => {
    await pg.getByText('Add GST', { exact: true }).click();
    // delivery & handling is already on (the shop's ₹100 default); pick ₹80
    await pg.getByRole('button', { name: '₹80' }).click();
    await pg.getByText('Add GST', { exact: true }).scrollIntoViewIfNeeded();
  });
  await snap('order-new-top', '/orders/2');
  await snap('order-cancel', '/orders/2', async (pg) => {
    await pg.getByRole('button', { name: 'Deal not done? Cancel this order' }).click();
    await pg.getByRole('button', { name: 'Payment not received' }).click();
  });
  await page.keyboard.press('Escape');
  // the invoice PDF itself, as a picture
  {
    const od = (await owner.get('/api/orders/1')).data;
    const r = await owner.get(`/api/txns/${od.invoice.id}/pdf`, { raw: true });
    const pf = path.join(tmp, 'inv.pdf'); fs.writeFileSync(pf, r.buf);
    require('child_process').execFileSync('pdftoppm', ['-r', '110', '-jpeg', '-f', '1', '-l', '1', '-singlefile', pf, path.join(tmp, 'inv')]);
    shots['invoice-pdf'] = fs.readFileSync(path.join(tmp, 'inv.jpg')).toString('base64');
  }
  await snap('notifications', '/notifications');
  await snap('analytics', '/admin/analytics');
  await snap('data', '/settings/data', async (pg) => { await pg.getByText('Import & export').scrollIntoViewIfNeeded(); });
  await snap('more', '/more');
  await snap('admin', '/admin');
  await snap('admin-partners', '/admin/partners', async (pg) => { await pg.waitForSelector('text=Agarwal Coin House'); });

  // AI Agent
  await snap('agent-home', '/agent');
  await snap('agent-editor', '/agent/new?auto=1', async (pg) => {
    await pg.waitForFunction(() => document.querySelector('textarea')?.value.includes('/shop/'));
    await pg.waitForFunction(() => !document.querySelector('.agent-busy'));
    await pg.locator('input[placeholder="NEW · RARE · SALE"]').fill('RARE');
    await pg.waitForTimeout(2600); // the toast goes away
  });
  await snap('agent-themes', null, async (pg) => { await pg.locator('.theme-row').scrollIntoViewIfNeeded(); await pg.evaluate(() => window.scrollBy(0, 120)); });
  await snap('agent-ai', null, async (pg) => {
    await pg.getByRole('button', { name: 'Write with AI' }).click();
    await pg.getByRole('dialog').getByRole('button', { name: 'Festive' }).click();
    await pg.getByLabel('Occasion (optional)').fill('Independence Day');
  });
  await page.getByRole('button', { name: 'Write it' }).click();
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  await snap('agent-when', null, async (pg) => {
    const t = new Date(Date.now() + 40 * 60e3); t.setMinutes(t.getMinutes() - t.getTimezoneOffset());
    await pg.locator('input[type="datetime-local"]').fill(t.toISOString().slice(0, 16));
    await pg.getByText('Where & when').scrollIntoViewIfNeeded();
  });
  await page.getByRole('button', { name: 'Schedule' }).click();
  await page.waitForURL(/\/agent\/\d+$/);
  await snap('agent-detail', null, async (pg) => { await pg.waitForSelector('text=Waiting approval'); await pg.waitForTimeout(2500); await pg.getByRole('button', { name: 'Approve' }).scrollIntoViewIfNeeded(); });
  await snap('agent-connect', '/agent/connections');
  // partners & plans
  await owner.post('/api/admin/plans', { name: 'Starter', price: 499, days: 30, maxProducts: 100, features: 'Own shop page with logo\nProducts on the home page', sort: 1 });
  await owner.post('/api/admin/plans', { name: 'Pro', price: 3999, days: 365, maxProducts: 0, features: 'Unlimited products\nAI posts on Facebook & Instagram\nTop of the home page', highlight: true, sort: 2 });
  await snap('market-admin', '/admin/market', async (pg) => { await pg.waitForSelector('.ma-preview'); await pg.waitForTimeout(800); });
  await snap('market-plans', '/admin/market/plans', async (pg) => { await pg.waitForSelector('.plan-card'); });
  await snap('market-report', '/admin/market/report', async (pg) => { await pg.waitForSelector('.rep-table'); });
  { const anon = await browser.newContext(ctxOpts); await p2(anon, 'become-partner', '/partner', async (pg) => { await pg.waitForSelector('.plan-card'); await pg.locator('.section-title', { hasText: 'Plans' }).scrollIntoViewIfNeeded(); }); await anon.close(); }
  // offers + festival pop-up
  await owner.put('/api/business/offer', { on: true, pct: 10, label: 'Diwali sale' });
  await owner.put('/api/items/' + by('IND-000002').id, { discountPct: 15 });
  await snap('offers', '/settings/offers', async (pg) => { await pg.waitForSelector('.offer-card'); });
  await owner.put('/api/admin/festival/image', { image: 'data:image/png;base64,' + require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'server', 'assets', 'brand', 'logo.png')).toString('base64') });
  await owner.put('/api/admin/festival', { on: true, title: 'Diwali Dhamaka', text: 'Extra 10% off on every note and coin', code: 'DIWALI', endsAt: new Date(Date.now() + 3 * 864e5).toISOString() });
  await snap('festival-admin', '/admin?s=festival');
  { const v = await browser.newContext(ctxOpts); await p2(v, 'festival-home', '/', async (pg) => { await pg.waitForSelector('.fest-card'); await pg.waitForTimeout(600); }); await v.close(); }
  await owner.put('/api/admin/festival', { on: false, title: 'Diwali Dhamaka' });
  await snap('admin-agent', '/admin?s=ai', async (pg) => { await pg.evaluate(() => window.scrollBy(0, 300)); });
  {
    const m = srv.mailer.outbox.filter((x) => /Approve post/.test(x.subject)).pop();
    const link = /https?:\/\/[^"]+\/approve-post\/[a-f0-9]{48}/.exec(m.html)[0].replace(/^https?:\/\/[^/]+/, '');
    const vis = await browser.newContext(ctxOpts);
    await p2(vis, 'agent-approve', link, async (pg) => { await pg.waitForFunction(() => document.querySelector('img.agent-canvas')?.naturalWidth > 0); });
    await vis.close();
  }

  const visitor = await browser.newContext(ctxOpts);
  await p2(visitor, 'shop', '/');
  await p2(visitor, 'product', `/shop/seetaram/p/${by('IND-000002').id}`);
  await p2(visitor, 'more-products', '/', async (pg) => {
    await pg.getByRole('button', { name: /^Add 1\/4 Anna.* to cart$/ }).first().click();
    await pg.getByRole('button', { name: /^Add 1 Rupee · India · 1985.* to cart$/ }).first().click();
    await pg.getByRole('button', { name: /^Save 1\/4 Anna.* to wishlist$/ }).first().click();
    await pg.waitForSelector('.cart-float');
    await pg.getByRole('button', { name: /^Remove 1\/4 Anna.* from wishlist$/ }).first().scrollIntoViewIfNeeded();
  });
  // IND-000002 is held by Sunita's sample order (one piece), so Buy now is shown on a coin that is still in stock
  await p2(visitor, 'cart-login', `/shop/seetaram/p/${by('INC-000001').id}`, async (pg) => {
    await pg.getByRole('button', { name: 'Buy now' }).first().click();
    await pg.waitForSelector('text=Checkout');
    await pg.getByLabel('Your name *').fill('Rakesh Gupta');
    await pg.getByLabel('Mobile number *').fill('9829012345');
    await pg.getByLabel('Email *').fill('rakesh@gmail.com');
    await pg.locator('#addr-pin').fill('324002');
    await pg.waitForFunction(() => document.getElementById('addr-city').value !== '', null, { timeout: 5000 }).catch(() => {});
    await pg.locator('#addr-line').fill('22, Station Road');
    await pg.getByText('Checkout', { exact: true }).scrollIntoViewIfNeeded();
  });
  const custCtx = await browser.newContext(ctxOpts);
  await custCtx.addCookies([{ name: 'sh_session', value: cust.cookie.split('=')[1], url: srv.base }]);
  await p2(custCtx, 'checkout', `/shop/seetaram/p/${by('INC-000001').id}`, async (pg) => {
    await pg.getByRole('button', { name: 'Buy now' }).first().click();
    await pg.waitForSelector('text=Delivery details');
    await pg.getByText('Delivery details').scrollIntoViewIfNeeded();
  });
  await p2(custCtx, 'customer-home', '/account/orders', async (pg) => { await pg.waitForSelector('text=Invoice INV-'); });
  await p2(custCtx, 'portal-invoices', '/account/invoices', async (pg) => { await pg.waitForSelector('text=INV-'); });
  await p2(custCtx, 'portal-menu', '/account', async (pg) => { await pg.locator('text=Billing & invoices').locator('visible=true').first().waitFor(); });
  await p2(custCtx, 'portal-profile', '/account/profile', async (pg) => { await pg.waitForSelector('text=These fill the checkout for your next order.'); });
  await p2(custCtx, 'portal-addresses', '/account/addresses', async (pg) => { await pg.waitForSelector('.acct-addr'); });
  const dealerCtx = await browser.newContext(ctxOpts);
  await dealerCtx.addCookies([{ name: 'sh_session', value: dealer.cookie.split('=')[1], url: srv.base }]);
  await p2(dealerCtx, 'partner-waiting', '/account', async (pg) => { await pg.waitForSelector('text=waiting for approval'); });
  const cust2Ctx = await browser.newContext(ctxOpts);
  await cust2Ctx.addCookies([{ name: 'sh_session', value: cust2.cookie.split('=')[1], url: srv.base }]);
  await p2(cust2Ctx, 'customer-waiting', '/account/orders', async (pg) => { await pg.waitForSelector('text=Waiting for'); });

  /* ---------- HTML → PDF ---------- */
  const img = (n, cap) => (shots[n] ? `<figure><img src="data:image/jpeg;base64,${shots[n]}"><figcaption>${cap || ''}</figcaption></figure>` : '');
  // the same file the app serves at /brand/logo.png and builds the favicons from (one shared asset, so the guide never drifts)
  const logo = fs.readFileSync(path.join(ROOT, 'server', 'assets', 'brand', 'logo.png')).toString('base64');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>369numis – User Guide</title><style>
    @page { size: A4; margin: 14mm 13mm 16mm; }
    body { font-family: 'DejaVu Sans', Arial, sans-serif; color: #1c2434; font-size: 10.6pt; line-height: 1.5; }
    h1 { color: #1F4FD8; font-size: 22pt; margin: 0 0 4mm; }
    h2 { color: #fff; background: #1F4FD8; padding: 2.4mm 4mm; border-radius: 3mm; font-size: 14pt; margin: 0 0 4mm; page-break-after: avoid; }
    h3 { color: #1F4FD8; font-size: 11.5pt; margin: 4mm 0 1.5mm; page-break-after: avoid; }
    section { page-break-before: always; }
    .cover { text-align: center; padding-top: 28mm; }
    .cover img.logo { width: 60mm; }
    .cover .sub { font-size: 13pt; color: #4b5563; }
    .box { background: #EEF3FF; border-left: 4px solid #1F4FD8; padding: 2.5mm 4mm; border-radius: 2mm; margin: 3mm 0; }
    .warn { background: #FFF6E5; border-left-color: #E8740C; }
    .two { display: flex; gap: 6mm; align-items: flex-start; page-break-inside: avoid; margin-bottom: 4mm; }
    .two .text { flex: 1; }
    figure { margin: 0; width: 58mm; flex: none; text-align: center; page-break-inside: avoid; }
    figure img { width: 58mm; border: 1px solid #d5dbe6; border-radius: 3mm; box-shadow: 0 1mm 3mm rgba(0,0,0,.12); }
    figcaption { font-size: 8.5pt; color: #6b7280; margin-top: 1mm; }
    .pics { display: flex; gap: 5mm; flex-wrap: wrap; justify-content: center; margin: 3mm 0; page-break-inside: avoid; }
    ol, ul { margin: 1mm 0 2mm; padding-left: 6mm; } li { margin: .6mm 0; }
    table { border-collapse: collapse; width: 100%; font-size: 9.5pt; margin: 2mm 0; } td, th { border: 1px solid #d5dbe6; padding: 1.4mm 2mm; text-align: left; vertical-align: top; } th { background: #EEF3FF; }
    .toc li { margin: 1.2mm 0; font-size: 11pt; }
    code { background: #f1f3f7; padding: 0 1.2mm; border-radius: 1mm; font-size: 9.5pt; }
  </style></head><body>
  <div class="cover"><img class="logo" src="data:image/png;base64,${logo}"><h1>369numis</h1><div class="sub">User Guide – kaise use karein (Hinglish)</div>
    <p style="margin-top:8mm">Website: <b>https://369numis.shop</b> · Android app: More → Android app</p>
    <div class="toc" style="text-align:left;max-width:120mm;margin:12mm auto 0"><b>Is guide mein</b><ol>${SECTIONS.map((s) => `<li>${s.title}</li>`).join('')}</ol></div>
    <p style="color:#6b7280;font-size:9pt;margin-top:10mm">Version 2.1 · ${new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</p></div>
  ${SECTIONS.map((s, i) => `<section><h2>${i + 1}. ${s.title}</h2>${s.html(img)}</section>`).join('\n')}
  </body></html>`;
  const pdfPage = await browser.newPage();
  await pdfPage.setContent(html, { waitUntil: 'load' });
  const pdf = await pdfPage.pdf({ format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<div></div>',
    footerTemplate: '<div style="font-size:8px;color:#888;width:100%;text-align:center;font-family:DejaVu Sans">369numis – User Guide · page <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    margin: { top: '14mm', bottom: '16mm', left: '13mm', right: '13mm' } });
  const out1 = path.join(ROOT, 'docs', '369numis-User-Guide.pdf');
  const out2 = path.join(ROOT, 'web', 'public', 'docs', 'user-guide.pdf');
  fs.mkdirSync(path.dirname(out2), { recursive: true });
  fs.writeFileSync(out1, pdf); fs.writeFileSync(out2, pdf);
  if (process.env.GUIDE_HTML) fs.writeFileSync(process.env.GUIDE_HTML, html);
  console.log(`User guide: ${out1} (${Math.round(pdf.length / 1024)} KB, ${Object.keys(shots).length} screenshots)`);
  await browser.close(); await srv.stop(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
