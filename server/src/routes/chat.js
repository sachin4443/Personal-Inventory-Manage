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
const chatbot = require('../services/chatbot');
const mailer = require('../services/mailer');

const MSG_COLS = 'id, at, sender, text, links';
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
const say = (threadId, sender, text, extra = {}) => db.one(`INSERT INTO chat_messages(thread_id, sender, user_id, text, intent, links) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${MSG_COLS}`,
  [threadId, sender, extra.userId || null, text, extra.intent || '', JSON.stringify(extra.links || [])]);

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
    await say(t.id, 'bot', `Namaste! I am the ${b.name} assistant. Ask about a note or coin, delivery, payment, returns${req.user ? ' or your orders' : ''}. I pass anything else to the team.`);
    return { key, ...(await view(t)) };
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
      const a = await chatbot.answer({ b, userId: t.user_id ? Number(t.user_id) : null }, text);
      await say(t.id, 'bot', a.text, { intent: a.intent || '', links: a.links });
      if (a.handover) await handOver(t, b, text);
    } else {
      await tellStaff(t, `💬 New chat message`, `${t.name || 'A visitor'}: ${text}`);
    }
    return view(t);
  }));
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
