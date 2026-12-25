'use strict';
/* Storefront UI: category icons, featured-collection buttons, photo boxes, fast zoom + magnifier, the button system.
   Every width (360, 412, 768, 1366) × every look (Pearl White, Royal Green, Luxury Black).
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/storeui.js      BEFORE=1 only takes screenshots (no checks). */
const path = require('path');
const fs = require('fs');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();
const BEFORE = !!process.env.BEFORE;
const WIDTHS = process.env.WIDTHS ? process.env.WIDTHS.split(',').map(Number) : [360, 412, 768, 1366];
const LOOKS = process.env.LOOKS ? process.env.LOOKS.split(',') : ['pearl', 'green', 'black'];

async function picture(browser, kind, hue) {
  const p = await browser.newPage({ viewport: kind === 'coin' ? { width: 1200, height: 1200 } : { width: 1800, height: 900 } });
  const art = kind === 'coin'
    ? `<div style="width:1120px;height:1120px;margin:40px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#f4e3b5,#b8954e 60%,#7a5c22);display:grid;place-items:center;font:700 240px Georgia;color:#5a4318">1 ₹</div>`
    : `<div style="width:1720px;height:820px;margin:40px;border-radius:12px;background:linear-gradient(135deg,hsl(${hue},45%,82%),hsl(${hue},40%,62%));border:18px solid hsl(${hue},35%,45%);display:flex;align-items:center;justify-content:center;font:700 160px Georgia;color:hsl(${hue},40%,25%)">RESERVE BANK 10</div>`;
  await p.setContent(`<body style="margin:0;background:#fff">${art}</body>`);
  const buf = await p.screenshot({ type: 'png' });
  await p.close();
  return buf;
}

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const clsAll = [];
  const owner = new Client2(srv.base);
  await register(srv, owner, 'ui@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/admin/site', { homeLayout: 'list' }); // these checks use the long product list; the tile home page has its own test (e2e/tiles.js)
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass' });
  const cat = {};
  for (const c of ['British India Coin', 'British India Notes', 'Foreign Notes', 'India Notes']) cat[c] = (await owner.post('/api/categories', { name: c })).data.id;
  const rows = [
    ['1 Rupee 1940 King George VI', 'coin', 0, 'British India Coin', { itemType: 'coin', country: 'British India', year: '1940' }],
    ['Quarter Anna 1936', 'coin', 0, 'British India Coin', { itemType: 'coin', country: 'British India', year: '1936' }],
    ['5 Rupees 1938 King George VI', 'note', 120, 'British India Notes', { itemType: 'banknote', country: 'British India', year: '1938' }],
    ['100 Yen Japan 1953', 'note', 20, 'Foreign Notes', { itemType: 'banknote', country: 'Japan', year: '1953' }],
    ['10 Rupees 1986 Fancy 786786', 'note', 210, 'India Notes', { itemType: 'banknote', country: 'India', year: '1986', fancyType: '786' }],
    ['1 Rupee 1966 India', 'note', 160, 'India Notes', { itemType: 'banknote', country: 'India', year: '1966' }]
  ];
  const firstPhoto = {};
  for (const [name, kind, hue, c, extra] of rows) {
    const it = (await owner.post('/api/items', { name, salePrice: 1500, openingStock: 1, published: true, inShop: true, categoryId: cat[c], ...extra })).data;
    for (const side of [0, 1]) {
      const fd = new FormData(); fd.append('file', new Blob([await picture(browser, kind, hue + side * 40)]), `${side}.png`); fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id));
      const up = await owner.post('/api/files', fd); if (!up.ok) fails.push('upload ' + JSON.stringify(up.error));
      else if (!firstPhoto[it.id]) firstPhoto[it.id] = up.data.id;
    }
  }
  const items = (await owner.get('/api/items')).data;
  const coin = items.find((i) => /1940/.test(i.name));

  // ---- the image endpoint returns real sizes, long cache, modern formats
  if (!BEFORE) {
    const pid = firstPhoto[coin.id];
    const sizes = {};
    for (const w of [240, 480, 720, 1080, 1600]) {
      const r = await fetch(`${srv.base}/api/shop/sita-coins/photo/${pid}?w=${w}`, { headers: { accept: 'image/avif,image/webp,*/*' } });
      const buf = Buffer.from(await r.arrayBuffer());
      if (r.status !== 200) { fails.push(`w=${w}: status ${r.status} ${buf.toString().slice(0, 120)}`); continue; }
      sizes[w] = buf.length;
      if (!/image\/(avif|webp)/.test(r.headers.get('content-type'))) fails.push(`w=${w}: not AVIF/WebP (${r.headers.get('content-type')})`);
      if (!/max-age=31536000/.test(r.headers.get('cache-control') || '')) fails.push(`w=${w}: not cached long`);
      if (r.headers.get('x-image-size') !== String(w)) fails.push(`w=${w}: X-Image-Size ${r.headers.get('x-image-size')}`);
      const meta = await require('sharp')(buf).metadata();
      if (Math.max(meta.width, meta.height) !== Math.min(w, 1200)) fails.push(`w=${w}: image is ${meta.width}×${meta.height}`);
    }
    if (!(sizes[240] < sizes[720] && sizes[720] < sizes[1600])) fails.push('sizes do not grow with w: ' + JSON.stringify(sizes));
    const j = await fetch(`${srv.base}/api/shop/sita-coins/photo/${pid}?w=480`, { headers: { accept: 'image/jpeg' } });
    if (j.headers.get('content-type') !== 'image/jpeg') fails.push('no JPEG fallback');
    console.log('photo bytes by width', JSON.stringify(sizes));
  }

  for (const look of LOOKS) {
    for (const w of WIDTHS) {
      const mobile = w < 800;
      const ctx = await browser.newContext({ viewport: { width: w, height: 860 }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
      await ctx.addInitScript((m) => { try { localStorage.setItem('sh_look', m); localStorage.setItem('sh_fest_seen', 'all'); } catch (e) { /* */ } }, look);
      await ctx.addInitScript(() => { window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) { /* */ } });
      const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      const tag = `${look}-${w}`;
      try {
        await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
        await pg.locator('.cat-icons-row').waitFor();
        await pg.waitForTimeout(700);
        await pg.screenshot({ path: path.join(OUT, `${BEFORE ? 'before' : 'after'}-home-${tag}.png`) });
        const cls = await pg.evaluate(() => window.__cls);
        clsAll.push(`${tag} ${cls.toFixed(3)}`);
        if (!BEFORE && cls >= 0.1) fails.push(`${tag}: layout shift ${cls.toFixed(3)}`);
        if (!BEFORE) {
          // 1. category row: icons only, filters still work, ≥ 44 px targets
          const r = await pg.evaluate(() => {
            const out = { imgs: document.querySelectorAll('.cat-icons-row img, .rb-coll img').length, small: [], icons: [], unlabeled: 0 };
            for (const b of document.querySelectorAll('.cat-ico, .coll-orb, .p-add, .p-wish, .btn')) {
              const rc = b.getBoundingClientRect(); if (!rc.width || rc.bottom < 0) continue;
              const hit = getComputedStyle(b, '::before'); const ext = hit.content !== 'none' && hit.position === 'absolute' ? Math.max(0, -parseFloat(hit.top) || 0) * 2 : 0;
              if (Math.min(rc.width, rc.height) + ext < 44) out.small.push(`${b.className.split(' ')[0]} ${Math.round(rc.width)}×${Math.round(rc.height)}`);
              if (!(b.innerText || '').trim() && !b.getAttribute('aria-label')) out.unlabeled++;
            }
            for (const b of document.querySelectorAll('.cat-ico')) out.icons.push(b.querySelector('svg')?.getAttribute('class')?.split(' ').find((c) => c.startsWith('lucide-') && c !== 'lucide-icon') || 'none');
            return out;
          });
          if (r.imgs) fails.push(`${tag}: ${r.imgs} photo(s) left in categories / collections`);
          if (r.small.length) fails.push(`${tag}: small tap targets ${[...new Set(r.small)].slice(0, 4).join(', ')}`);
          if (r.unlabeled) fails.push(`${tag}: ${r.unlabeled} button(s) without a label`);
          const want = ['lucide-layout-grid', 'lucide-coins', 'lucide-banknote', 'lucide-globe', 'lucide-indian-rupee'];
          if (look === 'pearl' && w === 360 && JSON.stringify(r.icons) !== JSON.stringify(want)) fails.push(`icons ${JSON.stringify(r.icons)}`);
          await pg.locator('.cat-ico', { hasText: 'Foreign Notes' }).click();
          await pg.waitForTimeout(300);
          const names = await pg.locator('main .p-name').allInnerTexts();
          if (names.length !== 1 || !/Yen/.test(names[0])) fails.push(`${tag}: category filter shows ${JSON.stringify(names)}`);
          await pg.locator('.cat-ico', { hasText: 'All' }).click();
          // 3. photo boxes: one ratio, contain, nothing outside the box
          const boxes = await pg.evaluate(() => [...document.querySelectorAll('main .p-img')].map((b) => {
            const rc = b.getBoundingClientRect(); const im = b.querySelector('img'); const cs = im && getComputedStyle(im);
            const ri = im && im.getBoundingClientRect();
            return { ratio: +(rc.width / rc.height).toFixed(2), fit: cs && cs.objectFit, inside: !ri || (ri.left >= rc.left - 0.5 && ri.right <= rc.right + 0.5 && ri.top >= rc.top - 0.5 && ri.bottom <= rc.bottom + 0.5) };
          }));
          if (new Set(boxes.map((b) => b.ratio)).size > 1) fails.push(`${tag}: card ratios differ ${JSON.stringify(boxes.map((b) => b.ratio))}`);
          if (boxes.some((b) => b.fit !== 'contain' || !b.inside)) fails.push(`${tag}: a photo is cropped or outside its box`);
          // 4. featured collections: round buttons, link unchanged
          const orb = pg.locator('.coll-orb').first();
          if (await orb.count()) {
            const href = await orb.getAttribute('href');
            if (!/^\/collection\//.test(href)) fails.push(`${tag}: collection link ${href}`);
            const round = await orb.locator('.coll-orb-ico').evaluate((e) => getComputedStyle(e).borderRadius);
            if (!/50%|9999|999/.test(round) && parseFloat(round) < 30) fails.push(`${tag}: collection icon not round (${round})`);
          } else fails.push(`${tag}: no featured collection buttons`);
          // 6. button system: add to cart shows done without changing width
          const add = pg.locator('main .p-add').first();
          const w0 = await add.evaluate((e) => e.getBoundingClientRect().width);
          await add.click();
          await pg.locator('main .p-add.is-done').first().waitFor({ timeout: 2000 });
          const w1 = await add.evaluate((e) => e.getBoundingClientRect().width);
          if (Math.abs(w0 - w1) > 0.5) fails.push(`${tag}: add-to-cart width changed ${w0} → ${w1}`);
          // the product page
          await pg.goto(`${srv.base}/shop/sita-coins/p/${coin.id}`, { waitUntil: 'networkidle' });
          await pg.locator('.pb-slide img').first().waitFor();
          const pre = await pg.evaluate(() => performance.getEntriesByType('resource').filter((e) => /w=1600/.test(e.name)).length);
          if (!pre) fails.push(`${tag}: high-resolution photo not preloaded`);
          const fit = await pg.evaluate(() => { const sl = document.querySelector('.pb-slide').getBoundingClientRect(); const im = document.querySelector('.pb-slide img').getBoundingClientRect(); return im.top >= sl.top - 0.5 && im.bottom <= sl.bottom + 0.5 && im.left >= sl.left - 0.5 && im.right <= sl.right + 0.5; });
          if (!fit) fails.push(`${tag}: product photo is cut off by its box`);
          await pg.screenshot({ path: path.join(OUT, `after-product-${tag}.png`) });
          if (!mobile) {
            // 5. magnifier follows the cursor, using the preloaded photo
            const box = await pg.locator('.pb-slide img').first().boundingBox();
            await pg.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
            await pg.waitForTimeout(80);
            const lens1 = await pg.evaluate(() => { const l = document.querySelector('.pb-lens'); return l && { on: l.classList.contains('on'), bg: l.style.backgroundImage, pos: l.style.backgroundPosition, x: l.style.transform }; });
            await pg.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6);
            await pg.waitForTimeout(80);
            const lens2 = await pg.evaluate(() => { const l = document.querySelector('.pb-lens'); return l && { pos: l.style.backgroundPosition, x: l.style.transform }; });
            if (!lens1 || !lens1.on || !/w=1600/.test(lens1.bg)) fails.push(`${tag}: magnifier did not open with the high-res photo ${JSON.stringify(lens1)}`);
            else if (lens1.pos === lens2.pos || lens1.x === lens2.x) fails.push(`${tag}: magnifier does not follow the cursor`);
            if (look === 'pearl' && w === 1366) await pg.screenshot({ path: path.join(OUT, `after-magnifier-${tag}.png`) });
            await pg.mouse.move(2, 2);
            await pg.waitForTimeout(60);
            if (await pg.locator('.pb-lens.on').count()) fails.push(`${tag}: magnifier stays after the mouse leaves`);
          }
          // zoom view opens instantly (no new download)
          const t0 = Date.now();
          const before = await pg.evaluate(() => performance.getEntriesByType('resource').length);
          if (mobile) await pg.locator('.pb-slide').first().tap(); else { await pg.locator('.pb-slide').first().focus(); await pg.keyboard.press('Enter'); }
          await pg.locator('.lightbox img').first().waitFor();
          await pg.waitForFunction(() => { const i = document.querySelector('.lightbox img'); return i && i.complete && i.naturalWidth > 0; });
          const ms = Date.now() - t0;
          const fetched = await pg.evaluate((n) => performance.getEntriesByType('resource').slice(n).filter((e) => /photo/.test(e.name) && e.transferSize > 0).map((e) => e.name), before);
          if (fetched.length) fails.push(`${tag}: zoom downloaded ${fetched.join(', ')}`);
          if (ms > 400) fails.push(`${tag}: zoom took ${ms} ms`);
          if (mobile) {
            // double-tap zooms in at that point
            const lb = await pg.locator('.lightbox .lb-img').boundingBox();
            await pg.locator('.lightbox .lb-img').dblclick({ position: { x: lb.width * 0.3, y: lb.height * 0.5 } });
            await pg.waitForTimeout(350);
            const sc = await pg.locator('.lightbox .lb-img').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a);
            if (!(sc > 1.9)) fails.push(`${tag}: double-tap did not zoom (scale ${sc})`);
            if (look === 'pearl' && w === 412) await pg.screenshot({ path: path.join(OUT, `after-zoom-${tag}.png`) });
          }
          await pg.keyboard.press('Escape');
          if (await pg.locator('.lightbox').count()) fails.push(`${tag}: Escape does not close the zoom view`);
        }
      } catch (e) {
        fails.push(`${tag}: ${e.message.split('\n')[0]} @ ${(e.stack || '').split('\n').find((l) => l.includes('storeui.js')) || ''}`);
        await pg.screenshot({ path: path.join(OUT, `fail-${tag}.png`) }).catch(() => null);
      }
      if (errs.length) fails.push(`${tag}: ${errs.join(' | ')}`);
      await ctx.close();
    }
  }
  // reduced motion: nothing animates
  if (!BEFORE) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, reducedMotion: 'reduce' });
    const pg = await ctx.newPage();
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    const moving = await pg.evaluate(() => [...document.querySelectorAll('.coll-orb, .coll-orb *, .btn, .p-add, .cat-ico, .cat-ico *')].filter((e) => {
      const cs = getComputedStyle(e); return (cs.animationName !== 'none' && parseFloat(cs.animationDuration) > 0.011) || parseFloat(cs.transitionDuration) > 0.011;
    }).map((e) => e.className).slice(0, 4));
    if (moving.length) fails.push(`reduced motion still animates: ${JSON.stringify(moving)}`);
    await ctx.close();
  }
  console.log('home page layout shift (CLS): ' + clsAll.join(', '));
  await browser.close(); await srv.stop();
  if (fails.length) { console.log('FAIL\n' + fails.join('\n')); process.exit(1); }
  console.log(BEFORE ? 'before screenshots taken' : 'ok: storefront UI at 360, 412, 768, 1366 in Pearl White, Royal Green and Luxury Black');
})().catch((e) => { console.error(e); process.exit(1); });
