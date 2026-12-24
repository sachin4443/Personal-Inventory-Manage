'use strict';
/* Smart offers (mounted at /api/items/offers): proposals with reason, source and date; owner approval; limits; recheck. */
const express = require('express');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { AppError, bad, forbidden } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');
const plans = require('../services/offerplans');
const db = require('../db');

const STATUSES = ['pending', 'approved', 'rejected', 'ended', 'review'];
const fail = (r) => { if (r.error) throw new AppError(r.status || 400, 'OFFER', r.error); return r; };
const ownerOnly = (req) => { if (req.role !== 'owner') throw forbidden('Only the owner approves offers.'); };

module.exports = function smartOfferRoutes() {
  const r = express.Router();
  r.get('/', requireBiz('manager'), h(async (req) => {
    const status = req.query.status ? v.oneOf(req.query.status, STATUSES) : null;
    const counts = await db.many('SELECT status, count(*)::int AS n FROM offer_proposals WHERE business_id = $1 GROUP BY status', [req.biz.id]);
    return { list: await plans.list(req.biz.id, status), counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
      limits: { maxDiscount: req.biz.offer_max_discount == null ? null : Number(req.biz.offer_max_discount), minMargin: req.biz.offer_min_margin == null ? null : Number(req.biz.offer_min_margin), recheckDays: Number(req.biz.offer_recheck_days) } };
  }));
  r.put('/limits', requireBiz('owner'), h(async (req) => {
    const b = req.body || {};
    const opt = (x, f, max) => (x === '' || x === null || x === undefined ? null : v.round2(v.num(x, { field: f, min: 0, max })));
    const maxD = opt(b.maxDiscount, 'Highest discount %', 90); const minM = opt(b.minMargin, 'Lowest margin %', 95);
    const days = v.num(b.recheckDays === undefined || b.recheckDays === '' ? 30 : b.recheckDays, { field: 'Recheck every (days)', min: 1, max: 365, int: true });
    await db.q('UPDATE businesses SET offer_max_discount = $2, offer_min_margin = $3, offer_recheck_days = $4 WHERE id = $1', [req.biz.id, maxD, minM, days]);
    await activity.log(req, 'offer.limits', '', JSON.stringify({ maxD, minM, days }));
    return { maxDiscount: maxD, minMargin: minM, recheckDays: days };
  }));
  r.post('/suggest', requireBiz('manager'), h(async (req) => {
    const out = await plans.suggest(req.biz, req.user.id);
    await activity.log(req, 'offer.suggest', '', String(out.made));
    return out;
  }));
  r.post('/', requireBiz('manager'), h(async (req) => {
    const b = req.body || {};
    const out = fail(await plans.propose(req.biz, req.user.id, { itemId: v.id(b.itemId, 'product'), pct: v.round2(v.num(b.pct, { field: 'Discount %', min: 1, max: 90, required: true })),
      reason: v.str(b.reason, { field: 'Reason', max: 400, required: true }), until: b.until ? v.date(b.until) : null }));
    await activity.log(req, 'offer.propose', String(out.id), '');
    return out;
  }));
  r.post('/recheck', requireBiz('manager'), h(async (req) => plans.recheck(req.biz, { force: true })));
  r.post('/:id/approve', requireBiz('owner'), h(async (req) => {
    ownerOnly(req);
    const out = fail(await plans.approve(req.biz, v.id(req.params.id), req.user.id, v.str((req.body || {}).note, { max: 300 })));
    await activity.log(req, 'offer.approve', req.params.id, '');
    return out;
  }));
  r.post('/:id/reject', requireBiz('manager'), h(async (req) => {
    const out = fail(await plans.reject(req.biz, v.id(req.params.id), req.user.id, v.str((req.body || {}).note, { max: 300 })));
    await activity.log(req, 'offer.reject', req.params.id, '');
    return out;
  }));
  r.post('/:id/end', requireBiz('manager'), h(async (req) => {
    const out = fail(await plans.end(req.biz, v.id(req.params.id), v.str((req.body || {}).note, { max: 300 }) || 'Ended by hand'));
    await activity.log(req, 'offer.end', req.params.id, '');
    return out;
  }));
  return r;
};
