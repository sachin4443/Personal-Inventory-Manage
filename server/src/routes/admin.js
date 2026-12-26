'use strict';
/** Site admin: branding (name, logo), theme, email (SMTP), sign-in rules, users, system info. */
const { requireStepUp } = require('../middleware');
const express = require('express');
const fs = require('fs');
const path = require('path');
const os = require('os');
const multer = require('multer');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound } = require('../lib/errors');
const { requireAdmin } = require('../middleware');
const { encrypt, decrypt } = require('../lib/security');
const settings = require('../services/settings');
const mailer = require('../services/mailer');
const files = require('../services/files');
const activity = require('../services/activity');
const { BRAND_FILES } = require('../services/branding');
const { sniff } = require('./files');
const pkg = require('../../package.json');

function dirSize(p) {
  let total = 0;
  try {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const full = path.join(p, e.name);
      total += e.isDirectory() ? dirSize(full) : fs.statSync(full).size;
    }
  } catch (e) { /* ignore */ }
  return total;
}

/** The off-site copy folder: empty, or a full path on the server that is not inside the app's own folders. */
function backupCopyDir(x) {
  const p = String(x || '').trim();
  if (!p) return '';
  if (!path.isAbsolute(p) || p.length > 300) throw bad('Off-site copy folder: give a full path, for example D:\\369numis-backups');
  const r = path.resolve(p);
  const own = path.resolve(require('../services/files').abs('.'));
  if (r === own || r.startsWith(own + path.sep)) throw bad('Off-site copy folder must be outside the app\'s data folder – ideally on another disk or a cloud-drive folder.');
  try { fs.mkdirSync(r, { recursive: true }); fs.accessSync(r, fs.constants.W_OK); } catch (e) { throw bad('The server cannot write to that folder: ' + e.message); }
  return r;
}
module.exports = function adminRoutes(cfg) {
  const r = express.Router();
  r.use(requireAdmin);

  r.get('/settings', h(async () => {
    const s = await settings.all();
    const { passEnc, webhookSecretEnc, ...smtp } = s.smtp;
    const envSmtp = !s.smtp.host && !!cfg.smtp.host;
    return {
      branding: s.branding, loginLook: s.loginLook, theme: s.theme, presets: settings.THEME_PRESETS, auth: (({ turnstileSecretEnc, googleSecretEnc, ...a }) => ({ ...a, hasTurnstileSecret: !!turnstileSecretEnc, hasGoogleSecret: !!googleSecretEnc }))(s.auth), features: s.features, site: s.site,
      shops: await db.many(`SELECT id, name, shop_slug, shop_enabled FROM businesses ORDER BY id`),
      smtp: { ...smtp, hasPassword: !!passEnc, hasWebhookSecret: !!webhookSecretEnc, fromConfigFile: envSmtp, fileHost: envSmtp ? cfg.smtp.host : '', fileUser: envSmtp ? cfg.smtp.user : '' },
      mailConfigured: await mailer.isConfigured(),
      pendingPartners: Number((await db.one(`SELECT count(*)::int AS n FROM partner_requests WHERE status = 'pending'`)).n),
      planRequests: Number((await db.one(`SELECT count(*)::int AS n FROM plan_requests WHERE status = 'pending'`)).n)
    };
  }));

  r.put('/branding', h(async (req) => {
    const b = req.body || {};
    const out = await settings.set('branding', {
      appName: v.str(b.appName, { field: 'App name', max: 40, required: true }),
      shortName: v.str(b.shortName, { field: 'Short name', max: 16 }) || v.str(b.appName, { max: 16 }),
      tagline: v.str(b.tagline, { field: 'Tagline', max: 80 })
    });
    await activity.log(req, 'admin.branding', '', out.appName, null);
    return out;
  }));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: BRAND_FILES.length } });
  r.post('/branding/logo', upload.any(), h(async (req) => {
    const got = new Map((req.files || []).map((f) => [f.fieldname, f]));
    for (const need of ['logo.png', 'icon-512.png', 'icon-192.png']) if (!got.has(need)) throw bad('Upload is incomplete. Please choose the logo again.');
    const dir = files.dir('brand');
    fs.mkdirSync(dir, { recursive: true });
    for (const name of BRAND_FILES) {
      const f = got.get(name) || got.get('icon-192.png');
      if (!['image/png', 'image/jpeg'].includes(sniff(f.buffer))) throw bad('The logo must be a PNG or JPG image.');
      fs.writeFileSync(path.join(dir, name), f.buffer);
    }
    const cur = await settings.get('branding');
    const out = await settings.set('branding', { customLogo: true, logoVersion: (Number(cur.logoVersion) || 0) + 1 });
    await activity.log(req, 'admin.logo', '', 'custom logo uploaded', null);
    return out;
  }));

  r.delete('/branding/logo', h(async (req) => {
    const cur = await settings.get('branding');
    const out = await settings.set('branding', { customLogo: false, logoVersion: (Number(cur.logoVersion) || 0) + 1 });
    await activity.log(req, 'admin.logo', '', 'default logo restored', null);
    return out;
  }));

  /* ---------------- festival / special offer (picture + text, shown on the home page between two times) ---------------- */
  const festivalFile = () => path.join(cfg.dataDir, 'festival.img');
  r.get('/festival', h(async () => ({ ...(await settings.get('festival')), running: !!settings.festivalNow(await settings.get('festival')) })));
  r.put('/festival', h(async (req) => {
    const b = req.body || {};
    const when = (x, field) => {
      if (!x) return '';
      const t = Date.parse(x);
      if (Number.isNaN(t)) throw bad(`${field}: choose a date and time.`);
      return new Date(t).toISOString();
    };
    const startsAt = when(b.startsAt, 'Start'); const endsAt = when(b.endsAt, 'End');
    if (startsAt && endsAt && endsAt <= startsAt) throw bad('The offer must end after it starts.');
    const link = v.str(b.link, { field: 'Link', max: 300 });
    if (link && !/^(\/|https:\/\/)/.test(link)) throw bad('Link: start with / (a page of this site) or https://');
    const cur = await settings.get('festival');
    const fields = { on: v.bool(b.on, false), title: v.str(b.title, { field: 'Title', max: 80 }), text: v.str(b.text, { field: 'Offer text', max: 300 }),
      button: v.str(b.button, { field: 'Button', max: 30 }) || 'Shop now', link, code: v.str(b.code, { field: 'Coupon code', max: 30 }).toUpperCase(), startsAt, endsAt };
    if (fields.on && !fields.title && !cur.imageVersion) throw bad('Add a picture or a title for the offer.');
    // a changed offer is shown again (big) to everyone
    const changed = ['title', 'text', 'startsAt', 'endsAt'].some((k) => fields[k] !== cur[k]) || (fields.on && !cur.on);
    const out = await settings.set('festival', { ...fields, version: (Number(cur.version) || 0) + (changed ? 1 : 0) });
    await activity.log(req, 'admin.festival', fields.on ? 'on' : 'off', fields.title, null);
    return { ...out, running: !!settings.festivalNow(out) };
  }));
  r.put('/festival/image', h(async (req) => {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).image || ''));
    if (!m) throw bad('Choose a picture (JPG or PNG).');
    const buf = require('../lib/stripmeta').strip(Buffer.from(m[2], 'base64'), 'image/' + m[1]); // no GPS / EXIF kept
    if (buf.length > 1100 * 1024) throw bad('The picture is too big.');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(sniff(buf)) && buf.slice(8, 12).toString() !== 'WEBP') throw bad('This file is not a picture.');
    fs.mkdirSync(cfg.dataDir, { recursive: true });
    fs.writeFileSync(festivalFile(), buf);
    const cur = await settings.get('festival');
    const out = await settings.set('festival', { imageVersion: (Number(cur.imageVersion) || 0) + 1, version: (Number(cur.version) || 0) + 1 });
    return { ...out, running: !!settings.festivalNow(out) };
  }));
  r.delete('/festival/image', h(async () => {
    fs.rmSync(festivalFile(), { force: true });
    const out = await settings.set('festival', { imageVersion: 0 });
    return { ...out, running: !!settings.festivalNow(out) };
  }));

  /* ---------------- sign-in screen background photo ---------------- */
  const loginBgFile = () => path.join(cfg.dataDir, 'login-bg.img');
  r.put('/login-bg', h(async (req) => {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).image || ''));
    if (!m) throw bad('Choose a photo (JPG or PNG).');
    const buf = require('../lib/stripmeta').strip(Buffer.from(m[2], 'base64'), 'image/' + m[1]); // no GPS / EXIF kept
    if (buf.length > 1100 * 1024) throw bad('The photo is too big.');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(sniff(buf)) && buf.slice(8, 12).toString() !== 'WEBP') throw bad('This file is not a picture.');
    fs.mkdirSync(cfg.dataDir, { recursive: true });
    fs.writeFileSync(loginBgFile(), buf);
    const cur = await settings.get('branding');
    return settings.set('branding', { loginBgVersion: (Number(cur.loginBgVersion) || 0) + 1 });
  }));
  r.put('/login-look', h(async (req) => {
    const b = req.body || {};
    const num = (x, lo, hi, d) => { const n = Math.round(Number(x)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
    const out = await settings.set('loginLook', { photo: b.photo !== false, glass: num(b.glass, 5, 90, 35), blur: num(b.blur, 0, 40, 18), shade: num(b.shade, 0, 90, 45) });
    await activity.log(req, 'admin.login_look', '', '', null);
    return out;
  }));
  r.delete('/login-bg', h(async () => { fs.rmSync(loginBgFile(), { force: true }); return settings.set('branding', { loginBgVersion: 0 }); }));

  /* ---------------- Help and Terms & Conditions pages ---------------- */
  r.put('/pages', h(async (req) => {
    const b = req.body || {};
    const patch = { updatedAt: new Date().toISOString() };
    if (b.help !== undefined) patch.help = v.str(b.help, { field: 'Help', max: 20000 });
    if (b.terms !== undefined) patch.terms = v.str(b.terms, { field: 'Terms & Conditions', max: 20000 });
    if (b.corner !== undefined) patch.corner = v.str(b.corner, { field: "Collector's Corner", max: 30000 });
    if (b.consent !== undefined) patch.consent = v.str(b.consent, { field: 'Partner consent letter', max: 20000 });
    const out = await settings.set('pages', patch);
    await activity.log(req, 'admin.pages', '', '', null);
    return out;
  }));

  r.put('/theme', h(async (req) => {
    const b = req.body || {};
    const preset = settings.THEME_PRESETS[b.preset] ? b.preset : 'custom';
    const base = settings.THEME_PRESETS[preset] || {};
    const out = await settings.set('theme', {
      preset,
      primary: v.color(b.primary, base.primary || '#1F4FD8'),
      accent: v.color(b.accent, base.accent || '#F59E0B'),
      radius: v.num(b.radius, { field: 'Corner radius', min: 0, max: 24, def: 14, int: true }),
      defaultMode: v.oneOf(b.defaultMode, ['light', 'dark', 'system'], { field: 'Default mode', def: 'light' }),
      defaultLook: v.oneOf(b.defaultLook, ['pearl', 'green', 'black'], { field: 'First look', def: 'pearl' }),
      glass: b.glass === undefined ? !!base.glass : v.bool(b.glass, true)
    });
    await activity.log(req, 'admin.theme', preset, out.primary, null);
    return out;
  }));

  function smtpInput(b, current) {
    const o = {
      host: v.str(b.host, { field: 'SMTP host', max: 120 }),
      port: v.num(b.port, { field: 'Port', min: 1, max: 65535, def: 587, int: true }),
      secure: v.bool(b.secure, false),
      user: v.str(b.user, { field: 'Username', max: 120 }),
      fromName: v.str(b.fromName, { field: 'From name', max: 80 }),
      from: b.from ? v.email(b.from, 'From address') : '',
      replyTo: b.replyTo ? v.email(b.replyTo, 'Reply-to address') : (b.replyTo === '' ? '' : current.replyTo || ''),
      dkimSelector: b.dkimSelector !== undefined ? v.str(b.dkimSelector, { field: 'DKIM selector', max: 63 }).replace(/[^a-z0-9_-]/gi, '') : current.dkimSelector || ''
    };
    if (o.host && !/^[A-Za-z0-9.-]+$/.test(o.host)) throw bad('SMTP host looks wrong (example: smtp.resend.com).');
    const fp = require('../services/maildns').fromProblem(o.host, o.from, o.user);
    if (fp) throw bad(fp);
    // the signing secret of the bounce webhook (Resend → Webhooks), stored encrypted
    if (b.webhookSecret) {
      if (!/^whsec_[A-Za-z0-9+/=]{16,}$/.test(String(b.webhookSecret).trim())) throw bad('The webhook signing secret starts with whsec_.');
      o.webhookSecretEnc = encrypt(String(b.webhookSecret).trim(), cfg.secretKey);
    } else o.webhookSecretEnc = b.clearWebhookSecret ? '' : current.webhookSecretEnc || '';
    o.passEnc = b.pass ? encrypt(String(b.pass).replace(/\s+/g, ''), cfg.secretKey) : (b.clearPassword ? '' : current.passEnc);
    return o;
  }

  r.put('/smtp', requireStepUp, h(async (req) => {
    const cur = await settings.get('smtp');
    const o = smtpInput(req.body || {}, cur);
    await settings.set('smtp', o);
    await activity.log(req, 'admin.smtp', o.host, o.user, null);
    const { passEnc, webhookSecretEnc, ...rest } = o;
    return { ...rest, hasPassword: !!passEnc, hasWebhookSecret: !!webhookSecretEnc };
  }));

  /* Email deliverability: provider presets, a live SPF / DKIM / DMARC check of the From domain, the send log */
  r.get('/smtp/check', h(async () => {
    const md = require('../services/maildns');
    const s = await mailer.smtpConfig();
    const sm = await settings.get('smtp');
    return { ...(await md.check({ host: s.host, from: s.from, user: s.user, selector: sm.dkimSelector })), providers: md.PROVIDERS, webhookUrl: `${cfg.publicUrl}/api/mail/webhook/resend` };
  }));
  r.get('/smtp/log', h(async () => {
    const db2 = require('../db');
    const [log, queue, sup, counts] = await Promise.all([
      db2.many('SELECT id, at, to_addr, subject, kind, status, attempts, error FROM mail_log ORDER BY id DESC LIMIT 60'),
      db2.one('SELECT count(*)::int AS n FROM mail_queue WHERE done_at IS NULL'),
      db2.many('SELECT email, reason, at FROM mail_suppress ORDER BY at DESC LIMIT 50'),
      db2.many(`SELECT status, count(*)::int AS n FROM mail_log WHERE at > now() - interval '7 days' GROUP BY status`)
    ]);
    return { log, waiting: queue.n, suppressed: sup, week: Object.fromEntries(counts.map((c) => [c.status, c.n])) };
  }));
  r.delete('/smtp/suppress/:email', h(async (req) => {
    await require('../db').q('DELETE FROM mail_suppress WHERE email = $1', [String(req.params.email).toLowerCase()]);
    return { ok: true };
  }));

  r.post('/smtp/test', h(async (req) => {
    const to = v.email(req.body.to || req.user.email);
    const html = await mailer.layout('Test email', '<p>Your email (SMTP) settings work. Codes and reminders will be sent from this address.</p>');
    await mailer.send({ to, subject: 'Test email', html, text: 'Your email (SMTP) settings work.' });
    return { sent: true, to };
  }));

  r.put('/auth', requireStepUp, h(async (req) => {
    const b = req.body || {};
    const cur = await settings.get('auth');
    const site = b.turnstileSiteKey === undefined ? cur.turnstileSiteKey : v.str(b.turnstileSiteKey, { field: 'Turnstile site key', max: 100 });
    if (site && !/^[0-9A-Za-z_-]{10,100}$/.test(site)) throw bad('The Turnstile site key does not look right.');
    const secret = String(b.turnstileSecret || '').trim();
    if (secret && !/^[0-9A-Za-z_.-]{10,200}$/.test(secret)) throw bad('The Turnstile secret key does not look right.');
    const gId = b.googleClientId === undefined ? cur.googleClientId || '' : String(b.googleClientId || '').trim();
    if (gId && !/^[0-9]+-[0-9a-z]+\.apps\.googleusercontent\.com$/.test(gId)) throw bad('The Google client ID should end with .apps.googleusercontent.com');
    const gSecret = String(b.googleSecret || '').trim();
    if (gSecret && !/^[0-9A-Za-z_-]{10,100}$/.test(gSecret)) throw bad('The Google client secret does not look right.');
    return settings.set('auth', {
      registrationOpen: v.bool(b.registrationOpen, true),
      // codes last 5 minutes by default; at most 10 (shorter is safer)
      otpMinutes: v.num(b.otpMinutes, { field: 'Code valid for', min: 3, max: 10, def: 5, int: true }),
      sessionDays: v.num(b.sessionDays, { field: 'Stay signed in', min: 1, max: 365, def: 60, int: true }),
      idleMinutes: v.num(b.idleMinutes, { field: 'Sign out after', min: 5, max: 1440, def: 30, int: true }),
      allowPin: v.bool(b.allowPin, true),
      allowBiometric: v.bool(b.allowBiometric, true),
      stepUpMinutes: v.num(b.stepUpMinutes, { field: 'Confirm again after', min: 1, max: 120, def: 10, int: true }),
      adminMfa: b.adminMfa === undefined ? cur.adminMfa !== false : v.bool(b.adminMfa, true),
      verifySignup: b.verifySignup === undefined ? cur.verifySignup !== false : v.bool(b.verifySignup, true),
      blockDisposable: b.blockDisposable === undefined ? cur.blockDisposable !== false : v.bool(b.blockDisposable, true),
      turnstileSiteKey: site,
      turnstileSecretEnc: secret ? encrypt(secret, cfg.secretKey) : (b.clearTurnstile ? '' : cur.turnstileSecretEnc || ''),
      google: b.google === undefined ? !!cur.google : v.bool(b.google, false),
      googleClientId: gId,
      googleSecretEnc: gSecret ? encrypt(gSecret, cfg.secretKey) : (b.clearGoogle ? '' : cur.googleSecretEnc || '')
    }).then((a) => { const { turnstileSecretEnc, googleSecretEnc, ...rest } = a; return { ...rest, hasTurnstileSecret: !!turnstileSecretEnc, hasGoogleSecret: !!googleSecretEnc }; });
  }));

  r.put('/site', h(async (req) => {
    const b = req.body || {};
    const homeShop = String(b.homeShop || '').trim();
    if (homeShop && !await db.one('SELECT 1 FROM businesses WHERE shop_slug = $1', [homeShop])) throw bad('Choose a business for the home page.');
    const homeSkin = ['classic', 'aurora', 'vault', 'sunrise', 'midnight', 'ivory', 'heritage', 'emerald', 'ocean', 'rose', 'navy', 'pearl', 'royal', 'luxe', 'problue', 'rheritage', 'noir', 'signature', 'royalblack', 'glass', 'editorial'].includes(b.homeSkin) ? b.homeSkin : undefined;
    const authenticity = b.authenticity === undefined ? undefined : v.str(b.authenticity, { field: 'Authenticity promise', max: 240 });
    const catClick = ['scroll', 'open'].includes(b.catClick) ? b.catClick : undefined;
    const extra = {};
    if (['tiles', 'list'].includes(b.homeLayout)) extra.homeLayout = b.homeLayout;
    if (b.byline !== undefined) extra.byline = v.str(b.byline, { field: 'Byline', max: 40 });
    if (b.underPrice !== undefined) extra.underPrice = v.num(b.underPrice, { field: '"Under" price', min: 1, max: 10000000, int: true });
    if (b.earlyAccessHours !== undefined) extra.earlyAccessHours = v.num(b.earlyAccessHours, { field: 'Early access hours', min: 0, max: 168, int: true });
    if (b.bigOff !== undefined) extra.bigOff = v.num(b.bigOff, { field: '"Big discount" %', min: 5, max: 90, int: true });
    if (b.giftNote !== undefined) extra.giftNote = v.bool(b.giftNote, true);
    return settings.set('site', { ...(b.homeShop !== undefined ? { homeShop } : {}), ...(b.storefront !== undefined ? { storefront: v.bool(b.storefront, true) } : {}), ...(homeSkin ? { homeSkin } : {}), ...(authenticity !== undefined ? { authenticity } : {}), ...(catClick ? { catClick } : {}), ...extra });
  }));

  /* Footer & contact: phone, WhatsApp, email, address, social pages, "offers by email" box */
  r.put('/footer', h(async (req) => {
    const b = req.body || {}; const out = {};
    for (const k of ['phone', 'whatsapp']) if (b[k] !== undefined) { const x = v.str(b[k], { field: k === 'phone' ? 'Phone' : 'WhatsApp', max: 20 }); if (x && !/^\+?[\d\s-]{8,18}$/.test(x)) throw bad(`Check the ${k === 'phone' ? 'phone' : 'WhatsApp'} number.`); out[k] = x; }
    if (b.email !== undefined) { const x = v.str(b.email, { field: 'Email', max: 120 }); if (x && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)) throw bad('Check the email address.'); out.email = x; }
    if (b.address !== undefined) out.address = v.str(b.address, { field: 'Address', max: 240 });
    for (const k of ['instagram', 'facebook', 'youtube', 'x']) if (b[k] !== undefined) { const x = v.str(b[k], { field: k, max: 200 }); if (x && !/^https:\/\/[^\s"'<>]+$/.test(x)) throw bad(`The ${k === 'x' ? 'X' : k[0].toUpperCase() + k.slice(1)} link must start with https://`); out[k] = x; }
    return settings.footerView(await settings.set('footer', out));
  }));

  /* Home banner: the compact brand hero's words, or an offer banner (picture for computer + phone, words in 3 languages, button, dates) */
  r.get('/hero', h(async () => ({ hero: await settings.get('hero') })));
  r.put('/hero', h(async (req) => {
    const b = req.body || {}; const T = require('../lib/tiles');
    const mode = b.mode === 'promo' ? 'promo' : 'brand';
    const lang = (o, field, max) => ({ en: v.str(o && o.en, { field: field + ' (English)', max }), hi: v.str(o && o.hi, { field: field + ' (Hindi)', max }), hl: v.str(o && o.hl, { field: field + ' (Hinglish)', max }) });
    const day = (x, f) => { const s2 = v.str(x, { field: f, max: 10 }); if (s2 && !/^\d{4}-\d{2}-\d{2}$/.test(s2)) throw bad(`${f}: use a date.`); return s2; };
    const out = { mode, kicker: lang(b.kicker, 'Small line above', 60), title: lang(b.title, 'Headline', 70), text: lang(b.text, 'Short text', 140), cta: lang(b.cta, 'Button', 28) };
    out.link = v.str(b.link, { field: 'Button link', max: 300 });
    if (out.link && !/^(\/[^\s"'<>]*|https:\/\/[^\s"'<>]+)$/.test(out.link)) throw bad('The button link must be a page of this shop (starting with /) or an https:// address.');
    const dir = path.join(cfg.dataDir, 'tile-art');
    for (const k of ['image', 'imageMobile']) {
      out[k] = v.str(b[k], { field: 'Picture', max: 16 });
      if (out[k] && (!T.ART_ID.test(out[k]) || !fs.existsSync(path.join(dir, out[k] + '.img')))) throw bad('A banner picture is missing: upload it again.');
    }
    if (mode === 'promo' && !out.image) throw bad('Upload a picture for the offer banner, or choose "Brand banner".');
    out.posX = Math.min(100, Math.max(0, Math.round(Number(b.posX)) || 50));
    out.posY = Math.min(100, Math.max(0, Math.round(Number(b.posY ?? 55))));
    out.start = day(b.start, 'Start date'); out.end = day(b.end, 'End date');
    if (out.start && out.end && out.end < out.start) throw bad('The end date is before the start date.');
    const saved = await settings.set('hero', out);
    await require('../services/activity').log(req, 'admin.hero', '', mode, null).catch(() => {});
    return { hero: saved, live: settings.heroView(saved) };
  }));

  /* Home page tiles (Marketing → Home tiles): which tiles show, their size, order, target, badge and dates */
  // a picture for a tile (Admin → Home tiles → Picture: my own); returns its id, used in the tile's "art" list
  r.post('/tiles/art', h(async (req) => {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).image || ''));
    if (!m) throw bad('Choose a picture (JPG, PNG or WebP).');
    const buf = require('../lib/stripmeta').strip(Buffer.from(m[2], 'base64'), 'image/' + m[1]); // no GPS / EXIF kept
    if (buf.length > 1100 * 1024) throw bad('The picture is too big (at most 1 MB). Make it smaller first.');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(sniff(buf)) && buf.slice(8, 12).toString() !== 'WEBP') throw bad('This file is not a picture.');
    const id = require('crypto').randomBytes(8).toString('hex');
    const dir = path.join(cfg.dataDir, 'tile-art');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, id + '.img'), buf);
    return { id };
  }));
  r.get('/tiles', h(async () => ({ list: (await settings.get('tiles')).list || [], buckets: require('../lib/tiles').BUCKETS, icons: require('../lib/tiles').ICONS })));
  r.put('/tiles', h(async (req) => {
    const T = require('../lib/tiles');
    const list = T.clean((req.body || {}).list);
    const dir = path.join(cfg.dataDir, 'tile-art');
    for (const id of new Set(list.flatMap((t) => t.art))) if (!fs.existsSync(path.join(dir, id + '.img'))) throw bad('A tile picture is missing: upload it again.');
    await settings.set('tiles', { list });
    // remove uploaded pictures that no tile uses any more (only ones older than a day: one may be waiting for its Save)
    try {
      const used = T.usedArt(list); const hb = await settings.get('hero'); for (const x of [hb.image, hb.imageMobile]) if (x) used.add(x);
      for (const f of fs.readdirSync(dir)) {
        const id = f.replace(/\.img$/, '');
        if (T.ART_ID.test(id) && !used.has(id) && Date.now() - fs.statSync(path.join(dir, f)).mtimeMs > 86400e3) fs.rmSync(path.join(dir, f), { force: true });
      }
    } catch (e) { /* no folder yet */ }
    await require('../services/activity').log(req, 'admin.tiles', '', `${list.length} tiles`, null).catch(() => {});
    return { list };
  }));

  /* AI Agent: keys for Claude, Google Gemini and OpenAI (captions), and the Facebook app (for "Connect with Facebook").
     Secrets are stored encrypted and never sent back. */
  const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
  const AI_IDS = ['claude', 'gemini', 'openai'];
  r.get('/agent', h(async () => {
    const s = await settings.all();
    const order = [...new Set([...(Array.isArray(s.ai.order) ? s.ai.order : []), ...AI_IDS])].filter((x) => AI_IDS.includes(x));
    return {
      ai: {
        hasKey: !!s.ai.keyEnc, envKey: !s.ai.keyEnc && !!process.env.ANTHROPIC_API_KEY, model: s.ai.model, effort: s.ai.effort, models: MODELS,
        gemini: { hasKey: !!s.ai.geminiKeyEnc, envKey: !s.ai.geminiKeyEnc && !!process.env.GEMINI_API_KEY, model: s.ai.geminiModel },
        openai: { hasKey: !!s.ai.openaiKeyEnc, envKey: !s.ai.openaiKeyEnc && !!process.env.OPENAI_API_KEY, model: s.ai.openaiModel },
        order
      },
      meta: { appId: s.meta.appId, hasSecret: !!s.meta.secretEnc, graphVersion: s.meta.graphVersion, configId: s.meta.configId || '', redirectUri: `${cfg.publicUrl}/api/agent/meta/callback`, siteUrl: cfg.publicUrl }
    };
  }));
  r.put('/agent', requireStepUp, h(async (req) => {
    const b = req.body || {};
    const s = await settings.all();
    const key = v.str(b.apiKey, { max: 300 }).trim();
    if (key && !/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)) throw bad('This does not look like a Claude API key (it starts with sk-ant-).');
    const gKey = v.str(b.geminiKey, { max: 300 }).trim();
    if (gKey && !/^[A-Za-z0-9._-]{20,}$/.test(gKey)) throw bad('This does not look like a Gemini API key (it starts with AIza or AQ.).');
    const oKey = v.str(b.openaiKey, { max: 400 }).trim();
    if (oKey && !/^sk-[A-Za-z0-9_-]{20,}$/.test(oKey)) throw bad('This does not look like an OpenAI API key (it starts with sk-).');
    const modelName = (x, field, def) => { const m = v.str(x, { max: 80 }).trim(); if (m && !/^[A-Za-z0-9._:-]+$/.test(m)) throw bad(field + ': use only the model name, like ' + def + '.'); return m || def; };
    const order = Array.isArray(b.order) ? [...new Set(b.order.filter((x) => AI_IDS.includes(x)))] : s.ai.order;
    await settings.set('ai', {
      keyEnc: key ? encrypt(key, cfg.secretKey) : (b.clearKey ? '' : s.ai.keyEnc),
      model: v.oneOf(b.model, MODELS, { field: 'Model', def: s.ai.model || 'claude-opus-5-5' }),
      effort: v.oneOf(b.effort, ['low', 'medium', 'high'], { field: 'Effort', def: s.ai.effort || 'low' }),
      geminiKeyEnc: gKey ? encrypt(gKey, cfg.secretKey) : (b.clearGeminiKey ? '' : s.ai.geminiKeyEnc),
      geminiMoreEnc: [],
      geminiModel: b.geminiModel === undefined ? s.ai.geminiModel : (/^auto$/i.test(String(b.geminiModel).trim()) || !String(b.geminiModel).trim() ? 'auto' : modelName(b.geminiModel, 'Gemini model', 'gemini-4-hydrogen')),
      openaiKeyEnc: oKey ? encrypt(oKey, cfg.secretKey) : (b.clearOpenaiKey ? '' : s.ai.openaiKeyEnc),
      openaiModel: b.openaiModel === undefined ? s.ai.openaiModel : modelName(b.openaiModel, 'OpenAI model', 'gpt-4o-mini').toLowerCase().replace(/\s+/g, '-'), // OpenAI model names are lower case ("GPT-6" → "gpt-6")
      order: [...order, ...AI_IDS.filter((x) => !order.includes(x))]
    });
    if (b.appId !== undefined || b.appSecret !== undefined || b.graphVersion !== undefined || b.configId !== undefined || b.clearSecret) {
      const appId = v.str(b.appId === undefined ? s.meta.appId : b.appId, { field: 'App ID', max: 40 }).trim();
      if (appId && !/^\d+$/.test(appId)) throw bad('The Facebook App ID is a number.');
      const secret = v.str(b.appSecret, { max: 100 }).trim();
      const ver = v.str(b.graphVersion === undefined ? s.meta.graphVersion : b.graphVersion, { max: 10 }).trim() || 'v24.0';
      if (!/^v\d{2}\.\d$/.test(ver)) throw bad('Graph API version looks like v24.0.');
      const configId = v.str(b.configId === undefined ? s.meta.configId : b.configId, { max: 40 }).trim();
      if (configId && !/^\d+$/.test(configId)) throw bad('The Login for Business configuration ID is a number.');
      await settings.set('meta', { configId, appId, secretEnc: secret ? encrypt(secret, cfg.secretKey) : (b.clearSecret ? '' : s.meta.secretEnc), graphVersion: ver });
    }
    const changed = [key && 'Claude key', gKey && 'Gemini key', oKey && 'OpenAI key'].filter(Boolean).join(', ');
    await activity.log(req, 'admin.agent', '', changed ? changed + ' changed' : '', null);
    return { ok: true };
  }));
  /** A sample caption from one service ("provider"), or from the normal order with fall-backs. */
  /** The Gemini models this key can use (for the Model list in Admin → AI Agent). */
  r.get('/agent/gemini-models', h(async () => {
    const agent = require('../services/agent');
    const p = (await agent.aiConfig()).providers.find((x) => x.id === 'gemini');
    return { models: p ? await agent.geminiModels(p.key) : [] };
  }));

  r.post('/agent/test', h(async (req) => {
    const agent = require('../services/agent');
    const only = req.body && AI_IDS.includes(req.body.provider) ? req.body.provider : undefined;
    return agent.withDeadline(80_000, () => agent.writeCaption({ name: 'Test Shop', currency: '₹', shop_slug: '' }, [{ id: 0, name: '10 Rupees 1986 UNC', denomination: '10 Rupees', country: 'India', year_series: '1986', grade: 'UNC', sale_price: 350, stock: 1 }], { tone: 'short', language: 'en', only, feature: 'test' }), { userId: req.user.id });
  }));

  /** Admin → AI usage: this month's calls, tokens and cost, the budget and the prices per service. */
  r.get('/ai-usage', h(() => require('../services/aiusage').report()));
  // AI agent (WebMCP) tool calls since the server started, per tool
  r.get('/agent-tools-usage', h((req) => ({ since: req.app.locals.startedAt || null, calls: Object.fromEntries(req.app.locals.agentUsage || []) })));
  r.put('/ai-budget', requireStepUp, h(async (req) => {
    const b = req.body || {};
    const num = (x, max, label) => {
      if (x === '' || x === null || x === undefined) return null;
      const n = Number(x);
      if (!Number.isFinite(n) || n < 0 || n > max) throw bad(`${label} must be a number from 0 to ${max.toLocaleString('en-IN')}.`);
      return Math.round(n * 10000) / 10000;
    };
    const capInr = num(b.capInr, 10_000_000, 'Monthly budget') || 0;
    const warnPct = num(b.warnPct, 100, 'Warning level') || 80;
    if (warnPct < 1) throw bad('Warning level must be from 1 to 100.');
    const rates = {};
    for (const id of AI_IDS) {
      const r = (b.rates || {})[id] || {};
      const pin = num(r.in, 1_000_000, 'Price'); const pout = num(r.out, 1_000_000, 'Price');
      if (pin !== null || pout !== null) rates[id] = { in: pin || 0, out: pout || 0 };
    }
    const out = await settings.set('aiBudget', { capInr, warnPct, rates, warnedMonth: '' });
    await activity.log(req, 'admin.ai_budget', '', `budget ₹${capInr}`, null);
    return { capInr: out.capInr, warnPct: out.warnPct, rates: out.rates };
  }));

  // 369numis AI Smart Listing configuration: which steps run, limits, watermark, template, categories + the last 30 days of use
  r.get('/ai-listing', h(async () => {
    const conf = settings.listingView(await settings.get('aiListing'));
    const usage = await db.many(`SELECT a.action, count(*)::int AS n, count(DISTINCT a.user_id)::int AS users FROM activity_log a
      WHERE a.action LIKE 'item.ai\\_%' AND a.created_at > now() - interval '30 days' GROUP BY a.action ORDER BY n DESC`);
    return { ...conf, usage };
  }));
  r.put('/ai-listing', h(async (req) => {
    const b = req.body || {};
    const clean = settings.listingView({
      recognition: v.bool(b.recognition, true), descriptions: v.bool(b.descriptions, true), seo: v.bool(b.seo, true), condition: v.bool(b.condition, true),
      pricing: v.bool(b.pricing, true), enhancement: v.bool(b.enhancement, true), watermark: b.watermark, watermarkText: b.watermarkText,
      maxPhotos: b.maxPhotos, aiPhotos: b.aiPhotos, perUserDaily: b.perUserDaily, threshold: b.threshold,
      template: v.str(b.template || '', { field: 'Description template', max: 400 }),
      categories: Array.isArray(b.categories) ? b.categories : String(b.categories || '').split(',')
    });
    const out = await settings.set('aiListing', clean);
    await activity.log(req, 'admin.ai_listing', '', JSON.stringify({ watermark: out.watermark, threshold: out.threshold }), null);
    return settings.listingView(out);
  }));

  r.put('/features', h(async (req) => {
    const b = req.body || {};
    return settings.set('features', {
      reminderEmails: v.bool(b.reminderEmails, true),
      dailyBackup: v.bool(b.dailyBackup, true),
      backupKeep: v.num(b.backupKeep, { field: 'Backups to keep', min: 3, max: 90, def: 14, int: true }),
      monthlyRestoreTest: v.bool(b.monthlyRestoreTest, true),
      backupCopyDir: backupCopyDir(b.backupCopyDir)
    });
  }));

  r.get('/users', h(() => db.many(`SELECT u.id, u.email, u.name, u.phone, u.is_admin, u.ai_enabled, u.account_type, u.status, u.created_at, u.last_login_at,
      (SELECT string_agg(b.name || ' (' || m.role || ')', ', ') FROM memberships m JOIN businesses b ON b.id = m.business_id WHERE m.user_id = u.id) AS businesses
    FROM users u ORDER BY u.id`)));

  r.put('/users/:id', requireStepUp, h(async (req) => {
    const id = v.id(req.params.id);
    const status = req.body.status !== undefined ? v.oneOf(req.body.status, ['active', 'disabled'], { field: 'Status' }) : null;
    const isAdmin = req.body.isAdmin !== undefined ? v.bool(req.body.isAdmin) : null;
    const ai = req.body.aiEnabled !== undefined ? v.bool(req.body.aiEnabled) : null;
    if (id === req.user.id && (status !== null || isAdmin !== null)) throw bad('You cannot change your own admin status here.');
    const row = await db.one(`UPDATE users SET status = COALESCE($2, status), is_admin = COALESCE($3, is_admin), ai_enabled = COALESCE($4, ai_enabled) WHERE id = $1 RETURNING id, status, is_admin, ai_enabled`, [id, status, isAdmin, ai]);
    if (!row) throw notFound();
    if (row.status === 'disabled') await db.q('DELETE FROM sessions WHERE user_id = $1', [id]);
    await activity.log(req, 'admin.user', String(id), JSON.stringify({ status, isAdmin, ai }), null);
    return row;
  }));

  /* ---- partner (business) requests: nobody gets a business until the admin approves ---- */
  r.get('/partners', h((req) => require('../services/partners').list(v.oneOf(req.query.status, ['', 'pending', 'approved', 'rejected'], { field: 'status', def: '' }))));
  r.get('/partners/:id/consent', h(async (req) => {
    const row = await db.one('SELECT consent_text, consent_at FROM partner_requests WHERE id = $1', [v.id(req.params.id)]);
    if (!row) throw notFound('Request not found.');
    return { text: row.consent_text, at: row.consent_at };
  }));
  r.post('/partners/:id/approve', h(async (req) => {
    const b = req.body || {};
    const name = v.str(b.businessName, { field: 'Business name', max: 120 });
    const plan = b.planId ? { planId: v.id(b.planId, 'plan'), paid: v.bool(b.paid, false), billing: v.oneOf(b.billing, ['monthly', 'yearly', 'trial', 'custom'], { field: 'Billing', def: 'custom' }) } : null;
    const row = await require('../services/partners').approve(req.user.id, v.id(req.params.id), name, plan);
    if (!row) throw notFound();
    if (row.already) throw bad(`This request is already ${row.status}.`);
    await activity.log(req, 'admin.partner.approve', row.business_name, '', null);
    return row;
  }));
  r.post('/partners/:id/reject', h(async (req) => {
    const reason = v.str(req.body && req.body.reason, { field: 'Reason', max: 300 });
    const row = await require('../services/partners').reject(req.user.id, v.id(req.params.id), reason);
    if (!row) throw bad('This request is not waiting any more.');
    await activity.log(req, 'admin.partner.reject', row.business_name, reason, null);
    return row;
  }));

  r.get('/businesses', h(() => db.many(`SELECT b.id, b.name, b.created_at, u.email AS owner,
      (SELECT count(*)::int FROM memberships m WHERE m.business_id = b.id) AS members,
      (SELECT count(*)::int FROM items i WHERE i.business_id = b.id) AS items,
      (SELECT count(*)::int FROM txns t WHERE t.business_id = b.id) AS bills
    FROM businesses b JOIN users u ON u.id = b.owner_user_id ORDER BY b.id`)));

  require('./market-admin').mount(r, cfg);

  r.get('/analytics', h((req) => require('./analytics').adminAnalytics(req)));

  /* Data check (read only): published products whose country, year, type or grade is missing or doubtful.
     Collections and filters depend on these fields; nothing is changed or guessed here. ?format=csv to download. */
  r.get('/data-check', h(async (req, res) => {
    const cat = require('../lib/catalog');
    const { items } = await require('../services/seo').catalogue();
    const rows = [];
    for (const i of items) {
      const probs = cat.dataProblems(i);
      if (probs.length) rows.push({ id: Number(i.id), code: i.code, name: i.name, shop: i.shop, seller: i.seller, country: i.country, year: i.year_series, category: [i.category, i.subcategory].filter(Boolean).join(' / '),
        grade: i.grade, denomination: i.denomination, problems: probs.map(([field, text]) => ({ field, text })), collections: cat.COLLECTIONS.filter((c) => c.test(i)).map((c) => c.name) });
    }
    const counts = {};
    for (const r0 of rows) for (const p of r0.problems) counts[p.field] = (counts[p.field] || 0) + 1;
    const collections = cat.COLLECTIONS.map((c) => ({ key: c.key, name: c.name, count: items.filter(c.test).length }));
    if (req.query.format === 'csv') {
      const esc = (s) => { const t = String(s == null ? '' : s); return /[",\n\r]/.test(t) || /^[=+\-@]/.test(t) ? '"' + t.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"' : t; };
      const head = ['Code', 'Name', 'Seller', 'Country', 'Year', 'Category', 'Denomination', 'Grade', 'Problems', 'In collections'];
      const lines = rows.map((x) => [x.code, x.name, x.seller, x.country, x.year, x.category, x.denomination, x.grade, x.problems.map((p) => p.text).join('; '), x.collections.join('; ')].map(esc).join(','));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="data-check.csv"');
      res.end('\ufeff' + [head.join(','), ...lines].join('\r\n'));
      return undefined;
    }
    return { total: items.length, withProblems: rows.length, counts, collections, historicalUntil: cat.HISTORICAL_UNTIL, rows };
  }));
  r.get('/system', h(async () => {
    const dbv = await db.one(`SELECT version() AS version, pg_database_size(current_database()) AS size, current_database() AS name`);
    const last = await db.one('SELECT name, created_at FROM backups ORDER BY id DESC LIMIT 1');
    const mig = await db.many('SELECT name, applied_at FROM schema_migrations ORDER BY name');
    return {
      app: pkg.version, node: process.version, platform: `${os.type()} ${os.release()}`, uptimeSec: Math.round(process.uptime()),
      database: { name: dbv.name, size: Number(dbv.size), version: String(dbv.version).split(',')[0] },
      dataDir: cfg.dataDir, dataSize: dirSize(cfg.dataDir), publicUrl: cfg.publicUrl,
      mailConfigured: await mailer.isConfigured(), lastBackup: last, migrations: mig,
      imageSizes: require('../services/imgsize').available(),
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      speed: require('../services/monitor').report(cfg, db.pool)
    };
  }));

  r.get('/activity', h(() => db.many(`SELECT a.id, a.action, a.target, a.detail, a.ip, a.created_at, u.email AS user_email
    FROM activity_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.business_id IS NULL ORDER BY a.id DESC LIMIT 300`)));

  return r;
};
