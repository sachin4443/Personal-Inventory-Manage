'use strict';
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { notFound } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const pdf = require('../services/pdf');
const settings = require('../services/settings');
const branding = require('../services/branding');
const { BALANCE } = require('./parties');

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => today().slice(0, 8) + '01';

const REPORTS = {
  stock: { title: 'Stock Valuation', range: false },
  lowstock: { title: 'Low Stock', range: false },
  byplace: { title: 'Stock Value by Place', range: false },
  sales: { title: 'Sales Register', range: true },
  purchases: { title: 'Purchase Register', range: true },
  profit: { title: 'Profit & Loss', range: true },
  itemsales: { title: 'Item-wise Sales', range: true },
  parties: { title: 'Customer & Vendor Balances', range: false },
  expenses: { title: 'Expenses', range: true },
  daybook: { title: 'Day Book', range: true }
};

/** Builds { title, subtitle, columns, rows, totalsRow, summary } for a report type. */
async function build(type, biz, from, to) {
  const cur = biz.currency || '₹';
  const m = (x) => pdf.money(x, cur);
  const q = (x) => pdf.qtyFmt(x);
  const sum = (rows, k) => v.round2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0));
  const meta = REPORTS[type];
  const subtitle = meta.range ? `${pdf.dateFmt(from)} to ${pdf.dateFmt(to)}` : 'As on ' + pdf.dateFmt(today());
  const B = biz.id;

  if (type === 'stock' || type === 'lowstock') {
    const rows = await db.many(`SELECT i.code, i.name, COALESCE(c.name, '') AS category, i.unit, i.stock, i.min_stock, i.cost_price, i.sale_price,
        round(i.stock * i.cost_price, 2) AS value, round(i.stock * i.sale_price, 2) AS sale_value
      FROM items i LEFT JOIN categories c ON c.id = i.category_id
      WHERE i.business_id = $1 ${type === 'lowstock' ? 'AND i.min_stock > 0 AND i.stock <= i.min_stock' : ''} ORDER BY lower(i.name)`, [B]);
    const columns = type === 'stock' ? [
      { label: 'Code', key: 'code', width: 0.11 }, { label: 'Item', key: 'name', width: 0.27 }, { label: 'Category', key: 'category', width: 0.14 },
      { label: 'Stock', key: 'stock', width: 0.12, align: 'right', format: (x, r) => q(x) + ' ' + r.unit }, { label: 'Cost', key: 'cost_price', width: 0.11, align: 'right', format: m },
      { label: 'Value', key: 'value', width: 0.13, align: 'right', format: m }, { label: 'Sale price', key: 'sale_price', width: 0.12, align: 'right', format: m }
    ] : [
      { label: 'Code', key: 'code', width: 0.14 }, { label: 'Item', key: 'name', width: 0.36 }, { label: 'Category', key: 'category', width: 0.18 },
      { label: 'Stock', key: 'stock', width: 0.16, align: 'right', format: (x, r) => q(x) + ' ' + r.unit }, { label: 'Alert at', key: 'min_stock', width: 0.16, align: 'right', format: q }
    ];
    const value = sum(rows, 'value');
    return {
      title: meta.title, subtitle, columns, rows,
      totalsRow: type === 'stock' ? { name: `Total (${rows.length} items)`, value: m(value) } : null,
      summary: type === 'stock' ? [{ label: 'Items', value: String(rows.length) }, { label: 'Stock value (cost)', value: m(value) }, { label: 'Stock value (sale price)', value: m(sum(rows, 'sale_value')) }, { label: 'Out of stock', value: String(rows.filter((r) => r.stock <= 0).length) }]
        : [{ label: 'Items to re-order', value: String(rows.length), color: '#B91C1C' }]
    };
  }

  if (type === 'byplace') {
    const rows = await db.many(`SELECT COALESCE(place_path(i.place_id), 'No place') AS place, count(*)::int AS products, COALESCE(sum(i.stock), 0) AS pieces,
        round(COALESCE(sum(i.stock * i.cost_price), 0), 2) AS value, round(COALESCE(sum(i.stock * i.sale_price), 0), 2) AS sale_value
      FROM items i WHERE i.business_id = $1 AND i.active AND i.stock > 0 GROUP BY 1 ORDER BY 1`, [B]);
    return {
      title: meta.title, subtitle, rows,
      columns: [{ label: 'Place', key: 'place', width: 0.36 }, { label: 'Products', key: 'products', width: 0.12, align: 'right' }, { label: 'Pieces', key: 'pieces', width: 0.12, align: 'right', format: q },
        { label: 'Value (cost)', key: 'value', width: 0.2, align: 'right', format: m }, { label: 'Value (sale price)', key: 'sale_value', width: 0.2, align: 'right', format: m }],
      totalsRow: { place: 'Total', products: String(rows.reduce((t, r) => t + r.products, 0)), pieces: q(sum(rows, 'pieces')), value: m(sum(rows, 'value')), sale_value: m(sum(rows, 'sale_value')) },
      summary: [{ label: 'Places', value: String(rows.length) }, { label: 'Value (cost)', value: m(sum(rows, 'value')) }, { label: 'Value (sale price)', value: m(sum(rows, 'sale_value')) }]
    };
  }

  if (type === 'sales' || type === 'purchases') {
    const t = type === 'sales' ? 'sale' : 'purchase';
    const rows = await db.many(`SELECT t.date, t.number, t.party_name, t.total, t.paid, t.total - t.paid - t.credited AS due, t.discount,
        (SELECT string_agg(l.item_name || ' × ' || trim(to_char(l.qty, 'FM999999990.###')), ', ' ORDER BY l.position) FROM txn_lines l WHERE l.txn_id = t.id) AS items
      FROM txns t WHERE t.business_id = $1 AND t.type = $2 AND t.date BETWEEN $3 AND $4 ORDER BY t.date, t.id`, [B, t, from, to]);
    const total = sum(rows, 'total'); const paid = sum(rows, 'paid');
    return {
      title: meta.title, subtitle, rows,
      columns: [
        { label: 'Date', key: 'date', width: 0.11, format: pdf.dateFmt }, { label: 'No.', key: 'number', width: 0.11 }, { label: type === 'sales' ? 'Customer' : 'Vendor', key: 'party_name', width: 0.17 },
        { label: 'Items', key: 'items', width: 0.25 }, { label: 'Total', key: 'total', width: 0.12, align: 'right', format: m },
        { label: type === 'sales' ? 'Received' : 'Paid', key: 'paid', width: 0.12, align: 'right', format: m }, { label: 'Due', key: 'due', width: 0.12, align: 'right', format: m }
      ],
      totalsRow: { party_name: `Total (${rows.length})`, total: m(total), paid: m(paid), due: m(total - paid) },
      summary: [{ label: 'Bills', value: String(rows.length) }, { label: 'Total', value: m(total) }, { label: type === 'sales' ? 'Received' : 'Paid', value: m(paid), color: '#047857' }, { label: 'Due', value: m(total - paid), color: '#B91C1C' }]
    };
  }

  if (type === 'profit' || type === 'itemsales') {
    const rows = await db.many(`SELECT l.item_name AS name, sum(l.qty) AS qty, sum(l.amount) AS amount, sum(round(l.qty * l.cost, 2)) AS cost,
        sum(l.amount) - sum(round(l.qty * l.cost, 2)) AS profit
      FROM txn_lines l JOIN txns t ON t.id = l.txn_id WHERE t.business_id = $1 AND t.type = 'sale' AND t.date BETWEEN $2 AND $3
      GROUP BY l.item_name ORDER BY sum(l.amount) DESC`, [B, from, to]);
    if (type === 'itemsales') {
      return {
        title: meta.title, subtitle, rows,
        columns: [{ label: 'Item', key: 'name', width: 0.5 }, { label: 'Qty sold', key: 'qty', width: 0.2, align: 'right', format: q }, { label: 'Amount', key: 'amount', width: 0.3, align: 'right', format: m }],
        totalsRow: { name: 'Total', amount: m(sum(rows, 'amount')) }
      };
    }
    const agg = await db.one(`SELECT COALESCE(sum(subtotal),0) AS subtotal, COALESCE(sum(discount),0) AS discount, COALESCE(sum(tax),0) AS tax FROM txns WHERE business_id = $1 AND type = 'sale' AND date BETWEEN $2 AND $3`, [B, from, to]);
    const exp = await db.one(`SELECT COALESCE(sum(amount),0) AS total FROM expenses WHERE business_id = $1 AND date BETWEEN $2 AND $3`, [B, from, to]);
    const cogs = sum(rows, 'cost');
    const netSales = v.round2(agg.subtotal - agg.discount);
    const gross = v.round2(netSales - cogs);
    const net = v.round2(gross - exp.total);
    return {
      title: meta.title, subtitle, rows,
      columns: [{ label: 'Item', key: 'name', width: 0.32 }, { label: 'Qty', key: 'qty', width: 0.12, align: 'right', format: q }, { label: 'Sales', key: 'amount', width: 0.19, align: 'right', format: m },
        { label: 'Cost', key: 'cost', width: 0.18, align: 'right', format: m }, { label: 'Profit', key: 'profit', width: 0.19, align: 'right', format: m }],
      totalsRow: { name: 'Total (before discount)', amount: m(sum(rows, 'amount')), cost: m(cogs), profit: m(sum(rows, 'profit')) },
      summary: [
        { label: 'Sales (after discount)', value: m(netSales) }, { label: 'Discount given', value: m(agg.discount) }, { label: 'Cost of goods sold', value: m(cogs) },
        { label: 'Gross profit', value: m(gross), color: gross >= 0 ? '#047857' : '#B91C1C' }, { label: 'Expenses', value: m(exp.total) },
        { label: 'Net profit', value: m(net), color: net >= 0 ? '#047857' : '#B91C1C' }, { label: 'Tax collected', value: m(agg.tax) }
      ],
      figures: { netSales, discount: agg.discount, cogs, gross, expenses: exp.total, net, tax: agg.tax }
    };
  }

  if (type === 'parties') {
    const rows = (await db.many(`SELECT p.name, p.type, p.phone, ${BALANCE} AS balance FROM parties p WHERE p.business_id = $1 ORDER BY lower(p.name)`, [B]))
      .filter((r) => Math.abs(r.balance) > 0.004)
      .map((r) => ({ ...r, receivable: r.balance > 0 ? r.balance : 0, payable: r.balance < 0 ? -r.balance : 0 }));
    return {
      title: meta.title, subtitle, rows,
      columns: [{ label: 'Name', key: 'name', width: 0.34 }, { label: 'Type', key: 'type', width: 0.14 }, { label: 'Phone', key: 'phone', width: 0.18 },
        { label: 'To receive', key: 'receivable', width: 0.17, align: 'right', format: (x) => (x ? m(x) : '') }, { label: 'To pay', key: 'payable', width: 0.17, align: 'right', format: (x) => (x ? m(x) : '') }],
      totalsRow: { name: 'Total', receivable: m(sum(rows, 'receivable')), payable: m(sum(rows, 'payable')) },
      summary: [{ label: 'You will receive', value: m(sum(rows, 'receivable')), color: '#047857' }, { label: 'You will pay', value: m(sum(rows, 'payable')), color: '#B91C1C' }]
    };
  }

  if (type === 'expenses') {
    const rows = await db.many(`SELECT date, category, mode, note, amount FROM expenses WHERE business_id = $1 AND date BETWEEN $2 AND $3 ORDER BY date, id`, [B, from, to]);
    const byCat = await db.many(`SELECT category, sum(amount) AS total FROM expenses WHERE business_id = $1 AND date BETWEEN $2 AND $3 GROUP BY category ORDER BY sum(amount) DESC LIMIT 4`, [B, from, to]);
    return {
      title: meta.title, subtitle, rows,
      columns: [{ label: 'Date', key: 'date', width: 0.14, format: pdf.dateFmt }, { label: 'Category', key: 'category', width: 0.2 }, { label: 'Mode', key: 'mode', width: 0.12 },
        { label: 'Note', key: 'note', width: 0.36 }, { label: 'Amount', key: 'amount', width: 0.18, align: 'right', format: m }],
      totalsRow: { note: 'Total', amount: m(sum(rows, 'amount')) },
      summary: byCat.map((c) => ({ label: c.category, value: m(c.total) }))
    };
  }

  if (type === 'daybook') {
    const rows = await db.many(`SELECT * FROM (
        SELECT t.date, CASE WHEN t.type = 'sale' THEN 'Sale' ELSE 'Purchase' END AS kind, t.number AS ref, t.party_name AS party,
               CASE WHEN t.type = 'sale' THEN t.paid ELSE 0 END AS money_in, CASE WHEN t.type = 'purchase' THEN t.paid ELSE 0 END AS money_out, t.total AS bill, t.created_at
          FROM txns t WHERE t.business_id = $1 AND t.date BETWEEN $2 AND $3
        UNION ALL
        SELECT y.date, CASE WHEN y.direction = 'in' THEN 'Payment received' ELSE 'Payment made' END, y.mode, p.name,
               CASE WHEN y.direction = 'in' THEN y.amount ELSE 0 END, CASE WHEN y.direction = 'out' THEN y.amount ELSE 0 END, NULL, y.created_at
          FROM payments y JOIN parties p ON p.id = y.party_id WHERE y.business_id = $1 AND y.date BETWEEN $2 AND $3
        UNION ALL
        SELECT e.date, 'Expense', e.category, e.note, 0, e.amount, NULL, e.created_at FROM expenses e WHERE e.business_id = $1 AND e.date BETWEEN $2 AND $3
      ) x ORDER BY date, created_at`, [B, from, to]);
    const tin = sum(rows, 'money_in'); const tout = sum(rows, 'money_out');
    return {
      title: meta.title, subtitle, rows,
      columns: [{ label: 'Date', key: 'date', width: 0.12, format: pdf.dateFmt }, { label: 'Entry', key: 'kind', width: 0.17 }, { label: 'Ref', key: 'ref', width: 0.13 },
        { label: 'Party / note', key: 'party', width: 0.22 }, { label: 'Bill', key: 'bill', width: 0.12, align: 'right', format: (x) => (x == null ? '' : m(x)) },
        { label: 'Money in', key: 'money_in', width: 0.12, align: 'right', format: (x) => (x ? m(x) : '') }, { label: 'Money out', key: 'money_out', width: 0.12, align: 'right', format: (x) => (x ? m(x) : '') }],
      totalsRow: { party: 'Total', money_in: m(tin), money_out: m(tout) },
      summary: [{ label: 'Money in', value: m(tin), color: '#047857' }, { label: 'Money out', value: m(tout), color: '#B91C1C' }, { label: 'Net cash', value: m(tin - tout) }]
    };
  }
  throw notFound('Unknown report.');
}

function csvOf(rep) {
  const esc = (s) => { const t = String(s == null ? '' : s); return /[",\n\r]/.test(t) || /^[=+\-@]/.test(t) ? '"' + t.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"' : t; };
  const lines = [rep.columns.map((c) => esc(c.label)).join(',')];
  for (const r of rep.rows) lines.push(rep.columns.map((c) => esc(r[c.key])).join(','));
  return '﻿' + lines.join('\r\n');
}

async function pdfFor(req, rep) {
  const s = await settings.all();
  return pdf.reportPdf({ biz: req.biz, brand: s.branding.appName, logoPath: await branding.brandPath('icon-192.png'), primary: s.theme.primary, ...rep });
}

function fileName(rep, ext) {
  return `${rep.title.replace(/[^A-Za-z0-9]+/g, '_')}_${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.${ext}`;
}

module.exports = function reportRoutes() {
  const r = express.Router();
  r.get('/', requireBiz('viewer'), h(() => Object.entries(REPORTS).map(([key, x]) => ({ key, ...x }))));
  r.get('/:type', requireBiz('viewer'), h(async (req, res) => {
    const type = req.params.type;
    if (!REPORTS[type]) throw notFound('Unknown report.');
    const from = req.query.from ? v.date(req.query.from) : monthStart();
    const to = req.query.to ? v.date(req.query.to) : today();
    const rep = await build(type, req.biz, from, to);
    const format = String(req.query.format || 'json');
    if (format === 'pdf') {
      const buf = await pdfFor(req, rep);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${fileName(rep, 'pdf')}"`);
      return res.end(buf);
    }
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName(rep, 'csv')}"`);
      return res.end(csvOf(rep));
    }
    return { type, from, to, title: rep.title, subtitle: rep.subtitle, columns: rep.columns.map((c) => ({ label: c.label, key: c.key, align: c.align || 'left' })),
      cells: rep.rows.slice(0, 3000).map((row) => rep.columns.map((c) => { const x = row[c.key]; return c.format ? c.format(x, row) : (x === null || x === undefined ? '' : String(x)); })), count: rep.rows.length, totalsRow: rep.totalsRow, summary: rep.summary, figures: rep.figures };
  }));
  return r;
};
module.exports.build = build;
module.exports.REPORTS = REPORTS;
