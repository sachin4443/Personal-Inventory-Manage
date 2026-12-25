'use strict';
/* Collector features in a real browser:
   - product page: catalogue no., condition notes, provenance, honest "one of a kind" / "genuine" lines, series link;
     signed out: asked to sign in (no offer / notify buttons); signed in: Make an offer (sheet, limits) and Notify me;
   - questions: ask, seller answers on /bids, the answer shows on the product page;
   - list: "Save this search" for signed-in shoppers only; Type / Ruler / Metal filters;
   - /collector/collection, /collector/watches, /collector/offers: badges, stats, add a piece, share link, digest, wantlist;
   - /series/governor/<name>: pieces in the shops, Follow, Complete your set; /glossary; /c/<link> shows no prices;
   - three looks × three languages on the collector pages (Hindi in Devanagari), tap targets ≥ 44 px, no page errors;
   - signed-in home: the "New in what you follow" tile; signed-out: none.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/collector.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || '';
const LOOKS = ['pearl', 'green', 'black'];

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'coll@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass', homeShop: 'sita-coins', homeLayout: 'tiles' });
  const ids = {};
  ids.a = (await owner.post('/api/items', { name: '10 Rupees 1950 Rama Rau', salePrice: 1000, openingStock: 1, inShop: true, country: 'India', governor: 'B. Rama Rau', yearSeries: '1950', itemType: 'banknote',
    catalogRef: 'Pick 39a', conditionNote: 'Two pinholes at left', genuine: true, provenance: 'From an old Jaipur collection', oneOfAKind: true, offersOk: true })).data.id;
  ids.b = (await owner.post('/api/items', { name: '1 Rupee 1940 George VI', salePrice: 900, openingStock: 2, inShop: true, country: 'India', itemType: 'coin', ruler: 'George VI', metal: 'Silver' })).data.id;
  ids.c = (await owner.post('/api/items', { name: '5 Rupees 1951 Rama Rau', salePrice: 1500, openingStock: 1, inShop: true, country: 'India', governor: 'B. Rama Rau', yearSeries: '1951', itemType: 'banknote' })).data.id;
  const buyer = new Client2(srv.base);
  await buyer.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan Lal', phone: '9876500000' });
  const sid = (c) => c.cookie.split('=')[1];

  const open = async (url, { w = 412, look = 'pearl', lang = 'en', who = null, h = 900 } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700, deviceScaleFactor: 1 });
    if (who) await ctx.addCookies([{ name: 'sh_session', value: sid(who), url: srv.base }]);
    await ctx.addInitScript(([m, l]) => { try { localStorage.setItem('sh_look', m); localStorage.setItem('sh_lang', l); localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch (e) { /* */ } }, [look, lang]);
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + url, { waitUntil: 'networkidle' });
    return { ctx, pg, errs };
  };
  const small = (pg, sel) => pg.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { t: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.h < 44 || x.w < 44), sel);

  // ---- product page, signed out ----
  {
    const { ctx, pg, errs } = await open(`/shop/sita-coins/p/${ids.a}`);
    await pg.waitForSelector('.pv-name');
    const txt = await pg.textContent('.pv');
    check(/Pick 39a/.test(txt), 'catalogue no. shown');
    check(/Two pinholes at left/.test(txt), 'condition notes shown');
    check(/Jaipur collection/.test(txt), 'provenance shown');
    check(/One of a kind/.test(txt) && /seller states/.test(txt), 'one of a kind as the seller’s statement');
    check(/Genuine – seller guarantee/.test(txt), 'genuine guarantee shown');
    check(!/only 1 left|hurry/i.test(txt), 'no false scarcity');
    check(await pg.$('.cl-series-link') !== null, 'series link');
    check(!(await pg.$('.cl-actions button:has-text("Make an offer")')), 'signed out: no offer button');
    check(/Sign in/.test(await pg.textContent('.cl-actions')), 'signed out: asked to sign in');
    check(await pg.$('#questions') !== null, 'questions section');
    check(!errs.length, 'product page errors ' + errs.join('; '));
    await ctx.close();
  }
  // ---- product page, signed in: offer + notify + question ----
  {
    const { ctx, pg, errs } = await open(`/shop/sita-coins/p/${ids.a}`, { who: buyer });
    await pg.waitForSelector('.cl-actions .btn');
    const tiny = await small(pg, '.cl-actions .btn, .cl-series-link');
    check(!tiny.length, 'collector buttons ≥ 44 px ' + JSON.stringify(tiny));
    await pg.click('text=Make an offer');
    await pg.waitForSelector('.cl-offer');
    await pg.fill('.cl-offer input[type=number]', '300');
    check(await pg.isDisabled('.cl-offer button[type=submit]'), 'offer below half: Send disabled');
    await pg.fill('.cl-offer input[type=number]', '800');
    await pg.fill('.cl-offer textarea', 'Would you take 800?');
    if (OUT) await pg.screenshot({ path: `${OUT}/collector-offer-412.png` });
    await pg.click('.cl-offer button[type=submit]');
    await pg.waitForSelector('.cl-offer', { state: 'detached' });
    await pg.click('text=Notify me when similar is listed');
    await pg.waitForSelector('text=You will be told');
    await pg.fill('#questions textarea', 'Is the paper original, never washed?');
    await pg.click('text=Ask the seller');
    await pg.waitForSelector('text=Your question is with the seller');
    check(!errs.length, 'signed-in product page errors ' + errs.join('; '));
    await ctx.close();
  }
  const watches = (await buyer.get('/api/collector/watches')).data.list;
  check(watches.some((w) => w.kind === 'similar'), 'notify me saved a "similar" watch');

  // ---- seller: /bids ----
  {
    const { ctx, pg, errs } = await open('/bids', { who: owner, w: 1366 });
    await pg.waitForSelector('text=Would you take 800?');
    await pg.fill('.cl-counter', '900');
    await pg.click('.cl-row-act button:has-text("Counter")');
    await pg.waitForSelector('text=Counter offer sent.');
    await pg.click('.seg button:has-text("Questions")');
    await pg.fill('.cl-row textarea', 'Yes, original paper, never washed.');
    await pg.click('text=Publish answer');
    await pg.waitForSelector('text=Answer published');
    if (OUT) await pg.screenshot({ path: `${OUT}/collector-bids-1366.png` });
    check(!errs.length, '/bids errors ' + errs.join('; '));
    await ctx.close();
  }
  {
    const { ctx, pg } = await open(`/shop/sita-coins/p/${ids.a}`);
    await pg.waitForSelector('#questions .rv-reply');
    check(/never washed/.test(await pg.textContent('#questions')), 'answer shows on the product page');
    await ctx.close();
  }

  // ---- buyer: offers page, accept counter ----
  {
    const { ctx, pg, errs } = await open('/collector/offers', { who: buyer });
    await pg.waitForSelector('.cl-row');
    await pg.click('text=Accept ₹900');
    await pg.waitForSelector('text=Accepted – order within 2 days');
    check(!errs.length, '/collector/offers errors ' + errs.join('; '));
    await ctx.close();
  }

  // ---- list: save search + new filters ----
  {
    const { ctx, pg } = await open('/?view=all&q=rama', { who: buyer });
    await pg.waitForSelector('.p-name');
    await pg.click('text=Save this search');
    await pg.waitForSelector('text=Saved');
    await pg.click('.filter-btn');
    const groups = await pg.textContent('.sf-sheet');
    check(/Type/.test(groups), 'Type filter in the sheet');
    await ctx.close();
    const anon = await open('/?view=all&q=rama');
    await anon.pg.waitForSelector('.p-name');
    check(!(await anon.pg.$('text=Save this search')), 'signed out: no Save this search');
    await anon.ctx.close();
    const coin = await open('/?view=all&q=rupee', { who: buyer });
    await coin.pg.waitForSelector('.p-name');
    await coin.pg.click('.filter-btn');
    const sheet = await coin.pg.textContent('.sf-sheet');
    check(/Ruler/.test(sheet) && /Metal/.test(sheet), 'Ruler and Metal filters for coins');
    await coin.ctx.close();
  }
  check((await buyer.get('/api/collector/watches')).data.list.some((w) => w.kind === 'search' && w.query.q === 'rama'), 'search saved with its words');

  // ---- My Collection ----
  await srv.db.q(`UPDATE orders SET status = 'delivered', delivered_at = now() WHERE user_id = (SELECT id FROM users WHERE email = 'buyer@example.com')`);
  const ord = await buyer.post('/api/shop/sita-coins/orders', { lines: [{ itemId: ids.a, qty: 1 }], name: 'Mohan', phone: '9876500000', address: '12 MI Road, Jaipur, Rajasthan 302001' });
  check(ord.ok, 'order with the accepted offer ' + JSON.stringify(ord.error || ''));
  await srv.db.q(`UPDATE orders SET status = 'delivered', delivered_at = now() WHERE user_id = (SELECT id FROM users WHERE email = 'buyer@example.com')`);
  {
    const { ctx, pg, errs } = await open('/collector/collection', { who: buyer });
    await pg.waitForSelector('.cl-stats');
    check(/Verified collector/.test(await pg.textContent('.cl-status')), 'verified collector badge after a delivered order');
    check(/10 Rupees 1950 Rama Rau/.test(await pg.textContent('.cl-list')), 'bought piece in My Collection');
    await pg.click('text=Add a piece');
    await pg.fill('.cl-form input >> nth=0', '2 Annas 1918');
    await pg.click('.cl-form button[type=submit]');
    await pg.waitForSelector('text=2 Annas 1918');
    await pg.click('text=Share my collection');
    await pg.waitForSelector('text=Copy link');
    const tiny = await small(pg, '.cl-main .btn, .cl-main .icon-btn, .info-tabs a');
    check(!tiny.length, 'My Collection controls ≥ 44 px ' + JSON.stringify(tiny));
    if (OUT) await pg.screenshot({ path: `${OUT}/collector-collection-412.png`, fullPage: true });
    check(!errs.length, '/collector/collection errors ' + errs.join('; '));
    await ctx.close();
  }
  const sh = (await buyer.get('/api/collector/collection')).data.showcase;
  {
    const { ctx, pg } = await open(sh);
    await pg.waitForSelector('.cl-card');
    const t = await pg.textContent('.cl-main');
    check(/2 Annas 1918/.test(t) && !/₹/.test(t), 'shared collection: pieces, no prices');
    check(/Mohan's collection/.test(await pg.textContent('.shop-top')), 'shared collection: first name only');
    await ctx.close();
  }

  // ---- series ----
  {
    const { ctx, pg, errs } = await open('/series/governor/' + encodeURIComponent('B. Rama Rau'), { who: buyer, w: 1366 });
    await pg.waitForSelector('.cl-series-head');
    const t = await pg.textContent('.cl-main');
    check(/5 Rupees 1951 Rama Rau/.test(t), 'series: piece in the shops');
    check(!/10 Rupees 1950 Rama Rau/.test(await pg.textContent('#available + .cl-grid').catch(() => '')), 'series: owned piece not offered again');
    await pg.click('text=Follow this series');
    await pg.waitForSelector('text=Following');
    if (OUT) await pg.screenshot({ path: `${OUT}/collector-series-1366.png` });
    check(!errs.length, 'series errors ' + errs.join('; '));
    await ctx.close();
  }

  // ---- signed-in home: "New in what you follow"; signed-out: none ----
  {
    const { ctx, pg } = await open('/', { who: buyer, w: 1366 });
    await pg.waitForSelector('.tile');
    check(await pg.$('.tile[aria-label*="New in what you follow"]') !== null, 'signed-in home: New in what you follow tile');
    await ctx.close();
    const anon = await open('/', { w: 1366 });
    await anon.pg.waitForSelector('.tile');
    check(!(await anon.pg.$('.tile[aria-label*="New in what you follow"]')), 'signed-out home: no personal collector tile');
    await anon.ctx.close();
  }

  // ---- looks × languages on the collector pages; glossary ----
  for (const look of LOOKS) {
    for (const lang of ['en', 'hi', 'hl']) {
      const { ctx, pg, errs } = await open('/collector/watches', { who: buyer, look, lang, w: 360 });
      await pg.waitForSelector('.cl-list');
      const t = await pg.textContent('.cl-page');
      if (lang === 'hi') check(/[\u0900-\u097f]/.test(t), `${look}/hi: collector page in Devanagari`);
      if (lang === 'hl') check(/Wantlist mein jodein|Saved searches aur wantlist/.test(t), `${look}/hl: Hinglish labels`);
      const sw = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      check(sw <= 1, `${look}/${lang}: no sideways scroll (${sw})`);
      if (OUT && lang === 'en') await pg.screenshot({ path: `${OUT}/collector-watches-${look}-360.png` });
      check(!errs.length, `${look}/${lang}: errors ${errs.join('; ')}`);
      await ctx.close();
    }
  }
  {
    const { ctx, pg } = await open('/glossary', { w: 768 });
    await pg.waitForSelector('.cl-gloss');
    check(/Pick number/.test(await pg.textContent('.cl-gloss')), 'glossary shown');
    await ctx.close();
  }

  await browser.close();
  await srv.stop();
  if (fails.length) { console.log('FAIL\n- ' + fails.join('\n- ')); process.exit(1); }
  console.log('collector e2e: ok');
})().catch((e) => { console.error(e); process.exit(1); });
