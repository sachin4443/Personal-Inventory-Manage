'use strict';
/* Phase 2 step 1: /api/items/places – the list of places, and the one-time "locations → places" step. */
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { requireBiz } = require('../middleware');
const places = require('../services/places');

module.exports = function placeRoutes() {
  const r = express.Router();
  r.get('/', requireBiz('viewer'), h((req) => places.all(db, req.biz.id)));
  r.post('/', requireBiz('manager'), h(async (req) => ({ id: await db.tx((c) => places.create(c, req.biz.id, req.user.id, req.body)) })));
  r.get('/from-text', requireBiz('manager'), h(async (req) => { const p = await places.plan(db, req.biz.id); delete p._lines; return p; }));
  r.get('/from-text/runs', requireBiz('manager'), h((req) => places.runs(db, req.biz.id)));
  r.post('/from-text', requireBiz('owner'), h((req) => db.tx((c) => places.run(c, req.biz.id, req.user.id, v.str(req.body.hash, { field: 'Preview', max: 64, required: true })))));
  r.post('/from-text/:runId/undo', requireBiz('owner'), h((req) => db.tx((c) => places.undo(c, req.biz.id, v.id(req.params.runId), req.user.id))));
  r.put('/:id', requireBiz('manager'), h(async (req) => { await db.tx((c) => places.update(c, req.biz.id, v.id(req.params.id), req.body)); return { ok: true }; }));
  r.delete('/:id', requireBiz('manager'), h(async (req) => { await db.tx((c) => places.remove(c, req.biz.id, v.id(req.params.id))); return { ok: true }; }));
  return r;
};
