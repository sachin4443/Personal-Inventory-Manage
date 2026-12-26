'use strict';
const express = require('express');
const fs = require('fs');
const path = require('path');
const helmet = require('helmet');
const compression = require('compression');
const db = require('./db');
const { AppError } = require('./lib/errors');
const { h } = require('./lib/http');
const { loadSession, csrfGuard, requireAuth } = require('./middleware');
const settings = require('./services/settings');
const branding = require('./services/branding');
const pkg = require('../package.json');

function createApp(cfg) {
  require('./services/partners').init(cfg);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback'); // IIS (ARR) on the same machine forwards the client IP

  app.use((req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/assets/')) return next();
    settings.all().then((s) => { res.locals.ga = /^G-[A-Z0-9]{4,15}$/.test((s.seo && s.seo.ga4) || ''); res.locals.ts = !!(s.auth && s.auth.turnstileSiteKey && s.auth.turnstileSecretEnc); next(); }, () => next());
  });
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        // Google Analytics hosts only when the admin set a GA4 measurement ID (Admin → SEO)
        // Cloudflare Turnstile (sign-up "I am human" check) only when the admin saved its keys
        defaultSrc: ["'self'"], scriptSrc: ["'self'", (req, res) => (res.locals.ga ? 'https://www.googletagmanager.com' : "'self'"), (req, res) => (res.locals.ts ? 'https://challenges.cloudflare.com' : "'self'")], styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:', (req, res) => (res.locals.ga ? 'https://*.google-analytics.com https://www.googletagmanager.com' : "'self'")], fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", (req, res) => (res.locals.ga ? 'https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com' : "'self'")],
        frameSrc: ["'self'", 'blob:', (req, res) => (res.locals.ts ? 'https://challenges.cloudflare.com' : "'self'")], objectSrc: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"],
        frameAncestors: ["'self'"], workerSrc: ["'self'"], manifestSrc: ["'self'"],
        ...(cfg.cookieSecure ? { upgradeInsecureRequests: [] } : {})
      }
    },
    frameguard: { action: 'sameorigin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    crossOriginEmbedderPolicy: false,
    hsts: cfg.cookieSecure ? { maxAge: 31536000, includeSubDomains: true } : false
  }));
  app.use((req, res, next) => { res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()'); res.removeHeader('Server'); next(); });
  // HTTPS only: IIS passes plain-HTTP requests on (X-Forwarded-Proto: http) and the app answers with a redirect that
  // carries all the security headers above (a redirect made by IIS itself would not have them)
  if (cfg.cookieSecure) {
    app.use((req, res, next) => {
      if (String(req.headers['x-forwarded-proto'] || '').toLowerCase() !== 'http') return next();
      res.setHeader('Cache-Control', 'no-store');
      res.redirect(301, cfg.publicUrl.replace(/\/+$/, '') + req.originalUrl);
    });
  }
  app.use(require('./services/monitor').middleware);
  // every text answer – pages, CSS/JS and the API's JSON (catalogue, search, collections) – goes out compressed:
  // Brotli when the browser takes it, else gzip, with "Vary: Accept-Encoding"; photos (already compressed), answers
  // under 1 KB and the assistant's live stream ("no-transform") are sent as they are
  app.use(compression({ threshold: 1024, brotli: { params: { [require('zlib').constants.BROTLI_PARAM_QUALITY]: 4 } } }));
  // bounce / complaint reports from the mail service: the raw body is needed to check its signature
  app.post('/api/mail/webhook/resend', express.raw({ type: '*/*', limit: '256kb' }), require('./routes/mailhook')(cfg));
  // the AI Smart Listing sends a few small photos (up to 6, checked one by one in the route); everything else stays at 2 MB
  const jsonBig = express.json({ limit: '8mb' }); const jsonStd = express.json({ limit: '2mb' });
  app.use((req, res, next) => (req.path === '/api/items/ai-listing' ? jsonBig : jsonStd)(req, res, next));
  app.use((req, res, next) => db.actor.run({}, next)); // product history: who changed it (set in loadSession)
  app.use(loadSession());

  /* ---------------- search engines: sitemap, robots, product feed, photos with descriptive file names ---------------- */
  const seo = require('./services/seo');
  // RFC 9116: how to report a security problem. Contact = the shop's public email (Admin → Footer & contact), else WhatsApp, else the contact page.
  app.get('/.well-known/security.txt', (req, res, next) => settings.all().then((st) => {
    const f = st.footer || {}; const base = cfg.publicUrl.replace(/\/+$/, '');
    const wa = String(f.whatsapp || f.phone || '').replace(/\D/g, '');
    const contacts = [f.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email) ? 'mailto:' + f.email : '', wa ? 'https://wa.me/' + (wa.length === 10 ? '91' + wa : wa) : '', base + '/contact'].filter(Boolean);
    const expires = new Date(Date.now() + 365 * 86400e3).toISOString().replace(/\.\d+Z$/, '.000Z');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type('text/plain').send(contacts.map((c) => 'Contact: ' + c).join('\n') + `\nExpires: ${expires}\nPreferred-Languages: en, hi\nCanonical: ${base}/.well-known/security.txt\nPolicy: ${base}/terms\n`);
  }, next));
  app.get('/robots.txt', (req, res) => { res.setHeader('Cache-Control', 'public, max-age=3600'); res.type('text/plain').send(seo.robots(cfg)); });
  // a plain-text map of the site for AI assistants (llmstxt.org); the -full one adds every product
  app.get(['/llms.txt', '/llms-full.txt'], h(async (req, res) => { res.setHeader('Cache-Control', 'public, max-age=900'); res.type('text/plain; charset=utf-8').send(await seo.llmsTxt(cfg, req.path === '/llms-full.txt')); }));
  app.get('/sitemap.xml', h(async (req, res) => { res.setHeader('Cache-Control', 'public, max-age=900'); res.type('application/xml').send(await seo.sitemap(cfg)); }));
  app.get('/feeds/google-products.xml', h(async (req, res) => {
    if ((await settings.get('seo')).feed === false) { res.status(404).type('text').send('The product feed is turned off (Admin → SEO).'); return; }
    res.setHeader('Cache-Control', 'public, max-age=900'); res.type('application/xml').send(await seo.merchantFeed(cfg));
  }));
  // /img/<shop>/<file id>/<words>.jpg is the shop photo /api/shop/<shop>/photo/<file id> (full size), under a name that says what it shows
  app.get('/img/:slug([a-z0-9-]{4,40})/:fileId(\\d{1,15})/:name([a-z0-9-]{1,140}).jpg', (req, res, next) => {
    req.url = `/api/shop/${req.params.slug}/photo/${req.params.fileId}?full=1`;
    next();
  });

  // link-preview pictures, 1200 × 630, from real product photos (seo.pageMeta points og:image here)
  app.get('/og/site.jpg', h(async (req, res) => {
    const f = await seo.ogSite(cfg);
    if (!f) { res.redirect(302, '/brand/icon-512.png'); return; }
    res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'public, max-age=86400');
    await new Promise((resolve, reject) => { const st = fs.createReadStream(f); st.on('error', reject); st.on('end', resolve); st.pipe(res); });
  }));
  app.get('/og/p/:slug([a-z0-9-]{4,40})/:id(\\d{1,15}).jpg', h(async (req, res) => {
    const f = await seo.ogProduct(req.params.slug, req.params.id);
    if (!f) { res.status(404).type('text').send('Not found'); return; }
    res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'public, max-age=86400');
    await new Promise((resolve, reject) => { const st = fs.createReadStream(f); st.on('error', reject); st.on('end', resolve); st.pipe(res); });
  }));

  /* ---------------- API ---------------- */
  const agentUsage = new Map(); // tool → calls since start (admin: GET /api/admin/agent-tools-usage)
  app.locals.agentUsage = agentUsage; app.locals.startedAt = new Date().toISOString();
  const api = express.Router();
  api.use(csrfGuard);
  // Public shop data (product list, a product, public settings, articles): the browser may keep a copy but must ask the
  // server every time ("no-cache" + ETag), so stock and prices are always current and an unchanged answer costs no body
  // (304). "private": never kept by a shared cache. Everything else (accounts, admin, orders): never stored.
  const REVALIDATE = /^\/(market|shop\/[a-z0-9-]+(\/items\/\d+)?|settings\/public|learn(\/[a-z0-9-]+)?)$/;
  api.use((req, res, next) => { res.setHeader('Cache-Control', req.method === 'GET' && REVALIDATE.test(req.path) ? 'private, no-cache' : 'no-store'); next(); });
  // build = name of the web app's main script; open pages (also the Android app) reload when it changes
  let buildCache = { mtime: 0, build: null };
  const currentBuild = () => {
    try {
      const f = path.join(cfg.publicDir, 'index.html');
      const m = fs.statSync(f).mtimeMs;
      if (m !== buildCache.mtime) buildCache = { mtime: m, build: (/\/assets\/index-([\w-]+)\.js/.exec(fs.readFileSync(f, 'utf8')) || [])[1] || null };
    } catch (e) { buildCache = { mtime: 0, build: null }; }
    return buildCache.build;
  };
  // build: the web app reloads when it changes; no version numbers or other details
  api.get('/health', h(async () => { await db.one('SELECT 1'); return { status: 'ok', build: currentBuild() }; }));
  api.get('/settings/public', h(async () => ({ ...(await settings.publicView()), version: pkg.version, androidApp: !!apkPath(cfg) })));
  // AI agent tool calls (WebMCP tools send "X-Agent-Tool: <name>", and /api/tools is only for them): a tighter limit
  // per address, a count per tool and one log line per call so heavy or odd use shows up in the server log
  api.use((req, res, next) => {
    const tool = String(req.headers['x-agent-tool'] || '').replace(/[^a-z_]/g, '').slice(0, 40) || (req.path.startsWith('/tools/') ? 'tools' + req.path.slice(6).replace(/[^a-z_/]/g, '') : '');
    if (!tool) return next();
    try { require('./middleware').limit(req, 'agent:' + req.ip, 60, 60e3, 'Too many agent requests. Please slow down.'); } catch (e) { console.warn(`[agent] limit ${tool}`); return next(e); }
    agentUsage.set(tool, (agentUsage.get(tool) || 0) + 1);
    console.log(`[agent] ${tool} ${req.method} ${req.path.slice(0, 80)} from ${require('crypto').createHash('sha256').update(String(req.ip)).digest('hex').slice(0, 8)}`);
    next();
  });
  api.use('/auth', require('./routes/auth')(cfg));
  api.use('/items/ref', require('./routes/reference')());
  api.use('/items/places', require('./routes/places')());
  api.use('/q', require('./routes/qr')());
  api.use('/items/stocktakes', require('./routes/stocktakes')());
  api.use('/items/offers', require('./routes/smartOffers')());
  api.use('/items/intel', require('./routes/intel').itemIntelRoutes());
  api.use('/items/transfers', require('./routes/intel').transferRoutes());
  api.use('/dashboard/owner', require('./routes/intel').ownerDashboardRoutes());
  api.use('/items', require('./routes/items')(cfg));
  api.use('/categories', require('./routes/categories')());
  { const col = require('./routes/collector'); api.use('/collector', col.collectorRoutes(cfg)); api.use('/collector-public', col.collectorPublicRoutes()); api.use('/bids', col.bidRoutes()); }
  api.use('/parties/crm', require('./routes/crm')());
  api.use('/parties/chat', require('./routes/chat').staffChatRoutes());
  api.use('/chat', require('./routes/chat').chatRoutes());
  api.use('/parties', require('./routes/parties')());
  api.use('/txns', require('./routes/txns')());
  api.use('/documents', require('./routes/documents')());
  api.use('/expenses', require('./routes/expenses')());
  api.use('/files', require('./routes/files')());
  api.use('/agent', require('./routes/agent')());
  api.use('/reminders', require('./routes/reminders')());
  api.use('/notifications', require('./routes/reminders').notificationRoutes());
  api.use('/reports', require('./routes/reports')());
  api.use('/links', require('./routes/links')(cfg));
  api.use('/public', require('./routes/links').publicRoutes());
  api.use('/data', require('./routes/data')());
  api.use('/shop', require('./routes/shop')(cfg));
  api.use('/orders', require('./routes/shop').orderRoutes(cfg));
  api.use('/market', require('./routes/shop').marketRoutes(cfg));
  api.use('/tools', require('./routes/agenttools')(cfg)); // read-only data for in-browser AI agents (WebMCP)
  api.use('/me', require('./routes/me')(cfg));
  api.use('/reviews', require('./routes/reviews')());
  api.use('/feedback', require('./routes/feedback')(cfg));
  // Help / Terms & Conditions text (Admin → Help & T&C); empty = the website's built-in text
  api.get('/pages/:key', h(async (req) => {
    if (!['help', 'terms', 'consent', 'corner'].includes(req.params.key)) throw require('./lib/errors').notFound('Page not found.');
    const p = await settings.get('pages');
    const out = { key: req.params.key, text: p[req.params.key] || '', updatedAt: p.updatedAt || '' };
    if (req.params.key === 'consent') out.defaultText = require('./services/partners').DEFAULT_CONSENT;
    return out;
  }));
  // Contact Us form (website and app): the message goes to the site admins as a notification and, if email is set up, by email
  // for the "Get the app" page: is there an app to download, which version, how big
  api.get('/app-info', h(async (req, res) => { res.setHeader('Cache-Control', 'no-cache'); return apkInfo(cfg) || { available: false }; }));
  api.post('/contact', h(async (req) => {
    const { limit } = require('./middleware');
    const { bad: badRequest } = require('./lib/errors');
    limit(req, 'contact-ip:' + req.ip, 5, 60 * 60e3, 'Too many messages from here. Please try again in an hour or message us on WhatsApp.');
    const b = req.body || {};
    const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, n);
    const name = clean(b.name, 80); const email = clean(b.email, 120).toLowerCase(); const phone = clean(b.phone, 20);
    const subject = clean(b.subject, 120); const message = clean(b.message, 3000);
    if (b.website) return { ok: true }; // hidden field: filled in only by bots
    if (!name) throw badRequest('Please enter your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Please enter a valid email address.');
    if (phone && !/^[+\d][\d\s-]{6,18}$/.test(phone)) throw badRequest('Please enter a valid mobile number.');
    if (!subject) throw badRequest('Please enter a subject.');
    if (message.length < 10) throw badRequest('Please write your message (at least 10 characters).');
    const admins = await db.many("SELECT id, email FROM users WHERE is_admin AND status = 'active'");
    for (const a of admins) {
      await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1, NULL, $2, $3, $4)',
        [a.id, 'Contact form: ' + subject, `${name} <${email}>${phone ? ' · ' + phone : ''}\n${message}`.slice(0, 1000), '']);
    }
    const mailer = require('./services/mailer');
    if (admins.length && await mailer.isConfigured()) {
      const html = await mailer.layout('Contact form: ' + subject, `<p><b>${mailer.esc(name)}</b> · <a href="mailto:${mailer.esc(email)}">${mailer.esc(email)}</a>${phone ? ' · ' + mailer.esc(phone) : ''}</p>
        <p style="white-space:pre-line">${mailer.esc(message)}</p>`);
      try { await mailer.send({ to: admins.map((a) => a.email).join(','), subject: 'Contact form: ' + subject, html, text: `${name} <${email}> ${phone}\n\n${message}` }); }
      catch (e) { /* the notification is kept; email is a bonus */ }
    }
    return { ok: true };
  }));
  api.get('/login-bg', (req, res) => {
    const f = path.join(cfg.dataDir, 'login-bg.img');
    if (!fs.existsSync(f)) return res.status(404).end();
    const buf = fs.readFileSync(f);
    res.setHeader('Content-Type', require('./routes/files').sniff(buf) || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(buf);
  });
  // pictures uploaded for home page tiles (Admin → Home tiles); the id never changes for a file, so cache for a year
  api.get('/tile-art/:id', (req, res) => {
    if (!/^[a-f0-9]{16}$/.test(req.params.id)) return res.status(404).end();
    const f = path.join(cfg.dataDir, 'tile-art', req.params.id + '.img');
    if (!fs.existsSync(f)) return res.status(404).end();
    // ?w=480 etc.: a smaller AVIF / WebP copy for the screen (made once, kept); the upload itself is never changed
    if (req.query.w) {
      const imgsize = require('./services/imgsize');
      const fmt = imgsize.formatFor(req.headers.accept);
      res.setHeader('Vary', 'Accept');
      return imgsize.sized(path.join('tile-art', req.params.id + '.img'), req.query.w, fmt).then((out) => {
        if (!out) { const raw = fs.readFileSync(f); res.setHeader('Content-Type', require('./routes/files').sniff(raw) || 'image/jpeg'); res.setHeader('Cache-Control', 'public, max-age=86400'); return res.end(raw); }
        res.setHeader('Content-Type', imgsize.MIME[fmt]); res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); res.setHeader('X-Content-Type-Options', 'nosniff');
        fs.createReadStream(out).pipe(res);
      }, () => res.status(500).end());
    }
    const buf = fs.readFileSync(f);
    res.setHeader('Content-Type', require('./routes/files').sniff(buf) || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(buf);
  });
  // festival offer picture (Admin → Offers); public, cached by its ?v=
  api.get('/festival/image', (req, res) => {
    const f = path.join(cfg.dataDir, 'festival.img');
    if (!fs.existsSync(f)) return res.status(404).end();
    const buf = fs.readFileSync(f);
    res.setHeader('Content-Type', require('./routes/files').sniff(buf) || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(buf);
  });
  api.use('/track', require('./routes/analytics')(cfg));
  api.use('/admin/seo', requireAuth, require('./middleware').requireAdmin, require('./routes/seo').adminRoutes(cfg));
  api.use('/admin/assistant', requireAuth, require('./middleware').requireAdmin, require('./routes/assistantAdmin')());
  api.use('/learn', require('./routes/seo').publicRoutes());
  api.use('/library', require('./routes/library')());
  api.use('/admin/deletion-requests', requireAuth, require('./middleware').requireAdmin, require('./routes/storeAccount').adminDeletionRoutes());
  api.use('/admin', requireAuth, require('./routes/admin')(cfg));
  api.use('/store-account', require('./routes/storeAccount')(cfg));
  api.use('/deletion-requests', require('./routes/storeAccount').deletionRequestRoutes());
  api.use('/', require('./routes/business')(cfg));
  api.use((req, res, next) => next(new AppError(404, 'NOT_FOUND', 'Unknown API call.')));
  app.use('/api', api);

  /* ---------------- branding, PWA, Android app ---------------- */
  app.get('/brand/:name', h(async (req, res) => {
    const p = await branding.brandPath(req.params.name);
    if (!p || !fs.existsSync(p)) { res.status(404).end(); return; }
    res.setHeader('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=300');
    await sendFile(res, p);
  }));
  app.get(['/favicon.ico', '/favicon.png'], h(async (req, res) => { res.setHeader('Cache-Control', 'public, max-age=3600'); res.type('png'); await sendFile(res, await branding.brandPath('favicon-32.png')); }));
  app.get('/apple-touch-icon.png', h(async (req, res) => sendFile(res, await branding.brandPath('icon-180.png'))));
  app.get('/manifest.webmanifest', h(async (req, res) => {
    const s = await settings.all();
    const v = s.branding.logoVersion || 0;
    res.type('application/manifest+json');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(JSON.stringify({
      name: s.branding.appName, short_name: s.branding.shortName || s.branding.appName, description: s.branding.tagline,
      start_url: '/', scope: '/', display: 'standalone', orientation: 'portrait', background_color: '#080808', theme_color: s.theme.primary,
      icons: [
        { src: `/brand/icon-192.png?v=${v}`, sizes: '192x192', type: 'image/png' },
        { src: `/brand/icon-512.png?v=${v}`, sizes: '512x512', type: 'image/png' },
        { src: `/brand/icon-maskable-512.png?v=${v}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' }
      ]
    }));
  }));
  app.get('/download/android', (req, res) => {
    const p = apkPath(cfg);
    if (!p) return res.status(404).type('text').send('The Android app has not been uploaded to this server yet.');
    const v = apkInfo(cfg);
    res.setHeader('Cache-Control', 'no-cache');
    res.download(p, v && v.version ? `369numis-${v.version}.apk` : '369numis.apk', { headers: { 'Content-Type': 'application/vnd.android.package-archive', ...(v && v.sha256 ? { 'X-Checksum-SHA256': v.sha256 } : {}) } });
  });


  /* ---------------- React app ---------------- */
  const indexFile = path.join(cfg.publicDir, 'index.html');
  app.use('/assets', express.static(path.join(cfg.publicDir, 'assets'), { immutable: true, maxAge: '365d', fallthrough: false }));
  app.use(express.static(cfg.publicDir, { index: false, maxAge: '1h' }));
  app.get('*', h(async (req, res) => {
    if (!fs.existsSync(indexFile)) { res.status(503).type('text').send('The web app has not been built. Run: npm run build (in web/).'); return; }
    const s = await settings.all();
    const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    let html = withIntegrity(cfg, fs.readFileSync(indexFile, 'utf8'));
    // search engines and link previews (WhatsApp, Facebook…): title, description, canonical link, robots, JSON-LD
    let meta = await require('./services/seo').pageMeta(req.path, cfg).catch((e) => { console.error('[seo]', e.message); return null; });
    if (meta && meta.redirect) {  // an old or changed product link: the one address of the product (301 keeps its search ranking)
      const q = req.originalUrl.indexOf('?');
      res.redirect(301, meta.redirect + (q >= 0 ? req.originalUrl.slice(q) : ''));
      return;
    }
    if (!meta) {  // a shop or product that is not listed publicly (e.g. a hidden partner): keep its link preview, but not in search
      const og = await shopMeta(req.path, s, cfg).catch(() => null);
      meta = og ? { title: og.title, ogTitle: og.title, description: og.description, canonical: og.url, image: og.image, type: og.type, robots: 'noindex,follow', ld: [] }
        : { title: s.branding.appName, ogTitle: s.branding.appName, description: '', canonical: cfg.publicUrl + req.path, robots: 'noindex,follow', ld: [],
          // a deleted product, a closed or unknown shop, or an address the app does not have: a real 404 (the app shows "Page not found")
          status: /^\/shop\/[^/]+(\/p\/[^/]+)?\/?$/.test(req.path) || !isAppPath(req.path) ? 404 : 200,
          image: `${cfg.publicUrl}/og/site.jpg?v=${s.branding.logoVersion || 0}`, imageSize: [1200, 630], imageAlt: `${s.branding.appName} – coins and banknotes`, type: 'website' };
    }
    {
      const og = meta;
      const tags = [['og:type', og.type], ['og:site_name', s.branding.appName], ['og:title', og.ogTitle || og.title], ['og:description', og.description], ['og:url', og.canonical],
        ['og:image', og.image], ['og:image:secure_url', og.image && og.image.startsWith('https') ? og.image : null],
        ['og:image:width', og.imageSize ? og.imageSize[0] : null], ['og:image:height', og.imageSize ? og.imageSize[1] : null], ['og:image:alt', og.imageAlt || null],
        ['og:locale', 'en_IN'], ['twitter:card', og.image ? 'summary_large_image' : 'summary'], ['twitter:title', og.ogTitle || og.title], ['twitter:description', og.description], ['twitter:image', og.image]]
        .filter(([, val]) => val).map(([k, val]) => `<meta property="${k}" content="${esc(val)}">`).join('');
      const seoS = s.seo || {};
      const verify = (seoS.googleVerify ? `<meta name="google-site-verification" content="${esc(seoS.googleVerify)}">` : '') + (seoS.bingVerify ? `<meta name="msvalidate.01" content="${esc(seoS.bingVerify)}">` : '');
      const ld = (og.ld || []).map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, '\\u003c')}</script>`).join('');
      html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(og.title)}</title><meta name="description" content="${esc(og.description || '')}"><meta name="robots" content="${og.robots || 'index,follow'}">`
        + `<link rel="canonical" href="${esc(og.canonical)}">${verify}${tags}${ld}`);
      if (og.status) res.status(og.status);
    }
    // the page's words, photos and prices in the HTML itself, for search engines and link previews that do not run the app;
    // the app replaces them as soon as it starts (they are removed, not moved, so nothing shifts on screen)
    if (meta.body) html = html.replace(/<div id="root">([\s\S]*?)<\/div>\s*<\/div>/, (all, inner) => `<div id="root">${inner}</div><div class="ssr-page">${meta.body}</div></div>`);
    // a product page's largest picture is its first photo: the same sizes as the page's own <img srcset>, started with the page
    if (meta.firstPhoto) {
      const u = (w) => `/api/shop/${encodeURIComponent(meta.firstPhoto.shop)}/photo/${Number(meta.firstPhoto.id)}?w=${w}`;
      html = html.replace('</head>', `<link rel="preload" as="image" href="${u(720)}" imagesrcset="${[480, 720, 1080, 1600].map((w) => `${u(w)} ${w}w`).join(', ')}" imagesizes="(max-width: 900px) 92vw, 55vw" fetchpriority="high"></head>`);
    }
    // shop pages: the product list starts downloading with the page, alongside the app's code, instead of after it.
    // Same request the app makes (fresh every time, never cached), so stock and prices are always current.
    if ((req.path === '/' || req.path === '/wishlist' || /^\/(shop|deals|collection|series)\//.test(req.path)) && (!s.site || s.site.storefront !== false)) {
      html = html.replace('</head>', () => '<link rel="preload" href="/api/market" as="fetch" crossorigin="anonymous"></head>');
      // the home, deal and collection pages also look up the home shop (same request the page makes)
      if (!/^\/shop\//.test(req.path)) html = html.replace('</head>', () => '<link rel="preload" href="/api/shop" as="fetch" crossorigin="anonymous"></head>');
      // a product page also needs that product's details (the same request the page makes)
      const pm = /^\/shop\/([a-z0-9-]{1,60})\/p\/(\d{1,12})(?:-[^/]*)?$/.exec(req.path);
      if (pm) html = html.replace('</head>', () => `<link rel="preload" href="/api/shop/${pm[1]}/items/${pm[2]}" as="fetch" crossorigin="anonymous"></head>`);
    }
    // the home page's largest picture is the coins banner (also on the deal pages): start it with the page instead of after the app has run
    if ((req.path === '/' || /^\/deals\//.test(req.path)) && ['glass', 'royalblack', 'editorial'].includes((s.site && s.site.homeSkin) || 'glass')) {
      // the compact hero's banner (phone and computer crops), or the admin's offer banner while it runs
      const hv = settings.heroView(s.hero);
      const pre = hv.promo
        ? `<link rel="preload" as="image" imagesrcset="/api/tile-art/${hv.imageMobile}?w=480 480w, /api/tile-art/${hv.imageMobile}?w=720 720w" imagesizes="100vw" media="(max-width: 760px)" fetchpriority="high">`
          + `<link rel="preload" as="image" imagesrcset="/api/tile-art/${hv.image}?w=720 720w, /api/tile-art/${hv.image}?w=1080 1080w, /api/tile-art/${hv.image}?w=1600 1600w" imagesizes="(max-width: 1280px) 64vw, 820px" media="(min-width: 761px)" fetchpriority="high">`
        : '<link rel="preload" as="image" type="image/avif" imagesrcset="/img/hero/m-480.avif 480w, /img/hero/m-756.avif 756w" imagesizes="100vw" media="(max-width: 760px)" fetchpriority="high">'
          + '<link rel="preload" as="image" type="image/avif" href="/img/hero/d-756.avif" media="(min-width: 761px)" fetchpriority="high">';
      html = html.replace('</head>', () => pre + '</head>');
    }
    {
      const pr = settings.THEME_PRESETS[s.theme.preset];
      // 369Numis Luxury Editorial (a home page style) dresses the whole site on the Glass engine; the saved theme stays as it is
      if (s.site && s.site.homeSkin === 'editorial') html = html.replace('<html lang="en">', '<html lang="en" data-preset="numis-editorial" data-brand="glass" data-ed="editorial" data-glass="0">');
      else html = html.replace('<html lang="en">', `<html lang="en" data-preset="${esc(s.theme.preset || 'custom')}"${pr && pr.brand ? ` data-brand="${esc(pr.brand)}"` : ''}${pr && pr.darkOnly ? ' data-theme="dark" data-dark-only="1"' : ''} data-glass="${s.theme.glass && !(pr && pr.looks) ? 1 : 0}">`);
    }
    // the public settings ride along with the page, so the app can draw at once instead of waiting for /api/settings/public
    // (type="application/json" is data, not a script: the Content Security Policy is not touched)
    {
      const boot = JSON.stringify({ ...(await settings.publicView()), version: pkg.version, androidApp: !!apkPath(cfg), ...(res.statusCode === 404 ? { notFound: req.path.replace(/\/+$/, '') || '/' } : {}) }).replace(/</g, '\\u003c');
      html = html.replace('</head>', () => `<script type="application/json" id="sh-settings">${boot}</script></head>`); // a function: a "$" in the settings is not a pattern
      // every page first asks who is signed in (the app waits for it): start that with the page, not after the app's code
      html = html.replace('</head>', () => '<link rel="preload" href="/api/auth/me" as="fetch" crossorigin="anonymous"></head>');
    }
    html = html
      .replace(/__APP_NAME__/g, esc(s.branding.appName))
      .replace(/__THEME_COLOR__/g, esc(s.theme.primary))
      .replace(/__BRAND_V__/g, String(s.branding.logoVersion || 0));
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(html);
  }));

  /* ---------------- errors ---------------- */
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = 500; let code = 'ERROR'; let message = 'Something went wrong on the server. Please try again.'; let extra;
    if (err instanceof AppError) { status = err.status; code = err.code; message = err.message; extra = err.extra; }
    else if (err && err.code === 'LIMIT_FILE_SIZE') { status = 400; code = 'VALIDATION'; message = 'The file is too large (max 15 MB).'; }
    else if (err && err.type === 'entity.parse.failed') { status = 400; code = 'VALIDATION'; message = 'Bad request.'; }
    else if (err && err.type === 'entity.too.large') { status = 413; code = 'VALIDATION'; message = 'The request is too large.'; }
    else if (err && /^SH00[123]$/.test(err.code)) { status = 409; code = err.code === 'SH001' ? 'SOLD' : err.code === 'SH002' ? 'ONE_OFF' : 'QUANTITY_ITEM'; message = err.message; extra = { itemId: Number(err.detail) || null }; }
    else if (err && err.code === '23505') { status = 409; code = 'CONFLICT'; message = 'This record already exists.'; }
    else if (err && err.code === '23503') { status = 409; code = 'CONFLICT'; message = 'This record is linked to other records.'; }
    else console.error('[error]', req.method, req.originalUrl, err && err.stack ? err.stack : err);
    if (res.headersSent) return res.end();
    res.status(status).json({ ok: false, error: { code, message, ...(extra ? { extra } : {}) } });
  });
  return app;
}

/** Link-preview tags (WhatsApp, Facebook) for shop and product pages: title, price and the first photo. */
const { isAppPath } = require('./lib/routes');

async function shopMeta(p, s, cfg) {
  let m = /^\/shop\/([a-z0-9-]{4,40})(?:\/p\/(\d{1,15}))?\/?$/.exec(p);
  if (!m && p === '/' && (await settings.get('market')).enabled !== false && (await settings.get('site')).storefront !== false) {
    return { type: 'website', title: s.branding.appName, description: s.branding.tagline ? `${s.branding.tagline} – old notes, coins & collectibles` : `Shop online at ${s.branding.appName}`, url: cfg.publicUrl + '/',
      image: `${cfg.publicUrl}/brand/icon-512.png?v=${s.branding.logoVersion || 0}` };
  }
  if (!m && p === '/') {
    const slug = await require('./routes/shop').homeShopSlug();
    if (slug) m = [p, slug, undefined];
  }
  if (!m) return null;
  const b = await db.one('SELECT id, name, currency, shop_slug, shop_note, address, offer_pct, offer_label, offer_until FROM businesses WHERE shop_slug = $1 AND shop_enabled', [m[1]]);
  if (!b) return null;
  const base = `${cfg.publicUrl}/shop/${b.shop_slug}`;
  const logo = `${cfg.publicUrl}/brand/icon-512.png?v=${s.branding.logoVersion || 0}`;
  if (!m[2]) return { type: 'website', title: b.name, description: b.shop_note || `Shop online at ${b.name}`, url: p === '/' ? cfg.publicUrl + '/' : base, image: logo };
  const it = await db.one(`SELECT i.id, i.name, i.code, i.sale_price, i.discount_pct, i.stock, i.grade, i.year_series, i.country, i.description,
      (SELECT f.id FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo' ORDER BY f.position, f.id LIMIT 1) AS photo
    FROM items i WHERE i.business_id = $1 AND i.id = $2 AND i.active AND i.in_shop`, [b.id, Number(m[2])]);
  if (!it) return null;
  const pr = require('./services/offers').priced(it.sale_price, it.discount_pct, b);
  const cur = b.currency || '₹';
  const price = `${cur}${pr.price.toLocaleString('en-IN')}` + (pr.off ? ` (${pr.off}% OFF, was ${cur}${pr.mrp.toLocaleString('en-IN')})` : '');
  const bits = [price, it.grade, it.year_series, it.country, Number(it.stock) > 0 ? 'In stock' : 'Sold out'].filter(Boolean).join(' · ');
  return { type: 'product', title: `${it.name} – ${b.name}`, description: (bits + (it.description ? ' — ' + it.description : '')).slice(0, 300), url: `${base}/p/${it.id}`,
    image: it.photo ? `${cfg.publicUrl}/api/shop/${b.shop_slug}/photo/${it.photo}?full=1` : logo };
}

const sendFile = (res, p) => new Promise((resolve, reject) => res.sendFile(p, (err) => (err ? reject(err) : resolve())));

/** Subresource Integrity from the files exactly as they are on this server: a checkout that changed line endings
    (git on Windows turns LF into CRLF) would otherwise no longer match the hashes made at build time, and the browser
    would refuse every script and stylesheet (white page). Hashes are kept until the file changes. */
const sriCache = new Map();
function withIntegrity(cfg, html) {
  return html.replace(/<(script|link)\b[^>]*>/g, (tag) => {
    const m = /\s(?:src|href)="(\/[^"?#]+\.(?:js|css))"/.exec(tag);
    if (!m) return tag;
    const file = path.join(cfg.publicDir, m[1]);
    let st; try { st = fs.statSync(file); } catch { return tag.replace(/\sintegrity="[^"]*"/, ''); }
    const key = file + ':' + st.mtimeMs + ':' + st.size;
    let h = sriCache.get(key);
    if (!h) { h = 'sha384-' + require('crypto').createHash('sha384').update(fs.readFileSync(file)).digest('base64'); sriCache.set(key, h); }
    const t = tag.replace(/\sintegrity="[^"]*"/, '');
    return t.replace(/\s*\/?>$/, ` integrity="${h}"${/crossorigin/.test(t) ? '' : ' crossorigin'}>`);
  });
}

function newestDistApk() {
  const dir = path.join(__dirname, '..', '..', 'dist'); // the project's dist folder (development / tests)
  try {
    const f = fs.readdirSync(dir).filter((n) => /^369numis-[\d.]+\.apk$/.test(n)).map((n) => path.join(dir, n));
    return f.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || null;
  } catch { return null; }
}
function apkPath(cfg) {
  const candidates = [cfg.apkFile, path.join(cfg.dataDir, '369numis.apk'), path.join(cfg.dataDir, 'SeetaramHisab.apk'), path.join(cfg.publicDir, 'downloads', '369numis.apk'), newestDistApk()].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}
/** Version (from the file name the installer saved next to the APK), size and date of the downloadable app. */
function apkInfo(cfg) {
  const p = apkPath(cfg);
  if (!p) return null;
  let name = path.basename(p);
  try { name = fs.readFileSync(path.join(path.dirname(p), '369numis-apk.txt'), 'utf8').trim() || name; } catch { /* no note: use the file's own name */ }
  const st = fs.statSync(p);
  const m = /(\d+\.\d+\.\d+)/.exec(name);
  return { available: true, version: m ? m[1] : null, sizeMB: Math.round(st.size / 1048576 * 10) / 10, bytes: st.size, updatedAt: st.mtime.toISOString(), url: '/download/android',
    sha256: sha256Of(p, st), minAndroid: 'Android 8.0 or newer' };
}
/** SHA-256 of the APK, worked out once per file version (size + date), so the page can show it and people can check the file. */
const shaCache = new Map();
function sha256Of(p, st) {
  const k = `${p}|${st.size}|${st.mtimeMs}`;
  if (!shaCache.has(k)) {
    shaCache.clear();
    shaCache.set(k, require('crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex'));
  }
  return shaCache.get(k);
}

module.exports = { createApp };
