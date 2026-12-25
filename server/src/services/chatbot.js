'use strict';
/**
 * Shop chat assistant. It answers an agreed set of questions from public facts only – the shop's own published
 * products, its delivery/payment/returns rules – and, for a signed-in customer, from THAT customer's own orders.
 * It never looks anything up by an order number, name or phone typed into the chat, so it cannot show another
 * customer's data. Anything it is not sure about goes to staff, who reply in the same thread.
 * It is rule-based (no AI call), so its answers are predictable and testable.
 */
const db = require('../db');
const offers = require('./offers');

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const STATUS_TEXT = { new: 'waiting for the shop to confirm', confirmed: 'confirmed', shipped: 'shipped', delivered: 'delivered', cancelled: 'cancelled' };
const RETURNS = 'Collectibles are returned only if the item is different from the one ordered or damaged in transit. Please send an unboxing video within 48 hours of delivery.';
const STOP = new Set('a an the is are am do does i me my we you your for of to in on at and or with any have has please pls plz show want need looking find buy price rate cost available availability stock hai kya ka ki ke mein me chahiye dikhao milega bhai sir madam ji what which how much this that it'.split(' '));

const INTENTS = [
  ['human', /\b(human|real person|staff|talk to|speak to|call me|callback|baat karni|agent|owner|manager)\b/i],
  ['contact_shop', /\b(phone number|whatsapp number|contact|address of (the )?shop|shop address|visit)\b/i],
  ['delivery_cost', /(delivery|shipping|courier)\s*(charge|charges|cost|fee|fees)|free (delivery|shipping)|kitna.*(delivery|shipping)/i],
  ['order', /\b(my order|order status|where is my|track|tracking|parcel|shipped|dispatch(ed)?|kab aayega|kab milega|ord-?\d+)\b/i],
  ['delivery_time', /\b(deliver|delivery|shipping|courier|how long|kitne din|days to)\b/i],
  ['returns', /\b(return|refund|exchange|damaged|broken|wapas|replace)\b/i],
  ['payment', /\b(pay|payment|upi|gpay|google pay|phonepe|paytm|cash on delivery|cod|bank transfer|neft)\b/i],
  ['authentic', /\b(genuine|real|fake|original|authentic|certified|certificate|grading|graded|grade|condition)\b/i],
  ['invoice', /\b(gst|invoice|bill|tax)\b/i],
  ['thanks', /\b(thank|thanks|thx|dhanyavad|dhanyawad|shukriya)\b/i],
  ['greeting', /^\s*(hi+|hello|hey|namaste|namaskar|good (morning|afternoon|evening))\b/i]
];

function detect(text) {
  for (const [name, re] of INTENTS) if (re.test(text)) return name;
  return null;
}

async function searchProducts(b, text) {
  const tokens = String(text).toLowerCase().replace(/[^a-z0-9\u0900-\u097f\s]/g, ' ').split(/\s+/).filter((t) => t.length >= 2 && !STOP.has(t)).slice(0, 6);
  if (!tokens.length) return null;
  const p = [b.id];
  const conds = tokens.map((t) => {
    p.push('%' + t + '%');
    return `lower(concat_ws(' ', i.name, i.code, i.country, i.denomination, i.year_series, i.governor, i.grade, i.metal, c.name, sc.name)) LIKE $${p.length}`;
  });
  return db.many(`SELECT i.id, i.name, i.sale_price, i.discount_pct, i.stock, ${offers.FLOOR_SQL},
      EXISTS (SELECT 1 FROM order_holds h WHERE h.item_id = i.id AND h.released_at IS NULL AND h.until > now()) AS held
    FROM items i LEFT JOIN categories c ON c.id = i.category_id LEFT JOIN categories sc ON sc.id = i.subcategory_id
    WHERE i.business_id = $1 AND i.active AND i.in_shop AND ${conds.join(' AND ')}
    ORDER BY (i.stock > 0) DESC, i.id DESC LIMIT 4`, p);
}

/**
 * Answer one customer message. ctx = { b (business row), userId (signed-in customer or null), thread }.
 * Returns { text, intent, links, handover }.
 */
async function answer(ctx, text) {
  const { b, userId } = ctx;
  const intent = detect(text);
  const shopLink = `/shop/${b.shop_slug}`;
  switch (intent) {
    case 'greeting': return { intent, text: `Namaste! I am the ${b.name} assistant. Ask me about a note or coin, delivery, payment, returns or your order. I pass anything else to the team.` };
    case 'thanks': return { intent, text: 'You are welcome! Anything else?' };
    case 'human': return { intent, handover: true, text: `Sure – I have asked the ${b.name} team to reply here.` };
    case 'contact_shop': {
      const bits = [b.whatsapp && `WhatsApp ${b.whatsapp}`, b.phone && `phone ${b.phone}`, b.email && `email ${b.email}`].filter(Boolean);
      return { intent, text: bits.length ? `You can reach ${b.name} on ${bits.join(', ')}. Or ask here and the team will reply.` : `Ask here and the ${b.name} team will reply.` };
    }
    case 'delivery_cost': {
      // the same figures as the cart and checkout: the seller's own, else the site defaults
      const mk = await require('./settings').get('market');
      const d = require('../lib/terms').deliveryOf(b, mk.deliveryDefault, mk.freeDeliveryDefault);
      const free = d.freeAbove != null ? ` Free delivery on orders of ${inr(d.freeAbove)} or more.` : '';
      if (d.charge == null) return { intent, text: `The delivery charge is shown on your invoice after the shop confirms the order.${free}` };
      return { intent, text: `Delivery & handling is ${inr(d.charge)} per order.${free} The final amount is on your invoice.` };
    }
    case 'delivery_time': return { intent, text: b.delivery_time ? `Usual delivery time: ${b.delivery_time}. It depends on the courier and your PIN code.` : 'Delivery time depends on the courier and your PIN code. The shop shares the tracking number when it ships.' };
    case 'returns': return { intent, text: RETURNS };
    case 'payment': return { intent, text: `Place the order first. ${b.name} confirms it and sends an invoice; then you pay${b.upi_id ? ` by UPI to ${b.upi_id}` : ' by UPI or bank transfer as shown on the invoice'}. Pay only to the details on the invoice.` };
    case 'invoice': return { intent, text: 'Every order gets an invoice from the shop once it is confirmed. You can see and download it in My orders.' };
    case 'authentic': return { intent, handover: /fake|genuine|real|original|authentic|certif/i.test(text), text: 'Each listing shows the grade the shop gave it, with photos of both sides. I cannot confirm authenticity myself, so I have also asked the team to answer you here.' };
    case 'order': {
      if (!userId) return { intent, text: 'Please sign in to see your orders. For your privacy I can only show orders of the signed-in account.', links: [{ label: 'Sign in / My orders', href: '/my-orders' }] };
      // only this customer's own orders at this shop – whatever order number was typed
      const rows = await db.many(`SELECT o.id, o.number, o.status, o.courier, o.tracking_no, o.published_at, t.total, t.total - t.paid - t.credited AS due
        FROM orders o LEFT JOIN txns t ON t.id = o.txn_id WHERE o.business_id = $1 AND o.user_id = $2 ORDER BY o.id DESC LIMIT 3`, [b.id, userId]);
      if (!rows.length) return { intent, text: `I do not see any order from your account at ${b.name}.` };
      const lines = rows.map((o) => `${o.number}: ${STATUS_TEXT[o.status] || o.status}${o.tracking_no ? ` (${o.courier || 'courier'} ${o.tracking_no})` : ''}${o.published_at && Number(o.due) > 0.004 ? `, ${inr(o.due)} to pay` : ''}`);
      return { intent, text: `Your recent orders at ${b.name}:\n${lines.join('\n')}`, links: rows.map((o) => ({ label: o.number, href: `/my-orders/${o.id}` })) };
    }
    default: {
      const found = await searchProducts(b, text);
      if (found && found.length) {
        const links = found.map((i) => {
          const pr = offers.priced(i.sale_price, i.discount_pct, b, i._floor);
          const state = Number(i.stock) <= 0 ? 'sold out' : i.held ? 'reserved for an order' : 'in stock';
          return { label: `${i.name} – ${inr(pr.price)} (${state})`, href: `${shopLink}/p/${i.id}` };
        });
        return { intent: 'product', text: found.length === 1 ? 'I found this:' : `I found ${found.length} matching pieces:`, links };
      }
      return { intent: 'unsure', handover: true, text: `I am not sure about that, so I have passed it to the ${b.name} team. They will reply here.` };
    }
  }
}

module.exports = { answer, detect, RETURNS };
