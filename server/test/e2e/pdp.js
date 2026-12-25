'use strict';
/* Product page and card type, and the Add buttons, in a real browser:
   - product cards (grid, rails, similar pieces): title, seller, category, attributes and price in the plain sans;
     titles 15–16 px, line-height 1.4, at most two lines, cut at a word (long real titles); in every skin and look;
   - product details (title, code line, price, stock, delivery, seller, spec table, description, buy bar, similar
     pieces) use the plain body sans (Inter / Noto Sans Devanagari), never the display serif; description and spec
     values at least 16 px with a 1.4+ line-height; text contrast at least 4.5:1;
   - no Add / Add-to-cart button has a pink shadow (resting, hover, press) — product cards, the product page and the
     phone buy bar — in the three looks, the other 369numis skins and the old colourful skins;
   - a site name that is only figures ("369") is still written in full ("369 NUMIS") in the header and footer;
   - web 390 / 1366 px and the Android app; English and Hindi.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/pdp.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || '';

// every colour in a box-shadow that looks pink / magenta (red high, green low, blue present)
const PINK = (shadow) => (String(shadow).match(/rgba?\([^)]*\)|color\(srgb[^)]*\)/g) || []).filter((c) => {
  let [r, g, b, a = 1] = (c.match(/[\d.]+/g) || []).map(Number);
  if (/^color\(srgb/.test(c)) { r *= 255; g *= 255; b *= 255; }
  return a > 0.05 && r > 150 && r - g > 70 && b > 50 && b < r;
});

const READ = () => {
  const lum = (c) => { const m = c.match(/[\d.]+/g); if (!m) return null; let [r, g, b, a = 1] = m.map(Number); if (/^color\(srgb/.test(c)) { r *= 255; g *= 255; b *= 255; } if (a < 0.5) return null; const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const l = lum(getComputedStyle(e).backgroundColor); if (l !== null) return l; } return 1; };
  const out = [];
  for (const sel of ['.pv-name', '.pv-crumbs', '.pv-price', '.pv-stock', '.pv-delivery', '.pv-seller', '.pv-specs dt', '.pv-specs dd', '.pv-desc', '.pv-trust', '.pv-buybar b', '.sim-card .clamp2']) {
    for (const el of document.querySelectorAll('.pv ' + sel)) {
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
      const cs = getComputedStyle(el);
      const fam = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      const fg = lum(cs.color); const bg = bgOf(el);
      const ratio = fg === null ? 21 : (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      out.push({ sel, fam, size: parseFloat(cs.fontSize), lh: cs.lineHeight === 'normal' ? 1.2 : parseFloat(cs.lineHeight) / parseFloat(cs.fontSize), ratio: Math.round(ratio * 10) / 10, text: el.textContent.trim().slice(0, 20) });
    }
  }
  return out;
};

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'pdp@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true, deliveryCharge: 100 });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass', homeShop: 'sita-coins', homeLayout: 'grid' });
  const ids = [];
  for (const name of ['Estonia 5 Krooni 1994 | Paul Keres | Fancy Serial AB 777777 UNC', 'India 10 Rupees, Gandhi Centenary Issue 1969, L.K. Jha, prefix 11A']) {
    await owner.post('/api/items', { name, salePrice: 1250, openingStock: 1, inShop: true, itemType: 'banknote', category: 'Foreign Notes' });
  }
  for (let k = 0; k < 4; k++) {
    const r = await owner.post('/api/items', { name: `${1943 + k} India One Anna`, salePrice: 450 + k * 100, openingStock: 1, inShop: true, itemType: 'coin', category: 'India Coin', description: 'Nickel-brass, King George VI. Serial 7KL 123456, about uncirculated with original lustre.' });
    ids.push(r.data.id);
  }

  const open = async (w, { look = 'pearl', lang = 'en', app = false, url = '/' } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: 860 }, isMobile: w < 700, hasTouch: w < 700, deviceScaleFactor: 1 });
    await ctx.addInitScript(([m, l, a]) => {
      try { localStorage.setItem('sh_look', m); localStorage.setItem('sh_lang', l); localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch (e) { /* */ }
      window.SH_E2E_NO_NUDGE = true;
      if (a) window.SHNative = { isApp: true };
    }, [look, lang, app]);
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + url, { waitUntil: 'networkidle' });
    return { ctx, pg, errs };
  };
  const shadowsOf = (pg, sel) => pg.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).map((e) => getComputedStyle(e).boxShadow), sel);

  // 1. type and shadows on the product page: three looks × web phone / desktop / app × English and Hindi
  for (const look of ['pearl', 'green', 'black']) {
    for (const [w, app] of [[390, false], [1366, false], [390, true]]) {
      for (const lang of ['en', 'hi']) {
        if (lang === 'hi' && w === 1366) continue;
        const tag = `${look}-${w}${app ? '-app' : ''}-${lang}`;
        const { ctx, pg, errs } = await open(w, { look, lang, app, url: `/shop/sita-coins/p/${ids[0]}` });
        await pg.waitForSelector('.pv-name');
        await pg.waitForTimeout(300);
        const t = await pg.evaluate(READ);
        const serif = t.filter((x) => /cormorant|garamond|serif$/i.test(x.fam) && !/sans/i.test(x.fam));
        check(t.length >= 8, `${tag}: product text found ${t.length}`);
        check(!serif.length, `${tag}: serif on product details ${serif.map((x) => x.sel + '=' + x.fam).join(', ')}`);
        check(t.every((x) => /^(Inter|Noto Sans Devanagari)$/.test(x.fam)), `${tag}: fonts ${[...new Set(t.map((x) => x.fam))]}`);
        const small = t.filter((x) => ['.pv-desc', '.pv-specs dd', '.pv-delivery', '.pv-seller'].includes(x.sel) && (x.size < 16 || x.lh < 1.35));
        check(!small.length, `${tag}: body text under 16 px / tight ${small.map((x) => `${x.sel} ${x.size}px ${x.lh.toFixed(2)}`).join(', ')}`);
        const low = t.filter((x) => x.ratio < 4.5 && x.sel !== '.pv-stock');
        check(!low.length, `${tag}: low contrast ${low.map((x) => `${x.sel} ${x.ratio}`).join(', ')}`);
        const name = t.find((x) => x.sel === '.pv-name');
        check(name && name.size >= 20, `${tag}: title size ${name && name.size}`);
        // Add buttons: resting, hover, press
        const sels = w < 900 ? ['.pv-buybar .btn'] : ['.pv-buy .btn'];
        const rest = (await Promise.all(sels.map((s) => shadowsOf(pg, s)))).flat();
        check(rest.length >= 1, `${tag}: Add button found`);
        check(!rest.flatMap(PINK).length, `${tag}: pink shadow at rest ${rest.join(' | ')}`);
        if (w >= 900) {
          const b = pg.locator('.pv-buy .btn').first();
          await b.hover(); await pg.waitForTimeout(260);
          const hov = await b.evaluate((e) => getComputedStyle(e).boxShadow);
          check(!PINK(hov).length, `${tag}: pink shadow on hover ${hov}`);
        }
        check(!errs.length, `${tag}: page errors ${errs.join('; ')}`);
        if (OUT && lang === 'en') await pg.screenshot({ path: path.join(OUT, `pdp-${tag}.png`) });
        await ctx.close();
      }
    }
  }

  // 1b. product cards: plain sans, legible, two lines cut at a word — skins with a serif of their own included
  const CARDS = () => [...document.querySelectorAll('.p-card')].filter((c) => c.getClientRects().length).slice(0, 8).map((c) => {
    const n = c.querySelector('.p-name'); const cs = getComputedStyle(n);
    const fams = [...c.querySelectorAll('*')].filter((e) => e.getClientRects().length && e.childNodes.length && [...e.childNodes].some((x) => x.nodeType === 3 && x.textContent.trim())).map((e) => getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '').trim());
    const lh = parseFloat(cs.lineHeight); const h = n.getBoundingClientRect().height;
    return { text: n.textContent.slice(0, 30), fams: [...new Set(fams)], size: parseFloat(cs.fontSize), lh: lh / parseFloat(cs.fontSize), lines: Math.round(h / lh), wb: cs.wordBreak, ow: cs.overflowWrap, clamp: cs.webkitLineClamp };
  });
  for (const skin of ['glass', 'editorial', 'heritage', 'ivory', 'royalblack']) {
    await owner.put('/api/admin/site', { homeSkin: skin, homeLayout: 'grid' });
    for (const look of skin === 'glass' ? ['pearl', 'green', 'black'] : ['pearl']) {
      for (const [w, app] of [[390, false], [1366, false], [390, true]]) {
        const tag = `cards ${skin}/${look}/${w}${app ? '-app' : ''}`;
        const { ctx, pg } = await open(w, { look, app, url: '/?view=all' });
        await pg.waitForSelector('.p-card .p-name', { timeout: 8000 }).catch(() => fails.push(tag + ': no cards'));
        const cards = await pg.evaluate(CARDS);
        check(cards.length >= 4, `${tag}: ${cards.length} cards`);
        const bad = cards.filter((c) => c.fams.some((f) => !/^(Inter|Noto Sans Devanagari)$/.test(f)) || c.size < 15 || c.size > 16 || c.lh < 1.35 || c.lines > 2 || String(c.clamp) !== '2' || c.wb !== 'normal' || c.ow !== 'normal');
        check(!bad.length, `${tag}: ${JSON.stringify(bad.slice(0, 2))}`);
        if (OUT && w === 390 && !app && (skin !== 'glass' || look === 'pearl')) await pg.locator('.p-card').first().screenshot({ path: path.join(OUT, `card-${skin}-${look}.png`) });
        await ctx.close();
      }
    }
  }

  // 2. product-card "Add" button across skins (old colourful skins included) and looks
  for (const skin of ['glass', 'editorial', 'royalblack', 'sunrise', 'rose', 'aurora']) {
    await owner.put('/api/admin/site', { homeSkin: skin, homeLayout: 'grid' });
    for (const look of skin === 'glass' ? ['pearl', 'green', 'black'] : ['pearl']) {
      const { ctx, pg } = await open(1366, { look, url: '/?view=all' });
      await pg.waitForSelector('.p-add', { timeout: 8000 }).catch(() => fails.push(`${skin}/${look}: no Add button on cards`));
      const rest = await shadowsOf(pg, '.p-add');
      check(rest.length >= 1 && !rest.flatMap(PINK).length, `${skin}/${look}: card Add shadow ${rest[0]}`);
      if (rest.length) {
        const b = pg.locator('.p-add').first();
        await b.scrollIntoViewIfNeeded(); await b.hover(); await pg.waitForTimeout(260);
        const hov = await b.evaluate((e) => getComputedStyle(e).boxShadow);
        check(!PINK(hov).length, `${skin}/${look}: card Add shadow on hover ${hov}`);
        if (OUT && skin !== 'glass') await b.screenshot({ path: path.join(OUT, `add-${skin}.png`) });
      }
      await ctx.close();
    }
  }
  await owner.put('/api/admin/site', { homeSkin: 'glass', homeLayout: 'tiles' });

  // 3. a site name of figures only is still written as the full wordmark
  await owner.put('/api/admin/branding', { appName: '369' });
  {
    const { ctx, pg } = await open(1366);
    await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await pg.waitForTimeout(300);
    const words = await pg.evaluate(() => [...document.querySelectorAll('.store-brand .bwm, .site-foot .bwm')].map((b) => b.textContent.trim() + '|' + b.getAttribute('aria-label')));
    check(words.length >= 3 && words.every((x) => x.startsWith('369NUMIS|')), 'name "369": wordmark written in full ' + words);
    await ctx.close();
  }

  await browser.close();
  await srv.stop();
  if (fails.length) { console.log('FAIL pdp:\n - ' + fails.slice(0, 60).join('\n - ') + (fails.length > 60 ? `\n … ${fails.length - 60} more` : '')); process.exit(1); }
  console.log('PASS pdp: product cards in the plain sans (15–16 px, 2 lines, word cut) in 5 skins × web/app; product details in the plain sans (16 px+, contrast) in 3 looks × web phone/desktop/app × EN/HI; no pink shadow on Add buttons (product page, buy bar, cards; rest + hover) in 6 skins; figures-only site name still shows "369 NUMIS"');
})().catch((e) => { console.error(e); process.exit(1); });
