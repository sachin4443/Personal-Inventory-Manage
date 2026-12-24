'use strict';
/**
 * Sales documents besides the tax invoice (Phase 3): quote, proforma invoice, receipt, credit note.
 * - Quote / proforma: no effect on stock or balances; can be turned into an invoice once.
 * - Receipt: money received against an invoice (raises "paid") – cancelling it takes the money back off.
 * - Credit note: corrects an issued invoice (returned pieces, price correction). It lowers what the customer owes;
 *   "put back in stock" returns the pieces; a refund paid back is recorded on it.
 */
const express = require('express');
const db = require('../db');
const v = require('../lib/validate');
const { h } = require('../lib/http');
const { bad, notFound, conflict } = require('../lib/errors');
const { requireBiz } = require('../middleware');
const activity = require('../services/activity');
const settings = require('../services/settings');
const branding = require('../services/branding');
const pdf = require('../services/pdf');
const { nextNumber } = require('../services/business');
const txns = require('./txns');
const { ensureParty } = require('./parties');

const KINDS = ['quote', 'proforma', 'receipt', 'credit_note'];
const PREFIX = { quote: 'QT-', proforma: 'PF-', receipt: 'RC-', credit_note: 'CN-' };
const TITLE = { quote: 'QUOTATION', proforma: 'PROFORMA INVOICE', receipt: 'PAYMENT RECEIPT', credit_note: 'CREDIT NOTE' };

async function load(c, bizId, id, lock) {
  const d = await c.one(`SELECT d.*, p.phone AS party_phone, p.email AS party_email, p.address AS party_address, p.gstin AS party_gstin, p.state AS party_state,
      t.number AS invoice_number, t.date AS invoice_date
    FROM documents d LEFT JOIN parties p ON p.id = d.party_id LEFT JOIN txns t ON t.id = d.txn_id WHERE d.business_id = $1 AND d.id = $2 ${lock ? 'FOR UPDATE OF d' : ''}`, [bizId, id]);
  if (!d) throw notFound('Document not found.');
  return d;
}

/** Party of a new document: an id, or a name (a new customer is added), or the invoice's customer. */
async function partyOf(c, bizId, b, fallback) {
  const id = v.optId(b.partyId, 'party');
  if (id) {
    const p = await c.one('SELECT id, name, state FROM parties WHERE business_id = $1 AND id = $2', [bizId, id]);
    if (!p) throw bad('Unknown customer.');
    return p;
  }
  if (b.partyName) {
    const pid = await ensureParty(c, bizId, b.partyName, 'customer');
    return c.one('SELECT id, name, state FROM parties WHERE id = $1', [pid]);
  }
  return fallback || { id: null, name: '', state: '' };
}

async function create(req) {
  const b = req.body || {};
  const kind = v.oneOf(b.kind, KINDS, { field: 'Document type' });
  const date = v.date(b.date || new Date().toISOString().slice(0, 10));
  const notes = v.str(b.notes, { field: 'Notes', max: 1000 });
  return db.tx(async (c) => {
    const out = { kind, date, notes, lines: [], subtotal: 0, discount: 0, discount_type: 'amount', discount_value: 0, tax_percent: 0, tax_type: 'tax', tax: 0, delivery: 0, total: 0,
      amount: 0, mode: '', restock: false, valid_until: null, due_date: null, place_of_supply: '', reason: '', txn_id: null };
    let party;
    if (kind === 'quote' || kind === 'proforma') {
      party = await partyOf(c, req.biz.id, b);
      const lines = await txns.resolveLines(c, req, 'sale', b.lines);
      const t = txns.totals(lines, { ...b, paid: 0 });
      Object.assign(out, { lines: lines.map((l) => ({ itemId: l.item_id, name: l.item_name, qty: l.qty, rate: l.rate, amount: l.amount, hsn: l.hsn, unit: l._unit })),
        subtotal: t.subtotal, discount: t.discount, discount_type: t.discount_type, discount_value: t.discount_value, tax_percent: t.tax_percent, tax_type: t.tax_type, tax: t.tax, delivery: t.delivery, total: t.total,
        valid_until: kind === 'quote' && b.validUntil ? v.date(b.validUntil) : null, due_date: kind === 'proforma' && b.dueDate ? v.date(b.dueDate) : null,
        place_of_supply: v.str(b.placeOfSupply, { max: 60 }) || party.state || req.biz.state || '' });
    } else {
      const txnId = v.id(b.txnId, 'invoice');
      const inv = await c.one(`SELECT * FROM txns WHERE business_id = $1 AND id = $2 AND type = 'sale' FOR UPDATE`, [req.biz.id, txnId]);
      if (!inv) throw bad('Choose the sale invoice this is for.');
      party = inv.party_id ? await c.one('SELECT id, name, state FROM parties WHERE id = $1', [inv.party_id]) : { id: null, name: inv.party_name, state: '' };
      out.txn_id = inv.id; out.place_of_supply = inv.place_of_supply;
      const due = v.round2(inv.total - inv.paid - inv.credited);
      if (kind === 'receipt') {
        out.amount = v.round2(v.num(b.amount, { field: 'Amount', min: 0.01, required: true }));
        if (out.amount > due + 0.001) throw bad(`Only ${pdf.money(due)} is due on invoice ${inv.number}.`);
        out.total = out.amount; out.mode = v.str(b.mode, { max: 30 }) || 'cash';
        await c.q('UPDATE txns SET paid = paid + $2, updated_at = now() WHERE id = $1', [inv.id, out.amount]);
      } else {
        // credit note: lines are pieces of the invoice (by its line id), never more than invoiced minus earlier credit notes
        const invLines = await c.many('SELECT id, item_id, item_name, qty, rate, hsn FROM txn_lines WHERE txn_id = $1', [inv.id]);
        const prior = await c.many(`SELECT lines FROM documents WHERE txn_id = $1 AND kind = 'credit_note' AND status = 'issued'`, [inv.id]);
        const credited = new Map();
        for (const d of prior) for (const l of d.lines) credited.set(l.lineId, (credited.get(l.lineId) || 0) + Number(l.qty));
        if (!Array.isArray(b.lines) || !b.lines.length) throw bad('Choose what is credited.');
        for (const [i, raw] of b.lines.entries()) {
          const il = invLines.find((x) => Number(x.id) === Number(raw.lineId));
          if (!il) throw bad(`Line ${i + 1} is not on invoice ${inv.number}.`);
          const qty = v.round3(v.num(raw.qty, { field: `Line ${i + 1} quantity`, min: 0.001, required: true }));
          const left = Number(il.qty) - (credited.get(Number(il.id)) || 0);
          if (qty > left + 0.0005) throw bad(`"${il.item_name}": only ${left} left to credit on this invoice.`);
          const rate = raw.rate === undefined ? Number(il.rate) : v.round2(v.num(raw.rate, { field: `Line ${i + 1} rate`, min: 0 }));
          if (rate > Number(il.rate) + 0.001) throw bad(`"${il.item_name}": the credit rate cannot be more than the invoice rate.`);
          out.lines.push({ lineId: Number(il.id), itemId: il.item_id, name: il.item_name, qty, rate, amount: v.round2(qty * rate), hsn: il.hsn });
        }
        out.subtotal = v.round2(out.lines.reduce((s, l) => s + l.amount, 0));
        // tax and delivery follow the invoice: tax at the invoice's rate on the credited value; delivery only if asked
        out.tax_percent = Number(inv.tax_percent); out.tax_type = inv.tax_type;
        const invNet = Number(inv.subtotal) - Number(inv.discount);
        const share = Number(inv.subtotal) > 0 ? out.subtotal / Number(inv.subtotal) : 0;
        out.discount = v.round2(Number(inv.discount) * share);
        out.tax = v.round2((out.subtotal - out.discount) * out.tax_percent / 100);
        out.delivery = b.includeDelivery ? Number(inv.delivery) : 0;
        out.total = v.round2(out.subtotal - out.discount + out.tax + out.delivery);
        if (out.total > Number(inv.total) - Number(inv.credited) + 0.001 || invNet < 0) throw bad('The credit is more than what is left on the invoice.');
        out.reason = v.str(b.reason, { field: 'Reason', max: 300, required: true });
        out.restock = v.bool(b.restock, false);
        out.amount = v.round2(v.num(b.refund || 0, { field: 'Refund', min: 0 }));
        out.mode = out.amount ? (v.str(b.mode, { max: 30 }) || 'cash') : '';
        if (out.amount > Number(inv.paid) + 0.001) throw bad('The refund cannot be more than what was paid.');
        if (out.amount > out.total + 0.001) throw bad('The refund cannot be more than the credit note.');
        await c.q('UPDATE txns SET credited = credited + $2, paid = paid - $3, updated_at = now() WHERE id = $1', [inv.id, out.total, out.amount]);
        if (out.restock) await txns.applyStock(c, req.biz.id, 'sale', out.lines.map((l) => ({ item_id: l.itemId, qty: l.qty })), -1, { allowNegative: true });
      }
    }
    const n = await nextNumber(c, req.biz.id, 'doc_' + kind);
    const number = PREFIX[kind] + String(n).padStart(4, '0');
    const row = await c.one(`INSERT INTO documents(business_id, kind, number, date, party_id, party_name, txn_id, lines, subtotal, discount, discount_type, discount_value, tax_percent, tax_type, tax, delivery, total,
        amount, mode, restock, valid_until, due_date, place_of_supply, reason, notes, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26) RETURNING id`,
    [req.biz.id, kind, number, date, party.id, party.name || '', out.txn_id, JSON.stringify(out.lines), out.subtotal, out.discount, out.discount_type, out.discount_value, out.tax_percent, out.tax_type, out.tax,
      out.delivery, out.total, out.amount, out.mode, out.restock, out.valid_until, out.due_date, out.place_of_supply, out.reason, notes, req.user.id]);
    return load(c, req.biz.id, row.id);
  });
}

/** Cancel: a receipt takes its money back off the invoice; a credit note undoes its credit, refund and restock. */
async function cancel(req, id) {
  return db.tx(async (c) => {
    const d = await load(c, req.biz.id, id, true);
    if (d.status !== 'issued') throw conflict('This document is already ' + d.status + '.');
    if (d.kind === 'receipt' && d.txn_id) {
      const t = await c.one('SELECT paid FROM txns WHERE id = $1 FOR UPDATE', [d.txn_id]);
      if (Number(t.paid) < Number(d.amount) - 0.001) throw conflict('The invoice no longer shows this payment.');
      await c.q('UPDATE txns SET paid = paid - $2 WHERE id = $1', [d.txn_id, d.amount]);
    }
    if (d.kind === 'credit_note' && d.txn_id) {
      await c.q('UPDATE txns SET credited = credited - $2, paid = paid + $3 WHERE id = $1', [d.txn_id, d.total, d.amount]);
      if (d.restock) await txns.applyStock(c, req.biz.id, 'sale', d.lines.map((l) => ({ item_id: l.itemId, qty: l.qty })), 1);
    }
    await c.q(`UPDATE documents SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [id]);
    return load(c, req.biz.id, id);
  });
}

function pdfShape(d) {
  return { ...d, type: 'sale', lines: d.lines.map((l) => ({ item_name: l.name, qty: l.qty, rate: l.rate, amount: l.amount, hsn: l.hsn, unit: l.unit })),
    paid: 0, credited: 0, due_date: d.due_date || d.valid_until };
}

async function documentPdf(biz, d, { mark } = {}) {
  const s = await settings.all();
  const common = { biz, brand: s.branding.appName, logoPath: await branding.brandPath('icon-192.png'), primary: s.theme.primary, mark: mark || (d.status === 'cancelled' ? 'CANCELLED' : undefined) };
  if (d.kind === 'receipt') {
    const line = { item_name: `Payment received against invoice ${d.invoice_number || ''}`, qty: 1, rate: d.amount, amount: d.amount };
    return pdf.invoicePdf({ ...common, txn: { ...d, type: 'sale', lines: [line], subtotal: d.amount, discount: 0, tax: 0, delivery: 0, total: d.amount, paid: 0, credited: 0 },
      docTitle: TITLE.receipt, partyLabel: 'RECEIVED FROM', extraRight: [`Mode: ${d.mode}`], hidePaid: true });
  }
  const extra = d.kind === 'credit_note' ? [`Against invoice: ${d.invoice_number || ''}`, d.invoice_date ? `Invoice date: ${pdf.dateFmt(d.invoice_date instanceof Date ? d.invoice_date.toISOString() : d.invoice_date)}` : ''].filter(Boolean)
    : d.kind === 'quote' && d.valid_until ? [] : [];
  const txn = pdfShape(d);
  if (d.kind === 'quote') txn.due_date = null;
  const notes = [d.kind === 'credit_note' ? `Reason: ${d.reason}${d.restock ? ' · pieces returned to stock' : ''}${Number(d.amount) ? ` · refunded ${pdf.money(d.amount)} (${d.mode})` : ''}` : '',
    d.kind === 'quote' && d.valid_until ? `This quotation is valid until ${pdf.dateFmt(d.valid_until instanceof Date ? d.valid_until.toISOString() : d.valid_until)}. Prices and availability are confirmed on the invoice.` : '',
    d.kind === 'proforma' ? 'This is a proforma invoice, not a tax invoice. The tax invoice follows after payment / confirmation.' : '', d.notes].filter(Boolean).join('\n');
  return pdf.invoicePdf({ ...common, txn: { ...txn, notes }, docTitle: TITLE[d.kind], partyLabel: d.kind === 'quote' ? 'QUOTATION FOR' : 'BILL TO', extraRight: extra, hidePaid: true });
}

/** Sample PDFs for the accountant, made from made-up data – nothing is saved. */
function sample(n, biz) {
  const L = (name, qty, rate, hsn = '9705') => ({ item_name: name, qty, rate, amount: v.round2(qty * rate), hsn, unit: 'pc' });
  const base = { type: 'sale', number: 'SAMPLE-0001', date: new Date().toISOString().slice(0, 10), party_name: 'Sample Customer', party_address: '12 Sample Road, Jaipur 302001',
    party_state: 'Rajasthan', party_phone: '+91 98765 43210', place_of_supply: biz.state || 'Rajasthan', discount: 0, discount_type: 'amount', discount_value: 0, tax_percent: 0, tax: 0, tax_type: 'tax', delivery: 100, paid: 0, credited: 0, notes: '' };
  const fin = (t) => { t.subtotal = v.round2(t.lines.reduce((s, l) => s + l.amount, 0)); t.tax = v.round2((t.subtotal - t.discount) * t.tax_percent / 100); t.total = v.round2(t.subtotal - t.discount + t.tax + t.delivery); return t; };
  if (n === 1) return { txn: fin({ ...base, lines: [L('1943 India One Rupee note, George VI, UNC', 1, 2500)] }) };
  if (n === 2) return { txn: fin({ ...base, number: 'SAMPLE-0002', lines: Array.from({ length: 60 }, (_, i) => L(`Sample banknote ${i + 1} – ${1900 + i} series, grade VF`, 1, 150 + i * 10)) }) };
  if (n === 3) return { txn: fin({ ...base, number: 'SAMPLE-0003', discount_type: 'percent', discount_value: 10, discount: 0, lines: [L('Sample coin set, 5 coins', 2, 1200), L('Sample commemorative coin', 1, 900)] }), discountPct: 10 };
  return { credit: true, txn: fin({ ...base, number: 'SAMPLE-CN-0001', delivery: 0, lines: [L('Sample banknote returned (damaged in transit)', 1, 450)] }) };
}

module.exports = function documentRoutes() {
  const r = express.Router();
  r.get('/', requireBiz('viewer'), h((req) => {
    const p = [req.biz.id]; const where = ['d.business_id = $1'];
    if (req.query.kind) { p.push(v.oneOf(req.query.kind, KINDS)); where.push(`d.kind = $${p.length}`); }
    if (req.query.txnId) { p.push(v.id(req.query.txnId)); where.push(`d.txn_id = $${p.length}`); }
    return db.many(`SELECT d.id, d.kind, d.number, d.date, d.status, d.party_name, d.total, d.amount, d.txn_id, t.number AS invoice_number FROM documents d LEFT JOIN txns t ON t.id = d.txn_id
      WHERE ${where.join(' AND ')} ORDER BY d.date DESC, d.id DESC LIMIT 2000`, p);
  }));
  r.get('/samples/:n.pdf', requireBiz('viewer'), h(async (req, res) => {
    const n = v.num(req.params.n, { min: 1, max: 4, int: true });
    const smp = sample(n, req.biz);
    if (smp.discountPct) smp.txn.discount = v.round2(smp.txn.lines.reduce((s, l) => s + l.amount, 0) * smp.discountPct / 100), smp.txn.total = v.round2(smp.txn.subtotal - smp.txn.discount + smp.txn.tax + smp.txn.delivery);
    const s = await settings.all();
    const buf = await pdf.invoicePdf({ biz: req.biz, txn: smp.txn, brand: s.branding.appName, logoPath: await branding.brandPath('icon-192.png'), primary: s.theme.primary, mark: 'SAMPLE',
      docTitle: smp.credit ? 'CREDIT NOTE' : undefined, extraRight: smp.credit ? ['Against invoice: SAMPLE-0001'] : [], hidePaid: !!smp.credit });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="sample-${n}.pdf"`);
    res.end(buf);
  }));
  r.get('/:id', requireBiz('viewer'), h((req) => load(db, req.biz.id, v.id(req.params.id))));
  r.get('/:id/pdf', requireBiz('viewer'), h(async (req, res) => {
    const d = await load(db, req.biz.id, v.id(req.params.id));
    const buf = await documentPdf(req.biz, d);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${d.number}.pdf"`);
    res.end(buf);
  }));
  r.post('/', requireBiz('staff'), h(async (req) => {
    const kind = req.body && req.body.kind;
    if (kind === 'credit_note' && !['owner', 'manager'].includes(req.role)) throw require('../lib/errors').forbidden('Only a manager or the owner can make a credit note.');
    const d = await create(req);
    await activity.log(req, `doc.${d.kind}`, d.number, String(d.total));
    if (d.kind === 'receipt' && d.txn_id) await txns.paymentNotice(req.biz, d.txn_id, d.amount);
    return d;
  }));
  r.post('/:id/cancel', requireBiz('manager'), h(async (req) => {
    const d = await cancel(req, v.id(req.params.id));
    await activity.log(req, `doc.cancel`, d.number, '');
    return d;
  }));
  // a quote or proforma becomes a sale invoice (once); prices and stock are checked again then
  r.post('/:id/convert', requireBiz('staff'), h(async (req) => {
    const id = v.id(req.params.id);
    const d = await load(db, req.biz.id, id);
    if (!['quote', 'proforma'].includes(d.kind)) throw bad('Only a quote or proforma can become an invoice.');
    if (d.status !== 'issued') throw conflict(`This ${d.kind} is already ${d.status}.`);
    const body = { type: 'sale', date: new Date().toISOString().slice(0, 10), partyId: d.party_id, partyName: d.party_id ? undefined : d.party_name,
      lines: d.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, rate: l.rate, hsn: l.hsn })), discountType: d.discount_type, discountValue: d.discount_value,
      taxPercent: d.tax_percent, taxType: d.tax_type, delivery: d.delivery, paid: req.body && req.body.paid !== undefined ? req.body.paid : 0,
      paymentMode: (req.body && req.body.paymentMode) || 'cash', notes: d.notes, placeOfSupply: d.place_of_supply, dueDate: d.due_date ? String(d.due_date instanceof Date ? d.due_date.toISOString().slice(0, 10) : d.due_date) : undefined };
    if (!body.partyId && Number(body.paid) < d.total && !body.partyName) throw bad('Add a customer first.');
    const claimed = await db.one(`UPDATE documents SET status = 'converted' WHERE id = $1 AND status = 'issued' RETURNING id`, [id]);
    if (!claimed) throw conflict('Already converted.');
    try {
      const t = await txns.saveTxn(req, null, body);
      await db.q('UPDATE documents SET txn_id = $2 WHERE id = $1', [id, t.id]);
      await activity.log(req, 'doc.convert', d.number, t.number);
      return { document: await load(db, req.biz.id, id), txn: t };
    } catch (e) {
      await db.q(`UPDATE documents SET status = 'issued' WHERE id = $1`, [id]);
      throw e;
    }
  }));
  return r;
};
module.exports.documentPdf = documentPdf;
module.exports.KINDS = KINDS;
