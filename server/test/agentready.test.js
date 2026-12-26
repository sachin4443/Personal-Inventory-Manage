/* Agent-friendly site: /llms.txt, structured data (Organization + sameAs, WebSite + SearchAction, Product + Breadcrumb),
   and the read-only /api/tools data behind the WebMCP tools: public data only, live prices, rate-limited, counted. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let item; let sold;
const tools = async (u, o) => (await (await fetch(srv.base + u, o)).json()).data;
const ld = (html) => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).flat();
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'agent@example.com', 'Ravi', 'Agent Coins');
  await owner.put('/api/business', { name: 'Agent Coins', shopSlug: 'agent-coins', shopEnabled: true, upiId: 'secret@upi', email: 'seller-private@example.com' });
  await owner.put('/api/admin/site', { storefront: true });
  await owner.put('/api/admin/footer', { facebook: 'https://www.facebook.com/369numis/', instagram: 'https://www.instagram.com/369numis/', youtube: 'https://www.youtube.com/@369numis', whatsapp: '+91 77758 11068' });
  item = (await owner.post('/api/items', { name: '1 Rupee 1940 King George VI silver', salePrice: 850, purchasePrice: 300, openingStock: 1, inShop: true, published: true, country: 'British India', grade: 'XF', description: 'Sharp silver rupee.' })).data;
  sold = (await owner.post('/api/items', { name: '10 Rupees 1970 Gandhi note', salePrice: 400, openingStock: 0, inShop: true, published: true, country: 'India' })).data;
});
test.after(() => srv.stop());

test('/llms.txt and /llms-full.txt: plain text map with real sections, contact and products', async () => {
  const r = await fetch(srv.base + '/llms.txt');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/plain/);
  const t = await r.text();
  assert.match(t, /^# .+\n\n> /);
  for (const w of ['## Shop', "## Collector's corner", '## Help and policies', '/terms', '/help', 'search_products', 'WhatsApp +917775811068', 'https://www.instagram.com/369numis/']) assert.ok(t.includes(w), w);
  assert.ok(!t.includes('1 Rupee 1940'), 'products only in the full one');
  assert.ok(!/secret@upi|seller-private|300/.test(t), 'nothing private');
  const full = await (await fetch(srv.base + '/llms-full.txt')).text();
  assert.match(full, /1 Rupee 1940 King George VI silver\]\(.+\/shop\/agent-coins\/p\/\d+.*₹850 · in stock/);
  assert.match(full, /10 Rupees 1970 Gandhi note.*sold out/);
});

test('JSON-LD: Organization with sameAs, WebSite with SearchAction, Product with Breadcrumb', async () => {
  const home = ld(await (await fetch(srv.base + '/')).text());
  const org = home.find((x) => x['@type'] === 'Organization');
  assert.deepEqual(org.sameAs, ['https://www.facebook.com/369numis/', 'https://www.instagram.com/369numis/', 'https://www.youtube.com/@369numis']);
  assert.match(org.contactPoint.telephone, /7775811068$/);
  const web = home.find((x) => x['@type'] === 'WebSite');
  assert.equal(web.potentialAction['@type'], 'SearchAction');
  assert.match(web.potentialAction.target.urlTemplate, /\/\?q=\{search_term_string\}$/);
  assert.equal(web.potentialAction['query-input'], 'required name=search_term_string');
  const pdp = ld(await (await fetch(`${srv.base}/shop/agent-coins/p/${item.id}`)).text());
  const p = pdp.find((x) => x['@type'] === 'Product');
  assert.equal(p.offers.price, '850.00'); assert.equal(p.offers.availability, 'https://schema.org/InStock');
  assert.ok(p.additionalProperty.some((x) => x.name === 'Grade' && x.value === 'XF'));
  assert.equal(pdp.find((x) => x['@type'] === 'BreadcrumbList').itemListElement.length, 3);
  assert.ok(pdp.find((x) => x['@type'] === 'Organization'));
});

test('/api/tools: public data only, live price, filters, no account needed', async () => {
  const anon = await tools('/api/tools/search?query=rupee+silver');
  assert.equal(anon.total, 1);
  const r = anon.results[0];
  assert.equal(r.price, 850); assert.equal(r.available, 'in_stock'); assert.equal(r.grade, 'XF');
  assert.match(r.url, /\/shop\/agent-coins\/p\/\d+/);
  const body = JSON.stringify(anon);
  for (const bad of ['secret@upi', 'seller-private', 'purchase', '"stock"', 'cost']) assert.ok(!body.includes(bad), bad);
  assert.equal((await tools('/api/tools/search?in_stock=true')).total, 1, 'sold out left out');
  assert.equal((await tools('/api/tools/search?max_price=500')).results[0].available, 'sold_out');
  assert.equal((await tools('/api/tools/search?country=british')).total, 1);
  await owner.put(`/api/items/${item.id}`, { ...item, salePrice: 900 });
  assert.equal((await tools('/api/tools/search?query=rupee')).results[0].price, 900, 'live, never a stale price');
  const c = await tools('/api/tools/collections');
  assert.ok(Array.isArray(c.collections) && Array.isArray(c.categories));
});

test('agent calls are rate-limited (60 a minute) and counted for the admin', async () => {
  let last;
  for (let n = 0; n < 61; n++) last = await fetch(srv.base + '/api/tools/collections', { headers: { 'X-Agent-Tool': 'list_collections' } });
  assert.equal(last.status, 429);
  const shopPage = await fetch(srv.base + '/api/market'); // normal visitors are not affected
  assert.equal(shopPage.status, 200);
  const u = (await owner.get('/api/admin/agent-tools-usage')).data;
  assert.ok(u.calls.list_collections >= 40, JSON.stringify(u.calls)); // earlier tests used part of this minute's 60
  assert.ok(u.calls['tools/search'] >= 5);
  assert.equal((await fetch(srv.base + '/api/admin/agent-tools-usage')).status, 401, 'admins only');
});
