'use strict';
/* Phase 1 step 8: reference library and grading guide (mounted at /api/items/ref, so it follows the items area of the roles).
   Anyone who may add products can add a draft; a manager (or catalog editor) approves it. Only approved entries are
   given to the AI, and only approved guide entries are shown. Source and licence are required to approve. */
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const numis = require('../lib/numis');
const { h } = require('../lib/http');
const { bad, notFound } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');

const KINDS = ['note_type', 'coin_type', 'signatory', 'printer'];
const DETAIL_FIELDS = ['issuer', 'governor', 'signatory_title', 'printer', 'prefix', 'ruler', 'mint_mark', 'metal', 'variety', 'region', 'item_type'];
const LICENCES = ['own', 'licensed', 'public_domain'];
const year = (x, f) => { if (x === '' || x == null) return null; const n = Number(x); if (!Number.isInteger(n) || n < 1 || n > 2100) throw bad(`${f}: a year like 1947.`); return n; };

function entryInput(b) {
  const o = {
    kind: v.oneOf(b.kind, KINDS, { field: 'kind' }), title: v.str(b.title, { field: 'Title', max: 200, required: true }),
    country: v.str(b.country, { max: 80 }), denomination: v.str(b.denomination, { max: 80 }),
    year_from: year(b.yearFrom, 'From'), year_to: year(b.yearTo, 'To'),
    source: v.str(b.source, { field: 'Source', max: 300 }), licence: v.str(b.licence, { field: 'Licence', max: 300 }), notes: v.str(b.notes, { max: 1000 })
  };
  if (o.year_from && o.year_to && o.year_to < o.year_from) throw bad('"To" year is before "From".');
  const d = {};
  for (const f of DETAIL_FIELDS) { const x = v.str((b.details || {})[f], { max: 120 }); if (x) d[f] = f === 'governor' ? numis.canon(numis.GOVERNORS, x) : x; }
  o.details = d;
  return o;
}
const licenceOk = (l) => /^(own|licensed|public[ _]domain)\b/i.test(String(l || '').trim());

async function loadEntry(bizId, id) {
  const e = await db.one('SELECT * FROM ref_entries WHERE business_id = $1 AND id = $2', [bizId, id]);
  if (!e) throw notFound('Reference entry not found.');
  return e;
}

/** Approved entries that may help with an item (same country, or none given), for the AI prompt. */
async function forItem(bizId, item, limit = 40) {
  return db.many(`SELECT id, kind, title, country, denomination, year_from, year_to, details FROM ref_entries
    WHERE business_id = $1 AND status = 'approved'
      AND ($2 = '' OR country = '' OR lower(country) = lower($2))
    ORDER BY (lower(denomination) = lower($3)) DESC, (lower(country) = lower($2)) DESC, id DESC LIMIT $4`,
  [bizId, item.country || '', item.denomination || '', limit]);
}

module.exports = function referenceRoutes() {
  const r = express.Router();
  const LIST = `SELECT e.*, a.name AS approved_by_name, c.name AS created_by_name FROM ref_entries e
    LEFT JOIN users a ON a.id = e.approved_by LEFT JOIN users c ON c.id = e.created_by WHERE e.business_id = $1`;
  r.get('/entries', requireBiz('viewer'), h(async (req) => {
    const q = v.str(req.query.q, { max: 80 });
    const kind = req.query.kind && KINDS.includes(req.query.kind) ? req.query.kind : '';
    return db.many(`${LIST} AND ($2 = '' OR e.kind = $2) AND ($3 = '' OR concat_ws(' ', e.title, e.country, e.denomination, e.details::text, e.source) ILIKE '%' || $3 || '%')
      ORDER BY e.status = 'draft' DESC, lower(e.country), lower(e.title) LIMIT 1000`, [req.biz.id, kind, q]);
  }));
  r.post('/entries', requireBiz('staff'), h(async (req) => {
    const o = entryInput(req.body);
    const row = await db.one(`INSERT INTO ref_entries(business_id, kind, title, country, denomination, year_from, year_to, details, source, licence, notes, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [req.biz.id, o.kind, o.title, o.country, o.denomination, o.year_from, o.year_to, JSON.stringify(o.details), o.source, o.licence, o.notes, req.user.id]);
    await activity.log(req, 'ref.create', `ref ${row.id}`, o.title);
    return { id: Number(row.id) };
  }));
  r.put('/entries/:id', requireBiz('staff'), h(async (req) => {
    const e = await loadEntry(req.biz.id, v.id(req.params.id));
    const o = entryInput({ ...req.body, kind: req.body.kind || e.kind });
    // a change to an approved entry sends it back to draft: it must be approved again
    await db.q(`UPDATE ref_entries SET kind=$3, title=$4, country=$5, denomination=$6, year_from=$7, year_to=$8, details=$9, source=$10, licence=$11, notes=$12,
      status = CASE WHEN status = 'retired' THEN 'retired' ELSE 'draft' END, approved_by = NULL, approved_at = NULL, updated_at = now() WHERE business_id = $1 AND id = $2`,
    [req.biz.id, e.id, o.kind, o.title, o.country, o.denomination, o.year_from, o.year_to, JSON.stringify(o.details), o.source, o.licence, o.notes]);
    await activity.log(req, 'ref.edit', `ref ${e.id}`, o.title);
    return { ok: true };
  }));
  r.post('/entries/:id/:action(approve|retire|draft)', requireBiz('manager'), h(async (req) => {
    const e = await loadEntry(req.biz.id, v.id(req.params.id));
    const a = req.params.action;
    if (a === 'approve') {
      if (!e.source.trim()) throw bad('Add the source (book, catalogue, own records) before approving.');
      if (!licenceOk(e.licence)) throw bad('Licence must start with "own", "licensed" or "public domain" before approving.');
    }
    await db.q(`UPDATE ref_entries SET status = $3, approved_by = CASE WHEN $3 = 'approved' THEN $4::bigint ELSE NULL END,
      approved_at = CASE WHEN $3 = 'approved' THEN now() ELSE NULL END, updated_at = now() WHERE business_id = $1 AND id = $2`,
    [req.biz.id, e.id, a === 'approve' ? 'approved' : a === 'retire' ? 'retired' : 'draft', req.user.id]);
    await activity.log(req, 'ref.' + a, `ref ${e.id}`, e.title);
    return { ok: true };
  }));
  r.delete('/entries/:id', requireBiz('manager'), h(async (req) => {
    const e = await loadEntry(req.biz.id, v.id(req.params.id));
    if (e.status === 'approved' && await db.one('SELECT 1 FROM ai_proposals WHERE ref_id = $1 LIMIT 1', [e.id])) throw bad('This entry was used by the AI. Retire it instead, so the history stays clear.');
    await db.q('DELETE FROM ref_entries WHERE id = $1', [e.id]);
    await activity.log(req, 'ref.delete', `ref ${e.id}`, e.title);
    return { ok: true };
  }));

  // grading guide: one entry per type and grade
  r.get('/grading', requireBiz('viewer'), h(async (req) => {
    const rows = await db.many(`SELECT g.*, u.name AS approved_by_name,
        COALESCE((SELECT json_agg(json_build_object('id', f.id, 'caption', f.caption) ORDER BY f.position, f.id) FROM files f
          WHERE f.business_id = g.business_id AND f.owner_type = 'grade_guide' AND f.owner_id = g.id AND f.kind = 'photo'), '[]') AS photos
      FROM grade_guide g LEFT JOIN users u ON u.id = g.approved_by WHERE g.business_id = $1`, [req.biz.id]);
    const approvedOnly = v.bool(req.query.approved);
    const out = [];
    for (const t of ['banknote', 'coin']) for (const grade of numis.GRADES.filter((x) => x !== 'Ungraded')) {
      const g = rows.find((x) => x.item_type === t && x.grade === grade);
      if (approvedOnly && (!g || g.status !== 'approved')) continue;
      out.push(g ? { ...g, id: Number(g.id) } : { id: null, item_type: t, grade, description: '', source: '', licence: '', status: 'empty', photos: [] });
    }
    return out;
  }));
  r.put('/grading/:type(banknote|coin)/:grade', requireBiz('staff'), h(async (req) => {
    const grade = numis.GRADES.find((g) => g === req.params.grade && g !== 'Ungraded');
    if (!grade) throw bad('Unknown grade.');
    const b = req.body;
    const row = await db.one(`INSERT INTO grade_guide(business_id, item_type, grade, description, source, licence) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (business_id, item_type, grade) DO UPDATE SET description = EXCLUDED.description, source = EXCLUDED.source, licence = EXCLUDED.licence,
        status = 'draft', approved_by = NULL, approved_at = NULL, updated_at = now() RETURNING id`,
    [req.biz.id, req.params.type, grade, v.str(b.description, { max: 2000 }), v.str(b.source, { max: 300 }), v.str(b.licence, { max: 300 })]);
    await activity.log(req, 'grading.edit', `${req.params.type} ${grade}`, '');
    return { id: Number(row.id) };
  }));
  r.post('/grading/:id/:action(approve|draft)', requireBiz('manager'), h(async (req) => {
    const g = await db.one('SELECT * FROM grade_guide WHERE business_id = $1 AND id = $2', [req.biz.id, v.id(req.params.id)]);
    if (!g) throw notFound();
    if (req.params.action === 'approve') {
      if (!g.description.trim()) throw bad('Write what this grade looks like first.');
      const photos = await db.one(`SELECT count(*)::int AS n FROM files WHERE business_id = $1 AND owner_type = 'grade_guide' AND owner_id = $2 AND kind = 'photo'`, [req.biz.id, g.id]);
      if (photos.n && !licenceOk(g.licence)) throw bad('The photos need a licence that starts with "own", "licensed" or "public domain".');
      if (photos.n && !g.source.trim()) throw bad('Say where the photos come from (for example: our own stock, photographed by us).');
    }
    await db.q(`UPDATE grade_guide SET status = $3, approved_by = CASE WHEN $3 = 'approved' THEN $4::bigint ELSE NULL END,
      approved_at = CASE WHEN $3 = 'approved' THEN now() ELSE NULL END, updated_at = now() WHERE id = $2 AND business_id = $1`,
    [req.biz.id, g.id, req.params.action === 'approve' ? 'approved' : 'draft', req.user.id]);
    await activity.log(req, 'grading.' + req.params.action, `${g.item_type} ${g.grade}`, '');
    return { ok: true };
  }));
  return r;
};
module.exports.forItem = forItem;
module.exports.KINDS = KINDS;
module.exports.DETAIL_FIELDS = DETAIL_FIELDS;
