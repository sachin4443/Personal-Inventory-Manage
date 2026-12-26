'use strict';
/**
 * Search engine visibility, built from the real product, seller, price and stock data (nothing invented):
 * page titles / descriptions / canonical links / JSON-LD for every public page, the XML sitemap (with images),
 * robots.txt, the Google Merchant Center product feed and the per-product SEO health check for admins.
 */
const db = require('../db');
const settings = require('./settings');
const offers = require('./offers');

const slugify = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');

/** /shop/<shop>/p/<id>-<name>: the id finds the product, the words are for people and search engines. */
const productPath = (shop, id, name) => { const w = slugify(name); return `/shop/${shop}/p/${id}${w ? '-' + w : ''}`; };
/** A photo with a descriptive file name: /img/<shop>/<file id>/<name>-<side>.jpg (same photo as /api/shop/…/photo). */
const imagePath = (shop, fileId, name, k) => `/img/${shop}/${fileId}/${slugify(name) || 'photo'}-${k === 0 ? 'front' : k === 1 ? 'back' : 'photo-' + (k + 1)}.jpg`;

const low = (x) => String(x || '').toLowerCase();
/** Collections across every seller: the same groups and rules the home page uses (lib/catalog.js, from country, year and type). */
const { COLLECTIONS } = require('../lib/catalog');
const INFO = {
  '/help': ['Help & FAQ', 'Answers about ordering, invoices, payment, delivery and accounts at {site}.'],
  '/terms': ['Terms, Shipping, Returns & Privacy', 'The terms of use, shipping, return and privacy policy of {site}.'],
  '/contact': ['Contact us', 'Write to {site}: questions about a coin, a banknote, an order or selling with us.'],
  '/corner': ["Collector's Corner – Banknote & Coin Collecting Guide", 'How to read a banknote, coin and note grades (UNC to G), fancy serial numbers and caring for a collection.'],
  '/sitemap': ['Site map', 'Every page of {site}: shop, deals, collector guides, help, policies and your account.'],
  '/app': ['Android App', 'Download the {site} Android app: browse coins and banknotes, order, and sign in with your fingerprint.'],
  '/learn': ['Learn – Coin & Banknote Collecting Articles', 'Articles for collectors of coins and banknotes, from {site}.']
};

/* ---------------- the public catalogue (cached for a minute) ---------------- */
let cache = null; let cacheAt = 0;
const invalidate = () => { cache = null; };

/** Every shop whose products are public, and every public product, with what search engines need. */
/** The bucket thresholds (site settings) and each shop's free-delivery amount. */
async function bucketCtx(s, cat, site) {
  const terms = require('../lib/terms');
  const ids = cat.shops.map((b) => Number(b.id));
  const rows = ids.length ? await db.many('SELECT * FROM businesses WHERE id = ANY($1::bigint[])', [ids]) : [];
  const free = new Map(rows.map((b) => [b.shop_slug, terms.deliveryOf(b, s.market.deliveryDefault, s.market.freeDeliveryDefault).freeAbove]));
  return { site, under: Number(s.site.underPrice) > 0 ? Number(s.site.underPrice) : 500, bigOff: Number(s.site.bigOff) > 0 ? Number(s.site.bigOff) : 50,
    freeOf: (i) => (free.get(i.shop) == null ? null : Number(free.get(i.shop))) };
}

async function catalogue() {
  if (cache && Date.now() - cacheAt < 60e3) return cache;
  const s = await settings.all();
  let shops = [];
  if (s.site.storefront !== false) {
    if (s.market.enabled !== false) shops = await require('./plans').marketShops();
    else {
      const slug = await require('../routes/shop').homeShopSlug();
      if (slug) shops = await db.many(`SELECT b.id, b.name, b.shop_slug, b.shop_note, b.currency, b.offer_pct, b.offer_label, b.offer_until, u.is_admin AS owner_admin
        FROM businesses b JOIN users u ON u.id = b.owner_user_id WHERE b.shop_slug = $1`, [slug]);
    }
  }
  const byId = new Map(shops.map((b) => [Number(b.id), b]));
  const rows = shops.length ? await db.many(`SELECT i.id, i.business_id, i.code, i.name, i.description, i.sale_price, i.discount_pct, i.mrp AS list_mrp, ${offers.RATING_SQL}, ${offers.FLOOR_SQL}, i.stock, i.created_at, i.updated_at,
      c.name AS category, sc.name AS subcategory, i.region, i.country, i.denomination, i.year_series, i.governor, i.serial_no, i.fancy_type, i.grade, i.mint_mark, i.gift, i.listed_at, i.seo_title, i.seo_description, i.alt_text, i.tags,
      COALESCE((SELECT json_agg(f.id ORDER BY f.position, f.id) FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo'), '[]') AS photos,
      EXISTS (SELECT 1 FROM order_holds h WHERE h.item_id = i.id AND h.released_at IS NULL AND h.until > now()) AS held
    FROM items i LEFT JOIN categories c ON c.id = i.category_id LEFT JOIN categories sc ON sc.id = i.subcategory_id
    WHERE i.business_id = ANY($1::bigint[]) AND i.active AND i.in_shop ORDER BY i.id DESC LIMIT 20000`, [shops.map((b) => Number(b.id))]) : [];
  const items = rows.map((r) => {
    const b = byId.get(Number(r.business_id));
    const pr = offers.priced(r.sale_price, r.discount_pct, b, r._floor, r.list_mrp);
    return { ...r, _floor: undefined, list_mrp: undefined, rating: offers.ratingOf(r.rating), shop: b.shop_slug, seller: b.name, platform: !!b.owner_admin, currency: b.currency || '₹', price: pr.price, mrp: pr.mrp, inStock: Number(r.stock) > 0 && !r.held, held: undefined };
  });
  cache = { at: Date.now(), shops, items, multi: shops.length > 1 || s.market.enabled !== false };
  cacheAt = Date.now();
  return cache;
}

/* ---------------- words for one product ---------------- */
const has = (name, x) => x && low(name).includes(low(x));
const money = (cur, n) => `${cur}${Number(n).toLocaleString('en-IN')}`;
const isoCur = (cur) => (cur === '₹' || /inr/i.test(cur) ? 'INR' : cur === '$' ? 'USD' : cur === '£' ? 'GBP' : cur === '€' ? 'EUR' : null);

/** "<name> – <country> <year> <denomination> | <site>", leaving out what the name already says. */
function productTitle(i, site) {
  if (String(i.seo_title || '').trim()) return `${String(i.seo_title).trim()} | ${site}`; // the seller's own search title (AI Smart Listing)
  const extra = [i.country, i.year_series, i.denomination].filter((x) => x && !has(i.name, x));
  return `${i.name}${extra.length ? ' – ' + extra.join(' ') : ''} | ${site}`;
}
/** Who sells it: the site itself, or a partner listed on the site. */
const sellerLine = (i, host) => (i.platform ? `Sold by ${host}` : `Listed on ${host} · Sold by ${i.seller}`);
function productDescription(i, host) {
  const facts = [
    i.grade && `Grade ${i.grade}`, i.country && `${i.country}`, i.year_series && `${i.year_series}`, i.denomination,
    i.governor && `Signature: ${i.governor}`, i.serial_no && `Serial ${i.serial_no}`
  ].filter(Boolean).join(', ');
  const lead = String(i.seo_description || '').trim()
    ? `${String(i.seo_description).trim().replace(/\.?$/, '.')} ${money(i.currency, i.price)}, ${i.inStock ? 'in stock' : 'sold out'}. ${sellerLine(i, host)}.`
    : `${i.name}${facts ? ' – ' + facts : ''}. ${money(i.currency, i.price)}, ${i.inStock ? 'in stock' : 'sold out'}. ${sellerLine(i, host)}.`;
  const more = String(i.description || '').replace(/\s+/g, ' ').trim();
  const out = more ? `${lead} ${more}` : lead;
  return out.length > 300 ? out.slice(0, 297).replace(/\s+\S*$/, '') + '…' : out;
}
const photoAlt = (i, k) => (k === 0 && String(i.alt_text || '').trim() ? String(i.alt_text).trim() : `${[i.name, i.country, i.year_series].filter((x, n) => n === 0 || (x && !has(i.name, x))).join(', ')} – ${k === 0 ? 'front' : k === 1 ? 'back' : 'photo ' + (k + 1)}`);

function productLd(i, base, host) {
  const url = base + productPath(i.shop, i.id, i.name);
  const props = [['Country', i.country], ['Denomination', i.denomination], ['Year / series', i.year_series], ['Grade', i.grade], ['Signature', i.governor], ['Mint mark', i.mint_mark], ['Serial number', i.serial_no], ['Fancy number', i.fancy_type]]
    .filter(([, x]) => x).map(([name, value]) => ({ '@type': 'PropertyValue', name, value: String(value) }));
  const cur = isoCur(i.currency);
  return {
    '@context': 'https://schema.org', '@type': 'Product', name: i.name, url,
    description: String(i.description || '').trim() || productDescription(i, host),
    image: (i.photos || []).slice(0, 10).map((f, k) => base + imagePath(i.shop, f, i.name, k)),
    ...(i.code ? { sku: String(i.code) } : {}),
    ...(i.category ? { category: i.category } : {}),
    ...(props.length ? { additionalProperty: props } : {}),
    // only real reviews shown on the page (approved ones); none → no rating at all
    ...(i.rating && i.rating.n > 0 ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: String(i.rating.avg), reviewCount: i.rating.n, bestRating: '5', worstRating: '1' } } : {}),
    ...(cur && i.price > 0 ? { offers: {
      '@type': 'Offer', url, price: Number(i.price).toFixed(2), priceCurrency: cur,
      availability: i.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/UsedCondition',
      seller: { '@type': 'Organization', name: i.platform ? host : i.seller }
    } } : {})
  };
}
const crumbs = (base, list) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: list.map(([name, p], k) => ({ '@type': 'ListItem', position: k + 1, name, item: base + p })) });
const itemList = (base, items) => ({ '@context': 'https://schema.org', '@type': 'ItemList',
  itemListElement: items.slice(0, 30).map((i, k) => ({ '@type': 'ListItem', position: k + 1, url: base + productPath(i.shop, i.id, i.name), name: i.name })) });

/* ---------------- the page's words in the HTML (for crawlers and previews that do not run the app) ---------------- */
const h = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const photoSrc = (i, f, w) => `/api/shop/${encodeURIComponent(i.shop)}/photo/${Number(f)}?w=${w}`;
function cardsHtml(list, max = 24) {
  if (!list.length) return '';
  return `<ul class="ssr-grid">${list.slice(0, max).map((i) => `<li><a href="${h(productPath(i.shop, i.id, i.name))}">`
    + (i.photos[0] ? `<img src="${h(photoSrc(i, i.photos[0], 240))}" alt="${h(photoAlt(i, 0))}" width="240" height="240" loading="lazy">` : '')
    + `<span>${h(i.name)}</span>${[i.year_series, i.grade].filter(Boolean).length ? `<small>${h([i.year_series, i.grade].filter(Boolean).join(' · '))}</small>` : ''}`
    + `<b>${h(money(i.currency, i.price))}</b>${i.inStock ? '' : ' <small>Sold out</small>'}</a></li>`).join('')}</ul>`;
}
const navHtml = (list) => `<nav aria-label="Breadcrumb"><ol>${list.map(([n, p], k) => `<li>${k === list.length - 1 ? h(n) : `<a href="${h(p)}">${h(n)}</a>`}</li>`).join('')}</ol></nav>`;
function collectionsNav(cat) {
  const live = COLLECTIONS.map((c) => [c, cat.items.filter(c.test).length]).filter(([, n]) => n > 0);
  return live.length ? `<nav aria-label="Collections"><h2>Collections</h2><ul>${live.map(([c, n]) => `<li><a href="/collection/${h(c.slug)}">${h(c.name)}</a> (${n})</li>`).join('')}</ul></nav>` : '';
}
function productHtml(i, host) {
  const specs = [['Country', i.country], ['Denomination', i.denomination], ['Year', i.year_series], ['Signature / governor', i.governor], ['Mint mark', i.mint_mark],
    ['Grade', i.grade], ['Serial number', i.serial_no], ['Fancy number', i.fancy_type], ['Category', i.category],
    ['Price', money(i.currency, i.price) + (i.mrp && i.mrp > i.price ? ` (was ${money(i.currency, i.mrp)})` : '')], ['Availability', i.inStock ? 'In stock' : 'Sold out'],
    ['Seller', i.platform ? host : i.seller]].filter(([, x]) => x);
  return navHtml([['Home', '/'], [i.seller, `/shop/${i.shop}`], [i.name, productPath(i.shop, i.id, i.name)]])
    + `<article><h1>${h(i.name)}</h1>`
    // the first photo is the very same image (same sizes) the app shows and the page preloads: one download, on screen
    // before the app has started; the second waits until it is scrolled to
    + (i.photos.length ? `<div class="ssr-photos">${i.photos.slice(0, 2).map((f, k) => (k
      ? `<img src="${h(photoSrc(i, f, 240))}" alt="${h(photoAlt(i, k))}" width="240" height="240" loading="lazy">` // small: full photos are in the sitemap and product data
      : `<img src="${h(photoSrc(i, f, 720))}" srcset="${[480, 720, 1080, 1600].map((w) => `${h(photoSrc(i, f, w))} ${w}w`).join(', ')}" sizes="(max-width: 900px) 92vw, 55vw" alt="${h(photoAlt(i, k))}" width="720" height="720" fetchpriority="high">`)).join('')}</div>` : '')
    + `<dl>${specs.map(([k, x]) => `<dt>${h(k)}</dt><dd>${h(x)}</dd>`).join('')}</dl>`
    + (String(i.description || '').trim() ? `<p>${h(String(i.description).trim())}</p>` : '')
    + `</article>`;
}

/** Organization: the site, its logo, its official social pages (sameAs) and how to reach it – only fields the admin filled in. */
function orgLd(s, site, base, logo) {
  const f = settings.footerView(s.footer);
  const sameAs = [f.facebook, f.instagram, f.youtube, f.x].filter(Boolean);
  const contact = f.phone || f.whatsapp || f.email
    ? { contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', ...(f.phone ? { telephone: f.phone } : f.whatsapp ? { telephone: '+' + f.whatsapp } : {}), ...(f.email ? { email: f.email } : {}), areaServed: 'IN', availableLanguage: ['English', 'Hindi'] } }
    : {};
  return { '@context': 'https://schema.org', '@type': 'Organization', name: site, url: base + '/', logo, ...(sameAs.length ? { sameAs } : {}), ...contact };
}

/* ---------------- one page ---------------- */
const PUBLIC_PREFIX = /^\/(?:$|shop\/|collection\/|deals\/|learn(?:\/|$)|help$|terms$|contact$|corner$|app$|sitemap$)/;
/**
 * What the HTML head of a page says: { title, description, ogTitle, canonical, robots, image, type, ld[], status, redirect }.
 * Pages that are not public (sign-in, cart, account, the back office) get noindex.
 */
async function pageMeta(p, cfg) {
  const s = await settings.all();
  const site = s.branding.appName || 'Shop';
  const base = cfg.publicUrl.replace(/\/$/, '');
  const host = base.replace(/^https?:\/\//, '');
  const logo = `${base}/brand/icon-512.png?v=${s.branding.logoVersion || 0}`;
  const fill = (t) => t.replace(/\{site\}/g, site);
  const tagline = s.branding.tagline ? `${s.branding.tagline} – ` : '';
  // pages without a picture of their own share the 1200×630 site cover (logo + products), not the small logo
  const out = { type: 'website', image: `${base}/og/site.jpg?v=${s.branding.logoVersion || 0}`, imageSize: [1200, 630], imageAlt: `${site} – coins and banknotes`, ld: [], robots: 'index,follow' };
  if (!PUBLIC_PREFIX.test(p) || /\/cart\/?$/.test(p)) {
    const known = require('../lib/routes').isAppPath(p);  // an address the app does not have: "Page not found" with a real 404
    return { ...out, title: known ? site : `Page not found – ${site}`, ogTitle: site, description: `${tagline}old coins, banknotes & collectibles`, canonical: base + p, robots: 'noindex,follow', ...(known ? {} : { status: 404 }) };
  }
  const cat = await catalogue();
  const org = orgLd(s, site, base, logo);
  // the site search as a sitelinks search box / for agents: the shop's own search address
  const web = { '@context': 'https://schema.org', '@type': 'WebSite', name: site, url: base + '/',
    potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${base}/?q={search_term_string}` }, 'query-input': 'required name=search_term_string' } };

  if (p === '/') {
    // "Real photos and clear condition details" only when every listed product has a photo and a grade
    const allShown = cat.items.length > 0 && cat.items.every((i) => i.photos.length && i.grade);
    const homeDesc = `Buy old and rare Indian banknotes, coins and collectibles online at ${site}.${allShown ? ' Real photos and clear condition details.' : ''}`;
    const cover = { image: `${base}/og/site.jpg?v=${ogVersion(cat)}`, imageSize: [1200, 630], imageAlt: `${site} – coins and banknotes` };
    const intro = (name, line) => `<h1>${h(name)}</h1><p>${h(line)}</p>${collectionsNav(cat)}<h2>Products</h2>${cardsHtml(cat.items.filter((i) => i.inStock))}`;
    if (!cat.multi && cat.shops[0]) {
      const b = cat.shops[0];
      const d = s.seo.homeDescription || b.shop_note || homeDesc;
      return { ...out, ...cover, title: s.seo.homeTitle || `${b.name} – Old Coins, Banknotes & Collectibles`, ogTitle: b.name, description: d,
        canonical: base + '/', ld: [org, web, itemList(base, cat.items)], body: intro(b.name, d) };
    }
    const d = s.seo.homeDescription || homeDesc;
    return { ...out, ...cover, title: s.seo.homeTitle || `${site} – Rare Coins, Indian Banknotes & Numismatic Collectibles`, ogTitle: site,
      description: d, canonical: base + '/', ld: [org, web, itemList(base, cat.items)], body: intro(site, d) };
  }
  let m = /^\/collection\/([a-z0-9-]{2,60})\/?$/.exec(p);
  if (m) {
    const c = COLLECTIONS.find((x) => x.slug === m[1]);
    if (!c) return { ...out, title: `Not found – ${site}`, ogTitle: site, description: '', canonical: base + p, robots: 'noindex,follow', status: 404 };
    const list = cat.items.filter(c.test);
    const intro = fill(c.intro) + (list.length ? ` ${list.length} piece${list.length === 1 ? '' : 's'} now.` : '');
    return { ...out, title: `${c.title} | ${site}`, ogTitle: `${c.name} – ${site}`, description: intro, canonical: `${base}/collection/${c.slug}`,
      robots: list.length ? 'index,follow' : 'noindex,follow',
      image: list[0] && list[0].photos[0] ? base + imagePath(list[0].shop, list[0].photos[0], list[0].name, 0) : logo,
      ld: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: c.title, description: intro, url: `${base}/collection/${c.slug}` },
        itemList(base, list), crumbs(base, [['Home', '/'], [c.name, `/collection/${c.slug}`]])],
      body: navHtml([['Home', '/'], [c.name, `/collection/${c.slug}`]]) + `<h1>${h(c.title)}</h1><p>${h(intro)}</p>${cardsHtml(list, 48)}` };
  }
  m = /^\/deals\/([a-z0-9-]{2,60})\/?$/.exec(p);
  if (m) {
    const B = require('../lib/buckets');
    const bk = B.bySlug(m[1]);
    if (!bk) return { ...out, title: `Not found – ${site}`, ogTitle: site, description: '', canonical: base + p, robots: 'noindex,follow', status: 404 };
    const ctx = await bucketCtx(s, cat, site);
    const list = bk.personal ? [] : B.pick(bk, cat.items, ctx);
    const name = B.words(bk.name, ctx); const title = B.words(bk.title, ctx);
    const intro = bk.personal ? `${bk.name} – sign in to see your own picks on ${site}.` : B.words(bk.intro, ctx) + (list.length ? ` ${list.length} piece${list.length === 1 ? '' : 's'} now.` : '');
    return { ...out, title: `${title} | ${site}`, ogTitle: `${name} – ${site}`, description: intro, canonical: `${base}/deals/${bk.slug}`,
      robots: list.length ? 'index,follow' : 'noindex,follow',
      image: list[0] && list[0].photos[0] ? base + imagePath(list[0].shop, list[0].photos[0], list[0].name, 0) : `${base}/og/site.jpg?v=${ogVersion(cat)}`,
      ld: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, description: intro, url: `${base}/deals/${bk.slug}` },
        itemList(base, list), crumbs(base, [['Home', '/'], [name, `/deals/${bk.slug}`]])],
      body: navHtml([['Home', '/'], [name, `/deals/${bk.slug}`]]) + `<h1>${h(title)}</h1><p>${h(intro)}</p>${cardsHtml(list, 48)}` };
  }
  m = /^\/shop\/([a-z0-9-]{4,40})(?:\/p\/(\d{1,15})(-[a-z0-9-]*)?)?\/?$/.exec(p);
  if (m) {
    const b = cat.shops.find((x) => x.shop_slug === m[1]);
    const anyShop = b || await db.one('SELECT name, shop_slug, shop_note FROM businesses WHERE shop_slug = $1 AND shop_enabled', [m[1]]);
    if (!anyShop) return null;
    if (!m[2]) {
      const list = cat.items.filter((i) => i.shop === m[1]);
      return { ...out, title: `${anyShop.name} – Coins & Banknotes${cat.multi ? ' | ' + site : ''}`, ogTitle: anyShop.name,
        description: anyShop.shop_note || `${anyShop.name}: ${list.length} coins, banknotes and collectibles${cat.multi ? ` on ${site}` : ''}.`,
        canonical: `${base}/shop/${m[1]}`, robots: b ? 'index,follow' : 'noindex,follow',
        ld: [itemList(base, list), crumbs(base, [['Home', '/'], [anyShop.name, `/shop/${m[1]}`]])],
        body: b ? navHtml([['Home', '/'], [anyShop.name, `/shop/${m[1]}`]]) + `<h1>${h(anyShop.name)}</h1>${anyShop.shop_note ? `<p>${h(anyShop.shop_note)}</p>` : ''}${cardsHtml(list, 48)}` : '' };
    }
    const i = cat.items.find((x) => x.shop === m[1] && String(x.id) === m[2]);
    if (!i) return null; // the old preview code handles private shops; a product that is gone is a 404
    const canonical = productPath(i.shop, i.id, i.name);
    if (canonical !== p.replace(/\/$/, '')) return { redirect: canonical };
    return { ...out, type: 'product', title: productTitle(i, site), ogTitle: `${i.name} – ${i.seller}`, description: productDescription(i, host), canonical: base + canonical,
      ...(i.photos[0] ? { image: `${base}/og/p/${i.shop}/${i.id}.jpg?v=${ogItemVersion(i)}`, imageSize: [1200, 630], imageAlt: photoAlt(i, 0) } : { image: logo }),
      firstPhoto: i.photos[0] ? { shop: i.shop, id: i.photos[0] } : null,
      ld: [productLd(i, base, host), crumbs(base, [['Home', '/'], [i.seller, `/shop/${i.shop}`], [i.name, canonical]]), org],
      body: productHtml(i, host) };
  }
  m = /^\/learn\/([a-z0-9-]{2,90})\/?$/.exec(p);
  if (m) {
    const a = await db.one('SELECT slug, title, description, author, created_at, updated_at, published_at FROM articles WHERE slug = $1 AND published', [m[1]]);
    if (!a) return { ...out, title: `Not found – ${site}`, ogTitle: site, description: '', canonical: base + p, robots: 'noindex,follow', status: 404 };
    return { ...out, type: 'article', title: `${a.title} | ${site}`, ogTitle: a.title, description: a.description, canonical: `${base}/learn/${a.slug}`,
      ld: [{ '@context': 'https://schema.org', '@type': 'Article', headline: a.title, description: a.description, url: `${base}/learn/${a.slug}`,
        datePublished: (a.published_at || a.created_at).toISOString(), dateModified: a.updated_at.toISOString(),
        ...(a.author ? { author: { '@type': 'Person', name: a.author } } : { author: { '@type': 'Organization', name: site } }),
        publisher: { '@type': 'Organization', name: site, logo: { '@type': 'ImageObject', url: logo } } },
      crumbs(base, [['Home', '/'], ['Learn', '/learn'], [a.title, `/learn/${a.slug}`]])] };
  }
  const info = INFO[p.replace(/\/$/, '')];
  if (info) {
    // an empty Learn page is not worth a search result
    const empty = p.startsWith('/learn') && !(await db.one('SELECT 1 FROM articles WHERE published LIMIT 1'));
    return { ...out, title: `${info[0]} | ${site}`, ogTitle: `${info[0]} – ${site}`, description: fill(info[1]), canonical: base + p.replace(/\/$/, ''), robots: empty ? 'noindex,follow' : 'index,follow' };
  }
  return { ...out, title: site, ogTitle: site, description: `${tagline}old coins, banknotes & collectibles`, canonical: base + p, robots: 'noindex,follow' };
}

/* ---------------- link-preview pictures (1200 × 630) ---------------- */
const crypto = require('crypto');
const ogItemVersion = (i) => crypto.createHash('sha1').update([i.name, i.price, i.photos.slice(0, 2).join(','), i.country, i.year_series, i.grade].join('|')).digest('hex').slice(0, 10);
/** The cover shows the newest four in-stock products that have a photo, each from a different seller where possible. */
function coverPicks(cat) {
  const out = []; const seen = new Set();
  const withPhoto = cat.items.filter((i) => i.inStock && i.photos.length);
  for (const i of withPhoto) { if (out.length >= 4) break; if (!seen.has(i.shop)) { out.push(i); seen.add(i.shop); } }
  for (const i of withPhoto) { if (out.length >= 4) break; if (!out.includes(i)) out.push(i); }
  return out;
}
const ogVersion = (cat) => crypto.createHash('sha1').update(coverPicks(cat).map((i) => i.photos[0]).join(',')).digest('hex').slice(0, 10);
async function photoFile(fileId) {
  const f = await db.one(`SELECT path FROM files WHERE id = $1 AND kind = 'photo'`, [Number(fileId)]);
  return f ? { abs: require('./files').abs(f.path), key: String(fileId) } : null;
}
async function ogSite() {
  const og = require('./ogimage');
  if (!og.available()) return null;
  const s = await settings.all();
  const cat = await catalogue();
  const picks = await Promise.all(coverPicks(cat).map((i) => photoFile(i.photos[0])));
  const logoAbs = await require('./branding').brandPath('icon-512.png');
  return og.siteCover({ site: s.branding.appName || 'Shop', line: s.branding.tagline || 'Old & rare coins, banknotes and collectibles', logoAbs, items: picks.filter(Boolean), version: s.branding.logoVersion || 0 });
}
async function ogProduct(shop, id) {
  const og = require('./ogimage');
  if (!og.available()) return null;
  const cat = await catalogue();
  const i = cat.items.find((x) => x.shop === shop && String(x.id) === String(id));
  if (!i || !i.photos.length) return null;
  const s = await settings.all();
  const [front, back] = await Promise.all([photoFile(i.photos[0]), i.photos[1] ? photoFile(i.photos[1]) : null]);
  return og.productCard({ name: i.name, details: [i.country, i.year_series, i.denomination, i.grade && `Grade ${i.grade}`].filter((x) => x && !has(i.name, x)).join(' · '),
    price: i.price > 0 ? money(i.currency, i.price) : '', site: s.branding.appName || '', front, back, version: ogItemVersion(i) });
}

/* ---------------- sitemap, robots, feed ---------------- */
const xml = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const day = (d) => new Date(d).toISOString().slice(0, 10);

async function sitemap(cfg) {
  const base = cfg.publicUrl.replace(/\/$/, '');
  const cat = await catalogue();
  const urls = [];
  const add = (p, lastmod, images = []) => urls.push(`<url><loc>${xml(base + p)}</loc>${lastmod ? `<lastmod>${day(lastmod)}</lastmod>` : ''}${images.map(([src, title]) => `<image:image><image:loc>${xml(base + src)}</image:loc><image:title>${xml(title)}</image:title></image:image>`).join('')}</url>`);
  const newest = cat.items.reduce((a, i) => (i.updated_at > a ? i.updated_at : a), new Date(0));
  if (cat.shops.length) add('/', cat.items.length ? newest : null);
  {
    const B = require('../lib/buckets');
    const ctx = await bucketCtx(await settings.all(), cat, '');
    for (const bk of B.BUCKETS) { if (bk.personal) continue; const l = B.pick(bk, cat.items, ctx); if (l.length) add(`/deals/${bk.slug}`, l.reduce((a, i) => (i.updated_at > a ? i.updated_at : a), new Date(0))); }
  }
  for (const c of COLLECTIONS) { const l = cat.items.filter(c.test); if (l.length && l.length < cat.items.length) add(`/collection/${c.slug}`, l.reduce((a, i) => (i.updated_at > a ? i.updated_at : a), new Date(0))); }
  if (cat.multi) for (const b of cat.shops) { const l = cat.items.filter((i) => i.shop === b.shop_slug); if (l.length) add(`/shop/${b.shop_slug}`, l.reduce((a, i) => (i.updated_at > a ? i.updated_at : a), new Date(0))); }
  for (const i of cat.items) add(productPath(i.shop, i.id, i.name), i.updated_at, (i.photos || []).slice(0, 5).map((f, k) => [imagePath(i.shop, f, i.name, k), photoAlt(i, k)]));
  const arts = await db.many('SELECT slug, updated_at FROM articles WHERE published ORDER BY id');
  if (arts.length) add('/learn', arts.reduce((a, x) => (x.updated_at > a ? x.updated_at : a), new Date(0)));
  for (const a of arts) add(`/learn/${a.slug}`, a.updated_at);
  for (const p of ['/corner', '/help', '/contact', '/terms', '/app', '/sitemap']) add(p);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>\n`;
}

/**
 * /llms.txt: a short plain-text map of the site for AI assistants and agents (llmstxt.org format) – what the site is,
 * its sections with their addresses, the read-only tools a page offers, and how to reach it. Only real, public facts:
 * live collections and deal pages, published articles, the contact details the admin filled in. `full` (llms-full.txt)
 * adds every public product with its price and stock.
 */
async function llmsTxt(cfg, full = false) {
  const base = cfg.publicUrl.replace(/\/$/, '');
  const s = await settings.all();
  const site = s.branding.appName || 'Shop';
  const cat = await catalogue();
  const f = settings.footerView(s.footer);
  const line = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const out = [`# ${site}`, '', `> ${line(s.seo.homeDescription) || `${site} is an online marketplace in India for old and rare coins, banknotes and other numismatic collectibles. ${cat.multi ? 'Several verified sellers list their items here; each' : 'The'} seller confirms an order and sends an invoice before payment (UPI accepted).`}`, ''];
  out.push(`Prices are in Indian rupees (₹). ${cat.items.length} products are listed${cat.multi ? ` by ${cat.shops.length} sellers` : ''}. Product pages carry schema.org Product data with price, availability and grade.`, '');
  out.push('## Shop', `- [Home and full catalogue](${base}/): every product, with search, filters and categories`, `- [Search](${base}/?q=): add words after q=, e.g. ${base}/?q=british+india+rupee`);
  for (const c of COLLECTIONS) { const n = cat.items.filter(c.test).length; if (n && n < cat.items.length) out.push(`- [${c.name}](${base}/collection/${c.slug}): ${n} products`); }
  {
    const B = require('../lib/buckets');
    const ctx = await bucketCtx(s, cat, site);
    for (const bk of B.BUCKETS) { if (bk.personal) continue; const n = B.pick(bk, cat.items, ctx).length; if (n) out.push(`- [${line(B.words(bk.name, ctx))}](${base}/deals/${bk.slug}): ${n} products`); }
  }
  if (cat.multi) for (const b of cat.shops) out.push(`- [${line(b.name)}](${base}/shop/${b.shop_slug}): seller's shop`);
  const arts = await db.many('SELECT slug, title FROM articles WHERE published ORDER BY id');
  out.push('', "## Collector's corner", `- [Collector's corner](${base}/corner): guides for collectors`);
  if (arts.length) { out.push(`- [Learn](${base}/learn): articles`); for (const a of arts) out.push(`- [${line(a.title)}](${base}/learn/${a.slug})`); }
  out.push('', '## Help and policies', `- [Help](${base}/help): ordering, payment, delivery and returns`, `- [Terms and conditions](${base}/terms)`, `- [Contact](${base}/contact)`, `- [Get the Android app](${base}/app)`, `- [Sitemap](${base}/sitemap.xml)`);
  out.push('', '## For agents',
    `- Pages offer read-only WebMCP tools to an in-browser agent: search_products, get_product, list_collections, get_policies. They return only what any visitor can see.`,
    `- Public JSON: ${base}/api/market (catalogue), ${base}/api/settings/public (shop settings). Please keep requests modest; they are rate-limited.`,
    '- Do not place orders or create accounts on a user\'s behalf without their explicit consent.');
  const contact = [f.whatsapp && `WhatsApp +${f.whatsapp}`, f.phone && `phone ${f.phone}`, f.email && `email ${f.email}`].filter(Boolean);
  const social = [f.facebook, f.instagram, f.youtube, f.x].filter(Boolean);
  if (contact.length || social.length) out.push('', '## Contact', ...(contact.length ? [`- ${contact.join(', ')}`] : []), ...social.map((u) => `- ${u}`));
  if (full) {
    out.push('', '## Products', '');
    for (const i of cat.items) {
      const facts = [i.category, i.country, i.denomination, i.year_series, i.grade && `grade ${i.grade}`, i.price > 0 && money(i.currency, i.price), i.inStock ? 'in stock' : 'sold out'].filter(Boolean).map(line);
      out.push(`- [${line(i.name)}](${base}${productPath(i.shop, i.id, i.name)}): ${facts.join(' · ')}`);
    }
  }
  return out.join('\n') + '\n';
}

function robots(cfg) {
  const base = cfg.publicUrl.replace(/\/$/, '');
  return ['User-agent: *', 'Allow: /', 'Disallow: /api/', 'Allow: /api/shop/*/photo/', 'Allow: /api/shop/*/logo', 'Allow: /api/festival/image',
    'Disallow: /admin', 'Disallow: /account', 'Disallow: /login', 'Disallow: /library', 'Disallow: /shop/*/cart', 'Disallow: /download/', '', `Sitemap: ${base}/sitemap.xml`, ''].join('\n');
}

/** Google Merchant Center feed (RSS 2.0 with g: fields): products with a photo and a price in rupees. */
async function merchantFeed(cfg) {
  const s = await settings.all();
  const base = cfg.publicUrl.replace(/\/$/, '');
  const host = base.replace(/^https?:\/\//, '');
  const cat = await catalogue();
  const rows = cat.items.filter((i) => i.photos.length && i.price > 0 && isoCur(i.currency)).map((i) => {
    const link = base + productPath(i.shop, i.id, i.name);
    const imgs = i.photos.slice(0, 11).map((f, k) => base + imagePath(i.shop, f, i.name, k));
    const t = productTitle(i, s.branding.appName).replace(/ \| [^|]*$/, '');
    return `<item><g:id>${xml(`${i.shop}-${i.id}`)}</g:id><g:title>${xml(t.slice(0, 150))}</g:title><g:description>${xml(String(i.description || '').trim() || productDescription(i, host))}</g:description>`
      + `<g:link>${xml(link)}</g:link><g:image_link>${xml(imgs[0])}</g:image_link>${imgs.slice(1).map((x) => `<g:additional_image_link>${xml(x)}</g:additional_image_link>`).join('')}`
      + `<g:availability>${i.inStock ? 'in_stock' : 'out_of_stock'}</g:availability>`
      + (i.mrp && i.mrp > i.price  // an offer: the usual price, and the offer price as the sale price
        ? `<g:price>${Number(i.mrp).toFixed(2)} ${isoCur(i.currency)}</g:price><g:sale_price>${Number(i.price).toFixed(2)} ${isoCur(i.currency)}</g:sale_price>`
        : `<g:price>${Number(i.price).toFixed(2)} ${isoCur(i.currency)}</g:price>`)
      + `<g:condition>used</g:condition><g:identifier_exists>no</g:identifier_exists>${i.code ? `<g:mpn>${xml(i.code)}</g:mpn>` : ''}`
      + `${i.category ? `<g:product_type>${xml(i.category)}</g:product_type>` : ''}<g:custom_label_0>${xml(i.platform ? host : i.seller)}</g:custom_label_0></item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>${xml(s.branding.appName)}</title><link>${xml(base + '/')}</link><description>${xml(`Products on ${s.branding.appName}`)}</description>\n${rows.join('\n')}\n</channel></rss>\n`;
}

/* ---------------- health check for admins ---------------- */
/** A 0–100 score per public product, with what to fix. Only real gaps are counted. */
async function health() {
  const cat = await catalogue();
  const titles = new Map();
  for (const i of cat.items) titles.set(low(i.name), (titles.get(low(i.name)) || 0) + 1);
  const rows = cat.items.map((i) => {
    const issues = [];
    const desc = String(i.description || '').trim();
    if (!i.photos.length) issues.push(['photo', 'No photo', 25]);
    else if (i.photos.length < 2) issues.push(['back', 'Only one photo (add the back side)', 10]);
    if (!desc) issues.push(['desc', 'No description', 20]);
    else if (desc.length < 80) issues.push(['short', 'Description is very short', 10]);
    if (!(i.price > 0)) issues.push(['price', 'No price', 15]);
    if (!i.country) issues.push(['country', 'No country', 8]);
    if (!i.year_series) issues.push(['year', 'No year / series', 7]);
    if (!i.category) issues.push(['category', 'No category', 5]);
    if (titles.get(low(i.name)) > 1) issues.push(['dup', 'Same name as another product', 10]);
    if (String(i.name).length < 12) issues.push(['name', 'Very short name', 5]);
    return { id: Number(i.id), shop: i.shop, seller: i.seller, platform: i.platform, name: i.name, url: productPath(i.shop, i.id, i.name), photos: i.photos.length, inStock: i.inStock,
      score: Math.max(0, 100 - issues.reduce((a, x) => a + x[2], 0)), issues: issues.map(([k, t]) => ({ k, t })) };
  }).sort((a, b) => a.score - b.score || a.id - b.id);
  const count = (k) => rows.filter((r) => r.issues.some((x) => x.k === k)).length;
  return {
    summary: {
      published: rows.length, inSitemap: rows.length,
      eligibleForShopping: cat.items.filter((i) => i.photos.length && i.price > 0 && isoCur(i.currency)).length,
      average: rows.length ? Math.round(rows.reduce((a, r) => a + r.score, 0) / rows.length) : 0,
      good: rows.filter((r) => r.score >= 80).length,
      missing: { photo: count('photo'), back: count('back'), desc: count('desc'), short: count('short'), price: count('price'), country: count('country'), year: count('year'), category: count('category'), dup: count('dup') }
    },
    products: rows
  };
}

module.exports = { llmsTxt, ogSite, ogProduct, slugify, productPath, imagePath, photoAlt, COLLECTIONS, catalogue, invalidate, pageMeta, sitemap, robots, merchantFeed, health, productTitle, productDescription };
