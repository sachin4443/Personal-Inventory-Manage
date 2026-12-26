'use strict';
const db = require('./db');
const { sha256 } = require('./lib/security');
const settings = require('./services/settings');
const { AppError, unauthorized, forbidden, tooMany, notFound } = require('./lib/errors');

const COOKIE = 'sh_session';
const roles = require('./lib/roles');
const ROLE_RANK = roles.RANK;
const ROLE_REFUSED = 'Your role in this business does not allow this. Ask the owner.';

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

const MFA_OPEN = /^\/api\/auth\/(me|logout|mfa\/[a-z/]+)$/;

/** Loads req.user / req.session when a valid session cookie (or bearer token) is present. */
function loadSession() {
  return async (req, res, next) => {
    try {
      const token = tokenOf(req);
      if (!token || !/^[a-f0-9]{64}$/.test(token)) return next();
      // a session without "Keep me signed in" also ends after idleMinutes without use
      const idle = Math.max(5, Math.min(1440, Number(((await settings.get('auth')) || {}).idleMinutes) || 30));
      const row = await db.one(`SELECT s.id AS sid, s.last_seen_at, s.expires_at, s.method, s.remember, s.created_at AS s_created_at, s.stepped_up_at AS s_stepped_up_at, s.mfa_pending AS s_mfa_pending, u.*
        FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND (s.remember OR s.last_seen_at > now() - make_interval(mins => $2))`, [sha256(token), idle]);
      if (!row || row.status !== 'active') return next();
      // an admin / seller session still waiting for its second step reaches only "who am I", sign-out and the second step
      if (row.s_mfa_pending && !MFA_OPEN.test(String(req.originalUrl || '').split('?')[0])) return next();
      req.session = { id: row.sid, method: row.method, createdAt: row.s_created_at, steppedUpAt: row.s_stepped_up_at, tokenHash: sha256(token), mfaPending: !!row.s_mfa_pending };
      const remember = row.remember;
      delete row.sid; delete row.pin_hash; delete row.remember; delete row.s_created_at; delete row.s_stepped_up_at; delete row.s_mfa_pending;
      req.user = row;
      const act = db.actor.get(); if (act) { act.userId = row.id; act.source = 'staff'; }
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
      if (!roles.allowed(row.role, minRole, roles.areaOf(String(req.originalUrl || '').split('?')[0]))) throw forbidden(ROLE_REFUSED);
      // a role that cannot see cost prices cannot change them either (an empty field must not wipe the real cost)
      if (!roles.seesCost(row.role) && req.body && typeof req.body === 'object') {
        for (const k of ['costPrice', 'cost_price', 'acquiredFrom', 'consignorPartyId', 'consignTerms']) delete req.body[k];
        if (req.body.set && typeof req.body.set === 'object') delete req.body.set.costPrice;
      }
      next();
    } catch (e) { next(e); }
  };
}

/**
 * Sensitive actions (roles, restore, AI keys, deleting products, withdrawing invoices) need a fresh check that it is
 * really the user: a sign-in, fingerprint, passkey or email code within the last few minutes (Admin → Sign-in rules).
 */
async function stepUpFresh(req) {
  if (!req.session) return false;
  const mins = Math.max(1, Math.min(120, Number(((await settings.get('auth')) || {}).stepUpMinutes) || 10));
  const t = Math.max(new Date(req.session.createdAt || 0).getTime(), new Date(req.session.steppedUpAt || 0).getTime());
  return Date.now() - t < mins * 60e3;
}
function requireStepUp(req, res, next) {
  stepUpFresh(req).then((ok) => {
    if (ok) return next();
    next(new AppError(403, 'STEP_UP', 'Please confirm it is you (fingerprint, passkey or email code) to do this.'));
  }, next);
}
const can = (req, minRole) => roles.allowed(req.role, minRole, roles.areaOf(String(req.originalUrl || '').split('?')[0]));
const seesCost = (req) => roles.seesCost(req.role);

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
function resetLimits(prefix) { if (!prefix) { buckets.clear(); return; } for (const k of [...buckets.keys()]) if (String(k).startsWith(prefix)) buckets.delete(k); } // tests: all, or one kind

/** Blocks cross-site form posts: every state-changing /api call must carry X-SH: 1 (not settable cross-site without CORS). */
function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-sh'] === '1') return next();
  next(forbidden('Request blocked.'));
}

/** AI features: only for the site admin and the users the admin turned AI on for. */
const aiAllowed = (u) => !!u && (u.is_admin || u.ai_enabled);
const requireAi = (req, res, next) => (!req.user ? next(unauthorized()) : aiAllowed(req.user) ? next() : next(forbidden('AI features are not turned on for your account. Ask the admin to turn them on.')));
module.exports = { requireStepUp, stepUpFresh, seesCost, aiAllowed, requireAi, COOKIE, ROLE_RANK, loadSession, requireAuth, requireAdmin, requireBiz, can, limit, hit, resetLimits, csrfGuard, parseCookies, tokenOf };
