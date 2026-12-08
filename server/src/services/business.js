'use strict';
const db = require('../db');

const DEFAULT_CATEGORIES = ['General'];

/** Creates a business with the user as owner (inside a transaction client c). */
async function createBusiness(c, userId, name, extra = {}) {
  const slug = require('crypto').randomBytes(5).toString('hex');
  const b = await c.one(`INSERT INTO businesses(name, owner_user_id, phone, email, shop_slug) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [name, userId, extra.phone || '', extra.email || '', slug]);
  await c.q(`INSERT INTO memberships(business_id, user_id, role) VALUES ($1,$2,'owner')`, [b.id, userId]);
  for (const cat of DEFAULT_CATEGORIES) await c.q('INSERT INTO categories(business_id, name) VALUES ($1,$2) ON CONFLICT DO NOTHING', [b.id, cat]);
  await c.q('UPDATE users SET current_business_id = $1 WHERE id = $2', [b.id, userId]);
  return b;
}

/** Turns pending invites for this email into memberships. Returns how many were accepted. */
async function acceptInvites(c, user) {
  const inv = await c.many('SELECT * FROM invites WHERE email = $1 AND accepted_at IS NULL', [user.email]);
  for (const i of inv) {
    await c.q(`INSERT INTO memberships(business_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT (business_id, user_id) DO NOTHING`, [i.business_id, user.id, i.role]);
    await c.q('UPDATE invites SET accepted_at = now() WHERE id = $1', [i.id]);
    if (!user.current_business_id) { await c.q('UPDATE users SET current_business_id = $1 WHERE id = $2', [i.business_id, user.id]); user.current_business_id = i.business_id; }
  }
  return inv.length;
}

/** Next number for a counter (invoice, purchase, item code) — atomic. */
async function nextNumber(c, businessId, key) {
  const r = await c.one(`INSERT INTO counters(business_id, key, next_value) VALUES ($1,$2,2)
    ON CONFLICT (business_id, key) DO UPDATE SET next_value = counters.next_value + 1
    RETURNING next_value - 1 AS n`, [businessId, key]);
  return Number(r.n);
}

async function membershipsOf(userId) {
  return db.many(`SELECT b.id, b.name, m.role FROM memberships m JOIN businesses b ON b.id = m.business_id WHERE m.user_id = $1 ORDER BY b.name`, [userId]);
}

module.exports = { createBusiness, acceptInvites, nextNumber, membershipsOf };
