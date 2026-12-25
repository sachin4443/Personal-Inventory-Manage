'use strict';
/**
 * Online shop.
 *  - Anyone can see a business's shop and product pages: /api/shop/:slug, /api/shop/:slug/items/:id (active items marked "show in shop").
 *  - A signed-in customer can order. The order waits for the business: it makes the invoice (GST, delivery charge),
 *    previews it and publishes it. Only then does the customer see the invoice and get it by email.
 *  - The business manages orders under /api/orders.
 */
const { requireStepUp } = require('../middleware');
const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, forbidden, conflict } = require('../lib/errors');
const { requireAuth, requireBiz, limit } = require('../middleware');
const activity = require('../services/activity');
const files = require('../services/files');
const imgsize = require('../services/imgsize');
const settings = require('../services/settings');
const branding = require('../services/branding');
const mailer = require('../services/mailer');
const pdf = require('../services/pdf');
const { nextNumber } = require('../services/business');
const offers = require('../services/offers');
const holds = require('../services/holds');
const { getTxn, applyStock, totals } = require('./txns');

const SHOP_ITEM = `i.id, i.code, i.name, i.description, i.sale_price, i.discount_pct, i.mrp AS list_mrp, i.gift, ${offers.RATING_SQL}, ${offers.FLOOR_SQL}, i.stock, i.unit, c.name AS category,
  (SELECT sc.name FROM categories sc WHERE sc.id = i.subcategory_id) AS subcategory, i.region, i.country, i.denomination,
  i.year_series, i.governor, i.serial_no, i.fancy_type, i.grade,
  i.issuer, i.printer, i.prefix, i.inset_letter, i.signatory_title, i.ruler, i.mint_mark, i.metal, i.variety, i.weight_g, i.diameter_mm, i.highlights, i.summary,
  i.catalog_ref, i.condition_note, i.provenance, i.genuine, i.one_of_a_kind, i.offers_ok, i.listed_at, i.item_type,
  COALESCE((SELECT json_agg(f.id ORDER BY f.position, f.id) FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo'), '[]') AS photos,
  EXISTS (SELECT 1 FROM order_holds h WHERE h.item_id = i.id AND h.released_at IS NULL AND h.until > now()) AS held`;

async function homeShopSlug() {
  const site = await settings.get('site');
  if (site.storefront === false) return null;
  if (site.homeShop) {
    const b = await db.one('SELECT shop_slug FROM businesses WHERE shop_slug = $1 AND shop_enabled', [site.homeShop]);
    if (b) return b.shop_slug;
  }
  const b = await db.one('SELECT shop_slug FROM businesses WHERE shop_enabled AND shop_slug IS NOT NULL ORDER BY id LIMIT 1');
  return b ? b.shop_slug : null;
}

async function shopBySlug(slug) {
  if (!/^[a-z0-9-]{4,40}$/.test(String(slug))) throw notFound('This shop link is not valid.');
  const b = await db.one('SELECT * FROM businesses WHERE shop_slug = $1', [slug]);
  if (!b || !b.shop_enabled) throw notFound('This shop is closed.');
  return b;
}
const shopLogoFile = (cfg, id) => path.join(cfg.dataDir, 'shoplogos', `${Number(id)}.img`);
const terms = require('../lib/terms');
/* The seller's email and UPI id go only to signed-in shoppers (checkout, invoices); anonymous callers get upiOk (yes/no). */
const shopInfo = (b, cfg, m, user) => ({ slug: b.shop_slug, name: b.name, logo: b.logo_version ? `/api/shop/${b.shop_slug}/logo?v=${b.logo_version}` : null, address: b.address, phone: b.phone, whatsapp: b.whatsapp, chat: b.chat_enabled !== false, currency: b.currency,
  ...(user ? { email: b.email || '', upi: b.upi_id || '' } : {}), upiOk: !!(b.upi_id && String(b.upi_id).trim()),
  note: b.shop_note, url: `${cfg.publicUrl}/shop/${b.shop_slug}`, offer: offers.shopOffer(b), delivery: terms.deliveryOf(b, m && m.deliveryDefault, m && m.freeDeliveryDefault), gst: terms.gstOf(b) });
// price = what the customer pays (after an offer), mrp = the price before it
// a piece held for another customer's order shows as "Reserved" (no order number or customer – nothing private)
const shopItem = ({ _floor, list_mrp: listMrp, ...i }, b) => ({ ...i, ...offers.priced(i.sale_price, i.discount_pct, b, _floor, listMrp), inStock: Number(i.stock) > 0 && !i.held, reserved: Number(i.stock) > 0 && !!i.held,
  stock: Number(i.stock), rating: offers.ratingOf(i.rating), gift: !!i.gift, held: undefined, sale_price: undefined, discount_pct: undefined });

const ORDER_COLS = `o.id, o.number, o.status, o.name, o.phone, o.email, o.address, o.note, o.total, o.items_total, o.created_at, o.updated_at, o.txn_id, o.party_id,
  o.invoiced_at, o.published_at, o.cancel_reason, o.cancelled_at, o.courier, o.tracking_no, o.tracking_url, o.shipped_at, o.delivered_at, t.number AS invoice_number, t.paid, t.credited, t.total - t.paid - t.credited AS due`;
const ITEMS_TEXT = `(SELECT string_agg((x->>'item_name') || ' × ' || rtrim(rtrim(x->>'qty', '0'), '.'), ', ') FROM jsonb_array_elements(o.lines) x)`;

/** Order lines with the first photo of each item (and the item's code). */
async function withPhotos(lines) {
  const ids = [...new Set(lines.map((l) => l.item_id).filter(Boolean))];
  const info = new Map();
  if (ids.length) {
    for (const r of await db.many(`SELECT i.id, i.code, i.unit, i.stock, (SELECT f.id FROM files f WHERE f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo' ORDER BY f.position, f.id LIMIT 1) AS photo
      FROM items i WHERE i.id = ANY($1::bigint[])`, [ids])) info.set(Number(r.id), r);
  }
  return lines.map((l) => { const i = info.get(Number(l.item_id)) || {}; return { ...l, qty: Number(l.qty), rate: Number(l.rate), amount: Number(l.amount), code: i.code || l.code || '', unit: i.unit || '', stock: i.stock === undefined ? null : Number(i.stock), photo: i.photo || null }; });
}

async function invoiceFor(biz, txnId, opts = {}) {
  const txn = opts.txn || await getTxn(biz.id, txnId);
  const s = await settings.all();
  return { txn, buf: await pdf.invoicePdf({ biz, txn, brand: s.branding.appName, logoPath: await branding.brandPath('icon-192.png'), primary: s.theme.primary, draft: !!opts.draft }) };
}

async function notifyStaff(bizId, title, body, link) {
  const staff = await db.many(`SELECT u.id, u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.business_id = $1 AND m.role IN ('owner','manager') AND u.status = 'active'`, [bizId]);
  for (const u of staff) await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,$2,$3,$4,$5)', [u.id, bizId, title, body, link]);
  return staff;
}

const STATUS_TEXT = { new: 'waiting for confirmation', confirmed: 'confirmed', shipped: 'shipped', delivered: 'delivered', cancelled: 'cancelled' };
const pdfName = (n) => `${String(n).replace(/[^A-Za-z0-9_-]+/g, '_')}.pdf`;
const button = (href, text) => `<p><a href="${mailer.esc(href)}" style="display:inline-block;background:#1F4FD8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${mailer.esc(text)}</a></p>`;
const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

/** The home page: every partner's published products together (GET /api/market). */
function marketRoutes(cfg) {
  const r = express.Router();
  const plans = require('../services/plans');
  r.get('/', h(async (req) => {
    limit(req, 'shop:' + req.ip, 240, 60e3);
    const m = await settings.get('market');
    const site = await settings.get('site');
    if (site.storefront === false || m.enabled === false) return { enabled: false };
    const shops = await plans.marketShops();
    if (!shops.length) return { enabled: true, shops: [], items: [], categories: [], subcategories: {} };
    const items = await plans.marketItems(shops, m.order);
    const categories = [...new Set(items.map((i) => i.category).filter(Boolean))].sort();
    const subcategories = {};
    for (const i of items) if (i.category && i.subcategory) { const l = (subcategories[i.category] = subcategories[i.category] || []); if (!l.includes(i.subcategory)) l.push(i.subcategory); }
    for (const k of Object.keys(subcategories)) subcategories[k].sort();
    const s = await settings.all();
    // the curated sections (fair mix across sellers); a failure here never breaks the home page
    const cur = await require('../services/curation').sections(items, shops).catch((e) => { console.error('[curation]', e.message); return { sections: [] }; });
    return {
      enabled: true, order: m.order, name: s.branding.appName, tagline: s.branding.tagline,
      shops: shops.map((b) => ({ ...plans.shopCard(b), chat: b.chat_enabled !== false, whatsapp: b.whatsapp, phone: b.phone, address: b.address })).filter((b) => b.products > 0),
      categories, subcategories, sections: cur.sections,
      items: items.map(({ _biz, _featured, _descLen, ...i }) => i)
    };
  }));
  // plans shown under "Become a partner" (anyone)
  r.get('/plans', h(async () => {
    const m = await settings.get('market');
    if (m.showPlans === false) return { plans: [] };
    return { plans: (await plans.listPlans()).map(({ partners, created_at, commission_pct, ...p }) => ({ ...p, ...(m.showCommission ? { commission_pct } : {}) })) };
  }));
  return r;
}

module.exports = function shopRoutes(cfg) {
  const r = express.Router();

  /* ---- customer: my orders (all shops). The invoice shows only once the business publishes it. ---- */
  async function customerView(o) {
    const out = { id: o.id, number: o.number, status: o.status, name: o.name, phone: o.phone, address: o.address, note: o.note, created_at: o.created_at,
      shop: o.shop, shop_slug: o.shop_slug, currency: o.currency, upi_id: o.upi_id, shop_phone: o.shop_phone, shop_whatsapp: o.shop_whatsapp,
      items_total: Number(o.items_total), total: Number(o.items_total), invoice: null,
      cancel_reason: o.status === 'cancelled' ? o.cancel_reason : null, cancelled_at: o.status === 'cancelled' ? o.cancelled_at : null,
      courier: o.courier || null, tracking_no: o.tracking_no || null, tracking_url: o.tracking_url || null, shipped_at: o.shipped_at || null, delivered_at: o.delivered_at || null };
    if (o.published_at && o.txn_id) {
      const t = await getTxn(o.business_id, o.txn_id);
      out.lines = await withPhotos(t.lines.map((l) => ({ item_id: l.item_id, item_name: l.item_name, qty: l.qty, rate: l.rate, amount: l.amount })));
      out.total = Number(t.total);
      out.invoice = { number: t.number, date: t.date, subtotal: Number(t.subtotal), discount: Number(t.discount), taxes: pdf.taxRows(t), delivery: Number(t.delivery),
        total: Number(t.total), paid: Number(t.paid), credited: Number(t.credited), due: Number(t.due), published_at: o.published_at,
        credit_notes: t.documents.filter((d) => d.kind === 'credit_note' && d.status === 'issued').map((d) => ({ number: d.number, date: d.date, total: Number(d.total) })) };
    } else {
      out.lines = await withPhotos(o.lines || []);
    }
    return out;
  }
  const MY_ORDER = `SELECT o.*, b.name AS shop, b.shop_slug, b.currency, b.upi_id, b.phone AS shop_phone, b.whatsapp AS shop_whatsapp FROM orders o JOIN businesses b ON b.id = o.business_id`;
  /* ---- customer: wishlist on the server (so alerts can reach them) and their message consent ---- */
  r.put('/my/wishlist', requireAuth, h((req) => require('../services/crm').setWishlist(req.user.id, (req.body || {}).keys)));
  r.get('/my/prefs', requireAuth, h(async (req) => {
    const u = await db.one('SELECT marketing_consent, marketing_consent_at FROM users WHERE id = $1', [req.user.id]);
    return { marketingConsent: !!u.marketing_consent, since: u.marketing_consent_at };
  }));
  r.put('/my/prefs', requireAuth, h(async (req) => {
    const on = v.bool((req.body || {}).marketingConsent, false);
    const u = await db.one(`UPDATE users SET marketing_consent = $2, marketing_consent_at = CASE WHEN $2 THEN now() ELSE NULL END WHERE id = $1 RETURNING marketing_consent, marketing_consent_at`, [req.user.id, on]);
    return { marketingConsent: !!u.marketing_consent, since: u.marketing_consent_at };
  }));
  r.get('/my/orders', requireAuth, h(async (req) => {
    const rows = await db.many(`${MY_ORDER} WHERE o.user_id = $1 ORDER BY o.id DESC LIMIT 200`, [req.user.id]);
    const out = [];
    for (const o of rows) out.push(await customerView(o));
    return out;
  }));
  r.get('/my/orders/:id', requireAuth, h(async (req) => {
    const o = await db.one(`${MY_ORDER} WHERE o.id = $1 AND o.user_id = $2`, [v.id(req.params.id), req.user.id]);
    if (!o) throw notFound('Order not found.');
    return customerView(o);
  }));
  r.get('/my/orders/:id/pdf', requireAuth, h(async (req, res) => {
    const o = await db.one('SELECT * FROM orders WHERE id = $1 AND user_id = $2', [v.id(req.params.id), req.user.id]);
    if (!o) throw notFound('Order not found.');
    if (!o.txn_id || !o.published_at) throw notFound('The invoice is not ready yet. You will get an email when the shop confirms your order.');
    const biz = await db.one('SELECT * FROM businesses WHERE id = $1', [o.business_id]);
    const { txn, buf } = await invoiceFor(biz, o.txn_id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${pdfName(txn.number)}"`);
    res.end(buf);
  }));

  /* ---- public shop ---- */
  // the shop shown on the website's home page: chosen by the admin, else the first business with an open shop
  r.get('/', h(async () => ({ slug: await homeShopSlug() })));

  r.get('/:slug', h(async (req) => {
    limit(req, 'shop:' + req.ip, 240, 60e3);
    const b = await shopBySlug(req.params.slug);
    const where = ['i.business_id = $1', 'i.active', 'i.in_shop']; const p = [b.id];
    if (req.query.q) { p.push('%' + String(req.query.q).trim().toLowerCase().slice(0, 80) + '%'); where.push(`(lower(i.name) LIKE $${p.length} OR lower(i.code) LIKE $${p.length} OR lower(i.country) LIKE $${p.length} OR lower(i.serial_no) LIKE $${p.length})`); }
    if (req.query.category) { p.push(String(req.query.category).slice(0, 60)); where.push(`c.name = $${p.length}`); }
    const items = await db.many(`SELECT ${SHOP_ITEM} FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE ${where.join(' AND ')}
      ORDER BY (i.stock > 0) DESC, i.id DESC LIMIT 2000`, p);
    const categories = (await db.many(`SELECT DISTINCT c.name FROM items i JOIN categories c ON c.id = i.category_id WHERE i.business_id = $1 AND i.active AND i.in_shop ORDER BY c.name`, [b.id])).map((x) => x.name);
    // sub categories per category, only those that have published items
    const subRows = await db.many(`SELECT DISTINCT c.name AS cat, sc.name AS sub FROM items i JOIN categories c ON c.id = i.category_id JOIN categories sc ON sc.id = i.subcategory_id
      WHERE i.business_id = $1 AND i.active AND i.in_shop ORDER BY 1, 2`, [b.id]);
    const subcategories = {};
    for (const x of subRows) (subcategories[x.cat] = subcategories[x.cat] || []).push(x.sub);
    return { shop: shopInfo(b, cfg, await settings.get('market'), req.user), categories, subcategories, items: items.map((i) => shopItem(i, b)) };
  }));

  r.get('/:slug/items/:id', h(async (req) => {
    limit(req, 'shop:' + req.ip, 240, 60e3);
    const b = await shopBySlug(req.params.slug);
    const it = await db.one(`SELECT ${SHOP_ITEM} FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE i.business_id = $1 AND i.id = $2 AND i.active AND i.in_shop`, [b.id, v.id(req.params.id)]);
    if (!it) throw notFound('This product is no longer available.');
    return { shop: shopInfo(b, cfg, await settings.get('market'), req.user), item: shopItem(it, b) };
  }));

  // the partner's shop logo (Business details → Shop logo)
  r.get('/:slug/logo', h(async (req, res) => {
    const b = await shopBySlug(req.params.slug);
    const f = shopLogoFile(cfg, b.id);
    if (!b.logo_version || !fs.existsSync(f)) throw notFound();
    const buf = fs.readFileSync(f);
    res.setHeader('Content-Type', buf[0] === 0x89 ? 'image/png' : buf.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.end(buf);
  }));

  r.get('/:slug/photo/:fileId', h(async (req, res) => {
    limit(req, 'shopimg:' + req.ip, 900, 60e3);
    const b = await shopBySlug(req.params.slug);
    const f = await db.one(`SELECT f.* FROM files f JOIN items i ON i.id = f.owner_id AND f.owner_type = 'item'
      WHERE f.id = $1 AND f.business_id = $2 AND f.kind = 'photo' AND i.active AND i.in_shop`, [v.id(req.params.fileId), b.id]);
    if (!f) throw notFound();
    // ?w=… a screen-size copy as AVIF / WebP / JPEG (the uploaded photo is untouched); ?full=1 the photo as uploaded (zoom);
    // no size: a small (320 px) copy, never the whole camera photo
    let p = null; let mime = null;
    const full = req.query.full === '1';
    const w = full ? 0 : Number(req.query.w) || 320;
    if (!full && /^image\/(jpeg|png|webp)$/.test(f.mime)) {
      const fmt = imgsize.formatFor(req.headers.accept);
      p = await imgsize.sized(f.path, w, fmt);
      if (p) mime = imgsize.MIME[fmt];
      res.setHeader('Vary', 'Accept');
    }
    const sizedCopy = !!p;
    if (!p) {
      // no copy could be made: the small thumbnail for small sizes, else the photo as uploaded
      const useFull = full || w > 480 || !f.thumb_path;
      p = files.abs(useFull ? f.path : f.thumb_path);
      mime = useFull ? f.mime : ({ '.png': 'image/png', '.webp': 'image/webp' }[path.extname(p)] || 'image/jpeg');
    }
    if (!fs.existsSync(p)) throw notFound();
    res.setHeader('Content-Type', mime);
    // a sized copy and the original never change (a new photo gets a new id): cache for a year; the fallback only a day
    res.setHeader('Cache-Control', sizedCopy || full ? 'public, max-age=31536000, immutable' : 'public, max-age=86400');
    res.setHeader('X-Image-Size', sizedCopy ? String(imgsize.pick(w)) : full ? 'original' : 'fallback');
    await new Promise((resolve, reject) => { const s = fs.createReadStream(p); s.on('error', reject); s.on('end', resolve); s.pipe(res); });
  }));

  /* ---- place an order: it waits for the business to confirm it and make the invoice ---- */
  r.post('/:slug/orders', requireAuth, h(async (req) => {
    limit(req, 'order:' + req.user.id, 20, 60 * 60e3, 'Too many orders in a short time. Please try again later.');
    const b = await shopBySlug(req.params.slug);
    const body = req.body || {};
    const raw = Array.isArray(body.lines) ? body.lines : [];
    if (!raw.length) throw bad('Your cart is empty.');
    if (raw.length > 100) throw bad('Too many products in one order (max 100).');
    const name = v.str(body.name, { field: 'Name', max: 120, required: true });
    const phone = v.str(body.phone, { field: 'Mobile number', max: 20, required: true });
    if (!/^[+\d][\d\s-]{6,18}$/.test(phone)) throw bad('Enter a valid mobile number.');
    const address = v.str(body.address, { field: 'Address', max: 500, required: true });
    const note = v.str(body.note, { field: 'Note', max: 500 });
    const order = await db.tx(async (c) => {
      const per = new Map();
      for (const l of raw) {
        const id = v.id(l.itemId, 'item'); const qty = v.num(l.qty, { field: 'Quantity', min: 1, max: 10000, int: true, required: true });
        per.set(id, (per.get(id) || 0) + qty);
      }
      const lines = []; const usedOffers = [];
      const early = Number((await settings.get('site')).earlyAccessHours) || 0; let tierOk = null;
      for (const [id, qty] of per) {
        const it = await c.one(`SELECT i.id, i.code, i.name, i.sale_price, i.discount_pct, i.mrp, i.stock, i.listed_at, ${offers.FLOOR_SQL} FROM items i WHERE i.business_id = $1 AND i.id = $2 AND i.active AND i.in_shop FOR UPDATE OF i`, [b.id, id]);
        if (!it) throw bad('A product in your cart is no longer available. Please remove it.', { code: 'UNAVAILABLE', itemId: id });
        await holds.assertFree(c, id, null, { forShop: true });
        if (Number(it.stock) < qty) throw bad(Number(it.stock) > 0 ? `Only ${Number(it.stock)} of "${it.name}" left.` : `"${it.name}" is sold out.`, { code: 'STOCK', itemId: id, stock: Number(it.stock) });
        const rate = offers.priced(it.sale_price, it.discount_pct, b, it._floor, it.mrp).price;
        // early access: a newly listed piece can be ordered first by loyal collectors (Admin sets the hours; 0 = off)
        if (early > 0 && it.listed_at && Date.now() - new Date(it.listed_at).getTime() < early * 3600e3) {
          if (tierOk === null) tierOk = (await require('../services/collector').status(req.user.id)).earlyAccess;
          if (!tierOk) throw bad(`"${it.name}" is new: loyal collectors can order it first. It opens to everyone ${new Date(new Date(it.listed_at).getTime() + early * 3600e3).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}.`, { code: 'EARLY', itemId: id });
        }
        // an offer the seller accepted (or a counter the buyer took): that price for one piece
        const off = await require('./collector').acceptedOffer(c, req.user.id, id);
        if (off && Number(off.amount) < rate) {
          usedOffers.push(Number(off.id));
          lines.push({ item_id: Number(it.id), code: it.code, item_name: it.name, qty: 1, rate: Number(off.amount), amount: v.round2(Number(off.amount)), offer_id: Number(off.id) });
          if (qty > 1) lines.push({ item_id: Number(it.id), code: it.code, item_name: it.name, qty: qty - 1, rate, amount: v.round2((qty - 1) * rate) });
          continue;
        }
        lines.push({ item_id: Number(it.id), code: it.code, item_name: it.name, qty, rate, amount: v.round2(qty * rate) });
      }
      const total = v.round2(lines.reduce((s, l) => s + l.amount, 0));
      // customer party for this business, linked to the account
      let party = await c.one('SELECT id FROM parties WHERE business_id = $1 AND user_id = $2 ORDER BY id LIMIT 1', [b.id, req.user.id]);
      if (!party) party = await c.one(`SELECT id FROM parties WHERE business_id = $1 AND user_id IS NULL AND email <> '' AND lower(email) = lower($2) ORDER BY id LIMIT 1`, [b.id, req.user.email]);
      if (party) await c.q(`UPDATE parties SET user_id = $2, phone = CASE WHEN phone = '' THEN $3 ELSE phone END, address = CASE WHEN address = '' THEN $4 ELSE address END, active = true, updated_at = now() WHERE id = $1`, [party.id, req.user.id, phone, address]);
      else party = await c.one(`INSERT INTO parties(business_id, type, name, phone, email, address, user_id, notes) VALUES ($1,'customer',$2,$3,$4,$5,$6,'Online shop customer') RETURNING id`, [b.id, name, phone, req.user.email, address, req.user.id]);
      const orderNo = 'ORD-' + String(await nextNumber(c, b.id, 'order')).padStart(4, '0');
      const created = await c.one(`INSERT INTO orders(business_id, number, user_id, party_id, name, phone, email, address, note, total, items_total, lines)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11) RETURNING *`, [b.id, orderNo, req.user.id, party.id, name, phone, req.user.email, address, note, total, JSON.stringify(lines)]);
      await holds.hold(c, b.id, created.id, lines); // its one-off pieces wait for it
      if (usedOffers.length) await c.q(`UPDATE item_offers SET status = 'used', order_id = $2 WHERE id = ANY($1::bigint[])`, [usedOffers, created.id]);
      return created;
    });
    // keep the customer's details for the next order: a new address goes into their address book (the first one becomes
    // the default, which also fills users.address); a full book (10) is left as it is
    await db.q(`UPDATE users SET name = CASE WHEN name = '' THEN $2 ELSE name END, phone = CASE WHEN phone = '' THEN $3 ELSE phone END WHERE id = $1`, [req.user.id, name, phone]);
    if (address) {
      await db.tx(async (c) => {
        const book = await c.many('SELECT address FROM user_addresses WHERE user_id = $1', [req.user.id]);
        if (!book.some((x) => x.address.trim().toLowerCase() === address.trim().toLowerCase()) && book.length < 10) {
          await c.q(`INSERT INTO user_addresses (user_id, label, name, phone, address, is_default) VALUES ($1, $2, $3, $4, $5, $6)`, [req.user.id, book.length ? '' : 'Home', name, phone, address, !book.length]);
        }
        await c.q(`UPDATE users SET address = COALESCE((SELECT address FROM user_addresses WHERE user_id = $1 ORDER BY is_default DESC, id LIMIT 1), $2) WHERE id = $1`, [req.user.id, address]);
      });
    }
    await activity.log({ ...req, biz: b }, 'order.create', order.number, `${order.total} by ${req.user.email}`);
    const money = (n) => pdf.money(n, b.currency);
    const lines = order.lines;
    const itemsText = lines.map((l) => `${l.item_name} × ${l.qty}`).join(', ');
    const staff = await notifyStaff(b.id, `🛒 New order ${order.number} – please confirm`, `${name} (${phone}) · ${money(order.total)} · ${itemsText}`.slice(0, 500), `/orders/${order.id}`);
    // emails (an email failure never cancels the order)
    let emailed = false;
    try {
      const rows = lines.map((l) => `<tr><td style="padding:6px 0">${mailer.esc(l.item_name)} × ${l.qty}</td><td align="right">${mailer.esc(money(l.amount))}</td></tr>`).join('');
      const table = `<table width="100%" style="border-collapse:collapse;font-size:14px">${rows}<tr><td style="border-top:1px solid #e3e7ee;padding-top:8px"><b>Items total</b></td><td align="right" style="border-top:1px solid #e3e7ee;padding-top:8px"><b>${mailer.esc(money(order.total))}</b></td></tr></table>`;
      const html = await mailer.layout(`Order ${order.number} received`, `<p>Namaste ${mailer.esc(name)}, thank you for your order at <b>${mailer.esc(b.name)}</b>.</p>${table}
        <p><b>Waiting for confirmation.</b> ${mailer.esc(b.name)} will check the order and send you the invoice (with GST and delivery charges, if any). You will get an email then.</p>
        <p>Delivery to: ${mailer.esc(address)}</p>${button(cfg.publicUrl + '/my-orders', 'See my orders')}
        <p style="color:#6b7280;font-size:13px">${mailer.esc(b.name)}${b.phone ? ' · ' + mailer.esc(b.phone) : ''}</p>`);
      await mailer.send({ to: req.user.email, subject: `Order ${order.number} received – ${b.name}`, html, text: `Order ${order.number} received (${money(order.total)}). Waiting for confirmation; the invoice will follow.` });
      emailed = true;
      const to = [...new Set([b.email, ...staff.map((s) => s.email)].filter(Boolean))];
      if (to.length) {
        const shtml = await mailer.layout(`New order ${order.number}`, `<p><b>${mailer.esc(name)}</b> (${mailer.esc(phone)}, ${mailer.esc(req.user.email)}) placed an order. It is <b>waiting for your confirmation</b>.</p>
          ${table}<p>Address: ${mailer.esc(address)}${note ? '<br>Note: ' + mailer.esc(note) : ''}</p>
          <p>Open the order, make the invoice (GST, delivery charge), check the preview and publish it. The customer sees the invoice only after you publish it.</p>
          ${button(cfg.publicUrl + '/orders/' + order.id, 'Open the order')}`);
        await mailer.send({ to: to.join(', '), subject: `🛒 New order ${order.number} – ${money(order.total)} – please confirm`, html: shtml, text: `New order ${order.number} from ${name} (${phone}). Items total ${money(order.total)}. Please confirm it and make the invoice.` });
      }
    } catch (e) { console.error('[order] email failed:', e.message); }
    return { id: order.id, number: order.number, status: order.status, total: Number(order.total), emailed, shop: b.name, currency: b.currency };
  }));

  return r;
};

/** Business side: /api/orders */
module.exports.orderRoutes = function orderRoutes(cfg) {
  const r = express.Router();

  async function loadOrder(req, id, c = db) {
    const o = await c.one(`SELECT * FROM orders WHERE business_id = $1 AND id = $2${c === db ? '' : ' FOR UPDATE'}`, [req.biz.id, id]);
    if (!o) throw notFound('Order not found.');
    return o;
  }

  /** Invoice form → bill lines and totals (nothing saved). */
  async function invoiceDraft(c, req, o, body, oldTxn) {
    const raw = Array.isArray(body.lines) ? body.lines : [];
    if (!raw.length) throw bad('Add at least one item to the invoice.');
    if (raw.length > 200) throw bad('Too many lines (max 200).');
    const lines = [];
    for (const [i, l] of raw.entries()) {
      const itemId = v.id(l.itemId, 'item');
      const qty = v.round3(v.num(l.qty, { field: `Line ${i + 1} quantity`, min: 0.001, required: true }));
      const rate = v.round2(v.num(l.rate, { field: `Line ${i + 1} rate`, min: 0, required: true }));
      const it = await c.one('SELECT id, name, code, unit, cost_price FROM items WHERE business_id = $1 AND id = $2', [req.biz.id, itemId]);
      if (!it) throw bad(`Line ${i + 1}: this item no longer exists.`);
      lines.push({ item_id: Number(it.id), item_name: it.name, code: it.code, unit: it.unit, qty, rate, cost: Number(it.cost_price), amount: v.round2(qty * rate), position: i });
    }
    const paid = oldTxn ? Math.min(Number(oldTxn.paid), 1e15) : 0;
    const t = totals(lines, { ...body, paid: 0 });
    t.paid = Math.min(paid, t.total);
    const notes = body.notes === undefined ? `Online order ${o.number}${o.note ? ' — ' + o.note : ''}\nDeliver to: ${o.address} · ${o.phone}` : v.str(body.notes, { field: 'Notes', max: 1000 });
    return { lines, t, notes };
  }

  r.get('/', requireBiz('viewer'), h((req) => {
    const where = ['o.business_id = $1']; const p = [req.biz.id];
    if (req.query.status) { p.push(v.oneOf(req.query.status, Object.keys(STATUS_TEXT))); where.push(`o.status = $${p.length}`); }
    if (req.query.q) { p.push('%' + String(req.query.q).trim().toLowerCase().slice(0, 80) + '%'); where.push(`(lower(o.number) LIKE $${p.length} OR lower(o.name) LIKE $${p.length} OR o.phone LIKE $${p.length})`); }
    const lim = Math.max(1, Math.min(Number(req.query.limit) || 1000, 1000));
    return db.many(`SELECT ${ORDER_COLS}, ${ITEMS_TEXT} AS items
      FROM orders o LEFT JOIN txns t ON t.id = o.txn_id WHERE ${where.join(' AND ')} ORDER BY o.id DESC LIMIT ${lim}`, p);
  }));

  r.get('/stats', requireBiz('viewer'), h(async (req) => {
    const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
    const B = req.biz.id;
    const [views, orders, top, daily] = await Promise.all([
      db.one(`SELECT count(*)::int AS views, count(DISTINCT visitor)::int AS visitors FROM page_views WHERE business_id = $1 AND day > CURRENT_DATE - $2::int`, [B, days]),
      db.one(`SELECT count(*)::int AS orders, COALESCE(sum(total) FILTER (WHERE status <> 'cancelled'), 0) AS amount, count(*) FILTER (WHERE status = 'new')::int AS pending,
        count(DISTINCT user_id)::int AS customers FROM orders WHERE business_id = $1 AND created_at > now() - ($2::int || ' days')::interval`, [B, days]),
      db.many(`SELECT pv.item_id, i.name, i.code, count(*)::int AS views FROM page_views pv JOIN items i ON i.id = pv.item_id WHERE pv.business_id = $1 AND pv.day > CURRENT_DATE - $2::int AND pv.item_id IS NOT NULL
        GROUP BY pv.item_id, i.name, i.code ORDER BY views DESC LIMIT 10`, [B, days]),
      db.many(`SELECT d::date AS day, (SELECT count(DISTINCT visitor)::int FROM page_views WHERE business_id = $1 AND day = d::date) AS visitors,
        (SELECT count(*)::int FROM orders WHERE business_id = $1 AND created_at::date = d::date) AS orders
        FROM generate_series(CURRENT_DATE - ($2::int - 1), CURRENT_DATE, interval '1 day') d ORDER BY d`, [B, days])
    ]);
    return { days, ...views, ...orders, topItems: top, daily, shopUrl: `${cfg.publicUrl}/shop/${req.biz.shop_slug}`, shopEnabled: req.biz.shop_enabled };
  }));

  r.get('/:id', requireBiz('viewer'), h(async (req) => {
    const o = await db.one(`SELECT ${ORDER_COLS} FROM orders o LEFT JOIN txns t ON t.id = o.txn_id WHERE o.business_id = $1 AND o.id = $2`, [req.biz.id, v.id(req.params.id)]);
    if (!o) throw notFound('Order not found.');
    const raw = await db.one('SELECT lines FROM orders WHERE id = $1', [o.id]);
    o.ordered = await withPhotos(raw.lines || []);
    o.invoice = o.txn_id ? await getTxn(req.biz.id, o.txn_id) : null;
    o.holds = await holds.ofOrder(db, o.id);
    o.lines = o.invoice ? await withPhotos(o.invoice.lines.map((l) => ({ item_id: l.item_id, item_name: l.item_name, qty: l.qty, rate: l.rate, amount: l.amount }))) : o.ordered;
    if (o.invoice) o.invoice.taxes = pdf.taxRows(o.invoice);
    const biz = await db.one('SELECT delivery_charge, free_delivery_above, delivery_time, gst_percent, gst_included FROM businesses WHERE id = $1', [req.biz.id]);
    const mk = await settings.get('market');
    o.terms = { delivery: terms.deliveryOf(biz, mk.deliveryDefault, mk.freeDeliveryDefault), gst: terms.gstOf(biz) };
    return o;
  }));

  /** PDF of the invoice form as it is now (nothing saved), marked PREVIEW. */
  r.post('/:id/invoice/preview', requireBiz('staff'), h(async (req, res) => {
    const o = await loadOrder(req, v.id(req.params.id));
    const old = o.txn_id ? await db.one('SELECT * FROM txns WHERE id = $1', [o.txn_id]) : null;
    const { lines, t, notes } = await invoiceDraft(db, req, o, req.body || {}, old);
    const party = o.party_id ? await db.one('SELECT gstin FROM parties WHERE id = $1', [o.party_id]) : null;
    const txn = { type: 'sale', number: old ? old.number : `${req.biz.invoice_prefix}(new)`, date: old ? old.date : istToday(), payment_mode: 'online order',
      party_name: o.name, party_address: o.address, party_phone: o.phone, party_gstin: party ? party.gstin : '', lines, notes, ...t };
    const { buf } = await invoiceFor(req.biz, null, { txn, draft: true });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${pdfName(o.number + '-preview')}"`);
    res.end(buf);
  }));

  /** Make (or remake) the invoice: a sale bill, stock goes down. It stays hidden from the customer until it is published. */
  r.post('/:id/invoice', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    const body = req.body || {};
    const o = await db.tx(async (c) => {
      const o = await loadOrder(req, id, c);
      if (o.status === 'cancelled') throw bad('This order was cancelled.');
      const old = o.txn_id ? await c.one('SELECT * FROM txns WHERE id = $1 FOR UPDATE', [o.txn_id]) : null;
      if (old && req.role === 'staff') throw forbidden('Only a manager or the owner can change an invoice that was already made.');
      if (old && o.published_at && req.biz.lock_invoices) throw conflict(`Invoice ${old.number} is issued and locked. Make a credit note to correct it.`);
      const { lines, t, notes } = await invoiceDraft(c, req, o, body, old);
      let txnId;
      if (old) {
        const oldLines = await c.many('SELECT item_id, qty FROM txn_lines WHERE txn_id = $1', [old.id]);
        await applyStock(c, req.biz.id, 'sale', oldLines, -1, { allowNegative: true });
        await c.q('DELETE FROM txn_lines WHERE txn_id = $1', [old.id]);
        await c.q(`UPDATE txns SET subtotal=$2, discount_type=$3, discount_value=$4, discount=$5, tax_percent=$6, tax=$7, tax_type=$8, delivery=$9, total=$10, paid=$11, notes=$12, party_name=$13, updated_at=now() WHERE id=$1`,
          [old.id, t.subtotal, t.discount_type, t.discount_value, t.discount, t.tax_percent, t.tax, t.tax_type, t.delivery, t.total, t.paid, notes, o.name]);
        txnId = old.id;
      } else {
        const number = req.biz.invoice_prefix + String(await nextNumber(c, req.biz.id, 'sale')).padStart(4, '0');
        txnId = (await c.one(`INSERT INTO txns(business_id, type, number, date, party_id, party_name, subtotal, discount_type, discount_value, discount, tax_percent, tax, tax_type, delivery, total, paid, payment_mode, notes, created_by)
          VALUES ($1,'sale',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,0,'online order',$15,$16) RETURNING id`,
        [req.biz.id, number, istToday(), o.party_id, o.name, t.subtotal, t.discount_type, t.discount_value, t.discount, t.tax_percent, t.tax, t.tax_type, t.delivery, t.total, notes, req.user.id])).id;
      }
      for (const l of lines) {
        await c.q('INSERT INTO txn_lines(txn_id, item_id, item_name, qty, rate, cost, amount, position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [txnId, l.item_id, l.item_name, l.qty, l.rate, l.cost, l.amount, l.position]);
      }
      await applyStock(c, req.biz.id, 'sale', lines, 1, { allowNegative: v.bool(body.allowNegative), orderId: id });
      await holds.release(c, id, 'invoiced'); // the pieces are sold now
      return c.one(`UPDATE orders SET txn_id = $2, total = $3, invoiced_at = now(), published_at = NULL, updated_at = now() WHERE id = $1 RETURNING *`, [id, txnId, t.total]);
    });
    await activity.log(req, 'order.invoice', o.number, String(o.total));
    return { id: o.id, txn_id: o.txn_id, total: Number(o.total), published: false };
  }));

  /** Show the invoice to the customer (My orders), email it as a PDF and confirm the order. */
  r.post('/:id/invoice/publish', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    const o0 = await loadOrder(req, id);
    if (o0.status === 'cancelled') throw bad('This order was cancelled.');
    if (!o0.txn_id) throw bad('Make the invoice first.');
    const o = await db.one(`UPDATE orders SET published_at = now(), status = CASE WHEN status = 'new' THEN 'confirmed' ELSE status END, updated_at = now() WHERE id = $1 RETURNING *`, [id]);
    await activity.log(req, 'order.publish', o.number, String(o.total));
    let emailed = false;
    const { txn, buf } = await invoiceFor(req.biz, o.txn_id);
    const money = (n) => pdf.money(n, req.biz.currency);
    if (o.user_id) {
      await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,NULL,$2,$3,$4)',
        [o.user_id, `Invoice ${txn.number} for order ${o.number}`, `${req.biz.name} confirmed your order · ${money(txn.total)}`, `/my-orders/${o.id}`]);
    }
    if (o.email && v.bool(req.body && req.body.email, true)) {
      try {
        const upi = req.biz.upi_id ? `<p>Pay by UPI: <b>${mailer.esc(req.biz.upi_id)}</b> (amount ${mailer.esc(money(txn.total - txn.paid))}, note ${mailer.esc(o.number)}).</p>` : '';
        const html = await mailer.layout(`Order ${o.number} confirmed`, `<p>Namaste ${mailer.esc(o.name)}, <b>${mailer.esc(req.biz.name)}</b> has confirmed your order <b>${mailer.esc(o.number)}</b>.</p>
          <p>Invoice <b>${mailer.esc(txn.number)}</b> is attached. Total: <b>${mailer.esc(money(txn.total))}</b>.</p>${upi}
          ${button(cfg.publicUrl + '/my-orders/' + o.id, 'See my order')}`);
        await mailer.send({ to: o.email, subject: `Invoice ${txn.number} – order ${o.number} – ${req.biz.name}`, html, text: `Your order ${o.number} is confirmed. Invoice ${txn.number}, total ${money(txn.total)}, attached.`,
          attachments: [{ filename: pdfName(txn.number), content: buf, contentType: 'application/pdf' }] });
        emailed = true;
      } catch (e) { console.error('[order] invoice email failed:', e.message); }
    }
    return { ok: true, status: o.status, published_at: o.published_at, emailed };
  }));

  /** Delete the invoice: the bill goes, stock comes back, the order waits for a new invoice. */
  r.delete('/:id/invoice', requireBiz('manager'), requireStepUp, h(async (req) => {
    const id = v.id(req.params.id);
    const o = await db.tx(async (c) => {
      const o = await loadOrder(req, id, c);
      if (!o.txn_id) throw bad('This order has no invoice.');
      if (o.published_at && req.biz.lock_invoices) throw conflict('This invoice is issued and locked. Make a credit note to correct it.');
      const lines = await c.many('SELECT item_id, qty FROM txn_lines WHERE txn_id = $1', [o.txn_id]);
      await applyStock(c, req.biz.id, 'sale', lines, -1, { allowNegative: true });
      await c.q('DELETE FROM txns WHERE business_id = $1 AND id = $2', [req.biz.id, o.txn_id]);
      const back = await c.one(`UPDATE orders SET txn_id = NULL, total = items_total, invoiced_at = NULL, published_at = NULL,
        status = CASE WHEN status = 'cancelled' THEN status ELSE 'new' END, updated_at = now() WHERE id = $1 RETURNING *`, [id]);
      if (back.status === 'new') await holds.hold(c, req.biz.id, id, back.lines); // waiting again: its pieces are held again
      return back;
    });
    await activity.log(req, 'order.invoice.delete', o.number, '');
    return { ok: true };
  }));

  r.put('/:id/status', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    const status = v.oneOf(req.body.status, ['confirmed', 'shipped', 'delivered', 'cancelled'], { field: 'Status' });
    const o = await loadOrder(req, id);
    if (o.status === 'cancelled') throw bad('This order was cancelled and cannot be changed.');
    if (status === o.status) return { ok: true, status };
    if (status !== 'cancelled' && !o.published_at) throw bad('Make the invoice and publish it first. Publishing confirms the order.');
    const reason = status === 'cancelled' ? v.str(req.body.reason, { field: 'Reason', max: 300 }) || null : null;
    if (status === 'cancelled') {
      if (req.role === 'staff') throw forbidden('Only a manager or the owner can cancel an order.');
      if (req.biz.lock_invoices && o.txn_id && o.published_at) {
        const t = await db.one('SELECT number, total, credited FROM txns WHERE id = $1', [o.txn_id]);
        if (Number(t.credited) < Number(t.total) - 0.004) throw conflict(`Invoice ${t.number} is issued and locked. Make a credit note for the full amount first, then cancel the order.`);
        await db.tx(async (c) => {
          await c.q(`UPDATE orders SET status = 'cancelled', cancel_reason = $2, cancelled_at = now(), updated_at = now() WHERE id = $1`, [id, reason]);
          await holds.release(c, id, 'cancelled');
        });
        await activity.log(req, 'order.cancelled', o.number, reason || '');
        await tellCustomer(req, o, status, reason);
        return { ok: true, status };
      }
      await db.tx(async (c) => {
        if (o.txn_id) {
          const lines = await c.many('SELECT item_id, qty FROM txn_lines WHERE txn_id = $1', [o.txn_id]);
          await applyStock(c, req.biz.id, 'sale', lines, -1, { allowNegative: true });
          await c.q('DELETE FROM txns WHERE business_id = $1 AND id = $2', [req.biz.id, o.txn_id]);
        }
        await c.q(`UPDATE orders SET status = 'cancelled', txn_id = NULL, published_at = NULL, invoiced_at = NULL, cancel_reason = $2, cancelled_at = now(), updated_at = now() WHERE id = $1`, [id, reason]);
        await holds.release(c, id, 'cancelled');
      });
    } else {
      const courier = status === 'shipped' ? v.str(req.body.courier, { field: 'Courier', max: 60 }) || null : null;
      const trackingNo = status === 'shipped' ? v.str(req.body.trackingNo, { field: 'Tracking number', max: 60 }) || null : null;
      let trackingUrl = status === 'shipped' ? v.str(req.body.trackingUrl, { field: 'Tracking link', max: 300 }) || null : null;
      if (trackingUrl && !/^https:\/\/[^\s]+$/i.test(trackingUrl)) throw bad('The tracking link must start with https://');
      await db.q(`UPDATE orders SET status = $2, updated_at = now(),
          courier = CASE WHEN $2 = 'shipped' THEN $3 ELSE courier END, tracking_no = CASE WHEN $2 = 'shipped' THEN $4 ELSE tracking_no END,
          tracking_url = CASE WHEN $2 = 'shipped' THEN $5 ELSE tracking_url END,
          shipped_at = CASE WHEN $2 = 'shipped' THEN now() ELSE shipped_at END, delivered_at = CASE WHEN $2 = 'delivered' THEN now() ELSE delivered_at END
        WHERE id = $1`, [id, status, courier, trackingNo, trackingUrl]);
      if (status === 'shipped' && (courier || trackingNo)) o.tracking = [courier, trackingNo && `tracking number ${trackingNo}`, trackingUrl].filter(Boolean).join(' · ');
    }
    await activity.log(req, 'order.' + status, o.number, reason || '');
    await tellCustomer(req, o, status, reason || o.tracking || null);
    return { ok: true, status };
  }));

  /** A cancelled order is opened again: it waits for a new invoice, as when it was placed. */
  r.post('/:id/reopen', requireBiz('manager'), h(async (req) => {
    const id = v.id(req.params.id);
    const o = await loadOrder(req, id);
    if (o.status !== 'cancelled') throw bad('Only a cancelled order can be reopened.');
    const held = await db.tx(async (c) => {
      await c.q(`UPDATE orders SET status = 'new', cancel_reason = NULL, cancelled_at = NULL, updated_at = now() WHERE id = $1`, [id]);
      return holds.hold(c, req.biz.id, id, o.lines);
    });
    await activity.log(req, 'order.reopened', o.number, '');
    await tellCustomer(req, o, 'new', null);
    return { ok: true, status: 'new', held: held.held, notHeld: held.skipped };
  }));

  /** Hold the order's pieces again for the set number of days (after the hold ran out, or to give more time). */
  r.post('/:id/hold', requireBiz('manager'), h(async (req) => {
    const id = v.id(req.params.id);
    const out = await db.tx(async (c) => {
      const o = await loadOrder(req, id, c);
      if (o.status !== 'new' || o.txn_id) throw bad('Only an order that waits for its invoice holds pieces.');
      return holds.hold(c, req.biz.id, id, o.lines);
    });
    await activity.log(req, 'order.hold', String(id), `${out.held.length} held, ${out.skipped.length} not`);
    return { held: out.held, notHeld: out.skipped, days: out.days, holds: await holds.ofOrder(db, id) };
  }));

  async function tellCustomer(req, o, status, reason) {
    if (o.user_id) {
      if (o.email && v.bool(req.body.notify, true)) {
        try {
          const html = await mailer.layout(`Order ${o.number} ${STATUS_TEXT[status]}`, `<p>Namaste ${mailer.esc(o.name)}, your order <b>${mailer.esc(o.number)}</b> at <b>${mailer.esc(req.biz.name)}</b> is now <b>${STATUS_TEXT[status]}</b>.</p>
            ${reason ? `<p>Reason: ${mailer.esc(reason)}</p>` : ''}
            ${button(cfg.publicUrl + '/my-orders/' + o.id, 'See my order')}`);
          await mailer.send({ to: o.email, subject: `Order ${o.number} ${STATUS_TEXT[status]} – ${req.biz.name}`, html, text: `Your order ${o.number} is now ${STATUS_TEXT[status]}.${reason ? ' Reason: ' + reason : ''}` });
        } catch (e) { /* email is optional */ }
      }
      await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,NULL,$2,$3,$4)', [o.user_id, `Order ${o.number} ${STATUS_TEXT[status]}`, reason ? `${req.biz.name}: ${reason}` : req.biz.name, `/my-orders/${o.id}`]);
    }
  }

  return r;
};
module.exports.homeShopSlug = homeShopSlug;
module.exports.marketRoutes = marketRoutes;
module.exports.shopLogoFile = shopLogoFile;
