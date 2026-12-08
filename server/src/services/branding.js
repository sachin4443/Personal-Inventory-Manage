'use strict';
/** Logo, favicons and PWA icons: the admin's uploaded set (data/brand) or the built-in Seetaram Hisab set. */
const fs = require('fs');
const path = require('path');
const settings = require('./settings');
const files = require('./files');

const DEFAULT_DIR = path.join(__dirname, '..', '..', 'assets', 'brand');
const BRAND_FILES = ['logo.png', 'icon-512.png', 'icon-192.png', 'icon-180.png', 'icon-maskable-512.png', 'favicon-64.png', 'favicon-32.png'];

async function brandPath(name) {
  if (!BRAND_FILES.includes(name)) return null;
  const b = await settings.get('branding');
  if (b.logoVersion > 0 && b.customLogo) {
    const p = path.join(files.dir('brand'), name);
    if (fs.existsSync(p)) return p;
  }
  return path.join(DEFAULT_DIR, name);
}

module.exports = { brandPath, BRAND_FILES, DEFAULT_DIR };
