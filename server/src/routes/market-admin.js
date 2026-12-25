'use strict';
/* Site admin: partners on the home page (order, show / hide, preview), plans, subscriptions and the partner report.
   Mounted inside the admin router, so every route here is admin only. */
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound } = require('../lib/errors');
const settings = require('../services/settings');
const activity = require('../services/activity');
const plans = require('../services/plans');

const ORDERS = ['partner', 'newest', 'mixed'];
const curation = require('../services/curation');
const ids = (x, max = 200) => (Array.isArray(x) ? [...new Set(x.map((y) => v.id(y)))].slice(0, max) : []);

function planInput(b) {
  const features = (Array.isArray(b.features) ? b.features : String(b.features || '').split('\n'))
    .map((x) => String(x).trim()).filter(Boolean).slice(0, 20).map((x) => x.slice(0, 120));
  return {
    name: v.str(b.name, { field: 'Plan name', max: 60, required: true }),
    price_year: b.priceYear === undefined && b.price_year === undefined ? null : (b.priceYear ?? b.price_year) === '' || (b.priceYear ?? b.price_year) === null ? null : v.round2(v.num(b.priceYear ?? b.price_year, { field: 'Yearly price', min: 0, max: 1e8 })),
    tier: v.num(b.tier, { field: 'Tier', min: 0, max: 10, int: true }) || 0,
    photos_per_item: v.num(b.photosPerItem ?? b.photos_per_item, { field: 'Photos per item', min: 0, max: 50, int: true }) || 0,
    boost: v.num(b.boost, { field: 'Home page boost', min: 0, max: 100, int: true }) || 0,
    featured_slots: v.num(b.featuredSlots ?? b.featured_slots, { field: 'Featured slots', min: 0, max: 100, int: true }) || 0,
    commission_pct: v.num(b.commissionPct ?? b.commission_pct, { field: 'Commission %', min: 0, max: 100 }) || 0,
    analytics: v.oneOf(b.analytics, ['basic', 'standard', 'advanced', 'full'], { field: 'Analytics', def: 'basic' }),
    verified_badge: v.bool(b.verifiedBadge ?? b.verified_badge, false),
    customization: v.bool(b.customization, false),
    support: v.oneOf(b.support, ['email', 'chat', 'phone', 'dedicated'], { field: 'Support', def: 'email' }),
    trial_days: v.num(b.trialDays ?? b.trial_days, { field: 'Free trial days', min: 0, max: 90, int: true }) || 0,
    description: v.str(b.description, { field: 'Description', max: 300 }),
    price: v.round2(v.num(b.price, { field: 'Price', min: 0, max: 1e8 })),
    days: v.num(b.days, { field: 'Days', min: 1, max: 3660, int: true, required: true }),
    max_products: v.num(b.maxProducts ?? b.max_products, { field: 'Product limit', min: 0, max: 1e6, int: true }),
    features: JSON.stringify(features),
    highlight: v.bool(b.highlight, false),
    active: v.bool(b.active, true),
    sort: v.num(b.sort, { field: 'Order', min: -1000, max: 1000, int: true })
  };
}

async function partnerRows(from, to) {
  const today = plans.istToday();
  const rows = await db.many(`SELECT b.id, b.name, b.shop_slug, b.shop_enabled, b.market_rank, b.market_visible, b.logo_version, b.created_at, b.phone,
      u.email AS owner, u.name AS owner_name, u.is_admin AS owner_admin,
      (SELECT count(*)::int FROM items i WHERE i.business_id = b.id) AS products,
      (SELECT count(*)::int FROM items i WHERE i.business_id = b.id AND i.active AND i.in_shop) AS published,
      (SELECT count(*)::int FROM orders o WHERE o.business_id = b.id AND o.created_at::date BETWEEN $2::date AND $3::date) AS orders,
      (SELECT count(*)::int FROM orders o WHERE o.business_id = b.id AND o.status = 'cancelled' AND o.created_at::date BETWEEN $2::date AND $3::date) AS cancelled,
      (SELECT count(*)::int FROM orders o WHERE o.business_id = b.id AND o.status = 'new') AS waiting,
      (SELECT COALESCE(sum(t.total), 0) FROM orders o JOIN txns t ON t.id = o.txn_id WHERE o.business_id = b.id AND o.status <> 'cancelled' AND o.created_at::date BETWEEN $2::date AND $3::date) AS online_sales,
      (SELECT COALESCE(sum(t.total), 0) FROM txns t WHERE t.business_id = b.id AND t.type = 'sale' AND t.date BETWEEN $2::date AND $3::date) AS all_sales,
      (SELECT count(DISTINCT o.user_id)::int FROM orders o WHERE o.business_id = b.id AND o.status <> 'cancelled' AND o.created_at::date BETWEEN $2::date AND $3::date) AS customers,
      (SELECT COALESCE(sum(s.price), 0) FROM subscriptions s WHERE s.business_id = b.id AND s.status = 'active' AND s.paid AND s.created_at::date BETWEEN $2::date AND $3::date) AS plan_paid,
      (SELECT row_to_json(x) FROM (SELECT s.id, s.plan_id, s.plan_name, s.price, s.max_products, s.starts_on, s.ends_on, s.paid, (s.ends_on >= $1::date AND s.starts_on <= $1::date) AS live
         FROM subscriptions s WHERE s.business_id = b.id AND s.status = 'active' ORDER BY (s.ends_on >= $1::date AND s.starts_on <= $1::date) DESC, s.ends_on DESC, s.id DESC LIMIT 1) x) AS plan,
      (SELECT row_to_json(x) FROM (SELECT r.id, r.plan_id, p.name AS plan_name, r.note, r.created_at FROM plan_requests r LEFT JOIN plans p ON p.id = r.plan_id
         WHERE r.business_id = b.id AND r.status = 'pending') x) AS request
    FROM businesses b JOIN users u ON u.id = b.owner_user_id ORDER BY b.market_rank, b.id`, [today, from, to]);
  const m = await settings.get('market');
  return rows.map((b) => {
    const p = b.plan;
    const live = p && p.live;
    const limit = b.owner_admin ? 0 : live ? Number(p.max_products) || 0 : Number(m.defaultLimit) || 0;
    const daysLeft = p ? Math.round((new Date(String(p.ends_on).slice(0, 10) + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 864e5) : null;
    return {
      ...b, online_sales: Number(b.online_sales), all_sales: Number(b.all_sales), plan_paid: Number(b.plan_paid),
      logo: b.logo_version && b.shop_slug ? `/api/shop/${b.shop_slug}/logo?v=${b.logo_version}` : null,
      plan: p ? { ...p, price: Number(p.price), starts_on: String(p.starts_on).slice(0, 10), ends_on: String(p.ends_on).slice(0, 10), days_left: daysLeft } : null,
      limit, over_limit: !!limit && b.products > limit,
      on_home: b.shop_enabled && b.market_visible && (!m.hideExpired || b.owner_admin || !!live)
    };
  });
}

function mount(r, cfg) {
  /* ---- home page: partner order, show / hide, preview ---- */
  r.get('/market', h(async () => {
    const today = plans.istToday();
    return { settings: await settings.get('market'), partners: await partnerRows(plans.addDays(today, -29), today) };
  }));

  r.put('/market', h(async (req) => {
    const b = req.body || {};
    const cur = await settings.get('market');
    const out = await settings.set('market', {
      ...cur,
      enabled: v.bool(b.enabled, cur.enabled !== false),
      order: v.oneOf(b.order, ORDERS, { field: 'Order', def: cur.order || 'partner' }),
      defaultLimit: b.defaultLimit === undefined ? cur.defaultLimit : v.num(b.defaultLimit, { field: 'Products without a plan', min: 0, max: 1e6, int: true }),
      hideExpired: b.hideExpired === undefined ? !!cur.hideExpired : v.bool(b.hideExpired),
      showPlans: b.showPlans === undefined ? cur.showPlans !== false : v.bool(b.showPlans, true),
      // delivery & handling for sellers who have not set their own ('' = none: "confirmed on the invoice")
      deliveryDefault: b.deliveryDefault === undefined ? cur.deliveryDefault : b.deliveryDefault === '' || b.deliveryDefault === null ? null : v.num(b.deliveryDefault, { field: 'Default delivery & handling', min: 0, max: 1e6 }),
      freeDeliveryDefault: b.freeDeliveryDefault === undefined ? (cur.freeDeliveryDefault === undefined ? 5000 : cur.freeDeliveryDefault) : b.freeDeliveryDefault === '' || b.freeDeliveryDefault === null ? null : v.num(b.freeDeliveryDefault, { field: 'Free delivery above', min: 0, max: 1e8 }),
      graceDays: b.graceDays === undefined ? (cur.graceDays === undefined ? 7 : cur.graceDays) : v.num(b.graceDays, { field: 'Grace days', min: 0, max: 60, int: true }),
      renewOffer: b.renewOffer === undefined ? (cur.renewOffer || '') : v.str(b.renewOffer, { field: 'Renewal offer', max: 160 })
    });
    if (Array.isArray(b.ranks)) {
      const ids = b.ranks.map((x) => v.id(x, 'business'));
      await db.tx(async (c) => { for (const [k, id] of ids.entries()) await c.q('UPDATE businesses SET market_rank = $2 WHERE id = $1', [id, k + 1]); });
    }
    if (Array.isArray(b.hidden)) {
      const hidden = b.hidden.map((x) => v.id(x, 'business'));
      await db.q('UPDATE businesses SET market_visible = NOT (id = ANY($1::bigint[]))', [hidden]);
    }
    await activity.log(req, 'admin.market', '', `${out.order}`, null);
    return out;
  }));

  // what the home page would look like with this order (not saved)
  r.post('/market/preview', h(async (req) => {
    const b = req.body || {};
    const order = v.oneOf(b.order, ORDERS, { field: 'Order', def: 'partner' });
    const shops = await plans.marketShops({ ranks: Array.isArray(b.ranks) ? b.ranks : null, hidden: Array.isArray(b.hidden) ? b.hidden : null });
    const items = (await plans.marketItems(shops, order, 3000)).slice(0, v.num(b.limit, { min: 4, max: 60, int: true, def: 24 }) || 24);
    return { shops: shops.map(plans.shopCard).filter((s) => s.products > 0), items };
  }));

  /* ---- home page curation: weights, caps, picks, exclusions, and why each product ranks ---- */
  r.get('/curation', h(async () => {
    const shops = await plans.marketShops();
    const items = await plans.marketItems(shops, 'newest', 3000);
    const res = await curation.sections(items, shops, { seed: 12345, explain: true });
    const sellers = shops.map((b) => ({ id: Number(b.id), name: b.name, verified: curation.shopCardVerified(b), plan_boost: b.perks ? Number(b.perks.boost) || 0 : 0 }));
    return { config: res.config, defaults: curation.DEFAULTS, sections: res.sections, explain: res.explain || [], sellers };
  }));
  r.put('/curation', h(async (req) => {
    const b = req.body || {};
    const cur = await curation.config();
    const w = b.weights || {};
    const W = (k) => (w[k] === undefined ? cur.weights[k] : v.num(w[k], { field: 'Weight ' + k, min: 0, max: 100, int: true }));
    const sec = b.sections || {};
    const out = {
      enabled: b.enabled === undefined ? cur.enabled : v.bool(b.enabled),
      weights: { quality: W('quality'), trust: W('trust'), freshness: W('freshness'), engagement: W('engagement'), rating: W('rating'), plan: W('plan') },
      planCap: b.planCap === undefined ? cur.planCap : v.num(b.planCap, { field: 'Plan cap', min: 0, max: 0.5 }),
      perSeller: b.perSeller === undefined ? cur.perSeller : v.num(b.perSeller, { field: 'Products per seller', min: 1, max: 6, int: true }),
      newSellerDays: b.newSellerDays === undefined ? cur.newSellerDays : v.num(b.newSellerDays, { field: 'New seller days', min: 0, max: 365, int: true }),
      freshDays: b.freshDays === undefined ? cur.freshDays : v.num(b.freshDays, { field: 'Freshness half-life', min: 1, max: 365, int: true }),
      sectionSize: b.sectionSize === undefined ? cur.sectionSize : v.num(b.sectionSize, { field: 'Products per section', min: 4, max: 24, int: true }),
      rotationMinutes: b.rotationMinutes === undefined ? cur.rotationMinutes : v.num(b.rotationMinutes, { field: 'Rotation', min: 5, max: 1440, int: true }),
      sections: Object.fromEntries(['fresh', 'trending', 'verified', 'editors'].map((k) => [k, sec[k] === undefined ? cur.sections[k] : v.bool(sec[k])])),
      pins: b.pins === undefined ? cur.pins : ids(b.pins, 24),
      editors: b.editors === undefined ? cur.editors : ids(b.editors, 48),
      excludeItems: b.excludeItems === undefined ? cur.excludeItems : ids(b.excludeItems, 1000),
      excludeSellers: b.excludeSellers === undefined ? cur.excludeSellers : ids(b.excludeSellers, 500)
    };
    await settings.set('curation', out);
    await activity.log(req, 'admin.curation', '', JSON.stringify(out.weights), null);
    return out;
  }));
  r.put('/businesses/:id/verified', h(async (req) => {
    const row = await db.one('UPDATE businesses SET verified = $2 WHERE id = $1 RETURNING id, name, verified', [v.id(req.params.id), v.bool((req.body || {}).verified)]);
    if (!row) throw notFound('Business not found.');
    await activity.log(req, 'admin.verified', row.name, String(row.verified), null);
    return row;
  }));

  /* ---- plans ---- */
  r.get('/plans', h(() => plans.listPlans({ all: true })));
  // the four standard plans (Fine, Very Fine, Uncirculated, Proof – or the metal names), only those not there yet
  r.post('/plans/standard', h(async (req) => {
    const names = (req.body || {}).set === 'metals' ? ['Copper', 'Silver', 'Gold', 'Platinum'] : null;
    const added = await db.tx((c) => plans.addStandard(c, names));
    await activity.log(req, 'admin.plan.standard', String(added.length), '', null);
    return { added: added.length, plans: await plans.listPlans({ all: true }) };
  }));
  r.post('/plans', h(async (req) => {
    const o = planInput(req.body || {});
    const k = Object.keys(o);
    const row = await db.one(`INSERT INTO plans(${k.join(', ')}) VALUES (${k.map((_, i) => '$' + (i + 1)).join(', ')}) RETURNING ${plans.PLAN_COLS}`, k.map((x) => o[x]));
    await activity.log(req, 'admin.plan.create', row.name, '', null);
    return plans.planOut(row);
  }));
  r.put('/plans/:id', h(async (req) => {
    const o = planInput(req.body || {});
    const k = Object.keys(o);
    const row = await db.one(`UPDATE plans SET ${k.map((x, i) => `${x} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING ${plans.PLAN_COLS}`, [v.id(req.params.id), ...k.map((x) => o[x])]);
    if (!row) throw notFound('Plan not found.');
    await activity.log(req, 'admin.plan.update', row.name, '', null);
    return plans.planOut(row);
  }));
  r.delete('/plans/:id', h(async (req) => {
    const id = v.id(req.params.id);
    const used = await db.one('SELECT count(*)::int AS n FROM subscriptions WHERE plan_id = $1', [id]);
    // a plan partners have had is only hidden, so their history keeps its name
    const row = used.n ? await db.one('UPDATE plans SET active = false, updated_at = now() WHERE id = $1 RETURNING name', [id])
      : await db.one('DELETE FROM plans WHERE id = $1 RETURNING name', [id]);
    if (!row) throw notFound('Plan not found.');
    await activity.log(req, 'admin.plan.delete', row.name, '', null);
    return { ok: true, hidden: !!used.n };
  }));

  /* ---- subscriptions: give a plan to a partner ---- */
  r.get('/businesses/:id/subscriptions', h(async (req) => {
    const rows = await db.many(`SELECT s.*, u.email AS by_email FROM subscriptions s LEFT JOIN users u ON u.id = s.created_by WHERE s.business_id = $1 ORDER BY s.id DESC LIMIT 100`, [v.id(req.params.id)]);
    return rows.map((s) => ({ ...s, price: Number(s.price), starts_on: plans.ymd(s.starts_on), ends_on: plans.ymd(s.ends_on) }));
  }));
  r.post('/businesses/:id/subscriptions', h(async (req) => {
    const bizId = v.id(req.params.id);
    const b = req.body || {};
    if (!await db.one('SELECT 1 FROM businesses WHERE id = $1', [bizId])) throw notFound('Business not found.');
    const opt = (x, f) => (x === undefined || x === null || x === '' ? null : f(x));
    const row = await db.tx((c) => plans.assign(c, req.user.id, bizId, v.id(b.planId, 'plan'), {
      startsOn: b.startsOn ? v.date(b.startsOn, { field: 'Start date' }) : null,
      days: opt(b.days, (x) => v.num(x, { field: 'Days', min: 1, max: 3660, int: true })),
      maxProducts: opt(b.maxProducts, (x) => v.num(x, { field: 'Product limit', min: 0, max: 1e6, int: true })),
      price: opt(b.price, (x) => v.round2(v.num(x, { field: 'Price', min: 0, max: 1e8 }))),
      paid: v.bool(b.paid, false), note: v.str(b.note, { field: 'Note', max: 300 }), extend: v.bool(b.extend, false),
      billing: v.oneOf(b.billing, plans.BILLING, { field: 'Billing', def: 'custom' })
    }));
    await plans.tellOwner(bizId, row, cfg.publicUrl);
    await activity.log(req, 'admin.subscription.add', row.plan_name, String(bizId), null);
    return { ...row, price: Number(row.price), starts_on: plans.ymd(row.starts_on), ends_on: plans.ymd(row.ends_on) };
  }));
  r.put('/subscriptions/:id', h(async (req) => {
    const b = req.body || {};
    const o = {};
    if (b.paid !== undefined) o.paid = v.bool(b.paid);
    if (b.endsOn !== undefined) o.ends_on = v.date(b.endsOn, { field: 'End date' });
    if (b.maxProducts !== undefined) o.max_products = v.num(b.maxProducts, { field: 'Product limit', min: 0, max: 1e6, int: true });
    if (b.cancel) o.status = 'cancelled';
    const k = Object.keys(o);
    if (!k.length) throw bad('Nothing to change.');
    const row = await db.one(`UPDATE subscriptions SET ${k.map((x, i) => `${x} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`, [v.id(req.params.id), ...k.map((x) => o[x])]);
    if (!row) throw notFound();
    if (row.ends_on < row.starts_on) throw bad('The end date is before the start date.');
    await activity.log(req, 'admin.subscription.update', row.plan_name, k.join(','), null);
    return { ...row, price: Number(row.price), starts_on: plans.ymd(row.starts_on), ends_on: plans.ymd(row.ends_on) };
  }));
  r.post('/plan-requests/:id/dismiss', h(async (req) => {
    const row = await db.one(`UPDATE plan_requests SET status = 'dismissed' WHERE id = $1 AND status = 'pending' RETURNING id`, [v.id(req.params.id)]);
    if (!row) throw notFound();
    return { ok: true };
  }));

  /* ---- report ---- */
  r.get('/partners-report', h(async (req) => {
    const today = plans.istToday();
    const to = req.query.to ? v.date(req.query.to, { field: 'To' }) : today;
    const from = req.query.from ? v.date(req.query.from, { field: 'From' }) : plans.addDays(to, -29);
    if (from > to) throw bad('"From" is after "To".');
    const rows = await partnerRows(from, to);
    const sum = (k) => rows.reduce((s, x) => s + Number(x[k] || 0), 0);
    const soon = plans.addDays(today, 7);
    const months = await db.many(`SELECT to_char(created_at, 'YYYY-MM') AS month, count(*)::int AS plans, COALESCE(sum(price) FILTER (WHERE paid), 0) AS paid, COALESCE(sum(price) FILTER (WHERE NOT paid), 0) AS unpaid
      FROM subscriptions WHERE status = 'active' AND created_at::date BETWEEN $1::date AND $2::date GROUP BY 1 ORDER BY 1`, [from, to]);
    return {
      from, to, partners: rows,
      totals: {
        partners: rows.filter((x) => !x.owner_admin).length,
        with_plan: rows.filter((x) => x.plan && x.plan.live).length,
        expiring: rows.filter((x) => x.plan && x.plan.live && x.plan.ends_on <= soon).length,
        expired: rows.filter((x) => !x.owner_admin && x.plan && !x.plan.live).length,
        no_plan: rows.filter((x) => !x.owner_admin && !x.plan).length,
        products: sum('products'), published: sum('published'), orders: sum('orders'), cancelled: sum('cancelled'),
        online_sales: sum('online_sales'), all_sales: sum('all_sales'), plan_paid: sum('plan_paid'),
        unpaid: rows.filter((x) => x.plan && !x.plan.paid).reduce((s, x) => s + x.plan.price, 0),
        requests: rows.filter((x) => x.request).length
      },
      months: months.map((m) => ({ ...m, paid: Number(m.paid), unpaid: Number(m.unpaid) }))
    };
  }));
}

module.exports = { mount };
