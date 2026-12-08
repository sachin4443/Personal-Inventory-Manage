'use strict';
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { notFound, bad } = require('../lib/errors');
const { requireBiz, requireAuth } = require('../middleware');
const activity = require('../services/activity');

const COLS = `r.id, r.title, r.notes, r.due_at, r.repeat, r.party_id, p.name AS party_name, p.phone AS party_phone, r.item_id, i.name AS item_name,
  r.amount, r.notify_email, r.done_at, r.created_at, r.user_id`;

/** Next occurrence after a repeating reminder is marked done. */
function nextDue(dueAt, repeat) {
  const d = new Date(dueAt);
  const now = Date.now();
  const step = () => {
    if (repeat === 'daily') d.setUTCDate(d.getUTCDate() + 1);
    else if (repeat === 'weekly') d.setUTCDate(d.getUTCDate() + 7);
    else if (repeat === 'monthly') d.setUTCMonth(d.getUTCMonth() + 1);
    else if (repeat === 'yearly') d.setUTCFullYear(d.getUTCFullYear() + 1);
  };
  step();
  for (let i = 0; i < 1000 && d.getTime() < now; i++) step();
  return d.toISOString();
}

async function input(req, b, partial) {
  const o = {};
  if (!partial || b.title !== undefined) o.title = v.str(b.title, { field: 'Title', max: 150, required: true });
  if (!partial || b.notes !== undefined) o.notes = v.str(b.notes, { field: 'Notes', max: 1000 });
  if (!partial || b.dueAt !== undefined) o.due_at = v.datetime(b.dueAt, { field: 'Date & time' });
  if (!partial || b.repeat !== undefined) o.repeat = v.oneOf(b.repeat, ['none', 'daily', 'weekly', 'monthly', 'yearly'], { field: 'Repeat', def: 'none' });
  if (!partial || b.partyId !== undefined) {
    o.party_id = v.optId(b.partyId, 'party');
    if (o.party_id && !await db.one('SELECT 1 FROM parties WHERE business_id = $1 AND id = $2', [req.biz.id, o.party_id])) throw bad('Unknown party.');
  }
  if (!partial || b.itemId !== undefined) {
    o.item_id = v.optId(b.itemId, 'item');
    if (o.item_id && !await db.one('SELECT 1 FROM items WHERE business_id = $1 AND id = $2', [req.biz.id, o.item_id])) throw bad('Unknown item.');
  }
  if (!partial || b.amount !== undefined) o.amount = b.amount === '' || b.amount === null || b.amount === undefined ? null : v.round2(v.num(b.amount, { field: 'Amount', min: 0 }));
  if (!partial || b.notifyEmail !== undefined) o.notify_email = v.bool(b.notifyEmail, true);
  return o;
}

async function get(bizId, id) {
  const row = await db.one(`SELECT ${COLS} FROM reminders r LEFT JOIN parties p ON p.id = r.party_id LEFT JOIN items i ON i.id = r.item_id WHERE r.business_id = $1 AND r.id = $2`, [bizId, id]);
  if (!row) throw notFound('Reminder not found.');
  return row;
}

module.exports = function reminderRoutes() {
  const r = express.Router();

  r.get('/', requireBiz('viewer'), h((req) => {
    const status = v.oneOf(req.query.status, ['upcoming', 'overdue', 'today', 'done', 'all', 'pending'], { def: 'pending' });
    const where = ['r.business_id = $1'];
    if (status === 'upcoming') where.push('r.done_at IS NULL AND r.due_at >= now()');
    if (status === 'overdue') where.push('r.done_at IS NULL AND r.due_at < now()');
    if (status === 'today') where.push(`r.done_at IS NULL AND r.due_at < date_trunc('day', now()) + interval '1 day'`);
    if (status === 'pending') where.push('r.done_at IS NULL');
    if (status === 'done') where.push('r.done_at IS NOT NULL');
    const order = status === 'done' ? 'r.done_at DESC' : 'r.due_at ASC';
    return db.many(`SELECT ${COLS} FROM reminders r LEFT JOIN parties p ON p.id = r.party_id LEFT JOIN items i ON i.id = r.item_id
      WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 1000`, [req.biz.id]);
  }));

  r.get('/:id', requireBiz('viewer'), h((req) => get(req.biz.id, v.id(req.params.id))));

  r.post('/', requireBiz('staff'), h(async (req) => {
    const o = await input(req, req.body, false);
    const row = await db.one(`INSERT INTO reminders(business_id, user_id, title, notes, due_at, repeat, party_id, item_id, amount, notify_email)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [req.biz.id, req.user.id, o.title, o.notes, o.due_at, o.repeat, o.party_id, o.item_id, o.amount, o.notify_email]);
    await activity.log(req, 'reminder.create', String(row.id), o.title);
    return get(req.biz.id, row.id);
  }));

  r.put('/:id', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    await get(req.biz.id, id);
    const o = await input(req, req.body, true);
    if (o.due_at) o.notified_for = null;
    const keys = Object.keys(o);
    if (keys.length) await db.q(`UPDATE reminders SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')}, updated_at = now() WHERE business_id = $1 AND id = $2`, [req.biz.id, id, ...keys.map((k) => o[k])]);
    return get(req.biz.id, id);
  }));

  r.post('/:id/done', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    const rem = await get(req.biz.id, id);
    if (rem.repeat !== 'none' && !v.bool(req.body.stopRepeat)) {
      await db.q(`UPDATE reminders SET due_at = $3, notified_for = NULL, updated_at = now() WHERE business_id = $1 AND id = $2`, [req.biz.id, id, nextDue(rem.due_at, rem.repeat)]);
    } else {
      await db.q('UPDATE reminders SET done_at = now(), updated_at = now() WHERE business_id = $1 AND id = $2', [req.biz.id, id]);
    }
    return get(req.biz.id, id);
  }));

  r.post('/:id/reopen', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    await db.q('UPDATE reminders SET done_at = NULL, updated_at = now() WHERE business_id = $1 AND id = $2', [req.biz.id, id]);
    return get(req.biz.id, id);
  }));

  r.post('/:id/snooze', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    await get(req.biz.id, id);
    const minutes = v.num(req.body.minutes, { field: 'Minutes', min: 5, max: 60 * 24 * 30, def: 60, int: true });
    await db.q(`UPDATE reminders SET due_at = now() + ($3 || ' minutes')::interval, notified_for = NULL, done_at = NULL, updated_at = now() WHERE business_id = $1 AND id = $2`, [req.biz.id, id, String(minutes)]);
    return get(req.biz.id, id);
  }));

  r.delete('/:id', requireBiz('staff'), h(async (req) => {
    const row = await db.one('DELETE FROM reminders WHERE business_id = $1 AND id = $2 RETURNING title', [req.biz.id, v.id(req.params.id)]);
    if (!row) throw notFound();
    await activity.log(req, 'reminder.delete', req.params.id, row.title);
    return { deleted: true };
  }));

  return r;
};

module.exports.notificationRoutes = function notificationRoutes() {
  const r = express.Router();
  r.get('/', requireAuth, h(async (req) => {
    const list = await db.many(`SELECT id, business_id, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 60`, [req.user.id]);
    const unread = await db.one('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
    return { list, unread: unread.n };
  }));
  r.post('/read-all', requireAuth, h(async (req) => {
    await db.q('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
    return { unread: 0 };
  }));
  r.post('/:id/read', requireAuth, h(async (req) => {
    await db.q('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = $2', [req.user.id, v.id(req.params.id)]);
    return { ok: true };
  }));
  return r;
};
module.exports.nextDue = nextDue;
