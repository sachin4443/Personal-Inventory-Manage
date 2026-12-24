'use strict';
/* Phase 3: sales documents – quote, proforma, receipt, credit note; locked invoices; invoice PDF to the brief;
   courier and tracking; payment notices; sale-price history. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let staff; let buyer;
const SLUG = 'doc-coins';
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'doc@example.com', 'Meera', 'Doc Coins');
  assert.equal((await owner.put('/api/business', { name: 'Doc Coins', shopSlug: SLUG, state: 'Rajasthan', paymentDays: 15 })).ok, true);
  assert.equal((await owner.post('/api/team/invite', { email: 'staff@example.com', role: 'staff' })).status, 200);
  staff = new Client2(srv.base);
  await register(srv, staff, 'staff@example.com', 'Sita', '');
  buyer = new Client2(srv.base);
  assert.equal((await buyer.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Bina', phone: '9876500021' })).ok, true);
});
test.after(() => srv.stop());

const item = async (b) => (await owner.post('/api/items', { salePrice: 1000, costPrice: 600, inShop: true, openingStock: 1, ...b })).data;
const pdfText = (buf) => {
  const f = path.join(os.tmpdir(), `doc-${process.pid}-${Math.random()}.pdf`);
  fs.writeFileSync(f, buf);
  try { return execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }); } catch (e) { return null; } finally { fs.unlinkSync(f); }
};
const pages = (buf) => (buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;

test('quote → invoice: once only, stock checked then; proforma has no effect on stock', async () => {
  const a = await item({ name: 'Quote note', hsn: '9705' });
  const party = (await owner.post('/api/parties', { name: 'Gupta Traders', type: 'customer', state: 'Delhi', gstin: '07ABCDE1234F1Z5' })).data;
  const q = await owner.post('/api/documents', { kind: 'quote', partyId: party.id, lines: [{ itemId: a.id, qty: 1, rate: 950 }], validUntil: '2027-01-31', delivery: 100 });
  assert.equal(q.ok, true, JSON.stringify(q));
  assert.match(q.data.number, /^QT-0001$/);
  assert.equal(Number(q.data.total), 1050);
  assert.equal(q.data.place_of_supply, 'Delhi');
  assert.equal(q.data.lines[0].hsn, '9705');
  assert.equal(Number((await owner.get(`/api/items/${a.id}`)).data.stock), 1, 'a quote does not touch stock');
  const pf = await owner.post('/api/documents', { kind: 'proforma', partyId: party.id, lines: [{ itemId: a.id, qty: 1, rate: 950 }] });
  assert.match(pf.data.number, /^PF-0001$/);
  const conv = await owner.post(`/api/documents/${q.data.id}/convert`, {});
  assert.equal(conv.ok, true, JSON.stringify(conv));
  assert.equal(conv.data.document.status, 'converted');
  assert.equal(Number(conv.data.txn.total), 1050);
  assert.equal(conv.data.txn.lines[0].hsn, '9705');
  assert.equal(conv.data.txn.place_of_supply, 'Delhi');
  assert.ok(conv.data.txn.due_date, 'payment days give a due date');
  assert.equal((await owner.post(`/api/documents/${q.data.id}/convert`, {})).status, 409);
  // the one-off piece is sold now: the proforma cannot become a second invoice
  assert.equal((await owner.post(`/api/documents/${pf.data.id}/convert`, {})).status, 409);
  assert.equal((await owner.get(`/api/documents/${pf.data.id}`)).data.status, 'issued');
});

test('receipt and credit note keep the invoice, the party balance and the stock right; cancelling undoes them', async () => {
  const a = await item({ name: 'CN coin A' }); const b = await item({ name: 'CN coin B', salePrice: 500 });
  const sale = (await owner.post('/api/txns', { type: 'sale', partyName: 'Joshi', paid: 0, lines: [{ itemId: a.id, qty: 1, rate: 1000 }, { itemId: b.id, qty: 1, rate: 500 }] })).data;
  const bal = async () => Number((await owner.get(`/api/parties/${sale.party_id}`)).data.balance);
  assert.equal(await bal(), 1500);
  const rc = await owner.post('/api/documents', { kind: 'receipt', txnId: sale.id, amount: 1000, mode: 'upi' });
  assert.equal(rc.ok, true, JSON.stringify(rc));
  assert.equal((await owner.get(`/api/txns/${sale.id}`)).data.due, 500);
  assert.equal((await owner.post('/api/documents', { kind: 'receipt', txnId: sale.id, amount: 600 })).status, 400, 'no more than due');
  // staff may not make a credit note
  assert.equal((await staff.post('/api/documents', { kind: 'credit_note', txnId: sale.id, lines: [], reason: 'x' })).status, 403);
  const line = (await owner.get(`/api/txns/${sale.id}`)).data.lines.find((l) => l.item_id === b.id);
  assert.equal((await owner.post('/api/documents', { kind: 'credit_note', txnId: sale.id, lines: [{ lineId: line.id, qty: 2 }], reason: 'Damaged' })).status, 400, 'not more than invoiced');
  const cn = await owner.post('/api/documents', { kind: 'credit_note', txnId: sale.id, lines: [{ lineId: line.id, qty: 1 }], reason: 'Damaged in transit', restock: true, refund: 0 });
  assert.equal(cn.ok, true, JSON.stringify(cn));
  assert.equal(Number(cn.data.total), 500);
  let t = (await owner.get(`/api/txns/${sale.id}`)).data;
  assert.equal(Number(t.credited), 500); assert.equal(t.due, 0);
  assert.equal(await bal(), 0);
  assert.equal(Number((await owner.get(`/api/items/${b.id}`)).data.stock), 1, 'returned to stock');
  assert.equal((await owner.post('/api/documents', { kind: 'credit_note', txnId: sale.id, lines: [{ lineId: line.id, qty: 1 }], reason: 'again' })).status, 400, 'already credited');
  // the invoice cannot be deleted while it has receipts / credit notes
  assert.equal((await owner.del(`/api/txns/${sale.id}`)).status, 409);
  // cancel the credit note: credit, stock come back
  assert.equal((await owner.post(`/api/documents/${cn.data.id}/cancel`, {})).data.status, 'cancelled');
  t = (await owner.get(`/api/txns/${sale.id}`)).data;
  assert.equal(Number(t.credited), 0); assert.equal(t.due, 500);
  assert.equal(Number((await owner.get(`/api/items/${b.id}`)).data.stock), 0);
  assert.equal(await bal(), 500);
  // a refund on a credit note lowers "paid"
  const cn2 = await owner.post('/api/documents', { kind: 'credit_note', txnId: sale.id, lines: [{ lineId: (t.lines.find((l) => l.item_id === a.id)).id, qty: 1, rate: 200 }], reason: 'Price correction', refund: 200, mode: 'upi' });
  assert.equal(cn2.ok, true, JSON.stringify(cn2));
  t = (await owner.get(`/api/txns/${sale.id}`)).data;
  assert.equal(Number(t.paid), 800); assert.equal(Number(t.credited), 200); assert.equal(t.due, 500);
  assert.equal(await bal(), 500);
  // the refund came out of the receipt's money: the receipt cannot be cancelled while the refund stands
  assert.equal((await owner.post(`/api/documents/${rc.data.id}/cancel`, {})).status, 409);
  assert.equal((await owner.post(`/api/documents/${cn2.data.id}/cancel`, {})).ok, true);
  assert.equal((await owner.post(`/api/documents/${rc.data.id}/cancel`, {})).ok, true);
  assert.equal((await owner.get(`/api/txns/${sale.id}`)).data.due, 1500);
  for (const d of [rc.data, cn.data, cn2.data]) {
    const p = await owner.get(`/api/documents/${d.id}/pdf`, { raw: true });
    assert.equal(p.status, 200); assert.match(p.type, /application\/pdf/);
  }
});

test('with "lock issued invoices" on, a sale invoice can only be corrected by a credit note', async () => {
  const a = await item({ name: 'Locked note' });
  const sale = (await owner.post('/api/txns', { type: 'sale', partyName: 'Lock buyer', lines: [{ itemId: a.id, qty: 1, rate: 1000 }] })).data;
  assert.equal((await owner.put('/api/business', { name: 'Doc Coins', lockInvoices: true })).ok, true);
  const edit = await owner.put(`/api/txns/${sale.id}`, { lines: [{ itemId: a.id, qty: 1, rate: 900 }], partyId: sale.party_id });
  assert.equal(edit.status, 409); assert.equal(edit.error.code, 'LOCKED');
  assert.equal((await owner.del(`/api/txns/${sale.id}`)).status, 409);
  // purchases stay editable
  const p = (await owner.post('/api/txns', { type: 'purchase', partyName: 'Vendor', lines: [{ itemName: 'New stock note', qty: 1, rate: 100 }] })).data;
  assert.equal((await owner.put(`/api/txns/${p.id}`, { lines: [{ itemId: p.lines[0].item_id, qty: 1, rate: 120 }], partyId: p.party_id })).ok, true);
  // a locked, published shop invoice: no edit, no delete, cancel only after a full credit note
  const it = await item({ name: 'Shop locked note' });
  const o = (await buyer.post(`/api/shop/${SLUG}/orders`, { lines: [{ itemId: it.id, qty: 1 }], name: 'Bina', phone: '9876500021', address: 'MI Road, Jaipur' })).data;
  assert.equal((await owner.post(`/api/orders/${o.id}/invoice`, { lines: [{ itemId: it.id, qty: 1, rate: 1000 }] })).ok, true);
  assert.equal((await owner.post(`/api/orders/${o.id}/invoice/publish`, {})).ok, true);
  assert.equal((await owner.post(`/api/orders/${o.id}/invoice`, { lines: [{ itemId: it.id, qty: 1, rate: 800 }] })).status, 409);
  assert.equal((await owner.del(`/api/orders/${o.id}/invoice`)).status, 409);
  assert.equal((await owner.put(`/api/orders/${o.id}/status`, { status: 'cancelled', reason: 'Buyer changed mind' })).status, 409);
  const ord = (await owner.get(`/api/orders/${o.id}`)).data;
  const inv = (await owner.get(`/api/txns/${ord.txn_id}`)).data;
  assert.equal((await owner.post('/api/documents', { kind: 'credit_note', txnId: inv.id, lines: [{ lineId: inv.lines[0].id, qty: 1 }], reason: 'Order cancelled', restock: true, includeDelivery: true })).ok, true);
  assert.equal((await owner.put(`/api/orders/${o.id}/status`, { status: 'cancelled', reason: 'Buyer changed mind' })).ok, true);
  assert.ok(await srv.db.one('SELECT 1 FROM txns WHERE id = $1', [inv.id]), 'the invoice stays');
  const mine = (await buyer.get(`/api/shop/my/orders/${o.id}`)).data;
  assert.equal(mine.status, 'cancelled');
  assert.equal((await owner.put('/api/business', { name: 'Doc Coins', lockInvoices: false })).ok, true);
});

test('courier and tracking reach the customer; a payment is announced to them', async () => {
  const it = await item({ name: 'Ship note' });
  const o = (await buyer.post(`/api/shop/${SLUG}/orders`, { lines: [{ itemId: it.id, qty: 1 }], name: 'Bina', phone: '9876500021', address: 'MI Road, Jaipur' })).data;
  await owner.post(`/api/orders/${o.id}/invoice`, { lines: [{ itemId: it.id, qty: 1, rate: 1000 }] });
  await owner.post(`/api/orders/${o.id}/invoice/publish`, {});
  assert.equal((await owner.put(`/api/orders/${o.id}/status`, { status: 'shipped', courier: 'India Post', trackingNo: 'EM123456789IN', trackingUrl: 'javascript:alert(1)' })).status, 400);
  assert.equal((await owner.put(`/api/orders/${o.id}/status`, { status: 'shipped', courier: 'India Post', trackingNo: 'EM123456789IN', trackingUrl: 'https://www.indiapost.gov.in/' })).ok, true);
  const mine = (await buyer.get(`/api/shop/my/orders/${o.id}`)).data;
  assert.equal(mine.courier, 'India Post'); assert.equal(mine.tracking_no, 'EM123456789IN'); assert.ok(mine.shipped_at);
  const ord = (await owner.get(`/api/orders/${o.id}`)).data;
  await owner.post(`/api/txns/${ord.txn_id}/pay`, { amount: 400 });
  const n = await srv.db.many(`SELECT n.title, n.body FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email = 'buyer@example.com' ORDER BY n.id`);
  assert.ok(n.some((x) => /shipped/.test(x.title) && /EM123456789IN/.test(x.body)));
  assert.ok(n.some((x) => /Payment received/.test(x.title) && /Still to pay/.test(x.body)));
  assert.ok(srv.mailer.outbox.some((m) => m.to === 'buyer@example.com' && /Payment received/.test(m.subject)));
});

test('invoice PDF: repeating header, page numbers, HSN, place of supply, amount in words; the four samples', async () => {
  const party = (await owner.post('/api/parties', { name: 'Many Lines Ltd', type: 'customer', state: 'Gujarat' })).data;
  const lines = [];
  for (let i = 0; i < 45; i++) lines.push({ itemId: (await item({ name: `Bulk note ${i + 1}`, hsn: '9705', quantityItem: true, openingStock: 5 })).id, qty: 1, rate: 100 + i });
  const sale = (await owner.post('/api/txns', { type: 'sale', partyId: party.id, lines, paid: 0, dueDate: '2027-02-01' })).data;
  const buf = (await owner.get(`/api/txns/${sale.id}/pdf`, { raw: true })).buf;
  assert.ok(pages(buf) >= 2, 'many lines go over several pages');
  const t = pdfText(buf);
  if (t !== null) {
    assert.ok((t.match(/Doc Coins/g) || []).length >= pages(buf), 'the seller header repeats on every page');
    assert.match(t, /Page 1 of \d/); assert.match(t, /HSN/); assert.match(t, /Place of supply: Gujarat/); assert.match(t, /Due: 01-02-2027/);
    assert.match(t, /Amount in words/); assert.match(t, /State: Gujarat/);
  }
  for (const n of [1, 2, 3, 4]) {
    const r = await owner.get(`/api/documents/samples/${n}.pdf`, { raw: true });
    assert.equal(r.status, 200); assert.match(r.type, /application\/pdf/);
    const s = pdfText(r.buf);
    if (s !== null) {
      assert.match(s, /SAMPLE/);
      if (n === 2) assert.ok(pages(r.buf) >= 2);
      if (n === 3) assert.match(s, /Discount \(10%\)/);
      if (n === 4) assert.match(s, /CREDIT NOTE/);
    }
  }
  // nothing was saved by the samples
  assert.equal((await srv.db.one(`SELECT count(*)::int AS n FROM txns WHERE number LIKE 'SAMPLE%'`)).n, 0);
});

test('sale-price history lists changes and sales', async () => {
  const a = await item({ name: 'Price note', salePrice: 1000 });
  await owner.put(`/api/items/${a.id}`, { salePrice: 1200 });
  await owner.post('/api/txns', { type: 'sale', partyName: 'Price buyer', lines: [{ itemId: a.id, qty: 1, rate: 1150 }] });
  const h = (await owner.get(`/api/items/${a.id}/prices`)).data;
  assert.deepEqual(h.changes.map((c) => c.price), [1000, 1200]);
  assert.equal(h.changes[1].from, 1000);
  assert.equal(Number(h.sales[0].rate), 1150);
});
