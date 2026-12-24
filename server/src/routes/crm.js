'use strict';
/* Leads, pipeline, timeline and segments (mounted at /api/parties/crm: same area and roles as customers). */
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { AppError, bad, notFound } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');
const crm = require('../services/crm');

const STAGES = ['new', 'contacted', 'negotiating', 'won', 'lost'];
const SOURCES = ['wishlist', 'new_stock', 'win_back', 'enquiry', 'chat', 'manual'];
const fail = (r) => { if (r.error) throw new AppError(r.status || 400, 'CRM', r.error); return r; };

async function getLead(bizId, id) {
  const l = await db.one(`SELECT l.*, i.name AS item_name, p.name AS party_name, u.name AS assigned_name FROM leads l LEFT JOIN items i ON i.id = l.item_id
    LEFT JOIN parties p ON p.id = l.party_id LEFT JOIN users u ON u.id = l.assigned_to WHERE l.business_id = $1 AND l.id = $2`, [bizId, id]);
  if (!l) throw notFound('Lead not found.');
  l.events = await db.many(`SELECT e.id, e.at, e.kind, e.channel, e.text, u.name AS by FROM lead_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.lead_id = $1 ORDER BY e.at, e.id`, [id]);
  l.consent = await crm.consentOf(db, l);
  return l;
}

module.exports = function crmRoutes() {
  const r = express.Router();
  r.get('/leads', requireBiz('staff'), h(async (req) => {
    const p = [req.biz.id]; const where = ['l.business_id = $1'];
    if (req.query.stage) { p.push(v.oneOf(req.query.stage, STAGES)); where.push(`l.stage = $${p.length}`); }
    if (req.query.source) { p.push(v.oneOf(req.query.source, SOURCES)); where.push(`l.source = $${p.length}`); }
    const list = await db.many(`SELECT l.id, l.name, l.phone, l.email, l.source, l.score, l.reason, l.stage, l.value, l.next_action_at, l.created_at, l.updated_at, l.lost_reason,
        i.name AS item_name, (SELECT max(e.at) FROM lead_events e WHERE e.lead_id = l.id) AS last_event
      FROM leads l LEFT JOIN items i ON i.id = l.item_id WHERE ${where.join(' AND ')} ORDER BY (l.stage IN ('won','lost')), l.score DESC, l.id DESC LIMIT 1000`, p);
    const counts = await db.many('SELECT stage, count(*)::int AS n FROM leads WHERE business_id = $1 GROUP BY stage', [req.biz.id]);
    return { list, counts: Object.fromEntries(counts.map((c) => [c.stage, c.n])) };
  }));
  r.post('/leads/generate', requireBiz('manager'), h(async (req) => {
    const out = await crm.generate(req.biz, req.user.id);
    await activity.log(req, 'crm.generate', '', String(out.made));
    return out;
  }));
  r.post('/leads', requireBiz('staff'), h(async (req) => {
    const b = req.body || {};
    const partyId = v.optId(b.partyId, 'customer');
    let party = null;
    if (partyId) { party = await db.one('SELECT id, name, phone, email, user_id FROM parties WHERE business_id = $1 AND id = $2', [req.biz.id, partyId]); if (!party) throw bad('Unknown customer.'); }
    const name = party ? party.name : v.str(b.name, { field: 'Name', max: 120, required: true });
    const row = await db.one(`INSERT INTO leads(business_id, party_id, user_id, name, phone, email, source, score, reason, draft, value, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [req.biz.id, party ? party.id : null, party ? party.user_id : null, name, party ? party.phone : v.str(b.phone, { max: 20 }), party ? party.email : v.str(b.email, { max: 120 }),
      b.source === 'enquiry' ? 'enquiry' : 'manual', v.num(b.score === undefined || b.score === '' ? 50 : b.score, { field: 'Score', min: 0, max: 100, int: true }),
      v.str(b.reason, { field: 'Why', max: 500, required: true }), v.str(b.draft, { max: 2000 }), b.value ? v.round2(v.num(b.value, { field: 'Value', min: 0 })) : null, req.user.id]);
    await db.q(`INSERT INTO lead_events(lead_id, user_id, kind, text) VALUES ($1,$2,'created',$3)`, [row.id, req.user.id, 'Added by hand']);
    return getLead(req.biz.id, row.id);
  }));
  r.get('/leads/:id', requireBiz('staff'), h((req) => getLead(req.biz.id, v.id(req.params.id))));
  r.put('/leads/:id', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    const cur = await getLead(req.biz.id, id);
    const b = req.body || {};
    const o = {};
    if (b.stage !== undefined) {
      o.stage = v.oneOf(b.stage, STAGES, { field: 'Stage' });
      if (o.stage === 'lost') o.lost_reason = v.str(b.lostReason, { field: 'Why it was lost', max: 300, required: true });
      o.closed_at = ['won', 'lost'].includes(o.stage) ? new Date() : null;
    }
    if (b.draft !== undefined) o.draft = v.str(b.draft, { field: 'Message', max: 2000 });
    if (b.value !== undefined) o.value = b.value === '' || b.value === null ? null : v.round2(v.num(b.value, { field: 'Value', min: 0 }));
    if (b.nextActionAt !== undefined) o.next_action_at = b.nextActionAt ? new Date(v.str(b.nextActionAt, { max: 40 })) : null;
    if (o.next_action_at && isNaN(o.next_action_at)) throw bad('Choose a valid date and time.');
    const keys = Object.keys(o);
    if (!keys.length) return cur;
    await db.q(`UPDATE leads SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')}, updated_at = now() WHERE business_id = $1 AND id = $2`, [req.biz.id, id, ...keys.map((k) => o[k])]);
    if (o.stage && o.stage !== cur.stage) await db.q(`INSERT INTO lead_events(lead_id, user_id, kind, text) VALUES ($1,$2,'stage',$3)`, [id, req.user.id, `${cur.stage} → ${o.stage}${o.lost_reason ? ': ' + o.lost_reason : ''}`]);
    if (o.next_action_at) {
      // the follow-up also lands in Reminders, so it is not forgotten
      await db.q('INSERT INTO reminders(business_id, user_id, title, notes, due_at, party_id) VALUES ($1,$2,$3,$4,$5,$6)',
        [req.biz.id, req.user.id, `Follow up: ${cur.name}`, String(cur.reason || '').slice(0, 500), o.next_action_at, cur.party_id]);
      await db.q(`INSERT INTO lead_events(lead_id, user_id, kind, text) VALUES ($1,$2,'reminder',$3)`, [id, req.user.id, 'Follow-up set for ' + o.next_action_at.toISOString()]);
    }
    return getLead(req.biz.id, id);
  }));
  // a note, or a reply the customer sent on WhatsApp / phone / email, typed in so the whole thread stays in one place
  r.post('/leads/:id/events', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    await getLead(req.biz.id, id);
    const kind = v.oneOf((req.body || {}).kind, ['note', 'reply'], { field: 'Type' });
    const channel = kind === 'reply' ? v.oneOf(req.body.channel, ['email', 'whatsapp', 'phone', 'app'], { field: 'Channel' }) : '';
    await db.q('INSERT INTO lead_events(lead_id, user_id, kind, channel, text) VALUES ($1,$2,$3,$4,$5)', [id, req.user.id, kind, channel, v.str(req.body.text, { field: 'Text', max: 2000, required: true })]);
    await db.q(`UPDATE leads SET updated_at = now(), stage = CASE WHEN $2 AND stage = 'contacted' THEN 'negotiating' ELSE stage END WHERE id = $1`, [id, kind === 'reply']);
    return getLead(req.biz.id, id);
  }));
  r.post('/leads/:id/send', requireBiz('staff'), h(async (req) => {
    const b = req.body || {};
    const out = fail(await crm.send(req.biz, v.id(req.params.id), { via: b.via, message: v.str(b.message, { max: 2000 }), subject: v.str(b.subject, { max: 150 }) }, req.user.id));
    await activity.log(req, 'crm.send', req.params.id, String(b.via));
    return out;
  }));
  r.get('/segments', requireBiz('staff'), h((req) => crm.segments(req.biz.id)));
  r.get('/segments/:key', requireBiz('staff'), h(async (req) => {
    const m = await crm.segmentMembers(req.biz.id, String(req.params.key));
    if (!m) throw notFound('Unknown segment.');
    return m;
  }));
  // consent recorded by staff: what the customer agreed to, how, and when
  r.put('/consent/:partyId', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.partyId);
    const consent = v.oneOf((req.body || {}).consent, ['none', 'email', 'whatsapp', 'both'], { field: 'Consent' });
    const row = await db.one(`UPDATE parties SET consent = $3, consent_note = $4, consent_at = CASE WHEN $3 = 'none' THEN NULL ELSE now() END WHERE business_id = $1 AND id = $2 RETURNING id, consent, consent_note, consent_at`,
      [req.biz.id, id, consent, v.str(req.body.note, { field: 'How they agreed', max: 200, required: consent !== 'none' })]);
    if (!row) throw notFound('Customer not found.');
    await activity.log(req, 'crm.consent', String(id), consent);
    return row;
  }));
  return r;
};
