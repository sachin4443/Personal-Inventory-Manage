'use strict';
const nodemailer = require('nodemailer');
const wordmark = require('../lib/wordmark');
const settings = require('./settings');
const { decrypt } = require('../lib/security');
const { AppError } = require('../lib/errors');

let cfg = null;
const outbox = []; // MAIL_TRANSPORT=memory (tests)

function init(config) { cfg = config; }

async function smtpConfig() {
  const s = await settings.get('smtp');
  if (s && s.host) {
    return { host: s.host, port: Number(s.port) || 587, secure: !!s.secure, user: s.user, pass: decrypt(s.passEnc, cfg.secretKey), fromName: s.fromName, from: s.from, replyTo: s.replyTo || '' };
  }
  return { ...cfg.smtp };
}

async function isConfigured() {
  if (cfg.mailTransport === 'memory') return true;
  const s = await smtpConfig();
  return !!(s.host && s.user && s.pass);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Simple branded HTML email. plain: no logo image (verification codes: fewer images and links = fewer spam points). */
async function layout(title, bodyHtml, { plain = false } = {}) {
  const s = await settings.all();
  const primary = s.theme.primary || '#1F4FD8';
  const logo = plain ? '' : `${cfg.publicUrl}/brand/icon-192.png?v=${s.branding.logoVersion || 0}`;
  return `<!doctype html><html><body style="margin:0;background:#f3f5f9;font-family:Segoe UI,Arial,sans-serif;color:#1b1f24">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0"><tr><td align="center">
  <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e3e7ee">
   <tr><td style="background:${primary};padding:18px 24px;color:#fff;font-size:18px;font-weight:700">
     ${logo ? `<img src="${esc(logo)}" width="36" height="36" alt="" style="vertical-align:middle;border-radius:8px;margin-right:10px">` : ''}${wordmark.html(s.branding.appName, { size: 24, word: '#ffffff', num: wordmark.GOLD_LIGHT })}</td></tr>
   <tr><td style="padding:24px"><h2 style="margin:0 0 12px;font-size:20px">${esc(title)}</h2>${bodyHtml}</td></tr>
   <tr><td style="padding:14px 24px;background:#f8f9fb;color:#6b7280;font-size:12px">${wordmark.html(s.branding.appName, { size: 16 })} · ${esc(cfg.publicUrl)}</td></tr>
  </table></td></tr></table></body></html>`;
}

/* One open connection to the mail server, used again for the next email: a new connection, TLS and login for every
   email cost 1–3 seconds with Gmail, which is what people waited for after "Send code". A connection unused for a
   while is closed by the mail server and opened again on the next email; new SMTP settings get a new one. */
const pools = new Map();
const keyOf = (s) => [s.host, s.port, !!s.secure, s.user, String(s.pass || '').length, require('crypto').createHash('sha256').update(String(s.pass || '')).digest('hex').slice(0, 12)].join('|');
function transportFor(s, oneOff) {
  const opts = { host: s.host, port: s.port, secure: s.secure, auth: { user: s.user, pass: String(s.pass).replace(/\s+/g, '') },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000 };
  if (oneOff) return nodemailer.createTransport(opts); // "Send test email" with settings not saved yet
  const k = keyOf(s);
  let t = pools.get(k);
  if (!t) {
    for (const [old, tr] of pools) { try { tr.close(); } catch (e) { /* ignore */ } pools.delete(old); } // the settings changed
    t = nodemailer.createTransport({ ...opts, pool: true, maxConnections: 2, maxMessages: 100 });
    pools.set(k, t);
  }
  return t;
}
function dropTransport(s) { const k = keyOf(s); const t = pools.get(k); if (t) { try { t.close(); } catch (e) { /* ignore */ } pools.delete(k); } }

/* ---------------- sending: retries, a retry queue, a log, and addresses not to mail again ----------------
   - every email is tried up to 3 times at once (short waits) when the mail service answers "try later";
   - a verification code that still fails gives the person a clear error (they can ask for a new code);
   - any other email that still fails goes into mail_queue and is tried again by the scheduler (up to 6 times over ~4 hours);
   - an address that bounced or complained (bounce webhook) gets no more emails, except verification codes;
   - every send, failure, queue and bounce is written to mail_log (Admin → Email shows it); repeated failures ring the
     site admins' bell, at most once an hour. */
const db = () => require('../db');
const TRANSIENT = /ETIMEDOUT|ECONNRESET|ECONNREFUSED|ESOCKET|EAI_AGAIN|ENOTFOUND|timeout|Greeting never received|Connection closed/i;
const transient = (e) => (e && (Number(e.responseCode) >= 400 && Number(e.responseCode) < 500)) || TRANSIENT.test(String((e && (e.code || '')) + ' ' + (e && e.message)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const firstAddr = (to) => String(to || '').split(',')[0].trim().toLowerCase();

async function log(row) {
  try {
    await db().q(`INSERT INTO mail_log (to_addr, subject, kind, status, attempts, error, message_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [String(row.to || '').slice(0, 300), String(row.subject || '').slice(0, 200), row.kind || 'mail', row.status, row.attempts || 1, String(row.error || '').slice(0, 300), String(row.messageId || '').slice(0, 200)]);
  } catch (e) { /* the log never stops an email */ }
}
let lastAlert = 0;
async function alertAdmins(msg) {
  if (Date.now() - lastAlert < 3600e3) return;
  lastAlert = Date.now();
  try {
    await db().q(`INSERT INTO notifications(user_id, title, body, link) SELECT id, 'Emails are failing', $1, '/admin?tab=email' FROM users WHERE is_admin`, [String(msg).slice(0, 400)]);
  } catch (e) { /* ignore */ }
}
async function suppressed(to) {
  try { return !!await db().one('SELECT 1 FROM mail_suppress WHERE email = $1', [firstAddr(to)]); } catch (e) { return false; }
}

/** One delivery attempt (with up to 3 tries for "try later" answers). Throws the last error. */
async function deliver(s, msg, oneOff) {
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const transport = transportFor(s, oneOff);
    const t0 = Date.now();
    try {
      const r = await transport.sendMail(msg);
      const ms = Date.now() - t0;
      if (ms > 1500) console.log(`[mail] sent in ${ms} ms`);
      return { r, attempts: attempt };
    } catch (e) {
      lastErr = e;
      dropTransport(s);
      if (oneOff || !transient(e) || attempt === 3) break;
      await wait(attempt === 1 ? 800 : 2500);
    }
  }
  lastErr.attempts = lastErr.attempts || 3;
  throw lastErr;
}

async function send({ to, subject, html, text, smtpOverride, attachments, kind = 'mail', queue = true, headers }) {
  if (cfg.mailTransport === 'memory') {
    if (kind !== 'otp' && await suppressed(to)) { await log({ to, subject, kind, status: 'skipped', error: 'address bounced or complained before' }); return { skipped: true }; }
    outbox.push({ to, subject, html, text, attachments, kind, headers, at: new Date() });
    await log({ to, subject, kind, status: 'sent', messageId: 'memory-' + outbox.length });
    return { messageId: 'memory-' + outbox.length };
  }
  const s = smtpOverride || await smtpConfig();
  if (!s.host || !s.user || !s.pass) throw new AppError(503, 'MAIL_NOT_CONFIGURED', 'Email (SMTP) is not set up yet. The admin can add it in Admin → Email (SMTP).');
  if (kind !== 'otp' && !smtpOverride && await suppressed(to)) { await log({ to, subject, kind, status: 'skipped', error: 'address bounced or complained before' }); return { skipped: true }; }
  const brand = (await settings.get('branding')).appName;
  const fromAddr = s.from || s.user;
  const h = { ...(headers || {}) };
  // a way to say "stop" on every email except verification codes (they are only sent when the person asks)
  if (kind !== 'otp' && s.replyTo) h['List-Unsubscribe'] = [h['List-Unsubscribe'], `<mailto:${s.replyTo}?subject=unsubscribe>`].filter(Boolean).join(', ');
  if (kind === 'otp') delete h['List-Unsubscribe'];
  const msg = { from: { name: s.fromName || brand, address: fromAddr }, to, subject, html, text, attachments, headers: h, ...(s.replyTo ? { replyTo: s.replyTo } : {}) };
  try {
    const { r, attempts } = await deliver(s, msg, !!smtpOverride);
    await log({ to, subject, kind, status: 'sent', attempts, messageId: r && r.messageId });
    return r;
  } catch (e) {
    console.error('[mail] send failed:', e.message);
    await log({ to, subject, kind, status: 'failed', attempts: e.attempts || 1, error: e.message });
    await alertAdmins(`An email to ${firstAddr(to)} could not be sent: ${String(e.message).slice(0, 160)}`);
    // anything but a code or a settings test: keep it and try again later
    const size = (attachments || []).reduce((n, a) => n + (a && a.content ? Buffer.byteLength(a.content) : 0), 0);
    if (kind !== 'otp' && !smtpOverride && queue && size < 4e6) {
      await queueMail({ to, subject, html, text, kind, headers, attachments: (attachments || []).map((a) => ({ ...a, content: a.content ? Buffer.from(a.content).toString('base64') : undefined, encoding: a.content ? 'base64' : undefined })) }, e.message);
      return { queued: true };
    }
    throw new AppError(502, 'MAIL_FAILED', 'The email could not be sent. Please check the SMTP settings. (' + String(e.message).slice(0, 160) + ')');
  }
}

async function queueMail(payload, err) {
  try {
    await db().q(`INSERT INTO mail_queue (payload, last_error, next_at) VALUES ($1, $2, now() + interval '2 minutes')`, [payload, String(err || '').slice(0, 300)]);
    await log({ to: payload.to, subject: payload.subject, kind: payload.kind, status: 'queued', error: err });
  } catch (e) { console.error('[mail] could not queue:', e.message); }
}

const BACKOFF_MIN = [2, 5, 15, 30, 60, 120];
/** Scheduler: tries queued emails that are due again. */
async function flushQueue(max = 20) {
  if (cfg.mailTransport === 'memory') return 0;
  let rows = [];
  try { rows = await db().many(`SELECT * FROM mail_queue WHERE done_at IS NULL AND next_at <= now() ORDER BY next_at LIMIT ${max}`); } catch (e) { return 0; }
  let sent = 0;
  for (const q of rows) {
    const p = q.payload;
    const s = await smtpConfig();
    if (!s.host || !s.user || !s.pass) break;
    const msg = { from: { name: s.fromName || (await settings.get('branding')).appName, address: s.from || s.user }, to: p.to, subject: p.subject, html: p.html, text: p.text,
      headers: p.headers || {}, attachments: (p.attachments || []).map((a) => ({ ...a, content: a.content ? Buffer.from(a.content, 'base64') : undefined, encoding: undefined })),
      ...(s.replyTo ? { replyTo: s.replyTo } : {}) };
    try {
      const { r } = await deliver(s, msg, false);
      await db().q('UPDATE mail_queue SET done_at = now(), attempts = attempts + 1 WHERE id = $1', [q.id]);
      await log({ to: p.to, subject: p.subject, kind: p.kind, status: 'sent', attempts: q.attempts + 1, messageId: r && r.messageId });
      sent++;
    } catch (e) {
      const n = q.attempts + 1;
      if (n >= BACKOFF_MIN.length) {
        await db().q('UPDATE mail_queue SET done_at = now(), attempts = $2, last_error = $3 WHERE id = $1', [q.id, n, String(e.message).slice(0, 300)]);
        await log({ to: p.to, subject: p.subject, kind: p.kind, status: 'failed', attempts: n, error: 'gave up: ' + e.message });
        await alertAdmins(`Gave up on an email to ${firstAddr(p.to)} after ${n} tries: ${String(e.message).slice(0, 140)}`);
      } else {
        await db().q(`UPDATE mail_queue SET attempts = $2, last_error = $3, next_at = now() + ($4 || ' minutes')::interval WHERE id = $1`, [q.id, n, String(e.message).slice(0, 300), String(BACKOFF_MIN[n])]);
      }
    }
  }
  return sent;
}

async function sendOtp(to, code, purpose, minutes) {
  const what = purpose === 'register' ? 'create your account' : purpose === 'verify' ? 'confirm this change' : purpose === 'step-up' ? 'confirm it is you before a sensitive change' : 'sign in';
  const brand = (await settings.get('branding')).appName;
  const html = await layout('Your verification code', `<p style="margin:0 0 16px">Use this code to ${what}:</p>
    <div style="font-size:34px;letter-spacing:10px;font-weight:800;background:#f3f5f9;border-radius:10px;padding:14px 0;text-align:center">${esc(code)}</div>
    <p style="color:#6b7280;font-size:13px;margin:16px 0 0">The code expires in ${minutes} minutes. Never share it with anyone – ${esc(brand)} will never ask you for it. If you did not ask for it, you can ignore this email.</p>`, { plain: true });
  return send({ to, kind: 'otp', subject: `Your ${brand} verification code`,
    html, text: `Your ${brand} verification code is ${code}\n\nUse it to ${what}. It expires in ${minutes} minutes.\nNever share this code with anyone. If you did not ask for it, you can ignore this email.` });
}

module.exports = { init, send, sendOtp, layout, esc, isConfigured, smtpConfig, outbox, flushQueue, log };
