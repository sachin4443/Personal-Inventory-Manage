'use strict';
/* Tile subtitles, in a real browser:
   - every home tile has an inviting subtitle in the site language (EN / HI / Hinglish); titles stay plain;
   - the subtitle is secondary (smaller, lighter), at most 2 lines, inside the tile, readable (contrast) in 3 looks;
   - 2–3 lines take turns slowly without changing the tile's size (no layout shift); still under reduced motion;
   - admin lines (3 languages) override the standard ones; too-long lines are refused; the editor shows the standard copy.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/tilecopy.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || '';
const LOOKS = ['pearl', 'green', 'black'];
const DEV = /[\u0900-\u097f]/;

const READ = () => {
  const lum = (c) => { const m = c.match(/[\d.]+/g); if (!m) return null; let [r, g, b, a = 1] = m.map(Number); if (/^color\(srgb/.test(c)) { r *= 255; g *= 255; b *= 255; } if (a < 0.5) return null; const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const l = lum(getComputedStyle(e).backgroundColor); if (l !== null) return l; } return lum(getComputedStyle(document.body).backgroundColor) ?? 1; };
  return [...document.querySelectorAll('.tile:not(.tile-spot)')].map((t) => {
    const title = t.querySelector('.tile-title'); const sub = t.querySelector('.tile-sub');
    const on = sub && (sub.querySelector('span.on') || sub);
    const tr = t.getBoundingClientRect(); const sr = sub ? sub.getBoundingClientRect() : null;
    const cs = sub ? getComputedStyle(on) : null; const ts = getComputedStyle(title);
    const fg = cs && lum(cs.color); const bg = sub && bgOf(sub);
    return {
      label: t.getAttribute('aria-label'), title: title.textContent, sub: on ? on.textContent : '',
      lines: sub ? sub.querySelectorAll('span').length || 1 : 0,
      smaller: sub ? parseFloat(cs.fontSize) < parseFloat(ts.fontSize) : false,
      lighter: sub ? Number(cs.fontWeight) < Number(ts.fontWeight) : false,
      twoLines: sub ? sr.height <= parseFloat(cs.lineHeight) * 2 + 2 : false,
      inside: sub ? sr.right <= tr.right + 1 && sr.left >= tr.left - 1 && sr.bottom <= tr.bottom + 1 : false,
      ratio: fg != null && bg != null ? (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) : 99
    };
  });
};

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'copy@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass', homeShop: 'sita-coins', homeLayout: 'tiles' });
  for (let k = 0; k < 8; k++) {
    await owner.post('/api/items', { name: `${k % 2 ? 'Coin' : 'Note'} ${1900 + k * 9}`, salePrice: k < 4 ? 200 + k * 50 : 1500 + k * 100, mrp: k < 3 ? 2000 : undefined, openingStock: 1, inShop: true,
      gift: k === 2, itemType: k % 2 ? 'coin' : 'banknote', country: k === 7 ? 'Japan' : 'British India', yearSeries: String(1900 + k * 9) });
  }

  const open = async (w, { look = 'pearl', lang = 'en', reduced = false, h = 1400 } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700, deviceScaleFactor: 1, reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await ctx.addInitScript(([m, l]) => {
      try { localStorage.setItem('sh_look', m); localStorage.setItem('sh_lang', l); localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch (e) { /* */ }
      window.__cls = 0; try { new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) { /* */ }
    }, [look, lang]);
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await pg.waitForSelector('.tiles .tile');
    return { ctx, pg, errs };
  };

  // 1. standard tiles: every width × look × language
  for (const w of [360, 768, 1366]) {
    for (const look of LOOKS) {
      for (const lang of ['en', 'hi', 'hl']) {
        const tag = `${w}-${look}-${lang}`;
        const { ctx, pg, errs } = await open(w, { look, lang });
        // the calm home shows the first tiles; the rest are behind "See more"
        const moreBtn = pg.locator('.tiles-more button');
        if (await moreBtn.count()) { await moreBtn.click(); await pg.waitForTimeout(200); }
        const tiles = await pg.evaluate(READ);
        check(tiles.length >= 6, `${tag}: tiles ${tiles.length}`);
        for (const x of tiles) {
          const name = x.title;
          check(x.sub.trim().length > 3, `${tag}: "${name}" has no subtitle`);
          if (lang === 'hi') check(DEV.test(x.sub), `${tag}: "${name}" subtitle not in Hindi: ${x.sub}`);
          if (lang !== 'hi') check(!DEV.test(x.sub), `${tag}: "${name}" subtitle in Devanagari: ${x.sub}`);
          check(x.smaller && x.lighter, `${tag}: "${name}" subtitle not secondary`);
          check(x.twoLines && x.inside, `${tag}: "${name}" subtitle more than 2 lines or outside the tile`);
          check(x.ratio >= 4.5, `${tag}: "${name}" subtitle contrast ${x.ratio.toFixed(2)}`);
          check(x.label.includes(x.sub) || x.lines > 1, `${tag}: "${name}" subtitle not in the label`);
        }
        if (lang === 'en') {
          const t = Object.fromEntries(tiles.map((x) => [x.title, x.sub]));
          check(t['Under ₹500'] && /Start small, collect big|Real history, pocket price/.test(t['Under ₹500']), `${tag}: Under ₹500 copy "${t['Under ₹500']}"`);
          check(Object.keys(t).includes('Newly added') && Object.keys(t).includes('Under ₹500'), `${tag}: titles stay plain ${Object.keys(t)}`);
        }
        check(!errs.length, `${tag}: page errors ${errs.join('; ')}`);
        if (OUT && w !== 768 && lang !== 'hl' && look !== 'green') await pg.locator('.tiles').screenshot({ path: path.join(OUT, `copy-${tag}.png`) });
        await ctx.close();
      }
    }
  }

  // 2. lines take turns slowly, without moving anything; still under reduced motion
  {
    const { ctx, pg } = await open(1366);
    const sizes0 = await pg.evaluate(() => [...document.querySelectorAll('.tile')].map((t) => t.offsetHeight));
    const seen = await pg.evaluate(async () => {
      const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-subs'));
      if (!t) return null;
      const out = new Set(); const times = []; let last = '';
      const t0 = performance.now();
      while (performance.now() - t0 < 17000) { const s = t.querySelector('.tile-subs span.on').textContent; if (last && s !== last) times.push(performance.now() - t0); out.add(s); last = s; await new Promise((r) => setTimeout(r, 200)); }
      return { n: out.size, gap: times.length > 1 ? times[1] - times[0] : null, first: times[0] };
    });
    check(seen && seen.n >= 2, 'subtitle lines take turns ' + JSON.stringify(seen));
    check(!seen || seen.gap == null || seen.gap >= 7500, 'slow: at least 7.5 s per line ' + JSON.stringify(seen));
    const sizes1 = await pg.evaluate(() => [...document.querySelectorAll('.tile')].map((t) => t.offsetHeight));
    check(JSON.stringify(sizes0) === JSON.stringify(sizes1), 'tiles keep their size while lines change ' + JSON.stringify([sizes0, sizes1]));
    const cls = await pg.evaluate(() => window.__cls); check(cls < 0.1, 'layout shift ' + cls.toFixed(3));
    await ctx.close();
    const r = await open(1366, { reduced: true });
    const still = await r.pg.evaluate(async () => {
      const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-subs'));
      if (!t) return 1; const a = t.querySelector('.tile-subs span.on').textContent; await new Promise((res) => setTimeout(res, 14000)); return t.querySelector('.tile-subs span.on').textContent === a ? 1 : 2;
    });
    check(still === 1, 'reduced motion: subtitle stays still');
    await r.ctx.close();
  }

  // 3. admin lines in three languages override the standard copy
  {
    const too = await owner.put('/api/admin/tiles', { list: [{ id: 'x', title: 'Under ₹{under}', variant: 'bucket', size: 'w', target: { type: 'bucket', value: 'under' }, subs: [{ en: 'x'.repeat(61) }] }] });
    check(too.status === 400, 'a subtitle over 60 letters is refused');
    const list = [
      { id: 'u', title: 'Under ₹{under}', variant: 'bucket', size: 'w', target: { type: 'bucket', value: 'under' }, subs: [{ en: 'Pocket money, real history', hi: 'जेब ख़र्च, असली इतिहास', hl: 'Jeb kharch, asli itihaas' }] },
      { id: 'n', title: 'Newly added', variant: 'bucket', size: 'w', target: { type: 'bucket', value: 'newest' } }
    ];
    const r = await owner.put('/api/admin/tiles', { list });
    check(r.ok, 'save tiles with subtitles ' + JSON.stringify(r.data));
    for (const [lang, want] of [['en', 'Pocket money, real history'], ['hi', 'जेब ख़र्च, असली इतिहास'], ['hl', 'Jeb kharch, asli itihaas']]) {
      const { ctx, pg } = await open(412, { lang });
      const t = await pg.evaluate(READ);
      const u = t.find((x) => /₹500/.test(x.title));
      check(u && u.sub === want, `admin line in ${lang}: "${u && u.sub}"`);
      const n = t.find((x) => !/₹500/.test(x.title) && x.lines);
      check(n && n.sub.length > 3, `${lang}: tile without own lines uses the standard copy`);
      await ctx.close();
    }
    const actx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await actx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const ap = await actx.newPage();
    await ap.goto(srv.base + '/admin/tiles', { waitUntil: 'networkidle' });
    await ap.locator('button[aria-label="Edit"]').nth(1).click();
    await ap.waitForSelector('.at-subs');
    const ph = await ap.locator('.at-subs input').first().getAttribute('placeholder');
    check(ph === 'Just landed — grab them first', 'editor shows the standard line: ' + ph);
    check(await ap.locator('.at-subs input').count() === 3, 'editor: English, Hindi, Hinglish boxes');
    if (OUT) await ap.locator('.at-subs').screenshot({ path: path.join(OUT, 'admin-tile-subtitle.png') });
    await actx.close();
  }

  await browser.close();
  await srv.stop();
  if (fails.length) { console.log('FAIL tilecopy:\n - ' + fails.slice(0, 50).join('\n - ') + (fails.length > 50 ? `\n … ${fails.length - 50} more` : '')); process.exit(1); }
  console.log('PASS tilecopy: 27 width × look × language views (subtitle on every tile, right language, secondary, ≤2 lines, contrast), slow turns with no size change, still under reduced motion, admin lines in 3 languages, editor');
})().catch((e) => { console.error(e); process.exit(1); });
