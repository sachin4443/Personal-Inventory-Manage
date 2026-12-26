'use strict';
/* Shop chat. Customer side: /api/chat/... (no account needed; a random key kept by the browser opens the thread).
   Staff side: /api/parties/chat/... (inbox, reply, hand back to the assistant, close). */
const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, forbidden } = require('../lib/errors');
const { requireBiz, limit } = require('../middleware');
const assistant = require('../services/assistant');
const mailer = require('../services/mailer');

const MSG_COLS = 'id, at, sender, text, links, source, cards';
const okKey = (k) => typeof k === 'string' && /^[a-f0-9]{48}$/.test(k);

async function staffOf(bizId) {
  return db.many(`SELECT u.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.business_id = $1 AND m.role IN ('owner','manager','staff','sales') AND u.status = 'active'`, [bizId]);
}
async function tellStaff(t, title, body) {
  for (const u of await staffOf(t.business_id)) {
    await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,$2,$3,$4,$5)', [u.id, t.business_id, title, String(body).slice(0, 300), `/khata/chat/${t.id}`]);
  }
}
const messages = (threadId) => db.many(`SELECT ${MSG_COLS} FROM chat_messages WHERE thread_id = $1 ORDER BY id`, [threadId]);
const say = (threadId, sender, text, extra = {}) => db.one(`INSERT INTO chat_messages(thread_id, sender, user_id, text, intent, links, source, cards) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${MSG_COLS}`,
  [threadId, sender, extra.userId || null, text, extra.intent || '', JSON.stringify(extra.links || []), extra.source || (sender === 'staff' ? 'team' : ''), JSON.stringify(extra.cards || [])]);
const LANGS = ['en', 'hi', 'hl'];
const WELCOME = {
  en: (u) => `Namaste! Ask me about a note or coin, prices, delivery, payment, returns${u ? ' or your orders' : ''} – or anything about collecting. If I am not sure, the team or WhatsApp support will help.`,
  hi: (u) => `नमस्ते! किसी नोट या सिक्के, कीमत, डिलीवरी, पेमेंट, वापसी${u ? ' या अपने ऑर्डर' : ''} के बारे में पूछें – या संग्रह के बारे में कुछ भी। मुझे पक्का पता न हो तो टीम या WhatsApp सहायता मदद करेगी।`,
  hl: (u) => `Namaste! Kisi note ya sikke, price, delivery, payment, return${u ? ' ya apne orders' : ''} ke baare mein poochhiye – ya collecting ke baare mein kuch bhi. Mujhe pakka pata na ho to team ya WhatsApp support help karegi.`
};
/** Search every shop (the home page's chat) only when asked for and this is the site's home shop. */
async function marketMode(b, wants) {
  if (!wants) return false;
  const m = await require('../services/settings').get('market');
  if (m.enabled === false) return false;
  return (await require('./shop').homeShopSlug()) === b.shop_slug;
}
/** The assistant's reply to one customer message (with the last messages for context). */
async function answerFor(req, t, b, text) {
  let aiAllowed = true;
  try { limit(req, 'ask:' + t.id, 20, 10 * 60e3); } catch (e) { aiAllowed = false; } // past 20 a thread per 10 minutes: built-in answers only
  // one visitor opening chat after chat cannot spend the month's AI budget: 30 AI answers an hour per address, then built-in answers
  if (aiAllowed) { try { limit(req, 'askip:' + req.ip, 30, 60 * 60e3); } catch (e) { aiAllowed = false; } }
  const history = await db.many(`SELECT sender, text FROM chat_messages WHERE thread_id = $1 ORDER BY id DESC LIMIT 9`, [t.id]);
  const body = req.body || {};
  return assistant.reply({ b, userId: t.user_id ? Number(t.user_id) : null, thread: t, market: await marketMode(b, body.market === true), langHint: LANGS.includes(body.lang) ? body.lang : 'en', history: history.reverse().slice(0, -1), aiAllowed }, text);
}

/** A thread opened by its key; a thread that belongs to an account also needs that account to be signed in. */
async function threadByKey(req) {
  const key = req.get('x-chat-key');
  if (!okKey(key)) throw notFound('Chat not found.');
  const t = await db.one('SELECT * FROM chat_threads WHERE visitor_key = $1', [key]);
  if (!t) throw notFound('Chat not found.');
  if (t.user_id && (!req.user || req.user.id !== Number(t.user_id))) throw forbidden('Sign in to the account this chat belongs to.');
  return t;
}
const view = async (t) => ({ id: t.id, status: t.status, name: t.name, messages: await messages(t.id) });

/** Passes the thread to staff once: an enquiry lead, a notification, and the status the customer sees. */
async function handOver(t, b, question) {
  if (t.status !== 'bot') return;
  let leadId = t.lead_id;
  if (!leadId) {
    const party = t.user_id ? await db.one('SELECT id FROM parties WHERE business_id = $1 AND user_id = $2', [b.id, t.user_id]) : null;
    const u = t.user_id ? await db.one('SELECT name, email, phone FROM users WHERE id = $1', [t.user_id]) : null;
    const contact = t.contact || '';
    const lead = await db.one(`INSERT INTO leads(business_id, party_id, user_id, name, phone, email, source, score, reason, draft)
      VALUES ($1,$2,$3,$4,$5,$6,'chat',60,$7,'') ON CONFLICT DO NOTHING RETURNING id`,
    [b.id, party ? party.id : null, t.user_id, (u && u.name) || t.name || 'Shop visitor', (u && u.phone) || (/^\+?\d[\d\s-]{7,}$/.test(contact) ? contact : ''), (u && u.email) || (contact.includes('@') ? contact : ''),
      `Asked in the shop chat: "${String(question).slice(0, 200)}"`]);
    if (lead) { leadId = lead.id; await db.q(`INSERT INTO lead_events(lead_id, kind, channel, text) VALUES ($1,'chat','chat',$2)`, [lead.id, String(question).slice(0, 2000)]); }
  }
  await db.q(`UPDATE chat_threads SET status = 'waiting', lead_id = $2, updated_at = now() WHERE id = $1`, [t.id, leadId]);
  t.status = 'waiting';
  await tellStaff(t, `💬 Shop chat needs a reply`, `${t.name || 'A visitor'}: ${question}`);
}

function chatRoutes() {
  const r = express.Router();
  r.use((req, res, next) => { try { limit(req, 'chat:' + req.ip, 40, 60e3, 'Too many messages. Please wait a minute.'); next(); } catch (e) { next(e); } });

  r.post('/:slug/start', h(async (req) => {
    const b = await db.one('SELECT * FROM businesses WHERE shop_slug = $1 AND shop_enabled', [String(req.params.slug)]);
    if (!b || !b.chat_enabled) throw notFound('Chat is not available for this shop.');
    const body = req.body || {};
    const key = crypto.randomBytes(24).toString('hex');
    const t = await db.one(`INSERT INTO chat_threads(business_id, user_id, visitor_key, name, contact) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [b.id, req.user ? req.user.id : null, key, req.user ? req.user.name : v.str(body.name, { max: 80 }), req.user ? '' : v.str(body.contact, { max: 120 })]);
    const lang = LANGS.includes(body.lang) ? body.lang : 'en';
    await say(t.id, 'bot', WELCOME[lang](!!req.user), { source: 'store' });
    return { key, ...(await view(t)) };
  }));
  // a signed-in customer's open chat with this shop, from any device (their history)
  r.get('/:slug/mine', h(async (req) => {
    if (!req.user) return { key: null };
    const b = await db.one('SELECT id FROM businesses WHERE shop_slug = $1 AND shop_enabled', [String(req.params.slug)]);
    if (!b) throw notFound('Chat is not available for this shop.');
    const t = await db.one(`SELECT * FROM chat_threads WHERE business_id = $1 AND user_id = $2 AND status <> 'closed' ORDER BY updated_at DESC, id DESC LIMIT 1`, [b.id, req.user.id]);
    if (!t) return { key: null };
    return { key: t.visitor_key, ...(await view(t)) };
  }));
  r.get('/thread', h(async (req) => view(await threadByKey(req))));
  r.post('/thread/messages', h(async (req) => {
    const t = await threadByKey(req);
    if (t.status === 'closed') throw bad('This chat is closed. Start a new one.');
    const text = v.str((req.body || {}).text, { field: 'Message', max: 1000, required: true });
    const b = await db.one('SELECT * FROM businesses WHERE id = $1', [t.business_id]);
    await say(t.id, 'customer', text, { userId: req.user ? req.user.id : null });
    await db.q('UPDATE chat_threads SET updated_at = now(), customer_seen_at = now() WHERE id = $1', [t.id]);
    if (t.status === 'bot') {
      const a = await answerFor(req, t, b, text);
      await say(t.id, 'bot', a.text, { intent: a.intent || '', links: a.links, source: a.source, cards: a.cards });
      if (a.handover) await handOver(t, b, text);
    } else {
      await tellStaff(t, `💬 New chat message`, `${t.name || 'A visitor'}: ${text}`);
    }
    return view(t);
  }));
  /* The same as /thread/messages, but the reply streams as server-sent events: user (the saved message), thinking,
     meta (source, cards, links), delta (text pieces), done (the saved reply and the thread status), or error.
     The reply is checked in full before any of it is sent, so nothing unchecked ever reaches the screen. */
  r.post('/thread/ask', async (req, res, next) => {
    let t; let b; let text;
    try {
      t = await threadByKey(req);
      if (t.status === 'closed') throw bad('This chat is closed. Start a new one.');
      text = v.str((req.body || {}).text, { field: 'Message', max: 1000, required: true });
      b = await db.one('SELECT * FROM businesses WHERE id = $1', [t.business_id]);
    } catch (e) { return next(e); }
    res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    let gone = false;
    res.on('close', () => { gone = true; });
    const send = (event, data) => { if (gone) return; res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); if (typeof res.flush === 'function') res.flush(); };
    try {
      const mine = await say(t.id, 'customer', text, { userId: req.user ? req.user.id : null });
      await db.q('UPDATE chat_threads SET updated_at = now(), customer_seen_at = now() WHERE id = $1', [t.id]);
      send('user', mine);
      if (t.status !== 'bot') {
        await tellStaff(t, `💬 New chat message`, `${t.name || 'A visitor'}: ${text}`);
        send('done', { message: null, status: t.status });
      } else {
        send('thinking', {});
        const a = await answerFor(req, t, b, text);
        // saved first, so the reply is kept even if the page is closed while it streams
        const m = await say(t.id, 'bot', a.text, { intent: a.intent || '', links: a.links, source: a.source, cards: a.cards });
        if (a.handover) await handOver(t, b, text);
        send('meta', { id: m.id, source: a.source, lang: a.lang });
        const parts = a.text.match(/\S+\s*/g) || [a.text];
        for (let k = 0; k < parts.length && !gone; k += 3) {
          send('delta', { t: parts.slice(k, k + 3).join('') });
          await new Promise((ok) => setTimeout(ok, 24));
        }
        send('done', { message: m, status: t.status });
      }
    } catch (e) {
      console.error('[chat ask]', e.message);
      send('error', { message: e.expose === false || !e.status ? 'Something went wrong. Please try again.' : e.message });
    }
    res.end();
  });
  r.post('/thread/human', h(async (req) => {
    const t = await threadByKey(req);
    const b = await db.one('SELECT * FROM businesses WHERE id = $1', [t.business_id]);
    if (t.status === 'bot') {
      const last = await db.one(`SELECT text FROM chat_messages WHERE thread_id = $1 AND sender = 'customer' ORDER BY id DESC LIMIT 1`, [t.id]);
      await say(t.id, 'bot', `I have asked the ${b.name} team to reply here.`);
      await handOver(t, b, last ? last.text : 'Asked to talk to the team');
    }
    return view(t);
  }));
  return r;
}

function staffChatRoutes() {
  const r = express.Router();
  const own = async (req) => {
    const t = await db.one('SELECT * FROM chat_threads WHERE business_id = $1 AND id = $2', [req.biz.id, v.id(req.params.id)]);
    if (!t) throw notFound('Chat not found.');
    return t;
  };
  r.get('/', requireBiz('staff'), h(async (req) => {
    const status = ['waiting', 'staff', 'bot', 'closed'].includes(req.query.status) ? req.query.status : null;
    const list = await db.many(`SELECT t.id, t.status, t.name, t.contact, t.updated_at, t.lead_id, u.name AS account_name,
        (SELECT text FROM chat_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_text,
        EXISTS (SELECT 1 FROM chat_messages m WHERE m.thread_id = t.id AND m.sender = 'customer' AND m.at > coalesce(t.staff_seen_at, 'epoch')) AS unread
      FROM chat_threads t LEFT JOIN users u ON u.id = t.user_id
      WHERE t.business_id = $1 AND ($2::text IS NULL OR t.status = $2) AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.thread_id = t.id AND m.sender = 'customer')
      ORDER BY (t.status = 'waiting') DESC, t.updated_at DESC LIMIT 300`, [req.biz.id, status]);
    const counts = await db.many(`SELECT status, count(*)::int AS n FROM chat_threads t WHERE business_id = $1 AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.thread_id = t.id AND m.sender = 'customer') GROUP BY status`, [req.biz.id]);
    return { list, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) };
  }));
  r.get('/:id', requireBiz('staff'), h(async (req) => {
    const t = await own(req);
    await db.q('UPDATE chat_threads SET staff_seen_at = now() WHERE id = $1', [t.id]);
    const u = t.user_id ? await db.one('SELECT name, email, phone FROM users WHERE id = $1', [t.user_id]) : null;
    return { id: t.id, status: t.status, name: (u && u.name) || t.name, contact: u ? [u.phone, u.email].filter(Boolean).join(' · ') : t.contact, hasAccount: !!t.user_id, leadId: t.lead_id, messages: await messages(t.id) };
  }));
  r.post('/:id/reply', requireBiz('staff'), h(async (req) => {
    const t = await own(req);
    const text = v.str((req.body || {}).text, { field: 'Reply', max: 2000, required: true });
    await say(t.id, 'staff', text, { userId: req.user.id });
    await db.q(`UPDATE chat_threads SET status = 'staff', updated_at = now(), staff_seen_at = now() WHERE id = $1`, [t.id]);
    if (t.lead_id) await db.q(`INSERT INTO lead_events(lead_id, user_id, kind, channel, text) VALUES ($1,$2,'sent','chat',$3)`, [t.lead_id, req.user.id, text]);
    // the customer asked a question, so the answer is a reply, not marketing: in their account, or to the email they left
    if (t.user_id) {
      await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,$2,$3,$4,$5)', [t.user_id, t.business_id, `Reply from ${req.biz.name}`, text.slice(0, 300), `/shop/${req.biz.shop_slug}?chat=1`]);
    } else if (t.contact.includes('@')) {
      try { await mailer.send({ to: t.contact, subject: `Reply from ${req.biz.name}`, html: await mailer.layout(`Reply from ${req.biz.name}`, `<p style="white-space:pre-line">${mailer.esc(text)}</p><p style="color:#6b7280;font-size:12px">You asked in the ${mailer.esc(req.biz.name)} shop chat. Open the shop on the same phone to continue.</p>`), text }); } catch (e) { /* email optional */ }
    }
    return { ok: true };
  }));
  r.post('/:id/status', requireBiz('staff'), h(async (req) => {
    const t = await own(req);
    const status = v.oneOf((req.body || {}).status, ['bot', 'closed'], { field: 'Status' });
    await db.q('UPDATE chat_threads SET status = $2, updated_at = now() WHERE id = $1', [t.id, status]);
    await say(t.id, 'bot', status === 'closed' ? 'This chat was closed by the team. Start a new chat any time.' : 'The assistant is back. Ask me anything, or ask for the team again.');
    return { ok: true };
  }));
  return r;
}

module.exports = { chatRoutes, staffChatRoutes };
