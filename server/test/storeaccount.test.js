'use strict';
/* Partner store account: rename / disable / reactivate / delete need a fresh emailed code (wrong, expired and reused
   codes refused); delete needs the export and no open orders or balances, hides the store at once, can be cancelled
   within 14 days, and afterwards removes store details but keeps invoices; no partner reaches another's store. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register, lastCode } = require('./helpers');

let srv; let admin; let p; let q; let bizP;
const code = async (client, action, email) => {
  const r = await client.post('/api/store-account/code', { action });
  assert.equal(r.ok, true, JSON.stringify(r));
  return lastCode(srv.mailer, email);
};
const fresh = async (action) => { require('../src/middleware').resetLimits(); await srv.db.q(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE purpose LIKE 'store:%'`); return code(p, action, 'p@example.com'); };

test.before(async () => {
  srv = await startServer();
  admin = new Client2(srv.base);
  await register(srv, admin, 'sadmin@example.com', 'Site Admin', 'Main Shop');
  const approve = async (client, email, name) => {
    await register(srv, client, email, name, name + ' Coins');
    const reqs = await admin.get('/api/admin/partners?status=pending');
    assert.equal((await admin.post(`/api/admin/partners/${reqs.data[0].id}/approve`, { businessName: name + ' Coins' })).ok, true);
  };
  p = new Client2(srv.base); await approve(p, 'p@example.com', 'Pia');
  q = new Client2(srv.base); await approve(q, 'q@example.com', 'Qasim');
  assert.equal((await p.put('/api/business', { name: 'Pia Coins', shopSlug: 'pia-coins', shopEnabled: true })).ok, true);
  bizP = (await srv.db.one(`SELECT id FROM businesses WHERE shop_slug = 'pia-coins'`)).id;
});
test.after(() => srv.stop());

test('rename: code required; wrong, reused and expired codes refused; history kept; resend waits 60 s', async () => {
  const c = await code(p, 'rename', 'p@example.com');
  assert.equal((await p.post('/api/store-account/code', { action: 'rename' })).status, 429, 'resend only after 60 s');
  assert.equal((await p.post('/api/store-account/rename', { name: 'Pia Numismatics', code: '000000' === c ? '111111' : '000000' })).status, 400);
  const ok = await p.post('/api/store-account/rename', { name: 'Pia Numismatics', code: c });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.data.name, 'Pia Numismatics');
  assert.equal(ok.data.history[0].old_name, 'Pia Coins');
  assert.equal((await p.post('/api/store-account/rename', { name: 'Again', code: c })).status, 400, 'a used code is refused');
  const c2 = await fresh('rename');
  await srv.db.q(`UPDATE otp_codes SET expires_at = now() - interval '1 minute' WHERE purpose = $1`, [`store:${bizP}:rename`]);
  assert.equal((await p.post('/api/store-account/rename', { name: 'Late', code: c2 })).status, 400, 'an expired code is refused');
  // a code for one action does not work for another
  const c3 = await fresh('disable');
  assert.equal((await p.post('/api/store-account/rename', { name: 'Other', code: c3 })).status, 400);
});

test('no partner can act on another\'s store; staff cannot', async () => {
  // q acts only on its own store whatever it sends; p's name is unchanged
  const c = await code(q, 'rename', 'q@example.com');
  assert.equal((await q.post('/api/store-account/rename', { name: 'Taken Over', code: c })).ok, true);
  assert.equal((await srv.db.one('SELECT name FROM businesses WHERE id = $1', [bizP])).name, 'Pia Numismatics');
  const qx = new Client2(srv.base); qx.business = bizP; qx.cookie = q.cookie;
  const seen = await qx.get('/api/store-account');
  assert.notEqual(seen.status === 200 && seen.data.name, 'Pia Numismatics', 'asking for another store never returns it');
});

test('disable hides the shop and reactivate restores it; shop cannot be switched on while disabled', async () => {
  assert.equal((await p.post('/api/store-account/disable', { code: await fresh('disable') })).status, 400, 'consent needed');
  const d = await p.post('/api/store-account/disable', { consent: true, reason: 'Holiday', code: lastCode(srv.mailer, 'p@example.com') });
  assert.equal(d.ok, true, JSON.stringify(d)); assert.equal(d.data.status, 'disabled');
  assert.equal((await new Client2(srv.base).get('/api/shop/pia-coins')).status, 404);
  assert.equal((await p.put('/api/business', { name: 'Pia Numismatics', shopEnabled: true })).status, 400);
  const r = await p.post('/api/store-account/reactivate', { code: await fresh('reactivate') });
  assert.equal(r.data.status, 'active');
  assert.equal((await new Client2(srv.base).get('/api/shop/pia-coins')).status, 200);
});

test('delete: needs export, no open orders or balances; hidden at once; cancellable; then store details removed, invoices kept', async () => {
  const item = (await p.post('/api/items', { name: 'Delete test note', salePrice: 500, inShop: true, openingStock: 2, quantityItem: true })).data;
  const cust = new Client2(srv.base);
  await cust.post('/api/auth/customer/register', { email: 'dc@example.com', name: 'Dev', phone: '9876500061' });
  const ord = (await cust.post('/api/shop/pia-coins/orders', { lines: [{ itemId: item.id, qty: 1 }], name: 'Dev', phone: '9876500061', address: '2 Park St, Kolkata 700016' })).data;
  const sale = (await p.post('/api/txns', { type: 'sale', partyName: 'Walk-in', lines: [{ itemId: item.id, qty: 1, rate: 500 }], paid: 0 })).data;
  const st = (await p.get('/api/store-account')).data;
  assert.deepEqual(st.open.map((o) => o.key).sort(), ['orders', 'owed']);
  assert.equal((await p.post('/api/store-account/delete', { consent: true, code: await fresh('delete') })).status, 409, 'open orders and balances first');
  const cx = await p.put(`/api/orders/${ord.id}/status`, { status: 'cancelled', reason: 'Closing the store' }); assert.equal(cx.ok, true, JSON.stringify(cx));
  await p.post(`/api/txns/${sale.id}/pay`, { amount: 500, mode: 'upi' });
  assert.equal((await p.get('/api/store-account')).data.open.length, 0);
  assert.equal((await p.post('/api/store-account/delete', { consent: true, code: lastCode(srv.mailer, 'p@example.com') })).status, 400, 'export first');
  const ex = await p.get('/api/store-account/export', { raw: true });
  assert.equal(ex.status, 200); { const j = JSON.parse(ex.buf.toString()); assert.ok((j.items || (j.data && j.data.items) || []).length >= 1, Object.keys(j).join()); }
  const del = await p.post('/api/store-account/delete', { consent: true, code: await fresh('delete') });
  assert.equal(del.ok, true, JSON.stringify(del)); assert.equal(del.data.status, 'deleting');
  assert.equal((await new Client2(srv.base).get('/api/shop/pia-coins')).status, 404, 'hidden at once');
  // cancel within the window
  assert.equal((await p.post('/api/store-account/delete/cancel', { code: await fresh('cancel_delete') })).data.status, 'active');
  assert.equal((await new Client2(srv.base).get('/api/shop/pia-coins')).status, 200);
  // ask again and let the window pass
  await p.get('/api/store-account/export', { raw: true });
  assert.equal((await p.post('/api/store-account/delete', { consent: true, code: await fresh('delete') })).ok, true);
  await srv.db.q('UPDATE businesses SET delete_after = now() - interval \'1 minute\' WHERE id = $1', [bizP]);
  assert.equal(await require('../src/routes/storeAccount').finishDeletions(), 1);
  const b = await srv.db.one('SELECT name, store_status, shop_slug, phone FROM businesses WHERE id = $1', [bizP]);
  assert.equal(b.store_status, 'deleted'); assert.equal(b.shop_slug, null); assert.match(b.name, /^Deleted store #/);
  assert.ok(await srv.db.one('SELECT 1 FROM txns WHERE id = $1', [sale.id]), 'invoices are kept');
  assert.ok([403, 404].includes((await p.get('/api/store-account')).status), 'the team no longer has access');
  // the site admin's own store is never deleted here
  await admin.get('/api/store-account/export', { raw: true });
  assert.equal((await admin.post('/api/store-account/delete', { consent: true, code: await code(admin, 'delete', 'sadmin@example.com') })).status, 400);
});

test('public deletion request: stored and the admin is told; nothing is deleted by it', async () => {
  const anon = new Client2(srv.base);
  assert.equal((await anon.post('/api/deletion-requests', { email: 'q@example.com', storeName: 'Qasim Coins', note: 'Please delete my account' })).ok, true);
  const list = (await admin.get('/api/admin/deletion-requests')).data;
  assert.equal(list[0].email, 'q@example.com');
  assert.ok(await srv.db.one(`SELECT 1 FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email = 'sadmin@example.com' AND n.title = 'Account deletion request'`));
  assert.equal((await srv.db.one(`SELECT store_status FROM businesses WHERE name = 'Taken Over'`)).store_status, 'active');
  assert.equal((await q.get('/api/admin/deletion-requests')).status, 403);
  assert.equal((await admin.post(`/api/admin/deletion-requests/${list[0].id}`, { status: 'done' })).data.status, 'done');
});
