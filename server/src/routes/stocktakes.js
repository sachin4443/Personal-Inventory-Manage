'use strict';
/** Stock-takes: /api/items/stocktakes (the items area, so roles work as for products). */
const express = require('express');
const db = require('../db');
const { requireBiz } = require('../middleware');
const { h } = require('../lib/http');
const { forbidden } = require('../lib/errors');
const { RANK } = require('../lib/roles');
const v = require('../lib/validate');
const activity = require('../services/activity');
const st = require('../services/stocktake');

// running a stock-take: owner, manager, staff, catalog editor, scanner; deciding a line: owner or manager
const canResolve = (role) => (RANK[role] || 0) >= RANK.manager;

module.exports = function stocktakeRoutes() {
  const r = express.Router();
  r.get('/', requireBiz('staff'), h(async (req) => st.list(db, req.biz.id)));
  r.post('/', requireBiz('staff'), h(async (req) => {
    const out = await db.tx((c) => st.start(c, req.biz.id, req.user.id, req.body || {}));
    await activity.log(req, 'stocktake.start', String(out.id), out.place_path || 'everything');
    return db.tx((c) => st.get(c, req.biz.id, out.id));
  }));
  r.get('/:id', requireBiz('staff'), h(async (req) => ({ ...(await st.get(db, req.biz.id, v.id(req.params.id))), canResolve: canResolve(req.role) })));
  r.post('/:id/scan', requireBiz('staff'), h(async (req) => db.tx((c) => st.scan(c, req.biz.id, v.id(req.params.id), req.user.id, req.body || {}))));
  r.post('/:id/finish', requireBiz('staff'), h(async (req) => {
    const out = await db.tx((c) => st.finish(c, req.biz.id, v.id(req.params.id), req.user.id));
    await activity.log(req, 'stocktake.finish', req.params.id, `${out.lines} to resolve`);
    return out;
  }));
  r.post('/:id/cancel', requireBiz('staff'), h(async (req) => db.tx((c) => st.cancel(c, req.biz.id, v.id(req.params.id)))));
  r.post('/:id/lines/:line', requireBiz('staff'), h(async (req) => {
    if (!canResolve(req.role)) throw forbidden('Only the owner or a manager can resolve stock-take lines.');
    const out = await db.tx((c) => st.resolve(c, req.biz.id, v.id(req.params.id), v.id(req.params.line), req.user.id, req.body || {}));
    await activity.log(req, 'stocktake.resolve', `${req.params.id}/${req.params.line}`, String(req.body && req.body.action));
    return out;
  }));
  return r;
};
