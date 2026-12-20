'use strict';
/* Offers: a product's own discount (items.discount_pct) wins; otherwise the shop-wide sale of its business
   (businesses.offer_pct, until offer_until, inclusive, India time). Prices are rounded to whole rupees. */
const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const ymd = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

function shopOffer(b) {
  const pct = Number(b && b.offer_pct) || 0;
  if (pct <= 0) return null;
  if (b.offer_until && ymd(b.offer_until) < istToday()) return null;
  return { pct, label: b.offer_label || '', until: b.offer_until ? ymd(b.offer_until) : null };
}

/** { price, mrp, off }: price to pay, the price before the discount (null when none) and the % off. */
function priced(salePrice, itemPct, b) {
  const base = Number(salePrice) || 0;
  const own = Number(itemPct) || 0;
  const so = own > 0 ? null : shopOffer(b);
  const pct = own > 0 ? own : so ? so.pct : 0;
  if (!pct || !base) return { price: base, mrp: null, off: 0 };
  const price = Math.max(0, Math.round(base * (100 - pct) / 100));
  if (price >= base) return { price: base, mrp: null, off: 0 };
  return { price, mrp: base, off: Number(pct) };
}

module.exports = { shopOffer, priced };
