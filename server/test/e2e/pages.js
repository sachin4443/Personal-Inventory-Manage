/* Browser test (Playwright): run with  DB_PASSWORD=... node test/e2e/pages.js  (needs a local PostgreSQL). */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();
(async () => {
  const srv = await startServer();
  const code = () => { const m = srv.mailer.outbox[srv.mailer.outbox.length - 1]; return /(\d{6})/.exec(m.text)[1]; };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(page.url() + ' :: ' + m.text()); });
  page.on('pageerror', (e) => errors.push(page.url() + ' :: PAGEERROR ' + e.message));
  await page.goto(srv.base + '/');
  await page.waitForSelector('text=Set up 369numis');
  await page.getByLabel('Full name').fill('Ram Kumar');
  await page.getByLabel('Business / shop name').fill('Seetaram Traders');
  await page.getByLabel('Email address').fill('owner@example.com');
  await page.click('text=Verify email & register');
  await page.waitForSelector('text=Verify Email OTP');
  await page.keyboard.type(code());
  await page.waitForSelector('text=Quick Actions', { timeout: 10000 });
  await page.screenshot({ path: OUT + '/01-home.png' });
  // seed via API in page context
  await page.evaluate(async () => {
    const H = { 'X-SH': '1', 'Content-Type': 'application/json' };
    const p = (u, b) => fetch('/api' + u, { method: 'POST', headers: H, body: JSON.stringify(b) }).then((r) => r.json());
    const i1 = await p('/items', { name: 'Basmati Rice 5kg', unit: 'bag', costPrice: 420, salePrice: 499, openingStock: 20, minStock: 5 });
    const i2 = await p('/items', { name: 'Mustard Oil 1L', unit: 'btl', costPrice: 150, salePrice: 175, openingStock: 3, minStock: 5 });
    await p('/txns', { type: 'sale', partyName: 'Mohan Lal', lines: [{ itemId: i1.data.id, qty: 2, rate: 499 }], paid: 500 });
    await p('/txns', { type: 'purchase', partyName: 'Gupta Wholesale', lines: [{ itemId: i2.data.id, qty: 10, rate: 150 }], paid: 0 });
    await p('/expenses', { category: 'Rent', amount: 5000 });
    await p('/reminders', { title: 'Collect from Mohan', dueAt: new Date(Date.now() + 86400e3).toISOString(), amount: 498 });
    // long words must wrap, not widen the page (the Android app zooms the whole page out when anything is wider than the screen)
    await p('/reminders', { title: 'Call https://seetaramhisab.panditbazar.com/shop/seetaram/p/123456789 about the order', note: 'Pay_to_account_123456789012345678901234567890', dueAt: new Date(Date.now() + 2 * 86400e3).toISOString(), amount: 1250000 });
    await p('/items', { name: 'Republic_India_10_Rupees_Fancy_Number_786786_UNC_Bundle_of_100', costPrice: 100, salePrice: 1234567, openingStock: 1 });
    await p('/parties', { name: 'Shree_Ganesh_Numismatic_Traders_Private_Limited_Jaipur', type: 'customer', phone: '9876543210' });
  });
  const routes = ['/', '/items', '/items/1', '/items/new', '/bills', '/bills/new?type=sale', '/bills/1', '/khata', '/khata/1', '/expenses', '/reminders', '/reminders?new=1&party=1&amount=498&title=Collect', '/reports', '/reports/profit', '/reports/stock', '/reports/daybook', '/more', '/notifications', '/categories', '/links', '/activity', '/settings/profile', '/settings/security', '/settings/business', '/settings/team', '/settings/data', '/admin', '/admin?s=signin', '/admin?s=theme', '/admin?s=email', '/admin?s=ai', '/admin?s=system', '/admin/users', '/admin/businesses', '/admin/activity', '/admin/analytics', '/orders', '/my-orders', '/items?show=nophoto', '/items?show=inactive', '/agent', '/agent/new', '/agent/connections', '/agent/descriptions', '/prices'];
  for (const r of routes) {
    await page.goto(srv.base + r);
    await page.waitForTimeout(700);
    const name = r.replace(/[^a-z0-9]+/gi, '_') || 'root';
    const wide = await page.evaluate(() => {
      const W = document.documentElement.clientWidth;
      const out = [];
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.right > W + 1 && r.width > 0 && !el.closest('.chips, .itable-wrap, .hscroll, .table-wrap, .fchips, .sheet, .overlay, .toast-wrap, .seg, .theme-row, .agent-photos')) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')} → ${Math.round(r.right)}px`);
      }
      return out.length ? `wider than the ${W}px screen: ${out.slice(0, 4).join(' | ')}` : null;
    });
    if (wide) errors.push(r + ' :: ' + wide);
    await page.screenshot({ path: OUT + '/r' + name + '.png' });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(srv.base + '/'); await page.waitForTimeout(800); await page.screenshot({ path: OUT + '/desk-home.png' });
  await page.goto(srv.base + '/admin'); await page.waitForTimeout(800); await page.screenshot({ path: OUT + '/desk-admin.png', fullPage: true });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'OK: all pages rendered without errors');
  if (errors.length) process.exitCode = 1;
  await browser.close(); await srv.stop(); process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
