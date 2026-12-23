/* Speed check: a shop with many products and real-size camera photos, measured on a phone over 4G.
   Run: DB_PASSWORD=... ITEMS=3000 node test/perf/bench.js   (needs a local PostgreSQL; uses its own test database)
   Prints API timings and what the browser loads for the home page and a product page. */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');

const N = Number(process.env.ITEMS || 3000);
const PHOTOS = Number(process.env.PHOTOS || 40);
const ms = (t) => `${Math.round(t)} ms`;
const kb = (b) => `${Math.round(b / 1024)} KB`;

async function cameraPhoto(browser, seed) {
  // a 4000×3000 photo with fine detail, like a phone camera shot of a note (several MB as JPEG)
  const p = await browser.newPage({ viewport: { width: 2000, height: 1500 }, deviceScaleFactor: 2 });
  await p.setContent(`<canvas id=c width=4000 height=3000></canvas><script>
    const c=document.getElementById('c').getContext('2d'); let s=${seed};
    const r=()=>{s=(s*16807)%2147483647;return s/2147483647};
    // a banknote on a table: paper colour, fine engraved lines, text, a portrait circle and a little sensor noise
    const g=c.createLinearGradient(0,0,4000,3000);g.addColorStop(0,'#cfd8c8');g.addColorStop(1,'#a9b9a6');c.fillStyle='#5b4a3a';c.fillRect(0,0,4000,3000);
    c.fillStyle=g;c.fillRect(300,500,3400,1900);c.strokeStyle='rgba(40,60,50,.55)';c.lineWidth=2;
    for(let k=0;k<420;k++){c.beginPath();for(let x=300;x<=3700;x+=40){const y=520+k*4.4+Math.sin(x/90+k/7)*14;x===300?c.moveTo(x,y):c.lineTo(x,y);}c.stroke();}
    c.fillStyle='#2b3a33';c.font='bold 260px Georgia';c.fillText('RESERVE BANK OF INDIA',520,900);c.font='bold 520px Georgia';c.fillText('${seed}',2500,2200);
    c.font='64px Georgia';for(let k=0;k<6;k++)c.fillText('I PROMISE TO PAY THE BEARER THE SUM OF TEN RUPEES · 0${seed}AB 123456',520,1150+k*110);
    c.beginPath();c.arc(1100,1900,380,0,7);c.fillStyle='#8fa392';c.fill();
    const d=c.getImageData(0,0,4000,3000);for(let i=0;i<d.data.length;i+=4){const n=(r()-.5)*14;d.data[i]+=n;d.data[i+1]+=n;d.data[i+2]+=n;}c.putImageData(d,0,0);
  </script><style>body{margin:0}canvas{width:2000px;height:1500px}</style>`);
  const buf = await p.screenshot({ type: 'jpeg', quality: 92 });
  await p.close();
  return buf;
}

async function timed(fn, n = 5) {
  const t = [];
  let out;
  for (let k = 0; k < n; k++) { const a = performance.now(); out = await fn(); t.push(performance.now() - a); }
  t.sort((a, b) => a - b);
  return { med: t[Math.floor(n / 2)], out };
}

async function pageLoad(browser, url, waitFor, label, cookie) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  if (cookie) { const [n, v] = cookie.split('='); await ctx.addCookies([{ name: n, value: v, url }]); }
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  // "Fast 4G" and a mid-range phone
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let bytes = 0; let reqs = 0; const byType = {};
  const types = new Map();
  const urls = new Map();
  cdp.on('Network.responseReceived', (e) => { types.set(e.requestId, e.type); urls.set(e.requestId, e.response.url); });
  const big = [];
  cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; reqs++; const t = types.get(e.requestId) || 'Other'; byType[t] = (byType[t] || 0) + e.encodedDataLength; if (e.encodedDataLength > 60 * 1024) big.push(`${kb(e.encodedDataLength)} ${String(urls.get(e.requestId)).replace(/^https?:\/\/[^/]+/, '')}`); });
  await page.addInitScript(() => {
    window.__lcp = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    window.__cls = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
  });
  const t0 = performance.now();
  await page.goto(url);
  await page.waitForSelector(waitFor, { timeout: 120000 });
  const ready = performance.now() - t0;
  await page.waitForLoadState('networkidle', { timeout: 120000 }).catch(() => {});
  await page.waitForTimeout(500);
  const done = performance.now() - t0;
  const v = await page.evaluate(() => ({ lcp: window.__lcp, cls: window.__cls, nodes: document.querySelectorAll('*').length }));
  await ctx.close();
  const parts = Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([k, b]) => `${k} ${kb(b)}`).join(', ');
  console.log(`${label}: content shown ${ms(ready)}, LCP ${ms(v.lcp)}, CLS ${v.cls.toFixed(3)}, everything loaded ${ms(done)}, ${reqs} requests, ${kb(bytes)} downloaded (${parts}), ${v.nodes} DOM nodes`);
  if (big.length) console.log('  largest: ' + big.sort((a, b) => parseInt(b) - parseInt(a)).slice(0, 6).join(' | '));
  return { ready, lcp: v.lcp, bytes, reqs };
}

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita', 'Sita Coins');
  const bizId = (await srv.db.one('SELECT id FROM businesses ORDER BY id DESC LIMIT 1')).id;
  const cats = ['Banknote', 'Coin', 'Fancy Number', 'Error Note', 'Foreign'];
  for (const c of cats) await owner.post('/api/categories', { name: c });
  const catRows = await srv.db.many('SELECT id, name FROM categories WHERE business_id = $1', [bizId]);
  // the products, straight into the database (fast)
  const t0 = performance.now();
  await srv.db.q(`INSERT INTO items (business_id, code, name, category_id, sale_price, stock, country, denomination, year_series, grade, active, in_shop, created_at)
    SELECT $1, 'P-' || lpad(g::text, 6, '0'), 'Product ' || g || ' ' || (ARRAY['10 Rupees','1 Rupee','5 Rupees','100 Rupees','2 Annas'])[1 + g % 5] || ' ' || (1900 + g % 120),
      ($2::bigint[])[1 + g % ${catRows.length}], 50 + (g * 37) % 20000, g % 4, 'India', '10', (1900 + g % 120)::text, 'UNC', true, true, now() - (g || ' hours')::interval
    FROM generate_series(1, $3) g`, [bizId, catRows.map((c) => c.id), N]);
  console.log(`seeded ${N} products in ${ms(performance.now() - t0)}`);
  // real-size camera photos on the newest products (front and back), with the 360 px thumbnail the app makes
  const newest = await srv.db.many('SELECT id FROM items WHERE business_id = $1 ORDER BY id DESC LIMIT $2', [bizId, Math.ceil(PHOTOS / 2)]);
  const photo = await cameraPhoto(browser, 786);
  const thumbPage = await browser.newPage({ viewport: { width: 360, height: 270 } });
  await thumbPage.setContent('<body style="margin:0;background:#cdb;font:bold 120px Georgia;display:grid;place-items:center;height:270px">786</body>');
  const thumb = await thumbPage.screenshot({ type: 'jpeg', quality: 80 });
  for (const it of newest) {
    for (const side of ['front', 'back']) {
      const fd = new FormData();
      fd.append('file', new Blob([photo], { type: 'image/jpeg' }), side + '.jpg');
      fd.append('thumb', new Blob([thumb], { type: 'image/jpeg' }), side + '_thumb.jpg');
      fd.append('ownerType', 'item'); fd.append('ownerId', String(it.id)); fd.append('kind', 'photo');
      const r = await owner.post('/api/files', fd);
      if (!r.ok) throw new Error('photo: ' + JSON.stringify(r));
    }
  }
  console.log(`${newest.length * 2} camera photos of ${kb(photo.length)} each`);
  const slug = (await owner.get('/api/business')).data.shop_slug;
  const one = newest[0].id;

  // ---- API timings (median of 5) ----
  const guest = new Client2(srv.base);
  const api = async (label, url, c = guest) => {
    const { med, out } = await timed(async () => { const r = await c.get(url, { raw: true }); if (r.status !== 200) throw new Error(url + ' ' + r.status); return r; });
    console.log(`API ${label}: ${ms(med)}, ${kb(out.buf.length)} (uncompressed)`);
  };
  await api('home page products /api/market', '/api/market');
  await api('one product', `/api/shop/${slug}/items/${one}`);
  await api('items list (owner)', '/api/items', owner);
  await api('items search (owner)', '/api/items?q=Rupees%201985', owner);
  await api('dashboard (owner)', '/api/dashboard', owner);
  await api('me', '/api/auth/me', owner);
  const files = await srv.db.many(`SELECT id FROM files WHERE owner_id = $1 ORDER BY id`, [one]);
  await api('product photo, small', `/api/shop/${slug}/photo/${files[0].id}`);
  await api('product photo, full', `/api/shop/${slug}/photo/${files[0].id}?full=1`);

  // ---- the browser, as a phone on 4G ----
  await pageLoad(browser, srv.base + '/', '.p-card img', 'Home page');
  await pageLoad(browser, `${srv.base}/shop/${slug}/p/${one}`, '.pb-slide img', 'Product page');
  await pageLoad(browser, srv.base + '/', '.stat, .dash, .stat-card, .tile', 'Owner dashboard', owner.cookie);
  await pageLoad(browser, srv.base + '/items', '.item-row, .list-item, .itable, .row', 'Owner items list', owner.cookie);

  await browser.close();
  await srv.stop();
})().catch((e) => { console.error(e); process.exit(1); });
