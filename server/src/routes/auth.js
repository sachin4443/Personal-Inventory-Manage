'use strict';
const express = require('express');
const fs = require('fs');
const path = require('path');
const wa = require('@simplewebauthn/server');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { sha256, randomToken, randomCode, safeEqual, hashPin, verifyPin } = require('../lib/security');
const { bad, unauthorized, forbidden, notFound, tooMany, conflict } = require('../lib/errors');
const { COOKIE, requireAuth, limit, parseCookies } = require('../middleware');
const settings = require('../services/settings');
const mailer = require('../services/mailer');
const activity = require('../services/activity');
const biz = require('../services/business');
const partners = require('../services/partners');
const guard = require('../services/authguard');
const gauth = require('../services/googleauth');
const { decrypt } = require('../lib/security');

module.exports = function authRoutes(cfg) {
  const r = express.Router();
  const rp = () => { const u = new URL(cfg.publicUrl); return { rpID: u.hostname, origin: u.origin }; };
  const otpHash = (email, code) => sha256(`${email}:${code}:${cfg.secretKey}`);

  /** days = 0: a session cookie, which the browser drops when it is closed. */
  function setCookie(res, token, days) {
    const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
    if (days) parts.push(`Max-Age=${days * 86400}`);
    if (cfg.cookieSecure) parts.push('Secure');
    res.append('Set-Cookie', parts.join('; '));
  }
  function clearCookie(res) {
    res.append('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cfg.cookieSecure ? '; Secure' : ''}`);
  }

  /* Trusted device: after a strong sign-in (passkey, fingerprint, email code – for admins and sellers only once the
     second step is done) this browser / phone gets a long-lived HttpOnly cookie, sent only to /api/auth. A PIN then
     unlocks the account again on this device only; it is never a sign-in on a new device. */
  const TD = 'sh_td';
  async function trustedRow(req) {
    const t = parseCookies(req.headers.cookie)[TD] || '';
    if (!/^[a-f0-9]{64}$/.test(t)) return null;
    return db.one('SELECT * FROM trusted_devices WHERE token_hash = $1', [sha256(t)]);
  }
  async function trustDevice(req, res, user) {
    const cur = await trustedRow(req);
    if (cur && Number(cur.user_id) === Number(user.id)) { await db.q('UPDATE trusted_devices SET last_used_at = now() WHERE id = $1', [cur.id]); return; }
    const token = randomToken(32);
    await db.q('INSERT INTO trusted_devices(user_id, token_hash, name) VALUES ($1,$2,$3)', [user.id, sha256(token), guessDevice(req)]);
    res.append('Set-Cookie', `${TD}=${token}; Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=${365 * 86400}${cfg.cookieSecure ? '; Secure' : ''}`);
  }

  /** Admins and sellers: an email code alone is one factor; with a passkey, fingerprint or PIN set up the second step follows. */
  async function secondFactors(userId) {
    const r = await db.one(`SELECT u.pin_hash IS NOT NULL AS pin, EXISTS (SELECT 1 FROM auth_devices d WHERE d.user_id = u.id AND d.kind = 'webauthn') AS passkey,
      EXISTS (SELECT 1 FROM auth_devices d WHERE d.user_id = u.id AND d.kind = 'android') AS fingerprint,
      EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id) OR u.is_admin AS staff FROM users u WHERE u.id = $1`, [userId]);
    return r || {};
  }

  /** A new session token for the same session (after the second step or a step-up): an old, possibly seen token stops working. */
  async function rotate(req, res) {
    const row = await db.one('SELECT remember, expires_at FROM sessions WHERE id = $1', [req.session.id]);
    if (!row) return;
    const token = randomToken(32);
    await db.q('UPDATE sessions SET token_hash = $2 WHERE id = $1', [req.session.id, sha256(token)]);
    const days = Math.max(1, Math.round((new Date(row.expires_at).getTime() - Date.now()) / 86400e3));
    setCookie(res, token, row.remember ? days : 0);
  }

  /** After a PIN, passkey or fingerprint change: every other session of the account is signed out. */
  async function endOtherSessions(req, res, why) {
    const n = (await db.q('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [req.user.id, req.session ? req.session.id : 0])).rowCount;
    if (req.session) await rotate(req, res);
    if (n) await activity.log(req, 'auth.sessions.ended', why, `${n} other session(s) signed out`, null);
  }

  async function startSession(req, res, user, method) {
    const a = await settings.get('auth');
    // an admin or seller who used only an email code and has a second factor set up must pass it before the business opens
    const f = await secondFactors(user.id);
    const mfaPending = (method === 'otp' || method === 'google') && a.adminMfa !== false && !!f.staff && !!(f.pin || f.passkey || f.fingerprint);
    const days = Math.max(1, Math.min(365, Number(a.sessionDays) || 60));
    // "Keep me signed in" (ticked on the sign-in screen): a lasting cookie; otherwise it ends with the browser / app
    const remember = req.headers['x-remember'] === '1' || (req.body && req.body.remember === true);
    const token = randomToken(32);
    const srow = await db.one(`INSERT INTO sessions(user_id, token_hash, method, device_name, ip, user_agent, expires_at, remember, mfa_pending)
      VALUES ($1,$2,$3,$4,$5,$6, now() + ($7 || ' days')::interval, $8, $9) RETURNING id`, [
      user.id, sha256(token), method, v.str(req.body && req.body.deviceName, { max: 80 }) || guessDevice(req),
      String(req.ip || '').slice(0, 64), String(req.headers['user-agent'] || '').slice(0, 300), String(remember ? days : 1), remember, mfaPending]);
    await db.q('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
    setCookie(res, token, remember ? days : 0);
    if (!mfaPending) await trustDevice(req, res, user);
    await activity.log({ ...req, user }, 'auth.login', method, mfaPending ? 'second step pending' : '', null);
    return me(user.id, { id: srow.id, mfaPending });
  }

  function guessDevice(req) {
    const ua = String(req.headers['user-agent'] || '');
    if (/SeetaramApp|; wv\)/.test(ua)) return 'Android app';
    if (/Android/.test(ua)) return 'Android browser';
    if (/iPhone|iPad/.test(ua)) return 'iPhone / iPad';
    if (/Windows/.test(ua)) return 'Windows PC';
    if (/Mac OS X/.test(ua)) return 'Mac';
    return 'Browser';
  }

  async function me(userId, sess) {
    // four independent look-ups at the same time (they were one after the other)
    const [u, businesses, devices, partner] = await Promise.all([
      db.one('SELECT id, email, username, avatar_version, name, phone, address, is_admin, (is_admin OR ai_enabled) AS ai, account_type, theme_mode, email_reminders, current_business_id, pin_hash IS NOT NULL AS has_pin, (pin_hash IS NOT NULL AND pin_len < 6) AS pin_upgrade, created_at FROM users WHERE id = $1', [userId]),
      biz.membershipsOf(userId),
      db.many('SELECT id, kind, name, created_at, last_used_at FROM auth_devices WHERE user_id = $1 ORDER BY id', [userId]),
      partners.mine(userId)
    ]);
    const current = businesses.find((b) => b.id === u.current_business_id) || businesses[0] || null;
    u.avatar_url = u.avatar_version ? `/api/auth/avatar/${u.id}?v=${u.avatar_version}` : null;
    // second step for admins and sellers: pending (signed in with an email code only) or setup (no passkey, fingerprint or PIN yet)
    const a = await settings.get('auth');
    const staff = !!(u.is_admin || businesses.length);
    const has = { passkey: devices.some((d) => d.kind === 'webauthn'), fingerprint: devices.some((d) => d.kind === 'android'), pin: !!u.has_pin };
    const mfa = { required: a.adminMfa !== false && staff, pending: !!(sess && sess.mfaPending), setup: a.adminMfa !== false && staff && !has.passkey && !has.fingerprint && !has.pin, ...has };
    return { user: u, businesses, business: current, role: current ? current.role : null, devices, partner, mfa };
  }

  function checkPin(pin) {
    if (!/^\d{6}$/.test(pin)) throw bad('The PIN must be 6 digits.');
    if (/^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) throw bad('This PIN is too easy to guess. Choose another.');
    return pin;
  }

  async function findUser(email) { return db.one('SELECT * FROM users WHERE email = $1', [email]); }

  /** Sign-in with the email or the username: returns the email (a username is looked up). An unknown username gives a
      stand-in key ("u:<name>") so the code steps behave exactly as for a real account: the answer never tells a
      stranger whether a username or email has an account. */
  async function loginEmail(raw) {
    const x = String(raw || '').trim();
    if (x.includes('@')) return v.email(x);
    if (!/^[A-Za-z0-9._]{3,30}$/.test(x)) throw bad('Enter your email or username.');
    const u = await db.one('SELECT email FROM users WHERE lower(username) = lower($1)', [x]);
    return u ? u.email : 'u:' + x.toLowerCase();
  }
  const maskEmail = (e) => { const [l, d] = e.split('@'); return (l.length > 2 ? l[0] + '*'.repeat(Math.min(6, l.length - 2)) + l.slice(-1) : l[0] + '*') + '@' + d; };

  /* ---------------- Email OTP: register + sign in ---------------- */

  /** Codes last 5 minutes by default (Admin → Sign-in rules, 3–10). */
  const otpMinutes = (a) => Math.max(3, Math.min(10, Number(a.otpMinutes) || 5));
  /** One code a minute, at most 10 a day for one email and purpose (on top of the 15-minute limits). */
  async function otpCaps(email, purpose) {
    const r = await db.one(`SELECT max(created_at) AS last, count(*) FILTER (WHERE created_at > now() - interval '24 hours')::int AS day
      FROM otp_codes WHERE email = $1 AND purpose = $2`, [email, purpose]);
    if (r && r.last && Date.now() - new Date(r.last).getTime() < 60e3) throw tooMany('Please wait 60 seconds before asking for a new code.');
    if (r && r.day >= 10) throw tooMany('Too many codes were sent to this email today. Please try again tomorrow.');
  }
  /** Shared check of a code: single use, 5 wrong tries end it, expired codes refused. */
  async function useCode(req, otp, email, code, kind) {
    if (!otp || new Date(otp.expires_at) < new Date()) throw bad('The code has expired. Please ask for a new one.');
    if (otp.attempts >= 5) { await db.q('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [otp.id]); throw tooMany('Too many wrong codes. Please ask for a new one.'); }
    if (!safeEqual(otp.code_hash, otpHash(email, code))) {
      const n = otp.attempts + 1;
      // the 5th wrong try ends the code at once
      await db.q(`UPDATE otp_codes SET attempts = $2, consumed_at = CASE WHEN $2 >= 5 THEN now() END WHERE id = $1`, [otp.id, n]);
      guard.fail(req, kind);
      throw bad(n >= 5 ? 'Too many wrong codes. Please ask for a new one.' : `Wrong code. ${5 - n} attempt(s) left.`);
    }
    const used = await db.one('UPDATE otp_codes SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL RETURNING id', [otp.id]);
    if (!used) throw bad('This code was already used. Please ask for a new one.'); // two requests with the same code at once
  }

  r.post('/otp/send', h(async (req, res) => {
    const purpose = v.oneOf(req.body.purpose, ['login', 'register'], { field: 'purpose', def: 'login' });
    const email = purpose === 'login' ? await loginEmail(req.body.email) : v.email(req.body.email);
    limit(req, 'otp-ip:' + req.ip, 30, 15 * 60e3);
    limit(req, 'otp-mail:' + email, 6, 15 * 60e3, 'Too many codes were sent to this email. Please wait 15 minutes.');
    const a = await settings.get('auth');
    const user = await findUser(email);
    const payload = {};
    // sign-in: the same answer whether or not the account exists (no account: a code is stored but never emailed, so
    // the later "wrong code / N tries left" answers match too). A disabled account gets its code like anyone; only
    // its inbox owner then learns that it cannot sign in.
    const ghost = purpose === 'login' && !user;
    if (purpose === 'login') {
      /* nothing to check here */
    } else {
      if (user) throw conflict('This email is already registered. Please sign in.');
      const count = Number((await db.one('SELECT count(*)::int AS n FROM users')).n);
      const invited = await db.one('SELECT 1 FROM invites WHERE email = $1 AND accepted_at IS NULL LIMIT 1', [email]);
      // shop customers can always register (they get no business); the very first account is always the admin's business
      const customer = count > 0 && req.body.accountType === 'customer';
      if (count > 0 && !customer && !a.registrationOpen && !invited) throw forbidden('New registrations are closed. Ask the admin for an invite.');
      payload.name = v.str(req.body.name, { field: 'Name', max: 80, required: true });
      payload.accountType = customer ? 'customer' : 'business';
      payload.businessName = customer ? '' : v.str(req.body.businessName, { field: 'Business name', max: 120 }) || (invited ? '' : payload.name);
      payload.phone = v.str(req.body.phone, { field: 'Phone', max: 20 });
      payload.city = customer ? '' : v.str(req.body.city, { field: 'City', max: 80 });
      payload.note = customer ? '' : v.str(req.body.note, { field: 'Note', max: 300 });
      payload.planId = customer || !req.body.planId ? null : v.id(req.body.planId, 'plan');
      payload.billing = v.oneOf(req.body.billing, ['monthly', 'yearly', 'trial', 'custom'], { field: 'Billing', def: 'custom' });
      // a new partner (not the first account, not invited staff) must accept the partner consent letter
      if (count > 0 && !customer && !invited) {
        if (req.body.consent !== true) throw bad('Please read and accept the partner consent letter.');
        payload.consent = true;
      }
    }
    if (purpose === 'register') { guard.honeypot(req.body); await guard.checkEmailDomain(email); await guard.turnstile(req, cfg.secretKey); }
    await otpCaps(email, purpose);
    const code = randomCode(6);
    const minutes = otpMinutes(a);
    await db.q(`UPDATE otp_codes SET consumed_at = now() WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL`, [email, purpose]);
    await db.q(`INSERT INTO otp_codes(email, purpose, code_hash, payload, expires_at) VALUES ($1,$2,$3,$4, now() + ($5 || ' minutes')::interval)`,
      [email, purpose, otpHash(email, code), payload, String(minutes)]);
    if (!ghost) await mailer.sendOtp(email, code, purpose, minutes);
    const typed = String(req.body.email || '').includes('@');
    // a username never gets the account's (masked) email back: that alone would confirm the username exists
    return { sent: true, minutes, resendAfter: 60, to: typed ? email : '' };
  }));

  r.post('/otp/verify', h(async (req, res) => {
    const purpose = v.oneOf(req.body.purpose, ['login', 'register'], { field: 'purpose', def: 'login' });
    const email = purpose === 'login' ? await loginEmail(req.body.email) : v.email(req.body.email);
    const code = String(req.body.code || '').replace(/\D/g, '');
    if (code.length !== 6) throw bad('Enter the 6-digit code.');
    limit(req, 'otpv-ip:' + req.ip, 30, 15 * 60e3);
    limit(req, 'otpv-mail:' + email, 15, 15 * 60e3, 'Too many tries for this email. Please wait 15 minutes.');
    const otp = await db.one(`SELECT * FROM otp_codes WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL ORDER BY id DESC LIMIT 1`, [email, purpose]);
    await useCode(req, otp, email, code, 'email code');
    let user;
    if (purpose === 'register') {
      user = await db.tx(async (c) => {
        if (await c.one('SELECT 1 FROM users WHERE email = $1', [email])) throw conflict('This email is already registered. Please sign in.');
        const first = Number((await c.one('SELECT count(*)::int AS n FROM users')).n) === 0;
        const customer = !first && otp.payload.accountType === 'customer';
        // customer accounts get email updates (new stock, wishlist price drops, offers) from the start; off in My account
        const consent = customer && otp.payload.marketing !== false;
        // a quick shop sign-up that waited for its code brings its address and PIN (already hashed) along
        const pinHash = customer && /^scrypt\$/.test(String(otp.payload.pinHash || '')) ? otp.payload.pinHash : null;
        const u = await c.one(`INSERT INTO users(email, name, phone, address, pin_hash, pin_len, is_admin, account_type, marketing_consent, marketing_consent_at, email_verified_at)
          VALUES ($1,$2,$3,$4,$5,CASE WHEN $5::text IS NULL THEN NULL ELSE 6 END,$6,$7,$8,CASE WHEN $8 THEN now() END, now()) RETURNING *`,
          [email, otp.payload.name || '', otp.payload.phone || '', customer ? otp.payload.address || '' : '', pinHash, first, customer ? 'customer' : 'business', consent]);
        const accepted = await biz.acceptInvites(c, u);
        const wantsBusiness = !customer && (otp.payload.businessName || !accepted);
        // the very first account (site admin) gets its business at once; every other new business waits for the admin's approval
        if (wantsBusiness && first) await biz.createBusiness(c, u.id, otp.payload.businessName || otp.payload.name || 'My Business', { email });
        else if (wantsBusiness) {
          if (!accepted) await c.q(`UPDATE users SET account_type = 'customer' WHERE id = $1`, [u.id]);
          u.partnerRequest = await partners.create(c, u.id, { businessName: otp.payload.businessName || otp.payload.name || 'My Business', phone: otp.payload.phone, city: otp.payload.city, note: otp.payload.note, planId: otp.payload.planId || null, billing: otp.payload.billing || 'custom',
            consent: otp.payload.consent ? await partners.signedConsent(settings, { name: otp.payload.name, business: otp.payload.businessName || otp.payload.name }) : '' });
        }
        return u;
      });
      if (user.partnerRequest) await partners.tellAdmins(user, user.partnerRequest);
      await activity.log({ ...req, user }, 'auth.register', email, user.is_admin ? 'first user: site admin' : '', null);
    } else {
      user = await findUser(email);
      if (!user || user.status !== 'active') throw forbidden('This account cannot sign in.');
      // a code reached this inbox: the email is confirmed (quick shop sign-ups confirm it this way)
      if (!user.email_verified_at) await db.q('UPDATE users SET email_verified_at = now() WHERE id = $1', [user.id]);
      await db.tx((c) => biz.acceptInvites(c, user));
    }
    return startSession(req, res, user, 'otp');
  }));

  /* ---------------- Shop customers: quick sign-up without an email code ----------------
     Email updates (new stock, wishlist price drops, offers) start on with the account; the form says so and
     My account → Messages from shops turns them off. Order updates and invoices always come.
     Only for customer accounts (no business, they see only their own orders). Signing in again later needs a PIN
     (set under Sign-in & security) or an email code, so typing someone's email never opens their account. */
  r.post('/customer/register', h(async (req, res) => {
    limit(req, 'creg-ip:' + req.ip, 10, 60 * 60e3, 'Too many new accounts from this network. Please try again later.');
    const email = v.email(req.body.email);
    const name = v.str(req.body.name, { field: 'Your name', max: 80, required: true });
    const phone = v.str(req.body.phone, { field: 'Mobile number', max: 20, required: true });
    if (!/^[+\d][\d\s-]{6,18}$/.test(phone)) throw bad('Enter a valid mobile number.');
    const address = v.str(req.body.address, { field: 'Address', max: 500 });
    const pin = req.body.pin ? checkPin(String(req.body.pin)) : null;
    guard.honeypot(req.body);
    await guard.checkEmailDomain(email);
    await guard.turnstile(req, cfg.secretKey);
    const a = await settings.get('auth');
    if (a.verifySignup !== false) {
      // the account is made only when the code from the email is entered (POST /otp/verify, purpose "register")
      if (await findUser(email)) throw conflict('This email already has an account. Sign in with your passkey or an email code.');
      if (Number((await db.one('SELECT count(*)::int AS n FROM users')).n) === 0) throw forbidden('The site is not set up yet.');
      limit(req, 'otp-mail:' + email, 6, 15 * 60e3, 'Too many codes were sent to this email. Please wait 15 minutes.');
      await otpCaps(email, 'register');
      const code = randomCode(6);
      const minutes = otpMinutes(a);
      const payload = { name, phone, address, accountType: 'customer', pinHash: pin ? hashPin(pin) : null, marketing: req.body.marketingConsent !== false };
      await db.q(`UPDATE otp_codes SET consumed_at = now() WHERE email = $1 AND purpose = 'register' AND consumed_at IS NULL`, [email]);
      await db.q(`INSERT INTO otp_codes(email, purpose, code_hash, payload, expires_at) VALUES ($1,'register',$2,$3, now() + ($4 || ' minutes')::interval)`,
        [email, otpHash(email, code), payload, String(minutes)]);
      await mailer.sendOtp(email, code, 'register', minutes);
      return { verify: true, sent: true, minutes, resendAfter: 60, to: email };
    }
    const user = await db.tx(async (c) => {
      if (await c.one('SELECT 1 FROM users WHERE email = $1', [email])) throw conflict('This email already has an account. Sign in with your passkey or an email code.');
      if (Number((await c.one('SELECT count(*)::int AS n FROM users')).n) === 0) throw forbidden('The site is not set up yet.');
      return c.one(`INSERT INTO users(email, name, phone, address, pin_hash, pin_len, is_admin, account_type, marketing_consent, marketing_consent_at)
        VALUES ($1,$2,$3,$4,$5,CASE WHEN $5::text IS NULL THEN NULL ELSE 6 END,false,'customer',$6,CASE WHEN $6 THEN now() END) RETURNING *`,
        [email, name, phone, address, pin ? hashPin(pin) : null, req.body.marketingConsent === false ? false : true]);
    });
    await activity.log({ ...req, user }, 'auth.register', email, 'shop customer, no email code', null);
    return startSession(req, res, user, 'signup');
  }));

  /* ---------------- Google sign-in (Admin → Sign-in & security) ----------------
     1. POST /google/begin: a one-time state, PKCE verifier and nonce are kept on the server; this browser (or the app's
        web view) gets a short "binding" cookie; the answer is Google's consent page address.
     2. Google sends the person back to GET /google/callback: the code is exchanged on the server with the client
        secret, the ID token is checked here (signature, issuer, audience, expiry, nonce) and the account is found:
        by its Google id, else by the same VERIFIED email (linked, never a second account), else a new shop account.
     3. A one-time ticket (2 minutes) comes back to /login; POST /google/ticket turns it into the usual session, but only
        in the browser or app that started (the binding cookie), so a ticket in a link cannot sign anyone else in.
     In the app, Google's page opens in the phone's browser (Google does not allow sign-in inside app web views); a
     button there brings the ticket back to the app. */
  const gFlows = gauth.store(10 * 60e3);
  const gTickets = gauth.store(2 * 60e3);
  const GB = 'sh_gb';
  const gConf = async () => {
    const a = await settings.get('auth');
    if (!a.google || !a.googleClientId || !a.googleSecretEnc) return null;
    const secret = decrypt(a.googleSecretEnc, cfg.secretKey);
    return secret ? { clientId: a.googleClientId, secret, registrationOpen: a.registrationOpen !== false } : null;
  };
  const gRedirect = () => cfg.publicUrl + '/api/auth/google/callback';
  r.gFlows = gFlows; r.gTickets = gTickets; // tests

  r.post('/google/begin', h(async (req, res) => {
    limit(req, 'gbegin-ip:' + req.ip, 30, 15 * 60e3);
    const c = await gConf();
    if (!c) throw forbidden('Google sign-in is turned off.');
    const state = randomToken(24);
    const nonce = randomToken(16);
    const bind = randomToken(24);
    const { verifier, challenge } = gauth.pkce();
    gFlows.put(state, { verifier, nonce, bind: sha256(bind), app: req.body && req.body.app === true });
    res.append('Set-Cookie', `${GB}=${bind}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=900${cfg.cookieSecure ? '; Secure' : ''}`);
    const q = new URLSearchParams({ client_id: c.clientId, redirect_uri: gRedirect(), response_type: 'code', scope: 'openid email profile',
      state, nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' });
    return { url: cfg.googleAuthUrl + '?' + q.toString() };
  }));

  /** Finds or makes the account for checked Google claims; throws an error code for /login?gerr= */
  async function googleUser(claims, c) {
    const fail = (code) => Object.assign(new Error(code), { gerr: code });
    let user = await db.one('SELECT * FROM users WHERE google_sub = $1', [claims.sub]);
    if (!user) {
      // Google says the address belongs to this person; only then may it match (and link) an existing account
      if (claims.email_verified !== true && claims.email_verified !== 'true') throw fail('unverified');
      const email = String(claims.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw fail('unverified');
      user = await findUser(email);
      if (user) {
        if (user.google_sub && user.google_sub !== claims.sub) throw fail('conflict');
        await db.q('UPDATE users SET google_sub = $2, email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [user.id, claims.sub]);
        user.google_sub = claims.sub;
        await activity.log({ user }, 'auth.google.linked', email, '', null);
      } else {
        if (!c.registrationOpen) throw fail('closed');
        if (Number((await db.one('SELECT count(*)::int AS n FROM users')).n) === 0) throw fail('setup');
        user = await db.tx(async (t) => {
          const u = await t.one(`INSERT INTO users(email, name, phone, address, is_admin, account_type, marketing_consent, marketing_consent_at, email_verified_at, google_sub)
            VALUES ($1,$2,'','',false,'customer',true,now(),now(),$3) RETURNING *`, [email, String(claims.name || '').slice(0, 80), claims.sub]);
          await biz.acceptInvites(t, u);
          return u;
        });
        await activity.log({ user }, 'auth.register', email, 'Google sign-in', null);
      }
    }
    if (user.status !== 'active') throw fail('disabled');
    return user;
  }

  r.get('/google/callback', async (req, res) => {
    const back = (code) => res.redirect(302, '/login?gerr=' + code);
    try {
      limit(req, 'gcb-ip:' + req.ip, 30, 15 * 60e3);
    } catch (e) { return back('busy'); }
    const flow = gFlows.take(String(req.query.state || ''));
    if (!flow) return back('state');
    if (req.query.error) return back(req.query.error === 'access_denied' ? 'cancelled' : 'failed');
    let user;
    try {
      const c = await gConf();
      if (!c) return back('off');
      const tr = await fetch(cfg.googleTokenUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ code: String(req.query.code || ''), client_id: c.clientId, client_secret: c.secret, redirect_uri: gRedirect(), grant_type: 'authorization_code', code_verifier: flow.verifier }) });
      const tj = await tr.json().catch(() => ({}));
      if (!tr.ok || !tj.id_token) return back('failed');
      const claims = await gauth.verifyIdToken(tj.id_token, { clientId: c.clientId, nonce: flow.nonce, certsUrl: cfg.googleCertsUrl });
      user = await googleUser(claims, c);
    } catch (e) {
      if (!e.gerr) console.warn('[google] sign-in failed:', e.message);
      return back(e.gerr || 'failed');
    }
    const ticket = randomToken(24);
    gTickets.put(ticket, { userId: user.id, bind: flow.bind });
    if (!flow.app) return res.redirect(302, '/login?gt=' + ticket);
    // started in the app: this page is in the phone's browser; the button opens the app with the ticket
    const pkg = process.env.APP_PACKAGE || 'com.personalinventory.app';
    const intent = `intent://login?gt=${ticket}#Intent;scheme=numis369;package=${pkg};end`;
    res.set('Cache-Control', 'no-store').type('html').send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Signed in – 369numis</title>
<link rel="stylesheet" href="/google-return.css"></head><body><main><img src="/img/numis-coin-logo-280.webp" alt="369Numis" width="96" height="96">
<h1>Signed in with Google</h1><p>Go back to the 369numis app to finish.</p><a class="go" href="${intent}">Open the 369numis app</a>
<p class="small">The button works for 2 minutes. You can close this tab afterwards.</p></main></body></html>`);
  });

  r.post('/google/ticket', h(async (req, res) => {
    limit(req, 'gticket-ip:' + req.ip, 30, 15 * 60e3);
    const t = gTickets.take(String((req.body && req.body.ticket) || ''));
    const bind = parseCookies(req.headers.cookie)[GB] || '';
    if (!t || !bind || !safeEqual(sha256(bind), t.bind)) throw unauthorized('This Google sign-in link has expired. Please try again.');
    res.append('Set-Cookie', `${GB}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${cfg.cookieSecure ? '; Secure' : ''}`);
    const user = await db.one('SELECT * FROM users WHERE id = $1', [t.userId]);
    if (!user || user.status !== 'active') throw forbidden('This account cannot sign in.');
    await db.tx((c) => biz.acceptInvites(c, user));
    return startSession(req, res, user, 'google');
  }));

  /* ---------------- PIN ---------------- */

  /** Checks a PIN with the account lockout: 5 wrong PINs lock it for 15 min, and each new lockout doubles (up to 24 h). */
  async function checkUserPin(req, user, pin) {
    limit(req, 'pin-acct:' + user.id, 10, 15 * 60e3, 'Too many PIN tries. Please wait 15 minutes or use the email code.');
    if (user.pin_locked_until && new Date(user.pin_locked_until) > new Date()) throw tooMany('Too many wrong PINs. Try again later or use the email code.');
    if (!verifyPin(pin, user.pin_hash)) {
      const failed = user.pin_failed + 1;
      const level = Number(user.pin_lock_level) || 0;
      const lockMin = Math.min(24 * 60, 15 * 2 ** level);
      await db.q(`UPDATE users SET pin_failed = $2, pin_locked_until = CASE WHEN $3 THEN now() + make_interval(mins => $4) ELSE NULL END,
        pin_lock_level = CASE WHEN $3 THEN pin_lock_level + 1 ELSE pin_lock_level END WHERE id = $1`, [user.id, failed >= 5 ? 0 : failed, failed >= 5, lockMin]);
      await activity.log({ ...req, user }, 'auth.pin.failed', user.email, failed >= 5 ? `locked ${lockMin} min` : '', null);
      guard.fail(req, 'PIN');
      if (failed >= 5 && level >= 2) guard.alert(`pin-lock:${user.id}`, 'Account PIN locked again', `The PIN of ${maskEmail(user.email)} was locked for ${lockMin} minutes after repeated wrong PINs.`);
      const wait = lockMin >= 60 ? `${Math.round(lockMin / 60)} hour(s)` : `${lockMin} minutes`;
      throw bad(failed >= 5 ? `Too many wrong PINs. PIN unlock is locked for ${wait}.` : `Wrong PIN. ${5 - failed} attempt(s) left.`);
    }
    await db.q('UPDATE users SET pin_failed = 0, pin_locked_until = NULL, pin_lock_level = 0, pin_len = $2 WHERE id = $1', [user.id, pin.length]);
  }

  /* PIN unlock: only on a browser or phone where this account already signed in with a passkey, fingerprint or email
     code (the trusted-device cookie). On a new device the PIN is refused and the email code or passkey is needed. */
  r.post('/pin/login', h(async (req, res) => {
    const email = await loginEmail(req.body.email);
    const pin = String(req.body.pin || '');
    limit(req, 'pin-ip:' + req.ip, 30, 15 * 60e3);
    const a = await settings.get('auth');
    if (!a.allowPin) throw forbidden('PIN sign-in is turned off by the admin.');
    const user = await findUser(email);
    const td = await trustedRow(req);
    if (!user || !user.pin_hash || user.status !== 'active' || !td || Number(td.user_id) !== Number(user.id)) {
      guard.fail(req, 'PIN');
      throw forbidden('PIN unlock works only on a device where you signed in before. Use your passkey or the email code.');
    }
    await checkUserPin(req, user, pin);
    await db.q('UPDATE trusted_devices SET last_used_at = now() WHERE id = $1', [td.id]);
    return startSession(req, res, user, 'pin');
  }));

  /** Is this device trusted for an email (the login screen shows the PIN pad only then)? Says nothing about other emails. */
  r.post('/pin/available', h(async (req) => {
    limit(req, 'pinav-ip:' + req.ip, 60, 15 * 60e3);
    const td = await trustedRow(req);
    if (!td) return { pin: false };
    const u = await db.one(`SELECT email, pin_hash IS NOT NULL AS has_pin FROM users WHERE id = $1 AND status = 'active'`, [td.user_id]);
    const email = String(req.body.email || '').trim().toLowerCase();
    return { pin: !!(u && u.has_pin && (!email || u.email === email)), email: u ? maskEmail(u.email) : '' };
  }));

  /* ---------------- Second step for admins and sellers (after an email code) ---------------- */
  async function mfaSession(req) {
    if (!req.user || !req.session) throw unauthorized();
    const row = await db.one('SELECT mfa_pending FROM sessions WHERE id = $1', [req.session.id]);
    if (!row || !row.mfa_pending) throw bad('No second step is waiting.');
    limit(req, 'mfa-acct:' + req.user.id, 15, 15 * 60e3, 'Too many tries. Please wait 15 minutes.');
  }
  async function mfaDone(req, res, how) {
    await db.q('UPDATE sessions SET mfa_pending = false, stepped_up_at = now() WHERE id = $1', [req.session.id]);
    await rotate(req, res);
    await trustDevice(req, res, req.user);
    await activity.log(req, 'auth.mfa', how, '', null);
    return me(req.user.id, { id: req.session.id, mfaPending: false });
  }
  r.post('/mfa/pin', h(async (req, res) => {
    await mfaSession(req);
    const u = await db.one('SELECT * FROM users WHERE id = $1', [req.user.id]);
    if (!u.pin_hash) throw bad('No PIN is set up. Use your passkey or fingerprint.');
    await checkUserPin(req, u, String(req.body.pin || ''));
    return mfaDone(req, res, 'PIN');
  }));
  r.post('/mfa/device', h(async (req, res) => {
    await mfaSession(req);
    const d = await db.one(`SELECT * FROM auth_devices WHERE id = $1 AND kind = 'android' AND user_id = $2`, [v.id(req.body.deviceId, 'device'), req.user.id]);
    const secret = String(req.body.secret || '');
    if (!d || !/^[a-f0-9]{64}$/.test(secret) || !safeEqual(d.secret_hash, sha256(secret))) { guard.fail(req, 'fingerprint'); throw unauthorized('Fingerprint on this phone is not set up for this account.'); }
    await db.q('UPDATE auth_devices SET last_used_at = now() WHERE id = $1', [d.id]);
    return mfaDone(req, res, 'fingerprint');
  }));
  r.post('/mfa/webauthn/options', h(async (req) => {
    await mfaSession(req);
    const { rpID } = rp();
    const allow = await db.many(`SELECT credential_id, transports FROM auth_devices WHERE user_id = $1 AND kind = 'webauthn'`, [req.user.id]);
    if (!allow.length) throw bad('No passkey is set up for this account.');
    const options = await wa.generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: allow.map((x) => ({ id: x.credential_id, transports: x.transports })) });
    return { options, challengeId: await saveChallenge(req.user.id, 'wa-mfa', options.challenge) };
  }));
  r.post('/mfa/webauthn/verify', h(async (req, res) => {
    await mfaSession(req);
    const ch = await takeChallenge(req.body.challengeId, 'wa-mfa');
    if (ch.user_id !== req.user.id) throw forbidden();
    await checkPasskey(req, ch, req.user.id);
    return mfaDone(req, res, 'passkey');
  }));

  r.post('/pin', requireAuth, h(async (req, res) => {
    const pin = checkPin(String(req.body.pin || ''));
    const u = await db.one('SELECT pin_hash FROM users WHERE id = $1', [req.user.id]);
    // "Forgot PIN": just signed in with the email code, so the old PIN is not needed
    const freshOtp = req.session && req.session.method === 'otp' && req.session.createdAt && Date.now() - new Date(req.session.createdAt).getTime() < 15 * 60 * 1000;
    if (u.pin_hash && !freshOtp) {
      if (!verifyPin(String(req.body.currentPin || ''), u.pin_hash)) throw bad('Enter your current PIN correctly to change it.');
    }
    await db.q('UPDATE users SET pin_hash = $2, pin_len = 6, pin_failed = 0, pin_locked_until = NULL, pin_lock_level = 0 WHERE id = $1', [req.user.id, hashPin(pin)]);
    await activity.log(req, 'auth.pin.set', '', '', null);
    await endOtherSessions(req, res, 'PIN changed');
    await trustDevice(req, res, req.user); // the PIN unlocks this device from now on
    return { hasPin: true };
  }));

  r.delete('/pin', requireAuth, h(async (req, res) => {
    await db.q('UPDATE users SET pin_hash = NULL, pin_failed = 0, pin_locked_until = NULL WHERE id = $1', [req.user.id]);
    await activity.log(req, 'auth.pin.removed', '', '', null);
    await endOtherSessions(req, res, 'PIN removed');
    return { hasPin: false };
  }));

  /* ---------------- Fingerprint in the Android app (device key unlocked by BiometricPrompt) ---------------- */

  r.post('/device/register', requireAuth, h(async (req) => {
    const a = await settings.get('auth');
    if (!a.allowBiometric) throw forbidden('Fingerprint sign-in is turned off by the admin.');
    const name = v.str(req.body.name, { max: 80 }) || 'Android phone';
    const secret = randomToken(32);
    const d = await db.one(`INSERT INTO auth_devices(user_id, kind, name, secret_hash) VALUES ($1,'android',$2,$3) RETURNING id`, [req.user.id, name, sha256(secret)]);
    await activity.log(req, 'auth.device.added', name, '', null);
    await db.q('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [req.user.id, req.session.id]);
    return { deviceId: d.id, secret, email: req.user.email };
  }));

  r.post('/device/login', h(async (req, res) => {
    limit(req, 'dev-ip:' + req.ip, 30, 15 * 60e3);
    const id = v.id(req.body.deviceId, 'device');
    const secret = String(req.body.secret || '');
    const d = await db.one(`SELECT d.*, u.status FROM auth_devices d JOIN users u ON u.id = d.user_id WHERE d.id = $1 AND d.kind = 'android'`, [id]);
    if (!d || !/^[a-f0-9]{64}$/.test(secret) || !safeEqual(d.secret_hash, sha256(secret))) { guard.fail(req, 'fingerprint'); throw unauthorized('This phone is no longer registered for fingerprint sign-in. Sign in with the email code.'); }
    if (d.status !== 'active') throw forbidden('This account is disabled.');
    await db.q('UPDATE auth_devices SET last_used_at = now() WHERE id = $1', [id]);
    return startSession(req, res, await db.one('SELECT * FROM users WHERE id = $1', [d.user_id]), 'fingerprint');
  }));

  /* ---------------- Passkey / fingerprint in the browser (WebAuthn) ---------------- */

  async function saveChallenge(userId, purpose, challenge) {
    await db.q(`DELETE FROM auth_challenges WHERE expires_at < now()`);
    const row = await db.one(`INSERT INTO auth_challenges(user_id, purpose, challenge, expires_at) VALUES ($1,$2,$3, now() + interval '5 minutes') RETURNING id`, [userId, purpose, challenge]);
    return row.id;
  }
  async function takeChallenge(id, purpose) {
    const row = await db.one(`DELETE FROM auth_challenges WHERE id = $1 AND purpose = $2 AND expires_at > now() RETURNING *`, [Number(id) || 0, purpose]);
    if (!row) throw bad('This request has expired. Please try again.');
    return row;
  }

  async function checkPasskey(req, ch, userId) {
    const resp = req.body.response || {};
    const d = await db.one(`SELECT * FROM auth_devices WHERE credential_id = $1 AND kind = 'webauthn' AND user_id = $2`, [String(resp.id || ''), userId]);
    if (!d) { guard.fail(req, 'passkey'); throw unauthorized('This passkey is not registered for this account.'); }
    const { rpID, origin } = rp();
    let result;
    try {
      result = await wa.verifyAuthenticationResponse({ response: resp, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: d.credential_id, publicKey: new Uint8Array(Buffer.from(d.public_key, 'base64')), counter: Number(d.counter), transports: d.transports } });
    } catch (e) { result = null; }
    if (!result || !result.verified) { guard.fail(req, 'passkey'); throw unauthorized('Fingerprint/passkey check failed. Please try again.'); }
    await db.q('UPDATE auth_devices SET counter = $2, last_used_at = now() WHERE id = $1', [d.id, result.authenticationInfo.newCounter]);
    return d;
  }

  r.post('/webauthn/register/options', requireAuth, h(async (req) => {
    const a = await settings.get('auth');
    if (!a.allowBiometric) throw forbidden('Fingerprint sign-in is turned off by the admin.');
    const { rpID } = rp();
    const existing = await db.many(`SELECT credential_id, transports FROM auth_devices WHERE user_id = $1 AND kind = 'webauthn'`, [req.user.id]);
    const brand = (await settings.get('branding')).appName;
    const options = await wa.generateRegistrationOptions({
      rpName: brand, rpID, userName: req.user.email, userDisplayName: req.user.name || req.user.email,
      userID: new TextEncoder().encode('sh-user-' + req.user.id),
      attestationType: 'none',
      excludeCredentials: existing.map((e) => ({ id: e.credential_id, transports: e.transports })),
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' }
    });
    const challengeId = await saveChallenge(req.user.id, 'wa-reg', options.challenge);
    return { options, challengeId };
  }));

  r.post('/webauthn/register/verify', requireAuth, h(async (req, res) => {
    const ch = await takeChallenge(req.body.challengeId, 'wa-reg');
    if (ch.user_id !== req.user.id) throw forbidden();
    const { rpID, origin } = rp();
    let result;
    try {
      result = await wa.verifyRegistrationResponse({ response: req.body.response, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
    } catch (e) { throw bad('Fingerprint/passkey could not be verified. Please try again.'); }
    if (!result.verified) throw bad('Fingerprint/passkey could not be verified.');
    const cred = result.registrationInfo.credential;
    const name = v.str(req.body.name, { max: 80 }) || 'Passkey (' + guessDevice(req) + ')';
    await db.q(`INSERT INTO auth_devices(user_id, kind, name, credential_id, public_key, counter, transports) VALUES ($1,'webauthn',$2,$3,$4,$5,$6)`,
      [req.user.id, name, cred.id, Buffer.from(cred.publicKey).toString('base64'), cred.counter || 0, JSON.stringify(cred.transports || [])]);
    await activity.log(req, 'auth.passkey.added', name, '', null);
    await endOtherSessions(req, res, 'passkey added');
    return me(req.user.id);
  }));

  r.post('/webauthn/login/options', h(async (req) => {
    limit(req, 'wa-ip:' + req.ip, 30, 15 * 60e3);
    if (req.body.email) limit(req, 'wa-mail:' + String(req.body.email).trim().toLowerCase(), 15, 15 * 60e3, 'Too many tries for this email. Please wait 15 minutes.');
    const { rpID } = rp();
    // always "discoverable": the phone / browser offers its own passkey for this site. An email is not looked up
    // (a list of that account's passkeys would tell a stranger the account exists); passkeys are saved discoverable.
    const options = await wa.generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: [] });
    const challengeId = await saveChallenge(null, 'wa-auth', options.challenge);
    return { options, challengeId };
  }));

  r.post('/webauthn/login/verify', h(async (req, res) => {
    limit(req, 'wav-ip:' + req.ip, 30, 15 * 60e3);
    const ch = await takeChallenge(req.body.challengeId, 'wa-auth');
    const resp = req.body.response || {};
    const d = await db.one(`SELECT d.*, u.status FROM auth_devices d JOIN users u ON u.id = d.user_id WHERE d.credential_id = $1 AND d.kind = 'webauthn'`, [String(resp.id || '')]);
    if (!d) { guard.fail(req, 'passkey'); throw unauthorized('This passkey is not registered. Sign in with the email code.'); }
    if (d.status !== 'active') throw forbidden('This account is disabled.');
    const { rpID, origin } = rp();
    let result;
    try {
      result = await wa.verifyAuthenticationResponse({
        response: resp, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: d.credential_id, publicKey: new Uint8Array(Buffer.from(d.public_key, 'base64')), counter: Number(d.counter), transports: d.transports }
      });
    } catch (e) { guard.fail(req, 'passkey'); throw unauthorized('Fingerprint/passkey check failed. Please try again.'); }
    if (!result.verified) throw unauthorized('Fingerprint/passkey check failed.');
    await db.q('UPDATE auth_devices SET counter = $2, last_used_at = now() WHERE id = $1', [d.id, result.authenticationInfo.newCounter]);
    return startSession(req, res, await db.one('SELECT * FROM users WHERE id = $1', [d.user_id]), 'passkey');
  }));

  r.delete('/devices/:id', requireAuth, h(async (req, res) => {
    const row = await db.one('DELETE FROM auth_devices WHERE id = $1 AND user_id = $2 RETURNING name', [v.id(req.params.id), req.user.id]);
    if (!row) throw notFound();
    await activity.log(req, 'auth.device.removed', row.name, '', null);
    await endOtherSessions(req, res, 'sign-in device removed');
    return me(req.user.id);
  }));

  /* ---------------- Profile photo ---------------- */
  const avatarDir = () => path.join(cfg.dataDir, 'avatars');
  const avatarFile = (id) => path.join(avatarDir(), `${Number(id)}.jpg`);

  /** body.image: a data URL (JPEG / PNG / WebP), made small by the app. */
  r.put('/me/avatar', requireAuth, h(async (req) => {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).image || ''));
    if (!m) throw bad('Choose a photo (JPG or PNG).');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 600 * 1024) throw bad('The photo is too big.');
    const ok = (buf[0] === 0xff && buf[1] === 0xd8) || buf.slice(0, 4).toString('hex') === '89504e47' || buf.slice(8, 12).toString() === 'WEBP';
    if (!ok) throw bad('This file is not a photo.');
    // made again from its pixels: a square JPEG, no metadata (GPS, EXIF) and nothing hidden in the file survives
    let clean;
    try {
      clean = await require('sharp')(buf, { limitInputPixels: 40e6 }).rotate().resize(512, 512, { fit: 'cover' }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    } catch (e) { throw bad('This file is not a photo.'); }
    fs.mkdirSync(avatarDir(), { recursive: true });
    fs.writeFileSync(avatarFile(req.user.id), clean);
    await db.q('UPDATE users SET avatar_version = avatar_version + 1 WHERE id = $1', [req.user.id]);
    return me(req.user.id);
  }));
  r.delete('/me/avatar', requireAuth, h(async (req) => {
    fs.rmSync(avatarFile(req.user.id), { force: true });
    await db.q('UPDATE users SET avatar_version = 0 WHERE id = $1', [req.user.id]);
    return me(req.user.id);
  }));
  // your own photo, people in a business you belong to, or the site admin; anyone else gets "not found"
  r.get('/avatar/:id', requireAuth, (req, res, next) => (async () => {
    const id = Number(req.params.id) || 0;
    const seen = id === Number(req.user.id) || req.user.is_admin || await db.one(`SELECT 1 FROM memberships a JOIN memberships b ON b.business_id = a.business_id
      WHERE a.user_id = $1 AND b.user_id = $2 LIMIT 1`, [req.user.id, id]);
    const f = avatarFile(id);
    if (!seen || !fs.existsSync(f)) { res.status(404).end(); return undefined; }
    const head = fs.readFileSync(f).subarray(0, 12);
    res.type(head[0] === 0x89 ? 'png' : head.slice(8, 12).toString() === 'WEBP' ? 'webp' : 'jpeg');
    res.set('Cache-Control', 'private, max-age=31536000, immutable');
    res.sendFile(f);
    return undefined;
  })().catch(next));

  /* ---------------- Session, profile ---------------- */

  r.get('/me', h(async (req) => (req.user ? me(req.user.id, req.session) : { user: null })));

  r.post('/me', requireAuth, h(async (req) => {
    const b = req.body || {};
    if (b.username !== undefined) {
      const un = String(b.username || '').trim();
      if (un && !/^[A-Za-z0-9._]{3,30}$/.test(un)) throw bad('Username: 3 to 30 letters, numbers, dot or underscore (no spaces).');
      if (un && /^\d+$/.test(un)) throw bad('Username needs at least one letter.');
      if (un && await db.one('SELECT 1 FROM users WHERE lower(username) = lower($1) AND id <> $2', [un, req.user.id])) throw conflict('This username is taken. Try another.');
      await db.q('UPDATE users SET username = $2 WHERE id = $1', [req.user.id, un || null]);
    }
    await db.q(`UPDATE users SET name = COALESCE($2, name), phone = COALESCE($3, phone), theme_mode = COALESCE($4, theme_mode), email_reminders = COALESCE($5, email_reminders), address = COALESCE($6, address) WHERE id = $1`, [
      req.user.id,
      b.name !== undefined ? v.str(b.name, { field: 'Name', max: 80, required: true }) : null,
      b.phone !== undefined ? v.str(b.phone, { field: 'Phone', max: 20 }) : null,
      b.themeMode !== undefined ? v.oneOf(b.themeMode, ['light', 'dark', 'system', 'pearl', 'green', 'black'], { field: 'Theme' }) : null,
      b.emailReminders !== undefined ? v.bool(b.emailReminders) : null,
      b.address !== undefined ? v.str(b.address, { field: 'Address', max: 500 }) : null
    ]);
    return me(req.user.id);
  }));

  r.post('/switch-business', requireAuth, h(async (req) => {
    const id = v.id(req.body.businessId, 'business');
    const m = await db.one('SELECT 1 FROM memberships WHERE business_id = $1 AND user_id = $2', [id, req.user.id]);
    if (!m) throw forbidden();
    await db.q('UPDATE users SET current_business_id = $1 WHERE id = $2', [id, req.user.id]);
    return me(req.user.id);
  }));

  r.post('/businesses', requireAuth, h(async (req) => {
    const name = v.str(req.body.name, { field: 'Business name', max: 120, required: true });
    const extra = { businessName: name, phone: v.str(req.body.phone, { field: 'Phone', max: 20 }), city: v.str(req.body.city, { field: 'City', max: 80 }), note: v.str(req.body.note, { field: 'Note', max: 300 }), planId: req.body.planId ? v.id(req.body.planId, 'plan') : null, billing: v.oneOf(req.body.billing, ['monthly', 'yearly', 'trial', 'custom'], { field: 'Billing', def: 'custom' }) };
    const pending = await db.tx(async (c) => {
      // a new partner waits for the site admin; admins and existing owners can open more businesses at once
      if (await partners.needsApproval(c, req.user)) {
        if (req.body.consent !== true) throw bad('Please read and accept the partner consent letter.');
        return partners.create(c, req.user.id, { ...extra, consent: await partners.signedConsent(settings, { name: req.user.name || req.user.email, business: name }) });
      }
      await biz.createBusiness(c, req.user.id, name, { email: req.user.email });
      await c.q(`UPDATE users SET account_type = 'business' WHERE id = $1`, [req.user.id]);
      return null;
    });
    if (pending) { await partners.tellAdmins(req.user, pending); await activity.log(req, 'partner.request', name, '', null); }
    return me(req.user.id);
  }));

  /* ---------------- "Confirm it's you" before sensitive actions (step-up) ----------------
     The code, fingerprint or passkey is checked for the signed-in user only, and marks only this session. */
  async function steppedUp(req, how, res) {
    await db.q('UPDATE sessions SET stepped_up_at = now() WHERE id = $1', [req.session.id]);
    if (res) await rotate(req, res);
    await activity.log(req, 'auth.step_up', how, '', null);
    return { ok: true };
  }
  r.get('/step-up', requireAuth, h(async (req) => {
    const devices = await db.many(`SELECT kind, count(*)::int AS n FROM auth_devices WHERE user_id = $1 GROUP BY kind`, [req.user.id]);
    return { fresh: await require('../middleware').stepUpFresh(req), passkey: devices.some((d) => d.kind === 'webauthn'), fingerprint: devices.some((d) => d.kind === 'android'), email: maskEmail(req.user.email) };
  }));
  r.post('/step-up/otp/send', requireAuth, h(async (req) => {
    limit(req, 'stepup-mail:' + req.user.id, 6, 15 * 60e3, 'Too many codes were sent. Please wait 15 minutes.');
    await otpCaps(req.user.email, 'step-up');
    const code = randomCode(6);
    const minutes = otpMinutes(await settings.get('auth'));
    await db.q(`UPDATE otp_codes SET consumed_at = now() WHERE email = $1 AND purpose = 'step-up' AND consumed_at IS NULL`, [req.user.email]);
    await db.q(`INSERT INTO otp_codes(email, purpose, code_hash, payload, expires_at) VALUES ($1,'step-up',$2,$3, now() + ($4 || ' minutes')::interval)`,
      [req.user.email, otpHash(req.user.email, code), { sessionId: req.session.id }, String(minutes)]);
    await mailer.sendOtp(req.user.email, code, 'step-up', minutes);
    return { sent: true, minutes, resendAfter: 60, to: maskEmail(req.user.email) };
  }));
  r.post('/step-up/otp/verify', requireAuth, h(async (req, res) => {
    const code = String(req.body.code || '').replace(/\D/g, '');
    if (code.length !== 6) throw bad('Enter the 6-digit code.');
    const otp = await db.one(`SELECT * FROM otp_codes WHERE email = $1 AND purpose = 'step-up' AND consumed_at IS NULL ORDER BY id DESC LIMIT 1`, [req.user.email]);
    if (otp && Number(otp.payload.sessionId) !== Number(req.session.id)) throw bad('The code has expired. Please ask for a new one.');
    await useCode(req, otp, req.user.email, code, 'step-up code');
    return steppedUp(req, 'email code', res);
  }));
  r.post('/step-up/device', requireAuth, h(async (req, res) => {
    limit(req, 'stepup-dev:' + req.user.id, 20, 15 * 60e3);
    const d = await db.one(`SELECT * FROM auth_devices WHERE id = $1 AND kind = 'android' AND user_id = $2`, [v.id(req.body.deviceId, 'device'), req.user.id]);
    const secret = String(req.body.secret || '');
    if (!d || !/^[a-f0-9]{64}$/.test(secret) || !safeEqual(d.secret_hash, sha256(secret))) throw unauthorized('Fingerprint on this phone is not set up for this account. Use the email code.');
    await db.q('UPDATE auth_devices SET last_used_at = now() WHERE id = $1', [d.id]);
    return steppedUp(req, 'fingerprint', res);
  }));
  r.post('/step-up/webauthn/options', requireAuth, h(async (req) => {
    const { rpID } = rp();
    const allow = await db.many(`SELECT credential_id, transports FROM auth_devices WHERE user_id = $1 AND kind = 'webauthn'`, [req.user.id]);
    if (!allow.length) throw bad('No passkey is set up for this account. Use the email code.');
    const options = await wa.generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: allow.map((x) => ({ id: x.credential_id, transports: x.transports })) });
    return { options, challengeId: await saveChallenge(req.user.id, 'wa-step', options.challenge) };
  }));
  r.post('/step-up/webauthn/verify', requireAuth, h(async (req, res) => {
    const ch = await takeChallenge(req.body.challengeId, 'wa-step');
    if (ch.user_id !== req.user.id) throw forbidden();
    const resp = req.body.response || {};
    const d = await db.one(`SELECT * FROM auth_devices WHERE credential_id = $1 AND kind = 'webauthn' AND user_id = $2`, [String(resp.id || ''), req.user.id]);
    if (!d) throw unauthorized('This passkey is not registered for this account.');
    const { rpID, origin } = rp();
    let result;
    try {
      result = await wa.verifyAuthenticationResponse({ response: resp, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: d.credential_id, publicKey: new Uint8Array(Buffer.from(d.public_key, 'base64')), counter: Number(d.counter), transports: d.transports } });
    } catch (e) { guard.fail(req, 'passkey'); throw unauthorized('Fingerprint/passkey check failed. Please try again.'); }
    if (!result.verified) throw unauthorized('Fingerprint/passkey check failed.');
    await db.q('UPDATE auth_devices SET counter = $2, last_used_at = now() WHERE id = $1', [d.id, result.authenticationInfo.newCounter]);
    return steppedUp(req, 'passkey', res);
  }));

  r.get('/sessions', requireAuth, h(async (req) => {
    const rows = await db.many(`SELECT id, method, device_name, ip, user_agent, created_at, last_seen_at FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY last_seen_at DESC`, [req.user.id]);
    return rows.map((s) => ({ ...s, current: s.id === req.session.id }));
  }));

  r.delete('/sessions/:id', requireAuth, h(async (req) => {
    await db.q('DELETE FROM sessions WHERE id = $1 AND user_id = $2', [v.id(req.params.id), req.user.id]);
    return { ok: true };
  }));

  r.post('/logout', h(async (req, res) => {
    if (req.session) await db.q('DELETE FROM sessions WHERE id = $1', [req.session.id]);
    clearCookie(res);
    return { ok: true };
  }));

  r.post('/logout-all', requireAuth, h(async (req, res) => {
    await db.q('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [req.user.id, req.session.id]);
    const td = await trustedRow(req);
    await db.q('DELETE FROM trusted_devices WHERE user_id = $1 AND id <> $2', [req.user.id, td && Number(td.user_id) === Number(req.user.id) ? td.id : 0]);
    await rotate(req, res);
    await activity.log(req, 'auth.logout.others', '', '', null);
    return { ok: true };
  }));

  return r;
};
