'use strict';
/* One brand wordmark and one type system, in a real browser:
   - "369 NUMIS" is drawn by the one shared component (.bwm) in the store header, footer, login, admin sidebar,
     customer account, chat header, help guide, app page, 404 page and the app menu;
   - in every one of those places it has the same style: Cormorant Garamond 700, the figures and the capital word,
     the word at half the figures' size, letter-spacing .26em, two colours; only the size changes;
   - no old lowercase "369numis" footer name is left;
   - every text element on those pages uses only the shared font families (Inter / Cormorant Garamond /
     Noto Sans Devanagari / monospace for code);
   - the two fonts needed first are preloaded, and the font swap moves nothing (CLS < 0.1 with a slow font);
   - 360 / 768 / 1366 px × Pearl / Green / Black × web and app.
   Run:  DB_PASSWORD=... SHOTS=/dir node test/e2e/wordmark.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || '';
const LOOKS = ['pearl', 'green', 'black'];
const WIDTHS = [360, 768, 1366];

// the computed style of every visible wordmark on the page
const READ = () => [...document.querySelectorAll('.bwm')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().width > 0).map((e) => {
  const n = e.querySelector('.bwm-num'); const w = e.querySelector('.bwm-word');
  const cn = getComputedStyle(n); const cw = getComputedStyle(w);
  const r = e.getBoundingClientRect();
  return {
    at: (e.parentElement.className || e.parentElement.tagName).toString().slice(0, 24),
    text: n.textContent + ' ' + w.textContent, label: e.getAttribute('aria-label'),
    famN: cn.fontFamily.split(',')[0].replace(/"/g, ''), famW: cw.fontFamily.split(',')[0].replace(/"/g, ''),
    wtN: cn.fontWeight, wtW: cw.fontWeight, styleW: cw.fontStyle,
    ratio: +(parseFloat(cw.fontSize) / parseFloat(cn.fontSize)).toFixed(2),
    ls: +(parseFloat(cw.letterSpacing) / parseFloat(cw.fontSize)).toFixed(2),
    twoTone: cn.backgroundImage !== 'none' || cn.webkitTextFillColor !== cw.webkitTextFillColor,
    // cut off = an ancestor that hides overflow ends before the wordmark does, or an ellipsis
    clip: cw.textOverflow === 'ellipsis' || (() => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a); if (/hidden|clip/.test(o.overflowX)) { const ar = a.getBoundingClientRect(); return r.left < ar.left - 1 || r.right > ar.right + 1; } } return false; })(),
    size: parseFloat(cn.fontSize),
    upper: w.textContent === w.textContent.toUpperCase()
  };
});
// every text element's first font family
const FONTS = () => {
  const ok = /^(Inter|Cormorant Garamond|Noto Sans Devanagari|ui-monospace)$/;
  const bad = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'text') continue;
    if (!['#text'].some(() => [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()))) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const f = getComputedStyle(el).fontFamily.split(',')[0].trim().replace(/["']/g, '');
    if (!ok.test(f)) bad.add(`${f} <${el.tagName.toLowerCase()}.${String(el.className || '').slice(0, 24)}>`);
  }
  return [...bad].slice(0, 6);
};

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  let seen = 0;
  const check = (ok, msg) => { if (!ok) fails.push(msg); };
  const owner = new Client2(srv.base);
  await register(srv, owner, 'wm@example.com', 'Sita Ram', '369numis');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true, whatsapp: '919876543210' });
  await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 12, defaultMode: 'light' });
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'glass', homeShop: 'sita-coins', homeLayout: 'tiles', byline: 'By Deepak Sharma' });
  for (let k = 0; k < 4; k++) await owner.post('/api/items', { name: '10 Rupees 19' + (50 + k), salePrice: 300 + k * 100, openingStock: 1, inShop: true });
  const buyer = new Client2(srv.base);
  await buyer.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan Lal', phone: '9876500000' });
  const sid = (c) => c.cookie.split('=')[1];

  const open = async (url, { w, look, who = null, app = false, slowFont = false }) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: 860 }, isMobile: w < 700, hasTouch: w < 700 });
    if (who) await ctx.addCookies([{ name: 'sh_session', value: sid(who), url: srv.base }]);
    await ctx.addInitScript(([lk, a]) => {
      try { localStorage.setItem('sh_look', lk); localStorage.setItem('sh_fest_seen', 'all'); localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch (e) { /* */ }
      window.SH_E2E_NO_NUDGE = true;
      if (a) window.SHNative = { isApp: true, postMessage() {} };
      window.__cls = 0;
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) { /* */ }
    }, [look, app]);
    if (slowFont) await ctx.route(/\.woff2$/, async (r) => { await new Promise((res) => setTimeout(res, 1200)); await r.continue(); });
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto(srv.base + url, { waitUntil: 'networkidle' });
    await pg.evaluate(() => document.fonts.ready);
    await pg.waitForTimeout(250);
    return { ctx, pg, errs };
  };
  const verify = (tag, list, want) => {
    check(list.length >= want, `${tag}: ${want} wordmark(s) expected, found ${list.length}`);
    for (const m of list) {
      seen++;
      const t = `${tag} [${m.at}]`;
      check(/^369 NUMIS$/.test(m.text) && m.upper, `${t}: reads "369 NUMIS" (${m.text})`);
      check(m.label === '369numis', `${t}: screen readers hear the name (${m.label})`);
      check(m.famN === 'Cormorant Garamond' && m.famW === 'Cormorant Garamond', `${t}: Cormorant Garamond (${m.famN}/${m.famW})`);
      check(m.wtN === '700' && m.wtW === '700' && m.styleW === 'normal', `${t}: weight 700, upright (${m.wtN}/${m.wtW}/${m.styleW})`);
      check(m.ratio === 0.5, `${t}: word at half the figures' size (${m.ratio})`);
      check(m.ls === 0.26, `${t}: letter-spacing .26em (${m.ls})`);
      check(m.twoTone, `${t}: two colours`);
      check(!m.clip, `${t}: not cut off`);
    }
  };

  // 1. store home: header + footer, every width and look, web and app; fonts used; preload; slow-font layout shift
  for (const look of LOOKS) for (const w of WIDTHS) for (const app of [false, true]) {
    const tag = `${app ? 'app' : 'web'} ${look} ${w}`;
    const { ctx, pg, errs } = await open('/', { w, look, app, slowFont: look === 'pearl' && !app });
    const head = await pg.evaluate(READ);
    verify(`${tag} header`, head.filter((m) => /brand-lock|store-brand/.test(m.at)), 1);
    if (!app) {
      await pg.evaluate(() => document.querySelector('.site-foot').scrollIntoView());
      await pg.waitForTimeout(250);
      const foot = (await pg.evaluate(READ)).filter((m) => /sf-name/.test(m.at));
      verify(`${tag} footer`, foot, 1);
      const old = await pg.evaluate(() => [...document.querySelectorAll('.site-foot *')].some((e) => e.childNodes.length === 1 && e.textContent.trim() === '369numis'));
      check(!old, `${tag}: the old lowercase "369numis" footer name is gone`);
      if (OUT && w === 1366) await (await pg.$('.sf-brand')).screenshot({ path: `${OUT}/wordmark-footer-${look}.png` });
    }
    const bad = await pg.evaluate(FONTS);
    check(!bad.length, `${tag}: only the shared fonts (${bad.join(', ')})`);
    const cls = await pg.evaluate(() => window.__cls);
    check(cls < 0.1, `${tag}: layout shift ${cls.toFixed(3)}${look === 'pearl' && !app ? ' (fonts slowed by 1.2 s)' : ''}`);
    if (look === 'pearl' && w === 360 && !app) {
      const pre = await pg.evaluate(() => [...document.querySelectorAll('link[rel=preload][as=font]')].map((l) => l.getAttribute('href')));
      check(pre.some((h) => /inter-latin-400/.test(h)) && pre.some((h) => /cormorant-garamond-latin-700/.test(h)), `the two first fonts are preloaded (${pre.join(', ')})`);
      const disp = await pg.evaluate(() => { const out = new Set(); for (const s of document.styleSheets) { try { for (const r of s.cssRules) if (r.type === 5 && /Inter|Cormorant|Noto Sans Devanagari/.test(r.style.fontFamily)) out.add(r.style.fontDisplay || 'auto'); } catch (e) { /* */ } } return [...out]; });
      check(disp.length && disp.every((d) => d === 'swap'), `fonts use font-display: swap (${disp.join(', ')})`);
    }
    if (OUT && !app) await pg.screenshot({ path: `${OUT}/wordmark-header-${look}-${w}.png`, clip: { x: 0, y: 0, width: w, height: 120 } });
    check(!errs.length, `${tag}: page errors ${errs.join(' | ')}`);
    await ctx.close();
  }

  // 2. the other places, in all three looks at a phone and a computer width
  const PLACES = [
    { name: 'login', url: '/login', at: /ax-brand/ },
    { name: 'admin sidebar', url: '/dashboard', who: owner, at: /^$|brand|B$/, w: [1366] },
    { name: 'customer account', url: '/account', who: buyer, at: /brand-lock/ },
    { name: 'help guide', url: '/guide', who: owner, at: /guide-head|^$|DIV/ },
    { name: 'app download page', url: '/app', at: /H1|^$/ },
    { name: '404 page', url: '/no-such-page-here', at: /shop-name/ },
    { name: 'app menu', url: '/menu', app: true, at: /menu-copy/ }
  ];
  for (const p of PLACES) for (const look of LOOKS) for (const w of (p.w || [360, 1366])) {
    const tag = `${p.name} ${look} ${w}`;
    const { ctx, pg, errs } = await open(p.url, { w, look, who: p.who, app: p.app });
    const list = (await pg.evaluate(READ)).filter((m) => !/brand-lock|store-brand|sf-name/.test(m.at) || p.name === 'customer account');
    verify(tag, list, 1);
    const bad = await pg.evaluate(FONTS);
    check(!bad.length, `${tag}: only the shared fonts (${bad.join(', ')})`);
    if (OUT && look !== 'green') await pg.screenshot({ path: `${OUT}/wordmark-${p.name.replace(/ /g, '-')}-${look}-${w}.png`, clip: { x: 0, y: 0, width: w, height: Math.min(560, 860) } });
    check(!errs.length, `${tag}: page errors ${errs.join(' | ')}`);
    await ctx.close();
  }

  // 3. the chat header
  for (const look of LOOKS) for (const app of [false, true]) {
    const tag = `chat ${app ? 'app' : 'web'} ${look}`;
    const { ctx, pg } = await open('/', { w: 412, look, app });
    await pg.click('.shop-chat-btn');
    await pg.waitForSelector('.shop-chat');
    await pg.waitForTimeout(300);
    verify(tag, (await pg.evaluate(READ)).filter((m) => /shop-chat-id/.test(m.at)), 1);
    await ctx.close();
  }

  // 4. same shape in every place: sizes may differ, nothing else
  await browser.close();
  await srv.stop();
  console.log(`checked ${seen} wordmarks`);
  if (fails.length) { console.log('FAIL\n- ' + [...new Set(fails)].slice(0, 40).join('\n- ')); process.exit(1); }
  console.log('PASS wordmark');
})().catch((e) => { console.error(e); process.exit(1); });
