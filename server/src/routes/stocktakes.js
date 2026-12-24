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
  // report of a stock-take: CSV or PDF (owner / manager / catalog editor can export; scanners only scan)
  r.get('/:id/report.:fmt(csv|pdf)', requireBiz('staff'), h(async (req, res) => {
    const { st: d, rows } = await st.reportRows(db, req.biz.id, v.id(req.params.id));
    const head = ['Product ID', 'Name', 'Recorded place', 'Expected', 'Found', 'Result', 'Decision'];
    const keys = ['code', 'name', 'place', 'expected', 'found', 'result', 'decision'];
    const title = `Stock-take #${d.number} – ${d.place_path || 'Everything'}`;
    if (req.params.fmt === 'csv') return require('../lib/csv').send(res, `stocktake-${d.number}.csv`, head, rows.map((r0) => keys.map((k) => r0[k])));
    const pdf = require('../services/pdf'); const settings = require('../services/settings');
    const s = await settings.all();
    const t = d.totals;
    const buf = await pdf.reportPdf({ biz: req.biz, brand: s.branding.appName, logoPath: await require('../services/branding').brandPath('icon-192.png'), primary: s.theme.primary,
      title, subtitle: `Started ${pdf.dateFmt(new Date(d.started_at).toISOString())} by ${d.started_by_name || ''} · ${d.status}`,
      summary: [{ label: 'Expected', value: String(t.expected) }, { label: 'Found', value: String(t.found) }, { label: 'Extra', value: String(t.extra) }, { label: 'Lines to decide', value: String(d.lines.filter((l) => !l.resolution).length) }],
      columns: [{ label: 'Product ID', key: 'code', width: 0.13 }, { label: 'Name', key: 'name', width: 0.25 }, { label: 'Recorded place', key: 'place', width: 0.16 },
        { label: 'Exp.', key: 'expected', width: 0.06, align: 'right' }, { label: 'Found', key: 'found', width: 0.07, align: 'right' }, { label: 'Result', key: 'result', width: 0.14 }, { label: 'Decision', key: 'decision', width: 0.19 }],
      rows });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="stocktake-${d.number}.pdf"`);
    res.end(buf);
  }));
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
