'use strict';
/** /api/agent – AI Agent: social media posts (write with AI, design, schedule, approve, publish) and the Facebook / Instagram connection. */
const { who } = require('../services/aiusage');
const express = require('express');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, conflict } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const files = require('../services/files');
const activity = require('../services/activity');
const agent = require('../services/agent');
const { store, sniff } = require('./files');

const PLATFORMS = ['facebook', 'instagram'];
const EDITABLE = ['draft', 'scheduled', 'approved', 'failed', 'partly', 'missed'];

const ITEM_Q = `SELECT i.*, c.name AS category, sc.name AS subcategory,
  (SELECT f.id FROM files f WHERE f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo' ORDER BY f.position, f.id LIMIT 1) AS photo_id
  FROM items i LEFT JOIN categories c ON c.id = i.category_id LEFT JOIN categories sc ON sc.id = i.subcategory_id`;

function view(p) {
  if (!p) return p;
  const { approval_token: token, image_path: img, ...rest } = p;
  return { ...rest, has_image: !!img, image_v: img ? crypto.createHash('sha1').update(img).digest('hex').slice(0, 8) : null };
}

module.exports = function agentRoutes() {
  const r = express.Router();
  // AI Agent (posts, captions, description check, market prices): only users with AI turned on; links opened from emails / Facebook stay open
  r.use((req, res, next) => (/^\/(media|approval|meta\/callback)(\/|$)/.test(req.path) ? next() : require('../middleware').requireAi(req, res, next)));
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });

  async function loadPost(req, id) {
    const p = await db.one('SELECT * FROM social_posts WHERE business_id = $1 AND id = $2', [req.biz.id, v.id(id)]);
    if (!p) throw notFound('Post not found.');
    return p;
  }
  async function items(bizId, ids) {
    if (!ids.length) return [];
    const rows = await db.many(`${ITEM_Q} WHERE i.business_id = $1 AND i.id = ANY($2::bigint[])`, [bizId, ids]);
    return ids.map((id) => rows.find((x) => Number(x.id) === id)).filter(Boolean);
  }
  const itemIds = (x) => [...new Set((Array.isArray(x) ? x : []).map((i) => v.id(i, 'item')))].slice(0, 10);

  /* ---------------- overview ---------------- */
  r.get('/status', requireBiz('manager'), h(async (req) => {
    const ai = await agent.aiConfig();
    const m = await agent.metaConfig();
    const counts = await db.many('SELECT status, count(*)::int AS n FROM social_posts WHERE business_id = $1 GROUP BY status', [req.biz.id]);
    return {
      ai: { configured: ai.providers.length > 0, providers: ai.providers.map((p) => p.name) },
      meta: { appConfigured: !!(m.appId && m.secret), appId: m.appId, redirectUri: agent.redirectUri(), siteUrl: agent.publicUrl() },
      account: agent.publicAccount(await agent.account(req.biz.id)),
      counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
      shopUrl: req.biz.shop_slug ? `${agent.publicUrl()}/shop/${req.biz.shop_slug}` : null
    };
  }));

  /** The AI writes headline, caption and hashtags. */
  r.post('/write', requireBiz('manager'), h(async (req) => {
    const ids = itemIds(req.body.itemIds);
    if (!ids.length) throw bad('Choose at least one product.');
    const list = await items(req.biz.id, ids);
    if (!list.length) throw notFound('Product not found.');
    const opts = { tone: req.body.tone, language: req.body.language, occasion: v.str(req.body.occasion, { max: 120 }), extra: v.str(req.body.extra, { max: 500 }) };
    // never fails for want of AI: the next service, or a ready-made caption, is used (with a warning)
    return agent.withDeadline(80_000, () => agent.writeCaption(req.biz, list, opts), who(req));
  }));

  /** "Make one for me": a published product with a photo that was not posted lately, and the next free evening slot. */
  r.get('/suggest', requireBiz('manager'), h(async (req) => {
    const skip = (req.query.skip ? String(req.query.skip).split(',') : []).map(Number).filter(Number.isFinite).slice(0, 50);
    const it = await db.one(`${ITEM_Q}
      WHERE i.business_id = $1 AND i.active AND i.in_shop AND i.stock > 0 AND NOT (i.id = ANY($2::bigint[]))
        AND EXISTS (SELECT 1 FROM files f WHERE f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo')
      ORDER BY (SELECT max(p.created_at) FROM social_posts p WHERE p.business_id = i.business_id AND i.id = ANY(p.item_ids)) NULLS FIRST, i.sale_price DESC, random()
      LIMIT 1`, [req.biz.id, skip]);
    if (!it) throw bad('No product with a photo is ready to post. Add photos to your items first.');
    const taken = (await db.many(`SELECT scheduled_at FROM social_posts WHERE business_id = $1 AND scheduled_at > now() AND status IN ('scheduled','approved')`, [req.biz.id]))
      .map((x) => new Date(x.scheduled_at).toISOString().slice(0, 10));
    // 7:00 PM India time (13:30 UTC), first day from tomorrow without a post
    const d = new Date(); d.setUTCHours(13, 30, 0, 0);
    if (d.getTime() < Date.now() + 2 * 3600e3) d.setUTCDate(d.getUTCDate() + 1);
    for (let k = 0; k < 30 && taken.includes(d.toISOString().slice(0, 10)); k++) d.setUTCDate(d.getUTCDate() + 1);
    return { item: it, scheduledAt: d.toISOString() };
  }));

  /* ---------------- posts ---------------- */
  r.get('/posts', requireBiz('manager'), h(async (req) => {
    const where = ['p.business_id = $1']; const p = [req.biz.id];
    const tab = v.oneOf(req.query.tab, ['all', 'upcoming', 'approval', 'published', 'problems', 'drafts'], { def: 'all' });
    if (tab === 'upcoming') where.push(`p.status IN ('scheduled','approved')`);
    if (tab === 'approval') where.push(`p.status IN ('scheduled','missed') `);
    if (tab === 'published') where.push(`p.status IN ('published','partly')`);
    if (tab === 'problems') where.push(`p.status IN ('failed','partly','missed')`);
    if (tab === 'drafts') where.push(`p.status = 'draft'`);
    const rows = await db.many(`SELECT p.* FROM social_posts p WHERE ${where.join(' AND ')}
      ORDER BY (p.status IN ('scheduled','approved','missed')) DESC, COALESCE(p.scheduled_at, p.created_at) ${tab === 'upcoming' || tab === 'approval' ? 'ASC' : 'DESC'} LIMIT 300`, p);
    return rows.map(view);
  }));

  r.get('/posts/:id', requireBiz('manager'), h(async (req) => {
    const p = await loadPost(req, req.params.id);
    const list = await items(req.biz.id, (p.item_ids || []).map(Number));
    return { ...view(p), items: list.map((i) => ({ id: i.id, code: i.code, name: i.name, sale_price: i.sale_price, photo_id: i.photo_id })) };
  }));

  /** Create / change a post: multipart with "data" (JSON) and the picture "image" (JPEG, made in the browser). */
  function readData(req) {
    let d = {};
    try { d = typeof req.body.data === 'string' ? JSON.parse(req.body.data) : (req.body.data || req.body || {}); } catch (e) { throw bad('Bad request.'); }
    const platforms = (Array.isArray(d.platforms) ? d.platforms : []).filter((x) => PLATFORMS.includes(x));
    return {
      item_ids: itemIds(d.itemIds),
      headline: v.str(d.headline, { field: 'Headline', max: 120 }),
      caption: v.str(d.caption, { field: 'Caption', max: 2200 }),
      design: d.design && typeof d.design === 'object' ? JSON.stringify(d.design).length < 4000 ? d.design : {} : {},
      platforms: platforms.length ? platforms : PLATFORMS
    };
  }
  function saveImage(req) {
    const f = req.file;
    if (!f) return null;
    if (sniff(f.buffer) !== 'image/jpeg') throw bad('The picture must be a JPEG.');
    return store(req.biz.id, f.buffer, 'jpg');
  }

  r.post('/posts', requireBiz('manager'), upload.single('image'), h(async (req) => {
    const d = readData(req);
    const img = saveImage(req);
    const row = await db.one(`INSERT INTO social_posts(business_id, item_ids, headline, caption, design, image_path, platforms, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [req.biz.id, d.item_ids, d.headline, d.caption, d.design, img, d.platforms, req.user.id]);
    await activity.log(req, 'post.create', String(row.id), d.headline);
    return view(row);
  }));

  r.put('/posts/:id', requireBiz('manager'), upload.single('image'), h(async (req) => {
    const p = await loadPost(req, req.params.id);
    if (!EDITABLE.includes(p.status)) throw conflict(p.status === 'published' ? 'This post is already published. Make a copy to post again.' : 'This post cannot be changed now.');
    const d = readData(req);
    const img = saveImage(req);
    // a changed post must be approved again
    const status = ['approved'].includes(p.status) ? 'scheduled' : p.status;
    const row = await db.one(`UPDATE social_posts SET item_ids = $2, headline = $3, caption = $4, design = $5, image_path = COALESCE($6, image_path), platforms = $7,
      status = $8, approved_at = CASE WHEN $8 = 'scheduled' THEN NULL ELSE approved_at END, approval_sent_at = CASE WHEN $9 THEN NULL ELSE approval_sent_at END, updated_at = now()
      WHERE id = $1 RETURNING *`, [p.id, d.item_ids, d.headline, d.caption, d.design, img, d.platforms, status, p.status === 'approved']);
    if (img && p.image_path) files.removeQuiet(p.image_path);
    if (row.status === 'scheduled' && new Date(row.scheduled_at) <= new Date(Date.now() + 3600e3)) await agent.askApproval(row);
    return view(await db.one('SELECT * FROM social_posts WHERE id = $1', [p.id]));
  }));

  r.post('/posts/:id/copy', requireBiz('manager'), h(async (req) => {
    const p = await loadPost(req, req.params.id);
    let img = null;
    if (p.image_path && fs.existsSync(files.abs(p.image_path))) img = store(req.biz.id, fs.readFileSync(files.abs(p.image_path)), 'jpg');
    const row = await db.one(`INSERT INTO social_posts(business_id, item_ids, headline, caption, design, image_path, platforms, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [req.biz.id, p.item_ids, p.headline, p.caption, p.design, img, p.platforms, req.user.id]);
    return view(row);
  }));

  /** Set the time. The post then waits for approval (asked 1 hour before). */
  r.post('/posts/:id/schedule', requireBiz('manager'), h(async (req) => {
    const p = await loadPost(req, req.params.id);
    if (!EDITABLE.includes(p.status)) throw conflict('This post cannot be scheduled now.');
    if (!p.image_path) throw bad('Save the post with its picture first.');
    const at = v.datetime(req.body.scheduledAt, { field: 'Date & time' });
    if (new Date(at) < new Date(Date.now() + 60e3)) throw bad('Pick a time in the future (or use Publish now).');
    if (new Date(at) > new Date(Date.now() + 180 * 86400e3)) throw bad('Pick a time within the next 6 months.');
    const approveNow = v.bool(req.body.approve, false);
    let row = await db.one(`UPDATE social_posts SET scheduled_at = $2, status = $3, approved_at = $4, approved_by = $5, approval_sent_at = NULL, error = NULL, updated_at = now()
      WHERE id = $1 RETURNING *`, [p.id, at, approveNow ? 'approved' : 'scheduled', approveNow ? new Date() : null, approveNow ? req.user.id : null]);
    if (!approveNow && new Date(at) <= new Date(Date.now() + 3600e3)) { await agent.askApproval(row); row = await db.one('SELECT * FROM social_posts WHERE id = $1', [p.id]); }
    await activity.log(req, 'post.schedule', String(p.id), at);
    return view(row);
  }));

  async function approve(p, userId) {
    if (!['scheduled', 'missed'].includes(p.status)) throw conflict(p.status === 'approved' ? 'Already approved.' : 'This post is not waiting for approval.');
    if (p.status === 'missed' || new Date(p.scheduled_at) <= new Date()) {
      await db.q(`UPDATE social_posts SET approved_at = now(), approved_by = $2 WHERE id = $1`, [p.id, userId]);
      return agent.publish(p.id); // its time has passed: publish now
    }
    return db.one(`UPDATE social_posts SET status = 'approved', approved_at = now(), approved_by = $2, updated_at = now() WHERE id = $1 RETURNING *`, [p.id, userId]);
  }

  r.post('/posts/:id/approve', requireBiz('manager'), h(async (req) => {
    const row = await approve(await loadPost(req, req.params.id), req.user.id);
    await activity.log(req, 'post.approve', String(row.id), '');
    return view(row);
  }));

  r.post('/posts/:id/publish-now', requireBiz('manager'), h(async (req) => {
    const p = await loadPost(req, req.params.id);
    if (!EDITABLE.includes(p.status)) throw conflict(p.status === 'published' ? 'Already published.' : 'This post cannot be published now.');
    if (!p.image_path) throw bad('Save the post with its picture first.');
    await db.q(`UPDATE social_posts SET approved_at = now(), approved_by = $2, scheduled_at = COALESCE(scheduled_at, now()) WHERE id = $1`, [p.id, req.user.id]);
    const row = await agent.publish(p.id);
    await activity.log(req, 'post.publish', String(p.id), row.status);
    return view(row);
  }));

  /** Back to draft (not scheduled any more). */
  r.post('/posts/:id/unschedule', requireBiz('manager'), h(async (req) => {
    const p = await loadPost(req, req.params.id);
    if (!['scheduled', 'approved', 'missed'].includes(p.status)) throw conflict('This post is not scheduled.');
    return view(await db.one(`UPDATE social_posts SET status = 'draft', scheduled_at = NULL, approved_at = NULL, approval_sent_at = NULL, approval_token = NULL, updated_at = now() WHERE id = $1 RETURNING *`, [p.id]));
  }));

  r.delete('/posts/:id', requireBiz('manager'), h(async (req) => {
    const p = await loadPost(req, req.params.id);
    if (p.status === 'publishing') throw conflict('The post is being published right now. Try again in a minute.');
    await db.q('DELETE FROM social_posts WHERE id = $1', [p.id]);
    files.removeQuiet(p.image_path);
    await activity.log(req, 'post.delete', String(p.id), p.headline);
    return { ok: true };
  }));

  async function sendImage(res, p) {
    if (!p || !p.image_path || !fs.existsSync(files.abs(p.image_path))) throw notFound();
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    await new Promise((resolve, reject) => { const s = fs.createReadStream(files.abs(p.image_path)); s.on('error', reject); s.on('end', resolve); s.pipe(res); });
  }
  r.get('/posts/:id/image', requireBiz('manager'), h(async (req, res) => sendImage(res, await loadPost(req, req.params.id))));

  /** The picture for Instagram and the approval email (signed address, no sign-in). */
  r.get('/media/:id/:sig.jpg', h(async (req, res) => {
    const p = await db.one('SELECT * FROM social_posts WHERE id = $1', [v.id(req.params.id)]);
    if (!p || !p.image_path) throw notFound();
    const good = agent.mediaSig(p);
    if (good.length !== String(req.params.sig).length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(String(req.params.sig)))) throw notFound();
    await sendImage(res, p);
  }));

  /* ---------------- approval link from the email (no sign-in needed) ---------------- */
  async function byToken(token) {
    if (!/^[a-f0-9]{48}$/.test(String(token))) throw notFound('This approval link is not valid.');
    const p = await db.one(`SELECT p.*, b.name AS business FROM social_posts p JOIN businesses b ON b.id = p.business_id WHERE p.approval_token = $1`, [String(token)]);
    if (!p) throw notFound('This approval link is not valid any more.');
    return p;
  }
  r.get('/approval/:token', h(async (req) => {
    const p = await byToken(req.params.token);
    return { id: p.id, business: p.business, headline: p.headline, caption: p.caption, platforms: p.platforms, scheduled_at: p.scheduled_at, status: p.status,
      imageUrl: p.image_path ? agent.mediaUrl(p).slice(agent.publicUrl().length) : null, error: p.error };
  }));
  r.post('/approval/:token', h(async (req) => {
    const p = await byToken(req.params.token);
    const row = await approve(p, null);
    return { status: row.status, scheduled_at: row.scheduled_at, error: row.error };
  }));

  /* ---------------- Facebook / Instagram connection ---------------- */
  r.get('/meta/connect', requireBiz('manager'), h(async (req) => ({ url: await agent.loginUrl(req.biz.id, req.user.id, req.query.app === '1') })));

  /** Facebook sends the browser back here after "Connect". From the Android app that is the phone's browser, which is
      not signed in here: it gets a page that says to go back to the app (the app reloads the connection itself). */
  r.get('/meta/callback', h(async (req, res) => {
    const app = agent.stateFromApp(req.query.state);
    const back = (q) => res.redirect(302, (app ? '/agent-connected?' : '/agent/connections?') + new URLSearchParams(q).toString());
    if (req.query.error) return back({ error: String(req.query.error_description || req.query.error).slice(0, 200) });
    try {
      const out = await agent.finishLogin(String(req.query.code || ''), String(req.query.state || ''));
      return back({ connected: '1', pages: String(out.pages) });
    } catch (e) { return back({ error: String(e.message || e).slice(0, 300) }); }
  }));

  r.post('/meta/page', requireBiz('manager'), h(async (req) => {
    await agent.choosePage(req.biz.id, req.user.id, v.str(req.body.pageId, { field: 'Page', required: true, max: 40 }));
    await activity.log(req, 'agent.connect', 'facebook', '');
    return agent.publicAccount(await agent.account(req.biz.id));
  }));

  /** Paste a Page access token (from Meta's Graph API Explorer or Business settings) instead of "Connect with Facebook". */
  r.put('/meta/manual', requireBiz('manager'), h(async (req) => {
    const pageId = v.str(req.body.pageId, { field: 'Facebook Page ID', required: true, max: 40 });
    const token = v.str(req.body.pageToken, { field: 'Page access token', required: true, max: 1000 }).replace(/\s+/g, '');
    if (!/^\d+$/.test(pageId)) throw bad('The Facebook Page ID is a number (Page → About → Page transparency, or the page settings).');
    let page;
    try { page = await agent.inspectPage(pageId, token); } catch (e) { throw bad(e.message + ' – check the Page ID and the token.'); }
    const igId = v.str(req.body.igUserId, { max: 40 });
    await agent.savePage(req.biz.id, req.user.id, page, token, igId ? { id: igId, username: page.ig && page.ig.id === igId ? page.ig.username : '' } : null);
    await activity.log(req, 'agent.connect', 'manual', page.name);
    return agent.publicAccount(await agent.account(req.biz.id));
  }));

  r.post('/meta/check', requireBiz('manager'), h(async (req) => {
    const a = await agent.account(req.biz.id);
    if (!a || !a.pageToken) throw bad('Not connected yet.');
    try {
      const page = await agent.inspectPage(a.fb_page_id, a.pageToken);
      if (page.ig && page.ig.id !== a.ig_user_id && !a.ig_user_id) await db.q('UPDATE social_accounts SET ig_user_id = $2, ig_username = $3 WHERE business_id = $1', [req.biz.id, page.ig.id, page.ig.username]);
      const scopes = await agent.tokenScopes(a.pageToken);
      if (scopes) {
        const missing = [...agent.PAGE_PERMS, ...(page.ig ? agent.IG_PERMS : [])].filter((x) => !scopes.includes(x) && !(x === 'instagram_content_publish' && scopes.includes('instagram_content_publishing')));
        if (missing.length) return { ok: false, perm: true, error: `Connected to ${page.name}, but Facebook did not give these permissions: ${missing.join(', ')}. Add them to the Facebook app (Use cases / Login configuration), then press Connect again and allow all of them.` };
      }
      return { ok: true, page: page.name, instagram: page.ig ? page.ig.username || page.ig.id : null };
    } catch (e) { return { ok: false, error: e.message, expired: !!e.expired }; }
  }));

  r.delete('/meta', requireBiz('manager'), h(async (req) => {
    await db.q('DELETE FROM social_accounts WHERE business_id = $1', [req.biz.id]);
    await activity.log(req, 'agent.disconnect', 'facebook', '');
    return { ok: true };
  }));

  /* ---------- AI description check: suggestions wait for approval; every approved change can be undone ---------- */
  const SUG_Q = `SELECT s.*, i.name AS item_name, i.code AS item_code, i.description AS current_value,
    (SELECT f.id FROM files f WHERE f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo' ORDER BY f.position, f.id LIMIT 1) AS photo_id,
    u.name AS decided_by_name
    FROM ai_suggestions s JOIN items i ON i.id = s.item_id LEFT JOIN users u ON u.id = s.decided_by`;
  async function loadSug(req) {
    const s = await db.one(SUG_Q + ' WHERE s.business_id = $1 AND s.id = $2', [req.biz.id, v.id(req.params.id)]);
    if (!s) throw notFound('Suggestion not found.');
    return s;
  }

  r.get('/desc-check', requireBiz('manager'), h(async (req) => {
    const st = v.oneOf(req.query.status, ['pending', 'approved', 'rejected', 'stale', 'undone', 'done'], { def: 'pending' });
    const where = st === 'done' ? `s.status IN ('approved','rejected','stale','undone')` : 's.status = $2';
    const [counts, list, totals] = await Promise.all([
      db.many('SELECT status, count(*)::int AS n FROM ai_suggestions WHERE business_id = $1 GROUP BY status', [req.biz.id]),
      db.many(`${SUG_Q} WHERE s.business_id = $1 AND ${where} ORDER BY ${st === 'pending' ? 's.id' : 's.decided_at DESC NULLS LAST, s.id DESC'} LIMIT 300`, st === 'done' ? [req.biz.id] : [req.biz.id, st]),
      db.one(`SELECT count(*)::int AS items, count(*) FILTER (WHERE trim(description) = '')::int AS empty FROM items WHERE business_id = $1 AND active`, [req.biz.id])
    ]);
    return { counts: Object.fromEntries(counts.map((c) => [c.status, c.n])), list, items: totals.items, empty: totals.empty, ai: (await agent.aiConfig()).providers.map((p) => p.name) };
  }));

  /* ---------- Market prices: what the same item sells for on other portals (AI with web search) ---------- */
  r.get('/price-check', requireBiz('manager'), h(async (req) => {
    const list = await db.many(`SELECT i.id, i.code, i.name, i.sale_price, i.cost_price, i.grade, i.country, i.denomination, i.year_series,
        c.name AS category,
        (SELECT f.id FROM files f WHERE f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo' ORDER BY f.position, f.id LIMIT 1) AS photo_id,
        p.found, p.low, p.high, p.typical, p.confidence, p.matches, p.note, p.by, p.our_price, p.checked_at
      FROM items i LEFT JOIN categories c ON c.id = i.category_id
      LEFT JOIN price_checks p ON p.business_id = i.business_id AND p.item_id = i.id
      WHERE i.business_id = $1 AND i.active ORDER BY i.id`, [req.biz.id]);
    return { list, ai: (await agent.aiConfig()).providers.map((p) => p.name) };
  }));

  /** Checks one item; the page calls it item after item. */
  r.post('/price-check/run', requireBiz('manager'), h(async (req) => {
    require('../middleware').limit(req, 'price-check:' + req.biz.id, 600, 60 * 60e3, 'Too many AI requests. Please wait a while.');
    const it = await db.one(`SELECT i.*, c.name AS category, sc.name AS subcategory FROM items i LEFT JOIN categories c ON c.id = i.category_id
      LEFT JOIN categories sc ON sc.id = i.subcategory_id WHERE i.business_id = $1 AND i.id = $2`, [req.biz.id, v.id(req.body.id)]);
    if (!it) throw notFound();
    const biz = await db.one('SELECT * FROM businesses WHERE id = $1', [req.biz.id]);
    let out;
    try { out = await agent.withDeadline(80_000, () => agent.marketPrice(biz, it), who(req)); } catch (e) {
      throw bad(e.message, { transient: !!e.transient, noKey: !!e.noKey, rateLimit: !!e.rateLimit, daily: !!e.daily, retryAfter: e.retryAfter || 0 });
    }
    return db.one(`INSERT INTO price_checks(business_id, item_id, found, low, high, typical, confidence, matches, note, by, our_price, checked_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now())
      ON CONFLICT (business_id, item_id) DO UPDATE SET found = EXCLUDED.found, low = EXCLUDED.low, high = EXCLUDED.high, typical = EXCLUDED.typical,
        confidence = EXCLUDED.confidence, matches = EXCLUDED.matches, note = EXCLUDED.note, by = EXCLUDED.by, our_price = EXCLUDED.our_price, checked_at = now()
      RETURNING item_id AS id, found, low, high, typical, confidence, matches, note, by, our_price, checked_at`,
      [req.biz.id, it.id, out.found, out.low, out.high, out.typical, out.confidence, JSON.stringify(out.matches), out.note, out.by, it.sale_price])
      .then(async (row) => {
        // price history: every check is kept as an estimate with its source, so trends stay visible
        if (row.found && (row.typical || row.low || row.high)) {
          const url = (Array.isArray(out.matches) && out.matches.find((m) => m && /^https:\/\//.test(m.url || '')) || {}).url || '';
          await db.q(`INSERT INTO market_prices(business_id, item_id, kind, low, high, amount, source, source_url, note, created_by) VALUES ($1,$2,'estimate',$3,$4,$5,$6,$7,$8,$9)`,
            [req.biz.id, it.id, row.low, row.high, row.typical, `AI price check (${row.confidence} confidence${out.by ? ', ' + out.by : ''})`.slice(0, 200), url.slice(0, 500), String(row.note || '').slice(0, 500), req.user.id]);
        }
        return row;
      });
  }));

  /** Sets the sale price (only when the dealer presses it). */
  r.post('/price-check/:id/apply', requireBiz('manager'), h(async (req) => {
    const price = Number(req.body.price);
    if (!(price > 0 && price < 1e10)) throw bad('Enter a price.');
    const row = await db.actor.as('ai', () => db.one('UPDATE items SET sale_price = $3, updated_at = now() WHERE business_id = $1 AND id = $2 RETURNING id, sale_price', [req.biz.id, v.id(req.params.id), Math.round(price * 100) / 100]));
    if (!row) throw notFound();
    await require('../services/activity').log(req, 'item.price_from_market', String(row.id), String(row.sale_price));
    return row;
  }));

  /** Checks the next few items (after = last item id checked). Called again and again by the page until done. */
  r.post('/desc-check/run', requireBiz('manager'), h(async (req) => {
    require('../middleware').limit(req, 'desc-check:' + req.biz.id, 400, 60 * 60e3, 'Too many AI requests. Please wait a while.');
    const after = Number(req.body.after) > 0 ? Number(req.body.after) : 0;
    const size = Math.min(15, Math.max(1, Number(req.body.size) || 8));
    const writeEmpty = !!req.body.writeEmpty;
    const rows = await db.many(`${ITEM_Q} WHERE i.business_id = $1 AND i.active AND i.id > $2
      AND NOT EXISTS (SELECT 1 FROM ai_suggestions s WHERE s.item_id = i.id AND s.status = 'pending')
      ${writeEmpty ? '' : `AND trim(i.description) <> ''`}
      ORDER BY i.id LIMIT $3`, [req.biz.id, after, req.body.skip ? 1 : size]);
    if (!rows.length) return { checked: 0, suggested: 0, next: after, done: true };
    const leftAfter = async (id) => (await db.one(`SELECT count(*)::int AS n FROM items i WHERE i.business_id = $1 AND i.active AND i.id > $2 ${writeEmpty ? '' : `AND trim(i.description) <> ''`}`, [req.biz.id, id])).n;
    if (req.body.skip) { // the AI could not answer for this item: go on with the next one
      const next = Number(rows[0].id); const left = await leftAfter(next);
      return { checked: 0, suggested: 0, skipped: { id: next, code: rows[0].code, name: rows[0].name }, next, done: left === 0, left };
    }
    const biz = await db.one('SELECT * FROM businesses WHERE id = $1', [req.biz.id]);
    let out;
    // stays well inside the website's 2-minute limit; a slow AI is retried by the page with fewer items
    try { out = await agent.withDeadline(80_000, () => agent.checkDescriptions(biz, rows, { writeEmpty }), who(req)); } catch (e) {
      throw bad(e.message, { transient: !!e.transient, noKey: !!e.noKey, rateLimit: !!e.rateLimit, retryAfter: e.retryAfter || null });
    }
    for (const x of out.results) {
      const it = rows.find((i) => Number(i.id) === x.id);
      await db.q(`INSERT INTO ai_suggestions(business_id, item_id, field, old_value, new_value, reason, by_ai) VALUES ($1,$2,'description',$3,$4,$5,$6)`,
        [req.biz.id, x.id, it.description || '', x.description, x.reason, out.by]);
    }
    const next = Number(rows[rows.length - 1].id);
    const left = await leftAfter(next);
    if (out.results.length) await activity.log(req, 'ai.desc_check', String(next), `${out.results.length} suggestion(s) by ${out.by}`);
    return { checked: rows.length, suggested: out.results.length, next, done: left === 0, left, by: out.by };
  }));

  async function approveOne(req, s, value) {
    if (s.status !== 'pending') throw bad('This suggestion was already ' + s.status + '.');
    const text = value == null ? s.new_value : v.str(value, { max: 4000 });
    // only if nobody changed the description in the meantime
    const it = await db.actor.as('ai', () => db.one(`UPDATE items SET description = $4, updated_at = now() WHERE business_id = $1 AND id = $2 AND description = $3 RETURNING id`, [req.biz.id, s.item_id, s.old_value, text]));
    if (!it) {
      await db.q(`UPDATE ai_suggestions SET status = 'stale', decided_by = $2, decided_at = now() WHERE id = $1`, [s.id, req.user.id]);
      throw conflict('The description of this item was changed after the check, so nothing was changed. Run the check again for it.');
    }
    await db.q(`UPDATE ai_suggestions SET status = 'approved', new_value = $3, decided_by = $2, decided_at = now() WHERE id = $1`, [s.id, req.user.id, text]);
    await activity.log(req, 'ai.desc_approve', String(s.item_id), (s.item_code || '') + ' ' + (s.item_name || ''));
  }

  r.post('/desc-check/:id/approve', requireBiz('manager'), h(async (req) => {
    await approveOne(req, await loadSug(req), req.body && req.body.value != null ? req.body.value : null);
    return loadSug(req);
  }));

  r.post('/desc-check/approve', requireBiz('manager'), h(async (req) => {
    const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter((x) => x > 0).slice(0, 300);
    let approved = 0; const failed = [];
    for (const id of ids) {
      const s = await db.one(SUG_Q + ' WHERE s.business_id = $1 AND s.id = $2', [req.biz.id, id]);
      if (!s) continue;
      try { await approveOne(req, s, null); approved++; } catch (e) { failed.push({ id, item: s.item_name, message: e.message }); }
    }
    return { approved, failed };
  }));

  r.post('/desc-check/:id/reject', requireBiz('manager'), h(async (req) => {
    const s = await loadSug(req);
    if (s.status !== 'pending') throw bad('This suggestion was already ' + s.status + '.');
    await db.q(`UPDATE ai_suggestions SET status = 'rejected', decided_by = $2, decided_at = now() WHERE id = $1`, [s.id, req.user.id]);
    return loadSug(req);
  }));

  /** Puts the old description back (only if it was not changed again since). */
  r.post('/desc-check/:id/undo', requireBiz('manager'), h(async (req) => {
    const s = await loadSug(req);
    if (s.status !== 'approved') throw bad('Only an approved change can be undone.');
    const it = await db.one(`UPDATE items SET description = $4, updated_at = now() WHERE business_id = $1 AND id = $2 AND description = $3 RETURNING id`, [req.biz.id, s.item_id, s.new_value, s.old_value]);
    if (!it) throw conflict('The description was changed again after this approval, so it was not put back. Open the item to edit it.');
    await db.q(`UPDATE ai_suggestions SET status = 'undone', decided_by = $2, decided_at = now() WHERE id = $1`, [s.id, req.user.id]);
    await activity.log(req, 'ai.desc_undo', String(s.item_id), (s.item_code || '') + ' ' + (s.item_name || ''));
    return loadSug(req);
  }));

  return r;
};
