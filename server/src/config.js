'use strict';
/**
 * Configuration: environment variables, filled from a simple KEY=VALUE file.
 * The installer writes C:\SeetaramHisab\config.env (never committed to git) and sets SH_CONFIG to it.
 */
const fs = require('fs');
const path = require('path');

function parseEnvFile(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    out[key] = val;
  }
  return out;
}

function load() {
  const file = process.env.SH_CONFIG || path.resolve(__dirname, '..', '..', 'config.env');
  let fromFile = {};
  if (fs.existsSync(file)) fromFile = parseEnvFile(fs.readFileSync(file, 'utf8'));
  const get = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : (fromFile[k] !== undefined ? fromFile[k] : d));
  const root = path.resolve(__dirname, '..');
  const cfg = {
    file,
    env: get('NODE_ENV', 'production'),
    port: parseInt(get('PORT', '5310'), 10),
    host: get('HOST', '127.0.0.1'),
    publicUrl: String(get('PUBLIC_URL', 'http://localhost:5310')).replace(/\/+$/, ''),
    // Facebook / Instagram Graph API (changed only by tests)
    graphBase: String(get('GRAPH_BASE', 'https://graph.facebook.com')).replace(/\/+$/, ''),
    // Google sign-in endpoints (changed only by tests)
    googleAuthUrl: String(get('GOOGLE_AUTH_URL', 'https://accounts.google.com/o/oauth2/v2/auth')),
    googleTokenUrl: String(get('GOOGLE_TOKEN_URL', 'https://oauth2.googleapis.com/token')),
    googleCertsUrl: String(get('GOOGLE_CERTS_URL', 'https://www.googleapis.com/oauth2/v3/certs')),
    facebookBase: String(get('FACEBOOK_BASE', 'https://www.facebook.com')).replace(/\/+$/, ''),
    // Google Gemini and OpenAI (ChatGPT) APIs for post captions (changed only by tests)
    geminiBase: String(get('GEMINI_BASE', 'https://generativelanguage.googleapis.com')).replace(/\/+$/, ''),
    openaiBase: String(get('OPENAI_BASE', 'https://api.openai.com')).replace(/\/+$/, ''),
    db: {
      host: get('DB_HOST', 'localhost'),
      port: parseInt(get('DB_PORT', '5432'), 10),
      database: get('DB_NAME', 'SitaramHisabKhata'),
      user: get('DB_USER', 'postgres'),
      password: get('DB_PASSWORD', ''),
      max: parseInt(get('DB_POOL', '10'), 10)
    },
    dataDir: path.resolve(get('DATA_DIR', path.join(root, 'data'))),
    secretKey: get('SECRET_KEY', ''),
    smtp: {
      host: get('SMTP_HOST', ''),
      port: parseInt(get('SMTP_PORT', '587'), 10),
      secure: /^(1|true|yes)$/i.test(get('SMTP_SECURE', 'false')),
      user: get('SMTP_USER', ''),
      pass: get('SMTP_PASS', ''),
      fromName: get('SMTP_FROM_NAME', ''),
      from: get('SMTP_FROM', '')
    },
    mailTransport: get('MAIL_TRANSPORT', 'smtp'), // 'memory' in tests
    publicDir: path.resolve(get('PUBLIC_DIR', path.join(root, 'public'))),
    apkFile: get('APK_FILE', ''),
    schedulerEnabled: !/^(0|false|no)$/i.test(get('SCHEDULER', 'true')),
    cookieSecure: null
  };
  cfg.cookieSecure = cfg.publicUrl.startsWith('https://');
  if (!cfg.secretKey) {
    // Derived fallback so a dev install works; the installer always writes a random SECRET_KEY.
    cfg.secretKey = require('crypto').createHash('sha256').update('sh-dev:' + cfg.db.database + ':' + cfg.dataDir).digest('hex');
  }
  return cfg;
}

module.exports = { load, parseEnvFile };
