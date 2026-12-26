'use strict';
/** Site-wide settings (admin): branding, theme, SMTP, sign-in rules. Cached for a few seconds. */
const db = require('../db');

const THEME_PRESETS = {
  'numis-glass': { name: '369Numis Glass – visitors pick Pearl White, Royal Green or Luxury Black', primary: '#0E4A38', accent: '#C9A55C', glass: true, brand: 'glass', looks: true },
  'numis-luxe': { name: '369Numis Royal Luxury (pearl, navy, champagne gold)', primary: '#142B4A', accent: '#C6A15B', glass: false, brand: 'luxe' },
  'numis-heritage': { name: '369Numis Royal Heritage (navy, heritage gold, ivory + dark)', primary: '#102B49', accent: '#B8954E', glass: false, brand: 'heritage' },
  'numis-signature': { name: '369Numis Signature (royal pearl white, deep navy, champagne gold)', primary: '#10243A', accent: '#C6A45C', glass: false, brand: 'signature' },
  'numis-royalblack': { name: '369Numis Royal Black & Gold (always dark: royal black, champagne gold)', primary: '#080808', accent: '#D4AF62', glass: false, brand: 'royalblack', darkOnly: true },
  'numis-noir': { name: '369Numis Black & Gold (obsidian black, royal gold + dark)', primary: '#080808', accent: '#C5A059', glass: false, brand: 'noir' },
  'pro-blue': { name: 'Professional Blue (blue & white)', primary: '#0A66C2', accent: '#0A66C2', glass: false, brand: 'problue' },
  'numis-pearl': { name: '369Numis Royal Pearl (white & champagne gold)', primary: '#14243A', accent: '#D4AF65', glass: false },
  'numis-royal': { name: '369Numis Royal White (white, navy & gold)', primary: '#142B4A', accent: '#C6A15B', glass: false },
  'numis-navy': { name: '369Numis Navy & Gold', primary: '#14243A', accent: '#C6A15B', glass: false },
  'royal-glass': { name: 'Royal Glass (logo)', primary: '#3B1F9E', accent: '#D4A537', glass: true },
  'royal-night': { name: 'Royal Night', primary: '#24124F', accent: '#E9C46A', glass: true },
  'amethyst': { name: 'Amethyst Glass', primary: '#6D28D9', accent: '#F4B740', glass: true },
  '369numis': { name: '369numis classic', primary: '#3B1F9E', accent: '#F77B07' },
  'royal-blue': { name: 'Royal Blue', primary: '#1F4FD8', accent: '#F59E0B' },
  'seetaram-maroon': { name: 'Seetaram Maroon', primary: '#7A1E3A', accent: '#D4A537' },
  'emerald': { name: 'Emerald', primary: '#0F7B5F', accent: '#F2B705' },
  'saffron': { name: 'Saffron', primary: '#D9480F', accent: '#1F4FD8' },
  'royal-purple': { name: 'Royal Purple', primary: '#5B2EBC', accent: '#F59E0B' },
  'midnight': { name: 'Midnight Navy', primary: '#142B4E', accent: '#E8CF8A' }
};

const DEFAULTS = {
  branding: { appName: '369numis', shortName: '369numis', tagline: 'Keep yesterday alive', logoVersion: 0 },
  // sign-in / sign-up screens (Admin → Sign-in screen): wallpaper on/off, how see-through the glass is, how dark the photo is
  loginLook: { photo: true, glass: 35, blur: 18, shade: 45 },
  theme: { preset: 'numis-glass', primary: '#0E4A38', accent: '#C9A55C', radius: 16, defaultMode: 'light', defaultLook: 'pearl', glass: true },
  // Help and Terms & Conditions pages of the website (Admin → Help & T&C). Empty = the built-in text.
  pages: { help: '', terms: '', consent: '', corner: '', updatedAt: '' },
  // festival / special offer: a big picture once per visitor on the home page, then a small corner card, between startsAt and endsAt
  festival: { on: false, title: '', text: '', button: 'Shop now', link: '', code: '', startsAt: '', endsAt: '', imageVersion: 0, version: 0 },
  smtp: { host: '', port: 587, secure: false, user: '', passEnc: '', fromName: '', from: '' },
  // adminMfa: admins and sellers need a second step (passkey, fingerprint or PIN) after an email code; verifySignup: quick shop
  // sign-ups confirm their email with a code; turnstile*: optional Cloudflare Turnstile bot check on sign-up (off until keys are added)
  auth: { registrationOpen: true, otpMinutes: 5, sessionDays: 60, idleMinutes: 30, allowPin: true, allowBiometric: true, stepUpMinutes: 10, adminMfa: true, verifySignup: true, blockDisposable: true, turnstileSiteKey: '', turnstileSecretEnc: '',
    // Google sign-in (Admin → Sign-in & security): off until the client ID and secret are saved
    google: false, googleClientId: '', googleSecretEnc: '' },
  features: { reminderEmails: true, dailyBackup: true, backupKeep: 14, monthlyRestoreTest: true, backupCopyDir: '' },
  // AI budget: ₹ per month (0 = no limit); rates = ₹ per 1 million tokens per service, entered by the owner from the price pages
  aiBudget: { capInr: 3000, warnPct: 80, rates: {}, warnedMonth: '' },
  // catClick: what a "Shop by category" chip does – 'scroll' (filter and bring the first product into view) or 'open' (open the first product)
  site: { homeShop: '', storefront: true, homeSkin: 'glass', authenticity: '', catClick: 'scroll', homeLayout: 'tiles', byline: 'By Deepak Sharma', underPrice: 500, bigOff: 50, giftNote: true },
  // footer and contact (Admin → Home tiles & deals → Footer & contact); empty fields are hidden.
  // home banner (Admin → Home tiles & deals → Home banner): "brand" = the compact brand hero; "promo" = an offer banner with its own picture and dates
  hero: { mode: 'brand', kicker: { en: '', hi: '', hl: '' }, title: { en: '', hi: '', hl: '' }, text: { en: '', hi: '', hl: '' }, cta: { en: '', hi: '', hl: '' }, link: '', image: '', imageMobile: '', posX: 50, posY: 55, start: '', end: '' },
  footer: { phone: '7775811068', whatsapp: '', email: '', address: '', instagram: 'https://www.instagram.com/369numis/', facebook: 'https://www.facebook.com/369numis/', youtube: 'https://www.youtube.com/@369numis', x: '' },
  // home page tiles (lib/tiles.js); empty = the standard tiles
  tiles: { list: [] },
  // 369numis AI Smart Listing (Admin → AI Smart Listing): which AI steps run, limits, watermark and the description template
  aiListing: { recognition: true, descriptions: true, seo: true, condition: true, pricing: true, enhancement: true,
    watermark: 'on', watermarkText: '369NUMIS', maxPhotos: 10, aiPhotos: 6, perUserDaily: 100, threshold: 'medium', template: '', categories: [] },
  seo: { homeTitle: '', homeDescription: '', googleVerify: '', bingVerify: '', ga4: '', feed: true },
  // home page with every partner's products: order = 'partner' (admin's partner order), 'newest', 'mixed' (one from each partner in turn)
  // defaultLimit: products a partner without a plan may add (0 = no limit); hideExpired: hide a partner's products when their plan has ended
  market: { enabled: true, order: 'partner', defaultLimit: 0, hideExpired: false, showPlans: true, currency: '₹', deliveryDefault: 100,
    // free delivery for orders at or above this (₹), for sellers who have not set their own (null = none); one value for cart, checkout and profile
    freeDeliveryDefault: 5000,
    // days after a plan ends before the shop falls back to the "no plan" limits (data is never deleted); renewOffer = optional text shown with renewal reminders
    graceDays: 7, renewOffer: '' },
  // home page curation (services/curation.js fills in the defaults)
  curation: {},
  // AI Agent: Claude writes post captions; Meta app for "Connect with Facebook"
  // post captions: Claude, Google Gemini and OpenAI (ChatGPT), tried in "order"; a ready-made caption when none works
  // the shop assistant: use the AI service (when one is set up) or only the built-in answers; its WhatsApp support number
  assistant: { ai: true, whatsapp: '' },
  // Reference Library (369 Numis price guides): on, readable by signed-in users only unless public, used by the assistant
  library: { enabled: true, public: false, chat: true },
  ai: { keyEnc: '', model: 'claude-opus-5-5', effort: 'low', geminiKeyEnc: '', geminiMoreEnc: [], geminiModel: 'gemini-4-hydrogen', openaiKeyEnc: '', openaiModel: 'gpt-4o-mini', order: ['claude', 'gemini', 'openai'] },
  meta: { appId: '', secretEnc: '', graphVersion: 'v24.0', configId: '' }
};

let cache = null;
let cacheAt = 0;

async function all() {
  if (cache && Date.now() - cacheAt < 5000) return cache;
  const rows = await db.many('SELECT key, value FROM app_settings');
  const out = JSON.parse(JSON.stringify(DEFAULTS));
  for (const r of rows) if (out[r.key]) out[r.key] = { ...out[r.key], ...r.value };
  cache = out; cacheAt = Date.now();
  return out;
}

async function get(key) { return (await all())[key]; }

async function set(key, patch) {
  const current = (await all())[key] || {};
  const value = { ...current, ...patch };
  await db.q(`INSERT INTO app_settings(key, value, updated_at) VALUES ($1, $2, now())
              ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, value]);
  cache = null;
  return value;
}

function invalidate() { cache = null; }

/** The festival offer when it is switched on and running now (times are ISO strings), else null. */
function festivalNow(f) {
  if (!f || !f.on || !(f.title || f.imageVersion)) return null;
  const now = Date.now();
  if (f.startsAt && Date.parse(f.startsAt) > now) return null;
  if (f.endsAt && Date.parse(f.endsAt) < now) return null;
  return { id: `${f.version || 0}`, title: f.title, text: f.text, button: f.button || 'Shop now', link: f.link || '', code: f.code || '', endsAt: f.endsAt || '',
    image: f.imageVersion ? `/api/festival/image?v=${f.imageVersion}` : null };
}

/** AI Smart Listing settings, cleaned: every value inside its allowed range whatever was stored. */
function listingView(x = {}) {
  const d = DEFAULTS.aiListing;
  const b = (k) => (x[k] === undefined ? d[k] : x[k] !== false);
  const n = (k, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(x[k]) || d[k])));
  return {
    recognition: b('recognition'), descriptions: b('descriptions'), seo: b('seo'), condition: b('condition'), pricing: b('pricing'), enhancement: b('enhancement'),
    watermark: x.watermark === 'off' ? 'off' : 'on', // on: the 369NUMIS mark on the shop copy of every photo; originals are never marked
    watermarkText: String(x.watermarkText == null ? d.watermarkText : x.watermarkText).replace(/[\u0000-\u001F<>]/g, '').trim().slice(0, 30) || d.watermarkText,
    maxPhotos: n('maxPhotos', 1, 10), aiPhotos: n('aiPhotos', 1, 6), perUserDaily: n('perUserDaily', 1, 1000),
    threshold: ['low', 'medium', 'high'].includes(x.threshold) ? x.threshold : d.threshold,
    template: String(x.template || '').slice(0, 400),
    categories: (Array.isArray(x.categories) ? x.categories : []).map((c) => String(c).trim().slice(0, 60)).filter(Boolean).slice(0, 30)
  };
}

/** Footer contact and social links for everyone: only filled-in fields, social links only as https addresses. */
function footerView(f = {}) {
  const url = (x) => (/^https:\/\/[^\s"'<>]+$/.test(String(x || '').trim()) ? String(x).trim() : '');
  const digits = (x) => String(x || '').replace(/[^\d+]/g, '').slice(0, 16);
  return { phone: digits(f.phone), whatsapp: digits(f.whatsapp).replace(/^\+/, ''), email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(f.email || '').trim()) ? String(f.email).trim() : '',
    address: String(f.address || '').slice(0, 240), instagram: url(f.instagram), facebook: url(f.facebook), youtube: url(f.youtube), x: url(f.x) };
}

/** The home banner for everyone: a promo only while it is on, has a picture and is inside its dates; else the brand hero. */
function heroView(hb = {}, now = Date.now()) {
  const T = require('../lib/tiles');
  const d = T.indiaDay(now);
  const id = (x) => (T.ART_ID.test(String(x || '')) ? String(x) : '');
  const lang = (o) => ({ en: String((o && o.en) || ''), hi: String((o && o.hi) || ''), hl: String((o && o.hl) || '') });
  const live = hb.mode === 'promo' && id(hb.image) && (!hb.start || hb.start <= d) && (!hb.end || hb.end >= d);
  const pct = (x, f) => (Number.isFinite(Number(x)) ? Math.min(100, Math.max(0, Math.round(Number(x)))) : f);
  return {
    promo: !!live, kicker: hb.mode === 'brand' || live ? lang(hb.kicker) : lang(),
    title: live ? lang(hb.title) : (hb.mode === 'brand' ? lang(hb.title) : lang()), text: live ? lang(hb.text) : (hb.mode === 'brand' ? lang(hb.text) : lang()),
    cta: lang(hb.cta), link: /^(\/[^\s"'<>]*|https:\/\/[^\s"'<>]+)$/.test(String(hb.link || '')) ? hb.link : '',
    image: live ? id(hb.image) : '', imageMobile: live ? id(hb.imageMobile) || id(hb.image) : '', posX: pct(hb.posX, 50), posY: pct(hb.posY, 55)
  };
}

/** What every visitor (even signed out) may see. */
async function publicView() {
  const s = await all();
  return {
    branding: s.branding,
    loginLook: s.loginLook,
    site: { homeSkin: s.site.homeSkin || 'glass', authenticity: s.site.authenticity || '', catClick: s.site.catClick === 'open' ? 'open' : 'scroll',
      homeLayout: s.site.homeLayout === 'list' ? 'list' : 'tiles', byline: s.site.byline == null ? 'By Deepak Sharma' : String(s.site.byline),
      earlyAccessHours: Math.max(0, Math.min(168, Number(s.site.earlyAccessHours) || 0)), underPrice: Number(s.site.underPrice) > 0 ? Number(s.site.underPrice) : 500, bigOff: Number(s.site.bigOff) > 0 ? Number(s.site.bigOff) : 50, giftNote: s.site.giftNote !== false },
    tiles: require('../lib/tiles').live(s.tiles && s.tiles.list),
    footer: footerView(s.footer),
    hero: heroView(s.hero),
    freeDelivery: s.market.freeDeliveryDefault == null ? null : Number(s.market.freeDeliveryDefault),
    seo: { ga4: /^G-[A-Z0-9]{4,15}$/.test(s.seo.ga4 || '') ? s.seo.ga4 : '' },
    theme: s.theme,
    presets: THEME_PRESETS,
    festival: festivalNow(s.festival),
    auth: { registrationOpen: !!s.auth.registrationOpen, allowPin: !!s.auth.allowPin, allowBiometric: !!s.auth.allowBiometric, otpMinutes: s.auth.otpMinutes, verifySignup: s.auth.verifySignup !== false,
      turnstile: s.auth.turnstileSiteKey && s.auth.turnstileSecretEnc ? s.auth.turnstileSiteKey : '',
      google: !!(s.auth.google && s.auth.googleClientId && s.auth.googleSecretEnc) },
    library: { enabled: !s.library || s.library.enabled !== false, public: !!(s.library && s.library.public) },
    // no account yet: the first visitor sets up the site (admin + first business)
    setup: !(await db.one('SELECT 1 FROM users LIMIT 1'))
  };
}

module.exports = { listingView, footerView, heroView, festivalNow, all, get, set, invalidate, publicView, DEFAULTS, THEME_PRESETS };
