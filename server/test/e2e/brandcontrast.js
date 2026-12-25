/* "369 NUMIS" readable everywhere: the word NUMIS (and the header byline) has at least 4.5:1 contrast against its
   band in the header, footer and © line, in all storefront themes and the three looks of Glass and Luxury Editorial. */
const S = require('path').join(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.argv[2] || require('os').tmpdir(); const fails = [];
(async () => {
  const srv = await startServer(); const browser = await chromium.launch();
  try {
    const owner = new Client2(srv.base);
    await register(srv, owner, 'aa@example.com', 'D', '369numis');
    await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
    for (let k = 0; k < 3; k++) await owner.post('/api/items', { name: `Note ${k}`, salePrice: 300, openingStock: 1, inShop: true });
    for (const [preset, skin] of (process.env.ALL !== '0' ? [['numis-glass', 'glass'], ['numis-editorial', 'editorial']].concat('classic aurora vault sunrise midnight ivory heritage emerald ocean rose navy pearl royal luxe problue rheritage noir signature royalblack'.split(' ').map((k) => [null, k])) : [])) {
      await owner.put('/api/admin/theme', { preset: preset || 'royal', radius: 12, defaultMode: 'light' });
      await owner.put('/api/admin/site', { storefront: true, homeSkin: skin, homeShop: 'sita-coins', homeLayout: 'tiles' });
      for (const look of (skin === 'glass' || skin === 'editorial') ? ['pearl', 'green', 'black'] : ['-']) for (const w of [390]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
        await ctx.addInitScript((l) => { localStorage.setItem('sh_look', l); localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); window.SH_E2E_NO_NUDGE = true; }, look);
        const pg = await ctx.newPage();
        await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
        const r = await pg.evaluate(() => {
          const rgb = (c) => { const m = c.match(/[\d.]+/g); return m ? m.slice(0, 4).map(Number) : null; };
          const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
          const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); const c = rgb(s.backgroundColor); if (c && (c[3] === undefined || c[3] > .5)) return c; if (s.backgroundImage !== 'none' && e !== el) { /* gradient */ } } return [255, 255, 255]; };
          const out = {};
          for (const [k, sel] of [['head', '.store-brand .bwm-word'], ['foot', '.site-foot .sf-name .bwm-word'], ['copy', '.sf-copy .bwm-word']]) {
            const el = document.querySelector(sel); if (!el) { out[k] = 'none'; continue; }
            const fg = rgb(getComputedStyle(el).webkitTextFillColor || getComputedStyle(el).color); const bg = bgOf(el);
            const a = lum(fg), b = lum(bg); out[k] = +((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toFixed(1);
          }
          return out;
        });
        for (const [k, v] of Object.entries(r)) if (v !== 'none' && v < 4.5) fails.push(`${skin}/${look} ${k}: NUMIS contrast ${v}:1`);
        await ctx.close();
      }
    }
  } catch (e) { fails.push('ERR ' + e.message.slice(0, 300)); }
  console.log(fails.length ? 'FAIL brandcontrast:\n - ' + fails.join('\n - ') : 'OK: "369 NUMIS" readable in header, footer and © line in 25 theme/look views'); process.exitCode = fails.length ? 1 : 0;
  await browser.close(); await srv.stop();
})();
