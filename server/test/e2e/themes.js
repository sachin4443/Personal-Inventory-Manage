/* Visual regression of the brand themes: every page × theme × light / dark × phone / computer.
   Run:  DB_PASSWORD=... SHOTS=/some/dir node test/e2e/themes.js   (needs a local PostgreSQL)
   THEMES=heritage,luxe and MODES=dark to check only some;  QUICK=1  for the phone in light mode only.
   Checks on every page: no script errors, nothing wider than the phone screen, and every visible button
   and heading readable (text / background contrast). Screenshots go to SHOTS/<theme>-<mode>-<device>/. */
const path = require('path');
const fs = require('fs');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();

const THEMES = [
  { key: 'luxe', preset: 'numis-luxe', skin: 'luxe' },
  { key: 'heritage', preset: 'numis-heritage', skin: 'rheritage' },
  { key: 'problue', preset: 'pro-blue', skin: 'problue' },
  { key: 'noir', preset: 'numis-noir', skin: 'noir' },
  { key: 'signature', preset: 'numis-signature', skin: 'signature' },
  // 369Numis Glass: its "modes" are the three looks the visitor picks
  { key: 'glass', preset: 'numis-glass', skin: 'glass', looks: ['pearl', 'green', 'black'] },
  // 369Numis Luxury Editorial: a home page style that dresses the whole site on the Glass engine (data-ed="editorial")
  { key: 'editorial', brand: 'glass', ed: 'editorial', preset: 'numis-glass', skin: 'editorial', looks: ['pearl', 'green', 'black'] }
].filter((t) => !process.env.THEMES || process.env.THEMES.split(',').includes(t.key));
const MODES = process.env.MODES ? process.env.MODES.split(',') : process.env.QUICK ? ['light'] : ['light', 'dark'];
const DEVICES = process.env.QUICK ? [['phone', 360, 780]] : [['phone', 360, 780], ['desk', 1280, 800]];

const OWNER_ROUTES = ['/', '/items', '/items/1', '/items/1/edit', '/items/new', '/items?show=nophoto', '/bills', '/bills/new?type=sale', '/bills/1',
  '/khata', '/khata/1', '/expenses', '/reminders', '/reports', '/reports/profit', '/reports/stock', '/reports/daybook', '/more', '/notifications',
  '/categories', '/links', '/activity', '/orders', '/orders/1', '/settings/profile', '/settings/security', '/settings/business', '/settings/team',
  '/settings/data', '/settings/offers', '/settings/plan', '/admin', '/admin?s=theme', '/admin?s=home', '/admin?s=signin', '/admin?s=pages', '/admin?s=festival', '/admin?s=logo',
  '/admin/users', '/admin/businesses', '/admin/partners', '/admin/market', '/admin/market/plans', '/admin/market/report', '/admin/activity',
  '/admin/analytics', '/agent', '/agent/new', '/agent/connections', '/agent/descriptions', '/prices'];
const PUBLIC_ROUTES = ['/', '/shop/sita-coins', '/shop/sita-coins/p/1', '/shop/sita-coins/cart', '/partner', '/login', '/help', '/terms'];
const CUSTOMER_ROUTES = ['/account', '/account/orders', '/account/tracking', '/account/invoices', '/account/recent', '/account/profile', '/account/addresses', '/account/security', '/account/delete', '/account/sitemap', '/my-orders', '/my-orders/1'];

/** A made-up note / coin picture for the test listings (drawn here, not a stock photo). */
async function picture(browser, kind, hue) {
  const p = await browser.newPage({ viewport: kind === 'coin' ? { width: 600, height: 600 } : { width: 900, height: 460 } });
  const art = kind === 'coin'
    ? `<div style="width:560px;height:560px;margin:20px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#f4e3b5,#b8954e 60%,#7a5c22);display:grid;place-items:center;font:700 120px Georgia;color:#5a4318">1₹</div>`
    : `<div style="width:860px;height:420px;margin:20px;border-radius:8px;background:linear-gradient(135deg,hsl(${hue},45%,82%),hsl(${hue},40%,62%));border:10px solid hsl(${hue},35%,45%);display:flex;align-items:center;justify-content:space-around;font:700 90px Georgia;color:hsl(${hue},40%,25%)"><span>10</span><span style="font-size:40px">RESERVE BANK</span></div>`;
  await p.setContent(`<body style="margin:0;background:#fff">${art}</body>`);
  const buf = await p.screenshot({ type: 'png' });
  await p.close();
  return buf;
}

/** Problems a person would see on this page: wider than the screen, and text that cannot be read on its background. */
async function inspect(page, phone) {
  return page.evaluate((isPhone) => {
    const out = [];
    const W = document.documentElement.clientWidth;
    if (isPhone) {
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.right > W + 1 && r.width > 0 && !el.closest('.chips, .itable-wrap, .hscroll, .table-wrap, .fchips, .sheet, .overlay, .toast-wrap, .seg, .theme-row, .agent-photos, .pv-similar-row, .cat-row, .trust-strip, .partner-strip, .store-cats, .pb-slider, .admin-tabs, .portal-tabs, .info-tabs, .tabs')) {
          out.push(`wider than the screen: ${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')} → ${Math.round(r.right)}px`);
          break;
        }
      }
    }
    const rgb = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const p = m[1].split(',').map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const bgOf = (el) => { // the first solid background behind the element
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage && cs.backgroundImage !== 'none' && !/url\(/.test(cs.backgroundImage)) return null; // gradient: not measured
        const c = rgb(cs.backgroundColor); if (c && c.a > 0.85) return c;
      }
      return { r: 255, g: 255, b: 255, a: 1 };
    };
    const seen = new Set();
    for (const el of document.querySelectorAll('.btn, button, a.btn, h1, h2, h3, .section-title h2, .p-price, .p-name, .lbl, .val, .bottomnav a, .sidebar a, .topbar h1, .chip, .badge, .p-tag, label')) {
      const r = el.getBoundingClientRect(); if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight * 3) continue;
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.6 || el.closest('.ax, [aria-hidden="true"], .fest-overlay, .pv-backdrop, .login-bg-prev, .skin-opt, .preset, .theme-row, .agent-preview, .post-card, .color-dot')) continue;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue; // only text written in this element itself
      const text = (el.innerText || '').trim(); if (!text || text.length > 60) continue;
      const fg = rgb(cs.color); const bg = bgOf(el); if (!fg || !bg) continue;
      const L1 = lum(fg); const L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const big = parseFloat(cs.fontSize) >= 18 || (parseFloat(cs.fontSize) >= 14 && Number(cs.fontWeight) >= 700);
      if (ratio < (big ? 2.6 : 3.2)) {
        const k = text.slice(0, 24) + '|' + ratio.toFixed(1);
        if (!seen.has(k)) { seen.add(k); out.push(`hard to read (${ratio.toFixed(1)}:1) "${text.slice(0, 30)}" <${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 2).join('.')}>`); }
      }
    }
    return out.slice(0, 6);
  }, phone);
}

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const problems = [];

  /* ---------- data: a shop with photos, bills, khata, an order from a customer, a partner request ---------- */
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/admin/site', { homeLayout: 'list' }); // these checks use the long product list; the tile home page has its own test (e2e/tiles.js)
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true, shopTagline: 'Discover History. Collect Heritage.' });
  await owner.post('/api/categories', { name: 'Banknote' }); await owner.post('/api/categories', { name: 'Coin' });
  const items = [
    ['10 Rupees 1986 UNC Fancy 786786', 450, 'note', 210, { fancyType: '786', offPercent: 10 }], ['1 Rupee 1947 British India Coin', 1200, 'coin', 0, {}],
    ['100 Yen Japan 1953', 320, 'note', 20, {}], ['5 Rupees Burma 1938 King George VI', 6800, 'note', 120, { grade: 'aUNC' }],
    ['Republic_India_10_Rupees_Fancy_Number_Bundle_Of_100_Very_Long_Name', 1234567, null, 0, {}], ['2 Annas 1936 Coin', 90, 'coin', 0, {}]
  ];
  for (const [name, price, kind, hue, extra] of items) {
    const it = (await owner.post('/api/items', { name, salePrice: price, costPrice: Math.round(price * 0.7), openingStock: 3, published: true, ...extra })).data;
    if (kind) {
      const fd = new FormData(); fd.append('file', new Blob([await picture(browser, kind, hue)]), name.slice(0, 10) + '.png'); fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id));
      const up = await owner.post('/api/files', fd); if (!up.ok) problems.push('photo upload: ' + JSON.stringify(up.error));
    }
  }
  await owner.post('/api/txns', { type: 'sale', partyName: 'Mohan Lal', lines: [{ itemId: 1, qty: 1, rate: 450 }], paid: 200 });
  await owner.post('/api/txns', { type: 'purchase', partyName: 'Gupta Numismatics', lines: [{ itemId: 2, qty: 2, rate: 900 }], paid: 0 });
  await owner.post('/api/expenses', { category: 'Courier', amount: 350 });
  await owner.post('/api/reminders', { title: 'Collect from Mohan', dueAt: new Date(Date.now() + 86400e3).toISOString(), amount: 250 });
  await owner.post('/api/parties', { name: 'Shree_Ganesh_Numismatic_Traders_Private_Limited_Jaipur', type: 'customer', phone: '9876543210' });
  const cust = new Client2(srv.base);
  const reg = await cust.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan Lal', phone: '9876500000', address: 'MI Road, Jaipur 302001', pin: '482613' });
  if (!reg.ok) problems.push('customer: ' + JSON.stringify(reg.error));
  const ord = await cust.post('/api/shop/sita-coins/orders', { name: 'Mohan Lal', phone: '9876500000', address: 'MI Road, Jaipur 302001', lines: [{ itemId: 2, qty: 1 }, { itemId: 3, qty: 1 }] });
  if (!ord.ok) problems.push('order: ' + JSON.stringify(ord.error));
  const partner = new Client2(srv.base);
  await partner.post('/api/auth/otp/send', { email: 'dealer@example.com', purpose: 'register', name: 'Asha Dealer', businessName: 'Asha Coins', consent: true }).catch(() => null);
  const cookieOf = (c) => { const m = /sh_session=([^;]+)/.exec(c.cookie || ''); return m && m[1]; };

  /* ---------- every page, every theme ---------- */
  let pages = 0;
  for (const T of THEMES) {
    const t = await owner.put('/api/admin/theme', { preset: T.preset, radius: 12, defaultMode: 'light' });
    const s = await owner.put('/api/admin/site', { storefront: true, homeSkin: T.skin });
    if (t.status !== 200 || s.status !== 200) problems.push(`${T.key}: theme not saved (${t.status}/${s.status})`);
    for (const mode of (T.looks ? (process.env.MODES ? MODES : T.looks) : MODES)) {
      for (const [dev, w, h] of DEVICES) {
        const dir = path.join(OUT, `${T.key}-${mode}-${dev}`); fs.mkdirSync(dir, { recursive: true });
        const opts = { viewport: { width: w, height: h }, deviceScaleFactor: 1, ...(dev === 'phone' ? { isMobile: true, hasTouch: true } : {}) };
        const run = async (who, routes, cookie) => {
          const ctx = await browser.newContext(opts);
          await ctx.addInitScript((m) => { try { localStorage.setItem(['pearl', 'green', 'black'].includes(m) ? 'sh_look' : 'sh_mode', m); localStorage.setItem('sh_fest_seen', 'all'); } catch (e) { /* */ } }, mode);
          if (cookie) await ctx.addCookies([{ name: 'sh_session', value: cookie, url: srv.base }]);
          const page = await ctx.newPage();
          const errs = [];
          page.on('pageerror', (e) => errs.push('script error: ' + e.message));
          page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|favicon|status of 40[134]/.test(m.text())) errs.push('console: ' + m.text().slice(0, 140)); });
          for (const r of routes) {
            errs.length = 0;
            await page.goto(srv.base + r, { waitUntil: 'networkidle' }).catch((e) => errs.push('load: ' + e.message.slice(0, 80)));
            await page.waitForTimeout(250);
            const theme = await page.evaluate(() => [document.documentElement.getAttribute('data-brand'), document.documentElement.getAttribute('data-theme'), document.documentElement.getAttribute('data-look'), document.documentElement.getAttribute('data-ed')]);
            if (theme[0] !== (T.brand || T.key)) errs.push(`theme not applied (data-brand=${theme[0]})`);
            if ((theme[3] || undefined) !== T.ed) errs.push(`editorial layer wrong (data-ed=${theme[3]})`);
            if (T.looks ? theme[2] !== mode : theme[1] !== mode) errs.push(`mode not applied (${T.looks ? theme[2] : theme[1]})`);
            errs.push(...await inspect(page, dev === 'phone'));
            const name = (who + r).replace(/[^a-z0-9]+/gi, '_');
            await page.screenshot({ path: path.join(dir, name + '.png') });
            pages++;
            if (errs.length) problems.push(`[${T.key} ${mode} ${dev}] ${who} ${r}: ${errs.join(' · ')}`);
          }
          await ctx.close();
        };
        await run('owner', OWNER_ROUTES, cookieOf(owner));
        await run('guest', PUBLIC_ROUTES, null);
        await run('customer', CUSTOMER_ROUTES, cookieOf(cust));
      }
    }
  }
  fs.writeFileSync(path.join(OUT, 'problems.txt'), problems.join('\n'));
  console.log(`${pages} pages checked.`);
  console.log(problems.length ? `PROBLEMS (${problems.length}):\n` + problems.join('\n') : 'OK: every page in every theme, light and dark, phone and computer');
  await browser.close(); await srv.stop(); process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
