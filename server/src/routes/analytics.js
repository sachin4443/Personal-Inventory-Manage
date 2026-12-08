'use strict';
/**
 * Website visits. The web app sends POST /api/track on every page change; the visitor is a random id in a cookie (sh_vid),
 * nothing personal is stored. Site admins see the totals in Admin → Analytics (GET /api/admin/analytics).
 */
const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { parseCookies, hit } = require('../middleware');

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|lighthouse|pingdom|monitor|curl|wget|python|java\//i;

function device(ua) {
  if (/SeetaramApp\//.test(ua)) return 'android-app';
  if (/iPad|Tablet/i.test(ua)) return 'tablet';
  if (/Mobi|Android|iPhone/i.test(ua)) return 'mobile';
  return 'desktop';
}

module.exports = function trackRoutes(cfg) {
  const r = express.Router();
  const ownHost = (() => { try { return new URL(cfg.publicUrl).host; } catch (e) { return ''; } })();

  r.post('/', h(async (req, res) => {
    const ua = String(req.headers['user-agent'] || '');
    if (!ua || BOT.test(ua)) return { ok: true };
    if (!hit('track:' + req.ip, 120, 60e3)) return { ok: true };
    let vid = parseCookies(req.headers.cookie).sh_vid;
    if (!vid || !/^[a-f0-9]{32}$/.test(vid)) {
      vid = crypto.randomBytes(16).toString('hex');
      res.setHeader('Set-Cookie', `sh_vid=${vid}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${cfg.cookieSecure ? '; Secure' : ''}`);
    }
    const p = String((req.body && req.body.path) || '/').split('?')[0].slice(0, 200) || '/';
    let kind = 'app'; let bizId = null; let itemId = null;
    const m = /^\/shop\/([a-z0-9-]{4,40})(?:\/p\/(\d{1,15}))?/.exec(p);
    if (m) {
      const b = await db.one('SELECT id FROM businesses WHERE shop_slug = $1', [m[1]]);
      bizId = b ? b.id : null;
      kind = m[2] ? 'product' : 'shop';
      if (m[2] && bizId) { const it = await db.one('SELECT id FROM items WHERE business_id = $1 AND id = $2', [bizId, Number(m[2])]); itemId = it ? it.id : null; }
    } else if (/^\/(login|register)/.test(p) || (!req.user && p === '/')) kind = 'login';
    else if (/^\/p\//.test(p)) kind = 'catalogue';
    let ref = '';
    try { const u = new URL(String((req.body && req.body.ref) || '')); if (u.host && u.host !== ownHost) ref = u.host.replace(/^www\./, '').slice(0, 100); } catch (e) { /* none */ }
    await db.q(`INSERT INTO page_views(visitor, path, kind, business_id, item_id, user_id, referrer, device, day) VALUES ($1,$2,$3,$4,$5,$6,$7,$8, (now() AT TIME ZONE 'Asia/Kolkata')::date)`,
      [vid, p.replace(/\/\d+(?=\/|$)/g, '/:id').slice(0, 200), kind, bizId, itemId, req.user ? req.user.id : null, ref, device(ua)]);
    return { ok: true };
  }));
  return r;
};

/** GET /api/admin/analytics?days=30 (site admin). */
module.exports.adminAnalytics = async function adminAnalytics(req) {
  const days = Math.max(1, Math.min(365, v.num(req.query.days, { def: 30 }) || 30));
  const since = `(now() AT TIME ZONE 'Asia/Kolkata')::date - ($1::int - 1)`;
  const P = [days];
  const [tot, reg, ord, users, live, daily, pages, products, refs, devices, kinds] = await Promise.all([
    db.one(`SELECT count(DISTINCT visitor)::int AS visitors, count(DISTINCT (visitor, day))::int AS visits, count(*)::int AS views,
      count(DISTINCT visitor) FILTER (WHERE user_id IS NULL)::int AS guests FROM page_views WHERE day >= ${since}`, P),
    db.one(`SELECT count(*)::int AS registrations, count(*) FILTER (WHERE account_type = 'customer')::int AS customers, count(*) FILTER (WHERE account_type <> 'customer')::int AS businesses
      FROM users WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date >= ${since}`, P),
    db.one(`SELECT count(*)::int AS orders, COALESCE(sum(total) FILTER (WHERE status <> 'cancelled'), 0) AS order_amount FROM orders WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date >= ${since}`, P),
    db.one(`SELECT count(*)::int AS total_users, count(*) FILTER (WHERE account_type = 'customer')::int AS total_customers,
      (SELECT count(*)::int FROM businesses) AS total_businesses, (SELECT count(*)::int FROM orders) AS total_orders FROM users`),
    db.one(`SELECT count(DISTINCT visitor)::int AS n FROM page_views WHERE at > now() - interval '5 minutes'`),
    db.many(`SELECT d::date AS day,
        (SELECT count(DISTINCT visitor)::int FROM page_views WHERE day = d::date) AS visitors,
        (SELECT count(*)::int FROM page_views WHERE day = d::date) AS views,
        (SELECT count(*)::int FROM users WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date = d::date) AS registrations,
        (SELECT count(*)::int FROM orders WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date = d::date) AS orders
      FROM generate_series(${since}, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') d ORDER BY d`, P),
    db.many(`SELECT path, count(*)::int AS views, count(DISTINCT visitor)::int AS visitors FROM page_views WHERE day >= ${since} GROUP BY path ORDER BY views DESC LIMIT 15`, P),
    db.many(`SELECT pv.item_id, i.name, i.code, b.name AS business, count(*)::int AS views FROM page_views pv JOIN items i ON i.id = pv.item_id JOIN businesses b ON b.id = pv.business_id
      WHERE pv.day >= ${since} GROUP BY pv.item_id, i.name, i.code, b.name ORDER BY views DESC LIMIT 10`, P),
    db.many(`SELECT CASE WHEN referrer = '' THEN 'direct' ELSE referrer END AS source, count(DISTINCT visitor)::int AS visitors FROM page_views WHERE day >= ${since} GROUP BY 1 ORDER BY visitors DESC LIMIT 10`, P),
    db.many(`SELECT device, count(DISTINCT visitor)::int AS visitors FROM page_views WHERE day >= ${since} GROUP BY device ORDER BY visitors DESC`, P),
    db.many(`SELECT kind, count(*)::int AS views FROM page_views WHERE day >= ${since} GROUP BY kind ORDER BY views DESC`, P)
  ]);
  return { days, ...tot, ...reg, ...ord, ...users, online: live.n, daily, pages, products, referrers: refs, devices, kinds };
};
