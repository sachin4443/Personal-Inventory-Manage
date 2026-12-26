'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, lastCode, register } = require('./helpers');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const today = () => new Date().toISOString().slice(0, 10);

let srv; let owner; let ids = {};

test.before(async () => { srv = await startServer(); owner = new Client2(srv.base); });
test.after(async () => { await srv.stop(); });

test('public settings and health', async () => {
  const s = await owner.get('/api/settings/public');
  assert.equal(s.ok, true);
  assert.equal(s.data.branding.appName, '369numis');
  assert.ok(s.data.presets['seetaram-maroon']);
  assert.equal((await owner.get('/api/health')).data.status, 'ok');
});

test('API calls need the X-SH header (CSRF) and a session', async () => {
  const r = await owner.post('/api/auth/otp/send', { email: 'a@b.co' }, { noCsrf: true });
  assert.equal(r.status, 403);
  const me = await owner.get('/api/auth/me');
  assert.equal(me.data.user, null);
  assert.equal((await owner.get('/api/items')).status, 401);
});

test('register with email OTP: first user becomes site admin and gets a business', async () => {
  const bad = await owner.post('/api/auth/otp/send', { email: 'nobody@example.com', purpose: 'login' });
  assert.equal(bad.status, 200, 'an unknown email gets the same answer as a real one (no account hints)');
  assert.equal(srv.mailer.outbox.filter((m) => m.to === 'nobody@example.com').length, 0, 'but no mail is sent');
  const send = await owner.post('/api/auth/otp/send', { email: 'Owner@Example.com', purpose: 'register', name: 'Ram', businessName: 'Ram Traders' });
  assert.equal(send.ok, true);
  const again = await owner.post('/api/auth/otp/send', { email: 'owner@example.com', purpose: 'register', name: 'Ram' });
  assert.equal(again.status, 429, 'resend cooldown');
  const wrong = await owner.post('/api/auth/otp/verify', { email: 'owner@example.com', purpose: 'register', code: '000000' === lastCode(srv.mailer, 'owner@example.com') ? '111111' : '000000' });
  assert.equal(wrong.status, 400);
  assert.match(wrong.error.message, /Wrong code/);
  const ok = await owner.post('/api/auth/otp/verify', { email: 'owner@example.com', purpose: 'register', code: lastCode(srv.mailer, 'owner@example.com') });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.data.user.is_admin, true);
  assert.equal(ok.data.business.name, 'Ram Traders');
  assert.equal(ok.data.role, 'owner');
  assert.ok(owner.cookie.startsWith('sh_session='));
  const dup = await new Client2(srv.base).post('/api/auth/otp/send', { email: 'owner@example.com', purpose: 'register', name: 'X' });
  assert.equal(dup.status, 409);
});

test('categories and items with opening stock, search, adjust', async () => {
  const cat = await owner.post('/api/categories', { name: 'Coins' });
  assert.equal(cat.ok, true);
  ids.cat = cat.data.id;
  const it = await owner.post('/api/items', { name: '₹500 Gandhi note', categoryId: ids.cat, costPrice: 100, salePrice: 150, openingStock: 5, minStock: 2, unit: 'pcs' });
  assert.equal(it.ok, true, JSON.stringify(it));
  assert.equal(it.data.code, 'ITM-0001');
  assert.equal(it.data.stock, 5);
  assert.equal(it.data.category, 'Coins');
  ids.item1 = it.data.id;
  const dupCode = await owner.post('/api/items', { name: 'X', code: 'itm-0001' });
  assert.equal(dupCode.status, 409);
  const list = await owner.get('/api/items?q=gandhi');
  assert.equal(list.data.length, 1);
  const adj = await owner.post(`/api/items/${ids.item1}/adjust`, { qty: -1, reason: 'Damaged' });
  assert.equal(adj.data.stock, 4);
  const detail = await owner.get(`/api/items/${ids.item1}`);
  assert.equal(detail.data.ledger.length, 2);
});

test('purchase with many lines, quick-add item and vendor; stock and cost follow', async () => {
  const p = await owner.post('/api/txns', {
    type: 'purchase', date: today(), partyName: 'Shyam Coins', paid: 500, paymentMode: 'cash',
    lines: [{ itemId: ids.item1, qty: 10, rate: 90 }, { itemName: '1 Rupee 1947 coin', qty: 3, rate: 200, salePrice: 350 }]
  });
  assert.equal(p.ok, true, JSON.stringify(p));
  assert.equal(p.data.number, 'PUR-0001');
  assert.equal(p.data.total, 1500);
  assert.equal(p.data.due, 1000);
  ids.vendor = p.data.party_id;
  ids.purchase = p.data.id;
  const it1 = await owner.get(`/api/items/${ids.item1}`);
  assert.equal(it1.data.stock, 14);
  assert.equal(it1.data.cost_price, 90);
  const coin = (await owner.get('/api/items?q=1947')).data[0];
  assert.equal(coin.stock, 3);
  assert.equal(coin.sale_price, 350);
  ids.item2 = coin.id;
  const vendor = await owner.get(`/api/parties/${ids.vendor}`);
  assert.equal(vendor.data.balance, -1000, 'we owe the vendor 1000');
  assert.equal(vendor.data.type, 'vendor');
});

test('sale: stock check, discount, tax, partial payment, khata balance, invoice PDF', async () => {
  const tooMuch = await owner.post('/api/txns', { type: 'sale', partyName: 'Mohan', lines: [{ itemId: ids.item2, qty: 50, rate: 350 }] });
  assert.equal(tooMuch.status, 400);
  assert.match(tooMuch.error.message, /Not enough stock/);
  const noParty = await owner.post('/api/txns', { type: 'sale', paid: 0, lines: [{ itemId: ids.item1, qty: 1, rate: 150 }] });
  assert.equal(noParty.status, 400);
  const s = await owner.post('/api/txns', {
    type: 'sale', partyName: 'Mohan', discountType: 'percent', discountValue: 10, taxPercent: 5, paid: 500,
    lines: [{ itemId: ids.item1, qty: 2, rate: 150 }, { itemId: ids.item2, qty: 1, rate: 400 }]
  });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.equal(s.data.number, 'INV-0001');
  assert.equal(s.data.subtotal, 700);
  assert.equal(s.data.discount, 70);
  assert.equal(s.data.tax, 31.5);
  assert.equal(s.data.total, 661.5);
  assert.equal(s.data.due, 161.5);
  ids.sale = s.data.id; ids.customer = s.data.party_id;
  assert.equal((await owner.get(`/api/items/${ids.item1}`)).data.stock, 12);
  let cust = await owner.get(`/api/parties/${ids.customer}`);
  assert.equal(cust.data.balance, 161.5);
  const pay = await owner.post(`/api/parties/${ids.customer}/payments`, { direction: 'in', amount: 61.5, mode: 'upi' });
  assert.equal(pay.data.balance, 100);
  cust = await owner.get(`/api/parties/${ids.customer}`);
  assert.equal(cust.data.ledger.length, 2);
  const pdf = await owner.get(`/api/txns/${ids.sale}/pdf`, { raw: true });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.type, 'application/pdf');
  assert.equal(pdf.buf.subarray(0, 5).toString(), '%PDF-');
  const vpdf = await owner.get(`/api/txns/${ids.purchase}/pdf`, { raw: true });
  assert.equal(vpdf.buf.subarray(0, 5).toString(), '%PDF-');
});

test('editing and deleting a bill keeps stock right', async () => {
  const e = await owner.put(`/api/txns/${ids.sale}`, { partyId: ids.customer, paid: 0, lines: [{ itemId: ids.item1, qty: 1, rate: 150 }] });
  assert.equal(e.ok, true, JSON.stringify(e));
  assert.equal(e.data.total, 150);
  assert.equal((await owner.get(`/api/items/${ids.item1}`)).data.stock, 13);
  assert.equal((await owner.get(`/api/items/${ids.item2}`)).data.stock, 3);
  const pay = await owner.post(`/api/txns/${ids.sale}/pay`, { amount: 50 });
  assert.equal(pay.data.paid, 50);
  const extra = await owner.post('/api/txns', { type: 'sale', partyId: ids.customer, lines: [{ itemId: ids.item2, qty: 1, rate: 400 }] });
  assert.equal(extra.data.number, 'INV-0002');
  assert.equal((await owner.del(`/api/txns/${extra.data.id}`)).ok, true);
  assert.equal((await owner.get(`/api/items/${ids.item2}`)).data.stock, 3);
});

test('expenses, dashboard and every report (json, pdf, csv)', async () => {
  assert.equal((await owner.post('/api/expenses', { category: 'Rent', amount: 20, note: 'shop' })).ok, true);
  const d = await owner.get('/api/dashboard');
  assert.equal(d.ok, true);
  assert.equal(d.data.items, 2);
  assert.equal(d.data.monthSales, 150);
  assert.equal(d.data.monthPurchases, 1500);
  assert.equal(d.data.receivable, 38.5);
  assert.equal(d.data.payable, 1000);
  assert.equal(d.data.chart.length, 6);
  const list = await owner.get('/api/reports');
  for (const r of list.data) {
    const j = await owner.get(`/api/reports/${r.key}`);
    assert.equal(j.ok, true, r.key + JSON.stringify(j));
    const p = await owner.get(`/api/reports/${r.key}?format=pdf`, { raw: true });
    assert.equal(p.buf.subarray(0, 5).toString(), '%PDF-', r.key);
    const c = await owner.get(`/api/reports/${r.key}?format=csv`, { raw: true });
    assert.match(c.type, /text\/csv/);
  }
  const profit = await owner.get('/api/reports/profit');
  assert.equal(profit.data.figures.netSales, 150);
  assert.equal(profit.data.figures.cogs, 90);
  assert.equal(profit.data.figures.net, 40);
});

test('reminders: due reminder creates a notification + email; repeating one rolls forward', async () => {
  const past = new Date(Date.now() - 60e3).toISOString();
  const r1 = await owner.post('/api/reminders', { title: 'Collect payment from Mohan', dueAt: past, partyId: ids.customer, amount: 100, repeat: 'monthly' });
  assert.equal(r1.ok, true, JSON.stringify(r1));
  const sched = require('../src/services/scheduler');
  const n = await sched.runReminders();
  assert.equal(n, 1);
  assert.equal(await sched.runReminders(), 0, 'not notified twice');
  const notes = await owner.get('/api/notifications');
  assert.equal(notes.data.unread, 1);
  assert.match(notes.data.list[0].title, /Collect payment/);
  assert.ok(srv.mailer.outbox.some((m) => /Reminder: Collect payment/.test(m.subject)));
  const done = await owner.post(`/api/reminders/${r1.data.id}/done`, {});
  assert.equal(done.data.done_at, null, 'repeating reminder stays open');
  assert.ok(new Date(done.data.due_at) > new Date());
  const once = await owner.post('/api/reminders', { title: 'Call vendor', dueAt: new Date(Date.now() + 3600e3).toISOString() });
  const d2 = await owner.post(`/api/reminders/${once.data.id}/done`, {});
  assert.ok(d2.data.done_at);
  assert.equal((await owner.get('/api/reminders?status=done')).data.length, 1);
  assert.equal((await owner.post('/api/notifications/read-all', {})).data.unread, 0);
});

test('PIN sign-in: set, wrong PIN, correct PIN, lock after 5 wrong', async () => {
  assert.equal((await owner.post('/api/auth/pin', { pin: '123456' })).status, 400, 'too easy');
  assert.equal((await owner.post('/api/auth/pin', { pin: '4826' })).status, 400, 'a 4-digit PIN is refused');
  assert.equal((await owner.post('/api/auth/pin', { pin: '482613' })).ok, true);
  await require('../src/db').q("UPDATE sessions SET created_at = now() - interval '1 hour'"); // not just signed in with the email code any more
  assert.equal((await owner.post('/api/auth/pin', { pin: '593172' })).status, 400, 'needs current PIN');
  // a PIN is never a sign-in on a new device (no trusted-device cookie): passkey, fingerprint or email code there
  const stranger = new Client2(srv.base);
  assert.equal((await stranger.post('/api/auth/pin/login', { email: 'owner@example.com', pin: '482613' })).status, 403, 'new device: PIN refused');
  // this browser signed in with the email code before: the PIN unlocks it again
  const c = new Client2(srv.base); c.td = owner.td;
  assert.ok(c.td, 'the email-code sign-in marked the device as trusted');
  const w = await c.post('/api/auth/pin/login', { email: 'owner@example.com', pin: '0000' });
  assert.equal(w.status, 400);
  const ok = await c.post('/api/auth/pin/login', { email: 'owner@example.com', pin: '482613' });
  assert.equal(ok.ok, true);
  assert.equal(ok.data.user.has_pin, true);
  for (let i = 0; i < 5; i++) await c.post('/api/auth/pin/login', { email: 'owner@example.com', pin: '9999' });
  const locked = await c.post('/api/auth/pin/login', { email: 'owner@example.com', pin: '482613' });
  assert.equal(locked.status, 429);
  await srv.db.q('UPDATE users SET pin_locked_until = NULL, pin_failed = 0');
  await srv.db.q('UPDATE sessions SET created_at = now()'); // signed in just now again (sensitive actions below need a fresh sign-in)
});

test('fingerprint (Android device key) and passkey options', async () => {
  const reg = await owner.post('/api/auth/device/register', { name: 'Test phone' });
  assert.equal(reg.ok, true);
  assert.match(reg.data.secret, /^[a-f0-9]{64}$/);
  const c = new Client2(srv.base);
  const bad = await c.post('/api/auth/device/login', { deviceId: reg.data.deviceId, secret: 'a'.repeat(64) });
  assert.equal(bad.status, 401);
  const ok = await c.post('/api/auth/device/login', { deviceId: reg.data.deviceId, secret: reg.data.secret });
  assert.equal(ok.ok, true);
  assert.equal(ok.data.devices.length, 1);
  const sessions = await owner.get('/api/auth/sessions');
  assert.ok(sessions.data.length >= 2); // adding the fingerprint signed out the other sessions
  assert.equal(sessions.data.filter((s) => s.current).length, 1);
  const opts = await owner.post('/api/auth/webauthn/register/options', {});
  assert.equal(opts.ok, true);
  assert.equal(opts.data.options.rp.id, 'localhost');
  assert.equal(opts.data.options.authenticatorSelection.userVerification, 'required');
  const lo = await c.post('/api/auth/webauthn/login/options', {});
  assert.ok(lo.data.options.challenge);
  const rm = await owner.del(`/api/auth/devices/${reg.data.deviceId}`);
  assert.equal(rm.data.devices.length, 0);
  assert.equal((await c.post('/api/auth/device/login', { deviceId: reg.data.deviceId, secret: reg.data.secret })).status, 401);
});

test('team: invite, roles enforced, invited user registers into the business', async () => {
  const inv = await owner.post('/api/team/invite', { email: 'staff@example.com', role: 'staff' });
  assert.equal(inv.data.invited, true);
  const staff = new Client2(srv.base);
  const me = await register(srv, staff, 'staff@example.com', 'Lakhan', '');
  assert.equal(me.business.name, 'Ram Traders');
  assert.equal(me.role, 'staff');
  assert.equal(me.user.is_admin, false);
  assert.equal((await staff.get('/api/items')).data.length, 2);
  assert.equal((await staff.post('/api/expenses', { amount: 5 })).ok, true);
  assert.equal((await staff.del(`/api/items/${ids.item1}`)).status, 403, 'staff cannot delete');
  assert.equal((await staff.put('/api/business', { name: 'Hack' })).status, 403);
  assert.equal((await staff.get('/api/admin/settings')).status, 403);
  assert.equal((await staff.get('/api/data/preview')).status, 403);
  const team = await owner.get('/api/team');
  assert.equal(team.data.members.length, 2);
  const staffId = team.data.members.find((m) => m.email === 'staff@example.com').id;
  await owner.put(`/api/team/${staffId}`, { role: 'viewer' });
  assert.equal((await staff.post('/api/expenses', { amount: 5 })).status, 403, 'viewer is read-only');
  // a stranger with their own business cannot see ours
  const other = new Client2(srv.base);
  const pend = await register(srv, other, 'other@example.com', 'Other', 'Other Shop');
  // a new partner gets no business until the site admin approves
  assert.equal(pend.business, null);
  assert.equal(pend.partner.status, 'pending');
  assert.equal(pend.partner.business_name, 'Other Shop');
  assert.notEqual((await other.get('/api/items')).status, 200);
  assert.equal((await other.post('/api/auth/businesses', { name: 'Sneaky', consent: true })).data.business, null, 'cannot skip the approval');
  assert.ok(srv.mailer.outbox.some((m) => m.to.includes('owner@example.com') && /partner request/i.test(m.subject)), 'admin is told');
  const reqs = await owner.get('/api/admin/partners?status=pending');
  assert.equal(reqs.data.length, 1);
  assert.equal(reqs.data[0].business_name, 'Sneaky', 'the pending request is updated, not duplicated');
  assert.equal((await staff.post(`/api/admin/partners/${reqs.data[0].id}/approve`, {})).status, 403, 'only the admin approves');
  const ap = await owner.post(`/api/admin/partners/${reqs.data[0].id}/approve`, { businessName: 'Other Shop' });
  assert.equal(ap.data.status, 'approved');
  assert.equal((await owner.post(`/api/admin/partners/${reqs.data[0].id}/approve`, {})).status, 400, 'twice is refused');
  const after = (await other.get('/api/auth/me')).data;
  assert.equal(after.business.name, 'Other Shop');
  assert.equal(after.role, 'owner');
  assert.equal(after.user.account_type, 'business');
  assert.equal((await other.get('/api/items')).data.length, 0);
  assert.equal((await other.get(`/api/items/${ids.item1}`)).status, 404);
  other.business = me.business.id;
  const forced = await other.get('/api/items');
  assert.equal(forced.data.length, 0, 'X-Business of a foreign business falls back to own business');
});

test('files: upload photo + thumb, sniffing, download, public catalogue link', async () => {
  const fd = new FormData();
  fd.append('ownerType', 'item'); fd.append('ownerId', String(ids.item1)); fd.append('kind', 'photo');
  fd.append('file', new Blob([PNG], { type: 'image/png' }), 'note.png');
  fd.append('thumb', new Blob([PNG], { type: 'image/png' }), 'thumb.png');
  const up = await owner.post('/api/files', fd);
  assert.equal(up.ok, true, JSON.stringify(up));
  assert.equal(up.data.has_thumb, true);
  ids.file = up.data.id;
  const fake = new FormData();
  fake.append('ownerType', 'item'); fake.append('ownerId', String(ids.item1));
  fake.append('file', new Blob([Buffer.from('<script>alert(1)</script>')], { type: 'image/png' }), 'x.png');
  assert.equal((await owner.post('/api/files', fake)).status, 400);
  const got = await owner.get(`/api/files/${ids.file}`, { raw: true });
  assert.equal(got.type, 'image/png');
  assert.equal((await owner.get('/api/items')).data.find((i) => i.id === ids.item1).thumb_id, ids.file);
  const link = await owner.post('/api/links', { itemIds: [ids.item1], showPrice: true });
  assert.equal(link.ok, true);
  const anon = new Client2(srv.base);
  const pub = await anon.get(`/api/public/${link.data.token}`);
  assert.equal(pub.ok, true);
  assert.equal(pub.data.items.length, 1);
  assert.equal(pub.data.items[0].price, 150);
  assert.equal(pub.data.items[0].cost_price, undefined, 'no cost price in public data');
  const img = await anon.get(`/api/public/${link.data.token}/photo/${ids.file}`, { raw: true });
  assert.equal(img.status, 200);
  assert.equal((await owner.del(`/api/links/${link.data.id}`)).ok, true);
  assert.equal((await anon.get(`/api/public/${link.data.token}`)).status, 404);
});

test('CSV import and export', async () => {
  const csv = 'Name,Code,Category,Unit,Cost Price,Sale Price,Stock,Min Stock\n"Silver coin, 1 oz",SC-1,Bullion,pcs,2500,2900,4,1\nBrass bowl,,Antiques,pcs,300,450,2,0\n';
  const r = await owner.post('/api/data/import/items', csv);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.created, 2);
  const again = await owner.post('/api/data/import/items', csv);
  assert.equal(again.data.skipped, 2);
  assert.equal(again.data.created, 0);
  const exp = await owner.get('/api/data/export/items.csv', { raw: true });
  assert.match(exp.buf.toString(), /Silver coin, 1 oz/);
});

test('backup, selective clear data and restore', async () => {
  const pre = await owner.get('/api/data/preview');
  assert.equal(pre.data.counts.sales, 1);
  const bk = await owner.post('/api/data/backups', {});
  assert.equal(bk.ok, true);
  const noConfirm = await owner.post('/api/data/clear', { parts: ['sales'], confirm: 'yes' });
  assert.equal(noConfirm.status, 400);
  const stockBefore = (await owner.get(`/api/items/${ids.item1}`)).data.stock;
  const c1 = await owner.post('/api/data/clear', { parts: ['sales'], confirm: 'DELETE' });
  assert.equal(c1.ok, true, JSON.stringify(c1));
  assert.equal(c1.data.removed.sales, 1);
  assert.ok(c1.data.backup);
  assert.equal((await owner.get(`/api/items/${ids.item1}`)).data.stock, stockBefore + 1, 'stock of cleared sales goes back');
  const next = await owner.post('/api/txns', { type: 'sale', lines: [{ itemId: ids.item1, qty: 1, rate: 150 }] });
  assert.equal(next.data.number, 'INV-0001', 'numbering restarts');
  const c2 = await owner.post('/api/data/clear', { parts: ['items'], confirm: 'DELETE', backupFirst: false });
  assert.deepEqual(Object.keys(c2.data.auto).sort(), ['files', 'links', 'purchases', 'sales']);
  const after = await owner.get('/api/data/preview');
  assert.equal(after.data.counts.items, 0);
  assert.equal(after.data.counts.purchases, 0);
  assert.equal(after.data.counts.files, 0);
  assert.equal(after.data.counts.parties, 2, 'parties stay');
  const backups = await owner.get('/api/data/backups');
  const manual = backups.data.find((b) => b.kind === 'manual');
  assert.equal((await owner.post(`/api/data/backups/${manual.id}/restore`, { confirm: 'no' })).status, 400);
  const res = await owner.post(`/api/data/backups/${manual.id}/restore`, { confirm: 'RESTORE' });
  assert.equal(res.ok, true, JSON.stringify(res));
  const items = await owner.get('/api/items');
  assert.equal(items.data.length, 4);
  assert.equal((await owner.get(`/api/files/${ids.file}`, { raw: true })).status, 200, 'photo restored from backup');
  const s = await owner.get(`/api/txns/${ids.purchase}`);
  assert.equal(s.data.lines.length, 2);
  const created = await owner.post('/api/items', { name: 'After restore' });
  assert.equal(created.ok, true, 'sequences continue after restore');
});

test('admin: branding, theme, SMTP (password never returned), registration switch, users', async () => {
  const b = await owner.put('/api/admin/branding', { appName: 'Sita Ram Hisab', tagline: 'Hisab kitab' });
  assert.equal(b.data.appName, 'Sita Ram Hisab');
  assert.equal((await owner.get('/api/settings/public')).data.branding.appName, 'Sita Ram Hisab');
  const t = await owner.put('/api/admin/theme', { preset: 'seetaram-maroon' });
  assert.equal(t.data.primary, '#7A1E3A');
  const sm = await owner.put('/api/admin/smtp', { host: 'smtp.gmail.com', port: 587, user: 'shop@gmail.com', pass: 'abcd efgh ijkl mnop', fromName: 'Shop' });
  assert.equal(sm.data.hasPassword, true);
  assert.equal(sm.data.passEnc, undefined);
  const all = await owner.get('/api/admin/settings');
  assert.equal(all.data.smtp.hasPassword, true);
  assert.equal(JSON.stringify(all).includes('abcd'), false);
  const row = await srv.db.one(`SELECT value FROM app_settings WHERE key = 'smtp'`);
  assert.match(row.value.passEnc, /^v1:/);
  const { decrypt } = require('../src/lib/security');
  assert.equal(decrypt(row.value.passEnc, srv.cfg.secretKey), 'abcdefghijklmnop');
  await owner.put('/api/admin/smtp', { host: '', user: '', clearPassword: true });
  const test2 = await owner.post('/api/admin/smtp/test', { to: 'owner@example.com' });
  assert.equal(test2.ok, true);
  await owner.put('/api/admin/auth', { registrationOpen: false, allowPin: true, allowBiometric: true });
  const closed = await new Client2(srv.base).post('/api/auth/otp/send', { email: 'late@example.com', purpose: 'register', name: 'Late' });
  assert.equal(closed.status, 403);
  await owner.put('/api/admin/auth', { registrationOpen: true });
  const users = await owner.get('/api/admin/users');
  assert.equal(users.data.length, 3);
  const sys = await owner.get('/api/admin/system');
  assert.equal(sys.ok, true);
  const other = users.data.find((u) => u.email === 'other@example.com');
  await owner.put(`/api/admin/users/${other.id}`, { status: 'disabled' });
  const oc = new Client2(srv.base);
  // asking for a code looks the same as for any account (no hint that it is disabled); signing in is refused
  assert.equal((await oc.post('/api/auth/otp/send', { email: 'other@example.com', purpose: 'login' })).status, 200);
  const dv = await oc.post('/api/auth/otp/verify', { email: 'other@example.com', purpose: 'login', code: lastCode(srv.mailer, 'other@example.com') });
  assert.equal(dv.status, 403); assert.match(dv.error.message, /cannot sign in/);
  assert.equal((await oc.get('/api/auth/me')).data.user, null, 'not signed in');
});

test('manifest, brand icons, logo upload and logout', async () => {
  const m = await owner.get('/manifest.webmanifest', { raw: true });
  const mj = JSON.parse(m.buf.toString());
  assert.equal(mj.name, 'Sita Ram Hisab');
  assert.equal((await owner.get('/brand/icon-192.png', { raw: true })).type, 'image/png');
  assert.equal((await owner.get('/brand/..%2F..%2Fpackage.json', { raw: true })).status, 404);
  assert.equal((await owner.get('/brand/package.json', { raw: true })).status, 404);
  const fd = new FormData();
  for (const n of ['logo.png', 'icon-512.png', 'icon-192.png']) fd.append(n, new Blob([PNG], { type: 'image/png' }), n);
  const up = await owner.post('/api/admin/branding/logo', fd);
  assert.equal(up.ok, true, JSON.stringify(up));
  assert.equal(up.data.customLogo, true);
  const icon = await owner.get('/brand/favicon-32.png', { raw: true });
  assert.equal(icon.buf.length, PNG.length, 'custom logo served');
  await owner.del('/api/admin/branding/logo');
  assert.ok((await owner.get('/brand/favicon-32.png', { raw: true })).buf.length > PNG.length);
  const lo = await owner.post('/api/auth/logout', {});
  assert.equal(lo.ok, true);
  assert.equal((await owner.get('/api/items')).status, 401);
});
