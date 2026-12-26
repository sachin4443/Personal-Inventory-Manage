'use strict';
/* SEO: titles, canonical links, JSON-LD, sitemap, robots, product feed, old links → 301, health score, outreach list, Learn articles. */
const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let anon; let note; let coin; let slug;
const page = async (u) => { const r = await fetch(srv.base + u, { headers: { 'X-Forwarded-Proto': 'https' }, redirect: 'manual' }); return { status: r.status, loc: r.headers.get('location'), html: await r.text(), csp: r.headers.get('content-security-policy') }; };
const lds = (html) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test.before(async () => {
  srv = await startServer({ PUBLIC_URL: 'https://369numis.example' });
  owner = new Client2(srv.base); anon = new Client2(srv.base);
  await register(srv, owner, 'seo@example.com', 'Owner', '369numis');
  await owner.put('/api/business', { name: '369numis' });
  const cat = (await owner.post('/api/categories', { name: 'Banknotes' })).data.id;
  note = (await owner.post('/api/items', { name: '10 Rupees 786786 fancy note', salePrice: 3900, categoryId: cat, country: 'India', yearSeries: '1985', denomination: '10 Rupees', grade: 'UNC', serialNo: '2AB 786786', fancyType: '786', openingStock: 1, description: 'Signed by the governor. Crisp, no folds.' })).data;
  coin = (await owner.post('/api/items', { name: 'Half Rupee', salePrice: 800, country: 'British India', yearSeries: '1946', openingStock: 0 })).data;
  const img = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 200, g: 150, b: 60 } } }).jpeg().toBuffer();
  for (const side of [1, 2]) { const fd = new FormData(); fd.append('file', new Blob([img], { type: 'image/jpeg' }), side + '.jpg'); fd.append('ownerType', 'item'); fd.append('ownerId', String(note.id)); fd.append('kind', 'photo'); await owner.post('/api/files', fd); }
  slug = (await anon.get('/api/market')).data.shops[0].slug;
});
test.after(async () => { await srv.stop(); });

test('product page: SEO title, description with the seller, canonical address, Product + Offer JSON-LD; old link → 301', async () => {
  const old = await page(`/shop/${slug}/p/${note.id}`);
  assert.equal(old.status, 301);
  assert.equal(old.loc, `/shop/${slug}/p/${note.id}-10-rupees-786786-fancy-note`);
  const p = await page(old.loc);
  assert.equal(p.status, 200);
  assert.match(p.html, /<title>10 Rupees 786786 fancy note – India 1985 \| 369numis<\/title>/, 'country and year added, denomination already in the name');
  assert.match(p.html, /<meta name="description" content="10 Rupees 786786 fancy note – Grade UNC, India, 1985, 10 Rupees, Serial 2AB 786786\. ₹3,900, in stock\. Sold by 369numis\.example\. Signed by the governor/);
  assert.match(p.html, new RegExp(`<link rel="canonical" href="https://369numis.example/shop/${slug}/p/${note.id}-10-rupees-786786-fancy-note">`));
  assert.match(p.html, /<meta name="robots" content="index,follow">/);
  const [prod, crumbs] = lds(p.html);
  assert.equal(prod['@type'], 'Product');
  assert.equal(prod.offers.price, '3900.00'); assert.equal(prod.offers.priceCurrency, 'INR');
  assert.equal(prod.offers.availability, 'https://schema.org/InStock');
  assert.equal(prod.offers.seller.name, '369numis.example');
  assert.equal(prod.image.length, 2);
  assert.match(prod.image[0], /\/img\/[a-z0-9-]+\/\d+\/10-rupees-786786-fancy-note-front\.jpg$/);
  assert.match(prod.image[1], /-back\.jpg$/);
  assert.deepEqual(prod.additionalProperty.map((x) => x.name), ['Country', 'Denomination', 'Year / series', 'Grade', 'Serial number', 'Fancy number']);
  assert.equal(crumbs['@type'], 'BreadcrumbList');
  // the descriptive photo address serves the same photo
  const ph = await fetch(prod.image[0].replace('https://369numis.example', srv.base));
  assert.equal(ph.status, 200); assert.match(ph.headers.get('content-type'), /image\//);
  // sold out → OutOfStock
  const c = lds((await page(`/shop/${slug}/p/${coin.id}-half-rupee`)).html)[0];
  assert.equal(c.offers.availability, 'https://schema.org/OutOfStock');
  // a product that is gone: 404 + noindex
  const gone = await page(`/shop/${slug}/p/99999999`);
  assert.equal(gone.status, 404); assert.match(gone.html, /noindex/);
});

test('home, collections, info and private pages', async () => {
  const home = await page('/');
  assert.match(home.html, /<title>369numis – Rare Coins, Indian Banknotes &amp; Numismatic Collectibles<\/title>/);
  assert.deepEqual(lds(home.html).map((x) => x['@type']), ['Organization', 'WebSite', 'ItemList']);
  const col = await page('/collection/fancy-number-notes');
  assert.match(col.html, /<title>Fancy Number Banknotes[^<]*\| 369numis<\/title>/);
  assert.match(col.html, /index,follow/);
  assert.equal(lds(col.html)[1].itemListElement.length, 1);
  assert.match((await page('/collection/proof-and-unc-sets')).html, /noindex/, 'an empty collection is not indexed');
  assert.equal((await page('/collection/nope')).status, 404);
  assert.match((await page('/corner')).html, /<title>Collector's Corner[^<]*<\/title>/);
  for (const u of ['/login', '/account', '/items', `/shop/${slug}/cart`]) assert.match((await page(u)).html, /<meta name="robots" content="noindex,follow">/, u);
});

test('sitemap with images, robots.txt, Google product feed', async () => {
  const sm = await (await fetch(srv.base + '/sitemap.xml')).text();
  assert.match(sm, /<loc>https:\/\/369numis\.example\/<\/loc>/);
  assert.match(sm, new RegExp(`<loc>https://369numis.example/shop/${slug}/p/${note.id}-10-rupees-786786-fancy-note</loc><lastmod>\\d{4}-\\d\\d-\\d\\d</lastmod><image:image>`));
  assert.match(sm, /<image:title>10 Rupees 786786 fancy note, India, 1985 – front<\/image:title>/);
  assert.match(sm, /\/collection\/fancy-number-notes/);
  assert.doesNotMatch(sm, /\/login|\/account|\/cart/);
  const rb = await (await fetch(srv.base + '/robots.txt')).text();
  assert.match(rb, /Disallow: \/api\//); assert.match(rb, /Allow: \/api\/shop\/\*\/photo\//); assert.match(rb, /Sitemap: https:\/\/369numis\.example\/sitemap\.xml/);
  const feed = await (await fetch(srv.base + '/feeds/google-products.xml')).text();
  assert.match(feed, /<g:price>3900\.00 INR<\/g:price>/);
  assert.match(feed, /<g:availability>in_stock<\/g:availability>/);
  assert.match(feed, /<g:condition>used<\/g:condition>/);
  assert.doesNotMatch(feed, /Half Rupee/, 'no photo → not in the feed');
});

test('admin: settings (verification codes, GA4), health score, change record, outreach list, articles', async () => {
  assert.equal((await anon.get('/api/admin/seo')).status, 401);
  assert.equal((await owner.put('/api/admin/seo', { ga4: 'UA-123' })).status, 400);
  assert.ok((await owner.put('/api/admin/seo', { googleVerify: '<meta name="google-site-verification" content="abcDEF123_-xyz" />', ga4: 'g-abc1234' })).ok);
  const p = await page('/');
  assert.match(p.html, /<meta name="google-site-verification" content="abcDEF123_-xyz">/);
  assert.match(p.csp, /script-src 'self' https:\/\/www\.googletagmanager\.com/, 'GA4 set: Google Analytics may load');
  assert.equal((await anon.get('/api/settings/public')).data.seo.ga4, 'G-ABC1234');
  await owner.put('/api/admin/seo', { ga4: '' });

  const sum = (await owner.get('/api/admin/seo')).data.summary;
  assert.equal(sum.published, 2); assert.equal(sum.missing.photo, 1); assert.equal(sum.eligibleForShopping, 1);
  const rows = (await owner.get('/api/admin/seo/products')).data;
  assert.equal(rows[0].name, 'Half Rupee'); assert.ok(rows[0].score < rows[1].score);

  await owner.put(`/api/items/${coin.id}`, { name: 'Half Rupee 1946 King George VI' });
  const ch = (await owner.get('/api/admin/seo/changes')).data[0];
  assert.equal(ch.field, 'name'); assert.match(ch.oldUrl, /-half-rupee$/); assert.match(ch.newUrl, /-half-rupee-1946-king-george-vi$/);
  const moved = await page(ch.oldUrl);
  assert.equal(moved.status, 301); assert.equal(moved.loc, ch.newUrl);

  const o = (await owner.post('/api/admin/seo/outreach', { site: 'https://www.example-coins.org/links', kind: 'resource', status: 'won', linkUrl: 'https://www.example-coins.org/links', anchor: '369numis' })).data;
  assert.equal(o.site, 'example-coins.org'); assert.ok(o.won_on);
  await owner.post('/api/admin/seo/outreach', { site: 'notes-blog.example', kind: 'guest', status: 'contacted' });
  const out = (await owner.get('/api/admin/seo/outreach')).data.summary;
  assert.equal(out.won, 1); assert.equal(out.referringDomains, 1); assert.equal(out.waiting, 1);

  const a = (await owner.post('/api/admin/seo/articles', { title: 'Understanding Banknote Grades', description: 'UNC to G, explained.', body: '# Grades\nText.', published: false })).data;
  assert.equal(a.slug, 'understanding-banknote-grades');
  assert.equal((await anon.get('/api/learn/understanding-banknote-grades')).status, 404, 'a draft is not public');
  await owner.put(`/api/admin/seo/articles/${a.id}`, { ...a, published: true });
  assert.equal((await anon.get('/api/learn/understanding-banknote-grades')).data.title, 'Understanding Banknote Grades');
  const art = await page('/learn/understanding-banknote-grades');
  assert.equal(lds(art.html)[0]['@type'], 'Article');
  assert.match(await (await fetch(srv.base + '/sitemap.xml')).text(), /\/learn\/understanding-banknote-grades/);
});

test('speed: the largest picture starts with the page (home banner, product photo)', async () => {
  const home = await page('/');
  // the compact home banner: phone crop (2 sizes) and computer crop, AVIF, high priority
  assert.match(home.html, /<link rel="preload" as="image" type="image\/avif" imagesrcset="\/img\/hero\/m-480\.avif 480w, \/img\/hero\/m-756\.avif 756w" imagesizes="100vw" media="\(max-width: 760px\)" fetchpriority="high">/);
  assert.match(home.html, /<link rel="preload" as="image" type="image\/avif" href="\/img\/hero\/d-756\.avif" media="\(min-width: 761px\)" fetchpriority="high">/);
  for (const f of ['/img/hero/m-480.avif', '/img/hero/m-756.avif', '/img/hero/d-756.avif', '/img/hero/m-480.webp', '/img/hero/d-756.webp']) assert.equal((await fetch(srv.base + f)).status, 200, f + ' exists');
  const p = await page(`/shop/${slug}/p/${note.id}-10-rupees-786786-fancy-note`);
  const m = p.html.match(/<link rel="preload" as="image" href="([^"]+)" imagesrcset="([^"]+)" imagesizes="[^"]+" fetchpriority="high">/);
  assert.ok(m, 'the first product photo is preloaded');
  assert.equal(m[2].split(', ').length, 4, 'the same four sizes as the page');
  const first = m[1].replace(/&amp;/g, '&');
  const r = await fetch(srv.base + first, { headers: { Accept: 'image/avif,image/webp,*/*' } });
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/avif');
  const coll = await page('/collection/rare-coins');
  assert.doesNotMatch(coll.html, /rel="preload" as="image"/, 'no banner on collection pages, so nothing to preload');
  assert.doesNotMatch((await page('/help')).html, /rel="preload" as="image"/);
});

test('crawlable pages: words, photos, specs and prices in the HTML; home description; 1200×630 share pictures', async () => {
  // product: h1, front and back photos with alt text, specs, price, availability, seller – before any script runs
  const p = await page(`/shop/${slug}/p/${note.id}-10-rupees-786786-fancy-note`);
  const body = p.html.slice(p.html.indexOf('<div class="ssr-page">'));
  assert.ok(body.length > 30, 'the page words are in the HTML');
  assert.match(body, /<h1>10 Rupees 786786 fancy note<\/h1>/);
  // front: the same image file (srcset/sizes) the app shows, high priority; back: a small lazy copy
  assert.match(body, /<img src="\/api\/shop\/[^"]+\/photo\/\d+\?w=720" srcset="[^"]+ 1080w[^"]*" sizes="[^"]+" alt="[^"]+– front"[^>]*fetchpriority="high"/, 'front photo');
  assert.match(body, /<img src="\/api\/shop\/[^"]+\/photo\/\d+\?w=240" alt="[^"]+– back"[^>]*loading="lazy"/, 'back photo');
  for (const t of ['<dt>Country</dt><dd>India</dd>', '<dt>Year</dt><dd>1985</dd>', '<dt>Grade</dt><dd>UNC</dd>', '<dt>Price</dt><dd>₹3,900</dd>', '<dt>Availability</dt><dd>In stock</dd>', '<dt>Seller</dt>']) assert.ok(body.includes(t), t);
  assert.ok(p.html.indexOf('<div class="ssr-page">') > p.html.indexOf('<div id="root">'), 'inside the app root, so the app replaces it');
  // og / twitter: a 1200×630 picture made from the product photos
  const og = p.html.match(/<meta property="og:image" content="([^"]+)">/)[1];
  assert.match(og, /\/og\/p\/[a-z0-9-]+\/\d+\.jpg\?v=[0-9a-f]{10}$/);
  assert.match(p.html, /<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">/);
  assert.match(p.html, /<meta property="twitter:card" content="summary_large_image">/);
  assert.match(p.html, /<meta property="twitter:image" content="https:\/\/369numis\.example\/og\/p\//);
  const img = await fetch(og.replace('https://369numis.example', srv.base));
  assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/jpeg');
  const meta = await sharp(Buffer.from(await img.arrayBuffer())).metadata();
  assert.deepEqual([meta.width, meta.height], [1200, 630]);
  assert.equal((await fetch(srv.base + `/og/p/${slug}/99999999.jpg`)).status, 404);

  // home: the description says what is sold; "real photos and clear condition details" only when every product has a photo and a grade
  const home = await page('/');
  assert.match(home.html, /<meta name="description" content="Buy old and rare Indian banknotes, coins and collectibles online at 369numis\.">/, 'the half rupee has no photo or grade');
  assert.match(home.html.slice(home.html.indexOf('<div class="ssr-page">')), /<h1>369numis<\/h1>[\s\S]*<a href="\/shop\/[^"]+\/p\/\d+-10-rupees-786786-fancy-note">/);
  const cover = home.html.match(/<meta property="og:image" content="([^"]+)">/)[1];
  assert.match(cover, /\/og\/site\.jpg\?v=/);
  const c = await fetch(cover.replace('https://369numis.example', srv.base));
  assert.equal(c.status, 200);
  assert.deepEqual(Object.values((({ width, height }) => ({ width, height }))(await sharp(Buffer.from(await c.arrayBuffer())).metadata())), [1200, 630]);
  // collection page: its own title words and products in the HTML
  const col = await page('/collection/fancy-number-notes');
  assert.match(col.html.slice(col.html.indexOf('<div class="ssr-page">')), /<h1>Fancy Number Banknotes[^<]*<\/h1>[\s\S]*10 Rupees 786786 fancy note/);
  // the back office and sign-in pages carry no product words
  assert.doesNotMatch((await page('/login')).html, /ssr-page/);
});

test('home description adds "Real photos and clear condition details" once every listed product has a photo and a grade', async () => {
  await owner.put(`/api/items/${coin.id}`, { ...coin, inShop: false, salePrice: 800 });
  const home = await page('/');
  assert.match(home.html, /<meta name="description" content="Buy old and rare Indian banknotes, coins and collectibles online at 369numis\. Real photos and clear condition details\.">/);
  await owner.put(`/api/items/${coin.id}`, { ...coin, inShop: true, salePrice: 800 });
});
