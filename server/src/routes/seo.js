'use strict';
/**
 * SEO for the site admin (settings, product health score, change record, backlink outreach list, Learn articles)
 * and the public Learn articles.
 */
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, conflict } = require('../lib/errors');
const settings = require('../services/settings');
const seo = require('../services/seo');

const KINDS = ['resource', 'guest', 'broken', 'mention', 'pr', 'directory', 'association', 'competitor-gap', 'other'];
const STATUSES = ['idea', 'contacted', 'replied', 'won', 'lost', 'rejected'];
const optDate = (x, field) => (x ? v.date(x, { field }) : null);
const domain = (u) => { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch { return String(u || '').toLowerCase(); } };

function adminRoutes(cfg) {
  const r = express.Router();
  const base = () => cfg.publicUrl.replace(/\/$/, '');

  r.get('/', h(async () => {
    const s = await settings.get('seo');
    const hl = await seo.health();
    return { settings: s, summary: hl.summary, links: { sitemap: base() + '/sitemap.xml', robots: base() + '/robots.txt', feed: base() + '/feeds/google-products.xml' },
      collections: seo.COLLECTIONS.map((c) => ({ name: c.name, url: `${base()}/collection/${c.slug}` })) };
  }));
  r.put('/', h(async (req) => {
    const b = req.body || {};
    const ga4 = v.str(b.ga4, { field: 'GA4 measurement ID', max: 20 }).toUpperCase();
    if (ga4 && !/^G-[A-Z0-9]{4,15}$/.test(ga4)) throw bad('The GA4 measurement ID looks like G-XXXXXXXXXX.');
    // the verification code alone (people often paste the whole <meta …> tag)
    const code = (x, field) => { const t = v.str(x, { field, max: 300 }); const m = /content=["']([^"']+)["']/.exec(t); const c = (m ? m[1] : t).trim(); if (c && !/^[\w.-]{8,100}$/.test(c)) throw bad(`${field}: paste the code from the verification tag.`); return c; };
    const out = await settings.set('seo', {
      homeTitle: v.str(b.homeTitle, { field: 'Home page title', max: 90 }), homeDescription: v.str(b.homeDescription, { field: 'Home page description', max: 300 }),
      googleVerify: code(b.googleVerify, 'Google Search Console code'), bingVerify: code(b.bingVerify, 'Bing Webmaster code'), ga4, feed: v.bool(b.feed, true)
    });
    seo.invalidate();
    return out;
  }));
  r.get('/products', h(async () => (await seo.health()).products.slice(0, 3000)));
  r.get('/changes', h(async () => {
    const rows = await db.many(`SELECT c.id, c.item_id, c.field, c.old_value, c.new_value, c.created_at, b.shop_slug, b.name AS seller, u.name AS by_name
      FROM seo_changes c JOIN businesses b ON b.id = c.business_id LEFT JOIN users u ON u.id = c.user_id ORDER BY c.id DESC LIMIT 300`);
    return rows.map((x) => ({ ...x, oldUrl: x.field === 'name' && x.shop_slug ? seo.productPath(x.shop_slug, x.item_id, x.old_value) : null,
      newUrl: x.field === 'name' && x.shop_slug ? seo.productPath(x.shop_slug, x.item_id, x.new_value) : null }));
  }));

  /* ---- backlink outreach list ---- */
  const outIn = (b) => ({
    site: domain(v.str(b.site, { field: 'Website', max: 200, required: true })),
    page_url: v.str(b.pageUrl, { field: 'Page', max: 500 }), kind: v.oneOf(b.kind, KINDS, { field: 'Type', def: 'resource' }),
    contact: v.str(b.contact, { field: 'Contact', max: 200 }), status: v.oneOf(b.status, STATUSES, { field: 'Status', def: 'idea' }),
    target_page: v.str(b.targetPage, { field: 'Our page', max: 500 }), link_url: v.str(b.linkUrl, { field: 'Link found at', max: 500 }),
    anchor: v.str(b.anchor, { field: 'Link text', max: 200 }), contacted_on: optDate(b.contactedOn, 'Contacted on'), follow_up_on: optDate(b.followUpOn, 'Follow up on'),
    won_on: optDate(b.wonOn, 'Link won on'), lost_on: optDate(b.lostOn, 'Link lost on'), notes: v.str(b.notes, { field: 'Notes', max: 2000 })
  });
  r.get('/outreach', h(async () => {
    const rows = await db.many('SELECT * FROM seo_outreach ORDER BY (status = \'won\') DESC, COALESCE(follow_up_on, \'9999-12-31\'), id DESC LIMIT 2000');
    const won = rows.filter((x) => x.status === 'won');
    const sum = { total: rows.length, won: won.length, lost: rows.filter((x) => x.status === 'lost').length, waiting: rows.filter((x) => x.status === 'contacted').length,
      referringDomains: new Set(won.map((x) => x.site)).size,
      followUpDue: rows.filter((x) => x.follow_up_on && ['contacted', 'replied'].includes(x.status) && new Date(x.follow_up_on) <= new Date()).length,
      byKind: Object.fromEntries(KINDS.map((k) => [k, rows.filter((x) => x.kind === k).length]).filter(([, n]) => n)) };
    return { summary: sum, rows };
  }));
  r.post('/outreach', h(async (req) => {
    const o = outIn(req.body || {});
    if (o.status === 'won' && !o.won_on) o.won_on = new Date().toISOString().slice(0, 10);
    const k = Object.keys(o);
    return db.one(`INSERT INTO seo_outreach (${k.join(', ')}) VALUES (${k.map((_, i) => '$' + (i + 1)).join(', ')}) RETURNING *`, k.map((x) => o[x]));
  }));
  r.put('/outreach/:id', h(async (req) => {
    const id = v.id(req.params.id);
    const cur = await db.one('SELECT * FROM seo_outreach WHERE id = $1', [id]);
    if (!cur) throw notFound('Not found.');
    const o = outIn(req.body || {});
    if (o.status === 'won' && !o.won_on) o.won_on = cur.won_on || new Date().toISOString().slice(0, 10);
    if (o.status === 'lost' && !o.lost_on) o.lost_on = cur.lost_on || new Date().toISOString().slice(0, 10);
    const k = Object.keys(o);
    return db.one(`UPDATE seo_outreach SET ${k.map((x, i) => `${x} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`, [id, ...k.map((x) => o[x])]);
  }));
  r.delete('/outreach/:id', h(async (req) => { await db.q('DELETE FROM seo_outreach WHERE id = $1', [v.id(req.params.id)]); return { deleted: true }; }));

  /* ---- Learn articles (written by the admin; nothing is published until they say so) ---- */
  const artIn = (b) => {
    const title = v.str(b.title, { field: 'Title', max: 140, required: true });
    const slug = seo.slugify(v.str(b.slug, { field: 'Address', max: 90 }) || title);
    if (!slug) throw bad('Give the article a title.');
    return { slug, title, description: v.str(b.description, { field: 'Short description', max: 300 }), body: v.str(b.body, { field: 'Article', max: 60000 }),
      author: v.str(b.author, { field: 'Author', max: 100 }), sources: v.str(b.sources, { field: 'Sources', max: 4000 }), published: v.bool(b.published, false) };
  };
  r.get('/articles', h(() => db.many('SELECT id, slug, title, description, author, published, published_at, updated_at, length(body) AS chars FROM articles ORDER BY id DESC')));
  r.get('/articles/:id', h(async (req) => { const a = await db.one('SELECT * FROM articles WHERE id = $1', [v.id(req.params.id)]); if (!a) throw notFound('Not found.'); return a; }));
  r.post('/articles', h(async (req) => {
    const o = artIn(req.body || {});
    if (await db.one('SELECT 1 FROM articles WHERE slug = $1', [o.slug])) throw conflict('Another article already uses this address.');
    return db.one(`INSERT INTO articles (slug, title, description, body, author, sources, published, published_at) VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $7 THEN now() END) RETURNING *`,
      [o.slug, o.title, o.description, o.body, o.author, o.sources, o.published]);
  }));
  r.put('/articles/:id', h(async (req) => {
    const id = v.id(req.params.id);
    const o = artIn(req.body || {});
    if (await db.one('SELECT 1 FROM articles WHERE slug = $1 AND id <> $2', [o.slug, id])) throw conflict('Another article already uses this address.');
    const a = await db.one(`UPDATE articles SET slug = $2, title = $3, description = $4, body = $5, author = $6, sources = $7, published = $8,
      published_at = CASE WHEN $8 AND published_at IS NULL THEN now() ELSE published_at END, updated_at = now() WHERE id = $1 RETURNING *`,
    [id, o.slug, o.title, o.description, o.body, o.author, o.sources, o.published]);
    if (!a) throw notFound('Not found.');
    return a;
  }));
  r.delete('/articles/:id', h(async (req) => { await db.q('DELETE FROM articles WHERE id = $1', [v.id(req.params.id)]); return { deleted: true }; }));
  return r;
}

/** Published articles for everyone (GET /api/learn, /api/learn/:slug). */
function publicRoutes() {
  const r = express.Router();
  r.get('/', h(() => db.many('SELECT slug, title, description, author, published_at, updated_at FROM articles WHERE published ORDER BY COALESCE(published_at, created_at) DESC LIMIT 500')));
  r.get('/:slug', h(async (req) => {
    const a = await db.one('SELECT slug, title, description, body, author, sources, published_at, updated_at FROM articles WHERE slug = $1 AND published', [String(req.params.slug).slice(0, 90)]);
    if (!a) throw notFound('This article is not available.');
    return a;
  }));
  return r;
}

module.exports = { adminRoutes, publicRoutes };
