'use strict';
/* Home page and footer, one entry per action: social icons (top strip on computers, footer on phones), no theme /
   language switch in the footer, one "Sell with us", one "Explore collection", one search box and one Login per
   screen, and the "Ask me 👋" bubble by the chat launcher (stays until used or closed, then remembered).
   Widths 360, 412, 768, 1366 × Pearl White, Royal Green, Luxury Black.  Run: DB_PASSWORD=... SHOTS=/dir node test/e2e/dedup.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();
const WIDTHS = [360, 412, 768, 1366];
const LOOKS = ['pearl', 'green', 'black'];

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const owner = new Client2(srv.base);
  await register(srv, owner, 'dd@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass' });
  for (const [n, p] of [['1 Rupee 1940', 120], ['5 Rupees 1938', 450], ['100 Yen 1953', 90], ['10 Rupees 786786', 2100]]) {
    await owner.post('/api/items', { name: n, salePrice: p, costPrice: 1, inShop: true, openingStock: 1 });
  }
  const pub = await (await fetch(srv.base + '/api/settings/public')).json();
  const f = pub.data.footer || {};
  if (f.facebook !== 'https://www.facebook.com/369numis/' || f.instagram !== 'https://www.instagram.com/369numis/' || f.youtube !== 'https://www.youtube.com/@369numis') fails.push('official social links not the defaults: ' + JSON.stringify(f));

  for (const look of LOOKS) {
    for (const w of WIDTHS) {
      const tag = `${look}-${w}`;
      const ctx = await browser.newContext({ viewport: { width: w, height: 860 }, isMobile: w < 800, hasTouch: w < 800 });
      await ctx.addInitScript((l) => { try { localStorage.setItem('sh_look', l); } catch (e) { /* */ } }, look);
      const pg = await ctx.newPage();
      const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
      await pg.waitForSelector('.store-top');
      // visible = rendered and on screen; also count what screen readers would find (anything not display:none / hidden)
      const vis = (sel) => pg.$$eval(sel, (els) => els.filter((e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; }).length);
      const inTree = (sel) => pg.$$eval(sel, (els) => els.filter((e) => e.closest('[hidden],[aria-hidden="true"]') === null && getComputedStyle(e).display !== 'none').length);

      // 1. social links
      const topSocial = await vis('.store-util .sf-social a');
      const footSocial = await inTree('.site-foot .sf-social a');
      if (w >= 860) { if (topSocial !== 3) fails.push(`${tag}: ${topSocial} social icons in the top strip (want 3)`); if (footSocial) fails.push(`${tag}: social icons also in the footer`); }
      else { if (topSocial) fails.push(`${tag}: social icons in the top strip on a phone`); if (footSocial !== 3) fails.push(`${tag}: ${footSocial} social icons in the footer (want 3)`); }
      const bad = await pg.$$eval('.sf-social a', (as) => as.filter((a) => a.target !== '_blank' || !/noopener/.test(a.rel) || !/noreferrer/.test(a.rel) || !a.getAttribute('aria-label')).length);
      if (bad) fails.push(`${tag}: ${bad} social links without new tab / noopener noreferrer / label`);

      // 2. footer: no theme / language switch
      if (await pg.locator('.site-foot .look-pick, .site-foot .lang-seg, .site-foot .lang-pick, .site-foot .sf-switches').count()) fails.push(`${tag}: theme or language switch still in the footer`);
      // theme + language still reachable from the top of the page
      if (w >= 768) { if (!(await vis('.store-util .lang-pick')) || !(await vis('.store-util .look-pick'))) fails.push(`${tag}: language / theme not in the top strip`); }
      else {
        const b = pg.locator('.disp-btn');
        if (!(await b.count())) fails.push(`${tag}: no language / theme button on the phone`);
        else {
          await b.click();
          if (!(await vis('.disp-pop .lang-seg')) || !(await vis('.disp-pop .look-pick'))) fails.push(`${tag}: language / theme menu empty`);
          if (w === 412) await pg.screenshot({ path: path.join(OUT, `dedup-${tag}-display-menu.png`) });
          await pg.keyboard.press('Escape');
          if (await pg.locator('.disp-pop').count()) fails.push(`${tag}: Esc does not close the language / theme menu`);
        }
      }

      // 3. one entry each
      const sell = await inTree('a[href="/partner"]');
      if (sell !== 1) fails.push(`${tag}: ${sell} "Sell with us" links (want 1)`);
      const sellTxt = await pg.$$eval('a[href="/partner"]', (as) => as.filter((a) => getComputedStyle(a).display !== 'none').map((a) => (a.getAttribute('aria-label') || a.textContent).trim()));
      if (sellTxt.some((x) => !/Sell with us/.test(x))) fails.push(`${tag}: seller entry labelled ${JSON.stringify(sellTxt)}`);
      const explore = await inTree('a[href="/?view=all"]');
      if (explore !== 1) fails.push(`${tag}: ${explore} "Explore collection" links (want 1)`);
      const search = await pg.locator('input[type="search"]').count();
      if (search !== 1) fails.push(`${tag}: ${search} search boxes in the page (want 1)`);
      const login = await inTree('a[href="/login"]');
      if (login !== 1) fails.push(`${tag}: ${login} Login links (want 1)`);
      // no other address twice in the same screen (header + bottom menu + hero + tiles; the footer is checked against them)
      const dup = await pg.$$eval('a[href^="/"]', (as) => {
        const seen = {};
        for (const a of as) { if (getComputedStyle(a).display === 'none' || a.closest('[aria-hidden="true"]')) continue; if (a.closest('.tile, .p-card, .rb-coll-card, .sf-legal-links, .chat-card')) continue; const h = a.getAttribute('href'); seen[h] = (seen[h] || 0) + 1; }
        return Object.entries(seen).filter(([, n]) => n > 1).map(([h, n]) => `${h}×${n}`);
      });
      if (dup.length) fails.push(`${tag}: same address more than once: ${dup.join(', ')}`);

      // 4. "Ask me" bubble: after a short delay, by the launcher, not over the bottom menu
      await pg.waitForSelector('.ask-nudge', { timeout: 6000 }).catch(() => fails.push(`${tag}: no "Ask me" bubble`));
      if (await pg.locator('.ask-nudge').count()) {
        await pg.waitForTimeout(700);
        const geo = await pg.evaluate(() => {
          const b = document.querySelector('.ask-nudge').getBoundingClientRect();
          const l = document.querySelector('.shop-chat-btn').getBoundingClientRect();
          const nav = document.querySelector('.ed-bnav'); const n = nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect() : null;
          return { b: [b.left, b.top, b.right, b.bottom], l: [l.left, l.top, l.right, l.bottom], n: n ? [n.top] : null, vw: innerWidth };
        });
        const [bl, bt, br, bb] = geo.b; const [ll, lt, , lb] = geo.l;
        if (br > ll + 2) fails.push(`${tag}: bubble overlaps the launcher`);
        if (bl < 0) fails.push(`${tag}: bubble off screen`);
        if (bb < lt - 4 || bt > lb + 4) fails.push(`${tag}: bubble not beside the launcher`);
        if (geo.n && bb > geo.n[0]) fails.push(`${tag}: bubble over the bottom menu`);
        const x = pg.locator('.ask-x'); const xb = await x.boundingBox();
        if (!xb || xb.width < 44 || xb.height < 44) fails.push(`${tag}: close button smaller than 44 px`);
        if (w === 360 || w === 1366) await pg.screenshot({ path: path.join(OUT, `dedup-${tag}-home.png`) });
        // still there a while later (no auto-hide)
        await pg.waitForTimeout(3000);
        if (!(await pg.locator('.ask-nudge').count())) fails.push(`${tag}: bubble hid by itself`);
        // first look: close with ✕ → gone and stays gone after reload; other looks: open the chat from it → remembered too
        if (look === 'pearl') await x.click(); else await pg.locator('.ask-go').click();
        await pg.waitForTimeout(300);
        if (await pg.locator('.ask-nudge').count()) fails.push(`${tag}: bubble still there after use`);
        if (look !== 'pearl' && !(await pg.locator('.shop-chat').count())) fails.push(`${tag}: "Ask me" did not open the chat`);
        await pg.reload({ waitUntil: 'networkidle' });
        await pg.waitForTimeout(3500);
        if (await pg.locator('.ask-nudge').count()) fails.push(`${tag}: bubble came back after reload`);
      }
      // the footer is shorter than before (was ~ 560 px on phones, ~ 330 px on computers with the switches)
      const fh = await pg.evaluate(() => { const f = document.querySelector('.site-foot'); return f ? Math.round(f.getBoundingClientRect().height) : 0; });
      if (w === 1366 && look === 'pearl') await pg.locator('.site-foot').screenshot({ path: path.join(OUT, `dedup-${tag}-footer.png`) });
      if (w === 360 && look === 'pearl') await pg.locator('.site-foot').screenshot({ path: path.join(OUT, `dedup-${tag}-footer.png`) });
      console.log(`${tag}: footer ${fh}px`);
      if (errs.length) fails.push(`${tag}: page errors ${errs.join(' | ')}`);
      await ctx.close();
    }
  }
  // reduced motion: the bubble has no animation
  {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, reducedMotion: 'reduce', isMobile: true, hasTouch: true });
    const pg = await ctx.newPage();
    await pg.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await pg.waitForSelector('.ask-nudge', { timeout: 6000 }).catch(() => fails.push('reduced motion: no bubble'));
    const anim = await pg.evaluate(() => getComputedStyle(document.querySelector('.ask-nudge')).animationName);
    if (anim !== 'none') fails.push('reduced motion: bubble still animates (' + anim + ')');
    // Hindi
    await pg.evaluate(() => { localStorage.setItem('sh_lang', 'hi'); localStorage.removeItem('sh_ask_nudge'); sessionStorage.clear(); });
    await pg.reload({ waitUntil: 'networkidle' });
    await pg.waitForSelector('.ask-nudge', { timeout: 6000 }).catch(() => {});
    const txt = await pg.locator('.ask-nudge').innerText().catch(() => '');
    if (!/पूछिए/.test(txt)) fails.push('Hindi bubble text: ' + txt);
    await pg.screenshot({ path: path.join(OUT, 'dedup-hindi-412.png') });
    // Esc dismisses it
    await pg.keyboard.press('Escape');
    if (await pg.locator('.ask-nudge').count()) fails.push('Esc does not dismiss the bubble');
    await ctx.close();
  }
  await browser.close(); await srv.stop();
  console.log(fails.length ? 'FAIL\n' + fails.join('\n') : 'dedup e2e ok');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
