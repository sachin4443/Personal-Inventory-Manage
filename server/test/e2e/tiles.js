'use strict';
/* Home page tiles, deal pages, reviews, the byline and the app bar, in a real browser.
   Every width (360, 768, 1366) × look (Pearl White, Royal Green, Luxury Black) × language (English, Hindi, Hinglish):
   - the home page is tiles (no product list), the grid has no holes (dense packing + product fillers), no layout shift;
   - "By Deepak Sharma" sits under the wordmark on one line, without overlapping the header buttons;
   - a deal tile opens /deals/<slug> with only its products; "Explore collection" opens the full catalogue;
   - signed out: no "Continue shopping" tile; signed in after viewing a product: it appears;
   - the product page shows reviews; a signed-in buyer writes one;
   - the admin "Home tiles & deals" page saves a tile and the home page follows.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/tiles.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || '';
const WIDTHS = process.env.WIDTHS ? process.env.WIDTHS.split(',').map(Number) : [360, 768, 1366];
const LOOKS = ['pearl', 'green', 'black'];
const LANGS = ['en', 'hi', 'hl'];

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'tiles@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass', homeShop: 'sita-coins' });
  const ids = {};
  const rows = [['a', '1 Rupee 1940 King George VI', 400, { mrp: 1000, itemType: 'coin', country: 'British India', yearSeries: '1940' }],
    ['b', '10 Rupees 1975 Gandhi', 2400, { gift: true, itemType: 'banknote', country: 'India' }],
    ['c', '5 Rupees 1938 George VI', 7000, { itemType: 'banknote', country: 'British India', yearSeries: '1938' }],
    ['d', '1 Anna 1943', 300, { itemType: 'coin', country: 'British India', yearSeries: '1943' }],
    ['e', '2 Rupees 1985', 650, { itemType: 'banknote', country: 'India' }],
    ['f', '100 Yen 1967', 900, { itemType: 'coin', country: 'Japan' }]];
  for (const [k, name, price, extra] of rows) { const r = await owner.post('/api/items', { name, salePrice: price, openingStock: 1, inShop: true, ...extra }); if (!r.ok) throw new Error(name + ': ' + r.status + ' ' + JSON.stringify(r)); ids[k] = r.data.id; }

  const page = async (w, look = 'pearl', lang = 'en', extra = {}) => {
    const mobile = w < 700;
    const ctx = await browser.newContext({ viewport: { width: w, height: 860 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, ...extra });
    await ctx.addInitScript(([m, l]) => { try { localStorage.setItem('sh_look', m); localStorage.setItem('sh_lang', l); localStorage.setItem('sh_fest_seen', 'all'); } catch (e) { /* */ } }, [look, lang]);
    await ctx.addInitScript(() => { window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) { /* */ } });
    const pg = await ctx.newPage();
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    return { ctx, pg, errs };
  };

  // 1. every width × look × language: tiles, no list, no holes, byline, no layout shift
  const cls = [];
  for (const w of WIDTHS) {
    for (const look of LOOKS) {
      for (const lang of LANGS) {
        const { ctx, pg, errs } = await page(w, look, lang);
        await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
        await pg.waitForSelector('.tiles .tile');
        const tag = `${w}-${look}-${lang}`;
        check(await pg.locator('#product-grid').count() === 0, `${tag}: the home page has no product list`);
        const info = await pg.evaluate(() => {
          const g = document.querySelector('.tiles');
          const cols = Number(getComputedStyle(g).getPropertyValue('--cols'));
          const cells = new Set();
          const gr = g.getBoundingClientRect();
          const tiles = [...g.querySelectorAll('.tile')];
          const cw = (gr.width - (cols - 1) * parseFloat(getComputedStyle(g).columnGap)) / cols;
          const rh = parseFloat(getComputedStyle(g).gridAutoRows);
          let rows = 0;
          for (const t of tiles) {
            const r = t.getBoundingClientRect();
            const c0 = Math.round((r.left - gr.left) / (cw + parseFloat(getComputedStyle(g).columnGap)));
            const r0 = Math.round((r.top - gr.top) / (rh + parseFloat(getComputedStyle(g).rowGap)));
            const cs = Math.round((r.width + parseFloat(getComputedStyle(g).columnGap)) / (cw + parseFloat(getComputedStyle(g).columnGap)));
            const rs = Math.round((r.height + parseFloat(getComputedStyle(g).rowGap)) / (rh + parseFloat(getComputedStyle(g).rowGap)));
            for (let y = 0; y < rs; y++) for (let x = 0; x < cs; x++) cells.add(`${r0 + y}:${c0 + x}`);
            rows = Math.max(rows, r0 + rs);
          }
          const by = document.querySelector('.brand-byline');
          const nav = document.querySelector('.store-nav');
          const byR = by && by.getBoundingClientRect();
          const navR = nav && nav.getBoundingClientRect();
          const small = [...document.querySelectorAll('.tile')].filter((t) => { const r = t.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).length;
          return { cols, holes: rows * cols - cells.size, n: tiles.length, by: by ? by.textContent : '', byOneLine: by ? byR.height < 20 : false,
            overlap: byR && navR ? byR.right > navR.left + 1 && byR.bottom > navR.top && byR.top < navR.bottom : false, small, dir: document.documentElement.lang };
        });
        check(info.n >= 4, `${tag}: tiles shown (${info.n})`);
        check(info.holes === 0, `${tag}: ${info.holes} empty places in the grid`);
        check(info.cols === (w < 600 ? 2 : w < 900 ? 3 : 4), `${tag}: ${info.cols} columns`);
        check(info.by === 'By Deepak Sharma', `${tag}: byline "${info.by}"`);
        check(info.byOneLine, `${tag}: byline on one line`);
        check(!info.overlap, `${tag}: byline overlaps the header buttons`);
        check(info.small === 0, `${tag}: tiles under 44px`);
        if (lang === 'hi') check(/आपके लिए डील|नए आए/.test(await pg.locator('.tiles').innerText()), `${tag}: tiles in Hindi`);
        const c = await pg.evaluate(() => window.__cls);
        cls.push(`${tag} ${c.toFixed(3)}`);
        check(c < 0.1, `${tag}: layout shift ${c.toFixed(3)}`);
        check(!errs.length, `${tag}: page errors ${errs.join('; ')}`);
        if (OUT && lang === 'en') await pg.screenshot({ path: path.join(OUT, `tiles-${w}-${look}.png`), fullPage: false });
        await ctx.close();
      }
    }
  }

  // 2. tiles open their products; Explore opens the catalogue; signed out: no "Continue shopping"
  {
    const { ctx, pg } = await page(412);
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    check(await pg.locator('.tile', { hasText: 'Continue shopping' }).count() === 0, 'signed out: no Continue shopping tile');
    await pg.locator('.tile', { hasText: 'Deal for you' }).first().click();
    await pg.waitForURL(/\/deals\/grab-the-deal/);
    await pg.waitForSelector('#product-grid .p-card');
    const names = await pg.locator('#product-grid .p-name').allInnerTexts();
    check(names.length === 1 && /1 Rupee 1940/.test(names[0]), `deal page shows only the deal: ${names.join(' | ')}`);
    check(/₹1,000/.test(await pg.locator('#product-grid .p-card').first().innerText()), 'struck-through MRP on the card');
    check((await pg.title()).includes('Deals'), 'deal page title');
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    if (await pg.locator('.tiles-more button').count()) await pg.locator('.tiles-more button').click(); // the rest of the tiles
    // one "Explore collection" on the home page: the hero button (no second tile for the same page)
    check(await pg.locator('.tile', { hasText: 'Explore collection' }).count() === 0, 'no Explore collection tile under the hero button');
    await pg.locator('a[href="/?view=all"]', { hasText: 'Explore collection' }).first().click();
    await pg.waitForSelector('#product-grid .p-card');
    check(await pg.locator('#product-grid .p-card').count() === rows.length, 'Explore collection shows every product');
    check(/view=all/.test(pg.url()), 'catalogue address');
    if (OUT) await pg.screenshot({ path: path.join(OUT, 'tiles-explore-412.png') });
    await ctx.close();
  }

  // 3. signed in: a product view adds "Continue shopping"; reviews on the product page
  {
    const buyer = new Client2(srv.base);
    await buyer.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan Lal', phone: '9876500000', pin: '246810' });
    const { ctx, pg } = await page(412);
    await ctx.addCookies([{ name: 'sh_session', value: buyer.cookie.split('=')[1], url: srv.base }]);
    await pg.goto(`${srv.base}/shop/sita-coins/p/${ids.c}`, { waitUntil: 'networkidle' });
    await pg.waitForSelector('.pv-reviews:not(.cl-qa)');
    check(/No reviews yet/.test(await pg.locator('.pv-reviews:not(.cl-qa)').innerText()), 'no reviews yet');
    await pg.locator('.pv-reviews:not(.cl-qa) button', { hasText: 'Write a review' }).click();
    await pg.locator('.rv-pick button').nth(3).click();
    await pg.locator('.pv-reviews:not(.cl-qa) .rv-form textarea').fill('Lovely note, well packed.');
    await pg.locator('.pv-reviews:not(.cl-qa) .rv-form button', { hasText: 'Save review' }).click();
    await pg.waitForSelector('.rv-mine');
    check(/Waiting for the seller/.test(await pg.locator('.rv-mine').innerText()), 'non-buyer review waits for the seller');
    if (OUT) await pg.screenshot({ path: path.join(OUT, 'tiles-review-412.png'), fullPage: true });
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await pg.waitForSelector('.tiles .tile');
    if (await pg.locator('.tiles-more button').count()) await pg.locator('.tiles-more button').click();
    check(await pg.locator('.tile', { hasText: 'Continue shopping' }).count() === 1, 'signed in: Continue shopping tile after a product view');
    await ctx.close();
  }

  // 4. admin: Home tiles page saves a tile; the home page follows; Reviews page approves
  {
    const { ctx, pg } = await page(1366);
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    await pg.goto(srv.base + '/admin/tiles', { waitUntil: 'networkidle' });
    await pg.locator('button', { hasText: 'Add tile' }).click();
    await pg.getByLabel('Title').fill('Diwali picks');
    await pg.locator('.sheet select').nth(0).selectOption('offer');
    await pg.locator('.sheet select').nth(1).selectOption('w');
    await pg.locator('.sheet button', { hasText: 'Done' }).click();
    await pg.locator('button', { hasText: 'Save tiles' }).click();
    await pg.waitForTimeout(600);
    const prevN = await pg.locator('.at-preview .tile').count();
    check(prevN >= 3, 'preview shows the grid with real products: ' + prevN + ' ' + (await pg.locator('.at-preview').innerHTML()).slice(0, 400));
    if (OUT) await pg.screenshot({ path: path.join(OUT, 'admin-tiles-1366.png'), fullPage: true });
    await pg.goto(srv.base + '/reviews', { waitUntil: 'networkidle' });
    await pg.waitForSelector('.rv-table tbody tr');
    check(/Lovely note/.test(await pg.locator('.rv-table').innerText()), 'review in the seller table');
    await pg.locator('.rv-table tbody tr').first().click();
    await pg.locator('.sheet .seg button', { hasText: 'Shown' }).click();
    await pg.locator('.sheet textarea').fill('Thank you!');
    await pg.locator('.sheet button', { hasText: 'Save' }).click();
    await pg.waitForTimeout(500);
    if (OUT) await pg.screenshot({ path: path.join(OUT, 'admin-reviews-1366.png') });
    const home = await (await browser.newContext({ viewport: { width: 1366, height: 860 } })).newPage();
    await home.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await home.waitForSelector('.tiles .tile');
    if (await home.locator('.tiles-more button').count()) await home.locator('.tiles-more button').click();
    check(await home.locator('.tile', { hasText: 'Diwali picks' }).count() === 1, 'the admin tile is on the home page');
    const r = (await new Client2(srv.base).get(`/api/reviews/item/sita-coins/${ids.c}`)).data;
    check(r.summary.n === 1 && r.list[0].reply === 'Thank you!', 'approved with a reply');
    await ctx.close();
  }

  console.log('CLS: ' + cls.filter((x, n) => n % 3 === 0).join(', '));
  await browser.close();
  await srv.stop();
  if (fails.length) { console.log('FAIL tiles:\n - ' + fails.join('\n - ')); process.exit(1); }
  console.log(`PASS tiles: ${WIDTHS.length * 9} width × look × language views, deal page, explore, continue shopping, reviews, admin tiles and reviews`);
})().catch((e) => { console.error(e); process.exit(1); });
