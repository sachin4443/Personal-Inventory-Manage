'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { startServer, Client2, lastCode, register } = require('./helpers');
const { readXlsx } = require('../src/lib/xlsx');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let srv; let owner; let customer; const ids = {};

test.before(async () => { srv = await startServer(); owner = new Client2(srv.base); customer = new Client2(srv.base); });
test.after(async () => { await srv.stop(); });

async function upload(client, url, buf, name, extra = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([buf]), name);
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return client.post(url, fd);
}

async function inventoryXlsx(rows) {
  const wb = new ExcelJS.Workbook();
  const head = ['item_id', 'category', 'region', 'country', 'denomination', 'year_or_series', 'governor', 'serial_no', 'fancy_type', 'grade', 'qty', 'cost_price', 'selling_price', 'location', 'image', 'notes'];
  const ex = wb.addWorksheet('Example'); ex.addRow(head); ex.addRow(['IND-000009', 'Banknote', 'Indian', 'India', '1 Rupee', '', '', '', '', '', 1, 1, 1, '', '', 'Sample only']);
  const ws = wb.addWorksheet('Inventory'); ws.addRow(head); rows.forEach((r) => ws.addRow(r));
  ws.getCell('A20').value = { formula: 'IF(B20="","","X")', result: '' }; // empty formula rows like the template
  const lists = wb.addWorksheet('Lists'); lists.addRow(['category', 'region', '', '', '', '', '', 'id_key (category|region)', 'id_prefix (edit here)']);
  lists.addRow(['', '', '', '', '', '', '', 'Banknote|Princely States', 'PSN']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test('setup: business owner', async () => {
  await register(srv, owner, 'shop-owner@example.com', 'Sita', 'Sita Coins');
  const m = await owner.get('/api/items/meta');
  assert.ok(m.data.governors.includes('R.N. Malhotra'));
  assert.equal(m.data.prefixes['Coin|Indian'], 'INC');
});

test('the real NUMISPRO template can be read and downloaded', async () => {
  const fs = require('fs');
  const sheets = readXlsx(fs.readFileSync(require('path').join(__dirname, '..', 'assets', 'templates', 'items-template.xlsx')));
  assert.deepEqual(sheets.map((s) => s.name), ['Inventory', 'Guide', 'Example', 'Lists']);
  assert.equal(sheets[2].rows[1][0], 'IND-000001');
  const t = await owner.get('/api/data/template/items.xlsx', { raw: true });
  assert.equal(t.status, 200);
  assert.equal(t.buf.readUInt32LE(0), 0x04034b50);
  const empty = await upload(owner, '/api/data/import/items?dryRun=1', t.buf, 'items.xlsx');
  assert.equal(empty.ok, true, JSON.stringify(empty));
  assert.equal(empty.data.total, 0);
  for (const k of ['parties', 'expenses']) assert.equal((await owner.get(`/api/data/template/${k}.xlsx`, { raw: true })).status, 200);
});

test('Excel import: preview, item codes by prefix, warnings, skip/update', async () => {
  const buf = await inventoryXlsx([
    ['', 'Banknote', 'Indian', 'India', '10 Rupees', '1986-1990', 'r.n. malhotra', '78A 000786', '786', 'unc', 1, 120, 350, 'Album 3', 'IND-000001.jpg', ''],
    ['', 'Coin', 'Indian', 'India', '1 Rupee', 1985, '', '', '', 'XF', 5, 15, 40, 'Box 1', '', ''],
    ['', 'Banknote', 'Foreign', 'Nepal', '10 Rupees', '2002', 'Other / Not applicable', '', 'None', 'UNC', 1, 60, 150, '', '', 'no serial'],
    ['', 'Banknote', 'Princely States', 'Hyderabad', '1 Rupee', '1945', '', 'A1', '', 'VF', 1, 500, 900, '', '', ''],
    ['', 'Coin', 'Indian', '', '', '', '', '', '', '', 'abc', '', '', '', '', '']
  ]);
  const pre = await upload(owner, '/api/data/import/items?dryRun=1', buf, 'stock.xlsx');
  assert.equal(pre.ok, true, JSON.stringify(pre));
  assert.equal(pre.data.sheet, 'Inventory');
  assert.equal(pre.data.created, 4);
  assert.equal(pre.data.errors.length, 1);
  assert.match(pre.data.errors[0].message, /qty|not a number|name/);
  assert.equal(pre.data.warnings.length, 1);
  assert.match(pre.data.warnings[0].message, /serial/);
  assert.equal((await owner.get('/api/items')).data.length, 0, 'dry run saves nothing');

  const imp = await upload(owner, '/api/data/import/items', buf, 'stock.xlsx');
  assert.equal(imp.data.created, 4);
  const items = (await owner.get('/api/items?sort=code')).data;
  const codes = items.map((i) => i.code).sort();
  assert.deepEqual(codes, ['FOR-000001', 'INC-000001', 'IND-000001', 'PSN-000001']);
  const note = items.find((i) => i.code === 'IND-000001');
  assert.equal(note.governor, 'R.N. Malhotra');
  assert.equal(note.grade, 'UNC');
  assert.equal(note.stock, 1);
  assert.equal(note.image_ref, 'IND-000001.jpg');
  assert.match(note.name, /10 Rupees/);
  ids.note = note.id; ids.coin = items.find((i) => i.code === 'INC-000001').id;

  const again = await upload(owner, '/api/data/import/items', buf, 'stock.xlsx');
  assert.equal(again.data.created, 0);
  assert.equal(again.data.skipped, 5);

  const csv = 'item_id,selling_price,qty\nINC-000001,45,8\n';
  const upd = await owner.post('/api/data/import/items?mode=update', csv);
  assert.equal(upd.data.updated, 1, JSON.stringify(upd));
  const coin = (await owner.get(`/api/items/${ids.coin}`)).data;
  assert.equal(coin.sale_price, 45);
  assert.equal(coin.stock, 8);
  assert.equal(coin.region, 'Indian', 'fields not in the file stay');

  const manual = await owner.post('/api/items', { categoryId: null, denomination: '2 Annas', region: 'British India', yearSeries: '1942' });
  assert.equal(manual.ok, true, JSON.stringify(manual));
  assert.match(manual.data.name, /2 Annas/);
});

test('parties and expenses import (CSV and Excel)', async () => {
  const p = await owner.post('/api/data/import/parties', 'Name,Type,Mobile,Opening Balance\nRamesh,customer,98765,500\nGupta Traders,supplier,99999,-200\n');
  assert.equal(p.data.created, 2, JSON.stringify(p));
  const parties = (await owner.get('/api/parties')).data;
  assert.equal(parties.find((x) => x.name === 'Gupta Traders').type, 'vendor');
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Expenses');
  ws.addRow(['Date', 'Category', 'Amount', 'Mode', 'Note']); ws.addRow(['05-12-2026', 'Rent', 5000, 'Cash', 'Dec']); ws.addRow([46000, 'Tea', '₹ 120', '', '']);
  const e = await upload(owner, '/api/data/import/expenses', Buffer.from(await wb.xlsx.writeBuffer()), 'exp.xlsx');
  assert.equal(e.data.created, 2, JSON.stringify(e));
  const list = (await owner.get('/api/expenses')).data;
  assert.ok(list.find((x) => x.date === '2026-12-05' && x.amount === 5000));
  const x = await owner.get('/api/data/export/items.xlsx', { raw: true });
  assert.equal(readXlsx(x.buf)[0].rows.length, 6);
});

test('active / inactive items and parties', async () => {
  const r = await owner.post('/api/items/bulk-active', { ids: [ids.coin], active: false });
  assert.equal(r.data.updated, 1);
  assert.equal((await owner.get('/api/items?active=0')).data.length, 1);
  assert.equal((await owner.get('/api/items?active=1')).data.length, 4);
  assert.equal((await owner.get('/api/items?photo=0')).data.length, 5);
  const pr = (await owner.get('/api/parties')).data[0];
  assert.equal((await owner.put(`/api/parties/${pr.id}`, { active: false })).data.active, false);
  assert.equal((await owner.get('/api/parties?active=0')).data.length, 1);
});

test('online shop: quick sign-up, order waits for approval, invoice preview / make / publish / delete, cancel', async () => {
  const fd = new FormData(); fd.append('file', new Blob([PNG]), 'IND-000001.jpg'); fd.append('ownerType', 'item'); fd.append('ownerId', String(ids.note)); fd.append('kind', 'photo');
  const ph = await owner.post('/api/files', fd);
  assert.equal(ph.ok, true);
  const biz = (await owner.put('/api/business', { name: 'Sita Coins', upiId: 'sita@okbank', shopNote: 'Rare notes', shopSlug: 'sita-coins' })).data;
  assert.equal(biz.shop_url, 'http://localhost/shop/sita-coins');

  const anon = new Client2(srv.base);
  const shop = await anon.get('/api/shop/sita-coins');
  assert.equal(shop.ok, true);
  // P2: the seller's UPI id and email go only to signed-in shoppers; anonymous callers learn only that UPI is accepted
  assert.equal(shop.data.shop.upi, undefined, 'no UPI id for anonymous callers');
  assert.equal(shop.data.shop.email, undefined, 'no seller email for anonymous callers');
  assert.equal(shop.data.shop.upiOk, true);
  assert.equal((await owner.get('/api/shop/sita-coins')).data.shop.upi, 'sita@okbank', 'signed-in callers see the UPI id');
  assert.ok(!shop.data.items.find((i) => i.id === ids.coin), 'inactive item hidden');
  assert.equal(shop.data.items.find((i) => i.id === ids.note).cost_price, undefined, 'cost never shown');
  const item = await anon.get(`/api/shop/sita-coins/items/${ids.note}`);
  assert.equal(item.data.item.price, 350);
  assert.equal((await anon.get(`/api/shop/sita-coins/items/${ids.coin}`)).status, 404);
  assert.equal((await anon.get(`/api/shop/sita-coins/photo/${ph.data.id}?full=1`, { raw: true })).status, 200);

  const page = await anon.get(`/shop/sita-coins/p/${ids.note}`, { raw: true });
  const html = page.buf.toString();
  if (page.status === 200) {
    assert.match(html, /og:title" content="[^"]*10 Rupees/);
    assert.match(html, new RegExp(`og:image" content="http://localhost/og/p/sita-coins/${ids.note}\\.jpg\\?v=`)); // 1200×630 card with the product photo
    assert.match(html, /₹350/);
  }

  assert.equal((await anon.post('/api/shop/sita-coins/orders', { lines: [{ itemId: ids.note, qty: 1 }] })).status, 401);

  // customer signs up without an email code, and gets no business
  const v = await customer.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan', phone: '9876500000' });
  assert.equal(v.ok, true, JSON.stringify(v));
  assert.equal(v.data.user.account_type, 'customer');
  assert.equal(v.data.business, null);
  assert.equal((await customer.get('/api/items')).status, 404, 'a customer has no business data');
  // the same email again does not open that account
  const again = await new Client2(srv.base).post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'X', phone: '9000000000' });
  assert.equal(again.status, 409);
  assert.equal((await new Client2(srv.base).post('/api/auth/customer/register', { email: 'owner2@example.com', name: 'X' })).status, 400, 'mobile needed');
  assert.equal((await customer.post('/api/auth/pin', { pin: '482613' })).ok, true, 'customer can set a PIN later');
  assert.equal((await new Client2(srv.base).post('/api/auth/pin/login', { email: 'buyer@example.com', pin: '482613' })).status, 403, 'not on a new device');
  const same = new Client2(srv.base); same.td = customer.td;
  assert.equal((await same.post('/api/auth/pin/login', { email: 'buyer@example.com', pin: '482613' })).ok, true, 'PIN unlock on the device that signed up');

  const tooMany = await customer.post('/api/shop/sita-coins/orders', { lines: [{ itemId: ids.note, qty: 2 }], name: 'Mohan', phone: '9876500000', address: 'Jaipur' });
  assert.equal(tooMany.status, 400);
  assert.match(tooMany.error.message, /Only 1/);
  let before = srv.mailer.outbox.length;
  const o = await customer.post('/api/shop/sita-coins/orders', { lines: [{ itemId: ids.note, qty: 1 }], name: 'Mohan', phone: '9876500000', address: 'MI Road, Jaipur', note: 'Call first' });
  assert.equal(o.ok, true, JSON.stringify(o));
  assert.equal(o.data.number, 'ORD-0001');
  assert.equal(o.data.status, 'new');
  assert.equal(o.data.total, 350);
  assert.equal((await customer.get('/api/auth/me')).data.user.address, 'MI Road, Jaipur', 'the address is kept for next time');
  let mails = srv.mailer.outbox.slice(before);
  const toBuyer = mails.find((m) => m.to === 'buyer@example.com');
  assert.ok(toBuyer && /Waiting for confirmation/.test(toBuyer.html) && !(toBuyer.attachments || []).length, 'no invoice before approval');
  assert.ok(mails.find((m) => /shop-owner@example.com/.test(m.to) && /please confirm/.test(m.subject)));

  // nothing is billed yet
  assert.equal((await owner.get(`/api/items/${ids.note}`)).data.stock, 1, 'stock not taken before the invoice');
  assert.equal((await owner.get('/api/txns?type=sale')).data.length, 0);
  assert.match((await owner.get('/api/notifications')).data.list[0].title, /New order ORD-0001/);
  const orders = (await owner.get('/api/orders')).data;
  assert.equal(orders.length, 1);
  assert.match(orders[0].items, /10 Rupees.* × 1/);
  const oid = orders[0].id;
  let mine = await customer.get('/api/shop/my/orders');
  assert.equal(mine.data[0].status, 'new');
  assert.equal(mine.data[0].invoice, null);
  assert.equal((await customer.get(`/api/shop/my/orders/${oid}/pdf`)).status, 404, 'no invoice for the customer yet');
  assert.equal((await owner.put(`/api/orders/${oid}/status`, { status: 'shipped' })).status, 400, 'publish first');

  // the business makes the invoice: GST 18% (CGST + SGST) and delivery 50
  const form = { lines: [{ itemId: ids.note, qty: 1, rate: 350 }], taxType: 'gst', taxPercent: 18, delivery: 50 };
  const pv = await owner.post(`/api/orders/${oid}/invoice/preview`, form, { raw: true });
  assert.equal(pv.buf.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await owner.get('/api/txns?type=sale')).data.length, 0, 'preview saves nothing');
  const g = await owner.post(`/api/orders/${oid}/invoice`, form);
  assert.equal(g.ok, true, JSON.stringify(g));
  assert.equal(g.data.total, 463); // 350 + 63 + 50
  let od = (await owner.get(`/api/orders/${oid}`)).data;
  assert.equal(od.invoice.delivery, 50);
  assert.deepEqual(od.invoice.taxes.map((x) => x[0]), ['CGST (9%)', 'SGST (9%)']);
  assert.equal(od.published_at, null);
  assert.equal((await owner.get(`/api/items/${ids.note}`)).data.stock, 0, 'stock goes down with the invoice');
  assert.equal((await customer.get(`/api/shop/my/orders/${oid}/pdf`)).status, 404, 'still hidden until published');
  // fix it: IGST 12%, no delivery
  const g2 = await owner.post(`/api/orders/${oid}/invoice`, { ...form, taxType: 'igst', taxPercent: 12, delivery: 0 });
  assert.equal(g2.data.total, 392);
  assert.equal((await owner.get('/api/txns?type=sale')).data.length, 1, 'remake updates the same bill');
  assert.equal((await owner.get(`/api/items/${ids.note}`)).data.stock, 0);

  before = srv.mailer.outbox.length;
  const pub = await owner.post(`/api/orders/${oid}/invoice/publish`, {});
  assert.equal(pub.data.status, 'confirmed');
  assert.equal(pub.data.emailed, true);
  mails = srv.mailer.outbox.slice(before);
  const invMail = mails.find((m) => m.to === 'buyer@example.com');
  assert.ok(invMail && invMail.attachments[0].content.subarray(0, 5).toString() === '%PDF-', 'invoice PDF emailed on publish');
  mine = await customer.get('/api/shop/my/orders');
  assert.equal(mine.data[0].invoice.total, 392);
  assert.equal(mine.data[0].invoice.taxes[0][0], 'IGST (12%)');
  const inv = await customer.get(`/api/shop/my/orders/${oid}/pdf`, { raw: true });
  assert.equal(inv.buf.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await new Client2(srv.base).get(`/api/shop/my/orders/${oid}/pdf`)).status, 401);
  assert.match((await customer.get('/api/notifications')).data.list[0].title, /Invoice/);
  const party = (await owner.get('/api/parties?q=mohan')).data[0];
  assert.equal(party.online, true);
  assert.equal(party.balance, 392);

  // delete the invoice: stock back, order waits again
  assert.equal((await owner.del(`/api/orders/${oid}/invoice`)).ok, true);
  assert.equal((await owner.get(`/api/items/${ids.note}`)).data.stock, 1);
  assert.equal((await owner.get('/api/txns?type=sale')).data.length, 0);
  od = (await owner.get(`/api/orders/${oid}`)).data;
  assert.equal(od.status, 'new');
  assert.equal(od.invoice, null);
  assert.equal((await customer.get(`/api/shop/my/orders/${oid}/pdf`)).status, 404);

  await owner.post(`/api/orders/${oid}/invoice`, form);
  await owner.post(`/api/orders/${oid}/invoice/publish`, { email: false });
  assert.equal((await owner.put(`/api/orders/${oid}/status`, { status: 'shipped' })).ok, true);
  assert.match((await customer.get('/api/notifications')).data.list[0].title, /shipped/);
  assert.equal((await owner.put(`/api/orders/${oid}/status`, { status: 'cancelled', reason: 'Payment not received', notify: false })).ok, true);
  assert.equal((await owner.get(`/api/items/${ids.note}`)).data.stock, 1, 'cancel puts stock back');
  assert.equal((await owner.get('/api/txns?type=sale')).data.length, 0, 'cancel removes the bill');
  od = (await owner.get(`/api/orders/${oid}`)).data;
  assert.equal(od.cancel_reason, 'Payment not received');
  assert.ok(od.cancelled_at);
  assert.equal((await owner.get('/api/orders?status=cancelled')).data[0].cancel_reason, 'Payment not received');
  const myc = (await customer.get(`/api/shop/my/orders/${oid}`)).data;
  assert.equal(myc.status, 'cancelled');
  assert.equal(myc.cancel_reason, 'Payment not received');
  assert.equal(myc.invoice, null);
  assert.equal((await owner.put(`/api/orders/${oid}/status`, { status: 'shipped' })).status, 400, 'a cancelled order cannot be shipped');
  // reopen: waits for a new invoice; only a cancelled order can be reopened
  assert.equal((await owner.post(`/api/orders/${oid}/reopen`, {})).ok, true);
  od = (await owner.get(`/api/orders/${oid}`)).data;
  assert.equal(od.status, 'new');
  assert.equal(od.cancel_reason, null);
  assert.equal((await owner.post(`/api/orders/${oid}/reopen`, {})).status, 400);
  assert.ok([403, 404].includes((await customer.post(`/api/orders/${oid}/reopen`, {})).status), 'a customer cannot reopen');
  await owner.post(`/api/orders/${oid}/invoice`, form);
  assert.equal((await owner.get(`/api/items/${ids.note}`)).data.stock, 0, 'new invoice takes stock again');
  assert.equal((await owner.put(`/api/orders/${oid}/status`, { status: 'cancelled', notify: false })).ok, true);
  assert.equal((await owner.get(`/api/items/${ids.note}`)).data.stock, 1);

  // the website's home page shows the first open shop; private items stay hidden
  assert.equal((await anon.get('/api/shop')).data.slug, 'sita-coins');
  assert.equal((await owner.post('/api/items/bulk-shop', { ids: [ids.note], inShop: false })).data.updated, 1);
  assert.ok(!(await anon.get('/api/shop/sita-coins')).data.items.find((i) => i.id === ids.note), 'private item hidden');
  assert.equal((await anon.get(`/api/shop/sita-coins/items/${ids.note}`)).status, 404);
  assert.equal((await owner.get('/api/items?shop=0')).data.length, 1);
  await owner.post('/api/items/bulk-shop', { ids: [ids.note], inShop: true });
  const home = await anon.get('/', { raw: true });
  assert.match(home.buf.toString(), /og:title" content="369numis"/, 'home page = every partner: the site name');
  assert.match((await anon.get('/shop/sita-coins', { raw: true })).buf.toString(), /og:title" content="Sita Coins"/);
  assert.equal((await owner.put('/api/admin/site', { homeShop: 'nope-shop' })).status, 400);
  assert.equal((await owner.put('/api/admin/site', { storefront: false })).ok, true);
  assert.equal((await anon.get('/api/shop')).data.slug, null);
  await owner.put('/api/admin/site', { storefront: true, homeShop: 'sita-coins' });

  await owner.put('/api/business', { name: 'Sita Coins', shopEnabled: false });
  assert.equal((await anon.get('/api/shop/sita-coins')).status, 404);
  await owner.put('/api/business', { name: 'Sita Coins', shopEnabled: true });
});

test('visitor tracking and admin analytics', async () => {
  const anon = new Client2(srv.base);
  for (const p of ['/shop/sita-coins', `/shop/sita-coins/p/${ids.note}`, '/login']) {
    assert.equal((await anon.post('/api/track', { path: p, ref: 'https://www.facebook.com/x' })).ok, true);
  }
  await anon.post('/api/track', { path: '/' }, { headers: { 'User-Agent': 'WhatsApp/2.23' } });
  const a = await owner.get('/api/admin/analytics?days=7');
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal(a.data.views, 3);
  assert.ok(a.data.visitors >= 1);
  assert.equal(a.data.registrations, 2);
  assert.equal(a.data.customers, 1);
  assert.equal(a.data.orders, 1);
  assert.equal(a.data.products[0].views, 1);
  assert.equal(a.data.referrers[0].source, 'facebook.com');
  assert.equal(a.data.daily.length, 7);
  const st = await owner.get('/api/orders/stats?days=7');
  assert.equal(st.data.views, 2);
  assert.equal((await customer.get('/api/admin/analytics')).status, 403);
});

test('checkout sign-up with address + PIN; customer asks to become a partner, admin rejects', async () => {
  // checkout sign-up with address and a PIN in one step
  const quick = new Client2(srv.base);
  const q = await quick.post('/api/auth/customer/register', { email: 'quick@example.com', name: 'Geeta', phone: '9876511111', address: 'C-Scheme, Jaipur', pin: '583172' });
  assert.equal(q.data.user.address, 'C-Scheme, Jaipur');
  assert.equal(q.data.user.has_pin, true);
  assert.equal((await new Client2(srv.base).post('/api/auth/customer/register', { email: 'q2@example.com', name: 'G', phone: '9876511112', pin: '111111' })).status, 400, 'weak PIN refused');
  assert.equal((await quick.post('/api/auth/me', { address: 'Malviya Nagar' })).data.user.address, 'Malviya Nagar');
  // a customer asking to become a partner waits; the admin can reject
  const pr = await quick.post('/api/auth/businesses', { name: 'Geeta Store', city: 'Jaipur', consent: true });
  assert.equal(pr.data.business, null);
  assert.equal(pr.data.partner.status, 'pending');
  const list = await owner.get('/api/admin/partners');
  const geeta = list.data.find((x) => x.email === 'quick@example.com');
  assert.equal((await owner.post(`/api/admin/partners/${geeta.id}/reject`, { reason: 'Not a dealer' })).data.status, 'rejected');
  const qm = (await quick.get('/api/auth/me')).data;
  assert.equal(qm.partner.status, 'rejected');
  assert.equal(qm.partner.reason, 'Not a dealer');
  assert.equal(qm.business, null);
});

test('sub categories (API kept, hidden in the shop), product filters, bulk update, delete in one step', async () => {
  const cats = (await owner.get('/api/categories')).data;
  const coin = cats.find((c) => !c.parent_id && /coin/i.test(c.name)) || (await owner.post('/api/categories', { name: 'Coin' })).data;
  const sub = await owner.post('/api/categories', { name: 'Republic', parentId: coin.id });
  assert.equal(sub.data.parent_id, coin.id);
  assert.equal((await owner.post('/api/categories', { name: 'republic', parentId: coin.id })).status, 409, 'same sub twice');
  const note = (await owner.post('/api/categories', { name: 'Banknote-X' })).data;
  const subNote = (await owner.post('/api/categories', { name: 'Republic', parentId: note.id }));
  assert.equal(subNote.ok, true, 'the same sub name may exist under another category');
  assert.equal((await owner.post('/api/categories', { name: 'Deep', parentId: sub.data.id })).status, 400, 'only one level');

  const a = (await owner.post('/api/items', { name: 'Filter A', categoryId: coin.id, subcategoryId: sub.data.id, salePrice: 50, openingStock: 1 })).data;
  assert.equal(a.subcategory, 'Republic');
  const b = (await owner.post('/api/items', { name: 'Filter B', subcategoryId: subNote.data.id, salePrice: 0, openingStock: 1 })).data;
  assert.equal(b.category_id, note.id, 'the category follows the sub category');
  const c = (await owner.post('/api/items', { name: 'Filter C', salePrice: 900, openingStock: 1 })).data;
  assert.equal((await owner.put(`/api/items/${a.id}`, { subcategoryId: subNote.data.id })).status, 400, 'sub of another category refused');
  // moving to another category drops the old sub category
  const moved = (await owner.put(`/api/items/${a.id}`, { categoryId: note.id })).data;
  assert.equal(moved.subcategory_id, null);
  await owner.put(`/api/items/${a.id}`, { categoryId: coin.id, subcategoryId: sub.data.id });

  const ids = (r) => r.data.map((x) => x.id);
  const f = (qs) => owner.get('/api/items?' + qs);
  assert.deepEqual(ids(await f(`subcategory=${sub.data.id}`)), [a.id]);
  assert.ok(ids(await f('price=none')).includes(b.id));
  assert.ok(!ids(await f('price=none')).includes(a.id));
  const range = ids(await f('minPrice=40&maxPrice=100'));
  assert.ok(range.includes(a.id) && !range.includes(c.id) && !range.includes(b.id));
  assert.ok(ids(await f('category=none')).includes(c.id));
  assert.ok(ids(await f('photo=0')).includes(c.id));
  assert.equal((await f('photo=1')).ok, true);
  assert.equal((await f('photo=many')).ok, true);
  const t = new Date().toISOString().slice(0, 10);
  assert.ok(ids(await f(`from=${t}&to=${t}`)).includes(c.id));
  assert.equal((await f('from=2000-01-01&to=2000-01-02')).data.length, 0);
  const byPrice = (await f('sort=price_desc&ids=' + [a.id, b.id, c.id].join(','))).data.map((x) => x.id);
  assert.deepEqual(byPrice, [c.id, a.id, b.id]);
  assert.equal((await f('minPrice=abc')).status, 400);
  const facets = (await owner.get('/api/items/facets')).data;
  assert.ok(facets.total >= 3 && facets.no_price >= 1 && facets.max_price >= 900);

  // bulk update: category + sub for many, then +10% price
  const bu = await owner.post('/api/items/bulk-update', { ids: [b.id, c.id], set: { categoryId: coin.id, subcategoryId: sub.data.id } });
  assert.equal(bu.data.updated, 2);
  assert.deepEqual(ids(await f(`subcategory=${sub.data.id}&sort=name`)).sort(), [a.id, b.id, c.id].sort());
  await owner.post('/api/items/bulk-update', { ids: [c.id], set: { pricePercent: 10 } });
  assert.equal(Number((await owner.get(`/api/items/${c.id}`)).data.sale_price), 990);
  assert.equal((await owner.post('/api/items/bulk-update', { ids: [c.id], set: {} })).status, 400);

  // the shop no longer shows sub categories (old ones stay saved, hidden)
  const slug = (await owner.get('/api/business')).data.shop_slug;
  const shop = (await new Client2(srv.base).get(`/api/shop/${slug}`)).data;
  assert.deepEqual(shop.subcategories, {});
  assert.ok(shop.items.every((i) => i.subcategory === undefined), 'no sub category on public products');

  // deleting the category keeps the items (no category); a used item is deleted with ?force=1 in one request
  assert.equal((await owner.del(`/api/categories/${sub.data.id}`)).ok, true);
  assert.equal((await owner.get(`/api/items/${a.id}`)).data.subcategory_id, null);
  await owner.post('/api/txns', { type: 'sale', partyName: 'Z', lines: [{ itemId: c.id, qty: 1, rate: 990 }], paid: 990 });
  assert.equal((await owner.get(`/api/items/${c.id}`)).data.used_in_bills, 1);
  assert.equal((await owner.del(`/api/items/${c.id}`)).status, 409);
  assert.equal((await owner.del(`/api/items/${c.id}?force=1`)).ok, true);
  assert.equal((await owner.get(`/api/items/${c.id}`)).status, 404);
});
