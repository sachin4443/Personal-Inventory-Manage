'use strict';
/* Categories and sub categories. A sub category is a category with a parent (one level only). */
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, conflict } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');

const LIST = `SELECT c.id, c.name, c.color, c.parent_id,
    (SELECT count(*)::int FROM items i WHERE i.business_id = c.business_id AND (i.category_id = c.id OR i.subcategory_id = c.id)) AS items
  FROM categories c WHERE c.business_id = $1 ORDER BY lower(c.name)`;

async function parentOf(bizId, parentId) {
  if (!parentId) return null;
  const p = await db.one('SELECT id, parent_id FROM categories WHERE business_id = $1 AND id = $2', [bizId, parentId]);
  if (!p) throw bad('Unknown category.');
  if (p.parent_id) throw bad('A sub category cannot have its own sub category.');
  return p.id;
}

async function nameTaken(bizId, parentId, name, exceptId) {
  return db.one(`SELECT 1 FROM categories WHERE business_id = $1 AND COALESCE(parent_id, 0) = COALESCE($2::bigint, 0) AND lower(name) = lower($3) AND id <> COALESCE($4::bigint, 0)`,
    [bizId, parentId, name, exceptId || null]);
}

module.exports = function categoryRoutes() {
  const r = express.Router();
  r.get('/', requireBiz('viewer'), h((req) => db.many(LIST, [req.biz.id])));

  r.post('/', requireBiz('staff'), h(async (req) => {
    const parentId = await parentOf(req.biz.id, v.optId(req.body.parentId, 'category'));
    const name = v.str(req.body.name, { field: parentId ? 'Sub category name' : 'Category name', max: 60, required: true });
    if (await nameTaken(req.biz.id, parentId, name)) throw conflict(parentId ? 'This sub category already exists.' : 'This category already exists.');
    const row = await db.one('INSERT INTO categories(business_id, name, color, parent_id) VALUES ($1,$2,$3,$4) RETURNING id, name, color, parent_id',
      [req.biz.id, name, v.color(req.body.color, ''), parentId]);
    await activity.log(req, 'category.create', name, parentId ? `sub of ${parentId}` : '');
    return { ...row, items: 0 };
  }));

  r.put('/:id', requireBiz('manager'), h(async (req) => {
    const id = v.id(req.params.id);
    const cur = await db.one('SELECT id, parent_id FROM categories WHERE business_id = $1 AND id = $2', [req.biz.id, id]);
    if (!cur) throw notFound();
    const name = v.str(req.body.name, { field: 'Category name', max: 60, required: true });
    if (await nameTaken(req.biz.id, cur.parent_id, name, id)) throw conflict('This name already exists here.');
    return db.one('UPDATE categories SET name = $3, color = $4 WHERE business_id = $1 AND id = $2 RETURNING id, name, color, parent_id', [req.biz.id, id, name, v.color(req.body.color, '')]);
  }));

  r.delete('/:id', requireBiz('manager'), h(async (req) => {
    const id = v.id(req.params.id);
    // items keep working: they just lose this category / sub category
    const row = await db.tx(async (c) => {
      const subs = (await c.many('SELECT id FROM categories WHERE business_id = $1 AND parent_id = $2', [req.biz.id, id])).map((x) => x.id);
      await c.q('UPDATE items SET subcategory_id = NULL WHERE business_id = $1 AND subcategory_id = ANY($2::bigint[])', [req.biz.id, [id, ...subs]]);
      return c.one('DELETE FROM categories WHERE business_id = $1 AND id = $2 RETURNING id, name', [req.biz.id, id]);
    });
    if (!row) throw notFound();
    await activity.log(req, 'category.delete', row.name, '');
    return { deleted: true };
  }));
  return r;
};
