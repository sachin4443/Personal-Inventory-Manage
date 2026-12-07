/**
 * Invitations.js — invitation lifecycle and email OTP verification.
 *
 * - The owner invites an email address; a random invite token (only its HMAC is
 *   stored) is mailed as a link and expires after N days.
 * - The invitee proves control of the mailbox with a 6-digit OTP. When the OTP is
 *   requested through an invite link, the email is taken from the server-side
 *   invitation record, never from the browser.
 * - Responses to OTP requests are identical whether or not the email is known.
 */

function appUrl_() {
  try { return ScriptApp.getService().getUrl() || ''; } catch (e) { return ''; }
}

function escHtml_(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function maskEmail_(email) {
  var p = String(email).split('@');
  var name = p[0];
  var shown = name.length <= 2 ? name.charAt(0) : name.slice(0, 2);
  return shown + '***@' + p[1];
}

function sendMail_(to, subject, text, html) {
  MailApp.sendEmail({ to: to, subject: subject, body: text, htmlBody: html, name: getSettings_().appName });
}

/* ---------------- OTP ---------------- */

function otpKey_(email) { return 'OTP:' + hmacHex_('otp-key:' + email).slice(0, 48); }
function lockKey_(email) { return 'OTPLOCK:' + hmacHex_('otp-lock:' + email).slice(0, 48); }

/** Resolves the email for an OTP request: from the invite record if an invite token is given. */
function resolveOtpEmail_(args) {
  if (args && args.inviteToken) {
    var user = findUserByInviteToken_(args.inviteToken);
    if (!user) throw appError_('INVITE_INVALID', 'This invitation link is invalid or has been replaced.');
    if (user.status !== 'invited') throw appError_('INVITE_INVALID', 'This invitation has already been used or was withdrawn. Sign in with your email instead.');
    if (isPast_(user.inviteExpiresAt)) throw appError_('INVITE_INVALID', 'This invitation has expired. Ask the owner for a new one.');
    return user.email;
  }
  return normEmail_(args && args.email);
}

function findUserByInviteToken_(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{40,128}$/.test(token)) return null;
  var h = hmacHex_('invite:' + token);
  var users = dbAll_('Users');
  for (var i = 0; i < users.length; i++) if (users[i].inviteTokenHash && safeEqual_(users[i].inviteTokenHash, h)) return users[i];
  return null;
}

function isLoginEligible_(email) {
  if (isOwnerEmail_(email)) return true;
  var u = getUser_(email);
  if (!u) return false;
  if (u.status === 'active') return true;
  return u.status === 'invited' && !isPast_(u.inviteExpiresAt);
}

function requestOtp_(args) {
  var email = resolveOtpEmail_(args);
  var generic = { sent: true, maskedEmail: maskEmail_(email),
    message: 'If this email has access, a 6-digit code has been sent. It expires in ' + APP.OTP_TTL_MINUTES + ' minutes.' };
  var cache = CacheService.getScriptCache();

  if (cache.get(lockKey_(email))) {
    throw appError_('RATE_LIMITED', 'Too many attempts. Please wait ' + APP.OTP_LOCKOUT_MINUTES + ' minutes and try again.');
  }
  if (!rateHit_('otp-global', APP.OTP_GLOBAL_SENDS_PER_HOUR, 3600) || !rateHit_('otp-send:' + email, APP.OTP_MAX_SENDS_PER_HOUR, 3600)) {
    logAccess_({ email: email }, 'otp.request', email, 'denied', 'rate limited');
    throw appError_('RATE_LIMITED', 'Too many code requests. Please try again later.');
  }
  if (!isLoginEligible_(email)) {
    logAccess_({ email: email }, 'otp.request', email, 'denied', 'not eligible');
    return generic; // same response: do not reveal who has access
  }
  var code = randomOtp_();
  cache.put(otpKey_(email), JSON.stringify({ h: hmacHex_('otp:' + email + ':' + code), attempts: 0, exp: nowMs_() + APP.OTP_TTL_MINUTES * 60000 }),
    APP.OTP_TTL_MINUTES * 60);
  var appName = getSettings_().appName;
  sendMail_(email, appName + ' sign-in code: ' + code,
    'Your sign-in code is ' + code + '. It expires in ' + APP.OTP_TTL_MINUTES + ' minutes.\nIf you did not request this, ignore this email.',
    '<p>Your sign-in code for <b>' + escHtml_(appName) + '</b> is:</p><p style="font-size:28px;letter-spacing:6px;font-weight:bold">' +
    code + '</p><p>It expires in ' + APP.OTP_TTL_MINUTES + ' minutes. If you did not request this, ignore this email.</p>');
  logAccess_({ email: email }, 'otp.request', email, 'ok');
  return generic;
}

function verifyOtp_(args) {
  var email = resolveOtpEmail_(args);
  var code = String(args && args.code || '').replace(/\s/g, '');
  var cache = CacheService.getScriptCache();
  var invalid = appError_('OTP_INVALID', 'The code is incorrect or has expired.');
  if (cache.get(lockKey_(email))) throw appError_('RATE_LIMITED', 'Too many attempts. Please wait ' + APP.OTP_LOCKOUT_MINUTES + ' minutes.');
  if (!/^\d{6}$/.test(code)) throw invalid;
  var raw = cache.get(otpKey_(email));
  if (!raw) { logAccess_({ email: email }, 'otp.verify', email, 'denied', 'no active code'); throw invalid; }
  var rec = JSON.parse(raw);
  if (rec.exp <= nowMs_()) { cache.remove(otpKey_(email)); throw invalid; }
  if (!safeEqual_(rec.h, hmacHex_('otp:' + email + ':' + code))) {
    rec.attempts++;
    if (rec.attempts >= APP.OTP_MAX_ATTEMPTS) {
      cache.remove(otpKey_(email));
      cache.put(lockKey_(email), '1', APP.OTP_LOCKOUT_MINUTES * 60);
      logAccess_({ email: email }, 'otp.verify', email, 'denied', 'locked after max attempts');
    } else {
      cache.put(otpKey_(email), JSON.stringify(rec), Math.max(1, Math.floor((rec.exp - nowMs_()) / 1000)));
      logAccess_({ email: email }, 'otp.verify', email, 'denied', 'wrong code');
    }
    throw invalid;
  }
  cache.remove(otpKey_(email)); // single use
  return withLock_(function () { return completeLogin_(email, 'email-otp'); });
}

/** Public: tells the invite landing page whether the link is usable (masked email only). */
function inviteInfo_(args) {
  var user = findUserByInviteToken_(args && args.inviteToken);
  if (!user || user.status !== 'invited') return { valid: false, reason: 'This invitation link is invalid or already used.' };
  if (isPast_(user.inviteExpiresAt)) return { valid: false, reason: 'This invitation has expired. Ask the owner for a new one.' };
  return { valid: true, maskedEmail: maskEmail_(user.email), expiresAt: user.inviteExpiresAt };
}

/* ---------------- Owner: user management ---------------- */

function publicUser_(u) {
  var shares = dbAll_('Shares').filter(function (s) { return s.granteeEmail === u.email && !s.revoked && !isPast_(s.expiresAt); });
  return {
    email: u.email, name: u.name, status: u.status === 'invited' && isPast_(u.inviteExpiresAt) ? 'expired' : u.status,
    inviteExpiresAt: u.inviteExpiresAt, invitedAt: u.invitedAt, activatedAt: u.activatedAt,
    lastLoginAt: u.lastLoginAt, notes: u.notes, activeShares: shares.length
  };
}

function listUsers_(ctx) {
  return dbAll_('Users').filter(function (u) { return u.role !== 'owner'; }).map(publicUser_);
}

function issueInvite_(ctx, email, name, notes) {
  var days = Number(getSettings_().inviteExpiryDays) || APP.INVITE_EXPIRY_DAYS;
  var token = randomToken_();
  var patch = {
    status: 'invited', inviteTokenHash: hmacHex_('invite:' + token), inviteExpiresAt: addMinutesIso_(days * 1440),
    invitedAt: nowIso_(), invitedBy: ctx.email, updatedAt: nowIso_()
  };
  var existing = getUser_(email);
  if (existing) {
    if (name !== undefined && name !== '') patch.name = name;
    if (notes !== undefined && notes !== '') patch.notes = notes;
    patch.sessionEpoch = Number(existing.sessionEpoch || 0) + 1;
    dbUpdate_('Users', email, patch);
  } else {
    patch.email = email; patch.name = name || ''; patch.role = 'user'; patch.notes = notes || '';
    patch.sessionEpoch = 0; patch.activatedAt = ''; patch.lastLoginAt = '';
    dbInsert_('Users', patch);
  }
  var link = appUrl_() ? appUrl_() + '?invite=' + token : '';
  return { token: token, link: link, expiresAt: patch.inviteExpiresAt };
}

function sendInviteEmail_(email, link, expiresAt) {
  var s = getSettings_();
  sendMail_(email, 'You have been invited to ' + s.appName,
    'You have been invited to view items in ' + s.appName + '.\nOpen: ' + link + '\nThis invitation expires on ' + expiresAt + '.',
    '<p>You have been invited to view items in <b>' + escHtml_(s.appName) + '</b>.</p>' +
    '<p><a href="' + escHtml_(link) + '">Accept invitation</a></p>' +
    '<p>You will verify your email with a one-time code. This invitation expires on ' + escHtml_(expiresAt) + '.</p>');
}

function inviteUser_(ctx, args) {
  var email = normEmail_(args.email);
  if (isOwnerEmail_(email)) throw appError_('VALIDATION', 'That is the owner account.');
  var name = str_(args.name, 100, 'Name'), notes = str_(args.notes, 500, 'Notes');
  var res = withLock_(function () {
    var ex = getUser_(email);
    if (ex && ex.status === 'active') throw appError_('VALIDATION', 'This user is already active.');
    return issueInvite_(ctx, email, name, notes);
  });
  var emailed = false;
  if (args.sendEmail !== false && res.link) { sendInviteEmail_(email, res.link, res.expiresAt); emailed = true; }
  logAccess_(ctx, 'user.invite', email, 'ok', 'expires ' + res.expiresAt);
  return { email: email, link: res.link, expiresAt: res.expiresAt, emailed: emailed };
}

function resendInvite_(ctx, args) {
  var email = normEmail_(args.email);
  var res = withLock_(function () {
    var u = getUser_(email);
    if (!u) throw appError_('NOT_FOUND', 'User not found.');
    if (u.status === 'active') throw appError_('VALIDATION', 'User is already active.');
    return issueInvite_(ctx, email);
  });
  if (res.link) sendInviteEmail_(email, res.link, res.expiresAt);
  logAccess_(ctx, 'user.resendInvite', email, 'ok');
  return { email: email, link: res.link, expiresAt: res.expiresAt };
}

function setUserStatus_(ctx, args, status) {
  var email = normEmail_(args.email);
  withLock_(function () {
    var u = getUser_(email);
    if (!u || u.role === 'owner') throw appError_('NOT_FOUND', 'User not found.');
    if (status === 'active' && u.status !== 'deactivated') throw appError_('VALIDATION', 'Only deactivated users can be re-activated. Invite revoked users again.');
    var patch = { status: status, updatedAt: nowIso_() };
    if (status !== 'active') patch.inviteTokenHash = '';
    dbUpdate_('Users', email, patch);
    if (status !== 'active') revokeUserSessions_(email);
    if (status === 'revoked') {
      dbUpdateWhere_('Shares', function (s) { return s.granteeEmail === email && !s.revoked; },
        function () { return { revoked: true, revokedAt: nowIso_() }; });
    }
  });
  logAccess_(ctx, 'user.' + status, email, 'ok');
  return { email: email, status: status };
}

function deactivateUser_(ctx, args) { return setUserStatus_(ctx, args, 'deactivated'); }
function activateUser_(ctx, args) { return setUserStatus_(ctx, args, 'active'); }
function revokeUser_(ctx, args) { return setUserStatus_(ctx, args, 'revoked'); }

function updateUser_(ctx, args) {
  var email = normEmail_(args.email);
  withLock_(function () {
    if (!getUser_(email)) throw appError_('NOT_FOUND', 'User not found.');
    dbUpdate_('Users', email, { name: str_(args.name, 100, 'Name'), notes: str_(args.notes, 500, 'Notes'), updatedAt: nowIso_() });
  });
  logAccess_(ctx, 'user.update', email, 'ok');
  return { ok: true };
}
