'use strict';
/** Wraps an async handler: its return value is sent as { ok: true, data }. */
const h = (fn) => (req, res, next) => {
  Promise.resolve()
    .then(() => fn(req, res))
    .then((data) => { if (!res.headersSent) res.json({ ok: true, data: data === undefined ? null : data }); })
    .catch(next);
};
module.exports = { h };
