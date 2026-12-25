/* Browser test: accessibility of the shopping pages in all three looks, phone and desktop.
   Every control has a name, every image has alt text, phone tap targets are at least 44 × 44 px,
   keyboard focus is visible, and pop-ups (product, photo zoom) keep Tab inside, close on Esc and give focus back.
   Run: node test/e2e/a11y.js (needs a local PostgreSQL). */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { chromium } = require('playwright');
const { startServer, Client2, register } = require(S + '/test/helpers');
const sharp = require(S + '/node_modules/sharp');
(async () => {
  const srv = await startServer(); const b = await chromium.launch();
  const a = new Client2(srv.base); await register(srv, a, 'x@example.com', 'X', 'Sita Coins');
  await a.put('/api/admin/site', { homeLayout: 'list' }); // these checks use the long product list; the tile home page has its own test (e2e/tiles.js)
  await a.put('/api/business', { name: 'Sita Coins', whatsapp: '919800000000' });
  const c = (await a.post('/api/categories', { name: 'Coins' })).data.id; const n = (await a.post('/api/categories', { name: 'Banknotes' })).data.id;
  const pic = await sharp({ create: { width: 800, height: 400, channels: 3, background: '#a98' } }).jpeg().toBuffer();
  let first;
  for (let k = 0; k < 6; k++) {
    const it = (await a.post('/api/items', { name: `India ${k} Anna ${1940 + k}`, categoryId: k % 2 ? c : n, country: 'India', denomination: `${k + 1} Anna`, yearSeries: String(1940 + k), grade: 'XF', salePrice: 300, openingStock: 2, published: true })).data;
    for (const nm of ['f.jpg', 'b.jpg']) { const fd = new FormData(); fd.append('file', new Blob([pic], { type: 'image/jpeg' }), nm); fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id)); fd.append('kind', 'photo'); await a.post('/api/files', fd); }
    first = first || it.id;
  }
  const slug = (await a.get('/api/business')).data.shop_slug;
  const pages = { home: '/', collection: '/collection/rare-coins', product: `/shop/${slug}/p/${first}`, cart: `/shop/${slug}/cart`, wishlist: '/wishlist', notfound: '/nope', help: '/help' };
  const report = {};
  for (const look of (process.env.LOOKS || 'pearl,green,black').split(',')) for (const w of [360, 1366]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 800 }, isMobile: w < 800, hasTouch: w < 800 });
    await ctx.addInitScript(([l, s, id]) => { localStorage.setItem('sh_look', l); localStorage.setItem('sh_cart_' + s, JSON.stringify([{ id, qty: 1, name: 'x', price: 300, stock: 2 }])); }, [look, slug, first]);
    const pg = await ctx.newPage();
    for (const [name, url] of Object.entries(pages)) {
      await pg.goto(srv.base + url, { waitUntil: 'networkidle' }); await pg.waitForTimeout(300);
      const r = await pg.evaluate((phone) => {
        const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !e.closest('[aria-hidden="true"]'); };
        const nameOf = (e) => { if (e.getAttribute('aria-label')) return e.getAttribute('aria-label'); const lb = e.getAttribute('aria-labelledby'); if (lb) return lb.split(' ').map((i) => document.getElementById(i)?.textContent || '').join(' ').trim();
          if (e.labels && e.labels.length) return [...e.labels].map((l) => l.textContent).join(' ').trim(); const t = (e.innerText || e.textContent || e.value || "").trim(); if (t) return t; const im = e.querySelector("img[alt]"); if (im && im.alt) return im.alt; return e.getAttribute("title") || e.getAttribute("placeholder") || ""; };
        const sel = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch]';
        const els = [...document.querySelectorAll(sel)].filter(vis);
        const desc = (e) => (e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + ' "' + (nameOf(e) || '').slice(0, 24) + '"');
        const unnamed = els.filter((e) => !nameOf(e)).map((e) => desc(e) + " " + e.outerHTML.slice(0, 160));
        const inline = (e) => e.tagName === 'A' && e.closest('p, li') && getComputedStyle(e).display === 'inline';
        const small = phone ? els.filter((e) => { if (inline(e) || e.type === 'checkbox' || e.type === 'radio') return false; const r = e.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; }).map((e) => { const r = e.getBoundingClientRect(); return desc(e) + ` ${Math.round(r.width)}x${Math.round(r.height)}`; }) : [];
        const noAlt = [...document.querySelectorAll('img')].filter((i) => vis(i) && !i.hasAttribute('alt')).map((i) => i.src.slice(-40));
        return { unnamed, small, noAlt, h1: document.querySelectorAll('h1').length };
      }, w < 800);
      // keyboard: the first few Tab stops must show a visible focus ring
      await pg.evaluate(() => document.activeElement && document.activeElement.blur());
      const noRing = [];
      for (let k = 0; k < 6; k++) {
        await pg.keyboard.press('Tab');
        const f = await pg.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e); const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1) || /rgb|#/.test(s.boxShadow) && s.boxShadow !== 'none'; return { ring, d: e.tagName + '.' + String(e.className).split(' ')[0] }; });
        if (f && !f.ring) noRing.push(f.d);
      }
      const key = `${name}`;
      const rr = (report[key] = report[key] || { unnamed: new Set(), small: new Set(), noAlt: new Set(), noRing: new Set(), h1: new Set() });
      r.unnamed.forEach((x) => rr.unnamed.add(x)); r.small.forEach((x) => rr.small.add(`${look}-${w}: ` + x)); r.noAlt.forEach((x) => rr.noAlt.add(x)); noRing.forEach((x) => rr.noRing.add(`${look}-${w}: ` + x)); rr.h1.add(r.h1);
    }
    await ctx.close();
  }
  const fails = [];
  // pages that load only when opened (split from the shop's first download): each opens without errors
  {
    const pg = await (await b.newContext()).newPage();
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    for (const u of ['/cart', '/help', '/contact', '/corner', '/terms', '/login', '/app', '/learn', '/partner', '/account']) {
      await pg.goto(srv.base + u, { waitUntil: 'networkidle' }); await pg.waitForTimeout(200);
      const txt = (await pg.evaluate(() => document.body.innerText)).trim();
      if (txt.length < 20) fails.push(`${u}: page is empty`);
      if (/Page not found/.test(txt)) fails.push(`${u}: shows Page not found`);
    }
    if (errs.length) fails.push('page errors: ' + errs.join(' | '));
    await pg.context().close();
  }
  for (const [k, v] of Object.entries(report)) {
    for (const [what, set] of [['no name', v.unnamed], ['tap target under 44 px', v.small], ['image without alt', v.noAlt], ['no visible focus', v.noRing]]) for (const x of set) fails.push(`${k}: ${what}: ${x}`);
  }

  // pop-ups with the keyboard (desktop)
  {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } });
    const pg = await ctx.newPage();
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    const card = pg.locator('.p-card a.p-name').first();
    await card.focus(); await pg.keyboard.press('Enter');
    await pg.waitForSelector('.pv[role="dialog"]');
    await pg.waitForTimeout(150);
    const inside = async () => pg.evaluate(() => !!document.activeElement.closest('.pv[role="dialog"]'));
    if (!(await inside())) fails.push('product pop-up: focus did not move into it');
    for (let k = 0; k < 40; k++) { await pg.keyboard.press('Tab'); if (!(await inside())) { fails.push('product pop-up: Tab left the pop-up'); break; } }
    for (let k = 0; k < 5; k++) { await pg.keyboard.press('Shift+Tab'); if (!(await inside())) { fails.push('product pop-up: Shift+Tab left the pop-up'); break; } }
    // photo zoom: open from the photo with Enter, Esc closes only the zoom
    await pg.locator('.pv .pb-slide').first().focus();
    await pg.keyboard.press('Enter');
    await pg.waitForTimeout(150);
    if (await pg.locator('.lightbox[role="dialog"]').count()) {
      await pg.waitForTimeout(100);
      if (!(await pg.evaluate(() => !!document.activeElement.closest('.lightbox')))) fails.push('photo zoom: focus did not move into it');
      await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
      if (await pg.locator('.lightbox').count()) fails.push('photo zoom: Esc did not close it');
      if (!(await pg.locator('.pv[role="dialog"]').count())) fails.push('photo zoom: Esc also closed the product');
    } else fails.push('photo zoom did not open');
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(200);
    if (await pg.locator('.pv[role="dialog"]').count()) fails.push('product pop-up: Esc did not close it');
    if (!(await pg.evaluate(() => !!document.activeElement.closest('.p-card')))) fails.push('product pop-up: focus did not return to the product card');
    await ctx.close();
  }
  await b.close(); await srv.stop();
  if (fails.length) { console.error('FAIL\n' + fails.slice(0, 60).join('\n')); process.exit(1); }
  console.log('a11y: ok (7 pages × 3 looks × phone/desktop, pop-up keyboard use)'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
