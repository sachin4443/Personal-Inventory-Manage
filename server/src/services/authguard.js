'use strict';
/* Sign-in protection shared by the auth routes: throw-away email domains, the optional Cloudflare Turnstile check,
   a hidden "honeypot" field for bots, and alerts to the site admins when someone keeps failing. */
const db = require('../db');
const settings = require('./settings');
const { decrypt } = require('../lib/security');
const { bad, forbidden } = require('../lib/errors');

// common throw-away inbox services (the admin can turn this check off in Admin → Sign-in rules)
const DISPOSABLE = new Set(('mailinator.com guerrillamail.com guerrillamail.net guerrillamailblock.com sharklasers.com grr.la 10minutemail.com 10minutemail.net '
  + 'tempmail.com temp-mail.org temp-mail.io tempmail.net tempmailo.com tempr.email tempail.com throwawaymail.com yopmail.com yopmail.net yopmail.fr '
  + 'getnada.com nada.email dispostable.com maildrop.cc mailnesia.com trashmail.com trashmail.net trashmail.de mintemail.com mohmal.com '
  + 'fakeinbox.com fakemail.net emailondeck.com spamgourmet.com mailcatch.com moakt.com burnermail.io inboxkitten.com mail.tm mail.gw '
  + 'tmail.ws tmpmail.org tmpmail.net emailfake.com 33mail.com spambox.us discard.email mytemp.email luxusmail.org 1secmail.com 1secmail.net '
  + 'mailpoof.com anonbox.net harakirimail.com mailsac.com tempinbox.com instantemailaddress.com dropmail.me minuteinbox.com').split(/\s+/));

async function checkEmailDomain(email) {
  const a = await settings.get('auth');
  if (a.blockDisposable === false) return;
  const d = String(email).split('@')[1] || '';
  if (DISPOSABLE.has(d.toLowerCase())) throw bad('Please use your own email address (throw-away inboxes are not accepted).');
}

/** A hidden form field people never see or fill in; bots that fill every field are refused quietly. */
function honeypot(body) { if (body && (body.website || body.hp)) throw bad('Please try again.'); }

/** Cloudflare Turnstile, only when the admin added both keys (Admin → Sign-in rules). The visitor's IP is not sent. */
async function turnstile(req, secretKey) {
  const a = await settings.get('auth');
  if (!a.turnstileSiteKey || !a.turnstileSecretEnc) return;
  const token = String((req.body && req.body.turnstile) || '');
  if (!token || token.length > 2048) throw forbidden('Please complete the "I am human" check.');
  const secret = decrypt(a.turnstileSecretEnc, secretKey);
  if (!secret) return; // a key that cannot be read must not lock everyone out
  let ok = false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token }), signal: AbortSignal.timeout(8000)
    });
    ok = !!(await r.json()).success;
  } catch (e) { ok = true; console.warn('[turnstile] check unavailable, allowed:', e.message); } // Cloudflare down: do not block sign-ups
  if (!ok) throw forbidden('The "I am human" check failed. Please try again.');
}

/* Failures per network: many wrong codes / PINs / passkeys from one IP within 15 minutes alerts the site admins
   (at most once an hour for the same reason). Nothing secret is stored or sent: only the kind and the IP. */
const fails = new Map(); const alerted = new Map();
const FAIL_LIMIT = 20;
function fail(req, kind) {
  const now = Date.now(); const key = String(req.ip || '');
  let b = fails.get(key);
  if (!b || b.reset < now) { b = { n: 0, reset: now + 15 * 60e3 }; fails.set(key, b); }
  b.n++;
  if (fails.size > 20000) for (const [k, v] of fails) if (v.reset < now) fails.delete(k);
  if (b.n === FAIL_LIMIT) alert(`many-fails:${key}`, 'Many failed sign-ins', `${FAIL_LIMIT} failed sign-in attempts (${kind}) from one network (${key}) in 15 minutes. If this was not you, nothing needs doing: the attempts are being slowed down and locked out.`);
}
async function alert(key, title, body) {
  const now = Date.now();
  if ((alerted.get(key) || 0) > now - 60 * 60e3) return;
  alerted.set(key, now);
  console.warn('[security]', title, '-', body);
  try {
    await db.q(`INSERT INTO notifications(user_id, business_id, title, body, link)
      SELECT id, NULL, $1, $2, '/admin' FROM users WHERE is_admin AND status = 'active'`, [title, String(body).slice(0, 500)]);
  } catch (e) { /* alerts are best effort */ }
}
function reset() { fails.clear(); alerted.clear(); }

module.exports = { checkEmailDomain, honeypot, turnstile, fail, alert, reset, DISPOSABLE };
