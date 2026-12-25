'use strict';
/* Feedback. Mounted at /api/feedback.
   - Anyone (signed in or not): send a problem report, a suggestion or an "other" note, with an optional screenshot;
     or a quick "How's your experience?" rating (1–5 with an optional comment).
   - Signed-in shoppers: a one-tap rating of a delivered order (once per order).
   - Site admin: list with filters, open / close with a private note, see the screenshot.
   Privacy: no IP address or device details are stored; the person's name and email are shown to the admin only when
   they were signed in; deleting the account clears the link (and the screenshots). Rate limited per person / IP. */
const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound } = require('../lib/errors');
const { requireAuth, requireAdmin, limit } = require('../middleware');

const KINDS = ['bug', 'suggestion', 'other', 'sentiment', 'purchase'];
const SHOT_MAX = 1.2 * 1024 * 1024; // bytes after decoding (the JSON body limit is 2 MB; the browser shrinks the picture first)
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
const out = (r) => ({
  id: Number(r.id), kind: r.kind, rating: r.rating == null ? null : Number(r.rating), message: r.message, page: r.page,
  orderId: r.order_id == null ? null : Number(r.order_id), screenshot: !!r.screenshot, contactOk: !!r.contact_ok, lang: r.lang,
  status: r.status, note: r.admin_note, at: r.created_at, closedAt: r.closed_at,
  user: r.user_id ? { id: Number(r.user_id), name: r.user_name || '', email: r.contact_ok ? r.user_email || '' : '' } : null
});

function feedbackRoutes(cfg) {
  const r = express.Router();
  const dir = path.join(cfg.dataDir, 'feedback');

  /** a PNG / JPEG / WebP data URL → saved file name (the bytes are checked, not just the label) */
  function saveShot(dataUrl) {
    if (!dataUrl) return null;
    const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
    if (!m) throw bad('The screenshot must be a PNG, JPEG or WebP picture.');
    const buf = require('../lib/stripmeta').strip(Buffer.from(m[2], 'base64'), 'image/' + m[1]); // no GPS / EXIF kept
    if (buf.length > SHOT_MAX) throw bad('The screenshot is too big (1.2 MB at most).');
    const png = buf[0] === 0x89 && buf[1] === 0x50; const jpg = buf[0] === 0xff && buf[1] === 0xd8; const webp = buf.slice(8, 12).toString() === 'WEBP';
    if (!(png || jpg || webp)) throw bad('The screenshot is not a picture.');
    fs.mkdirSync(dir, { recursive: true });
    const name = `${Date.now().toString(36)}-${require('crypto').randomBytes(6).toString('hex')}.${png ? 'png' : jpg ? 'jpg' : 'webp'}`;
    fs.writeFileSync(path.join(dir, name), buf);
    return name;
  }

  r.post('/', h(async (req) => {
    const b = req.body || {};
    const who = req.user ? 'u' + req.user.id : 'ip' + req.ip;
    limit(req, 'feedback:' + who, 8, 60 * 60e3, 'Thank you – you have sent a lot of feedback in the last hour. Please try again later.');
    const kind = KINDS.includes(b.kind) ? b.kind : null;
    if (!kind || kind === 'purchase') throw bad('Choose what kind of feedback this is.');
    const rating = b.rating == null || b.rating === '' ? null : Math.round(Number(b.rating));
    if (rating != null && !(rating >= 1 && rating <= 5)) throw bad('The rating is 1 to 5.');
    const message = clean(b.message, 2000);
    if (kind === 'sentiment' ? rating == null : message.length < 3) throw bad(kind === 'sentiment' ? 'Choose how it went.' : 'Please write a few words.');
    const shot = kind === 'sentiment' ? null : saveShot(b.screenshot);
    const row = await db.one(`INSERT INTO feedback (user_id, kind, rating, message, page, screenshot, contact_ok, lang)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [req.user ? req.user.id : null, kind, rating, message, clean(b.page, 200), shot, !!(req.user && b.contactOk), ['en', 'hi', 'hl'].includes(b.lang) ? b.lang : 'en']);
    return { ok: true, id: Number(row.id) };
  }));

  /** one-tap rating of an order the shopper received (once per order; again = change it) */
  r.post('/order/:id', requireAuth, h(async (req) => {
    limit(req, 'feedback-order:' + req.user.id, 30, 60 * 60e3);
    const o = await db.one(`SELECT id FROM orders WHERE id = $1 AND user_id = $2 AND status = 'delivered'`, [v.id(req.params.id), req.user.id]);
    if (!o) throw notFound('Order not found, or not delivered yet.');
    const rating = Math.round(Number((req.body || {}).rating));
    if (!(rating >= 1 && rating <= 5)) throw bad('The rating is 1 to 5.');
    const message = clean((req.body || {}).message, 1000);
    await db.q(`INSERT INTO feedback (user_id, kind, rating, message, page, order_id) VALUES ($1, 'purchase', $2, $3, 'order', $4)
      ON CONFLICT (user_id, order_id) WHERE kind = 'purchase' AND user_id IS NOT NULL DO UPDATE SET rating = EXCLUDED.rating,
      message = CASE WHEN EXCLUDED.message <> '' THEN EXCLUDED.message ELSE feedback.message END`, [req.user.id, rating, message, o.id]);
    return { ok: true };
  }));
  /** the shopper's own order ratings (to show "You rated 5★") */
  r.get('/orders', requireAuth, h(async (req) => {
    const rows = await db.many(`SELECT order_id, rating FROM feedback WHERE user_id = $1 AND kind = 'purchase'`, [req.user.id]);
    return Object.fromEntries(rows.map((x) => [Number(x.order_id), Number(x.rating)]));
  }));

  // ---------------- site admin ----------------
  r.get('/admin', requireAuth, requireAdmin, h(async (req) => {
    const q = req.query || {};
    const where = []; const args = [];
    if (['open', 'closed'].includes(q.status)) { args.push(q.status); where.push(`f.status = $${args.length}`); }
    if (KINDS.includes(q.kind)) { args.push(q.kind); where.push(`f.kind = $${args.length}`); }
    if (q.q) { args.push('%' + String(q.q).slice(0, 80).replace(/[%_\\]/g, '\\$&') + '%'); where.push(`(f.message ILIKE $${args.length} OR f.page ILIKE $${args.length})`); }
    const page = Math.max(1, Math.min(500, Number(q.page) || 1));
    const rows = await db.many(`SELECT f.*, u.name AS user_name, u.email AS user_email FROM feedback f LEFT JOIN users u ON u.id = f.user_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY f.created_at DESC LIMIT 51 OFFSET ${(page - 1) * 50}`, args);
    const counts = await db.many(`SELECT status, kind, count(*)::int AS n, round(avg(rating)::numeric, 1) AS avg FROM feedback GROUP BY status, kind`);
    return { rows: rows.slice(0, 50).map(out), more: rows.length > 50, counts: counts.map((c) => ({ status: c.status, kind: c.kind, n: c.n, avg: c.avg == null ? null : Number(c.avg) })) };
  }));
  r.put('/admin/:id', requireAuth, requireAdmin, h(async (req) => {
    const b = req.body || {};
    const status = ['open', 'closed'].includes(b.status) ? b.status : null;
    const row = await db.one(`UPDATE feedback SET status = COALESCE($2, status), admin_note = COALESCE($3, admin_note),
      closed_at = CASE WHEN $2 = 'closed' THEN COALESCE(closed_at, now()) WHEN $2 = 'open' THEN NULL ELSE closed_at END
      WHERE id = $1 RETURNING *`, [v.id(req.params.id), status, b.note == null ? null : clean(b.note, 1000)]);
    if (!row) throw notFound('Feedback not found.');
    return out(row);
  }));
  r.get('/admin/:id/screenshot', requireAuth, requireAdmin, h(async (req, res) => {
    const row = await db.one('SELECT screenshot FROM feedback WHERE id = $1', [v.id(req.params.id)]);
    if (!row || !row.screenshot || !/^[a-z0-9-]+\.(png|jpg|webp)$/.test(row.screenshot)) throw notFound('No screenshot.');
    const file = path.join(dir, row.screenshot);
    if (!fs.existsSync(file)) throw notFound('No screenshot.');
    res.setHeader('Content-Type', row.screenshot.endsWith('png') ? 'image/png' : row.screenshot.endsWith('webp') ? 'image/webp' : 'image/jpeg');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(fs.readFileSync(file));
    return undefined;
  }));
  return r;
}

/** account deletion: forget who sent the feedback and delete their screenshots (the text stays, anonymous) */
async function forgetUser(c, cfg, uid) {
  const rows = await c.many('SELECT screenshot FROM feedback WHERE user_id = $1 AND screenshot IS NOT NULL', [uid]).catch(() => []);
  for (const x of rows) { if (/^[a-z0-9-]+\.(png|jpg|webp)$/.test(x.screenshot)) { try { fs.rmSync(path.join(cfg.dataDir, 'feedback', x.screenshot), { force: true }); } catch (e) { /* ignore */ } } }
  await c.q('UPDATE feedback SET user_id = NULL, screenshot = NULL, contact_ok = false WHERE user_id = $1', [uid]).catch(() => {});
}

module.exports = feedbackRoutes;
module.exports.forgetUser = forgetUser;
