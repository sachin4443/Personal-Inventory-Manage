'use strict';
const terms = require('../lib/terms');
/* Partner plans (subscriptions) and the marketplace on the home page.
   - The admin makes plans (price, days, product limit, services) and gives a plan to a partner.
   - A partner can add products up to their plan's limit. Businesses of the site admin have no limit.
   - The home page shows every partner's published products, in the order the admin chose. */
const db = require('../db');
const settings = require('./settings');
const mailer = require('./mailer');
const { bad } = require('../lib/errors');
const offers = require('./offers');

const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const ymd = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

const PLAN_COLS = 'id, name, description, price, days, max_products, features, highlight, active, sort, created_at';
const planOut = (p) => p && ({ ...p, price: Number(p.price), features: p.features || [] });

async function listPlans({ all = false } = {}) {
  const rows = await db.many(`SELECT ${PLAN_COLS}, (SELECT count(*)::int FROM subscriptions s WHERE s.plan_id = p.id AND s.status = 'active' AND s.ends_on >= $1::date) AS partners
    FROM plans p ${all ? '' : 'WHERE active'} ORDER BY sort, price, id`, [istToday()]);
  return rows.map(planOut);
}

/** The subscription in force today (latest one that has not ended), or null. */
async function current(c, bizId) {
  return (c || db).one(`SELECT * FROM subscriptions WHERE business_id = $1 AND status = 'active' AND starts_on <= $2::date AND ends_on >= $2::date
    ORDER BY ends_on DESC, id DESC LIMIT 1`, [bizId, istToday()]);
}
async function latest(c, bizId) {
  return (c || db).one(`SELECT * FROM subscriptions WHERE business_id = $1 AND status = 'active' ORDER BY ends_on DESC, id DESC LIMIT 1`, [bizId]);
}

async function ownerIsAdmin(c, bizId) {
  const r = await (c || db).one('SELECT u.is_admin FROM businesses b JOIN users u ON u.id = b.owner_user_id WHERE b.id = $1', [bizId]);
  return !!(r && r.is_admin);
}

/** Product limit of a business: 0 = no limit. */
async function limitFor(c, bizId) {
  if (await ownerIsAdmin(c, bizId)) return 0;
  const sub = await current(c, bizId);
  if (sub) return Number(sub.max_products) || 0;
  const m = await settings.get('market');
  return Number(m.defaultLimit) || 0;
}

/** Throws when adding `adding` products would go over the plan's limit. */
async function checkLimit(c, bizId, adding = 1) {
  const max = await limitFor(c, bizId);
  if (!max) return;
  const n = Number((await (c || db).one('SELECT count(*)::int AS n FROM items WHERE business_id = $1', [bizId])).n);
  if (n + adding > max) {
    throw bad(`Your plan allows ${max} products and you have ${n}. Delete some products or ask the admin for a bigger plan (More → My plan).`, { code: 'PLAN_LIMIT', limit: max, used: n });
  }
}

/** What a partner sees in More → My plan. */
async function statusFor(bizId) {
  const [sub, last, admin, used, m, req] = await Promise.all([
    current(null, bizId), latest(null, bizId), ownerIsAdmin(null, bizId),
    db.one('SELECT count(*)::int AS n FROM items WHERE business_id = $1', [bizId]),
    settings.get('market'),
    db.one(`SELECT r.id, r.plan_id, p.name AS plan_name, r.created_at FROM plan_requests r LEFT JOIN plans p ON p.id = r.plan_id WHERE r.business_id = $1 AND r.status = 'pending'`, [bizId])
  ]);
  const limit = admin ? 0 : sub ? Number(sub.max_products) || 0 : Number(m.defaultLimit) || 0;
  const s = sub || last;
  const daysLeft = s ? Math.round((new Date(ymd(s.ends_on) + 'T00:00:00Z') - new Date(istToday() + 'T00:00:00Z')) / 864e5) : null;
  return {
    unlimited: admin, limit, used: Number(used.n),
    subscription: s ? { id: s.id, plan_id: s.plan_id, plan_name: s.plan_name, price: Number(s.price), max_products: s.max_products, features: s.features || [],
      starts_on: ymd(s.starts_on), ends_on: ymd(s.ends_on), paid: s.paid, days_left: daysLeft, expired: !sub } : null,
    hiddenWhenExpired: !!m.hideExpired, request: req
  };
}

/** Gives a plan to a business (admin). Starts today, or the day after the plan in force ends when `extend` is set. */
async function assign(c, adminId, bizId, planId, { startsOn, days, maxProducts, price, paid = false, note = '', extend = false } = {}) {
  const plan = planOut(await c.one(`SELECT ${PLAN_COLS} FROM plans WHERE id = $1`, [planId]));
  if (!plan) throw bad('Choose a plan.');
  let start = startsOn || istToday();
  if (extend && !startsOn) { const cur = await latest(c, bizId); if (cur && ymd(cur.ends_on) >= istToday()) start = addDays(ymd(cur.ends_on), 1); }
  const n = days || plan.days;
  const row = await c.one(`INSERT INTO subscriptions(business_id, plan_id, plan_name, price, max_products, features, starts_on, ends_on, paid, note, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
  [bizId, plan.id, plan.name, price === undefined || price === null ? plan.price : price, maxProducts === undefined || maxProducts === null ? plan.max_products : maxProducts,
    JSON.stringify(plan.features), start, addDays(start, n - 1), !!paid, note, adminId]);
  await c.q(`UPDATE plan_requests SET status = 'done' WHERE business_id = $1 AND status = 'pending'`, [bizId]);
  return row;
}

/** Tells the business owner about a plan given to them (bell + email). Never throws. */
async function tellOwner(bizId, sub, publicUrl) {
  try {
    const o = await db.one('SELECT u.id, u.email, u.name, b.name AS business FROM businesses b JOIN users u ON u.id = b.owner_user_id WHERE b.id = $1', [bizId]);
    const title = `⭐ Plan "${sub.plan_name}" is active`;
    const body = `Valid till ${new Date(ymd(sub.ends_on)).toLocaleDateString('en-IN', { dateStyle: 'medium' })}. ${Number(sub.max_products) ? `You can add up to ${sub.max_products} products.` : 'No product limit.'}`;
    await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,$2,$3,$4,$5)', [o.id, bizId, title, body, '/settings/plan']);
    if (await mailer.isConfigured()) {
      const html = await mailer.layout('Your plan', `<p>Namaste ${mailer.esc(o.name || '')},</p><p>The plan <b>${mailer.esc(sub.plan_name)}</b> is now active for <b>${mailer.esc(o.business)}</b>.</p><p>${mailer.esc(body)}</p>
        <p><a href="${mailer.esc(publicUrl + '/settings/plan')}" style="display:inline-block;background:#1F4FD8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">See my plan</a></p>`);
      await mailer.send({ to: o.email, subject: title, html, text: `${title}. ${body}` });
    }
  } catch (e) { /* ignore */ }
}

/* ---------------- marketplace ---------------- */

/** Businesses shown on the home page, in the admin's order. */
async function marketShops({ ranks, hidden } = {}) {
  const m = await settings.get('market');
  const today = istToday();
  const rows = await db.many(`SELECT b.id, b.name, b.shop_slug, b.shop_note, b.delivery_charge, b.free_delivery_above, b.delivery_time, b.gst_percent, b.gst_included, b.logo_version, b.market_rank, b.market_visible, b.address, b.whatsapp, b.phone, b.currency, b.offer_pct, b.offer_label, b.offer_until,
      u.is_admin AS owner_admin,
      EXISTS (SELECT 1 FROM subscriptions s WHERE s.business_id = b.id AND s.status = 'active' AND s.starts_on <= $1::date AND s.ends_on >= $1::date) AS has_plan,
      (SELECT count(*)::int FROM items i WHERE i.business_id = b.id AND i.active AND i.in_shop) AS products
    FROM businesses b JOIN users u ON u.id = b.owner_user_id
    WHERE b.shop_enabled AND b.shop_slug IS NOT NULL ORDER BY b.market_rank, b.id`, [today]);
  const rankOf = new Map((ranks || []).map((id, k) => [Number(id), k]));
  const hide = hidden ? new Set(hidden.map(Number)) : null;
  return rows
    .filter((b) => (hide ? !hide.has(Number(b.id)) : b.market_visible))
    .filter((b) => !m.hideExpired || b.owner_admin || b.has_plan)
    .sort((a, b) => (rankOf.size ? (rankOf.get(Number(a.id)) ?? 1e9) - (rankOf.get(Number(b.id)) ?? 1e9) : 0))
    .map((b) => ({ ...b, delivery_default: m.deliveryDefault }));
}

const MARKET_ITEM = `i.id, i.business_id, i.code, i.name, i.sale_price, i.discount_pct, ${offers.FLOOR_SQL}, i.stock, i.unit, i.created_at, c.name AS category,
  (SELECT sc.name FROM categories sc WHERE sc.id = i.subcategory_id) AS subcategory, i.region, i.country, i.denomination, i.year_series, i.governor, i.serial_no, i.fancy_type, i.grade,
  COALESCE((SELECT json_agg(f.id ORDER BY f.position, f.id) FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo'), '[]') AS photos,
  EXISTS (SELECT 1 FROM order_holds h WHERE h.item_id = i.id AND h.released_at IS NULL AND h.until > now()) AS held`;

/** Products of the given shops, in the chosen order. */
async function marketItems(shops, order, max = 3000) {
  if (!shops.length) return [];
  const ids = shops.map((b) => Number(b.id));
  const pos = new Map(ids.map((id, k) => [id, k]));
  const rows = await db.many(`SELECT ${MARKET_ITEM}, row_number() OVER (PARTITION BY i.business_id ORDER BY (i.stock > 0) DESC, i.id DESC) AS rn
    FROM items i LEFT JOIN categories c ON c.id = i.category_id
    WHERE i.business_id = ANY($1::bigint[]) AND i.active AND i.in_shop ORDER BY i.id DESC LIMIT $2`, [ids, max]);
  const bySlug = new Map(shops.map((b) => [Number(b.id), b]));
  const p = (r) => pos.get(Number(r.business_id));
  const inStock = (r) => (Number(r.stock) > 0 ? 0 : 1);
  if (order === 'newest') rows.sort((a, b) => inStock(a) - inStock(b) || Number(b.id) - Number(a.id));
  else if (order === 'mixed') rows.sort((a, b) => inStock(a) - inStock(b) || Number(a.rn) - Number(b.rn) || p(a) - p(b));
  else rows.sort((a, b) => p(a) - p(b) || inStock(a) - inStock(b) || Number(b.id) - Number(a.id));
  return rows.map((i) => {
    const b = bySlug.get(Number(i.business_id));
    return { id: i.id, code: i.code, name: i.name, ...offers.priced(i.sale_price, i.discount_pct, b, i._floor), stock: Number(i.stock), inStock: Number(i.stock) > 0 && !i.held, reserved: Number(i.stock) > 0 && !!i.held, unit: i.unit, created_at: i.created_at,
      category: i.category, subcategory: i.subcategory, country: i.country, denomination: i.denomination, year_series: i.year_series, governor: i.governor,
      serial_no: i.serial_no, fancy_type: i.fancy_type, grade: i.grade, region: i.region, photos: i.photos, shop: b.shop_slug };
  });
}

const shopCard = (b) => ({ id: Number(b.id), slug: b.shop_slug, name: b.name, platform: !!b.owner_admin, note: b.shop_note, products: b.products, currency: b.currency, offer: offers.shopOffer(b),
  logo: b.logo_version ? `/api/shop/${b.shop_slug}/logo?v=${b.logo_version}` : null,
  delivery: terms.deliveryOf(b, b.delivery_default), gst: terms.gstOf(b) });

module.exports = { istToday, addDays, ymd, listPlans, planOut, PLAN_COLS, current, latest, limitFor, checkLimit, statusFor, assign, tellOwner, marketShops, marketItems, shopCard };
