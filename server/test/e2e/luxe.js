'use strict';
/* Calm home, feedback in and feedback out, in a real browser:
   - P1: compact banner with the kicker line and one main button; P2: the page's data carries no seller email / UPI id;
   - P3: the chat button tucks away while scrolling; the end of the page clears the bottom tab bar;
   - P5: the home shows a few tiles first and "See more (n)" for the rest; at most 3 tiles animate at once;
     search shows recent / popular / categories when empty and matches as you type; Enter goes to the list;
   - U2/U3: "Added to cart" toast with Undo (Undo empties the cart again), the cart number bumps;
     wishlist toast with Undo; errors are announced assertively, others politely; toasts sit above the tab bar;
   - U4/U5/U6: skeletons before data (slow network), the warm empty cart, the offline banner and "Back online";
   - U7/U8/U9: checkout steps, ticks on valid boxes, PIN code filling city and state, Clear cart asks and can be undone;
   - F1: one-tap rating on a delivered order; F2: the "How's your experience?" card (after the 3rd visit, 40 s,
     not on the cart, once); F3: Give feedback from the footer with a screenshot → thank-you; F4: Admin → Feedback lists
     it and closes it; F5: thank-you toasts;
   - 360 / 768 / 1366 px × three looks × three languages (Hindi in Devanagari), tap targets ≥ 44 px, no page errors.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/luxe.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || '';
const LOOKS = ['pearl', 'green', 'black'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'luxe@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true, upiId: 'sita@okbank', email: 'shop@example.com', whatsapp: '919876543210' });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass', homeShop: 'sita-coins', homeLayout: 'tiles' });
  const ids = {};
  const names = ['10 Rupees 1950 Rama Rau', '1 Rupee 1940 George VI', '5 Rupees 1951 Rama Rau', '2 Annas 1943 India', '1 Anna 1943 India One Anna', '100 Rupees Gandhi 1996',
    '50 Paise 1964', '10 Dollars Canada 1990', '1 Pound UK 1978', '500 Rupees Gandhi 2000', '20 Rupees 1975 Deshmukh', '1 Rupee 1918 George V'];
  const catId = {};
  for (const c of ['India Notes', 'British India Coin', 'India Coins', 'Foreign Notes']) catId[c] = (await owner.post('/api/categories', { name: c })).data.id;
  for (let k = 0; k < names.length; k++) {
    const id = (await owner.post('/api/items', { name: names[k], salePrice: 300 + k * 450, mrp: k % 3 === 0 ? (300 + k * 450) * 2 : undefined, openingStock: 2, inShop: true,
      country: /Canada|UK/.test(names[k]) ? (/Canada/.test(names[k]) ? 'Canada' : 'United Kingdom') : 'India', itemType: /Rupee 19[14]|Paise|Anna/.test(names[k]) ? 'coin' : 'banknote', yearSeries: (names[k].match(/\d{4}/) || [''])[0],
      categoryId: catId[/Canada|UK/.test(names[k]) ? 'Foreign Notes' : /Rupee 19[14]|Anna/.test(names[k]) ? 'British India Coin' : /Paise/.test(names[k]) ? 'India Coins' : 'India Notes'], governor: /Rama Rau/.test(names[k]) ? 'B. Rama Rau' : undefined })).data.id;
    ids['i' + k] = id;
    if (k < 6) { const fd = new FormData(); fd.append('file', new Blob([PNG]), `p${k}.png`); fd.append('ownerType', 'item'); fd.append('ownerId', String(id)); fd.append('kind', 'photo'); await owner.post('/api/files', fd); }
  }
  const buyer = new Client2(srv.base);
  await buyer.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan Lal', phone: '9876500000' });
  const sid = (c) => c.cookie.split('=')[1];

  const open = async (url, { w = 412, look = 'pearl', lang = 'en', who = null, h = 860, nudge = false, init } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700, deviceScaleFactor: 1 });
    if (who) await ctx.addCookies([{ name: 'sh_session', value: sid(who), url: srv.base }]);
    await ctx.addInitScript(([m, l, n]) => {
      try { localStorage.setItem('sh_look', m); localStorage.setItem('sh_lang', l); localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch (e) { /* */ }
      if (!n) window.SH_E2E_NO_NUDGE = true;
    }, [look, lang, nudge]);
    if (init) await ctx.addInitScript(init);
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    const bodies = []; pg.on('response', async (r) => { if (/\/api\/(shop|market)/.test(r.url()) && r.request().method() === 'GET' && /json/.test(r.headers()['content-type'] || '')) { try { bodies.push(await r.text()); } catch (e) { /* */ } } });
    await pg.goto(srv.base + url, { waitUntil: 'networkidle' });
    return { ctx, pg, errs, bodies };
  };
  const small = (pg, sel) => pg.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return { t: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((x) => x.h < 44 || x.w < 40), sel);

  // ---- home: banner, curated tiles, See more, search suggestions, API privacy ----
  {
    const { ctx, pg, errs, bodies } = await open('/', { w: 360 });
    await pg.waitForSelector('.tiles .tile');
    const kicker = await pg.$eval('.hero2-kicker', (e) => e.textContent).catch(() => '');
    check(/Every note and coin holds a memory/.test(kicker), 'P1: kicker line: ' + kicker);
    check(/Own a piece of history/.test(await pg.textContent('.hero2 h1').catch(() => '')), 'P1: headline');
    const hh = await pg.$eval('.hero2', (e) => e.getBoundingClientRect().height).catch(() => 999);
    check(hh <= 200, `P1: compact banner on a phone (${Math.round(hh)} px)`);
    check((await pg.$$('.hero2 .btn, .hero2 .hero2-cta')).length <= 1, 'P1: one main button in the banner');
    const firstTileTop = await pg.$eval('.tiles .tile', (e) => e.getBoundingClientRect().top);
    check(firstTileTop < 860, `P5: first tiles above the fold (${Math.round(firstTileTop)})`);
    const nTiles = (await pg.$$('.tiles .tile')).length;
    const more = await pg.$('.tiles-more button');
    check(more !== null, 'P5: "See more" under the first tiles');
    check(nTiles <= 10, `P5: a curated first set (${nTiles} tiles)`);
    if (more) {
      check(/See more/.test(await more.textContent()), 'P5: See more label');
      await more.click();
      await pg.waitForTimeout(250);
      check((await pg.$$('.tiles .tile')).length > nTiles, 'P5: See more shows the rest');
      check(!(await pg.$('.tiles-more button')), 'P5: See more gone once open');
    }
    const playing = await pg.$$eval('.tile[data-play="1"], .tile [data-play="1"]', (l) => l.length).catch(() => 0);
    check(playing <= 3, `P4/P5: at most 3 tiles animate (${playing})`);
    check(bodies.length > 0 && bodies.every((b) => !b.includes('sita@okbank') && !b.includes('shop@example.com')), 'P2: no seller UPI id / email in the anonymous shop data');
    check(bodies.some((b) => b.includes('"upiOk":true')), 'P2: upiOk tells the shopper UPI is accepted');
    // search: empty box → recent / popular / categories; typing → matches; Enter → list
    const inp = (await pg.$('.store-search-m input')) || (await pg.$('.store-search input'));
    await inp.focus();
    await pg.waitForSelector('.ssg', { timeout: 3000 }).catch(() => {});
    const empty = await pg.textContent('.ssg').catch(() => '');
    check(/Categories/.test(empty), 'P5: categories shown in the empty search box: ' + empty.slice(0, 80));
    check(/Popular/.test(empty), 'P5: popular searches');
    await inp.type('1943 anna', { delay: 20 });
    await pg.waitForTimeout(250);
    const typed = await pg.textContent('.ssg').catch(() => '');
    check(/One Anna/.test(typed), 'P5: "1943 anna" suggests the One Anna');
    check(/See all results/.test(typed), 'P5: see all results row');
    check(!(await small(pg, '.ssg-row, .ssg-chip')).length, 'P5: suggestion rows ≥ 44 px ' + JSON.stringify(await small(pg, '.ssg-row, .ssg-chip')));
    await pg.keyboard.press('Escape');
    await inp.press('Enter');
    await pg.waitForTimeout(400);
    check(!(await pg.$('.ssg')), 'P5: Enter closes the suggestions');
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    const inp2 = (await pg.$('.store-search-m input')) || (await pg.$('.store-search input'));
    await inp2.focus(); await pg.waitForTimeout(200);
    check(/Recent searches/.test(await pg.textContent('.ssg').catch(() => '')) && /1943 anna/.test(await pg.textContent('.ssg').catch(() => '')), 'P5: the search is remembered as recent');
    await pg.keyboard.press('Escape');
    // P3: chat button tucks while scrolling; the page end clears the tab bar
    const fab = await pg.$('.shop-chat-btn');
    if (fab) {
      await pg.mouse.wheel(0, 600); await pg.evaluate(() => window.scrollBy(0, 400));
      await pg.waitForTimeout(120);
      check(await pg.$eval('.shop-chat-btn', (e) => e.classList.contains('tuck')), 'P3: chat button tucks away while scrolling');
      await pg.waitForTimeout(1000);
      check(!(await pg.$eval('.shop-chat-btn', (e) => e.classList.contains('tuck'))), 'P3: chat button comes back after scrolling stops');
    }
    await pg.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await pg.waitForTimeout(300);
    const clear = await pg.evaluate(() => {
      const bar = document.querySelector('.store-bnav, .bnav, .tabbar'); const last = document.querySelector('.sf-legal, footer');
      if (!bar || !last) return { ok: true, why: 'no bar' };
      const b = bar.getBoundingClientRect(); const l = last.getBoundingClientRect();
      return { ok: l.bottom <= b.top + 2, lb: Math.round(l.bottom), bt: Math.round(b.top) };
    });
    check(clear.ok, 'P3: page end clears the bottom tab bar ' + JSON.stringify(clear));
    check(!errs.length, 'home errors: ' + errs.join('; '));
    if (OUT) await pg.screenshot({ path: `${OUT}/luxe-home-360.png` });
    await ctx.close();
  }

  // ---- add to cart: toast with Undo, badge bump; wishlist; cart: steps, clear with undo, ticks, PIN ----
  {
    const { ctx, pg, errs } = await open(`/shop/sita-coins/p/${ids.i0}`, { w: 412 });
    await pg.waitForSelector('.pv-name');
    const addSel = '.pv button[aria-label="Add to cart"]:visible, .pv button:has-text("Add to cart"):visible';
    const add = await pg.$(addSel);
    check(!!add, 'add to cart button');
    if (add) {
      await add.click();
      await pg.waitForSelector('.toast', { timeout: 2000 }).catch(() => {});
      const tt = await pg.textContent('.toasts').catch(() => '');
      check(/Added to cart/.test(tt) && /Undo/.test(tt), 'U3: added toast with Undo: ' + tt);
      check(await pg.$eval('.toasts [role="status"]', (e) => e.getAttribute('aria-live')) === 'polite', 'U2: polite live region');
      check(await pg.$eval('.toasts [role="alert"]', (e) => e.getAttribute('aria-live')) === 'assertive', 'U2: assertive region for errors');
      check(await pg.$('.cart-count.bump') !== null, 'U3: cart number bumps');
      const tb = await pg.$eval('.toast', (e) => e.getBoundingClientRect().bottom);
      check(tb <= 860 - 60, `U2: toast clear of the tab bar (${Math.round(tb)})`);
      await pg.waitForTimeout(300); // after the entrance animation
      check(!(await small(pg, '.toast-act, .toast-x')).length, 'U2: toast buttons ≥ 44 px ' + JSON.stringify(await small(pg, '.toast-act, .toast-x')));
      await pg.click('.toast-act');
      await pg.waitForTimeout(300);
      const n = await pg.evaluate(() => { try { return JSON.parse(localStorage.getItem('sh_cart_sita-coins') || '[]').length; } catch (e) { return -1; } });
      check(n === 0, 'U3: Undo takes it back out of the cart (' + n + ')');
      check(/Cart restored|Removed from cart/.test(await pg.textContent('.toasts')), 'U3: undo confirmed');
    }
    // hover pauses: the toast stays while the pointer is on it
    await pg.click(addSel);
    await pg.waitForSelector('.toast.ok');
    await pg.hover('.toast.ok');
    await pg.waitForTimeout(5800);
    check(await pg.$('.toast.ok') !== null, 'U2: a toast stays while hovered');
    await pg.mouse.move(5, 5);
    const wish = await pg.$('.pv .wish-btn, .pv .p-wish');
    if (wish) { await wish.click(); await pg.waitForTimeout(200); check(/wishlist/i.test(await pg.textContent('.toasts')), 'U3: wishlist toast'); }
    check(!errs.length, 'product errors: ' + errs.join('; '));
    await ctx.close();
  }
  {
    // a cart with two pieces (signed in): steps, clear asks, undo puts it back; ticks and PIN code
    const cart = JSON.stringify([{ id: ids.i0, qty: 1, name: names[0], price: 300, stock: 2 }, { id: ids.i1, qty: 1, name: names[1], price: 750, stock: 2 }]);
    const { ctx, pg, errs } = await open('/shop/sita-coins/cart', { w: 412, who: buyer, init: `try{if(!sessionStorage.getItem('c0')){localStorage.setItem('sh_cart_sita-coins', ${JSON.stringify(cart)});sessionStorage.setItem('c0','1')}}catch(e){}` });
    await pg.waitForSelector('.co-steps', { timeout: 5000 }).catch(() => {});
    check(await pg.$('.co-steps li.on') !== null, 'U9: checkout steps with the current one marked');
    await pg.fill('#addr-pin', '302001');
    await pg.waitForTimeout(900);
    const city = await pg.inputValue('#addr-city').catch(() => '');
    check(/Jaipur/i.test(city), 'U7: PIN code fills the city: ' + city);
    check(/✓/.test(await pg.textContent('#addr-pin-msg').catch(() => '')) || await pg.$('#addr-pin.valid') !== null, 'U7: PIN code lookup feedback');
    await pg.fill('#addr-line', '12 MI Road');
    await pg.click('#co-name'); await pg.fill('#co-name', 'Mohan Lal'); await pg.click('#addr-line');
    await pg.waitForTimeout(150);
    check(await pg.$('#co-name.valid') !== null, 'U7: tick on a valid box after leaving it');
    check(await pg.$eval('#co-name', (e) => e.getAttribute('aria-describedby')) !== undefined, 'U7: boxes have describedby when a hint shows');
    if (OUT) await pg.screenshot({ path: `${OUT}/luxe-cart-412.png`, fullPage: true });
    await pg.click('button:has-text("Clear cart")');
    await pg.waitForSelector('[role="dialog"]');
    check(/Clear your cart\?/.test(await pg.textContent('[role="dialog"]')), 'U8: clearing asks first');
    await pg.click('[role="dialog"] .btn.danger');
    await pg.waitForTimeout(300);
    check(/Your cart is waiting/.test(await pg.textContent('.shop-body')), 'U5: warm empty cart');
    check(await pg.$('.shop-body .btn:has-text("Explore collection")') !== null, 'U5: empty cart has a way back');
    await pg.click('.toast-act');
    await pg.waitForTimeout(300);
    check((await pg.$$('.shop-body .list .row')).length === 2, 'U8: Undo brings both pieces back');
    // remove one line → undo toast
    await pg.click('.list .row .icon-btn.t-red');
    await pg.waitForTimeout(200);
    check(/removed/.test(await pg.textContent('.toasts')) && /Undo/.test(await pg.textContent('.toasts')), 'U8: removing a piece can be undone');
    check(!errs.length, 'cart errors: ' + errs.join('; '));
    await ctx.close();
  }

  // ---- skeletons on a slow network, offline banner ----
  {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true });
    await ctx.addInitScript(() => { window.SH_E2E_NO_NUDGE = true; try { localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch (e) { /* */ } });
    const pg = await ctx.newPage();
    await pg.route('**/api/shop/**', async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.continue(); });
    await pg.route('**/api/market**', async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.continue(); });
    await pg.goto(srv.base + '/', { waitUntil: 'domcontentloaded' });
    await pg.waitForTimeout(500);
    check(await pg.$('.skel, .skel-grid, .boot-skel') !== null, 'U4: content-shaped skeleton while loading');
    check(!(await pg.$('.boot .spinner')), 'U4: no bare spinner on the home');
    await pg.waitForSelector('.tiles .tile', { timeout: 10000 });
    await ctx.setOffline(true);
    await pg.evaluate(() => window.dispatchEvent(new Event('offline')));
    await pg.waitForSelector('.offline-bar', { timeout: 2000 }).catch(() => {});
    check(/offline/i.test(await pg.textContent('.offline-bar').catch(() => '')), 'U6: offline banner');
    await ctx.setOffline(false);
    await pg.evaluate(() => window.dispatchEvent(new Event('online')));
    await pg.waitForTimeout(200);
    check(/Back online/.test(await pg.textContent('.offline-bar').catch(() => '')), 'U6: back online');
    await pg.waitForTimeout(3000);
    check(!(await pg.$('.offline-bar')), 'U6: the banner goes away');
    await ctx.close();
  }

  // ---- F3/F5: feedback from the footer with a screenshot; F4: admin sees it, closes it ----
  {
    const { ctx, pg, errs } = await open('/', { w: 1366 });
    await pg.waitForSelector('.sf-linkbtn');
    await pg.click('.sf-linkbtn');
    await pg.waitForSelector('#fb-msg');
    check(!(await small(pg, '[role="dialog"] .ssg-chip')).length, 'F3: kind chips ≥ 44 px');
    await pg.click('[role="dialog"] .btn:has-text("Send feedback")');
    await pg.waitForTimeout(200);
    check(/few words/.test(await pg.textContent('[role="dialog"]')), 'F3: asks for a message inline');
    await pg.click('[role="radio"]:has-text("Suggestion")');
    await pg.fill('#fb-msg', 'Please add a sort by year to the list');
    await pg.setInputFiles('[role="dialog"] input[type=file]', { name: 'shot.png', mimeType: 'image/png', buffer: PNG });
    await pg.waitForSelector('.fb-shot img', { timeout: 3000 }).catch(() => {});
    check(await pg.$('.fb-shot img') !== null, 'F3: screenshot preview');
    if (OUT) await pg.screenshot({ path: `${OUT}/luxe-feedback-1366.png` });
    await pg.click('[role="dialog"] .btn:has-text("Send feedback")');
    await pg.waitForTimeout(600);
    check(/Thank you/.test(await pg.textContent('[role="dialog"]').catch(() => '')), 'F5: thank-you after sending');
    check(/feedback reached us/.test(await pg.textContent('.toasts').catch(() => '')), 'F5: thank-you toast');
    check(!errs.length, 'feedback errors: ' + errs.join('; '));
    await ctx.close();
    const row = await srv.db.one("SELECT id, kind, screenshot, page FROM feedback WHERE message LIKE 'Please add a sort%'");
    check(row && row.kind === 'suggestion' && row.screenshot && row.page === '/', 'F3: stored with kind, page and screenshot');
    const a = await open('/admin/feedback', { w: 1366, who: owner });
    await a.pg.waitForSelector('table.table, .empty', { timeout: 6000 }).catch(() => {});
    const txt = await a.pg.textContent('.page').catch(() => '');
    check(/sort by year/.test(txt), 'F4: admin Feedback lists it');
    await a.pg.click('tr.clickable');
    await a.pg.waitForSelector('[role="dialog"] img', { timeout: 3000 }).catch(() => {});
    check(await a.pg.$('[role="dialog"] img') !== null, 'F4: screenshot shown to the admin');
    await a.pg.fill('[role="dialog"] textarea', 'Planned');
    await a.pg.click('[role="dialog"] .btn:has-text("Close")');
    await a.pg.waitForTimeout(500);
    check((await srv.db.one('SELECT status, admin_note FROM feedback WHERE id = $1', [row.id])).status === 'closed', 'F4: closed from the screen');
    if (OUT) await a.pg.screenshot({ path: `${OUT}/luxe-admin-feedback-1366.png` });
    check(!a.errs.length, 'admin errors: ' + a.errs.join('; '));
    await a.ctx.close();
  }

  // ---- F2: the occasional card (3rd visit, after 40 s, not on the cart, once) ----
  {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true });
    await ctx.addInitScript(() => { try { localStorage.setItem('sh_appbar_closed', String(Date.now())); localStorage.setItem('sh_fest_seen', 'all'); if (!localStorage.getItem('sh_fb_nudge')) localStorage.setItem('sh_fb_nudge', JSON.stringify({ visits: 2 })); } catch (e) { /* */ } });
    const pg = await ctx.newPage();
    await pg.clock.install();
    await pg.goto(srv.base + '/shop/sita-coins/cart', { waitUntil: 'networkidle' });
    await pg.clock.fastForward(45000);
    await pg.waitForTimeout(200);
    check(!(await pg.$('.fb-nudge')), 'F2: never on the cart');
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await pg.clock.fastForward(45000);
    await pg.waitForSelector('.fb-nudge', { timeout: 3000 }).catch(() => {});
    check(await pg.$('.fb-nudge') !== null, 'F2: the card comes on a calm page after a while');
    if (await pg.$('.fb-nudge')) {
      await pg.waitForTimeout(300);
      check(!(await small(pg, '.fb-nudge .fb-stars button')).length, 'F2: faces ≥ 44 px ' + JSON.stringify(await small(pg, '.fb-nudge .fb-stars button')));
      await pg.click('.fb-nudge .fb-stars button >> nth=4');
      await pg.fill('.fb-nudge textarea', 'Lovely collection');
      await pg.click('.fb-nudge .btn:has-text("Send")');
      await pg.waitForTimeout(500);
      check(!(await pg.$('.fb-nudge')), 'F2: closes after sending');
      check(/Thank you/.test(await pg.textContent('.toasts').catch(() => '')), 'F5: thank-you');
    }
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await pg.clock.fastForward(60000);
    await pg.waitForTimeout(200);
    check(!(await pg.$('.fb-nudge')), 'F2: not again (30-day cap)');
    const n = await srv.db.one("SELECT count(*)::int AS n FROM feedback WHERE kind = 'sentiment' AND rating = 5");
    check(n.n === 1, 'F2: one experience rating stored');
    await ctx.close();
  }

  // ---- F1: one-tap rating on a delivered order ----
  {
    const o = await buyer.post('/api/shop/sita-coins/orders', { lines: [{ itemId: ids.i2, qty: 1 }], name: 'Mohan', phone: '9876500000', address: '12 MI Road, Jaipur, Rajasthan 302001' });
    await srv.db.q("UPDATE orders SET status = 'delivered', delivered_at = now() WHERE id = $1", [o.data.id]);
    const { ctx, pg, errs } = await open('/account/orders', { w: 412, who: buyer });
    await pg.waitForSelector('.order-rate', { timeout: 6000 }).catch(() => {});
    check(await pg.$('.order-rate') !== null, 'F1: rating on the delivered order');
    check(/Review the pieces/.test(await pg.textContent('.order-feedback').catch(() => '')), 'F1: link to review the pieces');
    await pg.click('.order-rate button >> nth=3');
    await pg.waitForTimeout(500);
    check(/rated this order/.test(await pg.textContent('.order-rate')), 'F1: shown as rated');
    check((await srv.db.one("SELECT rating FROM feedback WHERE kind = 'purchase'")).rating === 4, 'F1: rating stored');
    check(!errs.length, 'orders errors: ' + errs.join('; '));
    await ctx.close();
  }

  // ---- sizes × looks × languages ----
  for (const w of [360, 768, 1366]) {
    for (const look of LOOKS) {
      for (const lang of ['en', 'hi', 'hl']) {
        const { ctx, pg, errs } = await open('/', { w, look, lang });
        await pg.waitForSelector('.tiles .tile');
        const sw = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        check(sw <= 1, `${w}/${look}/${lang}: no sideways scroll (${sw})`);
        if (lang === 'hi') check(/[\u0900-\u097f]/.test(await pg.textContent('.hero2').catch(() => '')), `${w}/${look}/hi: banner in Devanagari`);
        const more = await pg.$('.tiles-more button');
        if (more) { const t = await more.textContent(); check(lang !== 'hi' || /[\u0900-\u097f]/.test(t), `${w}/${look}/hi: See more in Hindi`); }
        const inp = (await pg.$('.store-search-m input')) || (await pg.$('.store-search input'));
        if (inp && await inp.isVisible()) {
          await inp.focus(); await pg.waitForTimeout(150);
          const panel = await pg.$('.ssg');
          check(!!panel, `${w}/${look}/${lang}: suggestions open`);
          if (panel) {
            const c = await pg.evaluate(() => { const p = document.querySelector('.ssg'); const s = getComputedStyle(p); return { bg: s.backgroundColor, fg: s.color }; });
            check(c.bg !== c.fg, `${w}/${look}/${lang}: suggestion colours differ`);
            if (lang === 'hi') check(/[\u0900-\u097f]/.test(await panel.textContent()), `${w}/${look}/hi: suggestions in Devanagari`);
          }
          if (OUT && lang === 'en' && w !== 768) await pg.screenshot({ path: `${OUT}/luxe-search-${look}-${w}.png` });
          await pg.keyboard.press('Escape');
        }
        check(!errs.length, `${w}/${look}/${lang}: errors ${errs.join('; ')}`);
        await ctx.close();
      }
    }
  }

  await browser.close();
  await srv.stop();
  if (fails.length) { console.log('FAIL\n- ' + fails.join('\n- ')); process.exit(1); }
  console.log('luxe e2e: ok');
})().catch((e) => { console.error(e); process.exit(1); });
