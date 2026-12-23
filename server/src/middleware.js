'use strict';
const db = require('./db');
const { sha256 } = require('./lib/security');
const settings = require('./services/settings');
const { unauthorized, forbidden, tooMany, notFound } = require('./lib/errors');

const COOKIE = 'sh_session';
const ROLE_RANK = { viewer: 1, staff: 2, manager: 3, owner: 4 };

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) { try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch (e) { /* ignore */ } }
  });
  return out;
}

function tokenOf(req) {
  const auth = String(req.headers.authorization || '');
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return parseCookies(req.headers.cookie)[COOKIE] || '';
}

/** Loads req.user / req.session when a valid session cookie (or bearer token) is present. */
function loadSession() {
  return async (req, res, next) => {
    try {
      const token = tokenOf(req);
      if (!token || !/^[a-f0-9]{64}$/.test(token)) return next();
      // a session without "Keep me signed in" also ends after idleMinutes without use
      const idle = Math.max(5, Math.min(1440, Number(((await settings.get('auth')) || {}).idleMinutes) || 30));
      const row = await db.one(`SELECT s.id AS sid, s.last_seen_at, s.expires_at, s.method, s.remember, s.created_at AS s_created_at, u.*
        FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND (s.remember OR s.last_seen_at > now() - make_interval(mins => $2))`, [sha256(token), idle]);
      if (!row || row.status !== 'active') return next();
      req.session = { id: row.sid, method: row.method, createdAt: row.s_created_at, tokenHash: sha256(token) };
      const remember = row.remember;
      delete row.sid; delete row.pin_hash; delete row.remember; delete row.s_created_at;
      req.user = row;
      if (Date.now() - new Date(row.last_seen_at).getTime() > (remember ? 5 * 60e3 : 60e3)) {
        db.q('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [req.session.id]).catch(() => {});
      }
      next();
    } catch (e) { next(e); }
  };
}

const requireAuth = (req, res, next) => (req.user ? next() : next(unauthorized()));
const requireAdmin = (req, res, next) => (!req.user ? next(unauthorized()) : req.user.is_admin ? next() : next(forbidden('Only the site admin can do this.')));

/** Resolves the active business (header X-Business or the user's current one) and checks the role. */
function requireBiz(minRole = 'viewer') {
  return async (req, res, next) => {
    try {
      if (!req.user) throw unauthorized();
      let bizId = Number(req.headers['x-business'] || req.query.b || req.user.current_business_id || 0);
      let row = bizId ? await db.one(`SELECT b.*, m.role FROM businesses b JOIN memberships m ON m.business_id = b.id AND m.user_id = $2 WHERE b.id = $1`, [bizId, req.user.id]) : null;
      if (!row) {
        row = await db.one(`SELECT b.*, m.role FROM businesses b JOIN memberships m ON m.business_id = b.id AND m.user_id = $1 ORDER BY (m.role='owner') DESC, b.id LIMIT 1`, [req.user.id]);
        if (!row) throw notFound('You are not part of any business yet. Create one in Settings.');
        await db.q('UPDATE users SET current_business_id = $1 WHERE id = $2', [row.id, req.user.id]);
      }
      req.biz = row;
      req.role = row.role;
      if (ROLE_RANK[row.role] < ROLE_RANK[minRole]) throw forbidden();
      next();
    } catch (e) { next(e); }
  };
}

const can = (req, minRole) => ROLE_RANK[req.role] >= ROLE_RANK[minRole];

/** Very small in-memory rate limiter (single server process). */
const buckets = new Map();
function hit(key, limit, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset < now) { b = { count: 0, reset: now + windowMs }; buckets.set(key, b); }
  b.count++;
  if (buckets.size > 20000) for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
  return b.count <= limit;
}
function limit(req, key, max, windowMs, msg) { if (!hit(key, max, windowMs)) throw tooMany(msg); }
function resetLimits() { buckets.clear(); }

/** Blocks cross-site form posts: every state-changing /api call must carry X-SH: 1 (not settable cross-site without CORS). */
function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-sh'] === '1') return next();
  next(forbidden('Request blocked.'));
}

/** AI features: only for the site admin and the users the admin turned AI on for. */
const aiAllowed = (u) => !!u && (u.is_admin || u.ai_enabled);
const requireAi = (req, res, next) => (!req.user ? next(unauthorized()) : aiAllowed(req.user) ? next() : next(forbidden('AI features are not turned on for your account. Ask the admin to turn them on.')));
module.exports = { aiAllowed, requireAi, COOKIE, ROLE_RANK, loadSession, requireAuth, requireAdmin, requireBiz, can, limit, hit, resetLimits, csrfGuard, parseCookies, tokenOf };
