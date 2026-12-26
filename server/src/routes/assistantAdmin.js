'use strict';
/* Admin → Assistant: the "Ask anything" assistant's knowledge base and the questions it could not answer.
   Mounted at /api/admin/assistant (site admin only).
   - kb: the admin's own answers (English, Hindi, Hinglish), read before the built-in guide; add, edit, switch off, delete.
   - builtin: the built-in guide, read-only (an own answer with the same question words takes its place).
   - unanswered: questions it was unsure about, out of scope, asked for a valuation / authenticity verdict or private
     data; answer one by turning it into a knowledge-base entry, or dismiss it.
   - settings: use the AI service (when one is set up) or only the built-in answers; the WhatsApp support number. */
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound } = require('../lib/errors');
const settings = require('../services/settings');
const assistant = require('../services/assistant');

const LINK_RE = /^(\/[A-Za-z0-9\-._~/?#=&%+]*)?$|^https:\/\/[^\s"<>]+$/;
const out = (r) => ({ id: Number(r.id), topic: r.topic, question: r.question, keywords: r.keywords, en: r.answer_en, hi: r.answer_hi, hl: r.answer_hl,
  link: r.link, active: !!r.active, updatedAt: r.updated_at });
function input(b) {
  const link = v.str(b.link, { field: 'Link', max: 300 });
  if (link && !LINK_RE.test(link)) throw bad('Link: use a page of this site (starting with /) or an https:// address.');
  return {
    topic: v.oneOf(b.topic || 'learn', ['store', 'learn'], { field: 'Topic' }),
    question: v.str(b.question, { field: 'Question', max: 200, required: true }),
    keywords: v.str(b.keywords, { field: 'Keywords', max: 600 }),
    en: v.str(b.en, { field: 'Answer (English)', max: 1500, required: true }),
    hi: v.str(b.hi, { field: 'Answer (Hindi)', max: 1500 }),
    hl: v.str(b.hl, { field: 'Answer (Hinglish)', max: 1500 }),
    link, active: b.active === undefined ? true : v.bool(b.active)
  };
}

module.exports = function assistantAdminRoutes() {
  const r = express.Router();

  r.get('/', h(async () => {
    const a = await settings.get('assistant');
    const counts = await db.one(`SELECT count(*) FILTER (WHERE status = 'open')::int AS open, count(*)::int AS total FROM assistant_unanswered`);
    const ai = await require('../services/agent').aiConfig();
    const lib = (await settings.get('library')) || {};
    return { settings: { ai: a.ai !== false, whatsapp: a.whatsapp || '' }, library: { enabled: lib.enabled !== false, public: !!lib.public, chat: lib.chat !== false, books: require('../services/library').books() }, aiReady: ai.providers.length > 0, supportWhatsapp: await assistant.supportWhatsapp(), unanswered: counts };
  }));
  r.put('/settings', h(async (req) => {
    const b = req.body || {};
    const wa = v.str(b.whatsapp, { field: 'WhatsApp number', max: 20 }).replace(/[^\d+]/g, '');
    if (wa && !/^\+?\d{10,13}$/.test(wa)) throw bad('WhatsApp number: 10 digits, or with the country code.');
    await settings.set('assistant', { ai: v.bool(b.ai), whatsapp: wa });
    if (b.library && typeof b.library === 'object') await settings.set('library', { enabled: v.bool(b.library.enabled), public: v.bool(b.library.public), chat: v.bool(b.library.chat) });
    assistant.clearCache();
    return { ok: true };
  }));

  r.get('/kb', h(async () => (await db.many('SELECT * FROM assistant_kb ORDER BY topic, id')).map(out)));
  r.get('/builtin', h(async () => assistant.KB_BUILTIN.map((e) => ({ id: e.id, topic: e.topic, question: e.q, keywords: e.keywords.join(', '), en: e.en, hi: e.hi, hl: e.hl, link: e.link }))));
  r.post('/kb', h(async (req) => {
    const i = input(req.body || {});
    const row = await db.one(`INSERT INTO assistant_kb(topic, question, keywords, answer_en, answer_hi, answer_hl, link, active, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [i.topic, i.question, i.keywords, i.en, i.hi, i.hl, i.link, i.active, req.user.id]);
    const from = v.optId((req.body || {}).fromUnanswered);
    if (from) await db.q(`UPDATE assistant_unanswered SET status = 'answered', kb_id = $2, closed_at = now() WHERE id = $1`, [from, row.id]);
    assistant.clearCache();
    return out(row);
  }));
  r.put('/kb/:id', h(async (req) => {
    const i = input(req.body || {});
    const row = await db.one(`UPDATE assistant_kb SET topic=$2, question=$3, keywords=$4, answer_en=$5, answer_hi=$6, answer_hl=$7, link=$8, active=$9, updated_by=$10, updated_at=now() WHERE id=$1 RETURNING *`,
      [v.id(req.params.id), i.topic, i.question, i.keywords, i.en, i.hi, i.hl, i.link, i.active, req.user.id]);
    if (!row) throw notFound('This answer was not found.');
    assistant.clearCache();
    return out(row);
  }));
  r.delete('/kb/:id', h(async (req) => {
    const row = await db.one('DELETE FROM assistant_kb WHERE id = $1 RETURNING id', [v.id(req.params.id)]);
    if (!row) throw notFound('This answer was not found.');
    assistant.clearCache();
    return { ok: true };
  }));

  r.get('/unanswered', h(async (req) => {
    const status = ['open', 'answered', 'dismissed', 'all'].includes(req.query.status) ? req.query.status : 'open';
    const rows = await db.many(`SELECT u.*, b.name AS shop FROM assistant_unanswered u LEFT JOIN businesses b ON b.id = u.business_id
      ${status === 'all' ? '' : 'WHERE u.status = $1'} ORDER BY u.id DESC LIMIT 300`, status === 'all' ? [] : [status]);
    return rows.map((u) => ({ id: Number(u.id), question: u.question, lang: u.lang, reason: u.reason, status: u.status, shop: u.shop || '', kbId: u.kb_id == null ? null : Number(u.kb_id), at: u.created_at }));
  }));
  r.post('/unanswered/:id/dismiss', h(async (req) => {
    const row = await db.one(`UPDATE assistant_unanswered SET status = 'dismissed', closed_at = now() WHERE id = $1 RETURNING id`, [v.id(req.params.id)]);
    if (!row) throw notFound('This question was not found.');
    return { ok: true };
  }));
  r.post('/unanswered/:id/reopen', h(async (req) => {
    const row = await db.one(`UPDATE assistant_unanswered SET status = 'open', closed_at = NULL WHERE id = $1 RETURNING id`, [v.id(req.params.id)]);
    if (!row) throw notFound('This question was not found.');
    return { ok: true };
  }));

  // try a question as a visitor would (nothing is logged)
  r.post('/try', h(async (req) => {
    const text = v.str((req.body || {}).text, { field: 'Question', max: 1000, required: true });
    const home = await require('./shop').homeShopSlug();
    const b = home ? await db.one('SELECT * FROM businesses WHERE shop_slug = $1', [home]) : null;
    if (!b) throw bad('Open a shop first: the assistant answers from its products.');
    return assistant.reply({ b, userId: null, thread: null, market: true, langHint: v.oneOf((req.body || {}).lang || 'en', ['en', 'hi', 'hl'], { field: 'Language' }) }, text, { noLog: true });
  }));
  return r;
};
