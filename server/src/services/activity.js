'use strict';
const db = require('../db');
async function log(req, action, target = '', detail = '', businessId) {
  try {
    await db.q('INSERT INTO activity_log(business_id, user_id, action, target, detail, ip) VALUES ($1,$2,$3,$4,$5,$6)', [
      businessId !== undefined ? businessId : (req && req.biz ? req.biz.id : null),
      req && req.user ? req.user.id : null, action, String(target).slice(0, 300), String(detail).slice(0, 1000), req ? String(req.ip || '').slice(0, 64) : ''
    ]);
  } catch (e) { console.error('[activity] failed', e.message); }
}
module.exports = { log };
