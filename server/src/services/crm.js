'use strict';
/**
 * Growth: leads that fit the business (who to contact, why, and a draft message), a simple pipeline, one timeline per
 * lead, segments, and wishlist alerts. Leads come only from the business's own data – its shop wishlists, its
 * customers' purchases, enquiries and the chat – never from scraped or bought contact lists.
 * Nothing is sent without the person's consent for that channel AND a staff member pressing Send.
 */
const db = require('../db');
const offers = require('./offers');
const mailer = require('./mailer');

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
const dmy = (d) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';

/** Which channels a lead may be contacted on: from the customer's own account choice, else what staff recorded. */
async function consentOf(c, lead) {
  const userId = lead.user_id || (lead.party_id ? ((await c.one('SELECT user_id FROM parties WHERE id = $1', [lead.party_id])) || {}).user_id : null);
  if (userId) {
    const u = await c.one('SELECT marketing_consent FROM users WHERE id = $1', [userId]);
    if (u && u.marketing_consent) return { email: true, whatsapp: true, from: 'customer account' };
  }
  if (lead.party_id) {
    const p = await c.one('SELECT consent, consent_note FROM parties WHERE id = $1', [lead.party_id]);
    if (p && p.consent !== 'none') return { email: ['email', 'both'].includes(p.consent), whatsapp: ['whatsapp', 'both'].includes(p.consent), from: 'recorded by staff' + (p.consent_note ? ': ' + p.consent_note : '') };
  }
  return { email: false, whatsapp: false, from: '' };
}

async function addLead(c, b, L, userId) {
  const row = await c.one(`INSERT INTO leads(business_id, party_id, user_id, item_id, name, phone, email, source, score, reason, draft, value, dedupe_key, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT DO NOTHING RETURNING id`,
  [b.id, L.party_id || null, L.user_id || null, L.item_id || null, L.name || '', L.phone || '', L.email || '', L.source, clamp(L.score), L.reason, L.draft, L.value || null, L.dedupe_key || null, userId || null]);
  if (row) await c.q(`INSERT INTO lead_events(lead_id, user_id, kind, text) VALUES ($1,$2,'created',$3)`, [row.id, userId || null, L.reason]);
  return row;
}

/** The lead agent: look through the business's own data and add leads. Returns { made, bySource }. */
async function generate(b, userId) {
  const by = { wishlist: 0, new_stock: 0, win_back: 0 };
  // 1. wishlists: someone saved a piece that is in stock now
  const wl = await db.many(`SELECT w.user_id, w.item_id, w.created_at, w.seen_price, u.name, u.phone, u.email,
      i.name AS item_name, i.sale_price, i.discount_pct, i.stock, ${offers.FLOOR_SQL},
      (SELECT count(*)::int FROM orders o WHERE o.user_id = w.user_id AND o.business_id = w.business_id AND o.status <> 'cancelled') AS orders
    FROM wishlists w JOIN users u ON u.id = w.user_id JOIN items i ON i.id = w.item_id
    WHERE w.business_id = $1 AND i.active AND i.in_shop AND i.stock > 0`, [b.id]);
  for (const w of wl) {
    const price = offers.priced(w.sale_price, w.discount_pct, b, w._floor).price;
    const dropped = w.seen_price != null && price < Number(w.seen_price) * 0.99;
    const recent = (Date.now() - new Date(w.created_at)) / 864e5 <= 30;
    const score = 55 + (dropped ? 15 : 0) + (w.orders > 0 ? 10 : 0) + (recent ? 10 : 0);
    const reason = `Saved "${w.item_name}" to their wishlist on ${dmy(w.created_at)}. It is in stock at ${inr(price)}${dropped ? ` (was ${inr(w.seen_price)} when saved)` : ''}.${w.orders ? ` Has ordered from you ${w.orders} time(s).` : ''}`;
    const draft = `Namaste ${first(w.name)}, the ${w.item_name} you saved is available at ${inr(price)}${dropped ? ' – a lower price than when you saved it' : ''}. It is a single piece. Reply here or order on ${b.name}'s shop. – ${b.name}`;
    if (await addLead(db, b, { user_id: w.user_id, item_id: w.item_id, name: w.name, phone: w.phone, email: w.email, source: 'wishlist', score, reason, draft, value: price, dedupe_key: `wishlist:u${w.user_id}:i${w.item_id}` }, userId)) by.wishlist++;
  }
  // 2. new stock that matches what a customer bought before (same category, last 365 days)
  const fresh = await db.many(`SELECT i.id, i.name, i.category_id, c.name AS category, i.sale_price, i.discount_pct, ${offers.FLOOR_SQL}
    FROM items i JOIN categories c ON c.id = i.category_id
    WHERE i.business_id = $1 AND i.active AND i.in_shop AND i.stock > 0 AND COALESCE(i.listed_on, i.created_at) >= now() - interval '14 days'`, [b.id]);
  const cats = [...new Set(fresh.map((f) => Number(f.category_id)))];
  if (cats.length) {
    const buyers = await db.many(`SELECT p.id AS party_id, p.user_id, p.name, p.phone, p.email, i.category_id, count(DISTINCT t.id)::int AS bills, sum(l.amount) AS spent, max(t.date) AS last
      FROM txn_lines l JOIN txns t ON t.id = l.txn_id JOIN parties p ON p.id = t.party_id JOIN items i ON i.id = l.item_id
      WHERE t.business_id = $1 AND t.type = 'sale' AND t.date >= CURRENT_DATE - 365 AND i.category_id = ANY($2) AND p.active
      GROUP BY p.id, i.category_id`, [b.id, cats]);
    for (const x of buyers) {
      const items = fresh.filter((f) => Number(f.category_id) === Number(x.category_id)).slice(0, 3);
      const recent = (Date.now() - new Date(x.last)) / 864e5 <= 90;
      const score = 40 + Math.min(30, Math.round(Number(x.spent) / 5000) * 5) + (recent ? 10 : 0) + items.length * 5;
      const list = items.map((f) => `${f.name} (${inr(offers.priced(f.sale_price, f.discount_pct, b, f._floor).price)})`).join(', ');
      const reason = `Bought ${items[0].category} from you ${x.bills} time(s) in the last year (${inr(x.spent)}, last on ${dmy(x.last)}). New in the same category: ${list}.`;
      const draft = `Namaste ${first(x.name)}, new ${items[0].category} pieces have just come in at ${b.name}: ${list}. Would you like photos? – ${b.name}`;
      if (await addLead(db, b, { party_id: x.party_id, user_id: x.user_id, name: x.name, phone: x.phone, email: x.email, source: 'new_stock', score, reason, draft, dedupe_key: `new_stock:p${x.party_id}:c${x.category_id}` }, userId)) by.new_stock++;
    }
  }
  // 3. good customers who have not bought for 120 days
  const lapsed = await db.many(`SELECT p.id AS party_id, p.user_id, p.name, p.phone, p.email, count(*)::int AS bills, sum(t.total) AS spent, max(t.date) AS last
    FROM txns t JOIN parties p ON p.id = t.party_id
    WHERE t.business_id = $1 AND t.type = 'sale' AND p.active GROUP BY p.id
    HAVING count(*) >= 2 AND max(t.date) < CURRENT_DATE - 120`, [b.id]);
  for (const x of lapsed) {
    const days = Math.floor((Date.now() - new Date(x.last)) / 864e5);
    const score = 30 + Math.min(30, x.bills * 5) + Math.min(20, Math.round(Number(x.spent) / 10000) * 5);
    const reason = `${x.bills} purchases worth ${inr(x.spent)}, but none for ${days} days (last on ${dmy(x.last)}).`;
    const draft = `Namaste ${first(x.name)}, it has been a while! ${b.name} has added new notes and coins since your last visit. Shall I send you photos of pieces you may like? – ${b.name}`;
    if (await addLead(db, b, { party_id: x.party_id, user_id: x.user_id, name: x.name, phone: x.phone, email: x.email, source: 'win_back', score, reason, draft, value: null, dedupe_key: `win_back:p${x.party_id}` }, userId)) by.win_back++;
  }
  return { made: by.wishlist + by.new_stock + by.win_back, bySource: by };
}

/** Send after a person approved it: email goes out from here; WhatsApp opens on the staff member's phone (no WhatsApp API). */
async function send(b, leadId, { via, message, subject }, userId) {
  const lead = await db.one('SELECT * FROM leads WHERE business_id = $1 AND id = $2', [b.id, leadId]);
  if (!lead) return { error: 'Lead not found.', status: 404 };
  const ok = await consentOf(db, lead);
  const text = String(message || lead.draft || '').trim().slice(0, 2000);
  if (!text) return { error: 'Write the message first.' };
  let out = {};
  if (via === 'email') {
    if (!ok.email) return { error: 'This person has not agreed to messages by email. Record their consent first.', status: 403 };
    if (!lead.email) return { error: 'No email address for this lead.' };
    const html = await mailer.layout(subject || `From ${b.name}`, `<p style="white-space:pre-line">${mailer.esc(text)}</p><p style="color:#6b7280;font-size:12px">You get this because you agreed to hear from ${mailer.esc(b.name)}. Reply "stop" and we will not write again.</p>`);
    await mailer.send({ to: lead.email, subject: subject || `From ${b.name}`, html, text });
  } else if (via === 'whatsapp') {
    if (!ok.whatsapp) return { error: 'This person has not agreed to WhatsApp messages. Record their consent first.', status: 403 };
    const digits = String(lead.phone || '').replace(/\D/g, '');
    if (digits.length < 10) return { error: 'No mobile number for this lead.' };
    out.url = `https://wa.me/${digits.length === 10 ? '91' + digits : digits}?text=${encodeURIComponent(text)}`;
  } else return { error: 'Choose email or WhatsApp.' };
  await db.q(`INSERT INTO lead_events(lead_id, user_id, kind, channel, text) VALUES ($1,$2,'sent',$3,$4)`, [lead.id, userId, via, text]);
  await db.q(`UPDATE leads SET stage = CASE WHEN stage = 'new' THEN 'contacted' ELSE stage END, updated_at = now() WHERE id = $1`, [lead.id]);
  return { ok: true, ...out };
}

/** Segments: saved views over the business's own customers (counts and members). */
const SEGMENTS = {
  recent_buyers: { label: 'Bought in the last 90 days', sql: `EXISTS (SELECT 1 FROM txns t WHERE t.party_id = p.id AND t.type = 'sale' AND t.date >= CURRENT_DATE - 90)` },
  big_spenders: { label: 'Spent ₹50,000 or more', sql: `(SELECT COALESCE(sum(t.total), 0) FROM txns t WHERE t.party_id = p.id AND t.type = 'sale') >= 50000` },
  lapsed: { label: 'No purchase for 180 days', sql: `EXISTS (SELECT 1 FROM txns t WHERE t.party_id = p.id AND t.type = 'sale') AND NOT EXISTS (SELECT 1 FROM txns t WHERE t.party_id = p.id AND t.type = 'sale' AND t.date >= CURRENT_DATE - 180)` },
  owes_money: { label: 'Owes you money', sql: `(SELECT COALESCE(sum(t.total - t.paid - t.credited), 0) FROM txns t WHERE t.party_id = p.id AND t.type = 'sale') > 0.004` },
  consented: { label: 'Agreed to messages', sql: `(p.consent <> 'none' OR EXISTS (SELECT 1 FROM users u WHERE u.id = p.user_id AND u.marketing_consent))` },
  shop_customers: { label: 'Have a shop account', sql: 'p.user_id IS NOT NULL' }
};
async function segments(bizId) {
  const out = [];
  for (const [key, s] of Object.entries(SEGMENTS)) {
    const r = await db.one(`SELECT count(*)::int AS n FROM parties p WHERE p.business_id = $1 AND p.type <> 'vendor' AND p.active AND ${s.sql}`, [bizId]);
    out.push({ key, label: s.label, count: r.n });
  }
  return out;
}
async function segmentMembers(bizId, key) {
  const s = SEGMENTS[key];
  if (!s) return null;
  return db.many(`SELECT p.id, p.name, p.phone, p.email, p.consent,
      (SELECT COALESCE(sum(t.total), 0) FROM txns t WHERE t.party_id = p.id AND t.type = 'sale') AS spent,
      (SELECT max(t.date) FROM txns t WHERE t.party_id = p.id AND t.type = 'sale') AS last_bought
    FROM parties p WHERE p.business_id = $1 AND p.type <> 'vendor' AND p.active AND ${s.sql} ORDER BY p.name LIMIT 2000`, [bizId]);
}

/* ---------- wishlist (shop customers) ---------- */
/** Replace the customer's wishlist with these "shop:id" keys (from the device's wishlist). Unknown keys are skipped. */
async function setWishlist(userId, keys) {
  const pairs = (Array.isArray(keys) ? keys : []).slice(0, 500).map((k) => /^([a-z0-9-]{4,40}):(\d{1,12})$/.exec(String(k))).filter(Boolean);
  return db.tx(async (c) => {
    const rows = pairs.length ? await c.many(`SELECT i.id AS item_id, i.business_id, i.sale_price, i.discount_pct, i.stock, b.offer_pct, b.offer_label, b.offer_until, b.offer_max_discount, b.shop_slug, b.name AS shop_name, ${offers.FLOOR_SQL}
      FROM items i JOIN businesses b ON b.id = i.business_id
      WHERE (b.shop_slug, i.id) IN (SELECT * FROM unnest($1::text[], $2::bigint[])) AND i.active AND i.in_shop`, [pairs.map((p) => p[1]), pairs.map((p) => Number(p[2]))]) : [];
    const ids = rows.map((r) => Number(r.item_id));
    await c.q('DELETE FROM wishlists WHERE user_id = $1 AND NOT (item_id = ANY($2::bigint[]))', [userId, ids]);
    for (const r of rows) {
      const price = offers.priced(r.sale_price, r.discount_pct, r, r._floor).price;
      await c.q(`INSERT INTO wishlists(user_id, item_id, business_id, seen_price, seen_in_stock) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id, item_id) DO NOTHING`,
        [userId, r.item_id, r.business_id, price, Number(r.stock) > 0]);
    }
    return { saved: rows.length };
  });
}

/** Wishlist alerts: back in stock, or cheaper than when saved. In the account always; by email only with consent. */
async function wishlistAlerts() {
  const rows = await db.many(`SELECT w.user_id, w.item_id, w.seen_price, w.seen_in_stock, u.email, u.name, u.marketing_consent,
      i.name AS item_name, i.sale_price, i.discount_pct, i.stock, i.active, i.in_shop, ${offers.FLOOR_SQL}, b.offer_pct, b.offer_label, b.offer_until, b.offer_max_discount, b.shop_slug, b.name AS shop_name
    FROM wishlists w JOIN users u ON u.id = w.user_id JOIN items i ON i.id = w.item_id JOIN businesses b ON b.id = w.business_id
    WHERE i.active AND i.in_shop`);
  let sent = 0;
  for (const r of rows) {
    const inStock = Number(r.stock) > 0;
    const price = offers.priced(r.sale_price, r.discount_pct, r, r._floor).price;
    const back = inStock && !r.seen_in_stock;
    const cheaper = inStock && r.seen_price != null && price < Number(r.seen_price) * 0.99;
    if (back || cheaper) {
      const title = back ? `Back in stock: ${r.item_name}` : `Price drop: ${r.item_name}`;
      const body = back ? `The piece you saved at ${r.shop_name} is available again at ${inr(price)}.` : `Now ${inr(price)} at ${r.shop_name} (was ${inr(r.seen_price)} when you saved it).`;
      const link = `/shop/${r.shop_slug}/p/${r.item_id}`;
      await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1, NULL, $2, $3, $4)', [r.user_id, title, body, link]);
      if (r.marketing_consent && r.email) {
        try { await mailer.send({ to: r.email, subject: `${title} – ${r.shop_name}`, html: await mailer.layout(title, `<p>${mailer.esc(body)}</p><p style="color:#6b7280;font-size:12px">You saved this to your wishlist and agreed to updates. Turn them off in My account.</p>`), text: body }); } catch (e) { /* email optional */ }
      }
      sent++;
    }
    if (back || cheaper || inStock !== r.seen_in_stock || (inStock && r.seen_price != null && price > Number(r.seen_price))) {
      await db.q('UPDATE wishlists SET seen_in_stock = $3, seen_price = $4, alerted_at = CASE WHEN $5 THEN now() ELSE alerted_at END WHERE user_id = $1 AND item_id = $2', [r.user_id, r.item_id, inStock, price, back || cheaper]);
    }
  }
  return { sent };
}

module.exports = { generate, send, consentOf, segments, segmentMembers, setWishlist, wishlistAlerts, SEGMENTS };
