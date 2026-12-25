'use strict';
/**
 * Shopping journey in a real browser: search > filter > product > cart > checkout, at 360, 412, 768 and 1366 px,
 * in the three looks (Pearl White, Royal Green, Luxury Black), with one and two sellers in the cart. Also "Page not found".
 * Checks: search box visible without scrolling on phones, search results, no-result help, delivery line, per-seller totals
 * before any personal details, cart header contrast (text 4.5:1, icons 3:1), no page errors, no sideways scrolling.
 * Run: DB_PASSWORD=… SHOTS=/some/dir node test/e2e/journey.js
 */
const path = require('path');
const { chromium } = require('playwright');
const { startServer, Client2, register, lastCode } = require('../helpers');

const SHOTS = process.env.SHOTS || '';
const WIDTHS = [360, 412, 768, 1366];
const LOOKS = ['pearl', 'green', 'black'];

/* WCAG contrast of the text colour against the colour actually behind it (translucent layers composed down to the page) */
const CONTRAST = () => {
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const behind = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } }
    let col = { r: 255, g: 255, b: 255, a: 1 };
    const html = parse(getComputedStyle(document.documentElement).backgroundColor);
    if (html && html.a > 0) col = over(html, col);
    for (let k = layers.length - 1; k >= 0; k--) col = over(layers[k], col);
    return col;
  };
  window.__contrast = (el) => { const fg = parse(getComputedStyle(el).color); const bg = behind(el); const a = lum(over(fg, bg)); const b = lum(bg); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100; };
};

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };
  try {
    // ---- data: seller A (with delivery terms) and seller B (without) ----
    const a = new Client2(srv.base);
    await register(srv, a, 'journey-a@example.com', 'Sita', 'Sita Coins');
    await a.put('/api/admin/site', { homeLayout: 'list' }); // these checks use the long product list; the tile home page has its own test (e2e/tiles.js)
    await a.put('/api/business', { name: 'Sita Coins', whatsapp: '919800000000', deliveryCharge: '80', freeDeliveryAbove: '2000', deliveryTime: 'Dispatched in 2 days, delivered in 4–7 days' });
    const plan = (await a.post('/api/admin/plans', { name: 'Starter', price: 0, days: 30, maxProducts: 50, sort: 1 })).data;
    const cat = async (c, n) => (await c.post('/api/categories', { name: n })).data.id;
    const aNotes = await cat(a, 'Banknotes'); const aCoins = await cat(a, 'Coins');
    const add = (c, o) => c.post('/api/items', { salePrice: 500, openingStock: 2, published: true, ...o });
    await add(a, { name: '1943 India One Anna', categoryId: aCoins, country: 'India', denomination: '1 Anna', yearSeries: '1943', grade: 'XF', salePrice: 300 });
    await add(a, { name: 'India 1943 Two Annas', categoryId: aCoins, country: 'India', denomination: '2 Annas', yearSeries: '1943', grade: 'AU', salePrice: 450 });
    await add(a, { name: 'India 10 Rupees Gandhi Centenary 1969', categoryId: aNotes, country: 'India', denomination: '10 Rupees', yearSeries: '1969', grade: 'UNC', governor: 'L K Jha', serialNo: '76A 123456', salePrice: 1200 });
    await add(a, { name: '500 Rupees Mahatma Gandhi New Series 2017', categoryId: aNotes, country: 'India', denomination: '500 Rupees', yearSeries: '2017', grade: 'UNC', salePrice: 700 });
    const b = new Client2(srv.base);
    await b.post('/api/auth/otp/send', { email: 'journey-b@example.com', purpose: 'register', name: 'Ravi', businessName: 'Ravi Numismatics', planId: plan.id, consent: true });
    await b.post('/api/auth/otp/verify', { email: 'journey-b@example.com', purpose: 'register', code: lastCode(srv.mailer, 'journey-b@example.com') });
    const req = (await a.get('/api/admin/partners?status=pending')).data[0];
    await a.post(`/api/admin/partners/${req.id}/approve`, { planId: plan.id, paid: true });
    await b.get('/api/auth/me');
    await b.put('/api/business', { name: 'Ravi Numismatics' });
    const bNotes = await cat(b, 'Banknotes');
    await add(b, { name: 'USA 1 Dollar 1957 Silver Certificate', categoryId: bNotes, country: 'USA', denomination: '1 Dollar', yearSeries: '1957', grade: 'VF', salePrice: 900, openingStock: 1 });
    const shops = (await new Client2(srv.base).get('/api/market')).data.shops;
    const slugA = shops.find((s) => s.name === 'Sita Coins').slug;
    const slugB = shops.find((s) => s.name === 'Ravi Numismatics').slug;

    for (const look of LOOKS) {
      for (const w of WIDTHS) {
        const phone = w < 768;
        const tag = `${look}-${w}`;
        const ctx = await browser.newContext({ viewport: { width: w, height: phone ? 780 : 900 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1 });
        await ctx.addInitScript(([lk]) => { try { localStorage.setItem('sh_look', lk); localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_app_banner', String(Date.now())); } catch (e) { /* */ } }, [look]);
        await ctx.addInitScript(CONTRAST);
        const pg = await ctx.newPage();
        const errs = [];
        pg.on('pageerror', (e) => errs.push(e.message));
        pg.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push(m.text()); });
        const shot = (n) => SHOTS && pg.screenshot({ path: path.join(SHOTS, `journey-${tag}-${n}.png`) });

        // 1. home: the search box without scrolling
        await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
        const sb = await pg.evaluate(() => { const i = [...document.querySelectorAll('input[type=search]')].find((x) => x.getBoundingClientRect().width > 0); if (!i) return null; const r = i.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
        ok(sb && sb.bottom <= (phone ? 780 : 900), `${tag}: search box visible without scrolling (${JSON.stringify(sb)})`);
        if (phone) ok(sb && sb.bottom < 200, `${tag}: phone search box sits in the header area (${sb && sb.bottom}px)`);
        ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: no sideways scrolling on the home page`);
        await shot('1-home');

        // 1b. short card titles with the serial line; "Single piece" (no urgency); collection page
        const card = pg.locator('.store-grid .p-card', { hasText: 'Centenary' }).first();
        ok((await card.locator('.p-name').innerText()) === 'India 10 Rupees · 1969 · Gandhi Centenary' && (await card.locator('.p-serial').innerText()) === 'Serial 76A 123456', `${tag}: short card title + serial line`);
        ok((await card.locator('.p-name').getAttribute('title')) === 'India 10 Rupees Gandhi Centenary 1969', `${tag}: full name kept as the tooltip`);
        const usa = await pg.locator('.store-grid .p-card', { hasText: '1 Dollar' }).first().locator('.one-badge').innerText().catch(() => '');
        ok(usa === 'Single piece', `${tag}: quantity 1 shows "Single piece" (${usa})`);
        ok(!(await pg.getByText(/Only 1 left/).count()), `${tag}: no "Only 1 left"`);
        const fc = pg.locator('.rb-coll-card', { hasText: 'Rare coins' });
        if (await fc.count()) {
          await fc.first().click();
          await pg.waitForURL(/\/collection\/rare-coins$/);
        } else await pg.goto(srv.base + '/collection/rare-coins', { waitUntil: 'networkidle' });
        await pg.waitForSelector('.coll-head h1');
        const served = (/<title>([^<]*)<\/title>/.exec(await (await fetch(srv.base + '/collection/rare-coins')).text()) || [])[1];
        const ch = await pg.evaluate(() => ({ h1: document.querySelector('.coll-head h1').textContent, crumb: [...document.querySelectorAll('.crumbs li')].map((l) => l.textContent).join(' > '), count: document.querySelector('.coll-count').textContent,
          hero: !!document.querySelector('.rb-hero, .rb-trust, .cat-icons, .rb-coll, .rb-rail'), title: document.title, desc: document.querySelector('meta[name=description]').content, cards: document.querySelectorAll('.store-grid .p-card').length }));
        ok(ch.h1 === 'Old & Rare Coins for Collectors' && ch.crumb === 'Home > Rare coins' && ch.count === '2 pieces' && ch.cards === 2 && !ch.hero, `${tag}: collection page: breadcrumb, H1, count, products, no hero (${JSON.stringify(ch)})`);
        ok(served && ch.title === served.replace(/&amp;/g, '&') && /2 pieces now\./.test(ch.desc), `${tag}: collection title/description match the server (${ch.title} | ${served})`);
        await shot('1c-collection');
        await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });

        // 2. search
        const box = pg.locator('input[type=search]:visible').first();
        // the full product name (cards show a short title; the full name is in its tooltip)
        const names = async () => pg.locator('.store-grid .p-card .p-name').evaluateAll((els) => els.map((e) => e.title || e.textContent));
        await box.fill('1943 anna'); await pg.waitForTimeout(250);
        let n = await names();
        ok(n[0] && /1943 India One Anna/.test(n[0]), `${tag}: "1943 anna" finds the One Anna first (${n[0]})`);
        await box.fill('gandi'); await pg.waitForTimeout(250);
        n = await names();
        ok(n.length === 2 && n.every((x) => /Gandhi/.test(x)), `${tag}: "gandi" finds the 2 Gandhi notes (${n.length})`);
        await box.fill('india 1943'); await pg.waitForTimeout(250);
        const s1 = (await names()).sort().join('|');
        await box.fill('1943 india'); await pg.waitForTimeout(250);
        ok(s1 && s1 === (await names()).sort().join('|'), `${tag}: "india 1943" = "1943 india"`);
        await box.fill('nepal 1999'); await pg.waitForTimeout(250);
        const nr = await pg.evaluate(() => { const x = document.querySelector('.no-results'); return x ? { cats: x.querySelectorAll('.nr-cats .cat-chip').length, wa: !!x.querySelector('.nr-wa a[href*="wa.me"]') } : null; });
        ok(nr && nr.cats > 0 && nr.wa, `${tag}: no results shows categories and WhatsApp (${JSON.stringify(nr)})`);
        await shot('2-no-results');
        await box.fill(''); await pg.waitForTimeout(250);

        // 3. filter (category), then 4. product
        const chip = pg.locator('.cat-ico:visible, .cat-chip:visible', { hasText: 'Coins' }).first();
        if (await chip.count()) { await chip.click(); await pg.waitForTimeout(250); ok((await names()).every((x) => /Anna/.test(x)), `${tag}: Coins filter shows coins only`); }
        else ok(false, `${tag}: no category filter found`);

        // 3b. filter sheet: grade with counts, chips, the address, Back and a shared link
        await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
        await pg.locator('.filter-btn:visible').first().click();
        await pg.waitForSelector('.sf-sheet'); await pg.waitForTimeout(350); // slides up
        const sheet = await pg.evaluate(() => { const s = document.querySelector('.sf-sheet'); const r = s.getBoundingClientRect(); return { fixed: getComputedStyle(s).position === 'fixed', bottom: Math.round(window.innerHeight - r.bottom), dialog: s.getAttribute('role'), groups: [...s.querySelectorAll('.sf-field[role=group]')].map((g) => g.getAttribute('aria-label')) }; });
        if (phone) ok(sheet.fixed && sheet.bottom === 0 && sheet.dialog === 'dialog', `${tag}: phone filters open as a bottom sheet (${JSON.stringify(sheet)})`);
        else ok(!sheet.fixed, `${tag}: bigger screens keep the filter panel in the page`);
        ok(['Grade', 'Country', 'Denomination', 'Signatory'].every((g) => sheet.groups.includes(g)), `${tag}: filter groups ${sheet.groups.join(',')}`);
        const unc = pg.locator('.sf-sheet .sf-field[aria-label="Grade"] .cat-chip', { hasText: 'UNC' }).first();
        ok(/UNC\s*2/.test(await unc.innerText()), `${tag}: UNC shows its count (${await unc.innerText()})`);
        ok(!(await pg.locator('.sf-sheet .sf-field[aria-label="Fancy number"]').count()), `${tag}: an empty filter group (no fancy notes) is hidden`);
        await unc.click();
        await pg.locator('.sf-sheet .sf-field[aria-label="Country"] .cat-chip', { hasText: 'India' }).first().click();
        await pg.locator('.sf-sheet input[aria-label="To year"]').fill('1970');
        await pg.waitForTimeout(300);
        ok(/Show 1 product\b/.test(await pg.locator('.sf-actions .btn').last().innerText()), `${tag}: the sheet button counts the result`);
        if (phone) { await shot('3b-filter-sheet'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(200); ok(!(await pg.locator('.sf-sheet').count()), `${tag}: Esc closes the sheet`); }
        else await pg.locator('.sf-actions .btn').last().click();
        n = await names();
        ok(n.length === 1 && /Centenary/.test(n[0]), `${tag}: UNC + India + up to 1970 leaves the 1969 note (${n.join('|')})`);
        const url = pg.url();
        ok(/grade=UNC/.test(url) && /country=India/.test(url) && /y=-1970/.test(url), `${tag}: filters are in the address (${url})`);
        const chips = await pg.locator('.active-chips .act-chip').allTextContents();
        ok(chips.length === 3, `${tag}: 3 removable chips (${chips.join(',')})`);
        await shot('3c-filtered');
        await pg.locator('.active-chips .act-chip', { hasText: 'Year' }).click(); await pg.waitForTimeout(250);
        ok((await names()).length === 2 && !/[?&]y=/.test(pg.url()), `${tag}: removing the year chip widens the list and the address`);
        // open a product and come Back: the filters stay
        await pg.locator('.store-grid .p-card .p-name').first().click();
        await pg.waitForSelector('.pv-assure');
        await pg.goBack(); await pg.waitForTimeout(500);
        ok((await names()).length === 2 && /grade=UNC/.test(pg.url()), `${tag}: Back from a product keeps the filters (${pg.url()})`);
        // a shared link opens with the same filters
        const p2 = await ctx.newPage();
        await p2.goto(srv.base + '/?grade=UNC&country=India&y=-1970', { waitUntil: 'networkidle' });
        const shared = await p2.locator('.store-grid .p-card .p-name').evaluateAll((els) => els.map((e) => e.title || e.textContent));
        ok(shared.length === 1 && /Centenary/.test(shared[0]) && (await p2.locator('.active-chips .act-chip').count()) === 3, `${tag}: a shared filter link opens filtered (${shared.join('|')})`);
        await p2.close();
        await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
        await pg.locator('.store-grid .p-card', { hasText: '1 Anna' }).first().locator('.p-name').click();
        await pg.waitForSelector('.pv-delivery');
        const del = await pg.locator('.pv-delivery').innerText();
        ok(/Delivery & handling ₹80/.test(del) && /free above ₹2,000/.test(del) && /Dispatched in 2 days/.test(del), `${tag}: product page delivery line (${del})`);
        await pg.waitForTimeout(600); // the product view slides in
        const trust = await pg.locator('.pv-assure').innerText();
        ok(/Grade: XF/.test(trust) && /Extremely Fine/.test(trust) && /Seller: Sita Coins/.test(trust) && /Returns/.test(trust), `${tag}: product page grade, seller and returns (${trust.replace(/\s+/g, ' ').slice(0, 120)})`);
        // returns rule is written out in the "Before you order" box (no click needed)
        ok(/unboxing video/.test(await pg.locator('.pv-assure').innerText()), `${tag}: returns summary with the unboxing video rule`);
        ok(!/guarantee/i.test(await pg.locator('.pv-assure').innerText()), `${tag}: no guarantee text (none given)`);
        await shot('3-product');
        await pg.keyboard.press('Escape');

        // 5. cart: one seller, then two
        await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
        await pg.locator('.store-grid .p-card', { hasText: '1 Anna' }).first().locator('.p-add').click();
        await pg.goto(srv.base + `/shop/${slugA}/cart`, { waitUntil: 'networkidle' });
        const one = await pg.evaluate(() => { const s = document.querySelector('.cart-sum'); const firstInput = document.querySelector('.shop-body input:not([type=search])'); return { text: s && s.innerText, before: !!(s && (!firstInput || (s.compareDocumentPosition(firstInput) & Node.DOCUMENT_POSITION_FOLLOWING))) }; });
        ok(one.text && /Items\s*₹300/.test(one.text) && /Delivery & handling\s*₹80/.test(one.text) && /Total to pay\s*₹380/.test(one.text), `${tag}: one-seller cart totals (${one.text && one.text.replace(/\s+/g, ' ')})`);
        ok(one.before, `${tag}: the total is shown before any personal details`);
        const cr = await pg.evaluate(() => { const h = document.querySelector('.shop-top'); const t = h.querySelector('.shop-name'); const i = h.querySelector('.icon-btn'); return { text: window.__contrast(t), icon: window.__contrast(i) }; });
        ok(cr.text >= 4.5, `${tag}: cart header text contrast ${cr.text}:1`);
        ok(cr.icon >= 3, `${tag}: cart header icon contrast ${cr.icon}:1`);
        await shot('4-cart-one');
        // checkout form: PIN code fills city and state; inline errors; the button names the amount
        const form = await pg.evaluate(() => {
          const g = (id) => document.getElementById(id);
          return { pin: g('addr-pin') && [g('addr-pin').getAttribute('inputmode'), g('addr-pin').getAttribute('autocomplete')], tel: g('co-phone') && [g('co-phone').type, g('co-phone').getAttribute('autocomplete')],
            email: g('co-email') && g('co-email').getAttribute('autocomplete'), line: g('addr-line') && g('addr-line').getAttribute('autocomplete'), city: !!g('addr-city'), state: !!g('addr-state'), lm: !!g('addr-landmark'),
            btn: [...document.querySelectorAll('.checkout-card button[type=submit]')].map((b) => b.innerText).join('|') };
        });
        ok(form.pin && form.pin[0] === 'numeric' && form.pin[1] === 'postal-code' && form.tel[0] === 'tel' && form.tel[1] === 'tel' && form.email === 'email' && form.line === 'address-line1' && form.city && form.state && form.lm, `${tag}: checkout fields and their keyboard/autofill hints (${JSON.stringify(form)})`);
        ok(/^Place order · ₹380$/.test(form.btn), `${tag}: button "Place order · ₹380" (${form.btn})`);
        await pg.locator('#co-name').fill('Asha');
        await pg.locator('#co-phone').fill('12345');
        await pg.locator('.checkout-card button[type=submit]').click(); await pg.waitForTimeout(200);
        const inl = await pg.evaluate(() => ({ alerts: [...document.querySelectorAll('.checkout-card .field.has-err')].length, focus: document.activeElement && document.activeElement.id, name: document.getElementById('co-name').value }));
        ok(inl.alerts >= 4 && inl.focus === 'co-phone' && inl.name === 'Asha', `${tag}: inline errors, focus on the first wrong box, typed data kept (${JSON.stringify(inl)})`);
        await pg.locator('#addr-pin').fill('302001');
        await pg.waitForFunction(() => document.getElementById('addr-city').value === 'Jaipur', null, { timeout: 5000 }).catch(() => {});
        const filled = await pg.evaluate(() => [document.getElementById('addr-city').value, document.getElementById('addr-state').value]);
        ok(filled[0] === 'Jaipur' && filled[1] === 'Rajasthan', `${tag}: PIN code 302001 fills Jaipur, Rajasthan (${filled})`);
        await pg.locator('#addr-pin').fill('199999'); await pg.waitForTimeout(400);
        ok(/not found/.test(await pg.locator('#addr-pin-msg').innerText()), `${tag}: an unknown PIN code asks for manual entry`);
        await pg.locator('.how-buy summary').click();
        const steps = (await pg.locator('.how-buy .steps li .st-t').allTextContents()).map((x) => x.replace(/ – (done|next)$/, ''));
        ok(steps.join('>') === 'Order placed>Seller confirms>Invoice sent>You pay>Shipped>Delivered', `${tag}: the order timeline at checkout (${steps.join('>')})`);
        await shot('4b-checkout');
        await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
        await pg.locator('.store-grid .p-card', { hasText: 'USA 1 Dollar' }).first().locator('.p-add').click();
        await pg.goto(srv.base + '/cart', { waitUntil: 'networkidle' });
        const two = await pg.evaluate(() => ({ shops: document.querySelectorAll('.cart-shop').length, text: document.querySelector('.shop-body').innerText }));
        ok(two.shops === 2, `${tag}: two-seller cart shows 2 shops (${two.shops})`);
        ok(/Total\s*₹380/.test(two.text) && /Total\s*₹1,000/.test(two.text), `${tag}: each seller's total (own delivery ₹80; site default ₹100)`);
        ok(/All shops together\s*₹1,380/.test(two.text), `${tag}: all shops together`);
        await shot('5-cart-two');
        await pg.goto(srv.base + `/shop/${slugB}/cart`, { waitUntil: 'networkidle' });
        const bt = await pg.locator('.cart-sum').innerText();
        ok(/Delivery & handling\s*₹100/.test(bt) && /Total to pay\s*₹1,000/.test(bt) && /No GST is charged/.test(bt), `${tag}: seller without own terms gets the ₹100 default, no GST`);
        ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: no sideways scrolling in the cart`);

        // 6. page not found
        const st = (await fetch(srv.base + '/no-such-page')).status;
        await pg.goto(srv.base + '/no-such-page', { waitUntil: 'networkidle' });
        const nf = await pg.evaluate(() => ({ h1: document.querySelector('h1')?.textContent, search: !!document.querySelector('.nf-search input'), cats: document.querySelectorAll('.nf-cats a').length, home: !!document.querySelector('a[href="/"]') }));
        ok(st === 404 && nf.h1 === 'Page not found' && nf.search && nf.cats > 0 && nf.home, `${tag}: Page not found (${st}, ${JSON.stringify(nf)})`);
        await shot('6-not-found');
        ok(!errs.length, `${tag}: page errors ${JSON.stringify(errs.slice(0, 3))}`);
        await ctx.close();
      }
    }
  } finally {
    await browser.close(); await srv.stop();
  }
  if (fails.length) { console.error('FAILED:\n' + fails.join('\n')); process.exit(1); }
  console.log(`OK: shopping journey at ${WIDTHS.join(', ')} px in ${LOOKS.length} looks`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
