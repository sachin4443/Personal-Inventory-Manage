'use strict';
const nodemailer = require('nodemailer');
const settings = require('./settings');
const { decrypt } = require('../lib/security');
const { AppError } = require('../lib/errors');

let cfg = null;
const outbox = []; // MAIL_TRANSPORT=memory (tests)

function init(config) { cfg = config; }

async function smtpConfig() {
  const s = await settings.get('smtp');
  if (s && s.host) {
    return { host: s.host, port: Number(s.port) || 587, secure: !!s.secure, user: s.user, pass: decrypt(s.passEnc, cfg.secretKey), fromName: s.fromName, from: s.from };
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

/** Simple branded HTML email. */
async function layout(title, bodyHtml) {
  const s = await settings.all();
  const primary = s.theme.primary || '#1F4FD8';
  const logo = `${cfg.publicUrl}/brand/icon-192.png?v=${s.branding.logoVersion || 0}`;
  return `<!doctype html><html><body style="margin:0;background:#f3f5f9;font-family:Segoe UI,Arial,sans-serif;color:#1b1f24">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0"><tr><td align="center">
  <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e3e7ee">
   <tr><td style="background:${primary};padding:18px 24px;color:#fff;font-size:18px;font-weight:700">
     <img src="${esc(logo)}" width="36" height="36" alt="" style="vertical-align:middle;border-radius:8px;margin-right:10px">${esc(s.branding.appName)}</td></tr>
   <tr><td style="padding:24px"><h2 style="margin:0 0 12px;font-size:20px">${esc(title)}</h2>${bodyHtml}</td></tr>
   <tr><td style="padding:14px 24px;background:#f8f9fb;color:#6b7280;font-size:12px">${esc(s.branding.appName)} · ${esc(cfg.publicUrl)}</td></tr>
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

async function send({ to, subject, html, text, smtpOverride, attachments }) {
  if (cfg.mailTransport === 'memory') {
    outbox.push({ to, subject, html, text, attachments, at: new Date() });
    return { messageId: 'memory-' + outbox.length };
  }
  const s = smtpOverride || await smtpConfig();
  if (!s.host || !s.user || !s.pass) throw new AppError(503, 'MAIL_NOT_CONFIGURED', 'Email (SMTP) is not set up yet. The admin can add it in Admin → Email (SMTP).');
  const transport = transportFor(s, !!smtpOverride);
  const brand = (await settings.get('branding')).appName;
  const fromAddr = s.from || s.user;
  const t0 = Date.now();
  try {
    const r = await transport.sendMail({ from: { name: s.fromName || brand, address: fromAddr }, to, subject, html, text, attachments });
    const ms = Date.now() - t0;
    if (ms > 1500) console.log(`[mail] sent in ${ms} ms`);
    return r;
  } catch (e) {
    dropTransport(s);
    console.error('[mail] send failed:', e.message);
    throw new AppError(502, 'MAIL_FAILED', 'The email could not be sent. Please check the SMTP settings. (' + String(e.message).slice(0, 160) + ')');
  }
}

async function sendOtp(to, code, purpose, minutes) {
  const what = purpose === 'register' ? 'create your account' : purpose === 'verify' ? 'confirm this change' : purpose === 'step-up' ? 'confirm it is you before a sensitive change' : 'sign in';
  const html = await layout('Your verification code', `<p style="margin:0 0 16px">Use this code to ${what}:</p>
    <div style="font-size:34px;letter-spacing:10px;font-weight:800;background:#f3f5f9;border-radius:10px;padding:14px 0;text-align:center">${esc(code)}</div>
    <p style="color:#6b7280;font-size:13px;margin:16px 0 0">The code expires in ${minutes} minutes. If you did not ask for it, you can ignore this email.</p>`);
  return send({ to, subject: `${code} is your verification code`, html, text: `Your verification code is ${code}. It expires in ${minutes} minutes.` });
}

module.exports = { init, send, sendOtp, layout, esc, isConfigured, smtpConfig, outbox };
