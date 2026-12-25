'use strict';
/* Header and footer system, in a real browser:
   - footer (condensed): three labelled columns (Shop / Collectors / Company & help; no Account column), ONE WhatsApp
     line, social row, a one-line offers-by-email row with its terms as helper text, ONE slim bottom bar (© year,
     Terms, Privacy, Sitemap, how paying works, language, theme); the full "369 NUMIS" wordmark; short; no empty band;
   - product pages: the slim footer (a few links + the bottom bar);
     every link opens a real page (and the right part of it); contrast; 360 / 768 / 1366 px × 3 looks × 3 languages;
   - phones: the columns fold, tap targets ≥ 44 px, the footer is not hidden behind the bottom bar;
   - header: account, wishlist, cart, WhatsApp in that order; condenses on scroll with no layout shift;
   - Android app: no web footer, a bottom bar with Menu, the Menu screen mirrors the condensed footer; /sitemap lists
     every page (Account too);
   - admin: footer & contact settings are checked and shown.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/footer.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || '';
const LOOKS = ['pearl', 'green', 'black'];
const LANGS = { en: ['Shop', 'Collectors', 'Company & help'], hi: ['दुकान', 'संग्राहक', 'कंपनी और मदद'], hl: ['Shop', 'Collectors', 'Company aur madad'] };

const CONTRAST = () => {
  const lum = (c) => { const m = c.match(/[\d.]+/g); if (!m) return null; let [r, g, b, a = 1] = m.map(Number); if (/^color\(srgb/.test(c)) { r *= 255; g *= 255; b *= 255; } if (a < 0.5) return null; const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none') return null; /* photos and gold gradient buttons: checked by eye in the screenshots */ const l = lum(cs.backgroundColor); if (l !== null) return l; } return lum(getComputedStyle(document.body).backgroundColor) ?? 1; };
  const bad = [];
  for (const el of document.querySelectorAll('.site-foot h2, .site-foot p, .site-foot a, .site-foot span, .site-foot b, .site-foot li, .site-foot label, .site-foot small, .store-top a span, .store-top .brand-byline')) {
    if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.5) continue;
    if (el.closest('.sf-app, .btn, .lang-seg, .look-pick')) continue; // dark badge and controls: own colours
    const fg = lum(cs.color); const bg = bgOf(el); if (fg === null || bg === null) continue;
    const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    const big = parseFloat(cs.fontSize) >= 18.66 || (parseFloat(cs.fontSize) >= 14 && Number(cs.fontWeight) >= 700);
    if (ratio < (big ? 3 : 4.5)) bad.push(`${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 30)}"`);
  }
  return bad.slice(0, 5);
};

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'foot@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass', homeShop: 'sita-coins', homeLayout: 'tiles' });
  const catId = { Coins: (await owner.post('/api/categories', { name: 'Coins' })).data.id, Notes: (await owner.post('/api/categories', { name: 'Notes' })).data.id };
  for (let k = 0; k < 6; k++) await owner.post('/api/items', { name: `Note ${1940 + k}`, salePrice: 300 + k * 200, openingStock: 1, inShop: true, itemType: k % 2 ? 'coin' : 'banknote', categoryId: catId[k % 2 ? 'Coins' : 'Notes'], gift: k === 1 });

  // admin: footer settings are checked
  check((await owner.put('/api/admin/footer', { instagram: 'http://insecure.example' })).status === 400, 'footer: http link refused');
  check((await owner.put('/api/admin/footer', { email: 'not-an-email' })).status === 400, 'footer: bad email refused');
  check((await owner.put('/api/admin/footer', { phone: 'abc' })).status === 400, 'footer: bad phone refused');
  const fs = await owner.put('/api/admin/footer', { phone: '7775811068', email: 'hello@369numis.example', address: 'Sita Coins, Jaipur, Rajasthan', instagram: 'https://instagram.com/369numis', youtube: 'https://youtube.com/@369numis', newsletter: true });
  check(fs.ok && fs.data.instagram && fs.data.whatsapp === '', 'footer saved ' + JSON.stringify(fs.data));
  const pj = await (await fetch(srv.base + '/api/settings/public')).json(); const pub = (pj.data || pj).footer || {};
  check(pub.email === 'hello@369numis.example' && pub.youtube && !pub.facebook, 'public footer ' + JSON.stringify(pub));
  check((await fetch(srv.base + '/sitemap')).status === 200 && (await fetch(srv.base + '/menu')).status === 200, '/sitemap and /menu are real pages');

  const open = async (w, { look = 'pearl', lang = 'en', app = false, h } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h || 860 }, isMobile: w < 700, hasTouch: w < 700, deviceScaleFactor: 1 });
    await ctx.addInitScript(([m, l, a]) => {
      try { localStorage.setItem('sh_look', m); localStorage.setItem('sh_lang', l); localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch (e) { /* */ }
      if (a) window.SHNative = { isApp: true };
      window.__cls = 0; try { new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) { /* */ }
    }, [look, lang, app]);
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await pg.waitForSelector('.store-top');
    return { ctx, pg, errs };
  };

  // 1. every width × look × language
  for (const w of [360, 768, 1366]) {
    for (const look of LOOKS) {
      for (const lang of Object.keys(LANGS)) {
        const tag = `${w}-${look}-${lang}`;
        const { ctx, pg, errs } = await open(w, { look, lang });
        // header order and condense
        const order = await pg.evaluate(() => [...document.querySelectorAll('.store-nav > *')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.classList.contains('store-wish') ? 'wish' : e.classList.contains('store-cart') ? 'cart' : e.classList.contains('store-wa') ? 'wa' : e.classList.contains('sell') ? 'sell' : e.classList.contains('store-login') ? 'account' : 'other'));
        const ix = (k) => order.indexOf(k);
        check(ix('account') >= 0 && ix('cart') > ix('account') && (ix('wish') < 0 || (ix('wish') > ix('account') && ix('wish') < ix('cart'))) && (ix('wa') < 0 || ix('wa') > ix('cart')), `${tag}: header order ${order}`);
        const h0 = await pg.evaluate(() => document.querySelector('.store-top').getBoundingClientRect().height);
        await pg.mouse.wheel(0, 400); await pg.waitForTimeout(350);
        const cond = await pg.evaluate(() => ({ c: document.querySelector('.store-top').classList.contains('condensed'), h: document.querySelector('.store-top').getBoundingClientRect().height, tr: getComputedStyle(document.querySelector('.store-brand')).transform, by: document.querySelector('.brand-byline')?.textContent }));
        check(cond.c && Math.abs(cond.h - h0) < 1 && cond.tr !== 'none', `${tag}: header condenses without moving the page ${JSON.stringify(cond)} h0=${h0}`);
        check(cond.by === 'By Deepak Sharma', `${tag}: byline "${cond.by}"`);
        // footer
        await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await pg.waitForTimeout(300);
        const f = await pg.evaluate(() => {
          const ft = document.querySelector('.site-foot'); if (!ft) return null;
          const fr = ft.getBoundingClientRect(); const last = ft.querySelector('.sf-bar').getBoundingClientRect();
          const cols = [...ft.querySelectorAll('.sf-col')];
          const visibleLinks = [...ft.querySelectorAll('a')].filter((a) => a.getBoundingClientRect().height > 0);
          return {
            heads: [...ft.querySelectorAll('.sf-col .sf-h')].map((x) => x.textContent.trim()),
            open: cols.map((c) => c.open),
            copy: ft.querySelector('.sf-copy').textContent,
            legal: [...ft.querySelectorAll('.sf-legal-links a')].map((a) => a.getAttribute('href')),
            lang: !!ft.querySelector('.foot-lang .lang-seg, .foot-lang button'), theme: !!ft.querySelector('.foot-look .look-pick'),
            wa: !!ft.querySelector('.sf-contact a[href^="https://wa.me/917775811068"]'), waN: ft.querySelectorAll('a[href^="https://wa.me/"]').length, waText: ft.querySelector('.sf-contact a[href^="https://wa.me/"]')?.textContent.trim(), mail: !!ft.querySelector('a[href="mailto:hello@369numis.example"]'),
            words: [...ft.querySelectorAll('.bwm')].map((b) => b.textContent.trim()), account: [...ft.querySelectorAll('a')].filter((a) => /^\/account\/|^\/wishlist/.test(a.getAttribute('href') || '')).length,
            consentBox: !!ft.querySelector('.sf-news input[type="checkbox"]'), note: !!ft.querySelector('.sf-news .sf-note'), height: Math.round(fr.height),
            newsRow: (() => { const l = ft.querySelector('.sf-news > label'); const i = ft.querySelector('#sf-news-email'); const b = ft.querySelector('.sf-news button'); if (!l || !i || !b) return null; const [a, c, d] = [l, i, b].map((e) => e.getBoundingClientRect()); return Math.max(a.top, c.top, d.top) - Math.min(a.top, c.top, d.top) < 30 && Math.abs(c.top - d.top) < 4; })(),
            coarse: matchMedia('(pointer: coarse)').matches,
            social: [...ft.querySelectorAll('.sf-social a')].map((a) => a.getAttribute('aria-label')),
            trust: ft.querySelectorAll('.sf-trust li').length, news: !!ft.querySelector('.sf-news'),
            small: visibleLinks.filter((a) => a.getBoundingClientRect().height < (matchMedia('(pointer: coarse)').matches ? 43.5 : 31.5)).map((a) => a.textContent.trim().slice(0, 20)),
            tail: fr.bottom - last.bottom, legalPad: parseFloat(getComputedStyle(ft.querySelector('.sf-bar')).paddingBottom), gap: Math.round(fr.height),
            wide: document.documentElement.scrollWidth - innerWidth,
            out: [...ft.querySelectorAll('input:not(.hp), button, label, a, p')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > Math.min(innerWidth, fr.right) + 1 || r.left < -1); }).map((e) => (e.textContent || e.placeholder || e.tagName).trim().slice(0, 18)),
            covered: (() => { const ctl = [...ft.querySelectorAll('.sf-bar a, .sf-bar button, .sf-bar .sf-copy')].map((e) => e.getBoundingClientRect()).filter((r) => r.width); return [...document.querySelectorAll('.to-top, .shop-chat-btn, .cart-float')].filter((b) => { const r = b.getBoundingClientRect(); const cs = getComputedStyle(b); return r.width && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.1 && ctl.some((c) => r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top); }).map((b) => b.className); })()
          };
        });
        if (!f) { fails.push(`${tag}: no footer`); await ctx.close(); continue; }
        check(LANGS[lang].every((x) => f.heads.includes(x)) && f.heads.length === 3, `${tag}: column headings ${f.heads}`);
        check(w >= 768 ? f.open.every(Boolean) : f.open.every((x) => !x), `${tag}: columns ${w >= 768 ? 'open' : 'folded'} ${f.open}`);
        check(f.copy.includes('© ' + new Date().getFullYear()), `${tag}: © year`);
        check(['/terms', '/terms#privacy', '/sitemap'].every((x) => f.legal.includes(x)), `${tag}: legal links ${f.legal}`);
        check(f.lang && f.theme, `${tag}: language and theme switches`);
        check(f.wa && f.waN === 1 && /WhatsApp \+91 77758 11068/.test(f.waText) && f.mail, `${tag}: one WhatsApp line + email (${f.waN} WhatsApp links, "${f.waText}")`);
        check(f.social.join() === 'Instagram,YouTube', `${tag}: social ${f.social}`);
        check(f.words.length === 2 && f.words.every((x) => x === '369NUMIS'), `${tag}: full wordmark in brand block and © line ${f.words}`);
        check(!f.account, `${tag}: account pages are not in the footer (${f.account})`);
        check(!f.consentBox && f.note && f.newsRow, `${tag}: one-line offers row with helper text (row ${f.newsRow}, box ${f.consentBox})`);
        check(f.height < (w >= 1366 ? 470 : w >= 768 ? 620 : 900), `${tag}: footer height ${f.height}px`);
        check(f.trust >= 3 && f.news, `${tag}: trust row and offers box`);
        check(!f.small.length, `${tag}: small tap targets ${f.small}`);
        check(f.tail >= 0 && f.tail < 4 && f.legalPad < 60, `${tag}: no empty band under the bottom bar (${f.tail}px)`);
        check(f.wide <= 1, `${tag}: sideways scroll ${f.wide}px`);
        check(!f.out.length, `${tag}: cut off at the edge: ${f.out}`);
        check(!f.covered.length, `${tag}: floating buttons cover the last footer row: ${f.covered}`);
        const bad = await pg.evaluate(CONTRAST); check(!bad.length, `${tag}: low contrast ${bad.join(' · ')}`);
        if (w < 768) {
          await pg.locator('.sf-col summary').first().click(); await pg.waitForTimeout(150);
          const o = await pg.evaluate(() => [...document.querySelectorAll('.sf-col')].map((c) => c.open));
          check(o[0] && !o[1], `${tag}: tapping a section opens only it ${o}`);
          const bad2 = await pg.evaluate(CONTRAST); check(!bad2.length, `${tag}: low contrast (open) ${bad2.join(' · ')}`);
        }
        const cls = await pg.evaluate(() => window.__cls);
        check(cls < 0.1, `${tag}: layout shift ${cls.toFixed(3)}`);
        check(!errs.length, `${tag}: page errors ${errs.join('; ')}`);
        if (OUT && lang === 'en' && (look !== 'green' || w === 1366)) await pg.locator('.site-foot').screenshot({ path: path.join(OUT, `footer-${tag}.png`) });
        if (OUT && lang === 'hi' && look === 'black' && w === 360) await pg.locator('.site-foot').screenshot({ path: path.join(OUT, `footer-${tag}.png`) });
        await ctx.close();
      }
    }
  }

  // 2. every footer link opens a real page, and the right part of it
  {
    const { ctx, pg } = await open(1366);
    await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const links = await pg.evaluate(() => [...new Set([...document.querySelectorAll('.site-foot a[href^="/"]')].map((a) => a.getAttribute('href')))]);
    check(links.length >= 15, `footer links: ${links.length}`);
    for (const href of links) {
      await pg.goto(srv.base + href, { waitUntil: 'networkidle' });
      await pg.waitForTimeout(250);
      const r = await pg.evaluate((h) => {
        const nf = /Page not found/.test(document.body.innerText);
        const hash = h.includes('#') ? decodeURIComponent(h.split('#')[1]) : '';
        const el = hash ? document.getElementById(hash) : null;
        return { nf, hash, found: !hash || !!el, inView: !el || (el.getBoundingClientRect().top >= -2 && el.getBoundingClientRect().top < innerHeight - 40) };
      }, href);
      check(!r.nf, `${href}: page not found`);
      check(r.found && r.inView, `${href}: part "${r.hash}" ${r.found ? 'not in view' : 'missing'}`);
    }
    // offers by email: pressing Sign up next to the stated terms is the consent; saved as a lead
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    check(await pg.locator('.sf-news button[type="submit"]').isDisabled(), 'offers: Sign up waits for an email');
    await pg.fill('#sf-news-email', 'collector@example.com');
    check(/OTP/.test(await pg.locator('#sf-news-note').innerText()) && (await pg.locator('.sf-news').getAttribute('aria-describedby')) === 'sf-news-note', 'offers: terms as helper text, linked to the form');
    await pg.locator('.sf-news button[type="submit"]').click();
    await pg.waitForSelector('.sf-news-done', { timeout: 5000 }).catch(() => fails.push('offers: no thank-you'));
    const leads = await owner.get('/api/parties/crm/leads');
    const rows = leads.data?.rows || leads.data?.list || leads.data || [];
    check(Array.isArray(rows) && rows.some((l) => l.email === 'collector@example.com' && /consent given/.test(l.reason)), 'offers: saved as a lead with consent ' + JSON.stringify(leads.data).slice(0, 200));
    const anon = new Client2(srv.base); const nc = await anon.post('/api/newsletter', { email: 'x@example.com' }); check(nc.status === 400, 'offers: API refuses without consent ' + nc.status);
    await ctx.close();
  }

  // 3. phones with the bottom bar (Luxury Editorial): footer reachable, not behind the bar, no duplicate big buttons
  {
    await owner.put('/api/admin/site', { homeSkin: 'editorial' });
    const { ctx, pg } = await open(360);
    await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await pg.waitForTimeout(300);
    const r = await pg.evaluate(() => {
      const bar = document.querySelector('.ed-bnav').getBoundingClientRect(); const legal = document.querySelector('.sf-bar').getBoundingClientRect();
      const tabs = [...document.querySelectorAll('.ed-bnav > *')].map((e) => e.textContent.trim());
      const bigFootButtons = [...document.querySelectorAll('.site-foot .btn, .site-foot button')].map((e) => e.textContent.trim()).filter((x) => tabs.includes(x));
      return { below: legal.bottom <= bar.top + 1, bigFootButtons, tabs };
    });
    check(r.below, 'editorial phone: footer ends above the bottom bar');
    check(!r.bigFootButtons.length, 'editorial phone: footer repeats bottom-bar buttons ' + r.bigFootButtons);
    if (OUT) await pg.screenshot({ path: path.join(OUT, 'footer-editorial-360-end.png') });
    await ctx.close();
    await owner.put('/api/admin/site', { homeSkin: 'glass' });
  }

  // 4. Android app: no web footer; bottom bar with Menu; Menu screen = the same groups
  for (const look of LOOKS) {
    const { ctx, pg, errs } = await open(412, { app: true, look });
    const r = await pg.evaluate(() => ({ foot: document.querySelectorAll('.site-foot').length, tabs: [...document.querySelectorAll('.ed-bnav > *')].map((e) => e.textContent.trim()), byline: document.querySelector('.brand-byline')?.textContent }));
    check(r.foot === 0, `app ${look}: no web footer`);
    check(r.tabs.join('|') === 'Home|Categories|Search|Wishlist|Menu', `app ${look}: bottom bar ${r.tabs}`);
    check(r.byline === 'By Deepak Sharma', `app ${look}: byline`);
    await pg.locator('.ed-bnav a', { hasText: 'Menu' }).click();
    await pg.waitForSelector('.menu-page');
    const m = await pg.evaluate(() => ({ heads: [...document.querySelectorAll('.menu-group h2')].map((x) => x.textContent.trim()), small: [...document.querySelectorAll('.menu-page a, .menu-page button')].filter((a) => { const b = a.getBoundingClientRect(); return b.height && b.height < 43.5; }).length, wide: document.documentElement.scrollWidth - innerWidth }));
    check(['Shop', 'Collectors', 'Company & help', 'Contact', 'Settings'].every((x) => m.heads.includes(x)) && !m.heads.includes('Account'), `app ${look}: menu groups ${m.heads}`);
    const mb = await pg.evaluate(() => ({ legal: [...document.querySelectorAll('.menu-bar a')].map((a) => a.getAttribute('href')), trust: document.querySelector('.menu-trust')?.textContent || '', app: !!document.querySelector('.menu-page a[href="/app"]'), wa: document.querySelectorAll('.menu-page a[href^="https://wa.me/"]').length }));
    check(['/terms', '/terms#privacy', '/terms#returns', '/sitemap'].every((x) => mb.legal.includes(x)) && /Pay after invoice/.test(mb.trust) && mb.app && mb.wa === 1, `app ${look}: Menu has the footer's bottom bar ${JSON.stringify(mb)}`);
    check(!m.small && m.wide <= 1, `app ${look}: menu tap targets / width ${JSON.stringify(m)}`);
    check(await pg.locator('.menu-page .foot-lang .lang-seg, .menu-page .foot-lang button').count() > 0 && await pg.locator('.menu-page .look-pick').count() > 0, `app ${look}: language and theme in Menu`);
    check(!errs.length, `app ${look}: page errors ${errs.join('; ')}`);
    if (OUT) await pg.screenshot({ path: path.join(OUT, `app-menu-${look}.png`), fullPage: true });
    await ctx.close();
  }

  // 5. site map for everyone; admin card
  {
    const { ctx, pg } = await open(1366);
    await pg.goto(srv.base + '/sitemap', { waitUntil: 'networkidle' });
    check((await pg.locator('.menu-head h1').innerText()) === 'Sitemap' && await pg.locator('.menu-group').count() >= 6, 'site map page');
    check(await pg.locator('.menu-page a[href="/account/orders"]').count() === 1 && await pg.locator('.menu-page a[href="/learn"]').count() === 1, 'site map lists every page (account and learn too)');
    // product page: the slim footer
    await pg.goto(srv.base + '/?view=all', { waitUntil: 'networkidle' });
    await pg.locator('.p-card a, .p-card').first().click(); await pg.waitForSelector('.pv-name');
    await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await pg.waitForTimeout(200);
    const sl = await pg.evaluate(() => { const f = document.querySelector('.site-foot'); return f && { slim: f.classList.contains('sf-slim'), cols: !!f.querySelector('.sf-cols'), h: Math.round(f.getBoundingClientRect().height), bar: !!f.querySelector('.sf-bar .sf-legal-links'), wa: f.querySelectorAll('a[href^="https://wa.me/"]').length }; });
    check(sl && sl.slim && !sl.cols && sl.bar && sl.h < 160 && sl.wa === 1, 'product page: slim footer ' + JSON.stringify(sl));
    if (OUT) await pg.locator('.site-foot').screenshot({ path: path.join(OUT, 'footer-product-slim-1366.png') });
    await ctx.close();
    const actx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await actx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const ap = await actx.newPage();
    await ap.goto(srv.base + '/admin/tiles', { waitUntil: 'networkidle' });
    await ap.waitForSelector('.at-foot');
    check(await ap.locator('.at-foot input').first().inputValue() === '7775811068', 'admin footer card shows the phone');
    if (OUT) await ap.locator('.at-foot').screenshot({ path: path.join(OUT, 'admin-footer.png') });
    await actx.close();
  }

  await browser.close();
  await srv.stop();
  if (fails.length) { console.log('FAIL footer:\n - ' + fails.slice(0, 60).join('\n - ') + (fails.length > 60 ? `\n … ${fails.length - 60} more` : '')); process.exit(1); }
  console.log('PASS footer: 27 width × look × language views (3 columns, one WhatsApp line, full wordmark, one-line offers, one bottom bar, height, contrast, no empty band, CLS), header order + condense, every link opens its page/part, offers consent text, slim product footer, editorial phone bar clearance, app Menu mirrors the footer in 3 looks, full site map, admin');
})().catch((e) => { console.error(e); process.exit(1); });
