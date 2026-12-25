'use strict';
/* Compact home banner (hero), in a real browser:
   - phone (360, 412): banner 140–180 px with the headline and ONE "Explore collection" button over the picture;
     the first tiles show on the first screen; the trust row is one slim line;
   - 768 / 1366: banner up to 240 px, the "Become a seller" link is small; the picture is art-directed (<picture>,
     phone and computer crops), AVIF/WebP, preloaded in the page head; the button is ≥ 44 px;
   - headline readable over the picture (contrast) in 3 looks × 3 languages; no layout shift; still under reduced motion;
   - the app (Android) shows the same compact banner;
   - Admin → Home tiles → Home banner: an offer banner with pictures and dates; checks (bad link, no picture, end before start);
     a future start keeps the brand banner; /api/tile-art/<id>?w=480 is smaller than the original.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/hero.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const sharp = require(S + '/node_modules/sharp');
const OUT = process.env.SHOTS || '';
const LOOKS = ['pearl', 'green', 'black'];

const READ = () => {
  const lum = (c) => { const m = c.match(/[\d.]+/g); if (!m) return null; let [r, g, b, a = 1] = m.map(Number); if (/^color\(srgb/.test(c)) { r *= 255; g *= 255; b *= 255; } if (a < 0.5) return null; const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const h = document.querySelector('.hero2');
  if (!h) return null;
  const r = h.getBoundingClientRect();
  const h1 = h.querySelector('h1'); const cta = h.querySelector('.hero2-cta');
  const sell = h.querySelector('.hero2-sell');
  const tiles = [...document.querySelectorAll('.tile')].map((t) => t.getBoundingClientRect().top);
  const strip = document.querySelector('.trust-strip');
  const sr = strip && strip.getBoundingClientRect();
  // the scrim under the text: the hero's own background (the text sits on the darkened side)
  const fg = lum(getComputedStyle(h1).color);
  const scrim = getComputedStyle(h, '::after').backgroundImage;
  const bgc = getComputedStyle(h).backgroundColor;
  const bg = lum(bgc);
  const ctaR = cta && cta.getBoundingClientRect();
  const pic = h.querySelector('picture img');
  return {
    height: Math.round(r.height), top: Math.round(r.top), h1: h1 && h1.textContent, ctas: h.querySelectorAll('.hero2-cta').length,
    ctaHref: cta && cta.getAttribute('href'), ctaH: ctaR ? Math.round(ctaR.height) : 0, ctaW: ctaR ? Math.round(ctaR.width) : 0,
    sell: sell ? getComputedStyle(sell).display !== 'none' : false,
    firstTile: tiles.length ? Math.round(Math.min(...tiles)) : null, vh: innerHeight,
    strip: sr ? { h: Math.round(sr.height), lines: Math.round(sr.height / parseFloat(getComputedStyle(strip.querySelector('li') || strip).lineHeight || 20)) } : null,
    ratio: fg != null && bg != null ? (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) : null, scrim: scrim && scrim !== 'none',
    src: pic && pic.currentSrc, sources: [...h.querySelectorAll('picture source')].map((s) => [s.media, s.type]),
    fetchPriority: pic && pic.getAttribute('fetchpriority'), alt: pic && pic.getAttribute('alt')
  };
};

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'hero@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass', homeShop: 'sita-coins', homeLayout: 'tiles' });
  for (let k = 0; k < 8; k++) await owner.post('/api/items', { name: `Note ${1900 + k * 9}`, salePrice: 300 + k * 200, mrp: k < 3 ? 3000 : undefined, openingStock: 1, inShop: true, gift: k === 2 });

  // the page head preloads the banner picture (phone and computer crops)
  const html = (await owner.req('GET', '/', undefined, {})).text || '';
  check(/rel="preload"[^>]+\/img\/hero\/m-480\.avif/.test(html) || /\/img\/hero\/m-480\.avif[^>]+rel="preload"/.test(html), 'phone banner preloaded in the page head');
  check(/\/img\/hero\/d-756\.avif/.test(html), 'computer banner preloaded in the page head');
  for (const f of ['m-480.avif', 'm-756.webp', 'd-756.avif']) {
    const r = await owner.req('GET', '/img/hero/' + f, undefined, { raw: true });
    check(r.status === 200 && r.buf.length < 30000, `${f}: served and small (${r.buf && r.buf.length} bytes)`);
  }

  const open = async (w, { look = 'pearl', lang = 'en', reduced = false, h = 800, app = false } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700, deviceScaleFactor: 1, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await ctx.addInitScript(([m, l, a]) => {
      if (a) window.SHNative = { isApp: true };
      try { localStorage.setItem('sh_look', m); localStorage.setItem('sh_lang', l); localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch (e) { /* */ }
      window.__cls = 0; try { new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) { /* */ }
    }, [look, lang, app]);
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await pg.waitForSelector('.hero2', { timeout: 15000 });
    await pg.waitForTimeout(500);
    return { ctx, pg, errs };
  };

  for (const w of [360, 412, 768, 1366]) {
    const { ctx, pg, errs } = await open(w);
    const r = await pg.evaluate(READ);
    const phone = w < 761;
    check(r, `${w}: banner shown`);
    if (r) {
      if (phone) check(r.height >= 140 && r.height <= 180, `${w}: phone banner 140–180 px (${r.height})`);
      else check(r.height <= 240, `${w}: computer banner ≤ 240 px (${r.height})`);
      check(r.ctas === 1, `${w}: one main button (${r.ctas})`);
      check(r.ctaHref === '/?view=all', `${w}: button opens the full catalogue (${r.ctaHref})`);
      check(r.ctaH >= 44 && r.ctaW >= 44, `${w}: button ≥ 44 px (${r.ctaW}×${r.ctaH})`);
      check(r.scrim, `${w}: a scrim under the text`);
      check(r.fetchPriority === 'high', `${w}: banner picture is high priority`);
      check(r.sources.length >= 2, `${w}: art-directed <picture> sources (${JSON.stringify(r.sources)})`);
      check(phone ? /\/m-\d+\.(avif|webp)/.test(r.src) : /\/d-\d+\.(avif|webp)/.test(r.src), `${w}: ${phone ? 'phone' : 'computer'} crop chosen (${r.src})`);
      check(r.firstTile != null && r.firstTile < r.vh - 40, `${w}: first tiles on the first screen (top ${r.firstTile}, screen ${r.vh})`);
      if (phone) check(!r.sell, `${w}: "Become a seller" not in the phone banner (one button)`);
      check(r.strip && r.strip.h <= 44, `${w}: trust row is one slim line (${r.strip && r.strip.h} px)`);
    }
    if (OUT) await pg.screenshot({ path: `${OUT}/hero-${w}.png` });
    const cls = await pg.evaluate(() => window.__cls);
    check(cls < 0.1, `${w}: layout shift ${cls.toFixed(3)}`);
    check(!errs.length, `${w}: page errors ${errs.join('; ')}`);
    await ctx.close();
  }

  // readable in every look and language
  for (const look of LOOKS) {
    for (const lang of ['en', 'hi', 'hl']) {
      const { ctx, pg } = await open(360, { look, lang });
      const r = await pg.evaluate(READ);
      check(r && r.h1 && r.h1.length > 5, `${look}/${lang}: headline shown`);
      if (lang === 'hi') check(/[\u0900-\u097f]/.test(r.h1), `${look}/hi: headline in Devanagari (${r.h1})`);
      check(r && (r.ratio == null || r.ratio >= 4.5), `${look}/${lang}: headline contrast ${r && r.ratio && r.ratio.toFixed(2)}`);
      if (OUT && lang === 'en') await pg.screenshot({ path: `${OUT}/hero-${look}-360.png`, clip: { x: 0, y: 0, width: 360, height: 420 } });
      await ctx.close();
    }
  }

  // reduced motion: still there, nothing moving
  {
    const { ctx, pg } = await open(412, { reduced: true });
    const anim = await pg.evaluate(() => getComputedStyle(document.querySelector('.hero2-in')).animationName);
    check(anim === 'none', `reduced motion: no banner animation (${anim})`);
    await ctx.close();
  }
  // the Android app: the same compact banner
  {
    const { ctx, pg } = await open(412, { app: true });
    const r = await pg.evaluate(READ);
    check(r && r.height <= 180 && r.ctas === 1, `app: same compact banner (${r && r.height})`);
    await ctx.close();
  }

  // ---- admin: offer banner ----
  const png = (w, h, c) => sharp({ create: { width: w, height: h, channels: 3, background: c } }).png().toBuffer();
  const up = async (buf) => (await owner.post('/api/admin/tiles/art', { image: 'data:image/png;base64,' + buf.toString('base64') }));
  const big = await up(await png(1600, 600, '#7a4b1c'));
  check(big.ok, 'admin: picture upload ' + JSON.stringify(big.error || ''));
  const phonePic = await up(await png(900, 600, '#1c4b7a'));
  const id = big.data && big.data.id;
  const small = await owner.req('GET', `/api/tile-art/${id}?w=480`, undefined, { raw: true, headers: { Accept: 'image/avif,image/webp,*/*' } });
  const orig = await owner.req('GET', `/api/tile-art/${id}`, undefined, { raw: true });
  check(small.status === 200 && /avif|webp/.test(small.type), `tile-art ?w=480 is AVIF/WebP (${small.type})`);
  const meta = await sharp(small.buf).metadata();
  check(meta.width <= 480, `tile-art ?w=480 is resized (${meta.width})`);
  check(small.buf.length <= orig.buf.length, 'tile-art resized is not bigger than the original');

  const bad = async (body, re, msg) => { const r = await owner.put('/api/admin/hero', body); check(r.status === 400 && re.test(r.error && r.error.message), `${msg}: ${r.status} ${r.error && r.error.message}`); };
  await bad({ mode: 'promo', image: '', link: '/?view=all' }, /picture/i, 'promo needs a picture');
  await bad({ mode: 'promo', image: id, link: 'javascript:alert(1)' }, /link/i, 'bad link refused');
  await bad({ mode: 'promo', image: id, start: '2030-02-01', end: '2030-01-01' }, /end/i, 'end before start refused');
  await bad({ mode: 'promo', image: 'ffffffffffffffff' }, /missing/i, 'unknown picture refused');
  const day = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
  // starts the day after tomorrow (not "tomorrow": late evening UTC is already the next day in India): the brand banner stays
  let r = await owner.put('/api/admin/hero', { mode: 'promo', image: id, imageMobile: phonePic.data.id, start: day(2), end: day(10), title: { en: 'Festival sale', hi: 'त्योहार सेल', hl: 'Festival sale' }, cta: { en: 'Shop the sale' }, link: '/deals/grab-the-deal' });
  check(r.ok && r.data.live.promo === false, 'future start saved, not live yet');
  await new Promise((ok) => setTimeout(ok, 5200)); // settings cache
  {
    const { ctx, pg } = await open(360);
    const h1 = await pg.textContent('.hero2 h1');
    check(!/Festival/.test(h1), `future offer not shown yet (${h1})`);
    await ctx.close();
  }
  r = await owner.put('/api/admin/hero', { mode: 'promo', image: id, imageMobile: phonePic.data.id, start: day(0), end: day(10), title: { en: 'Festival sale', hi: 'त्योहार सेल', hl: 'Festival sale' }, cta: { en: 'Shop the sale' }, link: '/deals/grab-the-deal' });
  check(r.ok && r.data.live.promo === true, 'offer banner live today');
  await new Promise((ok) => setTimeout(ok, 5200));
  {
    const { ctx, pg } = await open(360);
    const o = await pg.evaluate(READ);
    check(/Festival sale/.test(o.h1), `offer headline shown (${o.h1})`);
    check(o.ctaHref === '/deals/grab-the-deal', `offer button link (${o.ctaHref})`);
    check(new RegExp(`/api/tile-art/${phonePic.data.id}`).test(o.src), `phone picture used on a phone (${o.src})`);
    check(o.height <= 180, `offer banner still compact (${o.height})`);
    if (OUT) await pg.screenshot({ path: `${OUT}/hero-offer-360.png`, clip: { x: 0, y: 0, width: 360, height: 420 } });
    await ctx.close();
    const htmlNow = (await owner.req('GET', '/', undefined, {})).text || '';
    check(new RegExp(`/api/tile-art/${phonePic.data.id}\\?w=`).test(htmlNow), 'offer picture preloaded in the page head');
  }
  // the admin editor: preview shows the banner
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const pg = await ctx.newPage();
    await pg.goto(srv.base + '/admin/tiles', { waitUntil: 'networkidle' });
    const prev = await pg.waitForSelector('.at-hero .hero2', { timeout: 10000 }).catch(() => null);
    check(prev, 'admin: live preview of the banner');
    if (OUT && prev) await (await pg.$('.at-hero')).screenshot({ path: `${OUT}/hero-admin.png` });
    await ctx.close();
  }
  await owner.put('/api/admin/hero', { mode: 'brand' });

  await browser.close();
  await srv.stop();
  if (fails.length) { console.log('FAIL\n- ' + fails.join('\n- ')); process.exit(1); }
  console.log('hero e2e: ok');
})().catch((e) => { console.error(e); process.exit(1); });
