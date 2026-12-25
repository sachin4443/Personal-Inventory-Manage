'use strict';
/* The signed-in shopper's own data. Mounted at /api/me; every route needs a signed-in account.
   - recently viewed products (members only: never kept for signed-out visitors)
   - address book (several saved addresses, one default that fills the checkout)
   - "for you": what the profile and home page need to build personal rails
   - account deletion (the account and its personal data are removed; order records stay with the sellers) */
const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, conflict } = require('../lib/errors');
const { requireAuth, requireStepUp, limit, COOKIE } = require('../middleware');
const clearCookie = (res, cfg) => res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cfg.cookieSecure ? '; Secure' : ''}`);
const { joinAddress, splitAddress, addressErrors } = require('../lib/catalog');

const RECENT_KEEP = 40;
const MAX_ADDRESSES = 10;

/** One address from the request: the same boxes as the checkout, saved as one line. */
function addressIn(b) {
  const a = { ...splitAddress(''), ...(b.parts || {}) };
  const errs = addressErrors(a);
  const k = Object.keys(errs)[0];
  if (k) throw bad(errs[k]);
  return {
    label: v.str(b.label, { field: 'Label', max: 40 }),
    name: v.str(b.name, { field: 'Name', max: 80 }),
    phone: v.str(b.phone, { field: 'Mobile number', max: 20 }),
    address: joinAddress(a)
  };
}
const addrOut = (r) => ({ id: Number(r.id), label: r.label, name: r.name, phone: r.phone, address: r.address, parts: splitAddress(r.address), isDefault: !!r.is_default });

/** Keeps users.address equal to the default address (the checkout and older screens read it). */
async function syncDefault(c, userId) {
  const d = await c.one('SELECT address FROM user_addresses WHERE user_id = $1 ORDER BY is_default DESC, id LIMIT 1', [userId]);
  await c.q('UPDATE users SET address = $2 WHERE id = $1', [userId, d ? d.address : '']);
}

module.exports = function meRoutes(cfg) {
  const r = express.Router();
  r.use(requireAuth);

  /* ---------------- recently viewed ---------------- */
  r.get('/recent', h(async (req) => {
    const rows = await db.many(`SELECT b.shop_slug, rv.item_id, rv.viewed_at FROM recent_views rv JOIN businesses b ON b.id = rv.business_id
      JOIN items i ON i.id = rv.item_id WHERE rv.user_id = $1 AND i.active AND i.in_shop AND b.shop_enabled ORDER BY rv.viewed_at DESC LIMIT $2`, [req.user.id, RECENT_KEEP]);
    return rows.map((x) => ({ key: `${x.shop_slug}:${x.item_id}`, viewedAt: x.viewed_at }));
  }));
  r.post('/recent', h(async (req) => {
    limit(req, 'recent:' + req.user.id, 120, 60e3);
    const b = req.body || {};
    const it = await db.one(`SELECT i.id, i.business_id FROM items i JOIN businesses s ON s.id = i.business_id
      WHERE s.shop_slug = $1 AND i.id = $2 AND i.active AND i.in_shop AND s.shop_enabled`, [v.str(b.shop, { field: 'Shop', max: 80, required: true }), v.id(b.id, 'product')]);
    if (!it) return { ok: false };
    await db.q(`INSERT INTO recent_views (user_id, business_id, item_id) VALUES ($1, $2, $3)
      ON CONFLICT (user_id, item_id) DO UPDATE SET viewed_at = now()`, [req.user.id, it.business_id, it.id]);
    await db.q(`DELETE FROM recent_views WHERE user_id = $1 AND item_id NOT IN (SELECT item_id FROM recent_views WHERE user_id = $1 ORDER BY viewed_at DESC LIMIT $2)`, [req.user.id, RECENT_KEEP]);
    return { ok: true };
  }));
  r.delete('/recent', h(async (req) => { await db.q('DELETE FROM recent_views WHERE user_id = $1', [req.user.id]); return { ok: true }; }));

  /* ---------------- "for you": inputs for the personal rails (built in the browser from the shop's product list) ---------------- */
  r.get('/for-you', h(async (req) => {
    const [recent, bought, wish] = await Promise.all([
      db.many(`SELECT b.shop_slug, rv.item_id, i.category_id FROM recent_views rv JOIN businesses b ON b.id = rv.business_id JOIN items i ON i.id = rv.item_id
        WHERE rv.user_id = $1 ORDER BY rv.viewed_at DESC LIMIT $2`, [req.user.id, RECENT_KEEP]),
      // products bought (from the order lines), newest orders first
      db.many(`SELECT DISTINCT b.shop_slug, l.item_id FROM orders o JOIN businesses b ON b.id = o.business_id JOIN txn_lines l ON l.txn_id = o.txn_id
        WHERE o.user_id = $1 AND o.status <> 'cancelled' AND l.item_id IS NOT NULL LIMIT 200`, [req.user.id]),
      db.many('SELECT b.shop_slug, w.item_id FROM wishlists w JOIN businesses b ON b.id = w.business_id WHERE w.user_id = $1', [req.user.id])
    ]);
    const key = (x) => `${x.shop_slug}:${x.item_id}`;
    // collector rails: pieces matching saved searches / follows / wantlist; the series (signatories, rulers) of My Collection
    const C = require('../services/collector');
    const [watches, coll] = await Promise.all([
      db.many('SELECT query FROM collector_watches WHERE user_id = $1', [req.user.id]),
      db.many(`SELECT lower(governor) AS g, lower(ruler) AS r, shop, item_id FROM my_collection WHERE user_id = $1 AND status = 'owned' AND note NOT LIKE '[hidden]%'`, [req.user.id])
    ]);
    const following = watches.length ? (await C.listedItems()).filter((i) => watches.some((w) => C.matches(w.query, i))).slice(0, 60).map((i) => `${i.shop}:${i.id}`) : [];
    const series = { governors: [...new Set(coll.map((x) => x.g).filter(Boolean))], rulers: [...new Set(coll.map((x) => x.r).filter(Boolean))] };
    const owned = [...new Set([...bought.map(key), ...coll.filter((x) => x.shop && x.item_id).map((x) => `${x.shop}:${x.item_id}`)])];
    return { recent: recent.map(key), bought: bought.map(key), wishlist: wish.map(key), following, series, owned };
  }));

  /* ---------------- address book ---------------- */
  r.get('/addresses', h(async (req) => {
    let rows = await db.many('SELECT * FROM user_addresses WHERE user_id = $1 ORDER BY is_default DESC, id', [req.user.id]);
    if (!rows.length) {
      // an address saved the older way (one line on the account) becomes the first entry of the book
      const u = await db.one('SELECT name, phone, address FROM users WHERE id = $1', [req.user.id]);
      if (u && (u.address || '').trim()) {
        await db.q(`INSERT INTO user_addresses (user_id, label, name, phone, address, is_default) VALUES ($1, 'Home', $2, $3, $4, true)`, [req.user.id, u.name || '', u.phone || '', u.address.trim()]);
        rows = await db.many('SELECT * FROM user_addresses WHERE user_id = $1 ORDER BY is_default DESC, id', [req.user.id]);
      }
    }
    return rows.map(addrOut);
  }));
  r.post('/addresses', h(async (req) => {
    const a = addressIn(req.body || {});
    return db.tx(async (c) => {
      const n = Number((await c.one('SELECT count(*)::int AS n FROM user_addresses WHERE user_id = $1', [req.user.id])).n);
      if (n >= MAX_ADDRESSES) throw bad(`You can save up to ${MAX_ADDRESSES} addresses. Delete one first.`);
      const def = n === 0 || v.bool((req.body || {}).isDefault);
      if (def) await c.q('UPDATE user_addresses SET is_default = false WHERE user_id = $1', [req.user.id]);
      const row = await c.one(`INSERT INTO user_addresses (user_id, label, name, phone, address, is_default) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [req.user.id, a.label, a.name, a.phone, a.address, def]);
      await syncDefault(c, req.user.id);
      return addrOut(row);
    });
  }));
  r.put('/addresses/:id', h(async (req) => {
    const a = addressIn(req.body || {});
    return db.tx(async (c) => {
      const def = v.bool((req.body || {}).isDefault);
      if (def) await c.q('UPDATE user_addresses SET is_default = false WHERE user_id = $1', [req.user.id]);
      const row = await c.one(`UPDATE user_addresses SET label = $3, name = $4, phone = $5, address = $6, is_default = (is_default OR $7), updated_at = now()
        WHERE id = $1 AND user_id = $2 RETURNING *`, [v.id(req.params.id), req.user.id, a.label, a.name, a.phone, a.address, def]);
      if (!row) throw notFound('Address not found.');
      await syncDefault(c, req.user.id);
      return addrOut(row);
    });
  }));
  r.post('/addresses/:id/default', h(async (req) => db.tx(async (c) => {
    const id = v.id(req.params.id);
    if (!await c.one('SELECT 1 FROM user_addresses WHERE id = $1 AND user_id = $2', [id, req.user.id])) throw notFound('Address not found.');
    await c.q('UPDATE user_addresses SET is_default = (id = $2) WHERE user_id = $1', [req.user.id, id]);
    await syncDefault(c, req.user.id);
    return (await c.many('SELECT * FROM user_addresses WHERE user_id = $1 ORDER BY is_default DESC, id', [req.user.id])).map(addrOut);
  })));
  r.delete('/addresses/:id', h(async (req) => db.tx(async (c) => {
    const row = await c.one('DELETE FROM user_addresses WHERE id = $1 AND user_id = $2 RETURNING is_default', [v.id(req.params.id), req.user.id]);
    if (!row) throw notFound('Address not found.');
    if (row.is_default) await c.q(`UPDATE user_addresses SET is_default = true WHERE id = (SELECT id FROM user_addresses WHERE user_id = $1 ORDER BY id LIMIT 1)`, [req.user.id]);
    await syncDefault(c, req.user.id);
    return (await c.many('SELECT * FROM user_addresses WHERE user_id = $1 ORDER BY is_default DESC, id', [req.user.id])).map(addrOut);
  })));

  /* ---------------- account deletion ---------------- */
  /** What blocks deletion right now (shown before the confirm). */
  async function blockers(userId) {
    const [own, open, admin] = await Promise.all([
      db.many('SELECT name FROM businesses WHERE owner_user_id = $1', [userId]),
      db.one(`SELECT count(*)::int AS n FROM orders WHERE user_id = $1 AND status IN ('new', 'confirmed', 'shipped')`, [userId]),
      db.one('SELECT is_admin FROM users WHERE id = $1', [userId])
    ]);
    const out = [];
    if (admin && admin.is_admin) out.push('You are a site admin. Another admin must remove your admin access first.');
    if (own.length) out.push(`You own the business "${own[0].name}". Close it first in More → Store account (export and delete), then delete your login.`);
    if (Number(open.n)) out.push(`You have ${open.n} open ${Number(open.n) === 1 ? 'order' : 'orders'}. Wait until ${Number(open.n) === 1 ? 'it is' : 'they are'} delivered or cancelled.`);
    return out;
  }
  r.get('/delete', h(async (req) => ({ blockers: await blockers(req.user.id) })));
  r.post('/delete', requireStepUp, h(async (req, res) => {
    limit(req, 'delete-me:' + req.user.id, 5, 60 * 60e3);
    if (String((req.body || {}).confirm || '').trim().toUpperCase() !== 'DELETE') throw bad('Type DELETE to confirm.');
    const stop = await blockers(req.user.id);
    if (stop.length) throw conflict(stop[0]);
    const uid = req.user.id;
    await db.tx(async (c) => {
      // personal data held for the shopper only
      for (const t of ['recent_views', 'user_addresses', 'wishlists', 'notifications', 'sessions', 'auth_devices', 'memberships', 'partner_requests']) {
        await c.q(`DELETE FROM ${t} WHERE user_id = $1`, [uid]).catch(() => {});
      }
      await c.q('DELETE FROM otp_codes WHERE email = $1', [req.user.email]).catch(() => {});
      await require('./feedback').forgetUser(c, cfg, uid);
      // orders stay with each seller (their sales and tax records) but no longer point to this account
      await c.q('UPDATE orders SET user_id = NULL WHERE user_id = $1', [uid]);
      // the login itself: removed; if another record still needs the row, it is emptied and closed instead
      await c.q('SAVEPOINT del_user');
      try {
        await c.q('DELETE FROM users WHERE id = $1', [uid]);
      } catch (e) {
        await c.q('ROLLBACK TO SAVEPOINT del_user');
        await c.q(`UPDATE users SET email = $2, name = '', phone = '', address = '', username = NULL, pin_hash = NULL, avatar_version = 0,
          marketing_consent = false, email_reminders = false, status = 'disabled', deleted_at = now() WHERE id = $1`, [uid, `deleted-${uid}@deleted.invalid`]);
      }
    });
    try { fs.rmSync(path.join(cfg.dataDir, 'avatars', `${Number(uid)}.jpg`), { force: true }); } catch (e) { /* ignore */ }
    await require('../services/activity').log({ ip: req.ip }, 'account.deleted', `user #${uid}`, '', null);
    clearCookie(res, cfg);
    return { ok: true };
  }));

  return r;
};
