'use strict';
/** What a buyer is told before ordering: delivery & handling and GST, from the seller's settings or the site default. */
const num = (x) => (x == null || x === '' ? null : Number(x));
/** def = the site's default delivery & handling, freeDef = the site's free-delivery threshold (Admin → Marketplace),
    each used when the seller has not set their own. */
function deliveryOf(b, def, freeDef) {
  const own = num(b.delivery_charge);
  const d = num(def);
  const ownFree = num(b.free_delivery_above);
  const out = { charge: own != null ? own : d, freeAbove: ownFree != null ? ownFree : num(freeDef), time: b.delivery_time || null, isDefault: own == null && d != null };
  if (ownFree == null && num(freeDef) != null) out.freeIsDefault = true; // the site's one free-delivery amount, not the seller's own
  return out;
}
function gstOf(b) {
  const p = num(b.gst_percent);
  return p > 0 ? { percent: p, included: !!b.gst_included } : null;
}
module.exports = { deliveryOf, gstOf };
