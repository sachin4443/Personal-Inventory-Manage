// Form placeholders never show a realistic sample person: no sample names, emails, phone numbers or addresses.
// Fields that ask for someone's own details use the shared generic prompts in web/src/lib/placeholders.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '..', 'web', 'src');
const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (/\.(jsx?|tsx?)$/.test(f)) files.push(p);
  }
})(SRC);

test('no placeholder shows a realistic sample name, email, phone or address', () => {
  const bad = [];
  const sample = /@(gmail|yahoo|hotmail|outlook)\.|\b[6-9]\d{9}\b|\+91\s?\d{5}|\b\d{2}x{6,}|\bAarav\b|\bSharma\b|MG Road|Shastri Nagar/i;
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    for (const m of s.matchAll(/placeholder=(?:"([^"]*)"|\{'([^']*)'\}|\{`([^`]*)`\}|\{([^}]*)\})/g)) {
      const v = m[1] || m[2] || m[3] || m[4] || '';
      if (sample.test(v)) bad.push(path.relative(SRC, f) + ': ' + v);
    }
  }
  assert.deepStrictEqual(bad, []);
});

test('personal-detail fields use the shared generic prompts', () => {
  const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
  const ph = read('lib/placeholders.js');
  for (const text of ['Enter your name', 'Enter your email (e.g. you@example.com)', 'Enter your mobile number', 'Enter 6-digit PIN code', 'Enter your address']) {
    assert.ok(ph.includes(`'${text}'`), text);
    assert.ok(read('lib/i18n-dict.js').includes(`'${text}':`), 'translated: ' + text);
  }
  const login = read('pages/Login.jsx');
  for (const id of ['ax-name', 'ax-email', 'ax-phone', 'ax-login', 'ax-reset']) {
    const i = login.indexOf(`id="${id}"`);
    assert.ok(i > 0 && login.slice(i, login.indexOf('/>', i)).includes('placeholder={PH.'), id);
  }
  const shop = read('pages/Shop.jsx');
  for (const k of ['PH.name()', 'PH.email()', 'PH.phone()', 'PH.pin()', 'PH.address()']) assert.ok(shop.includes(k), 'checkout/address uses ' + k);
  const acc = read('pages/Account.jsx');
  for (const k of ['PH.name()', 'PH.phone()']) assert.ok(acc.includes(k), 'profile uses ' + k);
  // every field with a placeholder still has its own label
  for (const f of ['pages/Login.jsx', 'pages/Shop.jsx', 'pages/Account.jsx']) {
    const s = read(f);
    for (const m of s.matchAll(/<(Input|input)\b[^>]*placeholder=\{PH\.[a-z]+\(\)\}/g)) {
      const tag = m[0];
      const id = (tag.match(/id="([^"]+)"/) || [])[1];
      const ok = m[1] === 'Input' ? /label=/.test(tag) : tag.includes('readOnly') || (id && s.includes(`htmlFor="${id}"`));
      assert.ok(ok, `${f}: field without a label: ${tag.slice(0, 80)}`);
    }
  }
});
