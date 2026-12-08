'use strict';
/**
 * Online shop.
 *  - Anyone can see a business's shop and product pages: /api/shop/:slug, /api/shop/:slug/items/:id (active items marked "show in shop").
 *  - A signed-in customer can order: the order becomes a sale bill (stock goes down), the business gets a notification + email,
 *    and the customer gets an email with the invoice PDF.
 *  - The business manages orders under /api/orders.
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, forbidden } = require('../lib/errors');
const { requireAuth, requireBiz, limit } = require('../middleware');
const activity = require('../services/activity');
const files = require('../services/files');
const settings = require('../services/settings');
const branding = require('../services/branding');
const mailer = require('../services/mailer');
const pdf = require('../services/pdf');
const { nextNumber } = require('../services/business');
const { getTxn, applyStock } = require('./txns');

const SHOP_ITEM = `i.id, i.code, i.name, i.description, i.sale_price, i.stock, i.unit, c.name AS category, i.region, i.country, i.denomination,
  i.year_series, i.governor, i.serial_no, i.fancy_type, i.grade,
  COALESCE((SELECT json_agg(f.id ORDER BY f.id) FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo'), '[]') AS photos`;

async function shopBySlug(slug) {
  if (!/^[a-z0-9-]{4,40}$/.test(String(slug))) throw notFound('This shop link is not valid.');
  const b = await db.one('SELECT * FROM businesses WHERE shop_slug = $1', [slug]);
  if (!b || !b.shop_enabled) throw notFound('This shop is closed.');
  return b;
}
const shopInfo = (b, cfg) => ({ slug: b.shop_slug, name: b.name, address: b.address, phone: b.phone, whatsapp: b.whatsapp, email: b.email, currency: b.currency,
  note: b.shop_note, upi: b.upi_id, url: `${cfg.publicUrl}/shop/${b.shop_slug}` });
const shopItem = (i) => ({ ...i, price: i.sale_price, inStock: Number(i.stock) > 0, stock: Number(i.stock), sale_price: undefined });

const ORDER_COLS = `o.id, o.number, o.status, o.name, o.phone, o.email, o.address, o.note, o.total, o.created_at, o.updated_at, o.txn_id, o.party_id,
  t.number AS invoice_number, t.paid, t.total - t.paid AS due`;

async function orderLines(txnId) {
  if (!txnId) return [];
  return db.many(`SELECT l.item_id, l.item_name, l.qty, l.rate, l.amount, i.code,
    (SELECT f.id FROM files f WHERE f.owner_type = 'item' AND f.owner_id = l.item_id AND f.kind = 'photo' ORDER BY f.id LIMIT 1) AS photo
    FROM txn_lines l LEFT JOIN items i ON i.id = l.item_id WHERE l.txn_id = $1 ORDER BY l.position`, [txnId]);
}

async function invoiceFor(biz, txnId) {
  const txn = await getTxn(biz.id, txnId);
  const s = await settings.all();
  return { txn, buf: await pdf.invoicePdf({ biz, txn, brand: s.branding.appName, logoPath: await branding.brandPath('icon-192.png'), primary: s.theme.primary }) };
}

async function notifyStaff(bizId, title, body, link) {
  const staff = await db.many(`SELECT u.id, u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.business_id = $1 AND m.role IN ('owner','manager') AND u.status = 'active'`, [bizId]);
  for (const u of staff) await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,$2,$3,$4,$5)', [u.id, bizId, title, body, link]);
  return staff;
}

const STATUS_TEXT = { new: 'received', confirmed: 'confirmed', shipped: 'shipped', delivered: 'delivered', cancelled: 'cancelled' };

module.exports = function shopRoutes(cfg) {
  const r = express.Router();

  /* ---- customer: my orders (all shops) ---- */
  r.get('/my/orders', requireAuth, h(async (req) => {
    const rows = await db.many(`SELECT ${ORDER_COLS}, b.name AS shop, b.shop_slug, b.currency, b.upi_id FROM orders o JOIN businesses b ON b.id = o.business_id
      LEFT JOIN txns t ON t.id = o.txn_id WHERE o.user_id = $1 ORDER BY o.id DESC LIMIT 200`, [req.user.id]);
    for (const o of rows) o.lines = await orderLines(o.txn_id);
    return rows;
  }));
  r.get('/my/orders/:id/pdf', requireAuth, h(async (req, res) => {
    const o = await db.one('SELECT * FROM orders WHERE id = $1 AND user_id = $2', [v.id(req.params.id), req.user.id]);
    if (!o || !o.txn_id) throw notFound('Invoice not found.');
    const biz = await db.one('SELECT * FROM businesses WHERE id = $1', [o.business_id]);
    const { txn, buf } = await invoiceFor(biz, o.txn_id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${txn.number.replace(/[^A-Za-z0-9_-]+/g, '_')}.pdf"`);
    res.end(buf);
  }));

  /* ---- public shop ---- */
  r.get('/:slug', h(async (req) => {
    limit(req, 'shop:' + req.ip, 240, 60e3);
    const b = await shopBySlug(req.params.slug);
    const where = ['i.business_id = $1', 'i.active', 'i.in_shop']; const p = [b.id];
    if (req.query.q) { p.push('%' + String(req.query.q).trim().toLowerCase().slice(0, 80) + '%'); where.push(`(lower(i.name) LIKE $${p.length} OR lower(i.code) LIKE $${p.length} OR lower(i.country) LIKE $${p.length} OR lower(i.serial_no) LIKE $${p.length})`); }
    if (req.query.category) { p.push(String(req.query.category).slice(0, 60)); where.push(`c.name = $${p.length}`); }
    const items = await db.many(`SELECT ${SHOP_ITEM} FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE ${where.join(' AND ')}
      ORDER BY (i.stock > 0) DESC, i.id DESC LIMIT 2000`, p);
    const categories = (await db.many(`SELECT DISTINCT c.name FROM items i JOIN categories c ON c.id = i.category_id WHERE i.business_id = $1 AND i.active AND i.in_shop ORDER BY c.name`, [b.id])).map((x) => x.name);
    return { shop: shopInfo(b, cfg), categories, items: items.map(shopItem) };
  }));

  r.get('/:slug/items/:id', h(async (req) => {
    limit(req, 'shop:' + req.ip, 240, 60e3);
    const b = await shopBySlug(req.params.slug);
    const it = await db.one(`SELECT ${SHOP_ITEM} FROM items i LEFT JOIN categories c ON c.id = i.category_id WHERE i.business_id = $1 AND i.id = $2 AND i.active AND i.in_shop`, [b.id, v.id(req.params.id)]);
    if (!it) throw notFound('This product is no longer available.');
    return { shop: shopInfo(b, cfg), item: shopItem(it) };
  }));

  r.get('/:slug/photo/:fileId', h(async (req, res) => {
    limit(req, 'shopimg:' + req.ip, 900, 60e3);
    const b = await shopBySlug(req.params.slug);
    const f = await db.one(`SELECT f.* FROM files f JOIN items i ON i.id = f.owner_id AND f.owner_type = 'item'
      WHERE f.id = $1 AND f.business_id = $2 AND f.kind = 'photo' AND i.active AND i.in_shop`, [v.id(req.params.fileId), b.id]);
    if (!f) throw notFound();
    const full = req.query.full === '1' || !f.thumb_path;
    const p = files.abs(full ? f.path : f.thumb_path);
    if (!fs.existsSync(p)) throw notFound();
    res.setHeader('Content-Type', full ? f.mime : ({ '.png': 'image/png', '.webp': 'image/webp' }[path.extname(p)] || 'image/jpeg'));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    await new Promise((resolve, reject) => { const s = fs.createReadStream(p); s.on('error', reject); s.on('end', resolve); s.pipe(res); });
  }));

  /* ---- place an order ---- */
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
    const out = await db.tx(async (c) => {
      const per = new Map();
      for (const l of raw) {
        const id = v.id(l.itemId, 'item'); const qty = v.num(l.qty, { field: 'Quantity', min: 1, max: 10000, int: true, required: true });
        per.set(id, (per.get(id) || 0) + qty);
      }
      const lines = []; let pos = 0;
      for (const [id, qty] of per) {
        const it = await c.one('SELECT id, name, sale_price, cost_price, stock, unit FROM items WHERE business_id = $1 AND id = $2 AND active AND in_shop FOR UPDATE', [b.id, id]);
        if (!it) throw bad('A product in your cart is no longer available. Please remove it.', { code: 'UNAVAILABLE', itemId: id });
        if (Number(it.stock) < qty) throw bad(Number(it.stock) > 0 ? `Only ${Number(it.stock)} of "${it.name}" left.` : `"${it.name}" is sold out.`, { code: 'STOCK', itemId: id, stock: Number(it.stock) });
        lines.push({ item_id: it.id, item_name: it.name, qty, rate: Number(it.sale_price), cost: Number(it.cost_price), amount: v.round2(qty * Number(it.sale_price)), position: pos++ });
      }
      const total = v.round2(lines.reduce((s, l) => s + l.amount, 0));
      // customer party for this business, linked to the account
      let party = await c.one('SELECT id FROM parties WHERE business_id = $1 AND user_id = $2 ORDER BY id LIMIT 1', [b.id, req.user.id]);
      if (!party) party = await c.one(`SELECT id FROM parties WHERE business_id = $1 AND user_id IS NULL AND email <> '' AND lower(email) = lower($2) ORDER BY id LIMIT 1`, [b.id, req.user.email]);
      if (party) await c.q(`UPDATE parties SET user_id = $2, phone = CASE WHEN phone = '' THEN $3 ELSE phone END, address = CASE WHEN address = '' THEN $4 ELSE address END, active = true, updated_at = now() WHERE id = $1`, [party.id, req.user.id, phone, address]);
      else party = await c.one(`INSERT INTO parties(business_id, type, name, phone, email, address, user_id, notes) VALUES ($1,'customer',$2,$3,$4,$5,$6,'Online shop customer') RETURNING id`, [b.id, name, phone, req.user.email, address, req.user.id]);
      const orderNo = 'ORD-' + String(await nextNumber(c, b.id, 'order')).padStart(4, '0');
      const invNo = b.invoice_prefix + String(await nextNumber(c, b.id, 'sale')).padStart(4, '0');
      const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
      const txn = await c.one(`INSERT INTO txns(business_id, type, number, date, party_id, party_name, subtotal, total, paid, payment_mode, notes, created_by)
        VALUES ($1,'sale',$2,$3,$4,$5,$6,$6,0,'online order',$7,$8) RETURNING id`, [b.id, invNo, today, party.id, name, total, `Online order ${orderNo}${note ? ' — ' + note : ''}\nDeliver to: ${address} · ${phone}`, req.user.id]);
      for (const l of lines) {
        await c.q('INSERT INTO txn_lines(txn_id, item_id, item_name, qty, rate, cost, amount, position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [txn.id, l.item_id, l.item_name, l.qty, l.rate, l.cost, l.amount, l.position]);
      }
      await applyStock(c, b.id, 'sale', lines, 1);
      const order = await c.one(`INSERT INTO orders(business_id, number, user_id, party_id, txn_id, name, phone, email, address, note, total)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [b.id, orderNo, req.user.id, party.id, txn.id, name, phone, req.user.email, address, note, total]);
      return { order, lines, invNo };
    });
    const { order } = out;
    await db.q(`UPDATE users SET name = CASE WHEN name = '' THEN $2 ELSE name END, phone = CASE WHEN phone = '' THEN $3 ELSE phone END WHERE id = $1`, [req.user.id, name, phone]);
    await activity.log({ ...req, biz: b }, 'order.create', order.number, `${order.total} by ${req.user.email}`);
    const money = (n) => pdf.money(n, b.currency);
    const itemsText = out.lines.map((l) => `${l.item_name} × ${l.qty}`).join(', ');
    const staff = await notifyStaff(b.id, `🛒 New order ${order.number}`, `${name} (${phone}) · ${money(order.total)} · ${itemsText}`.slice(0, 500), `/orders/${order.id}`);
    // emails (an email failure never cancels the order)
    let emailed = false;
    try {
      const { txn, buf } = await invoiceFor(b, order.txn_id);
      const rows = out.lines.map((l) => `<tr><td style="padding:6px 0">${mailer.esc(l.item_name)} × ${l.qty}</td><td align="right">${mailer.esc(money(l.amount))}</td></tr>`).join('');
      const upi = b.upi_id ? `<p>Pay by UPI: <b>${mailer.esc(b.upi_id)}</b> (amount ${mailer.esc(money(order.total))}, note ${mailer.esc(order.number)}).</p>` : '';
      const html = await mailer.layout(`Order ${order.number} received`, `<p>Namaste ${mailer.esc(name)}, thank you for your order at <b>${mailer.esc(b.name)}</b>.</p>
        <table width="100%" style="border-collapse:collapse;font-size:14px">${rows}<tr><td style="border-top:1px solid #e3e7ee;padding-top:8px"><b>Total</b></td><td align="right" style="border-top:1px solid #e3e7ee;padding-top:8px"><b>${mailer.esc(money(order.total))}</b></td></tr></table>
        <p>Invoice <b>${mailer.esc(txn.number)}</b> is attached. Delivery to: ${mailer.esc(address)}</p>${upi}
        <p><a href="${mailer.esc(cfg.publicUrl)}/orders" style="display:inline-block;background:#1F4FD8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">See my orders</a></p>
        <p style="color:#6b7280;font-size:13px">${mailer.esc(b.name)}${b.phone ? ' · ' + mailer.esc(b.phone) : ''}</p>`);
      await mailer.send({ to: req.user.email, subject: `Order ${order.number} – ${b.name}`, html, text: `Order ${order.number} received. Total ${money(order.total)}. Invoice ${txn.number} attached.`,
        attachments: [{ filename: `${txn.number.replace(/[^A-Za-z0-9_-]+/g, '_')}.pdf`, content: buf, contentType: 'application/pdf' }] });
      emailed = true;
      const to = [...new Set([b.email, ...staff.map((s) => s.email)].filter(Boolean))];
      if (to.length) {
        const shtml = await mailer.layout(`New order ${order.number}`, `<p><b>${mailer.esc(name)}</b> (${mailer.esc(phone)}, ${mailer.esc(req.user.email)}) placed an order.</p>
          <table width="100%" style="border-collapse:collapse;font-size:14px">${rows}</table><p><b>Total ${mailer.esc(money(order.total))}</b> · Invoice ${mailer.esc(txn.number)}</p>
          <p>Address: ${mailer.esc(address)}${note ? '<br>Note: ' + mailer.esc(note) : ''}</p>
          <p><a href="${mailer.esc(cfg.publicUrl)}/orders/${order.id}" style="display:inline-block;background:#1F4FD8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open the order</a></p>`);
        await mailer.send({ to: to.join(', '), subject: `🛒 New order ${order.number} – ${money(order.total)}`, html: shtml, text: `New order ${order.number} from ${name} (${phone}). Total ${money(order.total)}.` });
      }
    } catch (e) { console.error('[order] email failed:', e.message); }
    return { id: order.id, number: order.number, invoice: out.invNo, total: order.total, emailed, upi: b.upi_id, currency: b.currency, shop: b.name };
  }));

  return r;
};

/** Business side: /api/orders */
module.exports.orderRoutes = function orderRoutes(cfg) {
  const r = express.Router();

  r.get('/', requireBiz('viewer'), h((req) => {
    const where = ['o.business_id = $1']; const p = [req.biz.id];
    if (req.query.status) { p.push(v.oneOf(req.query.status, Object.keys(STATUS_TEXT))); where.push(`o.status = $${p.length}`); }
    return db.many(`SELECT ${ORDER_COLS}, (SELECT string_agg(l.item_name || ' × ' || rtrim(rtrim(l.qty::text, '0'), '.'), ', ' ORDER BY l.position) FROM txn_lines l WHERE l.txn_id = o.txn_id) AS items
      FROM orders o LEFT JOIN txns t ON t.id = o.txn_id WHERE ${where.join(' AND ')} ORDER BY o.id DESC LIMIT 1000`, p);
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
    o.lines = await orderLines(o.txn_id);
    return o;
  }));

  r.put('/:id/status', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    const status = v.oneOf(req.body.status, Object.keys(STATUS_TEXT), { field: 'Status' });
    const o = await db.one('SELECT * FROM orders WHERE business_id = $1 AND id = $2', [req.biz.id, id]);
    if (!o) throw notFound('Order not found.');
    if (o.status === 'cancelled') throw bad('This order was cancelled and cannot be changed.');
    if (status === o.status) return { ok: true };
    if (status === 'cancelled') {
      if (req.role === 'staff') throw forbidden('Only a manager or the owner can cancel an order.');
      await db.tx(async (c) => {
        if (o.txn_id) {
          const lines = await c.many('SELECT item_id, qty FROM txn_lines WHERE txn_id = $1', [o.txn_id]);
          await applyStock(c, req.biz.id, 'sale', lines, -1, { allowNegative: true });
          await c.q('DELETE FROM txns WHERE business_id = $1 AND id = $2', [req.biz.id, o.txn_id]);
        }
        await c.q(`UPDATE orders SET status = 'cancelled', txn_id = NULL, total = total, updated_at = now() WHERE id = $1`, [id]);
      });
    } else {
      await db.q('UPDATE orders SET status = $2, updated_at = now() WHERE id = $1', [id, status]);
    }
    await activity.log(req, 'order.' + status, o.number, '');
    if (o.user_id) {
      if (o.email && v.bool(req.body.notify, true)) {
        try {
          const html = await mailer.layout(`Order ${o.number} ${STATUS_TEXT[status]}`, `<p>Namaste ${mailer.esc(o.name)}, your order <b>${mailer.esc(o.number)}</b> at <b>${mailer.esc(req.biz.name)}</b> is now <b>${STATUS_TEXT[status]}</b>.</p>
            <p><a href="${mailer.esc(cfg.publicUrl)}/orders" style="display:inline-block;background:#1F4FD8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">See my orders</a></p>`);
          await mailer.send({ to: o.email, subject: `Order ${o.number} ${STATUS_TEXT[status]} – ${req.biz.name}`, html, text: `Your order ${o.number} is now ${STATUS_TEXT[status]}.` });
        } catch (e) { /* email is optional */ }
      }
      await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,NULL,$2,$3,$4)', [o.user_id, `Order ${o.number} ${STATUS_TEXT[status]}`, req.biz.name, '/orders']);
    }
    return { ok: true, status };
  }));

  return r;
};
