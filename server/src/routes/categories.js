'use strict';
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { notFound, conflict } = require('../lib/errors');
const { requireBiz } = require('../middleware');

module.exports = function categoryRoutes() {
  const r = express.Router();
  r.get('/', requireBiz('viewer'), h((req) => db.many(`SELECT c.id, c.name, c.color, (SELECT count(*)::int FROM items i WHERE i.category_id = c.id) AS items
    FROM categories c WHERE c.business_id = $1 ORDER BY lower(c.name)`, [req.biz.id])));
  r.post('/', requireBiz('staff'), h(async (req) => {
    const name = v.str(req.body.name, { field: 'Category name', max: 60, required: true });
    if (await db.one('SELECT 1 FROM categories WHERE business_id = $1 AND lower(name) = lower($2)', [req.biz.id, name])) throw conflict('This category already exists.');
    return db.one('INSERT INTO categories(business_id, name, color) VALUES ($1,$2,$3) RETURNING id, name, color', [req.biz.id, name, v.color(req.body.color, '')]);
  }));
  r.put('/:id', requireBiz('manager'), h(async (req) => {
    const name = v.str(req.body.name, { field: 'Category name', max: 60, required: true });
    const id = v.id(req.params.id);
    if (await db.one('SELECT 1 FROM categories WHERE business_id = $1 AND lower(name) = lower($2) AND id <> $3', [req.biz.id, name, id])) throw conflict('This category already exists.');
    const row = await db.one('UPDATE categories SET name = $3, color = $4 WHERE business_id = $1 AND id = $2 RETURNING id, name, color', [req.biz.id, id, name, v.color(req.body.color, '')]);
    if (!row) throw notFound();
    return row;
  }));
  r.delete('/:id', requireBiz('manager'), h(async (req) => {
    const row = await db.one('DELETE FROM categories WHERE business_id = $1 AND id = $2 RETURNING id', [req.biz.id, v.id(req.params.id)]);
    if (!row) throw notFound();
    return { deleted: true };
  }));
  return r;
};
