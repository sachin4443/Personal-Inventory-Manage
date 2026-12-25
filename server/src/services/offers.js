'use strict';
/* Offers: a product's own discount (items.discount_pct) wins; otherwise the shop-wide sale of its business
   (businesses.offer_pct, until offer_until, inclusive, India time). Prices are rounded to whole rupees.
   Limits (when the owner has set them) always hold at the moment a price is shown or billed:
   - no discount above offer_max_discount %
   - never below the margin floor: cost / (1 − offer_min_margin %). The floor comes from SQL (FLOOR_SQL) as _floor,
     so the cost itself never reaches this code's output. */
const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const ymd = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

/** SQL for the lowest price an offer may reach (null when there is no cost or no margin limit). Needs alias i. */
const FLOOR_SQL = `(SELECT CASE WHEN i.cost_price > 0 AND fb.offer_min_margin IS NOT NULL AND fb.offer_min_margin < 100
    THEN ceil(i.cost_price * 100 / (100 - fb.offer_min_margin)) END FROM businesses fb WHERE fb.id = i.business_id) AS _floor`;

function shopOffer(b) {
  const pct = Number(b && b.offer_pct) || 0;
  if (pct <= 0) return null;
  if (b.offer_until && ymd(b.offer_until) < istToday()) return null;
  return { pct, label: b.offer_label || '', until: b.offer_until ? ymd(b.offer_until) : null };
}

/** { price, mrp, off }: price to pay, the price before the discount (null when none) and the % off. */
function priced(salePrice, itemPct, b, floor, listMrp) {
  const r = offerPriced(salePrice, itemPct, b, floor);
  // the seller's list price (MRP) shows struck through when it is above what the customer pays
  const lm = Number(listMrp) || 0;
  if (lm > 0 && r.price > 0 && lm > r.price && lm >= (r.mrp || 0)) return { price: r.price, mrp: lm, off: Math.round((1 - r.price / lm) * 1000) / 10 };
  return r;
}
/** Rating of a product from its visible reviews (null when it has none). */
const RATING_SQL = `(SELECT json_build_object('avg', round(avg(rv.rating)::numeric, 1), 'n', count(*)) FROM product_reviews rv WHERE rv.item_id = i.id AND rv.status = 'visible') AS rating`;
const ratingOf = (r) => (r && Number(r.n) > 0 ? { avg: Number(r.avg), n: Number(r.n) } : null);

function offerPriced(salePrice, itemPct, b, floor) {
  const base = Number(salePrice) || 0;
  const own = Number(itemPct) || 0;
  const so = own > 0 ? null : shopOffer(b);
  let pct = own > 0 ? own : so ? so.pct : 0;
  const max = b && b.offer_max_discount != null ? Number(b.offer_max_discount) : null;
  if (max != null && pct > max) pct = max;
  if (!pct || !base) return { price: base, mrp: null, off: 0 };
  let price = Math.max(0, Math.round(base * (100 - pct) / 100));
  const f = floor == null ? null : Number(floor);
  if (f != null && price < f) price = Math.min(base, f);
  if (price >= base) return { price: base, mrp: null, off: 0 };
  return { price, mrp: base, off: Math.round((1 - price / base) * 1000) / 10 };
}

/** Why a discount would break a limit (null when it is fine). */
function limitProblem(b, { salePrice, cost, pct }) {
  if (!pct) return null;
  if (b.offer_max_discount != null && Number(pct) > Number(b.offer_max_discount) + 1e-9) return `The highest discount allowed is ${Number(b.offer_max_discount)}%.`;
  if (b.offer_min_margin != null && Number(cost) > 0 && Number(salePrice) > 0) {
    const price = Math.round(Number(salePrice) * (100 - Number(pct)) / 100);
    const margin = price > 0 ? (price - Number(cost)) / price * 100 : -100;
    if (margin < Number(b.offer_min_margin) - 1e-9) return `At ${pct}% off the margin would be ${margin.toFixed(1)}%; the lowest allowed is ${Number(b.offer_min_margin)}%.`;
  }
  return null;
}

module.exports = { shopOffer, priced, limitProblem, FLOOR_SQL, RATING_SQL, ratingOf };
