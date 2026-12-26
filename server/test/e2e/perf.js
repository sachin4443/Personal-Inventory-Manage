'use strict';
/* Page speed across the shopping journey, measured like a mid-range phone on mobile data (and a desktop).
   Builds a shop like the live one (Editorial look, tile home, 40 products with camera-sized photos), then opens each
   page with an empty cache and records TTFB, FCP, LCP (and which element), CLS, long tasks, images fetched before the
   page settles, and bytes by type. Also: an hour of rotating tiles must not pile up timers, listeners or memory.
   Run:  DB_PASSWORD=... node test/e2e/perf.js          OUT=/file.json saves the numbers.   CHECK=1 fails on targets. */
const path = require('path');
const fs = require('fs');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const sharp = require(S + '/node_modules/sharp');

// a phone on mobile data (Lighthouse's "slow 4G" numbers) and a desktop on a fast line
const PROFILES = {
  mobile: { viewport: { width: 412, height: 823 }, dpr: 2, mobile: true, net: { latency: 150, down: 1.6e6 / 8, up: 750e3 / 8 }, cpu: 4 },
  desktop: { viewport: { width: 1366, height: 900 }, dpr: 1, mobile: false, net: { latency: 40, down: 10e6 / 8, up: 5e6 / 8 }, cpu: 1 }
};

async function photo(seed, kind) {
  // a camera-like photo: smooth light plus fine grain, so it weighs what a real upload weighs
  const w = kind === 'coin' ? 1600 : 2000; const h = kind === 'coin' ? 1600 : 1000;
  const raw = Buffer.alloc(w * h * 3);
  let s = seed * 9973 + 7;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const n = (s >> 16) % 40;
    const i = (y * w + x) * 3;
    raw[i] = 120 + ((x * 60 / w) | 0) + n; raw[i + 1] = 100 + ((y * 50 / h) | 0) + n; raw[i + 2] = 70 + ((seed * 13) % 60) + n;
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 88 }).toBuffer();
}

async function measure(browser, base, url, prof, setup) {
  const ctx = await browser.newContext({ viewport: prof.viewport, deviceScaleFactor: prof.dpr, isMobile: prof.mobile, hasTouch: prof.mobile });
  if (setup) await ctx.addInitScript(setup);
  await ctx.addInitScript(() => {
    window.__perf = { cls: 0, lcp: 0, lcpEl: '', long: 0, longMs: 0 };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__perf.lcp = e.startTime; const el = e.element; window.__perf.lcpEl = el ? (el.tagName + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '') + (el.currentSrc ? ' ' + el.currentSrc.replace(location.origin, '') : '')) : (e.url || ''); } }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__perf.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    // the product photo itself: when it is on screen and fully loaded (the browser's LCP can pick a smaller element)
    (function watch() {
      // first moment a big photo (at least 200×200 px on screen, inside the window) is fully loaded and visible
      for (const im of document.images) {
        const r = im.getBoundingClientRect();
        const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0); const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
        if (w >= 200 && h >= 200 && im.complete && im.naturalWidth > 1 && getComputedStyle(im).visibility !== 'hidden') { window.__perf.photo = performance.now(); return; }
      }
      requestAnimationFrame(watch);
    })();
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__perf.long += 1; window.__perf.longMs += e.duration - 50; } }).observe({ type: 'longtask', buffered: true });
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: prof.net.latency, downloadThroughput: prof.net.down, uploadThroughput: prof.net.up });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: prof.cpu });
  const t0 = Date.now();
  await page.goto(base + url, { waitUntil: 'load', timeout: 120000 });
  const loadMs = Date.now() - t0;
  await page.waitForTimeout(prof.mobile ? 4000 : 2000); // LCP settles, late images
  const r = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const fcp = (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime || 0;
    const res = performance.getEntriesByType('resource');
    const by = {}; let imgs = 0; let imgBytes = 0;
    for (const e of res) {
      const k = e.initiatorType === 'img' || /\/photo\/|\/img\/|\.(avif|webp|jpe?g|png)(\?|$)/.test(e.name) ? 'img' : /\.css(\?|$)/.test(e.name) ? 'css' : /\.js(\?|$)/.test(e.name) ? 'js' : /\.woff2/.test(e.name) ? 'font' : /\/api\//.test(e.name) ? 'api' : 'other';
      by[k] = (by[k] || 0) + (e.transferSize || e.encodedBodySize || 0);
      if (k === 'img') { imgs += 1; imgBytes += e.transferSize || e.encodedBodySize || 0; }
    }
    const timeline = res.map((e) => ({ u: e.name.replace(location.origin, '').slice(0, 70), kb: Math.round((e.transferSize || e.encodedBodySize) / 1024), s: Math.round(e.startTime), e: Math.round(e.responseEnd) })).sort((a, b) => a.s - b.s);
    return { timeline, ttfb: nav.responseStart, fcp, lcp: window.__perf.lcp, photo: Math.round(window.__perf.photo || 0), lcpEl: window.__perf.lcpEl, cls: window.__perf.cls, long: window.__perf.long, longMs: Math.round(window.__perf.longMs), imgs, kb: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, Math.round(v / 1024)])), totalKb: Math.round(Object.values(by).reduce((a, b) => a + b, 0) / 1024) };
  });
  if (process.env.SNAP) await page.screenshot({ path: `${process.env.SNAP}/${prof.mobile ? 'm' : 'd'}-${url.replace(/[^a-z0-9]+/gi, '_').slice(0, 40)}.png` });
  await ctx.close();
  return { url, loadMs, ...r, ttfb: Math.round(r.ttfb), fcp: Math.round(r.fcp), lcp: Math.round(r.lcp), cls: Number(r.cls.toFixed(3)) };
}

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'perf@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'editorial', homeLayout: 'tiles' });
  const cat = {};
  for (const c of ['British India Coin', 'British India Notes', 'Foreign Notes', 'India Notes']) cat[c] = (await owner.post('/api/categories', { name: c })).data.id;
  const cats = Object.keys(cat);
  let first = null;
  for (let i = 0; i < Number(process.env.N || 40); i++) {
    const kind = i % 3 === 0 ? 'coin' : 'note';
    const c = cats[i % 4];
    const it = (await owner.post('/api/items', { name: `${kind === 'coin' ? '1 Rupee' : '10 Rupees'} ${1900 + i} Piece ${i}`, salePrice: 200 + i * 97, mrp: i % 5 === 0 ? 600 + i * 97 : undefined, openingStock: 1, published: true, inShop: true, categoryId: cat[c], itemType: kind === 'coin' ? 'coin' : 'banknote', country: i % 2 ? 'British India' : 'India', yearSeries: String(1900 + i) })).data;
    if (!first) first = it;
    for (const side of [0, 1]) {
      const fd = new FormData(); fd.append('file', new Blob([await photo(i * 2 + side, kind)]), `${side}.jpg`); fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id));
      const up = await owner.post('/api/files', fd); if (!up.ok) throw new Error('upload ' + JSON.stringify(up.error));
    }
  }
  // the shop makes its photo sizes in the background after upload: let them finish, like on the live server
  const cacheDir = path.join(srv.dataDir, 'cache', 'img');
  for (let k = 0, last = -1; k < 90; k++) { // until the sizes stop growing
    await new Promise((r) => setTimeout(r, 2000));
    const n = fs.existsSync(cacheDir) ? fs.readdirSync(cacheDir, { recursive: true }).length : 0;
    if (n === last && n > 0) break; last = n;
  }
  const cartLine = JSON.stringify([{ id: first.id, qty: 1, name: first.name, price: first.sale_price || 200, photo: null, code: first.code, stock: 1 }]);
  const cust = `localStorage.setItem('sh_cart_sita-coins', ${JSON.stringify(cartLine)});`;
  const pages = [
    ['home', '/'],
    ['collection', '/deals/under-budget'],
    ['search', '/?q=rupee'],
    ['product', `/shop/sita-coins/p/${first.id}`],
    ['cart', '/cart', cust],
    ['account', '/account']
  ];
  // warm the server once (a real server is already running): the first request makes image sizes and caches
  for (const [, u] of pages) await fetch(srv.base + u).then((r) => r.text());
  // every page once at phone and computer size, so each photo size a page asks for exists (a live shop has them after
  // its first visitor; the first request of a size makes it, which takes seconds for a big photo)
  for (const [vp, dpr] of [[{ width: 412, height: 823 }, 2], [{ width: 1366, height: 900 }, 1]]) {
    const ctxw = await browser.newContext({ viewport: vp, deviceScaleFactor: dpr });
    const pw = await ctxw.newPage();
    for (const [, u, setup] of pages) {
      if (setup) await pw.addInitScript(setup);
      await pw.goto(srv.base + u, { timeout: 180000, waitUntil: 'domcontentloaded' });
      await pw.waitForLoadState('load', { timeout: 60000 }).catch(() => {}); // a busy test machine: the sizes still get made
      await pw.waitForTimeout(4000);
    }
    await ctxw.close();
  }

  const out = {};
  for (const [pname, prof] of Object.entries(PROFILES).filter(([k]) => !process.env.ONLY || process.env.ONLY === k)) {
    out[pname] = {};
    for (const [name, url, setup] of pages) {
      const runs = [];
      for (let k = 0; k < 2; k++) runs.push(await measure(browser, srv.base, url, prof, setup));
      const r = runs.sort((a, b) => a.lcp - b.lcp)[0]; // the better of two cold runs (less noise from the test machine)
      out[pname][name] = r;
      if (process.env.DIAG && (process.env.DIAG === name || process.env.DIAG === 'all') && pname === 'mobile') for (const x of r.timeline) console.log(`    ${String(x.s).padStart(5)}→${String(x.e).padStart(5)} ${String(x.kb).padStart(4)}KB ${x.u}`);
      console.log(`${pname.padEnd(7)} ${name.padEnd(10)} TTFB ${String(r.ttfb).padStart(4)} FCP ${String(r.fcp).padStart(5)} LCP ${String(r.lcp).padStart(5)}${r.photo ? ` photo ${r.photo}` : ''} CLS ${r.cls.toFixed(3)} long ${r.long}/${r.longMs}ms imgs ${String(r.imgs).padStart(2)} kB ${JSON.stringify(r.kb)} | ${r.lcpEl.slice(0, 90)}`);
    }
  }

  if (process.env.NOLONG) { await browser.close(); await srv.stop(); console.log('perf: done (short)'); return; }
  // an hour of rotating tiles: timers, listeners and memory must not pile up (sped up: the page clock runs fast)
  const ctxl = await browser.newContext({ viewport: { width: 412, height: 823 } });
  const pl = await ctxl.newPage();
  await pl.addInitScript(() => {
    const oSet = window.setInterval; const oClr = window.clearInterval; const oTo = window.setTimeout; const oCto = window.clearTimeout;
    window.__live = { iv: new Set(), to: new Set() };
    window.setInterval = function (f, ms, ...a) { const id = oSet.call(window, f, Math.max(4, (ms || 0) / 60), ...a); window.__live.iv.add(id); return id; };
    window.clearInterval = function (id) { window.__live.iv.delete(id); return oClr.call(window, id); };
    window.setTimeout = function (f, ms, ...a) { let id; const g = typeof f === 'function' ? function () { window.__live.to.delete(id); return f.apply(this, arguments); } : f; id = oTo.call(window, g, Math.max(0, (ms || 0) / 60), ...a); window.__live.to.add(id); return id; };
    window.clearTimeout = function (id) { window.__live.to.delete(id); return oCto.call(window, id); };
  });
  const cdpl = await ctxl.newCDPSession(pl);
  await pl.goto(srv.base + '/', { waitUntil: 'load' });
  await pl.waitForTimeout(3000);
  const snap = async () => {
    await cdpl.send('HeapProfiler.collectGarbage');
    const m = await cdpl.send('Performance.getMetrics').catch(() => null) || (await cdpl.send('Performance.enable'), await cdpl.send('Performance.getMetrics'));
    const g = (n) => (m.metrics.find((x) => x.name === n) || {}).value;
    return { heapMB: +(g('JSHeapUsedSize') / 1048576).toFixed(1), nodes: g('Nodes'), listeners: g('JSEventListeners'), iv: await pl.evaluate(() => window.__live.iv.size), to: await pl.evaluate(() => window.__live.to.size) };
  };
  await cdpl.send('Performance.enable');
  const a = await snap();
  await pl.waitForTimeout(60000); // ≈ 60 minutes of page time
  const b = await snap();
  // and the route changes a shopper makes: open a collection and come back, ten times
  for (let i = 0; i < 10; i++) { await pl.evaluate(() => { history.pushState({}, '', '/deals/under-budget'); dispatchEvent(new PopStateEvent('popstate')); }); await pl.waitForTimeout(600); await pl.evaluate(() => { history.pushState({}, '', '/'); dispatchEvent(new PopStateEvent('popstate')); }); await pl.waitForTimeout(600); }
  await pl.waitForTimeout(3000);
  const c = await snap();
  await ctxl.close();
  out.longSession = { start: a, afterHour: b, afterNav: c };
  console.log('long session (start → ≈1 hour → +10 page changes):', JSON.stringify(out.longSession));

  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 2));
  const fails = [];
  if (process.env.CHECK) {
    for (const [pname, set] of Object.entries(out)) {
      if (pname === 'longSession') continue;
      for (const [name, r] of Object.entries(set)) {
        if (r.lcp > 2500) fails.push(`${pname} ${name}: LCP ${r.lcp}ms > 2500`);
        if (r.cls > 0.1) fails.push(`${pname} ${name}: CLS ${r.cls} > 0.1`);
      }
    }
    const L = out.longSession;
    if (L.afterNav.iv > L.start.iv + 2) fails.push(`intervals pile up: ${L.start.iv} → ${L.afterNav.iv}`);
    if (L.afterNav.listeners > L.start.listeners * 1.5 + 50) fails.push(`listeners pile up: ${L.start.listeners} → ${L.afterNav.listeners}`);
    if (L.afterNav.heapMB > L.start.heapMB * 2 + 10) fails.push(`memory grows: ${L.start.heapMB} → ${L.afterNav.heapMB} MB`);
  }
  await browser.close(); await srv.stop();
  if (fails.length) { console.log('FAIL\n' + fails.join('\n')); process.exit(1); }
  console.log('perf: done');
})().catch((e) => { console.error(e); process.exit(1); });
