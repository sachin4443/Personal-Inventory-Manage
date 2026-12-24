'use strict';
/**
 * Order holds (Phase 2 step 3). A shop order holds its one-off pieces (products that are not a "quantity item")
 * while it waits for confirmation: nobody else can order or bill them. A hold is active while it is not released
 * and its time has not run out; it is released when the order is invoiced (the piece is sold) or cancelled.
 * Every check runs with the product row locked, so an order and a bill at the same moment cannot both win.
 */
const { AppError } = require('../lib/errors');

const ACTIVE = 'h.released_at IS NULL AND h.until > now()';

/** The active hold on a piece by another order, if any: { order_id, number, until }. */
function heldBy(c, itemId, exceptOrderId = null) {
  return c.one(`SELECT h.order_id, o.number, h.until FROM order_holds h JOIN orders o ON o.id = h.order_id
    WHERE h.item_id = $1 AND ${ACTIVE} AND ($2::bigint IS NULL OR h.order_id <> $2) ORDER BY h.until DESC LIMIT 1`, [itemId, exceptOrderId]);
}

const fmt = (d) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** Refuse when the piece is held by another order (used before a sale and before an order). Locks the product row. */
async function assertFree(c, itemId, exceptOrderId, { forShop = false } = {}) {
  const it = await c.one('SELECT id, name, code, quantity_item FROM items WHERE id = $1 FOR UPDATE', [itemId]);
  if (!it || it.quantity_item) return;
  const h = await heldBy(c, itemId, exceptOrderId);
  if (!h) return;
  if (forShop) throw new AppError(409, 'HELD', `"${it.name}" is reserved for another customer's order right now.`, { code: 'HELD', itemId: Number(itemId) });
  throw new AppError(409, 'HELD', `"${it.name}" (${it.code}) is held for order ${h.number} until ${fmt(h.until)}. Invoice or cancel that order first, or wait until the hold ends.`,
    { code: 'HELD', itemId: Number(itemId), orderId: Number(h.order_id), order: h.number, until: h.until });
}

/** Hold the one-off pieces of an order (its lines) for the business's number of days. Returns what was and was not held. */
async function hold(c, bizId, orderId, lines) {
  const days = Number((await c.one('SELECT order_hold_days FROM businesses WHERE id = $1', [bizId])).order_hold_days) || 3;
  const held = []; const skipped = [];
  for (const itemId of [...new Set(lines.map((l) => Number(l.item_id)).filter(Boolean))]) {
    const it = await c.one('SELECT id, name, stock, quantity_item FROM items WHERE id = $1 AND business_id = $2 FOR UPDATE', [itemId, bizId]);
    if (!it || it.quantity_item) continue;
    if (Number(it.stock) < 1) { skipped.push({ itemId, name: it.name, why: 'sold' }); continue; }
    const other = await heldBy(c, itemId, orderId);
    if (other) { skipped.push({ itemId, name: it.name, why: `held for order ${other.number}` }); continue; }
    await c.q(`UPDATE order_holds SET released_at = now(), released_why = 'renewed' WHERE order_id = $1 AND item_id = $2 AND released_at IS NULL`, [orderId, itemId]);
    await c.q(`INSERT INTO order_holds(business_id, order_id, item_id, until) VALUES ($1,$2,$3, now() + make_interval(days => $4))`, [bizId, orderId, itemId, days]);
    held.push({ itemId, name: it.name });
  }
  return { held, skipped, days };
}

/** End every hold of an order. */
function release(c, orderId, why) {
  return c.q(`UPDATE order_holds SET released_at = now(), released_why = $2 WHERE order_id = $1 AND released_at IS NULL`, [orderId, why]);
}

/** The holds of an order, newest first per piece, with whether each is still active. */
function ofOrder(c, orderId) {
  return c.many(`SELECT DISTINCT ON (h.item_id) h.item_id, i.name, i.code, h.until, h.released_at, h.released_why,
      (h.released_at IS NULL AND h.until > now()) AS active
    FROM order_holds h JOIN items i ON i.id = h.item_id WHERE h.order_id = $1 ORDER BY h.item_id, h.id DESC`, [orderId]);
}

/** SQL for an item list: the active hold on product i, as json, or null. */
const ITEM_HOLD_SQL = `(SELECT json_build_object('order_id', o.id, 'number', o.number, 'until', h.until) FROM order_holds h JOIN orders o ON o.id = h.order_id
  WHERE h.item_id = i.id AND ${ACTIVE} ORDER BY h.until DESC LIMIT 1) AS hold`;
const ITEM_HELD_SQL = `EXISTS (SELECT 1 FROM order_holds h WHERE h.item_id = i.id AND ${ACTIVE}) AS held`;

module.exports = { heldBy, assertFree, hold, release, ofOrder, ITEM_HOLD_SQL, ITEM_HELD_SQL, ACTIVE };
