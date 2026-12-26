/* Browser test of the 369numis LUXURY EDITORIAL sign-in: the official coin logo on every sign-in screen (never an emoji
   or a profile photo instead), the look the shopper picked (Pearl White / Royal Green / Luxury Black), contrast of
   the main text, the desktop two-column screen and larger PIN Vault, the standard white Google button, and a full
   Google sign-in against a fake Google server. Test database only.
   Run: DB_PASSWORD=... node test/e2e/loginlux.js   Screenshots go to $SHOTS. */
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || require('os').tmpdir();
const CLIENT_ID = '123456-abcdef.apps.googleusercontent.com';

(async () => {
  // fake Google: token endpoint + public keys, signs real RS256 ID tokens
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  let nonce = '';
  const fake = http.createServer((req, res) => {
    req.resume(); req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/certs') return res.end(JSON.stringify({ keys: [jwk] }));
      const t = Math.floor(Date.now() / 1000);
      const head = b64({ alg: 'RS256', kid: 'k1' }) + '.' + b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'g-777', email: 'collector@example.com', email_verified: true, name: 'Ravi Collector', nonce, iat: t, exp: t + 600 });
      res.end(JSON.stringify({ id_token: head + '.' + crypto.sign('RSA-SHA256', Buffer.from(head), privateKey).toString('base64url') }));
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const g = `http://127.0.0.1:${fake.address().port}`;
  const srv = await startServer({ GOOGLE_AUTH_URL: 'https://accounts.example/auth', GOOGLE_TOKEN_URL: g + '/token', GOOGLE_CERTS_URL: g + '/certs' });
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/admin/auth', { google: true, googleClientId: CLIENT_ID, googleSecret: 'GOCSPX-test_secret-123' });

  const browser = await chromium.launch();
  const errors = [];
  const check = (ok, msg) => { if (!ok) errors.push(msg); };
  const open = async (w, h, init) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/401|403|404/.test(m.text())) errors.push(m.text()); });
    if (init) await page.addInitScript(init.fn, init.arg);
    return { ctx, page };
  };
  // relative luminance contrast of two "rgb(...)" colours
  const lum = (c) => { const [r, g2, b] = c.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g2 + 0.0722 * b; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

  for (const look of ['pearl', 'green', 'black']) {
    for (const [w, h] of [[360, 760], [412, 900], [1440, 900]]) {
      const { ctx, page } = await open(w, h, { fn: (l) => localStorage.setItem('sh_look', l), arg: look });
      await page.goto(srv.base + '/login');
      await page.waitForSelector('.ax-card');
      await page.waitForTimeout(500);
      const info = await page.evaluate(() => {
        const ax = document.querySelector('.ax');
        const card = getComputedStyle(document.querySelector('.ax-card'));
        const h1 = getComputedStyle(document.querySelector('.ax-head h1'));
        const g = document.querySelector('.ax-google');
        const logos = [...document.querySelectorAll('img.ax-logo, img.ax-side-logo')].filter((i) => i.offsetParent).map((i) => i.getAttribute('src'));
        const cs = getComputedStyle(document.querySelector('.ax-card'));
        return { glass: (cs.backdropFilter || cs.webkitBackdropFilter || '').includes('blur'), bgImg: getComputedStyle(ax).backgroundImage, cls: ax.className, cardBg: card.backgroundColor, h1: h1.color, google: g && getComputedStyle(g).backgroundColor, googleTxt: g && g.textContent, logos,
          side: !!document.querySelector('.ax-side') && getComputedStyle(document.querySelector('.ax-side')).display !== 'none',
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1, emoji: /[\u{1F600}-\u{1F64F}]/u.test(document.body.innerText) };
      });
      check(info.cls.includes('lk-' + look), `${look} ${w}: look class missing (${info.cls})`);
      check(info.logos.length >= 1 && info.logos.every((s) => s.includes('numis-coin-logo')), `${look} ${w}: official logo missing ${info.logos}`);
      check(info.google === 'rgb(255, 255, 255)' && /Continue with Google/.test(info.googleTxt), `${look} ${w}: Google button not the standard white one (${info.google})`);
      check(!info.overflowX, `${look} ${w}: sideways scroll`);
      check(info.glass && info.bgImg.includes(w >= 720 ? 'login-glass-d' : 'login-glass-m'), `${look} ${w}: glass ${info.glass} background ${info.bgImg.slice(0, 120)}`);
      check(!info.emoji, `${look} ${w}: emoji on the sign-in screen`);
      check(w >= 1024 ? info.side : !info.side, `${look} ${w}: desktop side panel ${info.side}`);
      // heading over the page background: the card colour approximates the backdrop under it
      const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.ax')).backgroundColor);
      check(contrast(info.h1, bg) >= 4.5, `${look} ${w}: heading contrast ${contrast(info.h1, bg).toFixed(2)} (${info.h1} on ${bg})`);
      const label = await page.evaluate(() => getComputedStyle(document.querySelector('.ax-label')).color);
      const cardSolid = info.cardBg.replace(/rgba\((\d+), (\d+), (\d+), [\d.]+\)/, 'rgb($1, $2, $3)');
      check(contrast(label, cardSolid) >= 4.5, `${look} ${w}: label contrast ${contrast(label, cardSolid).toFixed(2)}`);
      await page.screenshot({ path: `${OUT}/loginlux-signin-${look}-${w}.png` });
      await ctx.close();
    }
  }

  // PIN Vault: the coin logo even when the last account had a profile photo; masked email; round keys; desktop bigger
  for (const [look, w, h] of [['green', 412, 900], ['pearl', 1440, 900], ['black', 360, 700]]) {
    const { ctx, page } = await open(w, h, { fn: (l) => { localStorage.setItem('sh_look', l); localStorage.setItem('sh_last_email', 'sachin@example.com'); localStorage.setItem('sh_last_name', 'Sachin Sharma'); localStorage.setItem('sh_last_pin', '1'); localStorage.setItem('sh_last_avatar', 'data:image/png;base64,iVBORw0KGgo='); }, arg: look });
    await page.route('**/api/auth/pin/available', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, data: { pin: true } }) }));
    await page.goto(srv.base + '/login');
    await page.waitForSelector('.ax-dots');
    await page.waitForTimeout(400);
    const v = await page.evaluate(() => {
      const k = document.querySelector('.ax-keys button');
      const kr = k.getBoundingClientRect();
      return { logo: document.querySelector('img.ax-logo')?.getAttribute('src') || '', avatar: !!document.querySelector('.ax .user-avatar'),
        who: document.querySelector('.ax-who')?.textContent || '', key: Math.round(kr.width), round: getComputedStyle(k).borderRadius, dots: document.querySelectorAll('.ax-dots i').length,
        cardW: Math.round(document.querySelector('.ax-card').getBoundingClientRect().width), fits: document.documentElement.scrollWidth <= window.innerWidth + 1 };
    });
    check(v.logo.includes('numis-coin-logo') && !v.avatar, `PIN Vault ${look}: logo ${v.logo} avatar ${v.avatar}`);
    check(/^s•+@example\.com$/.test(v.who), `PIN Vault ${look}: masked email "${v.who}"`);
    check(v.dots === 6 && v.round === '50%' && v.key >= 56, `PIN Vault ${look}: dots ${v.dots} key ${v.key} ${v.round}`);
    if (w >= 1024) check(v.key >= 76 && v.cardW >= 440, `PIN Vault desktop: key ${v.key} card ${v.cardW}`);
    check(v.fits, `PIN Vault ${look} ${w}: sideways scroll`);
    await page.screenshot({ path: `${OUT}/loginlux-vault-${look}-${w}.png` });
    await ctx.close();
  }

  // fingerprint / passkey screen: the same glass card and spheres in each look
  for (const look of ['pearl', 'green', 'black']) {
    const { ctx, page } = await open(412, 900, { fn: (l) => { localStorage.setItem('sh_look', l); localStorage.setItem('sh_last_passkey', '1'); localStorage.setItem('sh_last_email', 'sachin@example.com'); }, arg: look });
    await page.goto(srv.base + '/login');
    await page.waitForSelector('.bio-glass');
    await page.waitForTimeout(500);
    const b = await page.evaluate(() => { const cs = getComputedStyle(document.querySelector('.bio-glass')); return { cls: document.querySelector('.bio').className, glass: (cs.backdropFilter || cs.webkitBackdropFilter || '').includes('blur'), bgImg: getComputedStyle(document.querySelector('.bio')).backgroundImage, fits: document.documentElement.scrollWidth <= window.innerWidth + 1 }; });
    check(b.cls.includes('lk-' + look) && b.glass && b.bgImg.includes('login-glass-m') && b.fits, `fingerprint screen ${look}: ${JSON.stringify(b)}`);
    await page.screenshot({ path: `${OUT}/loginlux-bio-${look}-412.png` });
    await ctx.close();
  }

  // Google error note, then a full Google sign-in (Google's page faked: it sends the person straight back)
  {
    const { ctx, page } = await open(412, 900);
    await page.goto(srv.base + '/login?gerr=cancelled');
    await page.waitForSelector('.ax-note');
    check(/cancelled/.test(await page.textContent('.ax-note')), 'gerr note missing');
    check(!(page.url().includes('gerr')), 'gerr stays in the address bar');
    await page.route('https://accounts.example/**', (r) => {
      const u = new URL(r.request().url());
      nonce = u.searchParams.get('nonce');
      check(u.searchParams.get('scope') === 'openid email profile', 'Google scope ' + u.searchParams.get('scope'));
      r.fulfill({ status: 302, headers: { location: `${srv.base}/api/auth/google/callback?code=abc&state=${u.searchParams.get('state')}` } });
    });
    await page.click('.ax-google');
    await page.waitForURL((u) => !u.pathname.startsWith('/login') && !u.pathname.startsWith('/api'), { timeout: 15000 });
    const me = await page.evaluate(() => fetch('/api/auth/me', { headers: { 'X-SH': '1' } }).then((r) => r.json()));
    check(me.data && me.data.user.email === 'collector@example.com', 'Google sign-in did not sign in: ' + JSON.stringify(me).slice(0, 200));
    const u = await srv.db.one(`SELECT account_type, google_sub FROM users WHERE email = 'collector@example.com'`);
    check(u && u.account_type === 'customer' && u.google_sub === 'g-777', 'Google account row ' + JSON.stringify(u));
    await page.screenshot({ path: `${OUT}/loginlux-google-done.png` });
    await ctx.close();
  }

  await browser.close(); fake.close(); await srv.stop();
  if (errors.length) { console.log('FAIL\n' + errors.join('\n')); process.exit(1); }
  console.log('ok loginlux'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
