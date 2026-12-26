'use strict';
/* WebMCP: a browser with navigator.modelContext gets 4 read-only tools (search_products, get_product,
   list_collections, get_policies) that answer like an anonymous visitor – no cookies sent, even when signed in;
   a normal browser never downloads the tool code and the page works as before.
   Run: DB_PASSWORD=... node test/e2e/webmcp.js */
const path = require('path');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');

(async () => {
  const srv = await startServer();
  const browser = await chromium.launch();
  const fails = [];
  const owner = new Client2(srv.base);
  await register(srv, owner, 'mcp@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  await owner.put('/api/admin/site', { storefront: true });
  const it = (await owner.post('/api/items', { name: '1 Rupee 1940 silver', salePrice: 850, costPrice: 300, inShop: true, openingStock: 1, grade: 'XF', description: 'Sharp silver rupee.' })).data;
  await owner.post('/api/items', { name: '100 Yen 1953', salePrice: 90, inShop: true, openingStock: 1 });

  // 1. a normal browser: no tool code downloaded, no tool calls, page as usual
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const urls = []; page.on('request', (r) => urls.push(r.url()));
    await page.goto(srv.base + '/', { waitUntil: 'networkidle' });
    if (urls.some((u) => /webmcp-|\/api\/tools\//.test(u))) fails.push('normal browser downloaded the agent tools');
    await page.locator('#root :text("Explore collection") >> visible=true').first().waitFor({ timeout: 15000 }).catch(() => fails.push('home page did not show products'));
    await ctx.close();
  }

  // 2. a browser with an agent: tools registered and they work, without cookies
  {
    const ctx = await browser.newContext();
    await ctx.addCookies([{ name: 'probe', value: 'signed-in-user', url: srv.base }]);
    await ctx.addInitScript(() => {
      window.__tools = {};
      navigator.modelContext = { registerTool: (t) => { window.__tools[t.name] = t; } };
    });
    const page = await ctx.newPage();
    const toolReqs = [];
    page.on('request', (r) => { if (r.headers()['x-agent-tool']) toolReqs.push(r); });
    await page.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Object.keys(window.__tools).length === 4, null, { timeout: 15000 }).catch(() => {});
    const names = await page.evaluate(() => Object.keys(window.__tools).sort());
    if (names.join() !== 'get_policies,get_product,list_collections,search_products') fails.push('tools: ' + names.join());
    const run = (name, input) => page.evaluate(async ([n, i]) => {
      const t = window.__tools[n]; if (t.annotations && t.annotations.readOnlyHint !== true) return { err: 'not read-only' };
      try { const r = await t.execute(i); return JSON.parse(r.content[0].text); } catch (e) { return { err: e.message }; }
    }, [name, input]);
    const s = await run('search_products', { query: 'rupee', in_stock: true });
    if (s.total !== 1 || s.results[0].price !== 850 || s.results[0].available !== 'in_stock') fails.push('search: ' + JSON.stringify(s).slice(0, 200));
    if (JSON.stringify(s).includes('300')) fails.push('search showed the cost price');
    const p = await run('get_product', { url: s.results[0].url });
    if (p.id !== it.id || p.description !== 'Sharp silver rupee.' || p.grade !== 'XF' || !p.photos) fails.push('get_product: ' + JSON.stringify(p).slice(0, 200));
    if (/upi|email|phone|whatsapp|address/i.test(Object.keys(p).join(' '))) fails.push('get_product shows seller contact fields');
    const bad = await run('get_product', { shop: '../admin', id: 1 });
    if (!bad.err) fails.push('get_product accepted a bad shop name');
    const c = await run('list_collections', {});
    if (!Array.isArray(c.collections) || !c.categories) fails.push('collections: ' + JSON.stringify(c).slice(0, 120));
    const pol = await run('get_policies', { topic: 'terms' });
    if (!pol.text || pol.text.length < 200 || !/Returns/i.test(pol.text)) fails.push('policies: ' + JSON.stringify(pol).slice(0, 120));
    if (toolReqs.length < 4) fails.push('tool calls not marked: ' + toolReqs.length);
    for (const r of toolReqs) if ((await r.allHeaders()).cookie) fails.push('cookie sent with ' + r.url());
    await ctx.close();
  }

  // 3. an older draft of the API (provideContext only) works too
  {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => { navigator.modelContext = { provideContext: (c) => { window.__given = c.tools.map((t) => t.name); } }; });
    const page = await ctx.newPage();
    await page.goto(srv.base + '/', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__given, null, { timeout: 15000 }).catch(() => {});
    if ((await page.evaluate(() => (window.__given || []).length)) !== 4) fails.push('provideContext not used');
    await ctx.close();
  }

  await browser.close(); await srv.stop();
  if (fails.length) { console.error('FAIL webmcp:\n - ' + fails.join('\n - ')); process.exit(1); }
  console.log('PASS webmcp: 4 read-only tools, anonymous (no cookies), not downloaded without WebMCP, both API drafts');
})().catch((e) => { console.error(e); process.exit(1); });
