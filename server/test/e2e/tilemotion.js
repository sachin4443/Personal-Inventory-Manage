'use strict';
/* Moving tile pictures and the byline, in a real browser:
   - deal / collection tiles show photos of their own products and change them slowly (cross-fade), at their own times;
   - a tile off-screen, or a hidden tab, stops changing; "reduce motion" shows one still picture and no animation;
   - on a small phone (few CPU cores) at most 3 tiles change at once;
   - no layout shift while pictures change; the text keeps a scrim behind it;
   - admin: "my own pictures" (upload), "icon only", seconds per picture, movement off;
   - "By Deepak Sharma" is never cut, at 320–1366 px, in several home looks and in the Android app.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/tilemotion.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const sharp = require('sharp');
const OUT = process.env.SHOTS || '';

const art = (hue, round) => sharp({ create: { width: 600, height: round ? 600 : 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: Buffer.from(round
    ? `<svg width="600" height="600"><circle cx="300" cy="300" r="280" fill="hsl(${hue},45%,55%)"/><text x="300" y="340" font-size="140" text-anchor="middle" fill="#fff">${hue}</text></svg>`
    : `<svg width="600" height="300"><rect x="10" y="10" width="580" height="280" rx="16" fill="hsl(${hue},40%,62%)"/><text x="300" y="180" font-size="90" text-anchor="middle" fill="#fff">${hue}</text></svg>`) }])
  .png().toBuffer();

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'motion@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass', homeShop: 'sita-coins', homeLayout: 'tiles' });
  // 10 pieces with photos: coins under ₹500, notes, foreign
  for (let k = 0; k < 10; k++) {
    const coin = k % 2 === 0;
    const it = (await owner.post('/api/items', { name: `${coin ? 'Coin' : 'Note'} ${1900 + k * 7}`, salePrice: coin ? 200 + k * 20 : 900 + k * 50, mrp: k < 4 ? 2000 : undefined,
      openingStock: 1, inShop: true, gift: k % 3 === 0, itemType: coin ? 'coin' : 'banknote', country: k === 9 ? 'Japan' : 'British India', yearSeries: String(1900 + k * 7) })).data;
    const fd = new FormData(); fd.append('file', new Blob([await art(k * 36, coin)]), `${k}.png`); fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id));
    const up = await owner.post('/api/files', fd); if (!up.ok) fails.push('upload ' + JSON.stringify(up.error));
  }
  const tiles = [
    { id: 'under', title: 'Under ₹{under}', variant: 'bucket', size: 'w', target: { type: 'bucket', value: 'under' }, interval: 2 },
    { id: 'off', title: '{off}% off', variant: 'offer', size: 'w', target: { type: 'bucket', value: 'off50' }, interval: 2 },
    { id: 'newest', title: 'Newly added', variant: 'bucket', size: 'xl', target: { type: 'bucket', value: 'newest' }, interval: 2 },
    { id: 'gifts', title: 'Gifts', variant: 'bucket', size: 's', target: { type: 'bucket', value: 'gifts' }, interval: 2 },
    { id: 'brit', title: 'British India', variant: 'collection', size: 's', target: { type: 'collection', value: 'british' }, interval: 2 },
    { id: 'coins', title: 'Foreign currency', variant: 'collection', size: 's', target: { type: 'collection', value: 'foreign' }, interval: 2 },
    { id: 'notes', title: 'Banknotes', variant: 'bucket', size: 's', target: { type: 'bucket', value: 'deal' }, interval: 2 },
    { id: 'all', title: 'Explore collection', variant: 'info', size: 'w', target: { type: 'all', value: '' } }
  ];
  const saved = await owner.put('/api/admin/tiles', { list: tiles });
  check(saved.ok, 'save tiles ' + JSON.stringify(saved.data));

  const open = async (w, opts = {}, init) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: opts.h || 860 }, isMobile: w < 700, hasTouch: w < 700, deviceScaleFactor: 1, reducedMotion: opts.reduced ? 'reduce' : 'no-preference' });
    await ctx.addInitScript(() => { try { localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch (e) { /* */ } window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) { /* */ } });
    if (init) await ctx.addInitScript(init);
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await pg.waitForSelector('.tiles .tile');
    return { ctx, pg, errs };
  };
  const srcOf = (pg, id) => pg.evaluate((x) => { const t = [...document.querySelectorAll('.tile')].find((e) => e.getAttribute('aria-label').startsWith(x)); const i = t && t.querySelector('.tile-vis img.on'); return i ? i.getAttribute('src') : null; }, id);
  const watch = async (pg, label, ms) => { const seen = new Set(); const end = Date.now() + ms; while (Date.now() < end) { seen.add(await srcOf(pg, label)); await pg.waitForTimeout(250); } seen.delete(null); return seen; };

  // 1. pictures change, at different times; text has a scrim; no layout shift
  {
    // a normal device (8 cores, 8 GB): the first 3 tiles on screen may move (this test machine reports few cores, which counts as low-end)
    const { ctx, pg, errs } = await open(1366, { h: 1400 }, () => { Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 }); Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 }); });
    const info = await pg.evaluate(() => [...document.querySelectorAll('.tile:not(.tile-spot)')].map((t) => ({ l: t.getAttribute('aria-label'), vis: t.querySelectorAll('.tile-vis img').length, scrim: getComputedStyle(t, '::after').backgroundImage, acc: (t.querySelector('.tile-ico').className.match(/acc-(\w+)/) || [])[1] || '', anim: getComputedStyle(t.querySelector('.tile-ico svg')).animationName })));
    const withPics = info.filter((x) => x.vis > 0);
    check(withPics.length >= 6, `tiles with pictures: ${withPics.map((x) => x.l).join(' | ')}`);
    check(withPics.every((x) => /gradient/.test(x.scrim)), 'scrim behind the text on every picture tile');
    check(info.every((x) => x.anim && x.anim !== 'none'), 'every icon has its small animation: ' + info.map((x) => x.l.split(',')[0] + '=' + x.anim).join(' '));
    check(info.find((x) => x.l.startsWith('Gifts')).acc === 'pop' && info.find((x) => x.l.startsWith('Under')).acc === 'flip', 'accents match the meaning: ' + info.map((x) => x.acc).join(','));
    const a = await watch(pg, 'Newly added', 9000);
    check(a.size >= 2, `Newly added changed pictures (${a.size})`);
    // not in step: the moments of change differ between two tiles
    const times = await pg.evaluate(async () => {
      const pick = (x) => [...document.querySelectorAll('.tile')].find((e) => e.getAttribute('aria-label').startsWith(x));
      const out = { a: [], b: [] }; const last = { a: '', b: '' };
      const t0 = performance.now();
      while (performance.now() - t0 < 8000) {
        for (const [k, l] of [['a', 'Under'], ['b', 'Newly']]) { const s = pick(l).querySelector('.tile-vis img.on')?.getAttribute('src'); if (last[k] && s !== last[k]) out[k].push(Math.round(performance.now() - t0)); last[k] = s; }
        await new Promise((r) => setTimeout(r, 100));
      }
      return out;
    });
    check(times.a.length && times.b.length && !times.a.some((x) => times.b.some((y) => Math.abs(x - y) < 150)), 'tiles change at their own times: ' + JSON.stringify(times));
    const spot = await pg.evaluate(() => [...document.querySelectorAll('.tile-spot')].map((t) => { const i = t.querySelector('img').getBoundingClientRect(); const x = t.querySelector('.tile-spot-txt').getBoundingClientRect(); return i.bottom <= x.top + 1; }));
    // product tiles only fill gaps the packing leaves; with no gap there are none to check (layout-dependent)
    check(spot.every(Boolean), 'product tiles: photo stays above the name and price ' + JSON.stringify(spot));
    const imgs = await pg.evaluate(() => Math.max(...[...document.querySelectorAll('.tile-vis')].map((v) => v.querySelectorAll('img').length)));
    check(imgs <= 2, `at most the current and the fading picture in the page per tile (${imgs})`);
    const cls = await pg.evaluate(() => window.__cls);
    check(cls < 0.1, `layout shift while pictures change: ${cls.toFixed(3)}`);
    check(!errs.length, 'page errors: ' + errs.join('; '));
    if (OUT) await pg.screenshot({ path: path.join(OUT, 'tile-motion-1366.png') });
    // hidden tab: everything stops
    await pg.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    check(await pg.evaluate(() => document.documentElement.hasAttribute('data-tab-hidden')), 'hidden tab flag');
    check(await pg.evaluate(() => getComputedStyle(document.querySelector('.tile-ico svg')).animationPlayState) === 'paused', 'icon animation paused in a hidden tab');
    await pg.waitForTimeout(1500);
    const h = await watch(pg, 'Newly added', 6000);
    check(h.size === 1, `no change in a hidden tab (${h.size})`);
    await ctx.close();
  }

  // 2. off-screen: stops; phone
  {
    const { ctx, pg } = await open(412);
    if (OUT) await pg.screenshot({ path: path.join(OUT, 'tile-motion-412.png') });
    await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await pg.waitForTimeout(800);
    const play = await pg.evaluate(() => [...document.querySelectorAll('.tile.has-vis')].map((t) => { const r = t.getBoundingClientRect(); return { on: r.bottom > 0 && r.top < innerHeight, play: t.getAttribute('data-play'), l: t.getAttribute('aria-label').split(',')[0] }; }));
    const off = play.filter((x) => !x.on);
    check(off.length > 0 && off.every((x) => x.play === '0'), 'off-screen tiles paused: ' + JSON.stringify(play));
    const label = off[0] && off[0].l;
    if (label) { await pg.waitForTimeout(1500); const s = await watch(pg, label, 6000); check(s.size === 1, `off-screen tile did not change (${s.size})`); }
    await ctx.close();
  }

  // 3. reduced motion: one still picture, no animation
  {
    const { ctx, pg } = await open(412, { reduced: true });
    const r = await pg.evaluate(() => ({ imgs: Math.max(...[...document.querySelectorAll('.tile-vis')].map((v) => v.querySelectorAll('img').length)),
      anim: [...document.querySelectorAll('.tile-ico svg, .tile-vis img')].map((e) => getComputedStyle(e).animationName).filter((x) => x !== 'none').length }));
    check(r.imgs === 1 && r.anim === 0, 'reduced motion: one still picture, no animation ' + JSON.stringify(r));
    const s = await watch(pg, 'Newly added', 6000);
    check(s.size === 1, `reduced motion: picture never changes (${s.size})`);
    await ctx.close();
  }

  // 4. small phone: at most 3 tiles change at once
  {
    const { ctx, pg } = await open(1366, { h: 1400 }, () => { Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 }); });
    const changed = await pg.evaluate(async () => {
      const tiles = [...document.querySelectorAll('.tile.has-vis')];
      const first = tiles.map((t) => t.querySelector('.tile-vis img.on')?.getAttribute('src'));
      const moved = new Set();
      const t0 = performance.now();
      while (performance.now() - t0 < 10000) { tiles.forEach((t, k) => { if (t.querySelector('.tile-vis img.on')?.getAttribute('src') !== first[k]) moved.add(k); }); await new Promise((r) => setTimeout(r, 200)); }
      return { moved: moved.size, all: tiles.length };
    });
    check(changed.moved >= 1 && changed.moved <= 3, `small phone: tiles changing ${changed.moved} of ${changed.all} (cap 3)`);
    await ctx.close();
  }

  // 5. admin: own pictures, icon only, movement off
  {
    const ids = [];
    for (const hue of [10, 200]) ids.push((await owner.post('/api/admin/tiles/art', { image: 'data:image/png;base64,' + (await art(hue, true)).toString('base64') })).data.id);
    check(ids.every((x) => /^[a-f0-9]{16}$/.test(x)), 'art upload ' + ids);
    check((await owner.post('/api/admin/tiles/art', { image: 'data:image/png;base64,' + Buffer.from('<svg/>').toString('base64') })).status === 400, 'not a picture refused');
    const t2 = tiles.map((t) => (t.id === 'gifts' ? { ...t, visual: 'custom', art: ids } : t.id === 'brit' ? { ...t, visual: 'icon' } : t.id === 'coins' ? { ...t, animate: false } : t));
    const r = await owner.put('/api/admin/tiles', { list: t2 });
    check(r.ok, 'save custom ' + JSON.stringify(r.data));
    check((await owner.put('/api/admin/tiles', { list: [{ ...tiles[3], visual: 'custom', art: [] }] })).status === 400, 'custom without pictures refused');
    check((await fetch(`${srv.base}/api/tile-art/${ids[0]}`)).headers.get('cache-control').includes('immutable'), 'tile art cached');
    check((await fetch(`${srv.base}/api/tile-art/..%2F..%2Fconfig`)).status === 404, 'tile art path guarded');
    const { ctx, pg } = await open(1366, { h: 1400 });
    const x = await pg.evaluate(() => {
      const pick = (l) => [...document.querySelectorAll('.tile')].find((e) => e.getAttribute('aria-label').startsWith(l));
      if (!pick('Gifts') || !pick('British') || !pick('Foreign currency')) return { missing: [...document.querySelectorAll('.tile')].map((e) => e.getAttribute('aria-label')) };
      return { gifts: pick('Gifts').querySelector('.tile-vis img')?.getAttribute('src') || '', brit: pick('British').querySelectorAll('.tile-vis').length,
        coins: pick('Foreign currency').className, coinsAnim: getComputedStyle(pick('Foreign currency').querySelector('.tile-ico svg')).animationName };
    });
    if (x.missing) fails.push('tiles missing: ' + x.missing.join(' | '));
    else {
    check(x.gifts.startsWith('/api/tile-art/'), 'own pictures shown: ' + x.gifts);
    check(x.brit === 0, 'icon only: no photos');
    check(/no-anim/.test(x.coins) && x.coinsAnim === 'none', 'movement off: ' + x.coins + ' ' + x.coinsAnim);
    }
    await ctx.close();
    // the admin editor
    const actx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await actx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
    const ap = await actx.newPage();
    await ap.goto(srv.base + '/admin/tiles', { waitUntil: 'networkidle' });
    await ap.locator('.at-row, .at-list li, li', { hasText: 'Gifts' }).first().getByRole('button', { name: /edit/i }).click().catch(async () => { await ap.locator('button[aria-label*="Edit"]').nth(3).click(); });
    await ap.waitForSelector('.at-pic');
    check(await ap.locator('.at-art-pic img').count() === 2, 'editor shows the 2 pictures');
    check((await ap.locator('.at-pic .seg button').allInnerTexts()).join('|') === 'Product photos|My own pictures|Icon only', 'picture choice buttons have their names');
    check(await ap.locator('.at-pic .seg button.on').innerText() === 'My own pictures', 'current choice marked');
    if (OUT) { await ap.locator('.at-pic').scrollIntoViewIfNeeded(); await ap.locator('.at-pic').screenshot({ path: path.join(OUT, 'admin-tile-picture.png') }); }
    await actx.close();
  }

  // 6. byline: never cut, several looks, web and app, 320 → 1366
  {
    const looks = ['glass', 'editorial', 'royalblack', 'luxe'];
    for (const skin of looks) {
      await owner.put('/api/admin/site', { homeSkin: skin });
      for (const app of [false, true]) {
        for (const w of [320, 360, 412, 768, 1366]) {
          const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, isMobile: w < 700, hasTouch: w < 700 });
          if (app) await ctx.addInitScript(() => { window.SHNative = { isApp: true }; });
          const pg = await ctx.newPage();
          await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
          const b = await pg.evaluate(() => {
            const by = document.querySelector('.brand-byline');
            if (!by) return null;
            const r = by.getBoundingClientRect();
            let clipped = by.scrollWidth > by.clientWidth + 1;
            for (let e = by.parentElement; e && e !== document.body; e = e.parentElement) {
              const cs = getComputedStyle(e);
              if (cs.overflow !== 'visible' || cs.overflowX !== 'visible') { const er = e.getBoundingClientRect(); if (r.right > er.right + 1 || r.left < er.left - 1) clipped = true; }
            }
            const nav = document.querySelector('.store-nav');
            const nr = nav && nav.getBoundingClientRect();
            const overlap = nr ? (r.right > nr.left + 1 && r.bottom > nr.top && r.top < nr.bottom) : false;
            return { text: by.textContent, clipped, overlap, right: r.right, vw: innerWidth, docW: document.documentElement.scrollWidth };
          });
          const tag = `${skin}-${app ? 'app' : 'web'}-${w}`;
          if (!b) { fails.push(`${tag}: no byline`); await ctx.close(); continue; }
          check(b.text === 'By Deepak Sharma', `${tag}: text "${b.text}"`);
          check(!b.clipped, `${tag}: byline cut`);
          check(!b.overlap, `${tag}: byline overlaps the buttons`);
          check(b.right <= b.vw && b.docW <= b.vw + 1, `${tag}: header wider than the screen (${b.docW}/${b.vw})`);
          if (OUT && w === 320) await pg.screenshot({ path: path.join(OUT, `byline-${tag}.png`), clip: { x: 0, y: 0, width: w, height: 120 } });
          await ctx.close();
        }
      }
    }
    await owner.put('/api/admin/site', { homeSkin: 'glass' });
  }

  await browser.close();
  await srv.stop();
  if (fails.length) { console.log('FAIL tilemotion:\n - ' + fails.join('\n - ')); process.exit(1); }
  console.log('PASS tilemotion: pictures change slowly at their own times, pause off-screen / hidden tab, still under reduced motion, cap 3 on small phones, admin pictures / icon / movement off, byline never cut (4 looks × web/app × 5 widths)');
})().catch((e) => { console.error(e); process.exit(1); });
