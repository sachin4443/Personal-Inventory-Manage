'use strict';
const roles = require('./roles');

/* Cost prices and margins are left out of every answer for roles that may not see them (for example Scanner). */
const COST_KEYS = new Set(['cost_price', 'costPrice', 'cost_value', 'stock_cost', 'profit', 'margin', 'cost']);
function stripCost(x, depth = 0) {
  if (!x || typeof x !== 'object' || depth > 6) return x;
  if (Array.isArray(x)) return x.map((y) => stripCost(y, depth + 1));
  if (x instanceof Date || Buffer.isBuffer(x)) return x;
  const out = {};
  for (const [k, v] of Object.entries(x)) if (!COST_KEYS.has(k)) out[k] = stripCost(v, depth + 1);
  return out;
}

/** Wraps an async handler: its return value is sent as { ok: true, data }. */
const h = (fn) => (req, res, next) => {
  Promise.resolve()
    .then(() => fn(req, res))
    .then((data) => {
      if (res.headersSent) return;
      const d = data === undefined ? null : data;
      res.json({ ok: true, data: req.role && !roles.seesCost(req.role) ? stripCost(d) : d });
    })
    .catch(next);
};
module.exports = { h, stripCost };
