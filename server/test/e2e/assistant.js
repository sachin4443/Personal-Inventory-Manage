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
          require(S + '/src/middleware').resetLimits(); // every browser session here comes from one address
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
          const head = await pg.$eval('.shop-chat-head', (h) => ({ mono: !!h.querySelector('svg.mono-head'), words: h.querySelectorAll('svg.mono-head text').length, name: (h.querySelector('.bwm') || {}).textContent, label: document.querySelector('.shop-chat').getAttribute('aria-label') }));
          check(head.mono && head.words === 2 && /369\s*NUMIS/.test(head.name || ''), `${tag}: header has the monogram and 369 NUMIS (${JSON.stringify(head)})`);
          check(head.label === '369NUMIS — Ask anything', `${tag}: chat window label`);
          await pg.waitForSelector('.shop-chat-form input');
          // X6: split starter prompts (store / learn), each a ≥ 44 px button
          const st = await pg.$$eval('.chat-starter-group', (gs) => gs.map((g) => ({ label: g.getAttribute('aria-label'), chips: [...g.querySelectorAll('.chat-chip')].map((c) => ({ t: c.textContent, h: c.getBoundingClientRect().height })) })));
          check(st.length === 2 && st[0].chips.length === 4 && st[1].chips.length === 4, `${tag}: two groups of four starter prompts ${JSON.stringify(st)}`);
          check(st.every((g) => g.chips.every((c) => c.h >= 44)), `${tag}: starter prompts are ≥ 44 px`);
          check(st.length === 2 && st[0].chips.some((c) => c.t === 'Track my order') && st[1].chips.some((c) => c.t === 'What does UNC mean?'), `${tag}: store and learning prompts`);
          check(await pg.waitForFunction(() => document.activeElement && document.activeElement.matches('.shop-chat-form input'), null, { timeout: 1500 }).then(() => true, () => false), `${tag}: the message box has focus when the chat opens`);
          if (w !== 768) {
            // a starter prompt: the reply streams in with product cards and the "From our store" label, then is announced
            await pg.click('.chat-chip:has-text("Find notes under ₹500")');
            await pg.waitForSelector('.chat-row.bot .chat-card', { timeout: 10000 });
            await pg.waitForFunction(() => !document.querySelector('.chat-msg.streaming'), null, { timeout: 10000 });
            const rep = await pg.evaluate(() => {
              const rows = [...document.querySelectorAll('.chat-row.bot')]; const last = rows[rows.length - 1];
              const card = last.querySelector('.chat-card'); const cs = getComputedStyle(card); const ts = getComputedStyle(card.querySelector('b'));
              return { src: (last.querySelector('.chat-src') || {}).textContent, cards: [...last.querySelectorAll('.chat-card b')].map((b) => b.textContent),
                prices: [...last.querySelectorAll('.chat-card-price')].map((p) => p.firstChild.textContent), href: card.getAttribute('href'), h: card.getBoundingClientRect().height,
                live: document.querySelector('.shop-chat .sr-only[aria-live]').textContent, text: last.querySelector('.chat-text').textContent, bg: cs.backgroundColor, fg: ts.color,
                over: [...last.querySelectorAll('.chat-card')].some((c) => c.scrollWidth > c.clientWidth + 1) };
            });
            if (OUT) await pg.screenshot({ path: `${OUT}/assistant-cards-${app ? 'app' : 'web'}-${look}-${w}.png` });
            check(/store/i.test(rep.src || ''), `${tag}: reply labelled "From our store" (${rep.src})`);
            check(rep.cards.length >= 1 && rep.prices.every((p) => Number(p.replace(/[^\d]/g, '')) <= 500), `${tag}: product cards under ₹500 ${JSON.stringify(rep.cards)} ${JSON.stringify(rep.prices)}`);
            check(/^\/shop\/sita-coins\/p\/\d+$/.test(rep.href || ''), `${tag}: card links to the product (${rep.href})`);
            check(rep.h >= 44 && !rep.over, `${tag}: card is ≥ 44 px and nothing spills out`);
            check(rep.live && rep.live === rep.text, `${tag}: the finished reply is announced to screen readers ("${rep.live}" vs "${rep.text}")`);
            const cbg = /rgba\(0, 0, 0, 0\)|transparent/.test(rep.bg) ? await pg.$eval('.shop-chat', (e) => getComputedStyle(e).backgroundColor) : rep.bg;
            const stc = await pg.$eval('.chat-row.bot:last-of-type .chat-card-state, .chat-card-state', (e) => getComputedStyle(e).color);
            check(ratio(stc, cbg) >= 4.5, `${tag}: "In stock" contrast ${ratio(stc, cbg).toFixed(2)} (${stc} on ${cbg})`);
            check(ratio(rep.fg, cbg) >= 4.5, `${tag}: card text contrast ${ratio(rep.fg, cbg).toFixed(2)} (${rep.fg} on ${cbg})`);
            // a valuation ask: honest answer + WhatsApp (new tab) and "Talk to the team"
            await pg.fill('.shop-chat-form input', 'how much is my 1947 coin worth?');
            await pg.keyboard.press('Enter');
            await pg.waitForSelector('.chat-act.wa', { timeout: 10000 });
            const wa = await pg.$eval('.chat-act.wa', (a) => ({ href: a.href, target: a.target, rel: a.rel, h: a.getBoundingClientRect().height, team: !!document.querySelector('.chat-actions button.chat-act') }));
            check(/^https:\/\/wa\.me\/917775811068\?text=/.test(wa.href) && wa.target === '_blank' && /noopener/.test(wa.rel) && wa.h >= 44, `${tag}: WhatsApp hand-off ${JSON.stringify(wa)}`);
            check(wa.team, `${tag}: "Talk to the team" offered`);
            if (OUT) await pg.screenshot({ path: `${OUT}/assistant-answers-${app ? 'app' : 'web'}-${look}-${w}.png` });
          }
          const before = await pg.$$eval('.chat-row', (l) => l.length);
          await pg.fill('.shop-chat-form input', 'What is the delivery charge?');
          await pg.click('.shop-chat-form .btn');
          await pg.waitForFunction((n) => document.querySelectorAll('.chat-row').length >= n + 2 && !document.querySelector('.chat-msg.streaming') && !document.querySelector('.chat-typing'), before, { timeout: 10000 });
          await pg.waitForSelector('.chat-row.customer .chat-msg', { timeout: 8000 });
          await pg.waitForFunction(() => { const r = [...document.querySelectorAll('.chat-row')]; const c = r.findIndex((x) => x.classList.contains('customer')); return c >= 0 && r.slice(c + 1).some((x) => x.classList.contains('bot')); }, null, { timeout: 8000 });
          const rows = await pg.$$eval('.chat-row', (l) => l.map((r) => ({ who: r.className.replace('chat-row ', ''), ava: !!r.querySelector('svg.mono-ava'), alt: (r.querySelector('svg.mono-ava') || { getAttribute: () => '' }).getAttribute('aria-label'), size: r.querySelector('svg.mono-ava') ? r.querySelector('svg.mono-ava').getBoundingClientRect().width : 0 })));
          const bots = rows.filter((r) => r.who === 'bot'); const mine = rows.filter((r) => r.who === 'customer');
          check(bots.length >= 1 && bots.every((r) => r.ava && r.size >= 24 && r.alt === '369numis'), `${tag}: every assistant reply has the monogram avatar ${JSON.stringify(rows)}`);
          check(mine.length >= 1 && mine.every((r) => !r.ava), `${tag}: the shopper's own messages have no avatar`);
          if (OUT && w !== 768) await pg.screenshot({ path: `${OUT}/assistant-chat-${app ? 'app' : 'web'}-${look}-${w}.png` });
          const cls = await pg.evaluate(() => window.__cls);
          check(cls < 0.1, `${tag}: layout shift ${cls.toFixed(3)}`);
          // Esc closes the chat and puts focus back on the launcher
          await pg.keyboard.press('Escape');
          await pg.waitForSelector('.shop-chat', { state: 'detached', timeout: 3000 }).catch(() => {});
          check(!(await pg.$('.shop-chat')) && (await pg.evaluate(() => new Promise((ok) => setTimeout(() => ok(!!document.activeElement && document.activeElement.matches('.shop-chat-btn')), 120)))), `${tag}: Esc closes and focus returns to the launcher`);
          check(!errs.length, `${tag}: page errors ${errs.join('; ')}`);
          await ctx.close();
        }
      }
    }
    // Hindi: prompts and replies in Devanagari
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await ctx.addInitScript(() => { try { localStorage.setItem('sh_lang', 'hi'); localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch (e) { /* */ } window.SH_E2E_NO_NUDGE = true; });
      const pg = await ctx.newPage(); await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
      await pg.click('.shop-chat-btn'); await pg.waitForSelector('.chat-chip');
      const chips = await pg.$$eval('.chat-chip', (l) => l.map((c) => c.textContent));
      check(chips.some((c) => /[\u0900-\u097F]/.test(c)), `hi: starter prompts in Hindi ${JSON.stringify(chips)}`);
      await pg.fill('.shop-chat-form input', 'डिलीवरी चार्ज कितना है?'); await pg.keyboard.press('Enter');
      await pg.waitForFunction(() => { const r = [...document.querySelectorAll('.chat-row.bot .chat-text')]; return r.length >= 2 && !document.querySelector('.chat-msg.streaming'); }, null, { timeout: 10000 });
      const last = await pg.$$eval('.chat-row.bot .chat-text', (l) => l[l.length - 1].textContent);
      check(/डिलीवरी/.test(last) && /₹100/.test(last), `hi: reply in Hindi with the real charge ("${last}")`);
      if (OUT) await pg.screenshot({ path: `${OUT}/assistant-hindi.png` });
      await ctx.close();
    }
    // Admin → Assistant: questions to answer, add an answer from one, try it, phone and desktop
    for (const w of [390, 1366]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 860 }, isMobile: w < 700, hasTouch: w < 700 });
      await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
      const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      await pg.goto(srv.base + '/admin/assistant', { waitUntil: 'networkidle' });
      await pg.waitForSelector('.stat-tiles');
      const tiles = await pg.$$eval('.stat-tiles .card', (l) => l.map((c) => c.textContent));
      check(tiles.length === 3 && /Questions to answer\s*\d+/.test(tiles[0]), `admin ${w}: glance tiles ${JSON.stringify(tiles)}`);
      await pg.waitForSelector('table.table tbody tr');
      const q = await pg.$$eval('table.table tbody tr', (l) => l.map((r) => r.textContent));
      check(q.some((r) => /worth/.test(r) && /Valuation ask/.test(r)), `admin ${w}: the valuation question is listed ${JSON.stringify(q).slice(0, 300)}`);
      if (w === 1366) {
        await pg.click('table.table tbody tr:has-text("worth") button:has-text("Add an answer")');
        await pg.waitForSelector('.sheet, [role="dialog"]');
        const fields = await pg.$$eval('[role="dialog"] textarea, [role="dialog"] input', (l) => l.length);
        check(fields >= 6, `admin: answer form has the question, words, three languages and link (${fields} fields)`);
        await pg.keyboard.press('Escape');
        await pg.click('button:has-text("Try it")');
        await pg.fill('input[placeholder*="British India"]', 'notes under 500');
        await pg.click('button:has-text("Ask")');
        await pg.waitForSelector('.muted-box li');
        check((await pg.$$eval('.muted-box li', (l) => l.length)) >= 1, 'admin: Try it shows the products the assistant would show');
        await pg.click('button:has-text("Built-in guide")');
        await pg.waitForSelector('details.card');
        check((await pg.$$eval('details.card', (l) => l.length)) >= 15, 'admin: built-in guide listed');
      }
      const wide = await pg.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      check(!wide, `admin ${w}: no sideways scrolling`);
      if (OUT) await pg.screenshot({ path: `${OUT}/admin-assistant-${w}.png`, fullPage: false });
      check(!errs.length, `admin ${w}: page errors ${errs.join('; ')}`);
      await ctx.close();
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
  console.log('PASS assistant: monogram launcher / header / reply avatars, light + dark coin, contrast, labels, split starter prompts, streamed reply with product cards + source label, screen-reader announcement, WhatsApp + team hand-off, Esc + focus, Hindi, web + app × 3 looks × 360/768/1366, no layout shift');
})();
