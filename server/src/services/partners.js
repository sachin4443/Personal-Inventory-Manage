'use strict';
/* Partner (business) sign-ups: a new business account waits until the main admin approves it.
   Until then the person is a normal customer: they can shop and see their orders, but get no business, stock or khata. */
const db = require('../db');
const mailer = require('./mailer');
const biz = require('./business');

let publicUrl = '';
function init(cfg) { publicUrl = cfg.publicUrl || ''; }

const COLS = 'id, business_name, phone, city, note, status, reason, business_id, plan_id, created_at, decided_at';

/** Latest request of a user (or null). */
async function mine(userId) {
  return db.one(`SELECT ${COLS} FROM partner_requests WHERE user_id = $1 ORDER BY id DESC LIMIT 1`, [userId]);
}

/** Does this user need approval to open a business? Admins and people who already own a business do not. */
async function needsApproval(c, user) {
  if (user.is_admin) return false;
  const own = await c.one(`SELECT 1 FROM memberships WHERE user_id = $1 AND role = 'owner' LIMIT 1`, [user.id]);
  return !own;
}

/** Creates (or updates the pending) request inside transaction c. */
async function create(c, userId, { businessName, phone = '', city = '', note = '', planId = null }) {
  if (planId && !await c.one('SELECT 1 FROM plans WHERE id = $1 AND active', [planId])) planId = null;
  const open = await c.one(`SELECT id FROM partner_requests WHERE user_id = $1 AND status = 'pending'`, [userId]);
  if (open) return c.one(`UPDATE partner_requests SET business_name = $2, phone = $3, city = $4, note = $5, plan_id = COALESCE($6, plan_id) WHERE id = $1 RETURNING ${COLS}`, [open.id, businessName, phone, city, note, planId]);
  return c.one(`INSERT INTO partner_requests(user_id, business_name, phone, city, note, plan_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${COLS}`, [userId, businessName, phone, city, note, planId]);
}

/** Tells the site admins (bell + email). Never throws. */
async function tellAdmins(user, reqRow) {
  try {
    const admins = await db.many(`SELECT id, email FROM users WHERE is_admin AND status = 'active'`);
    const title = `🤝 New partner request: ${reqRow.business_name}`;
    const body = `${user.name || user.email} (${user.email}${reqRow.phone ? ', ' + reqRow.phone : ''}) wants to open a business. Approve or reject it in Admin → Partner requests.`;
    for (const a of admins) await db.q('INSERT INTO notifications(user_id, title, body, link) VALUES ($1,$2,$3,$4)', [a.id, title, body, '/admin/partners']);
    if (admins.length && await mailer.isConfigured()) {
      const html = await mailer.layout('New partner request', `<p><b>${mailer.esc(user.name || '')}</b> (${mailer.esc(user.email)}${reqRow.phone ? ', ' + mailer.esc(reqRow.phone) : ''}) wants to open the business <b>${mailer.esc(reqRow.business_name)}</b>${reqRow.city ? ' in ' + mailer.esc(reqRow.city) : ''}.</p>
        ${reqRow.note ? `<p>Note: ${mailer.esc(reqRow.note)}</p>` : ''}<p>They get no business access until you approve.</p>
        <p><a href="${mailer.esc(publicUrl + '/admin/partners')}" style="display:inline-block;background:#1F4FD8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open partner requests</a></p>`);
      await mailer.send({ to: admins.map((a) => a.email).join(', '), subject: title, html, text: body });
    }
  } catch (e) { /* the request is saved; mail problems are visible in Admin → Email */ }
}

async function tellUser(userId, approved, row) {
  try {
    const u = await db.one('SELECT id, email, name FROM users WHERE id = $1', [userId]);
    const title = approved ? `✅ Your business "${row.business_name}" is approved` : `Your partner request was not approved`;
    const body = approved ? 'You can now add items, make bills and keep khata. Open the app to start.' : (row.reason || 'Please contact the admin for details.');
    await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,$2,$3,$4,$5)', [u.id, approved ? row.business_id : null, title, body, '/']);
    if (await mailer.isConfigured()) {
      const html = await mailer.layout(approved ? 'Business approved' : 'Partner request', `<p>Namaste ${mailer.esc(u.name || '')},</p>
        <p>${approved ? `Your business <b>${mailer.esc(row.business_name)}</b> is approved. You can now add items, make bills and keep khata.` : `Your request to open <b>${mailer.esc(row.business_name)}</b> was not approved.${row.reason ? '<br>Reason: ' + mailer.esc(row.reason) : ''}`}</p>
        <p><a href="${mailer.esc(publicUrl + '/')}" style="display:inline-block;background:#1F4FD8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open</a></p>`);
      await mailer.send({ to: u.email, subject: title, html, text: `${title}. ${body}` });
    }
  } catch (e) { /* ignore */ }
}

async function approve(adminId, id, name, plan = null) {
  const row = await db.tx(async (c) => {
    const r = await c.one(`SELECT * FROM partner_requests WHERE id = $1 FOR UPDATE`, [id]);
    if (!r) return null;
    if (r.status !== 'pending') return { ...r, already: true };
    const u = await c.one('SELECT * FROM users WHERE id = $1', [r.user_id]);
    const b = await biz.createBusiness(c, u.id, name || r.business_name, { email: u.email, phone: r.phone || u.phone });
    await c.q(`UPDATE users SET account_type = 'business' WHERE id = $1`, [u.id]);
    if (plan) await require('./plans').assign(c, adminId, b.id, plan.planId, { paid: plan.paid });
    return c.one(`UPDATE partner_requests SET status = 'approved', business_name = $2, business_id = $3, decided_by = $4, decided_at = now() WHERE id = $1 RETURNING ${COLS}, user_id`,
      [id, name || r.business_name, b.id, adminId]);
  });
  if (row && !row.already) {
    await tellUser(row.user_id, true, row);
    if (plan) { const sub = await require('./plans').current(null, row.business_id); if (sub) await require('./plans').tellOwner(row.business_id, sub, publicUrl); }
  }
  return row;
}

async function reject(adminId, id, reason) {
  const row = await db.one(`UPDATE partner_requests SET status = 'rejected', reason = $2, decided_by = $3, decided_at = now() WHERE id = $1 AND status = 'pending' RETURNING ${COLS}, user_id`, [id, reason || '', adminId]);
  if (row) await tellUser(row.user_id, false, row);
  return row;
}

async function list(status) {
  return db.many(`SELECT p.${COLS.split(', ').join(', p.')}, pl.name AS plan_name, pl.price AS plan_price, pl.days AS plan_days, u.id AS user_id, u.email, u.name, u.phone AS user_phone, u.created_at AS user_created_at, b.name AS business
    FROM partner_requests p JOIN users u ON u.id = p.user_id LEFT JOIN businesses b ON b.id = p.business_id LEFT JOIN plans pl ON pl.id = p.plan_id
    WHERE ($1 = '' OR p.status = $1) ORDER BY (p.status = 'pending') DESC, p.id DESC LIMIT 500`, [status || '']);
}

module.exports = { init, mine, needsApproval, create, tellAdmins, approve, reject, list };
