'use strict';
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { notFound, bad } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');

/** balance > 0: the party owes us (receivable). balance < 0: we owe the party (payable). */
const BALANCE = `(p.opening_balance
  + COALESCE((SELECT sum(CASE WHEN t.type = 'sale' THEN t.total - t.paid - t.credited ELSE -(t.total - t.paid - t.credited) END) FROM txns t WHERE t.party_id = p.id), 0)
  + COALESCE((SELECT sum(CASE WHEN y.direction = 'out' THEN y.amount ELSE -y.amount END) FROM payments y WHERE y.party_id = p.id), 0))`;

function partyInput(b, partial) {
  const o = {};
  if (!partial || b.name !== undefined) o.name = v.str(b.name, { field: 'Name', max: 120, required: true });
  if (!partial || b.type !== undefined) o.type = v.oneOf(b.type, ['customer', 'vendor', 'both'], { field: 'Type', def: 'customer' });
  for (const [k, max] of [['phone', 20], ['email', 120], ['address', 300], ['gstin', 20], ['notes', 1000]]) {
    if (!partial || b[k] !== undefined) o[k] = v.str(b[k], { field: k, max });
  }
  if (!partial || b.active !== undefined) o.active = v.bool(b.active, true);
  if (!partial || b.openingBalance !== undefined) o.opening_balance = v.round2(v.num(b.openingBalance, { field: 'Opening balance' }));
  if (!partial || b.state !== undefined) o.state = v.str(b.state, { field: 'State', max: 60 });
  return o;
}

async function getParty(bizId, id) {
  const p = await db.one(`SELECT p.*, ${BALANCE} AS balance FROM parties p WHERE p.business_id = $1 AND p.id = $2`, [bizId, id]);
  if (!p) throw notFound('Party not found.');
  return p;
}

/** Finds or creates a party by name (used by quick purchase/sale entry). */
async function ensureParty(c, bizId, name, type) {
  const n = v.str(name, { field: 'Party', max: 120 });
  if (!n) return null;
  const found = await c.one('SELECT id, type FROM parties WHERE business_id = $1 AND lower(name) = lower($2) ORDER BY id LIMIT 1', [bizId, n]);
  if (found) {
    if (found.type !== type && found.type !== 'both') await c.q(`UPDATE parties SET type = 'both' WHERE id = $1`, [found.id]);
    return found.id;
  }
  return (await c.one('INSERT INTO parties(business_id, name, type) VALUES ($1,$2,$3) RETURNING id', [bizId, n, type])).id;
}

module.exports = function partyRoutes() {
  const r = express.Router();

  r.get('/', requireBiz('viewer'), h((req) => {
    const where = ['p.business_id = $1']; const p = [req.biz.id];
    if (req.query.type === 'customer') where.push(`p.type IN ('customer','both')`);
    if (req.query.type === 'vendor') where.push(`p.type IN ('vendor','both')`);
    if (req.query.q) { p.push('%' + String(req.query.q).toLowerCase() + '%'); where.push(`(lower(p.name) LIKE $${p.length} OR p.phone LIKE $${p.length})`); }
    if (req.query.active === '1') where.push('p.active');
    if (req.query.active === '0') where.push('NOT p.active');
    return db.many(`SELECT p.id, p.type, p.name, p.phone, p.email, p.address, p.gstin, p.active, (p.user_id IS NOT NULL) AS online, ${BALANCE} AS balance FROM parties p WHERE ${where.join(' AND ')} ORDER BY lower(p.name) LIMIT 5000`, p);
  }));

  r.get('/:id', requireBiz('viewer'), h(async (req) => {
    const id = v.id(req.params.id);
    const party = await getParty(req.biz.id, id);
    const ledger = await db.many(`SELECT * FROM (
        SELECT t.date, t.type AS kind, t.id AS ref_id, t.number AS ref, t.total AS amount, t.paid, t.created_at FROM txns t WHERE t.party_id = $1
        UNION ALL
        SELECT y.date, CASE WHEN y.direction = 'in' THEN 'payment_in' ELSE 'payment_out' END, y.id, y.mode, y.amount, NULL, y.created_at FROM payments y WHERE y.party_id = $1
      ) x ORDER BY date DESC, created_at DESC LIMIT 500`, [id]);
    const reminders = await db.many(`SELECT id, title, due_at, amount, done_at FROM reminders WHERE party_id = $1 AND done_at IS NULL ORDER BY due_at`, [id]);
    return { ...party, ledger, reminders };
  }));

  r.post('/', requireBiz('staff'), h(async (req) => {
    const o = partyInput(req.body, false);
    const row = await db.one(`INSERT INTO parties(business_id, type, name, phone, email, address, gstin, opening_balance, notes, active, state)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [req.biz.id, o.type, o.name, o.phone, o.email, o.address, o.gstin, o.opening_balance, o.notes, o.active, o.state]);
    await activity.log(req, 'party.create', String(row.id), o.name);
    return getParty(req.biz.id, row.id);
  }));

  r.put('/:id', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    await getParty(req.biz.id, id);
    const o = partyInput(req.body, true);
    const keys = Object.keys(o);
    if (keys.length) await db.q(`UPDATE parties SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')}, updated_at = now() WHERE business_id = $1 AND id = $2`, [req.biz.id, id, ...keys.map((k) => o[k])]);
    if (o.name) await db.q('UPDATE txns SET party_name = $2 WHERE party_id = $1', [id, o.name]);
    return getParty(req.biz.id, id);
  }));

  r.delete('/:id', requireBiz('manager'), h(async (req) => {
    const id = v.id(req.params.id);
    const p = await getParty(req.biz.id, id);
    await db.q('DELETE FROM parties WHERE business_id = $1 AND id = $2', [req.biz.id, id]);
    await activity.log(req, 'party.delete', String(id), p.name);
    return { deleted: true };
  }));

  r.post('/bulk-active', requireBiz('manager'), h(async (req) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map((x) => v.id(x)).slice(0, 5000);
    if (!ids.length) throw bad('Select at least one.');
    const rows = await db.many('UPDATE parties SET active = $3, updated_at = now() WHERE business_id = $1 AND id = ANY($2) RETURNING id', [req.biz.id, ids, v.bool(req.body.active, true)]);
    await activity.log(req, 'party.active', String(v.bool(req.body.active, true)), `${rows.length}`);
    return { updated: rows.length };
  }));
  r.post('/bulk-delete', requireBiz('manager'), h(async (req) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map((x) => v.id(x)).slice(0, 5000);
    if (!ids.length) throw bad('Select at least one.');
    const rows = await db.many('DELETE FROM parties WHERE business_id = $1 AND id = ANY($2) RETURNING id', [req.biz.id, ids]);
    await activity.log(req, 'party.delete', ids.join(',').slice(0, 200), `${rows.length} deleted`);
    return { deleted: rows.length };
  }));

  /* -------- payments (khata) -------- */
  r.post('/:id/payments', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    await getParty(req.biz.id, id);
    const direction = v.oneOf(req.body.direction, ['in', 'out'], { field: 'Direction' });
    const amount = v.round2(v.num(req.body.amount, { field: 'Amount', min: 0.01, required: true }));
    const date = v.date(req.body.date || new Date().toISOString().slice(0, 10));
    await db.q(`INSERT INTO payments(business_id, party_id, direction, amount, date, mode, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [
      req.biz.id, id, direction, amount, date, v.str(req.body.mode, { max: 30, def: 'cash' }) || 'cash', v.str(req.body.note, { max: 300 }), req.user.id]);
    await activity.log(req, 'payment.' + direction, String(id), String(amount));
    return getParty(req.biz.id, id);
  }));

  r.delete('/:id/payments/:pid', requireBiz('manager'), h(async (req) => {
    const row = await db.one('DELETE FROM payments WHERE business_id = $1 AND party_id = $2 AND id = $3 RETURNING id', [req.biz.id, v.id(req.params.id), v.id(req.params.pid)]);
    if (!row) throw notFound();
    return getParty(req.biz.id, v.id(req.params.id));
  }));

  return r;
};
module.exports.ensureParty = ensureParty;
module.exports.partyInput = partyInput;
module.exports.BALANCE = BALANCE;
module.exports.getParty = getParty;
