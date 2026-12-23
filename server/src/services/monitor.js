'use strict';
/* Speed watch: how long each kind of request and database query takes, kept in memory (last ~300 of each),
   slow ones written to the server log, and an email to the site admins when the site gets slow, runs out of
   memory or disk, or returns many errors. Admin → System shows it. Nothing private is recorded:
   no query values, no request bodies, no user data – only the route and the time. */
const fs = require('fs');
const os = require('os');

const SLOW_REQ = 2000; const SLOW_SQL = 500;
const routes = new Map(); // "GET /api/items/:id" → { n, err, ms: [], max }
const slowSql = []; let sqlN = 0; let sqlSlowN = 0;
const started = Date.now();

const routeOf = (req) => {
  const p = (req.baseUrl || '') + (req.route && req.route.path ? req.route.path : '');
  const raw = p && p !== '/' ? p : String(req.originalUrl || '').split('?')[0].split('/').slice(0, 4).join('/');
  return `${req.method} ${raw.replace(/\/\d+(?=\/|$)/g, '/:id').replace(/\/[0-9a-f]{8,}(?=\/|$)/g, '/:key')}`;
};

function middleware(req, res, next) {
  const t = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    const url = String(req.originalUrl || '').split('?')[0];
    if (!url.startsWith('/api/') && !url.startsWith('/shop/') && url !== '/') return; // static files: not interesting
    const k = routeOf(req);
    let r = routes.get(k);
    if (!r) { if (routes.size > 400) return; r = { n: 0, err: 0, ms: [], max: 0, slow: 0 }; routes.set(k, r); }
    r.n++; if (res.statusCode >= 500) r.err++;
    r.ms.push(ms); if (r.ms.length > 300) r.ms.shift();
    if (ms > r.max) r.max = ms;
    if (ms > SLOW_REQ) { r.slow++; console.warn(`[slow] ${k} took ${Math.round(ms)} ms (status ${res.statusCode})`); }
  });
  next();
}

/** Called by db.js for every query. Only the first words of the SQL are kept, never the values. */
function sql(text, ms) {
  sqlN++;
  if (ms < SLOW_SQL) return;
  sqlSlowN++;
  const s = String(text).replace(/\s+/g, ' ').trim().slice(0, 140);
  slowSql.unshift({ ms: Math.round(ms), sql: s, at: new Date().toISOString() }); if (slowSql.length > 30) slowSql.pop();
  console.warn(`[slow-db] ${Math.round(ms)} ms: ${s}`);
}

const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

function disk(dir) {
  try { const s = fs.statfsSync(dir); return { freeMb: Math.round((s.bavail * s.bsize) / 1048576), totalMb: Math.round((s.blocks * s.bsize) / 1048576) }; } catch (e) { return null; }
}

function report(cfg, pool) {
  const list = [...routes.entries()].map(([route, r]) => ({ route, count: r.n, errors: r.err, slow: r.slow, p50: Math.round(pct(r.ms, 0.5)), p95: Math.round(pct(r.ms, 0.95)), max: Math.round(r.max) }));
  list.sort((a, b) => b.p95 - a.p95);
  const all = [...routes.values()];
  const n = all.reduce((s, r) => s + r.n, 0); const err = all.reduce((s, r) => s + r.err, 0);
  const mem = process.memoryUsage();
  return {
    since: new Date(started).toISOString(), requests: n, errors: err,
    routes: list.slice(0, 25), slowQueries: slowSql.slice(0, 15), queries: sqlN, slowQueryCount: sqlSlowN,
    memoryMb: Math.round(mem.rss / 1048576), heapMb: Math.round(mem.heapUsed / 1048576),
    load: os.loadavg().map((x) => Math.round(x * 100) / 100), cpus: os.cpus().length,
    systemFreeMemMb: Math.round(os.freemem() / 1048576), systemMemMb: Math.round(os.totalmem() / 1048576),
    disk: cfg ? disk(cfg.dataDir) : null,
    db: pool ? { open: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount } : null,
    thresholds: { slowRequestMs: SLOW_REQ, slowQueryMs: SLOW_SQL }
  };
}

/* ---- warnings by email (at most one of each kind every 6 hours) ---- */
let timer = null; const sent = new Map(); let lastSeen = { n: 0, err: 0 };
async function check(cfg) {
  const db = require('../db');
  const r = report(cfg, db.pool);
  const problems = [];
  const recent = [...routes.values()].flatMap((x) => x.ms.slice(-50));
  const p95 = pct(recent, 0.95);
  if (recent.length >= 50 && p95 > SLOW_REQ) problems.push(['slow', `Pages and data are slow: 95% of requests take up to ${Math.round(p95)} ms (should be under ${SLOW_REQ} ms).`]);
  const dn = r.requests - lastSeen.n; const de = r.errors - lastSeen.err; lastSeen = { n: r.requests, err: r.errors };
  if (dn >= 40 && de / dn > 0.05) problems.push(['errors', `${de} of the last ${dn} requests failed with a server error.`]);
  if (r.disk && r.disk.totalMb && r.disk.freeMb / r.disk.totalMb < 0.1) problems.push(['disk', `The disk with the data folder is almost full: ${r.disk.freeMb} MB free of ${r.disk.totalMb} MB.`]);
  if (r.memoryMb > 1500) problems.push(['memory', `The app uses ${r.memoryMb} MB of memory.`]);
  if (r.db && r.db.waiting > 5) problems.push(['db', `${r.db.waiting} requests are waiting for a database connection.`]);
  const fresh = problems.filter(([k]) => Date.now() - (sent.get(k) || 0) > 6 * 3600e3);
  if (!fresh.length) return;
  for (const [k] of fresh) sent.set(k, Date.now());
  for (const [, t] of fresh) console.warn('[monitor] ' + t);
  try {
    const mailer = require('./mailer');
    if (!(await mailer.isConfigured())) return;
    const admins = await db.many("SELECT email FROM users WHERE is_admin AND status = 'active'");
    const html = mailer.layout ? await mailer.layout('Website warning', `<p>${fresh.map(([, t]) => mailer.esc(t)).join('</p><p>')}</p><p>Admin → System shows the details.</p>`) : fresh.map(([, t]) => t).join('\n');
    for (const a of admins) await mailer.send({ to: a.email, subject: 'Website warning: ' + fresh.map(([k]) => k).join(', '), html }).catch(() => {});
  } catch (e) { /* never break the app because of a warning */ }
}
function start(cfg) { if (!timer) { timer = setInterval(() => check(cfg).catch(() => {}), 5 * 60e3); timer.unref(); } }
function stop() { if (timer) clearInterval(timer); timer = null; }
function reset() { routes.clear(); slowSql.length = 0; sqlN = 0; sqlSlowN = 0; }

module.exports = { middleware, sql, report, start, stop, check, reset };
