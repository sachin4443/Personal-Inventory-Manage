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

const PLAN_COLS = 'id, name, description, price, price_year, days, max_products, features, highlight, active, sort, created_at, tier, photos_per_item, boost, featured_slots, commission_pct, analytics, verified_badge, customization, support, trial_days';
const planOut = (p) => p && ({ ...p, price: Number(p.price), price_year: p.price_year === null || p.price_year === undefined ? null : Number(p.price_year),
  commission_pct: Number(p.commission_pct || 0), features: p.features || [] });
/** The perks a subscription keeps (a later edit of the plan does not change a running subscription). */
const PERK_KEYS = ['tier', 'photos_per_item', 'boost', 'featured_slots', 'commission_pct', 'analytics', 'verified_badge', 'customization', 'support'];
const perksOf = (plan) => Object.fromEntries(PERK_KEYS.map((k) => [k, plan[k] ?? null]));
const BILLING = ['monthly', 'yearly', 'trial', 'custom'];

/** Perks in force for a business today ({} without a plan; site admin's own shops: no limits). */
async function perksFor(c, bizId) {
  if (await ownerIsAdmin(c, bizId)) return { admin: true };
  const sub = await current(c, bizId);
  return sub ? { ...(sub.perks || {}), billing: sub.billing } : {};
}

/** Throws when an item already has as many photos as the plan allows. */
async function checkPhotos(c, bizId, itemId) {
  const p = await perksFor(c, bizId);
  const max = Number(p.photos_per_item) || 0;
  if (!max) return;
  const n = Number((await (c || db).one(`SELECT count(*)::int AS n FROM files WHERE business_id = $1 AND owner_type = 'item' AND owner_id = $2 AND kind = 'photo'`, [bizId, itemId])).n);
  if (n >= max) throw bad(`Your plan allows ${max} photos per product. Remove a photo first or ask the admin for a bigger plan (More → My plan).`, { code: 'PLAN_PHOTOS', limit: max, used: n });
}

/** Throws when a partner features more products than the plan allows. */
async function checkFeatured(c, bizId) {
  const p = await perksFor(c, bizId);
  if (p.admin) return;
  const max = Number(p.featured_slots) || 0;
  const n = Number((await (c || db).one('SELECT count(*)::int AS n FROM items WHERE business_id = $1 AND featured', [bizId])).n);
  if (n >= max) throw bad(max ? `Your plan has ${max} featured ${max === 1 ? 'slot' : 'slots'} and all are used. Un-feature a product first.` : 'Your plan has no featured slots. A bigger plan adds them (More → My plan).', { code: 'PLAN_FEATURED', limit: max, used: n });
}

async function listPlans({ all = false } = {}) {
  const rows = await db.many(`SELECT ${PLAN_COLS}, (SELECT count(*)::int FROM subscriptions s WHERE s.plan_id = p.id AND s.status = 'active' AND s.ends_on >= $1::date) AS partners
    FROM plans p ${all ? '' : 'WHERE active'} ORDER BY sort, price, id`, [istToday()]);
  return rows.map(planOut);
}

/** Days after a plan ends during which it still counts (Admin → Marketplace; data is never deleted after it). */
async function graceDays() { return Math.max(0, Math.min(60, Math.round(Number((await settings.get('market')).graceDays ?? 7) || 0))); }

/** The subscription in force today (latest one that has not ended, or ended within the grace days), or null. */
async function current(c, bizId) {
  return (c || db).one(`SELECT * FROM subscriptions WHERE business_id = $1 AND status = 'active' AND starts_on <= $2::date AND ends_on + $3::int >= $2::date
    ORDER BY ends_on DESC, id DESC LIMIT 1`, [bizId, istToday(), await graceDays()]);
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
  const grace = Math.max(0, Math.min(60, Math.round(Number(m.graceDays ?? 7) || 0)));
  const inGrace = !!(sub && daysLeft < 0);
  return {
    unlimited: admin, limit, used: Number(used.n), defaultLimit: Number(m.defaultLimit) || 0,
    subscription: s ? { id: s.id, plan_id: s.plan_id, plan_name: s.plan_name, price: Number(s.price), max_products: s.max_products, features: s.features || [], billing: s.billing, perks: s.perks || {},
      starts_on: ymd(s.starts_on), ends_on: ymd(s.ends_on), paid: s.paid, days_left: daysLeft, expired: !sub, in_grace: inGrace, grace_ends_on: addDays(ymd(s.ends_on), grace) } : null,
    graceDays: grace, renewOffer: m.renewOffer || '',
    hiddenWhenExpired: !!m.hideExpired, request: req
  };
}

/** Gives a plan to a business (admin). Starts today, or the day after the plan in force ends when `extend` is set. */
async function assign(c, adminId, bizId, planId, { startsOn, days, maxProducts, price, paid = false, note = '', extend = false, billing = 'custom' } = {}) {
  const plan = planOut(await c.one(`SELECT ${PLAN_COLS} FROM plans WHERE id = $1`, [planId]));
  if (!plan) throw bad('Choose a plan.');
  if (!BILLING.includes(billing)) billing = 'custom';
  if (billing === 'yearly' && plan.price_year === null) throw bad(`"${plan.name}" has no yearly price. Set one in the plan first.`);
  if (billing === 'trial' && !plan.trial_days) throw bad(`"${plan.name}" has no free trial.`);
  if (billing === 'trial' && await c.one(`SELECT 1 FROM subscriptions WHERE business_id = $1 AND billing = 'trial'`, [bizId])) throw bad('This partner has already had a free trial.');
  let start = startsOn || istToday();
  if (extend && !startsOn) { const cur = await latest(c, bizId); if (cur && ymd(cur.ends_on) >= istToday()) start = addDays(ymd(cur.ends_on), 1); }
  const n = days || ({ monthly: 30, yearly: 365, trial: plan.trial_days }[billing]) || plan.days;
  const listPrice = billing === 'yearly' ? plan.price_year : billing === 'trial' ? 0 : plan.price;
  const row = await c.one(`INSERT INTO subscriptions(business_id, plan_id, plan_name, price, max_products, features, starts_on, ends_on, paid, note, created_by, billing, perks)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
  [bizId, plan.id, plan.name, price === undefined || price === null ? listPrice : price, maxProducts === undefined || maxProducts === null ? plan.max_products : maxProducts,
    JSON.stringify(plan.features), start, addDays(start, n - 1), !!paid || billing === 'trial', note, adminId, billing, JSON.stringify(perksOf(plan))]);
  await c.q(`UPDATE plan_requests SET status = 'done' WHERE business_id = $1 AND status = 'pending'`, [bizId]);
  return row;
}


/** Every plan a business has had (newest first), for My plan → History. */
async function history(bizId) {
  const rows = await db.many(`SELECT id, plan_id, plan_name, price, billing, starts_on, ends_on, paid, status, max_products, created_at FROM subscriptions WHERE business_id = $1 ORDER BY starts_on DESC, id DESC`, [bizId]);
  const today = istToday();
  return rows.map((r) => ({ id: Number(r.id), plan_id: r.plan_id, plan_name: r.plan_name, price: Number(r.price), billing: r.billing, starts_on: ymd(r.starts_on), ends_on: ymd(r.ends_on),
    paid: r.paid, max_products: r.max_products, state: r.status === 'cancelled' ? 'cancelled' : ymd(r.starts_on) > today ? 'upcoming' : ymd(r.ends_on) < today ? 'ended' : 'active' }));
}

/** A one-page plan statement (PDF). Not a tax invoice – see PROGRESS.md (accountant to confirm). */
async function statementPdf(bizId, subId) {
  const s = await db.one('SELECT * FROM subscriptions WHERE id = $1 AND business_id = $2', [subId, bizId]);
  if (!s) return null;
  const biz = await db.one('SELECT * FROM businesses WHERE id = $1', [bizId]);
  const all = await settings.all();
  const pdf = require('./pdf');
  const cycle = { monthly: 'Monthly', yearly: 'Yearly', trial: 'Free trial', custom: 'Custom' }[s.billing] || 'Custom';
  const buf = await pdf.reportPdf({ biz: { ...biz, name: all.branding.appName || '369numis', address: '', phone: '', email: '', gstin: '' }, brand: all.branding.appName,
    logoPath: await require('./branding').brandPath('icon-192.png'), primary: all.theme.primary,
    title: `Plan statement #${s.id}`, subtitle: `For ${biz.name}`,
    summary: [{ label: 'Plan', value: s.plan_name }, { label: 'Billing', value: cycle }, { label: 'Amount', value: pdf.money(s.price) }, { label: 'Payment', value: s.paid ? 'Received' : 'Pending', color: s.paid ? '#15803D' : '#B45309' }],
    columns: [{ label: 'Plan', key: 'plan', width: 0.3 }, { label: 'From', key: 'from', width: 0.17 }, { label: 'To', key: 'to', width: 0.17 }, { label: 'Products', key: 'limit', width: 0.14, align: 'right' }, { label: 'Amount', key: 'amount', width: 0.22, align: 'right' }],
    rows: [{ plan: `${s.plan_name} (${cycle})`, from: pdf.dateFmt(ymd(s.starts_on)), to: pdf.dateFmt(ymd(s.ends_on)), limit: Number(s.max_products) ? String(s.max_products) : 'No limit', amount: pdf.money(s.price) }],
    totalsRow: { plan: 'Total', amount: pdf.money(s.price) } });
  return { buf, name: `plan-statement-${s.id}.pdf` };
}

/** Daily: reminds partners 7, 3 and 1 day before their plan ends, on the end day, and when the grace days run out (bell + email, once each). */
async function expiryAlerts(publicUrl) {
  const grace = await graceDays();
  const m = await settings.get('market');
  const today = istToday();
  // the latest subscription per business only (a renewal already lined up means no reminder)
  const rows = await db.many(`SELECT DISTINCT ON (s.business_id) s.*, b.name AS business, u.id AS user_id, u.email, u.name AS user_name, u.is_admin
    FROM subscriptions s JOIN businesses b ON b.id = s.business_id JOIN users u ON u.id = b.owner_user_id
    WHERE s.status = 'active' AND b.store_status = 'active' ORDER BY s.business_id, s.ends_on DESC, s.id DESC`);
  let sent = 0;
  for (const s of rows) {
    if (s.is_admin) continue;
    const left = Math.round((new Date(ymd(s.ends_on) + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 864e5);
    // the grace days are days 1…grace after the end day; the last reminder goes the day after (or up to 3 days later if the server was off)
    const kind = left === 7 ? 'd7' : left === 3 ? 'd3' : left === 1 ? 'd1' : left === 0 ? 'd0' : left < -grace && left >= -grace - 3 ? 'grace' : null;
    if (!kind) continue;
    const ins = await db.one('INSERT INTO plan_alerts (subscription_id, kind) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING kind', [s.id, kind]);
    if (!ins) continue;
    const end = new Date(ymd(s.ends_on) + 'T00:00:00Z').toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
    const title = kind === 'grace' ? `Your plan "${s.plan_name}" has fully ended` : kind === 'd0' ? `Your plan "${s.plan_name}" ends today` : `Your plan "${s.plan_name}" ends in ${left} day${left > 1 ? 's' : ''}`;
    const after = kind === 'grace'
      ? `The ${grace} extra days are over, so your shop now has the limits for shops without a plan. Nothing is deleted: renew to get everything back.`
      : kind === 'd0' ? `It ends on ${end}.${grace ? ` You keep your plan's limits for ${grace} more days.` : ''} Renew to keep selling without a break.`
        : `It ends on ${end}. Renew now to keep your listings and limits without a break.`;
    const body = `${after}${m.renewOffer ? ' ' + m.renewOffer : ''}`;
    await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,$2,$3,$4,$5)', [s.user_id, s.business_id, '⏳ ' + title, body, '/settings/plan']);
    try {
      if (await mailer.isConfigured()) {
        const html = await mailer.layout('Your plan', `<p>Namaste ${mailer.esc(s.user_name || '')},</p><p><b>${mailer.esc(title)}</b> for ${mailer.esc(s.business)}.</p><p>${mailer.esc(body)}</p>
          <p><a href="${mailer.esc((publicUrl || '') + '/settings/plan')}" style="display:inline-block;background:#1F4FD8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Renew or upgrade</a></p>`);
        await mailer.send({ to: s.email, subject: title, html, text: `${title}. ${body} ${(publicUrl || '')}/settings/plan` });
      }
    } catch (e) { /* email optional */ }
    sent++;
  }
  return { sent };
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
  const rows = await db.many(`SELECT b.id, b.name, b.shop_slug, b.shop_note, b.delivery_charge, b.free_delivery_above, b.delivery_time, b.gst_percent, b.gst_included, b.logo_version, b.market_rank, b.market_visible, b.address, b.whatsapp, b.phone, b.currency, b.offer_pct, b.offer_label, b.offer_until, (COALESCE(b.upi_id, '') <> '') AS upi_ok,
      u.is_admin AS owner_admin,
      EXISTS (SELECT 1 FROM subscriptions s WHERE s.business_id = b.id AND s.status = 'active' AND s.starts_on <= $1::date AND s.ends_on + $2::int >= $1::date) AS has_plan,
      (SELECT count(*)::int FROM items i WHERE i.business_id = b.id AND i.active AND i.in_shop) AS products,
      b.verified, (SELECT s.perks FROM subscriptions s WHERE s.business_id = b.id AND s.status = 'active' AND s.starts_on <= $1::date AND s.ends_on + $2::int >= $1::date ORDER BY s.ends_on DESC, s.id DESC LIMIT 1) AS perks,
      (SELECT min(i.created_at) FROM items i WHERE i.business_id = b.id AND i.in_shop) AS first_listed
    FROM businesses b JOIN users u ON u.id = b.owner_user_id
    WHERE b.shop_enabled AND b.shop_slug IS NOT NULL ORDER BY b.market_rank, b.id`, [today, await graceDays()]);
  const rankOf = new Map((ranks || []).map((id, k) => [Number(id), k]));
  const hide = hidden ? new Set(hidden.map(Number)) : null;
  return rows
    .filter((b) => (hide ? !hide.has(Number(b.id)) : b.market_visible))
    .filter((b) => !m.hideExpired || b.owner_admin || b.has_plan)
    .sort((a, b) => (rankOf.size ? (rankOf.get(Number(a.id)) ?? 1e9) - (rankOf.get(Number(b.id)) ?? 1e9) : 0))
    .map((b) => ({ ...b, delivery_default: m.deliveryDefault, free_default: m.freeDeliveryDefault }));
}

const MARKET_ITEM = `i.id, i.business_id, i.code, i.name, i.sale_price, i.discount_pct, i.mrp AS list_mrp, i.gift, ${offers.RATING_SQL}, ${offers.FLOOR_SQL}, i.stock, i.unit, i.created_at, c.name AS category,
  (SELECT sc.name FROM categories sc WHERE sc.id = i.subcategory_id) AS subcategory, i.region, i.country, i.denomination, i.year_series, i.governor, i.serial_no, i.fancy_type, i.grade,
  i.item_type, i.ruler, i.metal, i.mint_mark, i.catalog_ref, i.genuine, i.one_of_a_kind, i.offers_ok, i.listed_at,
  COALESCE((SELECT json_agg(f.id ORDER BY f.position, f.id) FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo'), '[]') AS photos,
  EXISTS (SELECT 1 FROM order_holds h WHERE h.item_id = i.id AND h.released_at IS NULL AND h.until > now()) AS held, i.featured, length(COALESCE(i.description, '')) AS desc_len`;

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
    return { id: i.id, code: i.code, name: i.name, ...offers.priced(i.sale_price, i.discount_pct, b, i._floor, i.list_mrp), rating: offers.ratingOf(i.rating), gift: !!i.gift, stock: Number(i.stock), inStock: Number(i.stock) > 0 && !i.held, reserved: Number(i.stock) > 0 && !!i.held, unit: i.unit, created_at: i.created_at,
      category: i.category, subcategory: i.subcategory, country: i.country, denomination: i.denomination, year_series: i.year_series, governor: i.governor,
      serial_no: i.serial_no, fancy_type: i.fancy_type, grade: i.grade, region: i.region, photos: i.photos, shop: b.shop_slug,
      item_type: i.item_type, ruler: i.ruler, metal: i.metal, mint_mark: i.mint_mark, catalog_ref: i.catalog_ref, genuine: !!i.genuine, one_of_a_kind: !!i.one_of_a_kind, offers_ok: !!i.offers_ok, listed_at: i.listed_at,
      _biz: Number(i.business_id), _featured: !!i.featured, _descLen: Number(i.desc_len) || 0 };
  });
}

const shopCard = (b) => ({ id: Number(b.id), slug: b.shop_slug, name: b.name, platform: !!b.owner_admin, note: b.shop_note, products: b.products, currency: b.currency, offer: offers.shopOffer(b),
  verified: !!(b.verified || b.owner_admin || (b.perks && b.perks.verified_badge)), upiOk: !!b.upi_ok,
  logo: b.logo_version ? `/api/shop/${b.shop_slug}/logo?v=${b.logo_version}` : null,
  delivery: terms.deliveryOf(b, b.delivery_default, b.free_default), gst: terms.gstOf(b) });

module.exports = { BILLING, PERK_KEYS, perksOf, perksFor, checkPhotos, checkFeatured, istToday, addDays, ymd, listPlans, planOut, PLAN_COLS, current, latest, limitFor, checkLimit, statusFor, history, statementPdf, expiryAlerts, graceDays, assign, tellOwner, marketShops, marketItems, shopCard };

/* The four standard plans (Admin → Partners & plans → "Add the 4 standard plans"). Prices and limits are starting
   values the admin edits; commission is 0 until the admin sets it. Added only when no plan of that name exists. */
const STANDARD = [
  { name: 'Fine', description: 'For new sellers starting with a small collection.', price: 199, price_year: 1990, max_products: 25, tier: 1, photos_per_item: 4, boost: 0, featured_slots: 0, analytics: 'basic', verified_badge: false, customization: false, support: 'email',
    features: ['25 active listings', '4 photos per item', 'Basic shop report', 'Email support'] },
  { name: 'Very Fine', description: 'For regular sellers who list every week.', price: 499, price_year: 4990, max_products: 100, tier: 2, photos_per_item: 6, boost: 25, featured_slots: 1, analytics: 'standard', verified_badge: true, customization: false, support: 'chat',
    features: ['100 active listings', '6 photos per item', 'Small home page boost', '1 featured item', 'Verified seller badge', 'Chat support'] },
  { name: 'Uncirculated', description: 'For busy dealers with a large stock.', price: 999, price_year: 9990, max_products: 500, tier: 3, photos_per_item: 10, boost: 50, featured_slots: 4, analytics: 'advanced', verified_badge: true, customization: true, support: 'phone', highlight: true,
    features: ['500 active listings', '10 photos per item', 'Higher home page boost', '4 featured items', 'Verified seller badge', 'Shop page customisation', 'Phone support'] },
  { name: 'Proof', description: 'For the largest dealers: no listing limit.', price: 1999, price_year: 19990, max_products: 0, tier: 4, photos_per_item: 12, boost: 75, featured_slots: 10, analytics: 'full', verified_badge: true, customization: true, support: 'dedicated',
    features: ['Unlimited listings', '12 photos per item', 'Highest home page boost (still capped)', '10 featured items', 'Verified seller badge', 'Shop page customisation', 'Dedicated support'] }
];
async function addStandard(c, names = null) {
  const added = [];
  for (const [k, p0] of STANDARD.entries()) {
    const p = names && names[k] ? { ...p0, name: names[k] } : p0;
    if (await c.one('SELECT 1 FROM plans WHERE lower(name) = lower($1)', [p.name])) continue;
    added.push(await c.one(`INSERT INTO plans(name, description, price, price_year, days, max_products, features, highlight, active, sort, tier, photos_per_item, boost, featured_slots, commission_pct, analytics, verified_badge, customization, support, trial_days)
      VALUES ($1,$2,$3,$4,30,$5,$6,$7,true,$8,$9,$10,$11,$12,0,$13,$14,$15,$16,14) RETURNING ${PLAN_COLS}`,
    [p.name, p.description, p.price, p.price_year, p.max_products, JSON.stringify(p.features), !!p.highlight, p.tier, p.tier, p.photos_per_item, p.boost, p.featured_slots, p.analytics, p.verified_badge, p.customization, p.support]));
  }
  return added.map(planOut);
}
module.exports.STANDARD = STANDARD;
module.exports.addStandard = addStandard;
