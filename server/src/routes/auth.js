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
const { COOKIE, requireAuth, limit } = require('../middleware');
const settings = require('../services/settings');
const mailer = require('../services/mailer');
const activity = require('../services/activity');
const biz = require('../services/business');
const partners = require('../services/partners');

module.exports = function authRoutes(cfg) {
  const r = express.Router();
  const rp = () => { const u = new URL(cfg.publicUrl); return { rpID: u.hostname, origin: u.origin }; };
  const otpHash = (email, code) => sha256(`${email}:${code}:${cfg.secretKey}`);

  /** days = 0: a session cookie, which the browser drops when it is closed. */
  function setCookie(res, token, days) {
    const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
    if (days) parts.push(`Max-Age=${days * 86400}`);
    if (cfg.cookieSecure) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  }
  function clearCookie(res) {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cfg.cookieSecure ? '; Secure' : ''}`);
  }

  async function startSession(req, res, user, method) {
    const a = await settings.get('auth');
    const days = Math.max(1, Math.min(365, Number(a.sessionDays) || 60));
    // "Keep me signed in" (ticked on the sign-in screen): a lasting cookie; otherwise it ends with the browser / app
    const remember = req.headers['x-remember'] === '1' || (req.body && req.body.remember === true);
    const token = randomToken(32);
    await db.q(`INSERT INTO sessions(user_id, token_hash, method, device_name, ip, user_agent, expires_at, remember)
      VALUES ($1,$2,$3,$4,$5,$6, now() + ($7 || ' days')::interval, $8)`, [
      user.id, sha256(token), method, v.str(req.body && req.body.deviceName, { max: 80 }) || guessDevice(req),
      String(req.ip || '').slice(0, 64), String(req.headers['user-agent'] || '').slice(0, 300), String(remember ? days : 1), remember]);
    await db.q('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
    setCookie(res, token, remember ? days : 0);
    await activity.log({ ...req, user }, 'auth.login', method, '', null);
    return me(user.id);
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

  async function me(userId) {
    // four independent look-ups at the same time (they were one after the other)
    const [u, businesses, devices, partner] = await Promise.all([
      db.one('SELECT id, email, username, avatar_version, name, phone, address, is_admin, (is_admin OR ai_enabled) AS ai, account_type, theme_mode, email_reminders, current_business_id, pin_hash IS NOT NULL AS has_pin, (pin_hash IS NOT NULL AND pin_len < 6) AS pin_upgrade, created_at FROM users WHERE id = $1', [userId]),
      biz.membershipsOf(userId),
      db.many('SELECT id, kind, name, created_at, last_used_at FROM auth_devices WHERE user_id = $1 ORDER BY id', [userId]),
      partners.mine(userId)
    ]);
    const current = businesses.find((b) => b.id === u.current_business_id) || businesses[0] || null;
    u.avatar_url = u.avatar_version ? `/api/auth/avatar/${u.id}?v=${u.avatar_version}` : null;
    return { user: u, businesses, business: current, role: current ? current.role : null, devices, partner };
  }

  function checkPin(pin) {
    if (!/^\d{6}$/.test(pin)) throw bad('The PIN must be 6 digits.');
    if (/^(\d)\1+$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) throw bad('This PIN is too easy to guess. Choose another.');
    return pin;
  }

  async function findUser(email) { return db.one('SELECT * FROM users WHERE email = $1', [email]); }

  /** Sign-in with the email or the username: returns the email (a username is looked up). */
  async function loginEmail(raw) {
    const x = String(raw || '').trim();
    if (x.includes('@')) return v.email(x);
    if (!/^[A-Za-z0-9._]{3,30}$/.test(x)) throw bad('Enter your email or username.');
    const u = await db.one('SELECT email FROM users WHERE lower(username) = lower($1)', [x]);
    if (!u) throw notFound('No account with this username. Use your email.');
    return u.email;
  }
  const maskEmail = (e) => { const [l, d] = e.split('@'); return (l.length > 2 ? l[0] + '*'.repeat(Math.min(6, l.length - 2)) + l.slice(-1) : l[0] + '*') + '@' + d; };

  /* ---------------- Email OTP: register + sign in ---------------- */

  r.post('/otp/send', h(async (req) => {
    const purpose = v.oneOf(req.body.purpose, ['login', 'register'], { field: 'purpose', def: 'login' });
    const email = purpose === 'login' ? await loginEmail(req.body.email) : v.email(req.body.email);
    limit(req, 'otp-ip:' + req.ip, 30, 15 * 60e3);
    limit(req, 'otp-mail:' + email, 6, 15 * 60e3, 'Too many codes were sent to this email. Please wait 15 minutes.');
    const a = await settings.get('auth');
    const user = await findUser(email);
    const payload = {};
    if (purpose === 'login') {
      if (!user) throw notFound('No account with this email. Please register first.');
      if (user.status !== 'active') throw forbidden('This account is disabled. Please contact the admin.');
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
    const last = await db.one(`SELECT created_at FROM otp_codes WHERE email = $1 AND purpose = $2 ORDER BY id DESC LIMIT 1`, [email, purpose]);
    if (last && Date.now() - new Date(last.created_at).getTime() < 60e3) throw tooMany('Please wait 60 seconds before asking for a new code.');
    const code = randomCode(6);
    const minutes = Math.max(3, Math.min(30, Number(a.otpMinutes) || 10));
    await db.q(`UPDATE otp_codes SET consumed_at = now() WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL`, [email, purpose]);
    await db.q(`INSERT INTO otp_codes(email, purpose, code_hash, payload, expires_at) VALUES ($1,$2,$3,$4, now() + ($5 || ' minutes')::interval)`,
      [email, purpose, otpHash(email, code), payload, String(minutes)]);
    await mailer.sendOtp(email, code, purpose, minutes);
    return { sent: true, minutes, resendAfter: 60, to: String(req.body.email || '').includes('@') ? email : maskEmail(email) };
  }));

  r.post('/otp/verify', h(async (req, res) => {
    const purpose = v.oneOf(req.body.purpose, ['login', 'register'], { field: 'purpose', def: 'login' });
    const email = purpose === 'login' ? await loginEmail(req.body.email) : v.email(req.body.email);
    const code = String(req.body.code || '').replace(/\D/g, '');
    if (code.length !== 6) throw bad('Enter the 6-digit code.');
    limit(req, 'otpv-ip:' + req.ip, 60, 15 * 60e3);
    const otp = await db.one(`SELECT * FROM otp_codes WHERE email = $1 AND purpose = $2 AND consumed_at IS NULL ORDER BY id DESC LIMIT 1`, [email, purpose]);
    if (!otp || new Date(otp.expires_at) < new Date()) throw bad('The code has expired. Please ask for a new one.');
    if (otp.attempts >= 5) throw tooMany('Too many wrong codes. Please ask for a new one.');
    if (!safeEqual(otp.code_hash, otpHash(email, code))) {
      await db.q('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1', [otp.id]);
      throw bad(`Wrong code. ${Math.max(0, 4 - otp.attempts)} attempt(s) left.`);
    }
    await db.q('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [otp.id]);
    let user;
    if (purpose === 'register') {
      user = await db.tx(async (c) => {
        if (await c.one('SELECT 1 FROM users WHERE email = $1', [email])) throw conflict('This email is already registered. Please sign in.');
        const first = Number((await c.one('SELECT count(*)::int AS n FROM users')).n) === 0;
        const customer = !first && otp.payload.accountType === 'customer';
        // customer accounts get email updates (new stock, wishlist price drops, offers) from the start; off in My account
        const u = await c.one(`INSERT INTO users(email, name, phone, is_admin, account_type, marketing_consent, marketing_consent_at) VALUES ($1,$2,$3,$4,$5,$6,CASE WHEN $6 THEN now() END) RETURNING *`,
          [email, otp.payload.name || '', otp.payload.phone || '', first, customer ? 'customer' : 'business', customer]);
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
    const user = await db.tx(async (c) => {
      if (await c.one('SELECT 1 FROM users WHERE email = $1', [email])) throw conflict('This email already has an account. Sign in with your PIN or an email code.');
      if (Number((await c.one('SELECT count(*)::int AS n FROM users')).n) === 0) throw forbidden('The site is not set up yet.');
      return c.one(`INSERT INTO users(email, name, phone, address, pin_hash, pin_len, is_admin, account_type, marketing_consent, marketing_consent_at)
        VALUES ($1,$2,$3,$4,$5,CASE WHEN $5::text IS NULL THEN NULL ELSE 6 END,false,'customer',$6,CASE WHEN $6 THEN now() END) RETURNING *`,
        [email, name, phone, address, pin ? hashPin(pin) : null, req.body.marketingConsent === false ? false : true]);
    });
    await activity.log({ ...req, user }, 'auth.register', email, 'shop customer, no email code', null);
    return startSession(req, res, user, 'signup');
  }));

  /* ---------------- PIN ---------------- */

  r.post('/pin/login', h(async (req, res) => {
    const email = await loginEmail(req.body.email);
    const pin = String(req.body.pin || '');
    limit(req, 'pin-ip:' + req.ip, 30, 15 * 60e3);
    const a = await settings.get('auth');
    if (!a.allowPin) throw forbidden('PIN sign-in is turned off by the admin.');
    const user = await findUser(email);
    if (!user || !user.pin_hash || user.status !== 'active') throw bad('PIN sign-in is not set up for this email. Use the email code.');
    if (user.pin_locked_until && new Date(user.pin_locked_until) > new Date()) throw tooMany('Too many wrong PINs. Try again later or use the email code.');
    if (!verifyPin(pin, user.pin_hash)) {
      const failed = user.pin_failed + 1;
      await db.q(`UPDATE users SET pin_failed = $2, pin_locked_until = CASE WHEN $3 THEN now() + interval '15 minutes' ELSE NULL END WHERE id = $1`, [user.id, failed >= 5 ? 0 : failed, failed >= 5]);
      await activity.log({ ...req, user }, 'auth.pin.failed', email, '', null);
      throw bad(failed >= 5 ? 'Too many wrong PINs. PIN sign-in is locked for 15 minutes.' : `Wrong PIN. ${5 - failed} attempt(s) left.`);
    }
    await db.q('UPDATE users SET pin_failed = 0, pin_locked_until = NULL, pin_len = $2 WHERE id = $1', [user.id, pin.length]);
    return startSession(req, res, user, 'pin');
  }));

  r.post('/pin', requireAuth, h(async (req) => {
    const pin = checkPin(String(req.body.pin || ''));
    const u = await db.one('SELECT pin_hash FROM users WHERE id = $1', [req.user.id]);
    // "Forgot PIN": just signed in with the email code, so the old PIN is not needed
    const freshOtp = req.session && req.session.method === 'otp' && req.session.createdAt && Date.now() - new Date(req.session.createdAt).getTime() < 15 * 60 * 1000;
    if (u.pin_hash && !freshOtp) {
      if (!verifyPin(String(req.body.currentPin || ''), u.pin_hash)) throw bad('Enter your current PIN correctly to change it.');
    }
    await db.q('UPDATE users SET pin_hash = $2, pin_len = 6, pin_failed = 0, pin_locked_until = NULL WHERE id = $1', [req.user.id, hashPin(pin)]);
    await activity.log(req, 'auth.pin.set', '', '', null);
    return { hasPin: true };
  }));

  r.delete('/pin', requireAuth, h(async (req) => {
    await db.q('UPDATE users SET pin_hash = NULL, pin_failed = 0, pin_locked_until = NULL WHERE id = $1', [req.user.id]);
    await activity.log(req, 'auth.pin.removed', '', '', null);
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
    return { deviceId: d.id, secret, email: req.user.email };
  }));

  r.post('/device/login', h(async (req, res) => {
    limit(req, 'dev-ip:' + req.ip, 30, 15 * 60e3);
    const id = v.id(req.body.deviceId, 'device');
    const secret = String(req.body.secret || '');
    const d = await db.one(`SELECT d.*, u.status FROM auth_devices d JOIN users u ON u.id = d.user_id WHERE d.id = $1 AND d.kind = 'android'`, [id]);
    if (!d || !/^[a-f0-9]{64}$/.test(secret) || !safeEqual(d.secret_hash, sha256(secret))) throw unauthorized('This phone is no longer registered for fingerprint sign-in. Sign in with the email code.');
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

  r.post('/webauthn/register/verify', requireAuth, h(async (req) => {
    const ch = await takeChallenge(req.body.challengeId, 'wa-reg');
    if (ch.user_id !== req.user.id) throw forbidden();
    const { rpID, origin } = rp();
    let result;
    try {
      result = await wa.verifyRegistrationResponse({ response: req.body.response, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
    } catch (e) { throw bad('Fingerprint/passkey could not be verified: ' + e.message); }
    if (!result.verified) throw bad('Fingerprint/passkey could not be verified.');
    const cred = result.registrationInfo.credential;
    const name = v.str(req.body.name, { max: 80 }) || 'Passkey (' + guessDevice(req) + ')';
    await db.q(`INSERT INTO auth_devices(user_id, kind, name, credential_id, public_key, counter, transports) VALUES ($1,'webauthn',$2,$3,$4,$5,$6)`,
      [req.user.id, name, cred.id, Buffer.from(cred.publicKey).toString('base64'), cred.counter || 0, JSON.stringify(cred.transports || [])]);
    await activity.log(req, 'auth.passkey.added', name, '', null);
    return me(req.user.id);
  }));

  r.post('/webauthn/login/options', h(async (req) => {
    limit(req, 'wa-ip:' + req.ip, 30, 15 * 60e3);
    const { rpID } = rp();
    let allow = [];
    if (req.body.email) {
      const email = await loginEmail(req.body.email);
      allow = await db.many(`SELECT d.credential_id, d.transports FROM auth_devices d JOIN users u ON u.id = d.user_id WHERE u.email = $1 AND d.kind = 'webauthn'`, [email]);
      if (!allow.length) throw bad('No fingerprint/passkey is set up for this email in this browser. Use the email code.');
    }
    const options = await wa.generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: allow.map((x) => ({ id: x.credential_id, transports: x.transports })) });
    const challengeId = await saveChallenge(null, 'wa-auth', options.challenge);
    return { options, challengeId };
  }));

  r.post('/webauthn/login/verify', h(async (req, res) => {
    const ch = await takeChallenge(req.body.challengeId, 'wa-auth');
    const resp = req.body.response || {};
    const d = await db.one(`SELECT d.*, u.status FROM auth_devices d JOIN users u ON u.id = d.user_id WHERE d.credential_id = $1 AND d.kind = 'webauthn'`, [String(resp.id || '')]);
    if (!d) throw unauthorized('This passkey is not registered. Sign in with the email code.');
    if (d.status !== 'active') throw forbidden('This account is disabled.');
    const { rpID, origin } = rp();
    let result;
    try {
      result = await wa.verifyAuthenticationResponse({
        response: resp, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: d.credential_id, publicKey: new Uint8Array(Buffer.from(d.public_key, 'base64')), counter: Number(d.counter), transports: d.transports }
      });
    } catch (e) { throw unauthorized('Fingerprint/passkey check failed: ' + e.message); }
    if (!result.verified) throw unauthorized('Fingerprint/passkey check failed.');
    await db.q('UPDATE auth_devices SET counter = $2, last_used_at = now() WHERE id = $1', [d.id, result.authenticationInfo.newCounter]);
    return startSession(req, res, await db.one('SELECT * FROM users WHERE id = $1', [d.user_id]), 'passkey');
  }));

  r.delete('/devices/:id', requireAuth, h(async (req) => {
    const row = await db.one('DELETE FROM auth_devices WHERE id = $1 AND user_id = $2 RETURNING name', [v.id(req.params.id), req.user.id]);
    if (!row) throw notFound();
    await activity.log(req, 'auth.device.removed', row.name, '', null);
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
    fs.mkdirSync(avatarDir(), { recursive: true });
    fs.writeFileSync(avatarFile(req.user.id), buf);
    await db.q('UPDATE users SET avatar_version = avatar_version + 1 WHERE id = $1', [req.user.id]);
    return me(req.user.id);
  }));
  r.delete('/me/avatar', requireAuth, h(async (req) => {
    fs.rmSync(avatarFile(req.user.id), { force: true });
    await db.q('UPDATE users SET avatar_version = 0 WHERE id = $1', [req.user.id]);
    return me(req.user.id);
  }));
  r.get('/avatar/:id', requireAuth, (req, res) => {
    const f = avatarFile(req.params.id);
    if (!fs.existsSync(f)) return res.status(404).end();
    const head = fs.readFileSync(f).subarray(0, 12);
    res.type(head[0] === 0x89 ? 'png' : head.slice(8, 12).toString() === 'WEBP' ? 'webp' : 'jpeg');
    res.set('Cache-Control', 'private, max-age=31536000, immutable');
    res.sendFile(f);
  });

  /* ---------------- Session, profile ---------------- */

  r.get('/me', h(async (req) => (req.user ? me(req.user.id) : { user: null })));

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
  async function steppedUp(req, how) {
    await db.q('UPDATE sessions SET stepped_up_at = now() WHERE id = $1', [req.session.id]);
    await activity.log(req, 'auth.step_up', how, '', null);
    return { ok: true };
  }
  r.get('/step-up', requireAuth, h(async (req) => {
    const devices = await db.many(`SELECT kind, count(*)::int AS n FROM auth_devices WHERE user_id = $1 GROUP BY kind`, [req.user.id]);
    return { fresh: await require('../middleware').stepUpFresh(req), passkey: devices.some((d) => d.kind === 'webauthn'), fingerprint: devices.some((d) => d.kind === 'android'), email: maskEmail(req.user.email) };
  }));
  r.post('/step-up/otp/send', requireAuth, h(async (req) => {
    limit(req, 'stepup-mail:' + req.user.id, 6, 15 * 60e3, 'Too many codes were sent. Please wait 15 minutes.');
    const last = await db.one(`SELECT created_at FROM otp_codes WHERE email = $1 AND purpose = 'step-up' ORDER BY id DESC LIMIT 1`, [req.user.email]);
    if (last && Date.now() - new Date(last.created_at).getTime() < 60e3) throw tooMany('Please wait 60 seconds before asking for a new code.');
    const code = randomCode(6);
    await db.q(`UPDATE otp_codes SET consumed_at = now() WHERE email = $1 AND purpose = 'step-up' AND consumed_at IS NULL`, [req.user.email]);
    await db.q(`INSERT INTO otp_codes(email, purpose, code_hash, payload, expires_at) VALUES ($1,'step-up',$2,$3, now() + interval '10 minutes')`,
      [req.user.email, otpHash(req.user.email, code), { sessionId: req.session.id }]);
    await mailer.sendOtp(req.user.email, code, 'step-up', 10);
    return { sent: true, minutes: 10, resendAfter: 60, to: maskEmail(req.user.email) };
  }));
  r.post('/step-up/otp/verify', requireAuth, h(async (req) => {
    const code = String(req.body.code || '').replace(/\D/g, '');
    if (code.length !== 6) throw bad('Enter the 6-digit code.');
    const otp = await db.one(`SELECT * FROM otp_codes WHERE email = $1 AND purpose = 'step-up' AND consumed_at IS NULL ORDER BY id DESC LIMIT 1`, [req.user.email]);
    if (!otp || new Date(otp.expires_at) < new Date() || Number(otp.payload.sessionId) !== Number(req.session.id)) throw bad('The code has expired. Please ask for a new one.');
    if (otp.attempts >= 5) throw tooMany('Too many wrong codes. Please ask for a new one.');
    if (!safeEqual(otp.code_hash, otpHash(req.user.email, code))) {
      await db.q('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1', [otp.id]);
      throw bad(`Wrong code. ${Math.max(0, 4 - otp.attempts)} attempt(s) left.`);
    }
    await db.q('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [otp.id]);
    return steppedUp(req, 'email code');
  }));
  r.post('/step-up/device', requireAuth, h(async (req) => {
    limit(req, 'stepup-dev:' + req.user.id, 20, 15 * 60e3);
    const d = await db.one(`SELECT * FROM auth_devices WHERE id = $1 AND kind = 'android' AND user_id = $2`, [v.id(req.body.deviceId, 'device'), req.user.id]);
    const secret = String(req.body.secret || '');
    if (!d || !/^[a-f0-9]{64}$/.test(secret) || !safeEqual(d.secret_hash, sha256(secret))) throw unauthorized('Fingerprint on this phone is not set up for this account. Use the email code.');
    await db.q('UPDATE auth_devices SET last_used_at = now() WHERE id = $1', [d.id]);
    return steppedUp(req, 'fingerprint');
  }));
  r.post('/step-up/webauthn/options', requireAuth, h(async (req) => {
    const { rpID } = rp();
    const allow = await db.many(`SELECT credential_id, transports FROM auth_devices WHERE user_id = $1 AND kind = 'webauthn'`, [req.user.id]);
    if (!allow.length) throw bad('No passkey is set up for this account. Use the email code.');
    const options = await wa.generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: allow.map((x) => ({ id: x.credential_id, transports: x.transports })) });
    return { options, challengeId: await saveChallenge(req.user.id, 'wa-step', options.challenge) };
  }));
  r.post('/step-up/webauthn/verify', requireAuth, h(async (req) => {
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
    } catch (e) { throw unauthorized('Fingerprint/passkey check failed: ' + e.message); }
    if (!result.verified) throw unauthorized('Fingerprint/passkey check failed.');
    await db.q('UPDATE auth_devices SET counter = $2, last_used_at = now() WHERE id = $1', [d.id, result.authenticationInfo.newCounter]);
    return steppedUp(req, 'passkey');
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
    await activity.log(req, 'auth.logout.others', '', '', null);
    return { ok: true };
  }));

  return r;
};
