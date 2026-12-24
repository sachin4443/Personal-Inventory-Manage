'use strict';
/** What a buyer is told before ordering: delivery & handling and GST, from the seller's settings or the site default. */
const num = (x) => (x == null || x === '' ? null : Number(x));
/** def = the site's default delivery & handling (Admin → Marketplace), used when the seller has not set their own. */
function deliveryOf(b, def) {
  const own = num(b.delivery_charge);
  const d = num(def);
  return { charge: own != null ? own : d, freeAbove: num(b.free_delivery_above), time: b.delivery_time || null, isDefault: own == null && d != null };
}
function gstOf(b) {
  const p = num(b.gst_percent);
  return p > 0 ? { percent: p, included: !!b.gst_included } : null;
}
module.exports = { deliveryOf, gstOf };
