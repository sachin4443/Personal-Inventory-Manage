'use strict';
/* The one-pass brief, in a real browser:
   - shop languages (English / हिंदी / Hinglish) remembered, Hindi drawn in Devanagari with the self-hosted font;
   - the fair home page sections, the "Before you order" box, scroll hints on side-scrolling rows;
   - Become a seller: monthly / yearly switch and the plan comparison table;
   - admin: Ctrl/Cmd-K search (pages with a typo, products), Site map, user guide languages, Home page mix,
     dashboard glance tiles; the page words are in the HTML before the app runs;
   - layout shift on the shop home at 360 / 768 / 1366 px × 3 looks × 3 languages, with screenshots.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/onepass.js */
const path = require('path');
const fs = require('fs');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();
const WIDTHS = process.env.WIDTHS ? process.env.WIDTHS.split(',').map(Number) : [360, 768, 1366];
const LOOKS = process.env.LOOKS ? process.env.LOOKS.split(',') : ['pearl', 'green', 'black'];
const LANGS = ['en', 'hi', 'hl'];

async function picture(browser, kind, hue) {
  const p = await browser.newPage({ viewport: kind === 'coin' ? { width: 900, height: 900 } : { width: 1400, height: 700 } });
  const art = kind === 'coin'
    ? `<div style="width:840px;height:840px;margin:30px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#f4e3b5,#b8954e 60%,#7a5c22);display:grid;place-items:center;font:700 200px Georgia;color:#5a4318">1 ₹</div>`
    : `<div style="width:1340px;height:640px;margin:30px;border-radius:12px;background:linear-gradient(135deg,hsl(${hue},45%,82%),hsl(${hue},40%,62%));border:16px solid hsl(${hue},35%,45%);display:flex;align-items:center;justify-content:center;font:700 120px Georgia;color:hsl(${hue},40%,25%)">RESERVE BANK 10</div>`;
  await p.setContent(`<body style="margin:0;background:#fff">${art}</body>`);
  const buf = await p.screenshot({ type: 'png' });
  await p.close();
  return buf;
}

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const ok = (c, m) => { if (!c) fails.push(m); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'one@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/admin/site', { homeLayout: 'list' }); // these checks use the long product list; the tile home page has its own test (e2e/tiles.js)
  await owner.put('/api/business', { name: '369numis', shopSlug: 'numis-main', shopEnabled: true, whatsapp: '919800000000', deliveryCharge: 100, freeDeliveryAbove: 5000, deliveryTime: '3–5 days', upiId: 'shop@upi' });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass' });
  const cat = {};
  for (const c of ['British India Coin', 'British India Notes', 'Foreign Notes', 'India Notes', 'Republic India Coin', 'World Coins']) cat[c] = (await owner.post('/api/categories', { name: c })).data.id;
  const rows = [
    ['1 Rupee 1940 King George VI', 'coin', 0, 'British India Coin', { itemType: 'coin', country: 'British India', yearSeries: '1940', grade: 'XF' }],
    ['Quarter Anna 1936', 'coin', 0, 'British India Coin', { itemType: 'coin', country: 'British India', yearSeries: '1936', grade: 'VF' }],
    ['5 Rupees 1938 King George VI', 'note', 120, 'British India Notes', { itemType: 'banknote', country: 'British India', yearSeries: '1938', grade: 'UNC' }],
    ['100 Yen Japan 1953', 'note', 20, 'Foreign Notes', { itemType: 'banknote', country: 'Japan', yearSeries: '1953', grade: 'AU' }],
    ['10 Rupees 1986 Fancy 786786', 'note', 210, 'India Notes', { itemType: 'banknote', country: 'India', yearSeries: '1986', grade: 'UNC', fancyType: '786' }],
    ['1 Rupee 1966 India', 'note', 160, 'India Notes', { itemType: 'banknote', country: 'India', yearSeries: '1966', grade: 'XF' }],
    ['50 Paise 1972 India', 'coin', 0, 'Republic India Coin', { itemType: 'coin', country: 'India', yearSeries: '1972', grade: 'UNC' }],
    ['1 Dollar 1971 USA', 'coin', 0, 'World Coins', { itemType: 'coin', country: 'USA', yearSeries: '1971', grade: 'AU' }]
  ];
  for (const [name, kind, hue, c, extra] of rows) {
    const it = (await owner.post('/api/items', { name, salePrice: 1500, openingStock: 1, inShop: true, categoryId: cat[c], description: 'Clear photos of both sides.', ...extra })).data;
    for (const side of [0, 1]) {
      const fd = new FormData(); fd.append('file', new Blob([await picture(browser, kind, hue + side * 40)]), `${side}.png`); fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id));
      const up = await owner.post('/api/files', fd); if (!up.ok) fails.push('upload ' + JSON.stringify(up.error));
    }
  }
  const items = (await owner.get('/api/items')).data;
  const slug = 'numis-main';

  // ---- page words in the HTML, before any script
  {
    const html = await (await fetch(srv.base + '/')).text();
    ok(/<div class="ssr-page">[\s\S]*<h1>369numis<\/h1>/.test(html), 'home HTML carries the page words');
    ok((html.match(/<li><a href="\/shop\/numis-main\/p\/\d+-/g) || []).length >= 6, 'home HTML lists the products');
  }

  // ---- languages on the shop
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    ok(await pg.locator('.cat-icons-title').innerText() === 'Shop by category', 'English first');
    // phones: language and theme sit behind the one button next to the search box (not in the footer any more)
    await pg.locator('.disp-btn').click();
    await pg.locator('.disp-pop button', { hasText: 'हिंदी' }).click();
    await pg.waitForFunction(() => document.documentElement.dataset.lang === 'hi');
    ok((await pg.locator('.cat-icons-title').innerText()).includes('श्रेणी से खरीदें'), 'Hindi heading');
    ok(await pg.evaluate(() => document.documentElement.lang) === 'hi', 'html lang=hi');
    await pg.evaluate(() => document.fonts.ready);
    const fontOk = await pg.evaluate(async () => { await document.fonts.load('16px "Noto Sans Devanagari"', 'क'); return document.fonts.check('16px "Noto Sans Devanagari"', 'क'); });
    ok(fontOk, 'the self-hosted Devanagari font is loaded');
    const devFont = await pg.evaluate(() => [...performance.getEntriesByType('resource')].some((r) => /noto-sans-devanagari.*\.woff2/.test(r.name) && r.name.startsWith(location.origin)));
    ok(devFont, 'the Devanagari font comes from this site (self-hosted)');
    await pg.screenshot({ path: path.join(OUT, 'lang-hi-360.png'), fullPage: false });
    await pg.reload({ waitUntil: 'networkidle' });
    ok(await pg.evaluate(() => document.documentElement.dataset.lang) === 'hi', 'Hindi is remembered after reload');
    ok((await pg.locator('.p-price, .rb-tile-price').first().innerText()).includes('₹1,500'), 'prices keep ₹ Indian grouping in Hindi');
    await pg.locator('.disp-btn').click();
    await pg.locator('.disp-pop button', { hasText: 'Hinglish' }).click();
    await pg.waitForFunction(() => document.documentElement.dataset.lang === 'hl');
    ok((await pg.locator('.cat-icons-title').innerText()).includes('Category se khareedein'), 'Hinglish heading');
    await pg.screenshot({ path: path.join(OUT, 'lang-hl-360.png'), fullPage: false });
    // seller text is never translated
    ok(await pg.locator('text=1 Rupee 1940 King George VI').count() > 0, 'product titles stay as stored');
    await pg.locator('.disp-btn').click();
    await pg.locator('.disp-pop button', { hasText: 'English' }).click();
    await pg.waitForFunction(() => document.documentElement.dataset.lang === 'en');
    // fair sections and scroll hints
    const rails = await pg.locator('.rb-rail .rb-sec-title').allInnerTexts();
    ok(rails.some((x) => /Newly listed|Trending now|Verified partner picks/.test(x)), 'curated sections on the home page: ' + rails.join(' | '));
    ok(await pg.locator('.srow.at-r').count() > 0, 'a side-scrolling row shows it can scroll (soft right edge)');
    // product page: "Before you order"
    await pg.goto(srv.base + `/shop/${slug}/p/${items[0].id}`, { waitUntil: 'networkidle' });
    const tb = pg.locator('.trust-box').first();
    ok(await tb.count() > 0, 'trust box on the product page');
    const tbt = await tb.innerText().catch(() => '');
    ok(/Delivery & handling ₹100/.test(tbt) && /free above ₹5,000/.test(tbt) && /3–5 days/.test(tbt), 'delivery charge, free-above and time: ' + tbt);
    ok(/UPI accepted/.test(tbt) && /Returns only/.test(tbt) && /WhatsApp/.test(tbt), 'UPI, returns and WhatsApp before checkout');
    ok(!/genuine|authentic/i.test(tbt), 'no authenticity promise unless the admin wrote one');
    await pg.screenshot({ path: path.join(OUT, 'product-trust-360.png'), fullPage: true });
    if (errs.length) fails.push('shop page errors: ' + errs.join(' | '));
    await ctx.close();
  }

  // ---- plans: monthly / yearly and the comparison table
  {
    const r = await owner.post('/api/admin/plans/standard', {});
    ok(r.data && r.data.added === 4, 'standard plans added');
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const pg = await ctx.newPage();
    await pg.goto(srv.base + '/partner', { waitUntil: 'networkidle' });
    ok(/₹199/.test(await pg.locator('.plan-card').first().innerText()), 'monthly price first');
    await pg.locator('.bill-toggle button', { hasText: 'Yearly' }).click();
    const card = await pg.locator('.plan-card').first().innerText();
    ok(/₹1,990/.test(card) && /Save ₹398 a year/.test(card), 'yearly price and saving: ' + card.replace(/\s+/g, ' '));
    const head = await pg.locator('.plan-compare thead th').allInnerTexts();
    ok(head.join('|') === 'What you get|Fine|Very Fine|Uncirculated|Proof', 'comparison columns: ' + head.join('|'));
    ok(await pg.locator('.plan-compare tbody tr').count() >= 8, 'comparison rows');
    await pg.screenshot({ path: path.join(OUT, 'plans-1366.png'), fullPage: true });
    await ctx.close();
  }

  // ---- admin: palette, site map, guide, home page mix, tiles
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    ok(await pg.locator('.sidebar .side-toggle').count() >= 6, 'grouped left menu');
    // tiles deep-link
    await pg.locator('.kpi', { hasText: 'Out of stock' }).click();
    await pg.waitForURL(/\/items\?stock=out/);
    await pg.waitForLoadState('networkidle'); await pg.waitForSelector('.sidebar');
    // Ctrl-K: a typo still finds the page; Enter opens it
    await pg.keyboard.press('Control+k');
    await pg.locator('.cmdk input').fill('stok take');
    await pg.waitForTimeout(300);
    ok((await pg.locator('.cmdk-item').first().innerText()).includes('Stock-take'), 'typo-tolerant page search');
    await pg.keyboard.press('Enter');
    await pg.waitForURL(/\/items\/stocktake/);
    await pg.waitForLoadState('networkidle'); await pg.waitForSelector('.sidebar');
    await pg.keyboard.press('Control+k');
    await pg.locator('.cmdk input').fill('Yen');
    await pg.waitForSelector('.cmdk-group:has-text("Products")', { timeout: 4000 }).catch(() => fails.push('product records in the palette'));
    await pg.screenshot({ path: path.join(OUT, 'palette-1366.png') });
    await pg.keyboard.press('Enter');
    await pg.waitForURL(/\/items\/\d+$/);
    // breadcrumbs from the same list as the menu
    ok((await pg.locator('.crumbs').first().innerText()).includes('Catalog'), 'breadcrumbs');
    // site map
    await pg.goto(srv.base + '/site-map', { waitUntil: 'networkidle' });
    const groups = await pg.locator('.tree-group').allInnerTexts();
    ok(['Catalog', 'Sales', 'People', 'Settings', 'Platform admin'].every((g) => groups.some((x) => x.startsWith(g))), 'site map groups: ' + groups.join(' | '));
    await pg.screenshot({ path: path.join(OUT, 'sitemap-1366.png'), fullPage: true });
    // user guide: language remembered
    await pg.goto(srv.base + '/guide', { waitUntil: 'networkidle' });
    await pg.locator('.seg button', { hasText: 'हिंदी' }).click();
    ok((await pg.locator('.guide-topic h2').first().innerText()).includes('ढूँढें'), 'guide in Hindi');
    await pg.reload({ waitUntil: 'networkidle' });
    ok((await pg.locator('.guide-topic h2').first().innerText()).includes('ढूँढें'), 'guide language remembered');
    await pg.screenshot({ path: path.join(OUT, 'guide-hi-1366.png') });
    // home page mix: explain table, pick an editor's item, save
    await pg.goto(srv.base + '/admin/market/mix', { waitUntil: 'networkidle' });
    ok(await pg.locator('.mix-table tbody tr').count() >= 8, 'explain table lists products');
    await pg.locator('.mix-table tbody tr').first().locator('button', { hasText: 'Pick' }).click();
    await pg.locator('button', { hasText: 'Save' }).first().click();
    await pg.waitForTimeout(600);
    const cfg = (await owner.get('/api/admin/curation')).data.config;
    ok(cfg.editors.length === 1, "editor's pick saved");
    await pg.screenshot({ path: path.join(OUT, 'mix-1366.png'), fullPage: true });
    if (errs.length) fails.push('admin page errors: ' + errs.join(' | '));
    await ctx.close();
  }

  // ---- layout shift on the shop home: widths × looks × languages
  const cls = [];
  for (const w of WIDTHS) for (const look of LOOKS) for (const lang of LANGS) {
    const mobile = w < 900;
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
    await ctx.addInitScript(([lk, lg]) => {
      try { localStorage.setItem('sh_look', lk); localStorage.setItem('sh_lang', lg); } catch (e) { /* */ }
      window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) { /* */ }
    }, [look, lang]);
    const pg = await ctx.newPage();
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await pg.waitForTimeout(500);
    const v = await pg.evaluate(() => window.__cls);
    cls.push([w, look, lang, Number(v.toFixed(4))]);
    if (v >= 0.1) fails.push(`CLS ${v.toFixed(3)} at ${w}px ${look} ${lang}`);
    await pg.screenshot({ path: path.join(OUT, `home-${w}-${look}-${lang}.png`) });
    await ctx.close();
  }
  console.log('CLS (width, look, language, value):', JSON.stringify(cls));

  await browser.close();
  await srv.stop();
  if (fails.length) { console.log('FAIL\n- ' + fails.join('\n- ')); process.exit(1); }
  console.log('PASS onepass: languages, fair sections, trust box, plans, palette, site map, guide, mix, tiles, CLS ' + cls.length + ' combinations');
})().catch((e) => { console.error(e); process.exit(1); });
