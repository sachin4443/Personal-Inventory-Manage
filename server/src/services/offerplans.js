'use strict';
/**
 * Smart offers: proposed discounts with their reason, price source and date. Nothing changes a price until the owner
 * approves. Limits (max discount, min margin) are checked when proposed, when approved and again at every recheck.
 * Sources:
 *  - market: our price is above what similar items were found for on other sites (price_checks, labelled estimate)
 *  - ageing: the piece has been in stock longer than the ageing alert days
 *  - manual: a person proposes it with a written reason
 */
const db = require('../db');
const offers = require('./offers');

const DEFAULT_CAP = 20; // suggestions never go above this, even when no limit is set
const AGEING_PCT = 10;
const round = (n) => Math.round(n * 100) / 100;

/** Highest whole-number % ≤ want that passes the limits; 0 when none does. */
function fit(b, item, want) {
  let pct = Math.min(Math.floor(want), b.offer_max_discount != null ? Number(b.offer_max_discount) : DEFAULT_CAP);
  while (pct >= 1 && offers.limitProblem(b, { salePrice: item.sale_price, cost: item.cost_price, pct })) pct--;
  return pct >= 1 ? pct : 0;
}
const after = (price, pct) => Math.round(Number(price) * (100 - pct) / 100);
const inr = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const dmy = (d) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

async function insert(c, b, item, pct, source, reason, detail, sourceDate, userId, until) {
  return c.one(`INSERT INTO offer_proposals(business_id, item_id, pct, price_before, price_after, source, reason, source_detail, source_date, created_by, until)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING id`,
  [b.id, item.id, pct, item.sale_price, after(item.sale_price, pct), source, reason, JSON.stringify(detail || {}), sourceDate, userId || null, until || null]);
}

/** Look through stock and propose offers where the data supports one. Returns how many were made. */
async function suggest(b, userId, { itemId = null } = {}) {
  const fresh = Number(b.offer_recheck_days) || 30;
  const ageingDays = Number(b.alert_ageing_days) || 180;
  const rows = await db.many(`SELECT i.id, i.name, i.sale_price, i.cost_price, COALESCE(i.acquired_on, i.created_at::date) AS since,
      p.found, p.low, p.high, p.typical, p.by, p.matches, p.confidence, p.checked_at
    FROM items i LEFT JOIN price_checks p ON p.business_id = i.business_id AND p.item_id = i.id
    WHERE i.business_id = $1 AND i.active AND i.stock > 0 AND i.sale_price > 0 AND COALESCE(i.discount_pct, 0) = 0
      AND NOT EXISTS (SELECT 1 FROM offer_proposals o WHERE o.item_id = i.id AND o.status IN ('pending', 'approved', 'review'))
      AND ($2::bigint IS NULL OR i.id = $2)
    ORDER BY i.id LIMIT 2000`, [b.id, itemId]);
  let made = 0; const skipped = [];
  for (const it of rows) {
    if (made >= 200) break;
    const price = Number(it.sale_price);
    const marketOk = it.found && Number(it.typical) > 0 && it.checked_at && (Date.now() - new Date(it.checked_at)) / 864e5 <= fresh;
    if (marketOk && Number(it.typical) < price * 0.97) {
      const pct = fit(b, it, (1 - Number(it.typical) / price) * 100);
      if (!pct) { skipped.push({ id: it.id, name: it.name, why: 'margin limit' }); continue; }
      const reason = `Similar items were found for about ${inr(it.typical)} (${inr(it.low)}–${inr(it.high)}) on other sites; ours is ${inr(price)}. Estimate, checked ${dmy(it.checked_at)}${it.by ? ' by ' + it.by : ''}.`;
      const detail = { low: Number(it.low), high: Number(it.high), typical: Number(it.typical), by: it.by, confidence: it.confidence, label: 'estimate',
        matches: (it.matches || []).slice(0, 5).map((m) => ({ title: m.title || m.site || '', url: m.url || '', price: m.price ?? null })) };
      if (await insert(db, b, it, pct, 'market', reason, detail, it.checked_at, userId)) made++;
      continue;
    }
    const days = Math.floor((Date.now() - new Date(it.since)) / 864e5);
    if (days >= ageingDays) {
      const pct = fit(b, it, AGEING_PCT);
      if (!pct) { skipped.push({ id: it.id, name: it.name, why: 'margin limit' }); continue; }
      const reason = `In stock for ${days} days (since ${dmy(it.since)}) without a sale.`;
      if (await insert(db, b, it, pct, 'ageing', reason, { days, since: it.since }, new Date(), userId)) made++;
    }
  }
  return { made, skipped: skipped.length };
}

async function propose(b, userId, { itemId, pct, reason, until }) {
  const it = await db.one('SELECT id, name, sale_price, cost_price, discount_pct FROM items WHERE business_id = $1 AND id = $2 AND active', [b.id, itemId]);
  if (!it) return { error: 'Product not found.' };
  if (!(Number(it.sale_price) > 0)) return { error: 'The product has no price yet.' };
  const why = offers.limitProblem(b, { salePrice: it.sale_price, cost: it.cost_price, pct });
  if (why) return { error: why };
  const row = await insert(db, b, it, pct, 'manual', reason, {}, new Date(), userId, until);
  if (!row) return { error: 'This product already has an open offer.' };
  return { id: row.id };
}

/** Approve: limits are checked again against today's price and cost, then the discount is set. */
async function approve(b, id, userId, note) {
  return db.tx(async (c) => {
    const o = await c.one(`SELECT * FROM offer_proposals WHERE business_id = $1 AND id = $2 FOR UPDATE`, [b.id, id]);
    if (!o) return { error: 'Offer not found.', status: 404 };
    if (!['pending', 'review'].includes(o.status)) return { error: `This offer is already ${o.status}.`, status: 409 };
    const it = await c.one('SELECT id, sale_price, cost_price FROM items WHERE id = $1 FOR UPDATE', [o.item_id]);
    if (Number(it.sale_price) !== Number(o.price_before)) return { error: `The price changed since this was proposed (${inr(o.price_before)} → ${inr(it.sale_price)}). Reject it and propose again.`, status: 409 };
    const why = offers.limitProblem(b, { salePrice: it.sale_price, cost: it.cost_price, pct: o.pct });
    if (why) return { error: why, status: 400 };
    await db.actor.as('offer', () => c.q('UPDATE items SET discount_pct = $2, offer_id = $3, updated_at = now() WHERE id = $1', [o.item_id, o.pct, o.id]));
    await c.q(`UPDATE offer_proposals SET status = 'approved', decided_by = $2, decided_at = now(), decide_note = $3, review_reason = '', rechecked_at = now() WHERE id = $1`, [id, userId, note || '']);
    return { ok: true };
  });
}

async function reject(b, id, userId, note) {
  const row = await db.one(`UPDATE offer_proposals SET status = 'rejected', decided_by = $3, decided_at = now(), decide_note = $4 WHERE business_id = $1 AND id = $2 AND status IN ('pending', 'review') RETURNING id, item_id`, [b.id, id, userId, note || '']);
  if (!row) return { error: 'Only an open offer can be rejected.', status: 409 };
  // a flagged offer that was live: its discount goes too
  await db.actor.as('offer', () => db.q('UPDATE items SET discount_pct = 0, offer_id = NULL, updated_at = now() WHERE id = $1 AND offer_id = $2', [row.item_id, id]));
  return { ok: true };
}

async function end(b, id, why) {
  const row = await db.one(`UPDATE offer_proposals SET status = 'ended', ended_at = now(), decide_note = CASE WHEN $3 = '' THEN decide_note ELSE $3 END
    WHERE business_id = $1 AND id = $2 AND status IN ('approved', 'review') RETURNING item_id`, [b.id, id, why || '']);
  if (!row) return { error: 'Only a live offer can be ended.', status: 409 };
  await db.actor.as('offer', () => db.q('UPDATE items SET discount_pct = 0, offer_id = NULL, updated_at = now() WHERE id = $1 AND offer_id = $2', [row.item_id, id]));
  return { ok: true };
}

/**
 * Recheck live offers that are due (every offer_recheck_days): flag for review when the price, cost or market data
 * moved, or the limits no longer hold; end offers whose date passed or whose piece is sold. Returns counts.
 */
async function recheck(b, { force = false } = {}) {
  const days = Number(b.offer_recheck_days) || 30;
  const live = await db.many(`SELECT o.*, i.sale_price, i.cost_price, i.stock, i.discount_pct, i.offer_id, p.typical AS m_typical, p.checked_at AS m_checked
    FROM offer_proposals o JOIN items i ON i.id = o.item_id LEFT JOIN price_checks p ON p.business_id = o.business_id AND p.item_id = o.item_id
    WHERE o.business_id = $1 AND o.status = 'approved' ${force ? '' : `AND COALESCE(o.rechecked_at, o.decided_at) <= now() - make_interval(days => $2)`}`, force ? [b.id] : [b.id, days]);
  let flagged = 0; let ended = 0;
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  for (const o of live) {
    if (o.until && String(o.until instanceof Date ? o.until.toISOString().slice(0, 10) : o.until) < today) { await end(b, o.id, 'Offer date passed'); ended++; continue; }
    if (Number(o.stock) <= 0) { await db.q(`UPDATE offer_proposals SET status = 'ended', ended_at = now(), decide_note = 'Sold' WHERE id = $1`, [o.id]); ended++; continue; }
    if (Number(o.offer_id) !== Number(o.id) || Number(o.discount_pct) !== Number(o.pct)) { await db.q(`UPDATE offer_proposals SET status = 'ended', ended_at = now(), decide_note = 'Discount changed by hand' WHERE id = $1`, [o.id]); ended++; continue; }
    const why = [];
    if (Number(o.sale_price) !== Number(o.price_before)) why.push(`Price changed from ${inr(o.price_before)} to ${inr(o.sale_price)}.`);
    const lim = offers.limitProblem(b, { salePrice: o.sale_price, cost: o.cost_price, pct: o.pct });
    if (lim) why.push(lim);
    if (o.source === 'market') {
      const was = Number(o.source_detail && o.source_detail.typical);
      if (o.m_checked && o.source_date && new Date(o.m_checked) > new Date(o.source_date) && was > 0 && Math.abs(Number(o.m_typical) - was) / was > 0.1) why.push(`Market estimate moved from ${inr(was)} to ${inr(o.m_typical)} (checked ${dmy(o.m_checked)}).`);
      else if (!o.m_checked || (Date.now() - new Date(o.m_checked)) / 864e5 > days) why.push(`The market price was last checked ${o.m_checked ? dmy(o.m_checked) : 'never'}. Check it again in Market prices.`);
    }
    if (why.length) {
      await db.q(`UPDATE offer_proposals SET status = 'review', review_reason = $2, rechecked_at = now() WHERE id = $1`, [o.id, why.join(' ')]);
      flagged++;
    } else await db.q('UPDATE offer_proposals SET rechecked_at = now() WHERE id = $1', [o.id]);
  }
  return { checked: live.length, flagged, ended };
}

/** Daily: recheck every business once; owners and managers hear about flagged offers. */
async function dailyRecheck() {
  const bizs = await db.many(`UPDATE businesses SET offer_recheck_on = (now() AT TIME ZONE 'Asia/Kolkata')::date
    WHERE (offer_recheck_on IS NULL OR offer_recheck_on < (now() AT TIME ZONE 'Asia/Kolkata')::date)
      AND EXISTS (SELECT 1 FROM offer_proposals o WHERE o.business_id = businesses.id AND o.status = 'approved') RETURNING *`);
  for (const b of bizs) {
    const r = await recheck(b);
    if (r.flagged) {
      const users = await db.many(`SELECT user_id FROM memberships WHERE business_id = $1 AND role IN ('owner', 'manager')`, [b.id]);
      for (const u of users) await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,$2,$3,$4,$5)', [u.user_id, b.id, `${r.flagged} offer(s) need review`, 'Price, cost or market data changed since they were approved.', '/settings/offers/smart?status=review']);
    }
  }
}

/** List with results: what sold since the offer went live. */
async function list(bizId, status) {
  return db.many(`SELECT o.*, i.name AS item_name, i.code AS item_code, i.sale_price AS price_now, i.stock,
      (SELECT f.id FROM files f WHERE f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo' ORDER BY f.position, f.id LIMIT 1) AS photo_id,
      u1.name AS created_by_name, u2.name AS decided_by_name,
      (SELECT COALESCE(sum(l.qty), 0) FROM txn_lines l JOIN txns t ON t.id = l.txn_id WHERE t.business_id = o.business_id AND t.type = 'sale' AND l.item_id = o.item_id AND o.decided_at IS NOT NULL AND t.created_at >= o.decided_at AND o.status IN ('approved', 'review', 'ended')) AS sold_qty,
      (SELECT COALESCE(sum(l.amount), 0) FROM txn_lines l JOIN txns t ON t.id = l.txn_id WHERE t.business_id = o.business_id AND t.type = 'sale' AND l.item_id = o.item_id AND o.decided_at IS NOT NULL AND t.created_at >= o.decided_at AND o.status IN ('approved', 'review', 'ended')) AS sold_amount
    FROM offer_proposals o JOIN items i ON i.id = o.item_id LEFT JOIN users u1 ON u1.id = o.created_by LEFT JOIN users u2 ON u2.id = o.decided_by
    WHERE o.business_id = $1 ${status ? 'AND o.status = $2' : ''} ORDER BY o.id DESC LIMIT 1000`, status ? [bizId, status] : [bizId]);
}

module.exports = { suggest, propose, approve, reject, end, recheck, dailyRecheck, list, fit };
