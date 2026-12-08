'use strict';
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { notFound } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');

function input(b) {
  return {
    category: v.str(b.category, { field: 'Category', max: 60 }) || 'General',
    amount: v.round2(v.num(b.amount, { field: 'Amount', min: 0.01, required: true })),
    date: v.date(b.date || new Date().toISOString().slice(0, 10)),
    mode: v.str(b.mode, { max: 30 }) || 'cash',
    note: v.str(b.note, { field: 'Note', max: 500 })
  };
}

module.exports = function expenseRoutes() {
  const r = express.Router();
  r.get('/', requireBiz('viewer'), h((req) => {
    const where = ['business_id = $1']; const p = [req.biz.id];
    if (req.query.from) { p.push(v.date(req.query.from)); where.push(`date >= $${p.length}`); }
    if (req.query.to) { p.push(v.date(req.query.to)); where.push(`date <= $${p.length}`); }
    return db.many(`SELECT id, category, amount, date, mode, note, created_at FROM expenses WHERE ${where.join(' AND ')} ORDER BY date DESC, id DESC LIMIT 2000`, p);
  }));
  r.get('/categories', requireBiz('viewer'), h(async (req) => {
    const rows = await db.many('SELECT DISTINCT category FROM expenses WHERE business_id = $1 ORDER BY category', [req.biz.id]);
    const base = ['Rent', 'Salary', 'Electricity', 'Transport', 'Packing', 'Repairs', 'Tea & Food', 'General'];
    return [...new Set([...base, ...rows.map((x) => x.category)])];
  }));
  r.post('/', requireBiz('staff'), h(async (req) => {
    const o = input(req.body);
    const row = await db.one(`INSERT INTO expenses(business_id, category, amount, date, mode, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.biz.id, o.category, o.amount, o.date, o.mode, o.note, req.user.id]);
    await activity.log(req, 'expense.create', String(row.id), `${o.category} ${o.amount}`);
    return row;
  }));
  r.put('/:id', requireBiz('manager'), h(async (req) => {
    const o = input(req.body);
    const row = await db.one(`UPDATE expenses SET category=$3, amount=$4, date=$5, mode=$6, note=$7 WHERE business_id=$1 AND id=$2 RETURNING *`,
      [req.biz.id, v.id(req.params.id), o.category, o.amount, o.date, o.mode, o.note]);
    if (!row) throw notFound();
    return row;
  }));
  r.delete('/:id', requireBiz('manager'), h(async (req) => {
    const row = await db.one('DELETE FROM expenses WHERE business_id = $1 AND id = $2 RETURNING id', [req.biz.id, v.id(req.params.id)]);
    if (!row) throw notFound();
    return { deleted: true };
  }));
  return r;
};
module.exports.expenseInput = input;
