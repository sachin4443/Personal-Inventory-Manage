/* The assistant wears the 369numis mark (X9).
   - Launcher: the coin monogram (an inline SVG, no chat-bubble icon), label "369NUMIS — Ask anything", ≥ 44 px, no layout shift.
   - Chat header: the monogram with NUMIS and the 369 NUMIS name; every assistant reply has the monogram avatar.
   - Light looks: navy coin with gold figures; dark looks (Royal Green, Luxury Black): gold coin with navy figures;
     the figures contrast with the coin (≥ 3:1) and the coin with the page.
   - The same on the website and inside the Android app (window.SHNative), at 360 / 768 / 1366 px.
   SHOTS=<dir> saves screenshots. */
const S = path0();
function path0() { return require('path').resolve(__dirname, '..', '..'); }
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');

const OUT = process.env.SHOTS || '';
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); };

const lum = (c) => {
  const m = String(c).match(/[\d.]+/g); if (!m) return 0;
  const [r, g, b] = m.slice(0, 3).map((v) => { const x = Number(v) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  try {
    const owner = new Client2(srv.base);
    await register(srv, owner, 'assist@example.com', 'Sita Ram', '369numis');
    await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true, deliveryCharge: 100 });
    await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
    await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass', homeShop: 'sita-coins', homeLayout: 'tiles' });
    for (let k = 0; k < 4; k++) await owner.post('/api/items', { name: `10 Rupees ${1950 + k}`, salePrice: 300 + k * 50, openingStock: 1, inShop: true });

    for (const app of [false, true]) {
      for (const look of ['pearl', 'green', 'black']) {
        for (const w of [360, 768, 1366]) {
          const tag = `${app ? 'app' : 'web'}/${look}/${w}`;
          const ctx = await browser.newContext({ viewport: { width: w, height: w < 700 ? 800 : 900 }, isMobile: w < 700, hasTouch: w < 700 });
          await ctx.addInitScript(([lk, inApp]) => {
            try { localStorage.setItem('sh_look', lk); localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch (e) { /* */ }
            if (inApp) window.SHNative = { isApp: true };
            window.SH_E2E_NO_NUDGE = true;
            window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
          }, [look, app]);
          const pg = await ctx.newPage();
          const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
          await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
          await pg.waitForSelector('.shop-chat-btn');
          const fab = await pg.$eval('.shop-chat-btn', (b) => {
            const r = b.getBoundingClientRect(); const svg = b.querySelector('svg.mono');
            const face = svg && getComputedStyle(svg.querySelectorAll('circle')[1]).fill; const ink = svg && getComputedStyle(svg.querySelector('text')).fill;
            const pageBg = getComputedStyle(document.body).backgroundColor;
            return { w: r.width, h: r.height, label: b.getAttribute('aria-label'), mono: !!svg, vector: !!(svg && svg.getAttribute('viewBox')), lucide: !!b.querySelector('.lucide'), face, ink, pageBg, look: document.documentElement.getAttribute('data-look') };
          });
          check(fab.mono && fab.vector && !fab.lucide, `${tag}: launcher is the SVG monogram, not a chat bubble`);
          check(fab.label === '369NUMIS — Ask anything', `${tag}: launcher label "${fab.label}"`);
          check(fab.w >= 44 && fab.h >= 44 && Math.abs(fab.w - fab.h) < 1, `${tag}: launcher is a round ≥ 44 px coin (${fab.w}×${fab.h})`);
          const dark = look !== 'pearl';
          const navy = (c) => /rgb\(20, 36, 58\)/.test(c);
          check(dark ? !navy(fab.face) : navy(fab.face), `${tag}: ${dark ? 'gold' : 'navy'} coin on this look (${fab.face}, look ${fab.look})`);
          check(ratio(fab.face, fab.ink) >= 3, `${tag}: figures contrast with the coin ${ratio(fab.face, fab.ink).toFixed(2)}`);
          if (w === 360 && OUT) await pg.screenshot({ path: `${OUT}/assistant-launcher-${app ? 'app' : 'web'}-${look}.png` });

          // open: header lockup, then one assistant reply with the avatar
          await pg.click('.shop-chat-btn');
          await pg.waitForSelector('.shop-chat');
          const head = await pg.$eval('.shop-chat-head', (h) => ({ mono: !!h.querySelector('svg.mono-head'), words: h.querySelectorAll('svg.mono-head text').length, name: (h.querySelector('.chat-word') || {}).textContent, label: document.querySelector('.shop-chat').getAttribute('aria-label') }));
          check(head.mono && head.words === 2 && /369\s*NUMIS/.test(head.name || ''), `${tag}: header has the monogram and 369 NUMIS (${JSON.stringify(head)})`);
          check(head.label === '369NUMIS — Ask anything', `${tag}: chat window label`);
          await pg.click('.shop-chat .btn.block');
          await pg.waitForSelector('.shop-chat-form input');
          await pg.fill('.shop-chat-form input', 'What is the delivery charge?');
          await pg.click('.shop-chat-form .btn');
          await pg.waitForSelector('.chat-row.customer .chat-msg', { timeout: 8000 });
          await pg.waitForFunction(() => { const r = [...document.querySelectorAll('.chat-row')]; const c = r.findIndex((x) => x.classList.contains('customer')); return c >= 0 && r.slice(c + 1).some((x) => x.classList.contains('bot')); }, null, { timeout: 8000 });
          const rows = await pg.$$eval('.chat-row', (l) => l.map((r) => ({ who: r.className.replace('chat-row ', ''), ava: !!r.querySelector('svg.mono-ava'), alt: (r.querySelector('svg.mono-ava') || { getAttribute: () => '' }).getAttribute('aria-label'), size: r.querySelector('svg.mono-ava') ? r.querySelector('svg.mono-ava').getBoundingClientRect().width : 0 })));
          const bots = rows.filter((r) => r.who === 'bot'); const mine = rows.filter((r) => r.who === 'customer');
          check(bots.length >= 1 && bots.every((r) => r.ava && r.size >= 24 && r.alt === '369numis'), `${tag}: every assistant reply has the monogram avatar ${JSON.stringify(rows)}`);
          check(mine.length >= 1 && mine.every((r) => !r.ava), `${tag}: the shopper's own messages have no avatar`);
          if (OUT && w !== 768) await pg.screenshot({ path: `${OUT}/assistant-chat-${app ? 'app' : 'web'}-${look}-${w}.png` });
          const cls = await pg.evaluate(() => window.__cls);
          check(cls < 0.1, `${tag}: layout shift ${cls.toFixed(3)}`);
          check(!errs.length, `${tag}: page errors ${errs.join('; ')}`);
          await ctx.close();
        }
      }
    }
    // reduced motion: still the same coin, no press animation
    {
      const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, reducedMotion: 'reduce' });
      const pg = await ctx.newPage(); await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
      check(!!(await pg.$('.shop-chat-btn svg.mono')), 'reduced motion: the coin launcher is there');
      await ctx.close();
    }
  } catch (e) { fails.push('crash: ' + (e && e.stack || e)); }
  await browser.close(); await srv.stop();
  if (fails.length) { console.log('FAIL assistant:\n - ' + fails.join('\n - ')); process.exit(1); }
  console.log('PASS assistant: monogram launcher / header / reply avatars, light + dark coin, contrast, labels, web + app × 3 looks × 360/768/1366, no layout shift');
})();
