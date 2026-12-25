'use strict';
/* 369Numis LUXURY EDITORIAL (a home page style):
   - not active until the admin picks it; ?skin=editorial previews it in that tab only;
   - activating it styles the shop, product page, cart, login and back office; the saved theme is not changed;
   - three colours (Pearl Heritage, Emerald Royal, Royal Obsidian), remembered after reload;
   - phone bottom bar (Home, Categories, Search, Wishlist, Account) + categories drawer; nothing hidden behind it;
   - picking another style brings the old look back exactly;
   - text contrast, layout shift and page errors at 360 / 412 / 768 / 1366 px × 3 colours, with screenshots.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/editorial.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();
const WIDTHS = process.env.WIDTHS ? process.env.WIDTHS.split(',').map(Number) : [360, 412, 768, 1366];
const LOOKS = ['pearl', 'green', 'black'];

async function picture(browser, kind, hue) {
  const p = await browser.newPage({ viewport: kind === 'coin' ? { width: 800, height: 800 } : { width: 1200, height: 600 } });
  const art = kind === 'coin'
    ? `<div style="width:740px;height:740px;margin:30px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#f4e3b5,#b8954e 60%,#7a5c22);display:grid;place-items:center;font:700 180px Georgia;color:#5a4318">1 ₹</div>`
    : `<div style="width:1140px;height:540px;margin:30px;border-radius:12px;background:linear-gradient(135deg,hsl(${hue},45%,82%),hsl(${hue},40%,62%));border:14px solid hsl(${hue},35%,45%);display:flex;align-items:center;justify-content:center;font:700 100px Georgia;color:hsl(${hue},40%,25%)">RESERVE BANK 10</div>`;
  await p.setContent(`<body style="margin:0;background:#fff">${art}</body>`);
  const buf = await p.screenshot({ type: 'png' }); await p.close(); return buf;
}

/* worst text contrast among visible text in the main areas */
const CONTRAST = () => {
  const lum = (c) => { const m = c.match(/[\d.]+/g); if (!m) return null; const [r, g, b, a = 1] = m.map(Number); if (a < 0.5) return null; const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none' && !/gradient/.test(cs.backgroundImage)) return null; const l = lum(cs.backgroundColor); if (l !== null) return l; } return lum(getComputedStyle(document.body).backgroundColor) ?? 1; };
  const bad = [];
  for (const el of document.querySelectorAll('.store h1, .store h2, .store h3, .store p, .store a, .store button, .store span, .store b, .ed-bnav span, .ed-drawer span, .ed-drawer h2, .ed-drawer h3')) {
    if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.5) continue;
    if (el.closest('.p-img, .rb-tile-img, .rb-hero')) continue; // text over photos is checked by eye in the screenshots
    const fg = lum(cs.color); const bg = bgOf(el); if (fg === null || bg === null) continue;
    const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    const big = parseFloat(cs.fontSize) >= 18.66 || (parseFloat(cs.fontSize) >= 14 && Number(cs.fontWeight) >= 700);
    if (ratio < (big ? 3 : 4.5)) bad.push(`${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 30)}" <${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}>`);
  }
  return bad.slice(0, 6);
};

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const ok = (c, m) => { if (!c) fails.push(m); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'ed@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/business', { name: '369numis', shopSlug: 'numis-main', shopEnabled: true, whatsapp: '919800000000', deliveryCharge: 100 });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass' });
  const cat = {};
  for (const c of ['British India Coin', 'British India Notes', 'Foreign Notes', 'India Notes']) cat[c] = (await owner.post('/api/categories', { name: c })).data.id;
  const rows = [
    ['1 Rupee 1940 King George VI', 'coin', 0, 'British India Coin', { itemType: 'coin', country: 'British India', yearSeries: '1940', grade: 'XF' }],
    ['Quarter Anna 1936', 'coin', 0, 'British India Coin', { itemType: 'coin', country: 'British India', yearSeries: '1936', grade: 'VF' }],
    ['5 Rupees 1938 King George VI', 'note', 120, 'British India Notes', { itemType: 'banknote', country: 'British India', yearSeries: '1938', grade: 'UNC' }],
    ['100 Yen Japan 1953', 'note', 20, 'Foreign Notes', { itemType: 'banknote', country: 'Japan', yearSeries: '1953', grade: 'AU' }],
    ['10 Rupees 1986 Fancy 786786', 'note', 210, 'India Notes', { itemType: 'banknote', country: 'India', yearSeries: '1986', grade: 'UNC', fancyType: '786' }],
    ['1 Rupee 1966 India', 'note', 160, 'India Notes', { itemType: 'banknote', country: 'India', yearSeries: '1966', grade: 'XF' }]
  ];
  for (const [name, kind, hue, c, extra] of rows) {
    const it = (await owner.post('/api/items', { name, salePrice: 1500, openingStock: 1, inShop: true, categoryId: cat[c], ...extra })).data;
    for (const side of [0, 1]) {
      const fd = new FormData(); fd.append('file', new Blob([await picture(browser, kind, hue + side * 40)]), `${side}.png`); fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id));
      await owner.post('/api/files', fd);
    }
  }
  const items = (await owner.get('/api/items')).data;
  const savedTheme = JSON.stringify((await owner.get('/api/admin/settings')).data.theme);

  // ---- 1. not active by default; preview only in its own tab
  {
    const html = await (await fetch(srv.base + '/')).text();
    ok(!/data-ed="editorial"/.test(html), 'not active before the admin picks it');
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const pg = await ctx.newPage();
    await pg.goto(srv.base + '/?skin=editorial', { waitUntil: 'networkidle' });
    ok(await pg.evaluate(() => document.documentElement.dataset.ed) === 'editorial', 'preview shows the editorial theme');
    ok(await pg.locator('.store.sk-editorial').count() === 1, 'preview uses the editorial home page');
    const other = await ctx.newPage();
    await other.goto(srv.base + '/', { waitUntil: 'networkidle' });
    ok(!(await other.evaluate(() => document.documentElement.dataset.ed)), 'preview does not leak into other tabs');
    await ctx.close();
  }

  // ---- 2. admin activates it in Website home page
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/admin?s=home', { waitUntil: 'networkidle' });
    await pg.locator('.skin-opt.sk-editorial').click();
    ok(/Sotheby's-inspired luxury editorial experience/.test(await pg.locator('.skin-opt.sk-editorial').innerText()), 'admin option with its description');
    await pg.screenshot({ path: path.join(OUT, 'admin-pick.png') });
    await pg.locator('.card button', { hasText: /^Save$/ }).last().click();
    await pg.waitForTimeout(800);
    ok((await owner.get('/api/admin/settings')).data.site.homeSkin === 'editorial', 'saved as the home page style');
    ok(JSON.stringify((await owner.get('/api/admin/settings')).data.theme) === savedTheme, 'the saved theme is not changed');
    // back office follows it
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    ok(await pg.evaluate(() => document.documentElement.dataset.ed) === 'editorial', 'back office uses the editorial theme');
    ok(await pg.locator('.look-pick [aria-label="Pearl Heritage"]').count() > 0, 'colour picker names: Pearl Heritage');
    await pg.screenshot({ path: path.join(OUT, 'backoffice-1366.png') });
    if (errs.length) fails.push('admin errors: ' + errs.join(' | '));
    await ctx.close();
  }

  // ---- 3. every width × colour on the shop home, + product page, cart and login
  const cls = [];
  for (const w of WIDTHS) for (const look of LOOKS) {
    const mobile = w < 900;
    const ctx = await browser.newContext({ viewport: { width: w, height: 860 }, isMobile: mobile, hasTouch: mobile });
    await ctx.addInitScript((lk) => {
      try { localStorage.setItem('sh_look', lk); } catch (e) { /* */ }
      window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) { /* */ }
    }, look);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1300);
    const tag = `${w}-${look}`;
    ok(await pg.evaluate(() => document.documentElement.dataset.look) === look, `${tag}: colour applied`);
    const v = await pg.evaluate(() => window.__cls); cls.push(`${tag} ${v.toFixed(3)}`); if (v >= 0.1) fails.push(`${tag}: CLS ${v.toFixed(3)}`);
    const wide = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(wide <= 1, `${tag}: page wider than the screen by ${wide}px`);
    const bad = await pg.evaluate(CONTRAST); if (bad.length) fails.push(`${tag}: low contrast ${bad.join(' · ')}`);
    await pg.screenshot({ path: path.join(OUT, `home-${tag}.png`) });
    if (mobile) {
      ok(await pg.locator('.ed-bnav').isVisible(), `${tag}: bottom bar`);
      const labels = (await pg.locator('.ed-bnav > *').allInnerTexts()).map((x) => x.trim());
      ok(labels.join('|') === 'Home|Categories|Wishlist|Login', `${tag}: bar items ${labels.join('|')}`);
      const heights = await pg.locator('.ed-bnav > *').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      ok(heights.every((h) => h >= 44), `${tag}: bar tap targets ${heights.join(',')}`);
      // nothing important hidden behind the bar at the very bottom of the page
      await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await pg.waitForTimeout(300);
      const cover = await pg.evaluate(() => { const bar = document.querySelector('.ed-bnav').getBoundingClientRect(); const last = [...document.querySelectorAll('.store-foot a, .store-foot button')].pop(); return last ? last.getBoundingClientRect().bottom - bar.top : 0; });
      ok(cover <= 0, `${tag}: footer hidden behind the bar by ${cover}px`);
      if (w === 360) {
        await pg.evaluate(() => window.scrollTo(0, 0));
        await pg.locator('.ed-bnav button', { hasText: 'Categories' }).click();
        await pg.waitForSelector('.ed-drawer'); await pg.waitForTimeout(450); // slides in
        const d = await pg.locator('.ed-drawer').innerText();
        ok(/British India Notes/.test(d) && /Featured collections/i.test(d) && /Sell with us/.test(d), `${tag}: drawer lists categories, collections, seller page`);
        const badD = await pg.evaluate(CONTRAST); if (badD.length) fails.push(`${tag} drawer: low contrast ${badD.join(' · ')}`);
        await pg.screenshot({ path: path.join(OUT, `drawer-${tag}.png`) });
        await pg.locator('.ed-drawer button', { hasText: 'Foreign Notes' }).click();
        await pg.waitForTimeout(400);
        ok(await pg.locator('.ed-drawer').count() === 0, `${tag}: drawer closes after a pick`);
        ok((await pg.locator('.p-card').count()) === 1, `${tag}: picking a category filters the products`);
        // no Search button in the bottom bar any more: the one search box is always on screen at the top
        ok(await pg.locator('.ed-bnav button', { hasText: 'Search' }).count() === 0, `${tag}: no second Search entry in the bottom bar`);
        ok(await pg.locator('input[type="search"]').count() === 1, `${tag}: exactly one search box`);
        // product page: swipe gallery, Add to cart, no bottom bar over its buy bar
        await pg.goto(srv.base + `/shop/numis-main/p/${items[0].id}`, { waitUntil: 'networkidle' }); await pg.waitForTimeout(700);
        ok(await pg.locator('.ed-bnav').count() === 0, `${tag}: no bottom bar on the product page`);
        ok(await pg.locator('text=Add to cart').count() > 0 || await pg.locator('[aria-label*="Add to cart"]').count() > 0, `${tag}: add to cart on product page`);
        await pg.screenshot({ path: path.join(OUT, `product-${tag}.png`) });
        await pg.goto(srv.base + '/login', { waitUntil: 'networkidle' });
        ok(await pg.evaluate(() => document.documentElement.dataset.ed) === 'editorial', `${tag}: login uses the theme`);
        await pg.screenshot({ path: path.join(OUT, `login-${tag}.png`) });
      }
    } else {
      ok(!(await pg.locator('.ed-bnav').isVisible()), `${tag}: no bottom bar on a computer`);
    }
    // the colour is remembered after reload
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    ok(await pg.evaluate(() => document.documentElement.dataset.look) === look, `${tag}: colour remembered`);
    if (errs.length) fails.push(`${tag} page errors: ${errs.join(' | ')}`);
    await ctx.close();
  }
  console.log('CLS:', cls.join(', '));

  // ---- 4. switching the colour (phones: the language / theme button by the search box; not the footer any more)
  {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true });
    const pg = await ctx.newPage();
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await pg.locator('.disp-btn').click();
    await pg.locator('.disp-pop [aria-label="Royal Obsidian"]').click();
    ok(await pg.evaluate(() => document.documentElement.dataset.look) === 'black', 'footer switch: Royal Obsidian');
    await pg.reload({ waitUntil: 'networkidle' });
    ok(await pg.evaluate(() => document.documentElement.dataset.look) === 'black', 'footer switch remembered');
    await ctx.close();
  }

  // ---- 5. back to the old style: everything as before
  {
    await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass' });
    const html = await (await fetch(srv.base + '/')).text();
    ok(/data-brand="glass"/.test(html) && !/data-ed=/.test(html) && /data-preset="numis-glass"/.test(html), 'old theme back in the page');
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true });
    const pg = await ctx.newPage();
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    ok(!(await pg.evaluate(() => document.documentElement.dataset.ed)), 'old theme: no editorial attribute');
    ok(await pg.locator('.store.sk-glass:not(.sk-editorial)').count() === 1 && await pg.locator('.ed-bnav').count() === 0, 'old theme: old home page, no bottom bar');
    await pg.locator('.disp-btn').click();
    ok(await pg.locator('.disp-pop [aria-label="Pearl White"]').count() > 0, 'old theme: old colour names');
    await ctx.close();
  }

  await browser.close(); await srv.stop();
  if (fails.length) { console.log('FAIL\n- ' + fails.join('\n- ')); process.exit(1); }
  console.log(`PASS editorial: admin pick, preview, ${WIDTHS.length} widths × 3 colours, bottom bar, drawer, product, login, back office, switch back`);
})().catch((e) => { console.error(e); process.exit(1); });
