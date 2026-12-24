'use strict';
/* A partner's own store: rename (name history kept), disable / reactivate, delete with export, checks and a cancel window.
   Every change needs a fresh code emailed to the owner. Mounted at /api/store-account; owner only.
   Public deletion-request form: POST /api/deletion-requests (no sign-in, never deletes anything by itself). */
const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, conflict, notFound, tooMany } = require('../lib/errors');
const { requireBiz, limit } = require('../middleware');
const { sha256, randomCode, safeEqual } = require('../lib/security');
const mailer = require('../services/mailer');
const activity = require('../services/activity');
const backup = require('../services/backup');
const files = require('../services/files');

const CANCEL_DAYS = 14;
const OTP_MINUTES = 10;
const ACTIONS = ['rename', 'disable', 'reactivate', 'delete', 'cancel_delete'];
const DELETE_CONSENT = 'I understand that my store is hidden at once and, after 14 days, my store details are removed. Invoices and tax records are kept as the law requires. I can cancel within 14 days.';
const DISABLE_CONSENT = 'I understand that my shop is hidden from customers until I reactivate it. Nothing is deleted.';

/** What still has to be settled before a store can be deleted. */
async function openItems(bizId) {
  const one = async (sql) => (await db.one(sql, [bizId])) || {};
  const orders = await one(`SELECT count(*)::int AS n FROM orders WHERE business_id = $1 AND status IN ('new','confirmed','shipped')`);
  const owed = await one(`SELECT coalesce(sum(total - paid - credited), 0)::numeric(14,2) AS amt FROM txns WHERE business_id = $1 AND type = 'sale' AND total - paid - credited > 0.004`);
  const owing = await one(`SELECT coalesce(sum(total - paid - credited), 0)::numeric(14,2) AS amt FROM txns WHERE business_id = $1 AND type = 'purchase' AND total - paid - credited > 0.004`);
  const list = [];
  if (orders.n) list.push({ key: 'orders', text: `${orders.n} shop order(s) not finished. Deliver or cancel them first.`, link: '/orders' });
  if (Number(owed.amt) > 0) list.push({ key: 'owed', text: `Customers still owe ₹${Number(owed.amt).toLocaleString('en-IN')}. Settle or write off these bills first.`, link: '/bills' });
  if (Number(owing.amt) > 0) list.push({ key: 'owing', text: `You still owe suppliers ₹${Number(owing.amt).toLocaleString('en-IN')}. Settle these bills first.`, link: '/bills' });
  return list;
}

module.exports = function storeAccountRoutes(cfg) {
  const r = express.Router();
  const hash = (email, code, bizId, action) => sha256(`${email}:${code}:store:${bizId}:${action}:${cfg.secretKey}`);
  const purpose = (bizId, action) => `store:${bizId}:${action}`;

  async function checkCode(req, action) {
    const email = req.user.email;
    const code = String((req.body || {}).code || '').replace(/\D/g, '');
    if (code.length !== 6) throw bad('Enter the 6-digit code we emailed you.');
    limit(req, 'storeotp:' + req.user.id, 30, 15 * 60e3);
    const otp = await db.one('SELECT * FROM otp_codes WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL ORDER BY id DESC LIMIT 1', [email, purpose(req.biz.id, action)]);
    if (!otp || new Date(otp.expires_at) < new Date()) throw bad('The code has expired or was already used. Ask for a new one.');
    if (otp.attempts >= 5) throw tooMany('Too many wrong codes. Ask for a new one.');
    if (!safeEqual(otp.code_hash, hash(email, code, req.biz.id, action))) {
      await db.q('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1', [otp.id]);
      throw bad(`Wrong code. ${Math.max(0, 4 - otp.attempts)} attempt(s) left.`);
    }
    await db.q('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [otp.id]);
    return new Date();
  }
  const record = (req, action, extra = {}) => db.q(`INSERT INTO store_changes(business_id, user_id, action, old_name, new_name, reason, consent_text, otp_ok_at, cancel_until)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [req.biz.id, req.user.id, action, extra.oldName || '', extra.newName || '', extra.reason || '', extra.consent || '', extra.otpOk || null, extra.cancelUntil || null]);
  const status = async (bizId) => {
    const b = await db.one('SELECT id, name, store_status, delete_after, exported_at, shop_enabled FROM businesses WHERE id = $1', [bizId]);
    return { name: b.name, status: b.store_status, deleteAfter: b.delete_after, exportedAt: b.exported_at, cancelDays: CANCEL_DAYS,
      consent: { disable: DISABLE_CONSENT, delete: DELETE_CONSENT }, open: await openItems(bizId),
      history: await db.many(`SELECT c.id, c.action, c.old_name, c.new_name, c.reason, c.created_at, c.cancel_until, u.name AS by FROM store_changes c LEFT JOIN users u ON u.id = c.user_id WHERE c.business_id = $1 ORDER BY c.id DESC LIMIT 50`, [bizId]) };
  };

  r.get('/', requireBiz('owner'), h((req) => status(req.biz.id)));

  r.post('/code', requireBiz('owner'), h(async (req) => {
    const action = v.oneOf((req.body || {}).action, ACTIONS, { field: 'Action' });
    const p = purpose(req.biz.id, action);
    const last = await db.one('SELECT created_at FROM otp_codes WHERE email = $1 AND purpose = $2 ORDER BY id DESC LIMIT 1', [req.user.email, p]);
    if (last && Date.now() - new Date(last.created_at).getTime() < 60e3) throw tooMany('Please wait 60 seconds before asking for a new code.');
    limit(req, 'storecode:' + req.user.id, 8, 15 * 60e3, 'Too many codes. Please wait 15 minutes.');
    const code = randomCode(6);
    await db.q('UPDATE otp_codes SET consumed_at = now() WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL', [req.user.email, p]);
    await db.q(`INSERT INTO otp_codes(email, purpose, code_hash, expires_at) VALUES ($1,$2,$3, now() + ($4 || ' minutes')::interval)`, [req.user.email, p, hash(req.user.email, code, req.biz.id, action), String(OTP_MINUTES)]);
    await mailer.sendOtp(req.user.email, code, 'verify', OTP_MINUTES);
    return { sent: true, minutes: OTP_MINUTES, resendAfter: 60 };
  }));

  r.post('/rename', requireBiz('owner'), h(async (req) => {
    const name = v.str((req.body || {}).name, { field: 'New name', max: 120, required: true });
    if (name.trim().length < 2) throw bad('The name is too short.');
    if (name === req.biz.name) throw bad('That is already the name.');
    const otpOk = await checkCode(req, 'rename');
    await db.q('UPDATE businesses SET name = $2 WHERE id = $1', [req.biz.id, name]);
    await record(req, 'rename', { oldName: req.biz.name, newName: name, otpOk });
    await activity.log(req, 'store.rename', req.biz.name, name);
    return status(req.biz.id);
  }));

  r.post('/disable', requireBiz('owner'), h(async (req) => {
    if (req.biz.store_status !== 'active') throw conflict('The store is not active.');
    if ((req.body || {}).consent !== true) throw bad('Please tick that you understand what disabling does.');
    const reason = v.str(req.body.reason, { field: 'Reason', max: 300 });
    const otpOk = await checkCode(req, 'disable');
    await db.q(`UPDATE businesses SET store_status = 'disabled', shop_was_enabled = shop_enabled, shop_enabled = false WHERE id = $1`, [req.biz.id]);
    await record(req, 'disable', { reason, consent: DISABLE_CONSENT, otpOk });
    await activity.log(req, 'store.disable', '', reason);
    return status(req.biz.id);
  }));

  r.post('/reactivate', requireBiz('owner'), h(async (req) => {
    if (req.biz.store_status !== 'disabled') throw conflict('The store is not disabled.');
    const otpOk = await checkCode(req, 'reactivate');
    await db.q(`UPDATE businesses SET store_status = 'active', shop_enabled = coalesce(shop_was_enabled, shop_enabled), shop_was_enabled = NULL WHERE id = $1`, [req.biz.id]);
    await record(req, 'reactivate', { otpOk });
    await activity.log(req, 'store.reactivate', '', '');
    return status(req.biz.id);
  }));

  // the export a partner downloads before deleting: everything the store holds, as JSON
  r.get('/export', requireBiz('owner'), h(async (req, res) => {
    const b = await backup.create(req.biz.id, 'export', req.user.id);
    const p = path.join(files.abs(b.path), 'data.json');
    await db.q('UPDATE businesses SET exported_at = now() WHERE id = $1', [req.biz.id]);
    await activity.log(req, 'store.export', b.name, '');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="store-export-${b.name}.json"`);
    await new Promise((resolve, reject) => { const s = fs.createReadStream(p); s.on('error', reject); s.on('end', resolve); s.pipe(res); });
  }));

  r.post('/delete', requireBiz('owner'), h(async (req) => {
    if (!['active', 'disabled'].includes(req.biz.store_status)) throw conflict('Deletion has already been asked for.');
    if (req.user.is_admin) throw bad('The site admin\'s own store cannot be deleted here.');
    const open = await openItems(req.biz.id);
    if (open.length) throw conflict('Settle these first: ' + open.map((o) => o.text).join(' '));
    const b = await db.one('SELECT exported_at FROM businesses WHERE id = $1', [req.biz.id]);
    if (!b.exported_at || Date.now() - new Date(b.exported_at).getTime() > 7 * 864e5) throw bad('Download your store export first (in the last 7 days).');
    if ((req.body || {}).consent !== true) throw bad('Please tick that you understand what deleting does.');
    const otpOk = await checkCode(req, 'delete');
    const until = new Date(Date.now() + CANCEL_DAYS * 864e5);
    await db.q(`UPDATE businesses SET store_status = 'deleting', delete_after = $2, shop_was_enabled = CASE WHEN store_status = 'disabled' THEN shop_was_enabled ELSE shop_enabled END, shop_enabled = false WHERE id = $1`, [req.biz.id, until]);
    await record(req, 'delete', { reason: v.str(req.body.reason, { max: 300 }), consent: DELETE_CONSENT, otpOk, cancelUntil: until });
    await activity.log(req, 'store.delete', '', until.toISOString());
    try {
      await mailer.send({ to: req.user.email, subject: `Your store "${req.biz.name}" will be deleted`, text: `Your store is hidden now and will be deleted on ${until.toDateString()}. You can cancel until then in Settings → Store account.`,
        html: await mailer.layout('Store deletion asked for', `<p>Your store <b>${mailer.esc(req.biz.name)}</b> is hidden now and will be deleted on <b>${until.toDateString()}</b>.</p><p>Changed your mind? Cancel it in Settings → Store account before then.</p>`) });
    } catch (e) { /* email optional */ }
    return status(req.biz.id);
  }));

  r.post('/delete/cancel', requireBiz('owner'), h(async (req) => {
    if (req.biz.store_status !== 'deleting') throw conflict('No deletion to cancel.');
    const otpOk = await checkCode(req, 'cancel_delete');
    await db.q(`UPDATE businesses SET store_status = 'active', delete_after = NULL, shop_enabled = coalesce(shop_was_enabled, false), shop_was_enabled = NULL WHERE id = $1`, [req.biz.id]);
    await record(req, 'cancel_delete', { otpOk });
    await activity.log(req, 'store.delete.cancel', '', '');
    return status(req.biz.id);
  }));
  return r;
};

/** After the cancel window: store details removed or anonymised; invoices, bills and tax records kept. Runs in the scheduler. */
module.exports.finishDeletions = async function finishDeletions() {
  const due = await db.many(`SELECT id, name FROM businesses WHERE store_status = 'deleting' AND delete_after <= now()`);
  for (const b of due) {
    await db.tx(async (c) => {
      await c.q(`UPDATE businesses SET store_status = 'deleted', name = $2, shop_enabled = false, shop_slug = NULL, address = '', phone = '', email = '', whatsapp = '', upi_id = '',
        logo_version = 0, market_visible = false, shop_was_enabled = NULL WHERE id = $1`, [b.id, `Deleted store #${b.id}`]);
      await c.q(`UPDATE items SET in_shop = false WHERE business_id = $1`, [b.id]);
      await c.q(`DELETE FROM chat_threads WHERE business_id = $1`, [b.id]);
      await c.q(`DELETE FROM leads WHERE business_id = $1`, [b.id]);
      await c.q(`DELETE FROM wishlists WHERE business_id = $1`, [b.id]);
      await c.q(`DELETE FROM public_links WHERE business_id = $1`, [b.id]);
      await c.q(`DELETE FROM memberships WHERE business_id = $1`, [b.id]);
      await c.q(`UPDATE users SET current_business_id = NULL WHERE current_business_id = $1`, [b.id]);
      await c.q(`INSERT INTO store_changes(business_id, action, old_name, new_name) VALUES ($1,'deleted',$2,$3)`, [b.id, b.name, `Deleted store #${b.id}`]);
    });
  }
  return due.length;
};

/** The public deletion-request form. */
module.exports.deletionRequestRoutes = function deletionRequestRoutes() {
  const r = express.Router();
  r.post('/', h(async (req) => {
    limit(req, 'delreq:' + req.ip, 5, 60 * 60e3, 'Too many requests. Please try again later.');
    const email = v.email((req.body || {}).email);
    const row = await db.one('INSERT INTO deletion_requests(email, store_name, note) VALUES ($1,$2,$3) RETURNING id, created_at',
      [email, v.str(req.body.storeName, { field: 'Store name', max: 120 }), v.str(req.body.note, { field: 'Note', max: 1000 })]);
    const admins = await db.many(`SELECT id, email FROM users WHERE is_admin AND status = 'active'`);
    for (const a of admins) await db.q('INSERT INTO notifications(user_id, title, body, link) VALUES ($1,$2,$3,$4)', [a.id, 'Account deletion request', `${email}${req.body.storeName ? ' · ' + String(req.body.storeName).slice(0, 100) : ''}`, '/admin?tab=deletion']);
    return { received: true, id: row.id };
  }));
  return r;
};
module.exports.adminDeletionRoutes = function adminDeletionRoutes() {
  const r = express.Router();
  r.get('/', h(() => db.many(`SELECT d.*, u.name AS handled_by_name FROM deletion_requests d LEFT JOIN users u ON u.id = d.handled_by ORDER BY (d.status = 'new') DESC, d.id DESC LIMIT 200`)));
  r.post('/:id', h(async (req) => {
    const st = v.oneOf((req.body || {}).status, ['done', 'rejected'], { field: 'Status' });
    const row = await db.one('UPDATE deletion_requests SET status = $2, handled_by = $3, handled_at = now() WHERE id = $1 RETURNING *', [v.id(req.params.id), st, req.user.id]);
    if (!row) throw notFound();
    return row;
  }));
  return r;
};
