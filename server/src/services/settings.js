'use strict';
/** Site-wide settings (admin): branding, theme, SMTP, sign-in rules. Cached for a few seconds. */
const db = require('../db');

const THEME_PRESETS = {
  '369numis': { name: '369numis', primary: '#3B1F9E', accent: '#F77B07' },
  'royal-blue': { name: 'Royal Blue', primary: '#1F4FD8', accent: '#F59E0B' },
  'seetaram-maroon': { name: 'Seetaram Maroon', primary: '#7A1E3A', accent: '#D4A537' },
  'emerald': { name: 'Emerald', primary: '#0F7B5F', accent: '#F2B705' },
  'saffron': { name: 'Saffron', primary: '#D9480F', accent: '#1F4FD8' },
  'royal-purple': { name: 'Royal Purple', primary: '#5B2EBC', accent: '#F59E0B' },
  'midnight': { name: 'Midnight Navy', primary: '#142B4E', accent: '#E8CF8A' }
};

const DEFAULTS = {
  branding: { appName: '369numis', shortName: '369numis', tagline: 'Keep yesterday alive', logoVersion: 0 },
  theme: { preset: '369numis', primary: '#3B1F9E', accent: '#F77B07', radius: 14, defaultMode: 'light' },
  smtp: { host: '', port: 587, secure: false, user: '', passEnc: '', fromName: '', from: '' },
  auth: { registrationOpen: true, otpMinutes: 10, sessionDays: 60, idleMinutes: 30, allowPin: true, allowBiometric: true },
  features: { reminderEmails: true, dailyBackup: true, backupKeep: 14 },
  site: { homeShop: '', storefront: true },
  // home page with every partner's products: order = 'partner' (admin's partner order), 'newest', 'mixed' (one from each partner in turn)
  // defaultLimit: products a partner without a plan may add (0 = no limit); hideExpired: hide a partner's products when their plan has ended
  market: { enabled: true, order: 'partner', defaultLimit: 0, hideExpired: false, showPlans: true, currency: '₹' },
  // AI Agent: Claude writes post captions; Meta app for "Connect with Facebook"
  // post captions: Claude, Google Gemini and OpenAI (ChatGPT), tried in "order"; a ready-made caption when none works
  ai: { keyEnc: '', model: 'claude-opus-5-5', effort: 'low', geminiKeyEnc: '', geminiModel: 'gemini-4-hydrogen', openaiKeyEnc: '', openaiModel: 'gpt-4o-mini', order: ['claude', 'gemini', 'openai'] },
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

/** What every visitor (even signed out) may see. */
async function publicView() {
  const s = await all();
  return {
    branding: s.branding,
    theme: s.theme,
    presets: THEME_PRESETS,
    auth: { registrationOpen: !!s.auth.registrationOpen, allowPin: !!s.auth.allowPin, allowBiometric: !!s.auth.allowBiometric, otpMinutes: s.auth.otpMinutes },
    // no account yet: the first visitor sets up the site (admin + first business)
    setup: !(await db.one('SELECT 1 FROM users LIMIT 1'))
  };
}

module.exports = { all, get, set, invalidate, publicView, DEFAULTS, THEME_PRESETS };
