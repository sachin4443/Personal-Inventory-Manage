/**
 * Auth.js — owner authentication, server-side sessions and Google identity verification.
 *
 * The web app executes as the owner ("Execute as: Me"), so Session.getActiveUser()
 * is empty for most visitors and must never be the only check. Identity is
 * established by one of three server-verified proofs:
 *   1. Email OTP     — a 6-digit code mailed to the address (proves mailbox control).
 *   2. Google account — Session.getActiveUser() when Google itself supplies it
 *                       (the owner, or same-Workspace-domain users).
 *   3. Google ID token — Google Identity Services sign-in, verified server-side
 *                       against Google's tokeninfo endpoint and the owner's client ID.
 * Each proof yields a random session token. Only its HMAC is stored. Every protected
 * call re-validates the session AND re-reads the user's current status, so
 * deactivation/revocation takes effect immediately.
 */

function ownerEmail_() {
  var e = prop_(PROP.OWNER);
  if (!e) throw appError_('NOT_SETUP', 'Owner not configured. Run setupApp().');
  return e.toLowerCase();
}

function isOwnerEmail_(email) { return !!email && String(email).toLowerCase() === ownerEmail_(); }

function getUser_(email) { return email ? dbGet_('Users', String(email).toLowerCase()) : null; }

/** Editor-only guard: Google-supplied identity of the person running the code must be the owner. */
function assertEditorOwner_() {
  var active = '';
  try { active = String(Session.getActiveUser().getEmail() || '').toLowerCase(); } catch (e) { active = ''; }
  var effective = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  var owner = prop_(PROP.OWNER);
  var expected = owner ? owner.toLowerCase() : effective;
  if (!active || active !== expected) {
    throw deny_('This function can only be run by the owner from the Apps Script editor.');
  }
  return active;
}

function globalEpoch_() { return Number(prop_(PROP.GLOBAL_EPOCH) || 0); }

/* ---------------- Sessions ---------------- */

function sessionHash_(token) { return hmacHex_('session:' + token); }

/** Creates a session. Caller must hold the lock. */
function createSession_(email, role, method) {
  var token = randomToken_();
  var hash = sessionHash_(token);
  var hours = role === 'owner' ? APP.OWNER_SESSION_HOURS : APP.USER_SESSION_HOURS;
  var user = role === 'owner' ? null : getUser_(email);
  var rec = {
    tokenHash: hash, email: email, role: role, method: method,
    createdAt: nowIso_(), expiresAt: addMinutesIso_(hours * 60),
    epoch: user ? Number(user.sessionEpoch || 0) : 0, globalEpoch: globalEpoch_(),
    revoked: false, revokedAt: ''
  };
  dbInsert_('Sessions', rec);
  cacheSession_(rec, nowMs_());
  return { token: token, expiresAt: rec.expiresAt };
}

function cacheSession_(rec, lastSeenMs) {
  var data = {
    email: rec.email, role: rec.role, method: rec.method, exp: rec.expiresAt,
    epoch: Number(rec.epoch || 0), gepoch: Number(rec.globalEpoch || 0), last: lastSeenMs
  };
  CacheService.getScriptCache().put('S:' + rec.tokenHash, JSON.stringify(data), 21600);
}

/** Validates a session token and returns the verified caller context, or throws UNAUTHENTICATED. */
function validateSession_(token) {
  var unauth = appError_('UNAUTHENTICATED', 'Your session has expired. Please sign in again.');
  if (typeof token !== 'string' || token.length < 40 || token.length > 128 || !/^[a-f0-9]+$/.test(token)) throw unauth;
  var hash = sessionHash_(token);
  var cache = CacheService.getScriptCache();
  var raw = cache.get('S:' + hash);
  var rec;
  if (raw) {
    rec = JSON.parse(raw);
  } else {
    var row = dbGet_('Sessions', hash);
    if (!row || row.revoked) throw unauth;
    rec = { email: row.email, role: row.role, method: row.method, exp: row.expiresAt,
      epoch: Number(row.epoch || 0), gepoch: Number(row.globalEpoch || 0), last: nowMs_() };
  }
  if (isPast_(rec.exp)) throw unauth;
  if (nowMs_() - Number(rec.last || 0) > APP.SESSION_IDLE_MINUTES * 60000) {
    cache.remove('S:' + hash);
    throw unauth;
  }
  if (rec.gepoch !== globalEpoch_()) throw unauth;

  var ctx = { email: rec.email, role: rec.role, method: rec.method, sessionHash: hash, name: '' };
  if (rec.role === 'owner') {
    if (!isOwnerEmail_(rec.email)) throw unauth;
    ctx.name = 'Owner';
  } else {
    // Fresh read of the user record on every call → immediate deactivation / revocation.
    var user = getUser_(rec.email);
    if (!user || user.status !== 'active' || Number(user.sessionEpoch || 0) !== rec.epoch) {
      cache.remove('S:' + hash);
      throw unauth;
    }
    ctx.role = 'user';
    ctx.name = user.name || '';
  }
  rec.last = nowMs_();
  cache.put('S:' + hash, JSON.stringify(rec), 21600);
  return ctx;
}

/** Revokes every session of a user immediately. Caller must hold the lock. */
function revokeUserSessions_(email) {
  var user = getUser_(email);
  if (user) dbUpdate_('Users', user.email, { sessionEpoch: Number(user.sessionEpoch || 0) + 1, updatedAt: nowIso_() });
  var cache = CacheService.getScriptCache();
  dbUpdateWhere_('Sessions', function (s) { return s.email === email && !s.revoked; }, function (s) {
    cache.remove('S:' + s.tokenHash);
    return { revoked: true, revokedAt: nowIso_() };
  });
}

/** Invalidates ALL sessions (owner included) — used after restores or on demand. */
function bumpGlobalEpoch_() {
  PropertiesService.getScriptProperties().setProperty(PROP.GLOBAL_EPOCH, String(globalEpoch_() + 1));
}

/** Removes expired/revoked session rows (daily housekeeping). */
function purgeSessions_() {
  var keep = dbAll_('Sessions').filter(function (s) { return !s.revoked && !isPast_(s.expiresAt); });
  dbReplaceAll_('Sessions', keep);
}

/**
 * Completes a login for an identity that has ALREADY been verified server-side.
 * Activates a pending invitation if it is still valid. Caller must hold the lock.
 */
function completeLogin_(email, method) {
  email = normEmail_(email);
  if (isOwnerEmail_(email)) {
    var s = createSession_(email, 'owner', method);
    logAccess_({ email: email, role: 'owner' }, 'login', method, 'ok');
    return { token: s.token, expiresAt: s.expiresAt, user: { email: email, role: 'owner', name: 'Owner' } };
  }
  var user = getUser_(email);
  var fail = appError_('LOGIN_FAILED', 'Sign-in failed. Your access may have expired or been revoked — contact the owner.');
  if (!user) { logAccess_({ email: email }, 'login', method, 'denied', 'not invited'); throw fail; }
  if (user.status === 'invited') {
    if (isPast_(user.inviteExpiresAt)) {
      logAccess_({ email: email }, 'login', method, 'denied', 'invitation expired');
      throw appError_('LOGIN_FAILED', 'Your invitation has expired. Ask the owner to send a new one.');
    }
    user = dbUpdate_('Users', email, { status: 'active', activatedAt: nowIso_(), inviteTokenHash: '', updatedAt: nowIso_() });
    logAccess_({ email: email, role: 'user' }, 'invite.accept', email, 'ok');
  }
  if (user.status !== 'active') { logAccess_({ email: email }, 'login', method, 'denied', 'status ' + user.status); throw fail; }
  dbUpdate_('Users', email, { lastLoginAt: nowIso_() });
  var sess = createSession_(email, 'user', method);
  logAccess_({ email: email, role: 'user' }, 'login', method, 'ok');
  return { token: sess.token, expiresAt: sess.expiresAt, user: { email: email, role: 'user', name: user.name || '' } };
}

/* ---------------- Public auth handlers ---------------- */

function authConfig_() {
  var s = getSettings_();
  return { appName: s.appName, googleClientId: s.googleClientId || '', currency: s.currency };
}

/**
 * "Continue with Google account": trusts ONLY Session.getActiveUser(), which Google
 * fills in for the owner and for users in the owner's Workspace domain. Nothing
 * sent by the browser is used.
 */
function loginWithGoogleAccount_() {
  var email = '';
  try { email = String(Session.getActiveUser().getEmail() || '').toLowerCase(); } catch (e) { email = ''; }
  if (!email) {
    throw appError_('LOGIN_FAILED', 'Google did not share your account with this app. Please use the email code instead.');
  }
  return withLock_(function () { return completeLogin_(email, 'google-account'); });
}

/** Google Identity Services ID token, verified server-side (signature/expiry by Google, audience by us). */
function loginWithGoogleIdToken_(args) {
  var clientId = getSettings_().googleClientId;
  if (!clientId) throw appError_('LOGIN_FAILED', 'Google Sign-In is not configured.');
  var idToken = str_(args && args.credential, 4096, 'credential');
  if (!idToken) throw appError_('VALIDATION', 'Missing credential.');
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw appError_('LOGIN_FAILED', 'Google could not verify this sign-in.');
  var info = JSON.parse(res.getContentText());
  var issOk = info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com';
  var verified = info.email_verified === true || info.email_verified === 'true';
  if (!issOk || info.aud !== clientId || !verified || Number(info.exp) * 1000 <= nowMs_() || !info.email) {
    logAccess_({ email: info.email || '' }, 'login', 'google-id-token', 'denied', 'token checks failed');
    throw appError_('LOGIN_FAILED', 'Google could not verify this sign-in.');
  }
  return withLock_(function () { return completeLogin_(String(info.email).toLowerCase(), 'google-id-token'); });
}

function logout_(ctx) {
  withLock_(function () {
    CacheService.getScriptCache().remove('S:' + ctx.sessionHash);
    var row = dbGet_('Sessions', ctx.sessionHash);
    if (row) dbUpdate_('Sessions', ctx.sessionHash, { revoked: true, revokedAt: nowIso_() });
  });
  logAccess_(ctx, 'logout', '', 'ok');
  return { ok: true };
}

function me_(ctx) {
  return { email: ctx.email, role: ctx.role, name: ctx.name, settings: authConfig_(), lists: ctx.role === 'owner' ? getLists_() : null };
}

/** Owner: sign out every session everywhere (including this one). */
function logoutEverywhere_(ctx) {
  bumpGlobalEpoch_();
  logAccess_(ctx, 'sessions.revokeAll', '', 'ok');
  return { ok: true };
}
