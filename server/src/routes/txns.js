'use strict';
/** Purchases and sales: one bill with many item lines. Stock and party balances follow automatically. */
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { AppError, bad, notFound, conflict } = require('../lib/errors');
const holds = require('../services/holds');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');
const files = require('../services/files');
const { nextNumber } = require('../services/business');
const { ensureParty } = require('./parties');
const { createItem } = require('./items');

function totals(lines, b, old) {
  const subtotal = v.round2(lines.reduce((s, l) => s + l.amount, 0));
  const discountType = v.oneOf(b.discountType, ['amount', 'percent'], { field: 'Discount type', def: 'amount' });
  const discountValue = v.round2(v.num(b.discountValue, { field: 'Discount', min: 0 }));
  if (discountType === 'percent' && discountValue > 100) throw bad('Discount cannot be more than 100%.');
  const discount = discountType === 'percent' ? v.round2(subtotal * discountValue / 100) : discountValue;
  if (discount > subtotal) throw bad('Discount cannot be more than the subtotal.');
  const taxPercent = v.round2(v.num(b.taxPercent, { field: 'Tax %', min: 0, max: 100 }));
  const tax = v.round2((subtotal - discount) * taxPercent / 100);
  // a bill edited from a screen that does not send these keeps its delivery charge and tax type
  const taxType = v.oneOf(b.taxType === undefined && old ? old.tax_type : b.taxType, ['tax', 'gst', 'igst'], { field: 'Tax type', def: 'tax' });
  const delivery = v.round2(v.num(b.delivery === undefined && old ? old.delivery : b.delivery, { field: 'Delivery charge', min: 0, max: 1e9 }));
  const total = v.round2(subtotal - discount + tax + delivery);
  let paid = b.paid === undefined || b.paid === null || b.paid === '' ? total : v.round2(v.num(b.paid, { field: 'Paid amount', min: 0 }));
  if (paid > total + 0.001) throw bad('Paid amount cannot be more than the total.');
  return { subtotal, discount_type: discountType, discount_value: discountValue, discount, tax_percent: taxPercent, tax, tax_type: taxType, delivery, total, paid };
}

async function resolveLines(c, req, type, rawLines) {
  if (!Array.isArray(rawLines) || !rawLines.length) throw bad('Add at least one item.');
  if (rawLines.length > 200) throw bad('Too many lines (max 200).');
  const out = [];
  for (const [i, l] of rawLines.entries()) {
    const qty = v.round3(v.num(l.qty, { field: `Line ${i + 1} quantity`, min: 0.001, required: true }));
    const rate = v.round2(v.num(l.rate, { field: `Line ${i + 1} rate`, min: 0, required: true }));
    let itemId = v.optId(l.itemId, 'item');
    if (!itemId) {
      const name = v.str(l.itemName, { field: `Line ${i + 1} item`, max: 150, required: true });
      const found = await c.one('SELECT id FROM items WHERE business_id = $1 AND lower(name) = lower($2) ORDER BY id LIMIT 1', [req.biz.id, name]);
      if (found) itemId = found.id;
      else if (type === 'purchase') itemId = await createItem(c, req.biz.id, req.user.id, { name, costPrice: rate, salePrice: l.salePrice || 0, unit: l.unit, quantityItem: qty > 1 || qty !== Math.trunc(qty) });
      else throw bad(`"${name}" is not in your items. Add it first.`);
    }
    const item = await c.one('SELECT id, name, cost_price, stock, unit, hsn FROM items WHERE business_id = $1 AND id = $2 FOR UPDATE', [req.biz.id, itemId]);
    if (!item) throw bad(`Line ${i + 1}: unknown item.`);
    const hsn = l.hsn === undefined ? item.hsn : v.str(l.hsn, { field: `Line ${i + 1} HSN code`, max: 12 });
    out.push({ item_id: item.id, item_name: item.name, qty, rate, cost: item.cost_price, amount: v.round2(qty * rate), position: i, hsn: hsn || '', _stock: item.stock, _unit: item.unit });
  }
  return out;
}

async function applyStock(c, bizId, type, lines, sign, opts = {}) {
  const per = new Map();
  for (const l of lines) if (l.item_id) per.set(l.item_id, (per.get(l.item_id) || 0) + Number(l.qty));
  for (const [itemId, qty] of per) {
    const delta = (type === 'purchase' ? 1 : -1) * sign * qty;
    // a piece held for a shop order cannot be sold to anyone else (its own order passes opts.orderId)
    if (type === 'sale' && sign > 0) await holds.assertFree(c, itemId, opts.orderId || null);
    if (delta < 0 && !opts.allowNegative) {
      const it = await c.one('SELECT name, code, stock, unit, quantity_item FROM items WHERE id = $1 FOR UPDATE', [itemId]);
      if (it && Number(it.stock) + delta < -0.0005) {
        // a one-off piece is never sold twice, so there is no "save anyway" for it
        if (!it.quantity_item) throw new AppError(409, 'SOLD', Number(it.stock) > 0 ? `"${it.name}" (${it.code}) is a single piece – it can be sold once.` : `"${it.name}" (${it.code}) is already sold – a one-off piece cannot be sold twice.`, { code: 'SOLD', itemId });
        throw bad(`Not enough stock of "${it.name}": only ${Number(it.stock)} ${it.unit} left.`, { code: 'STOCK', itemId });
      }
    }
    await c.q('UPDATE items SET stock = stock + $2, updated_at = now() WHERE id = $1 AND business_id = $3', [itemId, v.round3(delta), bizId]);
  }
}

async function getTxn(bizId, id) {
  const t = await db.one(`SELECT t.*, p.phone AS party_phone, p.email AS party_email, p.address AS party_address, p.gstin AS party_gstin, p.state AS party_state
    FROM txns t LEFT JOIN parties p ON p.id = t.party_id WHERE t.business_id = $1 AND t.id = $2`, [bizId, id]);
  if (!t) throw notFound('Bill not found.');
  t.lines = await db.many(`SELECT l.id, l.item_id, l.item_name, l.qty, l.rate, l.cost, l.amount, l.hsn, i.unit, i.code
    FROM txn_lines l LEFT JOIN items i ON i.id = l.item_id WHERE l.txn_id = $1 ORDER BY l.position, l.id`, [id]);
  t.files = await files.filesFor(bizId, 'txn', id);
  t.due = v.round2(t.total - t.paid - t.credited);
  t.documents = await db.many(`SELECT id, kind, number, date, status, total, amount FROM documents WHERE business_id = $1 AND txn_id = $2 ORDER BY id`, [bizId, id]);
  return t;
}

/** With "lock issued invoices" on, a sale invoice is never edited or deleted: it is corrected with a credit note. */
function assertEditable(biz, txn) {
  if (biz.lock_invoices && txn.type === 'sale') throw new AppError(409, 'LOCKED', `Invoice ${txn.number} is issued and locked. Make a credit note to correct it.`);
}

/** The customer of a shop order hears that a payment was recorded. */
async function paymentNotice(biz, txnId, amount) {
  const o = await db.one('SELECT id, number, user_id, email, name FROM orders WHERE business_id = $1 AND txn_id = $2', [biz.id, txnId]);
  if (!o || !o.user_id) return;
  const t = await db.one('SELECT total - paid - credited AS due FROM txns WHERE id = $1', [txnId]);
  const body = `${biz.name} recorded a payment of ₹${Number(amount).toLocaleString('en-IN')}.${Number(t.due) > 0.004 ? ` Still to pay: ₹${Number(t.due).toLocaleString('en-IN')}.` : ' Fully paid – thank you!'}`;
  await db.q('INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1, NULL, $2, $3, $4)', [o.user_id, `Payment received for order ${o.number}`, body, `/my-orders/${o.id}`]);
  if (o.email) {
    try {
      const mailer = require('../services/mailer');
      await mailer.send({ to: o.email, subject: `Payment received – order ${o.number}`, html: await mailer.layout(`Payment received – order ${o.number}`, `<p>Namaste ${mailer.esc(o.name)},</p><p>${mailer.esc(body)}</p>`), text: body });
    } catch (e) { /* email is optional */ }
  }
}

module.exports = function txnRoutes() {
  const r = express.Router();

  r.get('/', requireBiz('viewer'), h((req) => {
    const where = ['t.business_id = $1']; const p = [req.biz.id];
    if (req.query.type) { p.push(v.oneOf(req.query.type, ['sale', 'purchase'])); where.push(`t.type = $${p.length}`); }
    if (req.query.from) { p.push(v.date(req.query.from)); where.push(`t.date >= $${p.length}`); }
    if (req.query.to) { p.push(v.date(req.query.to)); where.push(`t.date <= $${p.length}`); }
    if (req.query.partyId) { p.push(v.id(req.query.partyId)); where.push(`t.party_id = $${p.length}`); }
    if (req.query.due === '1') where.push('t.total - t.paid - t.credited > 0.004');
    if (req.query.q) { p.push('%' + String(req.query.q).toLowerCase() + '%'); where.push(`(lower(t.number) LIKE $${p.length} OR lower(t.party_name) LIKE $${p.length} OR EXISTS (SELECT 1 FROM txn_lines l WHERE l.txn_id = t.id AND lower(l.item_name) LIKE $${p.length}))`); }
    return db.many(`SELECT t.id, t.type, t.number, t.date, t.party_id, t.party_name, t.total, t.paid, t.credited, t.total - t.paid - t.credited AS due, t.due_date, t.payment_mode, t.created_at,
        (SELECT string_agg(l.item_name, ', ' ORDER BY l.position) FROM txn_lines l WHERE l.txn_id = t.id) AS items,
        (SELECT sum(l.qty) FROM txn_lines l WHERE l.txn_id = t.id) AS qty
      FROM txns t WHERE ${where.join(' AND ')} ORDER BY t.date DESC, t.id DESC LIMIT ${Math.min(Number(req.query.limit) || 1000, 5000)}`, p);
  }));

  r.get('/:id', requireBiz('viewer'), h((req) => getTxn(req.biz.id, v.id(req.params.id))));

  async function save(req, existingId, body) {
    const b = body || req.body || {};
    const type = existingId ? null : v.oneOf(b.type, ['sale', 'purchase'], { field: 'Type' });
    const id = await db.tx(async (c) => {
      let txType = type; let old = null;
      if (existingId) {
        old = await c.one('SELECT * FROM txns WHERE business_id = $1 AND id = $2 FOR UPDATE', [req.biz.id, existingId]);
        if (!old) throw notFound('Bill not found.');
        assertEditable(req.biz, old);
        txType = old.type;
        const oldLines = await c.many('SELECT item_id, qty FROM txn_lines WHERE txn_id = $1', [existingId]);
        await applyStock(c, req.biz.id, txType, oldLines, -1, { allowNegative: true });
        await c.q('DELETE FROM txn_lines WHERE txn_id = $1', [existingId]);
      }
      const lines = await resolveLines(c, req, txType, b.lines);
      const t = totals(lines, b, old);
      const date = v.date(b.date || new Date().toISOString().slice(0, 10));
      let partyId = v.optId(b.partyId, 'party');
      let partyName = '';
      if (partyId) {
        const p = await c.one('SELECT id, name FROM parties WHERE business_id = $1 AND id = $2', [req.biz.id, partyId]);
        if (!p) throw bad('Unknown customer/vendor.');
        partyName = p.name;
      } else if (b.partyName) {
        partyId = await ensureParty(c, req.biz.id, b.partyName, txType === 'sale' ? 'customer' : 'vendor');
        partyName = v.str(b.partyName, { max: 120 });
      }
      if (!partyId && t.paid < t.total) throw bad('Choose a customer/vendor when the bill is not fully paid (so the balance can be tracked).');
      const mode = v.str(b.paymentMode, { max: 30, def: 'cash' }) || 'cash';
      const notes = v.str(b.notes, { field: 'Notes', max: 1000 });
      // due date: given, else the business's payment days when something is left to pay
      let dueDate = b.dueDate ? v.date(b.dueDate) : (old && b.dueDate === undefined ? old.due_date : null);
      if (!dueDate && txType === 'sale' && t.paid < t.total && Number(req.biz.payment_days) > 0) dueDate = new Date(new Date(date).getTime() + Number(req.biz.payment_days) * 864e5).toISOString().slice(0, 10);
      let pos = b.placeOfSupply !== undefined ? v.str(b.placeOfSupply, { field: 'Place of supply', max: 60 }) : (old ? old.place_of_supply : '');
      if (!pos && txType === 'sale') pos = (partyId && (await c.one('SELECT state FROM parties WHERE id = $1', [partyId])).state) || req.biz.state || '';
      let txId = existingId;
      if (existingId) {
        await c.q(`UPDATE txns SET date=$3, party_id=$4, party_name=$5, subtotal=$6, discount_type=$7, discount_value=$8, discount=$9, tax_percent=$10, tax=$11, total=$12, paid=$13, payment_mode=$14, notes=$15, tax_type=$16, delivery=$17, due_date=$18, place_of_supply=$19, updated_at=now()
          WHERE business_id=$1 AND id=$2`, [req.biz.id, existingId, date, partyId, partyName, t.subtotal, t.discount_type, t.discount_value, t.discount, t.tax_percent, t.tax, t.total, t.paid, mode, notes, t.tax_type, t.delivery, dueDate, pos]);
      } else {
        const n = await nextNumber(c, req.biz.id, txType);
        const number = (txType === 'sale' ? req.biz.invoice_prefix : req.biz.purchase_prefix) + String(n).padStart(4, '0');
        txId = (await c.one(`INSERT INTO txns(business_id, type, number, date, party_id, party_name, subtotal, discount_type, discount_value, discount, tax_percent, tax, total, paid, payment_mode, notes, created_by, tax_type, delivery, due_date, place_of_supply)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING id`,
        [req.biz.id, txType, number, date, partyId, partyName, t.subtotal, t.discount_type, t.discount_value, t.discount, t.tax_percent, t.tax, t.total, t.paid, mode, notes, req.user.id, t.tax_type, t.delivery, dueDate, pos])).id;
      }
      for (const l of lines) {
        await c.q('INSERT INTO txn_lines(txn_id, item_id, item_name, qty, rate, cost, amount, position, hsn) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [txId, l.item_id, l.item_name, l.qty, l.rate, l.cost, l.amount, l.position, l.hsn || '']);
      }
      await applyStock(c, req.biz.id, txType, lines, 1, { allowNegative: v.bool(b.allowNegative) });
      if (txType === 'purchase' && b.updateCost !== false) {
        for (const l of lines) await c.q('UPDATE items SET cost_price = $2 WHERE id = $1', [l.item_id, l.rate]);
      }
      if (txType === 'sale' && b.updateSalePrice) {
        for (const l of lines) await c.q('UPDATE items SET sale_price = $2 WHERE id = $1', [l.item_id, l.rate]);
      }
      return txId;
    });
    const t = await getTxn(req.biz.id, id);
    await activity.log(req, `${t.type}.${existingId ? 'update' : 'create'}`, t.number, `${t.total}`);
    return t;
  }

  module.exports.saveTxn = save;
  r.post('/', requireBiz('staff'), h((req) => save(req, null)));
  r.put('/:id', requireBiz('manager'), h((req) => save(req, v.id(req.params.id))));

  r.post('/:id/pay', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    const t = await getTxn(req.biz.id, id);
    const amount = v.round2(v.num(req.body.amount, { field: 'Amount', min: 0.01, required: true }));
    if (amount > t.due + 0.001) throw bad(`Only ${t.due} is due on this bill.`);
    await db.q('UPDATE txns SET paid = paid + $3, updated_at = now() WHERE business_id = $1 AND id = $2', [req.biz.id, id, amount]);
    await activity.log(req, `${t.type}.paid`, t.number, String(amount));
    await paymentNotice(req.biz, id, amount);
    return getTxn(req.biz.id, id);
  }));

  r.delete('/:id', requireBiz('manager'), h(async (req) => {
    const id = v.id(req.params.id);
    const out = await db.tx(async (c) => {
      const t = await c.one('SELECT * FROM txns WHERE business_id = $1 AND id = $2 FOR UPDATE', [req.biz.id, id]);
      if (!t) throw notFound('Bill not found.');
      assertEditable(req.biz, t);
      if (await c.one(`SELECT 1 FROM documents WHERE txn_id = $1 AND kind IN ('receipt', 'credit_note') AND status = 'issued' LIMIT 1`, [id])) throw conflict('This invoice has receipts or credit notes. Cancel them first.');
      const lines = await c.many('SELECT item_id, qty FROM txn_lines WHERE txn_id = $1', [id]);
      await applyStock(c, req.biz.id, t.type, lines, -1, { allowNegative: true });
      const f = await files.deleteWhere(c, `business_id = $1 AND owner_type = 'txn' AND owner_id = $2`, [req.biz.id, id]);
      await c.q('DELETE FROM txns WHERE id = $1', [id]);
      return { t, f };
    });
    files.unlinkRows(out.f);
    await activity.log(req, `${out.t.type}.delete`, out.t.number, String(out.t.total));
    return { deleted: true };
  }));

  return r;
};
module.exports.getTxn = getTxn;
module.exports.applyStock = applyStock;
module.exports.totals = totals;
module.exports.assertEditable = assertEditable;
module.exports.paymentNotice = paymentNotice;
module.exports.resolveLines = resolveLines;
