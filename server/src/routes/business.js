'use strict';
/** Dashboard, business settings, invoice PDFs, team members and activity log. */
const { requireStepUp } = require('../middleware');
const { INVITE_ROLES } = require('../lib/roles');
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, forbidden, conflict } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');
const settings = require('../services/settings');
const branding = require('../services/branding');
const mailer = require('../services/mailer');
const pdf = require('../services/pdf');
const { getTxn } = require('./txns');
const { BALANCE } = require('./parties');

module.exports = function businessRoutes(cfg) {
  const r = express.Router();

  /* ---------------- dashboard ---------------- */
  r.get('/dashboard', requireBiz('viewer'), h(async (req) => {
    const B = req.biz.id;
    const [stock, month, prevMonth, dues, low, reminders, recent, chart, exp, orders] = await Promise.all([
      db.one(`SELECT count(*)::int AS items, COALESCE(sum(stock * cost_price),0) AS value, COALESCE(sum(stock * sale_price),0) AS sale_value,
                count(*) FILTER (WHERE stock <= 0)::int AS out_of_stock FROM items WHERE business_id = $1 AND active`, [B]),
      db.one(`SELECT COALESCE(sum(total) FILTER (WHERE type='sale'),0) AS sales, COALESCE(sum(total) FILTER (WHERE type='purchase'),0) AS purchases,
                count(*) FILTER (WHERE type='sale')::int AS sale_count, count(*) FILTER (WHERE type='purchase')::int AS purchase_count
              FROM txns WHERE business_id = $1 AND date >= date_trunc('month', CURRENT_DATE)`, [B]),
      db.one(`SELECT COALESCE(sum(l.amount),0) - COALESCE(sum(round(l.qty*l.cost,2)),0) AS profit,
                (SELECT COALESCE(sum(discount),0) FROM txns WHERE business_id = $1 AND type='sale' AND date >= date_trunc('month', CURRENT_DATE)) AS discount
              FROM txn_lines l JOIN txns t ON t.id = l.txn_id WHERE t.business_id = $1 AND t.type = 'sale' AND t.date >= date_trunc('month', CURRENT_DATE)`, [B]),
      db.one(`SELECT COALESCE(sum(b) FILTER (WHERE b > 0),0) AS receivable, COALESCE(-sum(b) FILTER (WHERE b < 0),0) AS payable FROM (SELECT ${BALANCE} AS b FROM parties p WHERE p.business_id = $1) x`, [B]),
      db.many(`SELECT id, name, stock, min_stock, unit FROM items WHERE business_id = $1 AND min_stock > 0 AND stock <= min_stock ORDER BY stock - min_stock LIMIT 6`, [B]),
      db.many(`SELECT r.id, r.title, r.due_at, r.amount, p.name AS party_name FROM reminders r LEFT JOIN parties p ON p.id = r.party_id
               WHERE r.business_id = $1 AND r.done_at IS NULL ORDER BY r.due_at LIMIT 5`, [B]),
      db.many(`SELECT id, type, number, date, party_name, total, total - paid - credited AS due FROM txns WHERE business_id = $1 ORDER BY date DESC, id DESC LIMIT 6`, [B]),
      db.many(`SELECT to_char(m, 'YYYY-MM') AS month,
                 COALESCE((SELECT sum(total) FROM txns WHERE business_id = $1 AND type='sale' AND date_trunc('month', date) = m),0) AS sales,
                 COALESCE((SELECT sum(total) FROM txns WHERE business_id = $1 AND type='purchase' AND date_trunc('month', date) = m),0) AS purchases
               FROM generate_series(date_trunc('month', CURRENT_DATE) - interval '5 months', date_trunc('month', CURRENT_DATE), interval '1 month') m ORDER BY m`, [B]),
      db.one(`SELECT COALESCE(sum(amount),0) AS total FROM expenses WHERE business_id = $1 AND date >= date_trunc('month', CURRENT_DATE)`, [B]),
      db.one(`SELECT count(*) FILTER (WHERE status = 'new')::int AS n, count(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
                count(*) FILTER (WHERE status = 'shipped')::int AS shipped, count(*) FILTER (WHERE status = 'delivered' AND created_at >= date_trunc('month', now()))::int AS delivered,
                count(DISTINCT user_id) FILTER (WHERE created_at >= now() - interval '30 days')::int AS buyers30
              FROM orders WHERE business_id = $1`, [B])
    ]);
    const profit = v.round2(prevMonth.profit - prevMonth.discount - exp.total);
    return {
      items: stock.items, stockValue: stock.value, saleValue: stock.sale_value, outOfStock: stock.out_of_stock,
      monthSales: month.sales, monthPurchases: month.purchases, saleCount: month.sale_count, purchaseCount: month.purchase_count,
      monthExpenses: exp.total, monthProfit: profit, receivable: dues.receivable, payable: dues.payable,
      lowStock: low, alerts: (await require('../services/alerts').counts(B)).counts, reminders, recent, chart, newOrders: orders.n, orderCounts: { new: orders.n, confirmed: orders.confirmed, shipped: orders.shipped, delivered: orders.delivered }, buyers30: orders.buyers30, inStock: stock.items - stock.out_of_stock, shopUrl: `${cfg.publicUrl}/shop/${req.biz.shop_slug}`
    };
  }));

  /* ---------------- invoice / voucher PDF ---------------- */
  r.get('/txns/:id/pdf', requireBiz('viewer'), h(async (req, res) => {
    const txn = await getTxn(req.biz.id, v.id(req.params.id));
    const s = await settings.all();
    const buf = await pdf.invoicePdf({ biz: req.biz, txn, brand: s.branding.appName, logoPath: await branding.brandPath('icon-192.png'), primary: s.theme.primary });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${txn.number.replace(/[^A-Za-z0-9_-]+/g, '_')}.pdf"`);
    res.end(buf);
  }));

  /* ---------------- business settings ---------------- */
  r.get('/business', requireBiz('viewer'), h(async (req) => ({ ...req.biz, shop_url: `${cfg.publicUrl}/shop/${req.biz.shop_slug}`, delivery_default: (await settings.get('market')).deliveryDefault })));

  r.put('/business', requireBiz('owner'), h(async (req) => {
    const b = req.body || {};
    const o = {
      name: v.str(b.name, { field: 'Business name', max: 120, required: true }),
      address: v.str(b.address, { field: 'Address', max: 300 }),
      phone: v.str(b.phone, { field: 'Phone', max: 20 }),
      email: v.str(b.email, { field: 'Email', max: 120 }),
      gstin: v.str(b.gstin, { field: 'GSTIN', max: 20 }).toUpperCase(),
      whatsapp: v.str(b.whatsapp, { field: 'WhatsApp number', max: 20 }).replace(/[^\d]/g, ''),
      currency: v.str(b.currency, { field: 'Currency symbol', max: 4 }) || '₹',
      invoice_prefix: v.str(b.invoicePrefix, { field: 'Invoice prefix', max: 12 }) || 'INV-',
      purchase_prefix: v.str(b.purchasePrefix, { field: 'Purchase prefix', max: 12 }) || 'PUR-',
      invoice_terms: v.str(b.invoiceTerms, { field: 'Invoice footer', max: 500 }),
      low_stock_default: v.round3(v.num(b.lowStockDefault, { field: 'Default low-stock alert', min: 0 }))
    };
    if (b.shopEnabled !== undefined) o.shop_enabled = v.bool(b.shopEnabled, true);
    if (o.shop_enabled && req.biz.store_status && req.biz.store_status !== 'active') throw bad('The store is disabled or being deleted. Reactivate it first (Settings → Store account).');
    if (b.shopNote !== undefined) o.shop_note = v.str(b.shopNote, { field: 'Shop message', max: 500 });
    if (b.upiId !== undefined) {
      o.upi_id = v.str(b.upiId, { field: 'UPI ID', max: 60 });
      if (o.upi_id && !/^[\w.-]{2,}@[\w.-]{2,}$/.test(o.upi_id)) throw bad('Enter a valid UPI ID, like name@okbank.');
    }
    // delivery shown to buyers before they order (empty = "confirmed on the invoice")
    const optMoney = (x, field) => (x === '' || x === null ? null : v.num(x, { field, min: 0, max: 1e7 }));
    if (b.deliveryCharge !== undefined) o.delivery_charge = optMoney(b.deliveryCharge, 'Delivery charge');
    if (b.freeDeliveryAbove !== undefined) o.free_delivery_above = optMoney(b.freeDeliveryAbove, 'Free delivery above');
    if (b.gstPercent !== undefined) o.gst_percent = b.gstPercent === '' || b.gstPercent === null || Number(b.gstPercent) === 0 ? null : v.num(b.gstPercent, { field: 'GST %', min: 0, max: 50 });
    if (b.gstIncluded !== undefined) o.gst_included = v.bool(b.gstIncluded, false);
    if (b.orderHoldDays !== undefined) o.order_hold_days = v.num(b.orderHoldDays, { field: 'Order hold (days)', min: 1, max: 30, int: true, required: true });
    if (b.state !== undefined) o.state = v.str(b.state, { field: 'State', max: 60 });
    if (b.lockInvoices !== undefined) o.lock_invoices = v.bool(b.lockInvoices, false);
    if (b.chatEnabled !== undefined) o.chat_enabled = v.bool(b.chatEnabled, true);
    if (b.paymentDays !== undefined) o.payment_days = v.num(b.paymentDays === '' ? 0 : b.paymentDays, { field: 'Payment days', min: 0, max: 365, int: true });
    if (b.deliveryTime !== undefined) o.delivery_time = v.str(b.deliveryTime, { field: 'Delivery time', max: 120 }) || null;
    if (b.shopSlug !== undefined) {
      const slug = v.str(b.shopSlug, { field: 'Shop link', max: 40 }).toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]{3,39}$/.test(slug)) throw bad('Shop link: use 4–40 small letters, numbers or "-".');
      if (await db.one('SELECT 1 FROM businesses WHERE shop_slug = $1 AND id <> $2', [slug, req.biz.id])) throw conflict('This shop link is already taken.');
      o.shop_slug = slug;
    }
    const keys = Object.keys(o);
    const row = await db.one(`UPDATE businesses SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`, [req.biz.id, ...keys.map((k) => o[k])]);
    await activity.log(req, 'business.update', '', '');
    return { ...row, shop_url: `${cfg.publicUrl}/shop/${row.shop_slug}` };
  }));

  /* ---------------- shop-wide offer: X% off every product (a product's own offer wins) ---------------- */
  r.put('/business/offer', requireBiz('manager'), h(async (req) => {
    const b = req.body || {};
    const pct = b.on === false ? 0 : v.round2(v.num(b.pct, { field: 'Offer %', min: 0, max: 90 }));
    if (pct > 0 && req.biz.offer_max_discount != null && pct > Number(req.biz.offer_max_discount)) throw bad(`The highest discount allowed is ${Number(req.biz.offer_max_discount)}%.`);
    const until = b.until ? v.date(b.until) : null;
    const row = await db.one('UPDATE businesses SET offer_pct = $2, offer_label = $3, offer_until = $4 WHERE id = $1 RETURNING offer_pct, offer_label, offer_until',
      [req.biz.id, pct, v.str(b.label, { field: 'Offer name', max: 60 }), until]);
    await activity.log(req, 'business.offer', String(pct), row.offer_label || '');
    return { pct: Number(row.offer_pct), label: row.offer_label, until: row.offer_until ? require('../services/plans').ymd(row.offer_until) : null };
  }));

  /* ---------------- shop logo (shown with the partner's products on the home page) ---------------- */
  const logoFile = (id) => require('./shop').shopLogoFile(cfg, id);
  r.put('/business/logo', requireBiz('owner'), h(async (req) => {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).image || ''));
    if (!m) throw bad('Choose a logo (JPG or PNG).');
    const buf = require('../lib/stripmeta').strip(Buffer.from(m[2], 'base64'), 'image/' + m[1]); // no GPS / EXIF kept
    if (buf.length > 600 * 1024) throw bad('The logo is too big.');
    const ok = (buf[0] === 0xff && buf[1] === 0xd8) || buf.slice(0, 4).toString('hex') === '89504e47' || buf.slice(8, 12).toString() === 'WEBP';
    if (!ok) throw bad('This file is not a picture.');
    const f = logoFile(req.biz.id);
    require('fs').mkdirSync(require('path').dirname(f), { recursive: true });
    require('fs').writeFileSync(f, buf);
    const row = await db.one('UPDATE businesses SET logo_version = logo_version + 1 WHERE id = $1 RETURNING *', [req.biz.id]);
    await activity.log(req, 'business.logo', '', '');
    return { ...row, shop_url: `${cfg.publicUrl}/shop/${row.shop_slug}` };
  }));
  r.delete('/business/logo', requireBiz('owner'), h(async (req) => {
    require('fs').rmSync(logoFile(req.biz.id), { force: true });
    const row = await db.one('UPDATE businesses SET logo_version = 0 WHERE id = $1 RETURNING *', [req.biz.id]);
    return { ...row, shop_url: `${cfg.publicUrl}/shop/${row.shop_slug}` };
  }));

  /* ---------------- my plan (subscription) ---------------- */
  r.get('/plan', requireBiz('viewer'), h(async (req) => {
    const plans = require('../services/plans');
    return { ...(await plans.statusFor(req.biz.id)), plans: (await plans.listPlans()).map(({ partners, created_at, ...p }) => p) };
  }));
  r.get('/plan/history', requireBiz('viewer'), h(async (req) => require('../services/plans').history(req.biz.id)));
  r.get('/plan/statement/:id.pdf', requireBiz('owner'), h(async (req, res) => {
    const out = await require('../services/plans').statementPdf(req.biz.id, v.id(req.params.id));
    if (!out) throw require('../lib/errors').notFound('Statement not found.');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${out.name}"`);
    res.end(out.buf);
  }));
  r.post('/plan/request', requireBiz('owner'), h(async (req) => {
    const plans = require('../services/plans');
    const planId = v.id((req.body || {}).planId, 'plan');
    const plan = await db.one('SELECT id, name, price, days FROM plans WHERE id = $1 AND active', [planId]);
    if (!plan) throw bad('This plan is not available.');
    const note = v.str((req.body || {}).note, { field: 'Note', max: 300 });
    const billing = v.oneOf((req.body || {}).billing, ['monthly', 'yearly', 'trial'], { field: 'Billing', def: 'monthly' });
    await db.q(`INSERT INTO plan_requests(business_id, plan_id, user_id, note, billing) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (business_id) WHERE status = 'pending' DO UPDATE SET plan_id = EXCLUDED.plan_id, note = EXCLUDED.note, user_id = EXCLUDED.user_id, billing = EXCLUDED.billing, created_at = now()`, [req.biz.id, planId, req.user.id, note, billing]);
    const admins = await db.many(`SELECT id, email FROM users WHERE is_admin AND status = 'active'`);
    const title = `⭐ ${req.biz.name} wants the plan "${plan.name}"`;
    const body = `${req.user.name || req.user.email} asked for ${plan.name} (${billing === 'yearly' ? 'yearly' : billing === 'trial' ? 'free trial' : 'monthly'}).${note ? ' Note: ' + note : ''} Give it in Admin → Partners & plans.`;
    for (const a of admins) await db.q('INSERT INTO notifications(user_id, title, body, link) VALUES ($1,$2,$3,$4)', [a.id, title, body, '/admin/market']);
    try {
      const mailer = require('../services/mailer');
      if (admins.length && await mailer.isConfigured()) await mailer.send({ to: admins.map((a) => a.email).join(', '), subject: title, text: body, html: await mailer.layout('Plan request', `<p>${mailer.esc(body)}</p>`) });
    } catch (e) { /* ignore */ }
    await activity.log(req, 'plan.request', plan.name, '');
    return plans.statusFor(req.biz.id);
  }));

  /* ---------------- team ---------------- */
  r.get('/team', requireBiz('viewer'), h(async (req) => ({
    members: await db.many(`SELECT u.id, u.email, u.name, m.role, m.created_at, u.last_login_at FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.business_id = $1 ORDER BY (m.role='owner') DESC, u.name`, [req.biz.id]),
    invites: await db.many(`SELECT id, email, role, created_at FROM invites WHERE business_id = $1 AND accepted_at IS NULL ORDER BY id DESC`, [req.biz.id])
  })));

  r.post('/team/invite', requireBiz('owner'), requireStepUp, h(async (req) => {
    const email = v.email(req.body.email);
    const role = v.oneOf(req.body.role, INVITE_ROLES, { field: 'Role', def: 'staff' });
    const user = await db.one('SELECT id FROM users WHERE email = $1', [email]);
    if (user && await db.one('SELECT 1 FROM memberships WHERE business_id = $1 AND user_id = $2', [req.biz.id, user.id])) throw conflict('This person is already a member.');
    if (user) {
      await db.q(`INSERT INTO memberships(business_id, user_id, role) VALUES ($1,$2,$3)`, [req.biz.id, user.id, role]);
    } else {
      await db.q(`INSERT INTO invites(business_id, email, role, created_by) VALUES ($1,$2,$3,$4) ON CONFLICT (business_id, email) DO UPDATE SET role = EXCLUDED.role, accepted_at = NULL`, [req.biz.id, email, role, req.user.id]);
    }
    const brand = (await settings.get('branding')).appName;
    const html = await mailer.layout(`You are invited to ${req.biz.name}`, `<p>${mailer.esc(req.user.name || req.user.email)} added you to <b>${mailer.esc(req.biz.name)}</b> on ${mailer.esc(brand)} as <b>${role}</b>.</p>
      <p><a href="${mailer.esc(cfg.publicUrl)}" style="display:inline-block;background:#1F4FD8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open ${mailer.esc(brand)}</a></p>
      <p style="color:#6b7280;font-size:13px">${user ? 'Sign in with this email to see it.' : 'Register with this email address (you will get a code by email).'}</p>`);
    let emailed = true;
    try { await mailer.send({ to: email, subject: `Invitation to ${req.biz.name}`, html, text: `You were invited to ${req.biz.name}. Open ${cfg.publicUrl}` }); } catch (e) { emailed = false; }
    await activity.log(req, 'team.invite', email, role);
    return { added: !!user, invited: !user, emailed };
  }));

  r.put('/team/:userId', requireBiz('owner'), requireStepUp, h(async (req) => {
    const uid = v.id(req.params.userId);
    if (uid === req.user.id) throw bad('You cannot change your own role.');
    const role = v.oneOf(req.body.role, INVITE_ROLES, { field: 'Role' });
    const row = await db.one(`UPDATE memberships SET role = $3 WHERE business_id = $1 AND user_id = $2 AND role <> 'owner' RETURNING user_id`, [req.biz.id, uid, role]);
    if (!row) throw notFound();
    await activity.log(req, 'team.role', String(uid), role);
    return { ok: true };
  }));

  r.delete('/team/:userId', requireBiz('owner'), requireStepUp, h(async (req) => {
    const uid = v.id(req.params.userId);
    if (uid === req.user.id) throw bad('You cannot remove yourself.');
    const row = await db.one(`DELETE FROM memberships WHERE business_id = $1 AND user_id = $2 AND role <> 'owner' RETURNING user_id`, [req.biz.id, uid]);
    if (!row) throw notFound();
    await db.q('UPDATE users SET current_business_id = NULL WHERE id = $1 AND current_business_id = $2', [uid, req.biz.id]);
    await activity.log(req, 'team.remove', String(uid), '');
    return { ok: true };
  }));

  r.delete('/team/invites/:id', requireBiz('owner'), h(async (req) => {
    await db.q('DELETE FROM invites WHERE business_id = $1 AND id = $2', [req.biz.id, v.id(req.params.id)]);
    return { ok: true };
  }));

  /* ---------------- activity ---------------- */
  r.get('/activity', requireBiz('manager'), h((req) => db.many(`SELECT a.id, a.action, a.target, a.detail, a.ip, a.created_at, u.name AS user_name, u.email AS user_email
    FROM activity_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.business_id = $1 ORDER BY a.id DESC LIMIT 300`, [req.biz.id])));

  /* ---------------- leave a business ---------------- */
  r.post('/business/leave', requireBiz('viewer'), h(async (req) => {
    if (req.role === 'owner') throw forbidden('The owner cannot leave the business.');
    await db.q('DELETE FROM memberships WHERE business_id = $1 AND user_id = $2', [req.biz.id, req.user.id]);
    await db.q('UPDATE users SET current_business_id = NULL WHERE id = $1', [req.user.id]);
    return { ok: true };
  }));

  return r;
};
