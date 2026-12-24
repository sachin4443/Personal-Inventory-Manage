'use strict';
/* Market intelligence per product, branch transfers, and the owner dashboard.
   Every price shown is labelled "estimate" or "confirmed sale" and carries its source and date. Nothing is invented:
   without data, the answer says so. */
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, conflict, notFound } = require('../lib/errors');
const { requireBiz, seesCost } = require('../middleware');
const activity = require('../services/activity');
const offerplans = require('../services/offerplans');
const { nextNumber } = require('../services/business');

const RARITY = ['', 'common', 'scarce', 'rare', 'very_rare'];
const DEMAND = ['', 'low', 'medium', 'high'];
const num = (x) => (x === null || x === undefined ? null : Number(x));

async function itemOf(bizId, id) {
  const it = await db.one(`SELECT i.id, i.name, i.item_type, i.country, i.denomination, i.year_series, i.grade, i.category_id, i.sale_price, i.cost_price, i.stock, i.rarity, i.demand,
      COALESCE(i.acquired_on, i.created_at::date) AS since FROM items i WHERE i.business_id = $1 AND i.id = $2`, [bizId, id]);
  if (!it) throw notFound('Product not found.');
  return it;
}

/** Products like this one: same type, country and denomination when known, else the same category. */
function similarWhere(it, p) {
  const conds = [];
  if (it.denomination && it.country) {
    p.push(it.country.toLowerCase(), it.denomination.toLowerCase());
    conds.push(`lower(s.country) = $${p.length - 1} AND lower(s.denomination) = $${p.length}`);
    if (it.item_type) { p.push(it.item_type); conds.push(`s.item_type = $${p.length}`); }
  } else if (it.category_id) {
    p.push(it.category_id); conds.push(`s.category_id = $${p.length}`);
  } else return null;
  return conds.join(' AND ');
}

async function marketView(req, id) {
  const it = await itemOf(req.biz.id, id);
  const history = await db.many(`SELECT m.id, m.kind, m.low, m.high, m.amount, m.source, m.source_url, m.observed_on, m.note, u.name AS by
    FROM market_prices m LEFT JOIN users u ON u.id = m.created_by WHERE m.business_id = $1 AND m.item_id = $2 ORDER BY m.observed_on DESC, m.id DESC LIMIT 100`, [req.biz.id, id]);
  const ownSales = await db.many(`SELECT t.date AS observed_on, l.rate AS amount, t.number FROM txn_lines l JOIN txns t ON t.id = l.txn_id
    WHERE t.business_id = $1 AND t.type = 'sale' AND l.item_id = $2 ORDER BY t.date DESC LIMIT 20`, [req.biz.id, id]);
  const p = [req.biz.id, id];
  const where = similarWhere(it, p);
  let similar = [];
  if (where) {
    similar = await db.many(`SELECT * FROM (
        SELECT s.id AS item_id, s.name, s.grade, t.date AS observed_on, l.rate AS amount, 'Our sale ' || t.number AS source, '' AS source_url, 'confirmed_sale' AS kind
          FROM txn_lines l JOIN txns t ON t.id = l.txn_id JOIN items s ON s.id = l.item_id
          WHERE t.business_id = $1 AND t.type = 'sale' AND s.id <> $2 AND t.date > CURRENT_DATE - 365 AND ${where}
        UNION ALL
        SELECT s.id, s.name, s.grade, m.observed_on, m.amount, m.source, m.source_url, m.kind
          FROM market_prices m JOIN items s ON s.id = m.item_id
          WHERE m.business_id = $1 AND m.kind = 'confirmed_sale' AND s.id <> $2 AND m.observed_on > CURRENT_DATE - 365 AND ${where}
      ) x ORDER BY observed_on DESC LIMIT 12`, p);
  }
  const yearAgo = Date.now() - 365 * 864e5;
  const recent = history.filter((m) => new Date(m.observed_on).getTime() > yearAgo);
  const est = recent.filter((m) => m.kind === 'estimate');
  const sold = [...recent.filter((m) => m.kind === 'confirmed_sale').map((m) => Number(m.amount)), ...ownSales.filter((s) => new Date(s.observed_on).getTime() > yearAgo).map((s) => Number(s.amount))].filter((x) => x > 0);
  const range = {
    estimate: est.length ? { low: Math.min(...est.map((m) => Number(m.low ?? m.amount)).filter((x) => x > 0)), high: Math.max(...est.map((m) => Number(m.high ?? m.amount)).filter((x) => x > 0)), count: est.length, latest: est[0].observed_on } : null,
    confirmed: sold.length ? { low: Math.min(...sold), high: Math.max(...sold), count: sold.length } : null
  };
  const signals = {
    wishlists: Number((await db.one('SELECT count(*)::int AS n FROM wishlists WHERE item_id = $1', [id])).n),
    openLeads: Number((await db.one(`SELECT count(*)::int AS n FROM leads WHERE business_id = $1 AND item_id = $2 AND stage NOT IN ('won','lost')`, [req.biz.id, id])).n),
    daysInStock: Number(it.stock) > 0 ? Math.floor((Date.now() - new Date(it.since)) / 864e5) : null
  };
  const offer = await db.one(`SELECT id, pct, price_after, source, reason, status FROM offer_proposals WHERE item_id = $1 AND status IN ('pending','approved','review') ORDER BY id DESC LIMIT 1`, [id]);
  const out = { item: { id: it.id, name: it.name, salePrice: num(it.sale_price), rarity: it.rarity, demand: it.demand, stock: num(it.stock) }, history, ownSales, similar, range, signals, offer };
  if (seesCost(req)) out.item.costPrice = num(it.cost_price);
  return out;
}

function itemIntelRoutes() {
  const r = express.Router();
  r.get('/:id', requireBiz('viewer'), h((req) => marketView(req, v.id(req.params.id))));
  // a price seen elsewhere, typed in by staff: always with its source
  r.post('/:id/prices', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    await itemOf(req.biz.id, id);
    const b = req.body || {};
    const kind = v.oneOf(b.kind, ['estimate', 'confirmed_sale'], { field: 'Type' });
    const amount = v.round2(v.num(b.amount, { field: 'Price', min: 0.01 }));
    const url = v.str(b.sourceUrl, { field: 'Link', max: 500 });
    if (url && !/^https?:\/\//.test(url)) throw bad('The link must start with https://');
    const on = b.observedOn ? v.str(b.observedOn, { max: 10 }) : null;
    const istToday = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // dates are Indian dates
    if (on && (!/^\d{4}-\d{2}-\d{2}$/.test(on) || on > istToday)) throw bad('Choose a date that is not in the future.');
    await db.q(`INSERT INTO market_prices(business_id, item_id, kind, amount, source, source_url, observed_on, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::date, (now() AT TIME ZONE 'Asia/Kolkata')::date),$8,$9)`,
      [req.biz.id, id, kind, amount, v.str(b.source, { field: 'Source (where you saw it)', max: 200, required: true }), url, on, v.str(b.note, { max: 500 }), req.user.id]);
    await activity.log(req, 'intel.price', String(id), `${kind} ${amount}`);
    return marketView(req, id);
  }));
  r.delete('/:id/prices/:pid', requireBiz('manager'), h(async (req) => {
    const id = v.id(req.params.id);
    const row = await db.one('DELETE FROM market_prices WHERE business_id = $1 AND item_id = $2 AND id = $3 RETURNING id', [req.biz.id, id, v.id(req.params.pid)]);
    if (!row) throw notFound();
    return marketView(req, id);
  }));
  r.put('/:id/tags', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    await itemOf(req.biz.id, id);
    const b = req.body || {};
    await db.actor.as('staff', () => db.q('UPDATE items SET rarity = $3, demand = $4 WHERE business_id = $1 AND id = $2', [req.biz.id, id, v.oneOf(b.rarity || '', RARITY, { field: 'Rarity' }), v.oneOf(b.demand || '', DEMAND, { field: 'Demand' })]));
    return marketView(req, id);
  }));
  // an offer suggestion for this one product, from its market estimate or its age; limits apply; the owner still approves
  r.post('/:id/suggest-offer', requireBiz('manager'), h(async (req) => {
    const id = v.id(req.params.id);
    await itemOf(req.biz.id, id);
    const out = await offerplans.suggest(req.biz, req.user.id, { itemId: id });
    return { made: out.made, skipped: out.skipped, view: await marketView(req, id) };
  }));
  return r;
}

/* ---------------- branch transfers ---------------- */
async function transferView(bizId, id) {
  const t = await db.one(`SELECT t.*, place_path(t.from_place) AS from_name, place_path(t.to_place) AS to_name, s.name AS sent_by_name, r.name AS received_by_name
    FROM transfers t LEFT JOIN users s ON s.id = t.sent_by LEFT JOIN users r ON r.id = t.received_by WHERE t.business_id = $1 AND t.id = $2`, [bizId, id]);
  if (!t) throw notFound('Transfer not found.');
  t.lines = await db.many(`SELECT l.item_id, i.name, i.code, place_path(l.from_place) AS from_name, place_path(i.place_id) AS now_at FROM transfer_lines l JOIN items i ON i.id = l.item_id WHERE l.transfer_id = $1 ORDER BY i.name`, [id]);
  return t;
}

function transferRoutes() {
  const r = express.Router();
  r.get('/', requireBiz('viewer'), h((req) => db.many(`SELECT t.id, t.number, t.status, t.sent_at, t.received_at, place_path(t.from_place) AS from_name, place_path(t.to_place) AS to_name,
      (SELECT count(*)::int FROM transfer_lines l WHERE l.transfer_id = t.id) AS items
    FROM transfers t WHERE t.business_id = $1 ORDER BY (t.status = 'in_transit') DESC, t.id DESC LIMIT 300`, [req.biz.id])));
  r.get('/:id', requireBiz('viewer'), h((req) => transferView(req.biz.id, v.id(req.params.id))));
  r.post('/', requireBiz('staff'), h(async (req) => {
    const b = req.body || {};
    const to = v.id(b.toPlace, 'destination');
    const ids = [...new Set((Array.isArray(b.itemIds) ? b.itemIds : []).map((x) => v.id(x, 'product')))];
    if (!ids.length) throw bad('Choose the pieces to send.');
    if (ids.length > 500) throw bad('At most 500 pieces in one transfer.');
    const id = await db.tx(async (c) => {
      if (!await c.one('SELECT 1 FROM places WHERE business_id = $1 AND id = $2 AND active', [req.biz.id, to])) throw bad('Unknown destination.');
      const items = await c.many('SELECT id, name, place_id, stock FROM items WHERE business_id = $1 AND id = ANY($2) FOR UPDATE', [req.biz.id, ids]);
      if (items.length !== ids.length) throw bad('Some pieces were not found.');
      const busy = await c.many(`SELECT i.name, t.number FROM transfer_lines l JOIN transfers t ON t.id = l.transfer_id JOIN items i ON i.id = l.item_id WHERE l.item_id = ANY($1) AND t.status = 'in_transit'`, [ids]);
      if (busy.length) throw conflict(`Already on the way: ${busy.map((x) => `${x.name} (${x.number})`).join(', ')}.`);
      const here = items.filter((i) => Number(i.place_id) === to);
      if (here.length) throw bad(`Already at the destination: ${here.map((i) => i.name).join(', ')}.`);
      const froms = [...new Set(items.map((i) => i.place_id || 0))];
      const number = 'TR-' + String(await nextNumber(c, req.biz.id, 'transfer')).padStart(4, '0');
      const t = await c.one(`INSERT INTO transfers(business_id, number, from_place, to_place, note, sent_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [req.biz.id, number, froms.length === 1 && froms[0] ? froms[0] : null, to, v.str(b.note, { max: 300 }), req.user.id]);
      for (const i of items) await c.q('INSERT INTO transfer_lines(transfer_id, item_id, from_place) VALUES ($1,$2,$3)', [t.id, i.id, i.place_id]);
      return t.id;
    });
    await activity.log(req, 'transfer.send', String(id), `${ids.length} piece(s)`);
    return transferView(req.biz.id, id);
  }));
  // on arrival: pieces that arrived move to the destination; anything missing is listed and stays where it was
  r.post('/:id/receive', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    const missing = [...new Set((Array.isArray((req.body || {}).missing) ? req.body.missing : []).map((x) => v.id(x)))];
    await db.tx(async (c) => {
      const t = await c.one(`SELECT * FROM transfers WHERE business_id = $1 AND id = $2 FOR UPDATE`, [req.biz.id, id]);
      if (!t) throw notFound('Transfer not found.');
      if (t.status !== 'in_transit') throw conflict('This transfer is already closed.');
      const lines = await c.many('SELECT item_id FROM transfer_lines WHERE transfer_id = $1', [id]);
      const arrived = lines.map((l) => Number(l.item_id)).filter((x) => !missing.includes(x));
      await db.actor.as(`transfer ${t.number}`, () => c.q('UPDATE items SET place_id = $3 WHERE business_id = $1 AND id = ANY($2)', [req.biz.id, arrived, t.to_place]));
      await c.q(`UPDATE transfers SET status = 'received', received_by = $2, received_at = now(), missing = $3 WHERE id = $1`, [id, req.user.id, JSON.stringify(missing)]);
    });
    if (missing.length) {
      const owners = await db.many(`SELECT user_id FROM memberships WHERE business_id = $1 AND role IN ('owner','manager')`, [req.biz.id]);
      for (const o of owners) await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,$2,$3,$4,$5)', [o.user_id, req.biz.id, '⚠️ Transfer arrived with pieces missing', `${missing.length} piece(s) did not arrive.`, `/items/transfers/${id}`]);
    }
    await activity.log(req, 'transfer.receive', String(id), missing.length ? `${missing.length} missing` : '');
    return transferView(req.biz.id, id);
  }));
  r.post('/:id/cancel', requireBiz('manager'), h(async (req) => {
    const id = v.id(req.params.id);
    const row = await db.one(`UPDATE transfers SET status = 'cancelled' WHERE business_id = $1 AND id = $2 AND status = 'in_transit' RETURNING id`, [req.biz.id, id]);
    if (!row) throw conflict('Only a transfer on the way can be cancelled.');
    return transferView(req.biz.id, id);
  }));
  return r;
}

/* ---------------- owner dashboard ---------------- */
function ownerDashboardRoutes() {
  const r = express.Router();
  r.get('/', requireBiz('manager'), h(async (req) => {
    const B = req.biz.id;
    const one = (sql, p = [B]) => db.one(sql, p);
    const cost = seesCost(req);
    const byPlace = await db.many(`SELECT coalesce(place_path(i.place_id), 'No place set') AS place, count(*)::int AS pieces, sum(i.stock)::numeric AS qty,
        sum(i.stock * i.sale_price)::numeric(14,2) AS sale_value ${cost ? ', sum(i.stock * i.cost_price)::numeric(14,2) AS cost_value' : ''}
      FROM items i WHERE i.business_id = $1 AND i.active AND i.stock > 0 GROUP BY 1 ORDER BY sale_value DESC NULLS LAST LIMIT 30`, [B]);
    const ageing = await db.many(`SELECT CASE WHEN d < 90 THEN 'under 90 days' WHEN d < 180 THEN '90–180 days' WHEN d < 365 THEN '180–365 days' ELSE 'over a year' END AS bucket,
        count(*)::int AS pieces, sum(sale_price * stock)::numeric(14,2) AS sale_value
      FROM (SELECT CURRENT_DATE - COALESCE(acquired_on, created_at::date) AS d, sale_price, stock FROM items WHERE business_id = $1 AND active AND stock > 0) x GROUP BY 1`, [B]);
    const sales = await one(`SELECT coalesce(sum(total) FILTER (WHERE date > CURRENT_DATE - 30), 0)::numeric(14,2) AS d30, coalesce(sum(total) FILTER (WHERE date > CURRENT_DATE - 90), 0)::numeric(14,2) AS d90,
        count(*) FILTER (WHERE date > CURRENT_DATE - 30)::int AS bills30 FROM txns WHERE business_id = $1 AND type = 'sale'`);
    const topCats = await db.many(`SELECT coalesce(c.name, 'No category') AS category, sum(l.qty * l.rate)::numeric(14,2) AS sales ${cost ? ', sum(l.qty * (l.rate - coalesce(i.cost_price, 0)))::numeric(14,2) AS margin' : ''}
      FROM txn_lines l JOIN txns t ON t.id = l.txn_id LEFT JOIN items i ON i.id = l.item_id LEFT JOIN categories c ON c.id = i.category_id
      WHERE t.business_id = $1 AND t.type = 'sale' AND t.date > CURRENT_DATE - 90 GROUP BY 1 ORDER BY sales DESC LIMIT 8`, [B]);
    const owed = await one(`SELECT coalesce(sum(total - paid - credited), 0)::numeric(14,2) AS amt FROM txns WHERE business_id = $1 AND type = 'sale' AND total - paid - credited > 0.004`);
    const leads = await db.many(`SELECT stage, count(*)::int AS n FROM leads WHERE business_id = $1 GROUP BY stage`, [B]);
    const counts = await one(`SELECT
        (SELECT count(*)::int FROM chat_threads WHERE business_id = $1 AND status = 'waiting') AS chats_waiting,
        (SELECT count(*)::int FROM offer_proposals WHERE business_id = $1 AND status IN ('pending','review')) AS offers_to_decide,
        (SELECT count(*)::int FROM orders WHERE business_id = $1 AND status = 'new') AS orders_new,
        (SELECT count(*)::int FROM transfers WHERE business_id = $1 AND status = 'in_transit') AS transfers_on_way,
        (SELECT count(*)::int FROM items i WHERE i.business_id = $1 AND i.active AND i.stock > 0 AND i.sale_price >= 1000
          AND NOT EXISTS (SELECT 1 FROM market_prices m WHERE m.item_id = i.id AND m.observed_on > CURRENT_DATE - 90)) AS need_price_check`);
    return { byPlace, ageing, sales, topCats, owed: owed.amt, leads: Object.fromEntries(leads.map((l) => [l.stage, l.n])), counts, seesCost: cost };
  }));
  return r;
}

module.exports = { itemIntelRoutes, transferRoutes, ownerDashboardRoutes, marketView };
