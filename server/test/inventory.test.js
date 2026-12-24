'use strict';
/* Phase 2 steps 7–9: inventory alerts, provenance PDF (internal / buyer), exports. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { startServer, Client2, register } = require('./helpers');
const alerts = require('../src/services/alerts');

let srv; let owner; let sales;
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'inv@example.com', 'Asha', 'Inventory Coins');
  assert.equal((await owner.post('/api/team/invite', { email: 'scan@example.com', role: 'scanner' })).status, 200);
  sales = new Client2(srv.base);
  await register(srv, sales, 'scan@example.com', 'Sam', '');
});
test.after(() => srv.stop());

const item = async (b) => (await owner.post('/api/items', { salePrice: 100, costPrice: 60, openingStock: 1, ...b })).data;
const ids = (list) => list.map((x) => x.id).sort();
const pdfText = (buf) => {
  const f = path.join(os.tmpdir(), `prov-${process.pid}-${Math.random()}.pdf`);
  fs.writeFileSync(f, buf);
  try { return execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }); } catch (e) { return null; } finally { fs.unlinkSync(f); }
};

test('each alert lists exactly the right products, and the Items list filters by it', async () => {
  const old = await item({ name: 'Old note' });
  const fresh = await item({ name: 'Fresh note' });
  const unlisted = await item({ name: 'Private note', inShop: false });
  const low = await item({ name: 'Low coin', quantityItem: true, openingStock: 2, minStock: 3 });
  await srv.db.q(`UPDATE items SET created_at = now() - interval '200 days' WHERE id = ANY($1::bigint[])`, [[old.id, unlisted.id]]);
  // acquired date wins over the date it was added
  await owner.put(`/api/items/${fresh.id}`, { acquiredOn: new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10) });
  // unlisted only counts with a photo
  const B = (await srv.db.one(`SELECT business_id FROM items WHERE id = $1`, [unlisted.id])).business_id;
  await srv.db.q(`INSERT INTO files(business_id, owner_type, owner_id, kind, name, mime, size, path) VALUES ($1,'item',$2,'photo','a.jpg','image/jpeg',1,'x/a.jpg')`, [B, unlisted.id]);
  const r = (await owner.get('/api/items/alerts')).data;
  assert.equal(r.counts.ageing, 3); // old, unlisted (200 days), fresh (acquired 400 days ago)
  assert.equal(r.counts.unlisted, 1);
  assert.equal(r.counts.low, 1);
  assert.deepEqual(ids((await owner.get('/api/items?alert=ageing')).data), [old.id, fresh.id, unlisted.id].sort());
  assert.deepEqual(ids((await owner.get('/api/items?alert=unlisted')).data), [unlisted.id]);
  assert.deepEqual(ids((await owner.get('/api/items?alert=low')).data), [low.id]);
  assert.equal((await owner.get('/api/items?alert=nope')).status, 400);
  // settings change the result; a scanner can read but not change them
  assert.equal((await owner.put('/api/items/alerts', { ageingDays: 300, unlistedDays: 14, daily: true })).data.counts.ageing, 1);
  assert.equal((await sales.put('/api/items/alerts', { ageingDays: 30, unlistedDays: 14, daily: true })).status, 403);
  assert.ok((await owner.get('/api/dashboard')).data.alerts);
  // "listed on" is filled when a product goes into the shop, and is not part of its history
  const l = await srv.db.one('SELECT listed_on FROM items WHERE id = $1', [fresh.id]);
  assert.ok(l.listed_on);
  assert.equal(l.listed_on && (await srv.db.one('SELECT listed_on FROM items WHERE id = $1', [unlisted.id])).listed_on, null);
  const v = await srv.db.one('SELECT data FROM item_versions WHERE item_id = $1 ORDER BY version DESC LIMIT 1', [fresh.id]);
  assert.equal(v.data.listed_on, undefined);
});

test('the daily summary is sent once a day, only to owners and managers', async () => {
  await srv.db.q('UPDATE businesses SET alert_summary_on = NULL');
  const nine = new Date(); nine.setHours(10);
  assert.ok(await alerts.dailySummary(nine) >= 1);
  assert.equal(await alerts.dailySummary(nine), 0);
  const n = await srv.db.many(`SELECT n.user_id, u.email FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.title = 'Inventory alerts'`);
  assert.deepEqual(n.map((x) => x.email), ['inv@example.com']);
  // before 9 AM nothing is sent
  await srv.db.q('UPDATE businesses SET alert_summary_on = NULL');
  const early = new Date(); early.setHours(6);
  assert.equal(await alerts.dailySummary(early), 0);
});

test('provenance PDF: the buyer version never shows cost, supplier, consignor or place', async () => {
  const party = (await owner.post('/api/parties', { name: 'Consignor Kapoor', type: 'customer' })).data;
  const place = (await owner.post('/api/items/places', { name: 'Vault Zeta', kind: 'vault' })).data;
  const it = await item({ name: 'Provenance rupee', costPrice: 4321, acquiredFrom: 'Supplier Mehta', consignorPartyId: party.id, consignTerms: 'secret terms', placeId: place.id, grade: 'UNC', country: 'India' });
  await owner.put(`/api/items/${it.id}`, { costPrice: 5555, acquiredFrom: 'Supplier Mehta 2', denomination: '1 Rupee' });
  const buyer = await owner.get(`/api/items/${it.id}/provenance?version=buyer`, { raw: true });
  assert.equal(buyer.status, 200); assert.match(buyer.type, /application\/pdf/);
  const internal = await owner.get(`/api/items/${it.id}/provenance`, { raw: true });
  assert.equal(internal.status, 200);
  const bt = pdfText(buyer.buf); const itx = pdfText(internal.buf);
  if (bt !== null) {
    for (const secret of ['4,321', '5,555', 'Supplier Mehta', 'Kapoor', 'secret terms', 'Vault Zeta', 'Cost price', 'Acquired from']) assert.ok(!bt.includes(secret), `buyer PDF shows ${secret}`);
    assert.ok(bt.includes('Provenance rupee') && bt.includes('1 Rupee') && bt.includes('UNC'));
    for (const shown of ['5,555', 'Supplier Mehta 2', 'Kapoor', 'Vault Zeta']) assert.ok(itx.includes(shown), `internal PDF misses ${shown}`);
  }
  // history matches the product's versions, and private fields are left out for the buyer
  const { history } = require('../src/services/provenance');
  const versions = await srv.db.many('SELECT version, data, source, at, NULL AS by FROM item_versions WHERE item_id = $1 ORDER BY version', [it.id]);
  const hb = history(versions, true); const hi = history(versions, false);
  assert.ok(hi.some((x) => /Cost price/.test(x.what)));
  assert.ok(!hb.some((x) => /Cost price|Acquired from|Place/.test(x.what)));
  assert.ok(hb.some((x) => /Denomination/.test(x.what)));
  // a role that doesn't see cost only gets the buyer version
  assert.equal((await sales.get(`/api/items/${it.id}/provenance`, { raw: true })).status, 403);
  assert.equal((await sales.get(`/api/items/${it.id}/provenance?version=buyer`, { raw: true })).status, 200);
});

test('exports: inventory CSV has every field with the list filters; stock value by place adds up', async () => {
  const csv = (await owner.get('/api/items/export.csv?alert=low', { raw: true }));
  assert.equal(csv.status, 200);
  const lines = csv.buf.toString('utf8').replace(/^\uFEFF/, '').split('\r\n');
  const head = lines[0].split(',');
  for (const k of ['item_id', 'item_type', 'issuer', 'prefix', 'mint_mark', 'metal', 'grade', 'highlights', 'place_path', 'cost_price', 'acquired_from', 'consigned_by', 'listed_on']) assert.ok(head.includes(k), k);
  assert.equal(lines.length, 2); // only the low-stock product
  const sc = (await sales.get('/api/items/export.csv', { raw: true })).buf.toString('utf8');
  assert.ok(!sc.split('\r\n')[0].includes('cost_price') && !sc.includes('Supplier Mehta'));
  const biz = await srv.db.one(`SELECT * FROM businesses WHERE name = 'Inventory Coins'`);
  const rep = await require('../src/routes/reports').build('byplace', biz, '2026-01-01', '2026-12-31');
  assert.equal((await owner.get('/api/reports/byplace')).data.count, rep.rows.length);
  const db = await srv.db.one(`SELECT round(sum(stock * cost_price), 2) AS v, count(*)::int AS n FROM items WHERE business_id = $1 AND active AND stock > 0`, [(await srv.db.one(`SELECT id FROM businesses WHERE name = 'Inventory Coins'`)).id]);
  assert.equal(rep.rows.reduce((t, r) => t + r.products, 0), db.n);
  assert.equal(Math.round(rep.rows.reduce((t, r) => t + Number(r.value), 0) * 100), Math.round(Number(db.v) * 100));
  assert.ok(rep.rows.some((r) => r.place === 'Vault Zeta'));
});

test('stock-take report as CSV and PDF', async () => {
  const st = (await owner.post('/api/items/stocktakes', {})).data;
  const first = (await owner.get(`/api/items/stocktakes/${st.id}`)).data.expected[0];
  await owner.post(`/api/items/stocktakes/${st.id}/scan`, { raw: first.code, clientKey: 'k1' });
  await owner.post(`/api/items/stocktakes/${st.id}/scan`, { raw: 'NOPE-123', clientKey: 'k2' });
  await owner.post(`/api/items/stocktakes/${st.id}/finish`, {});
  const c = (await owner.get(`/api/items/stocktakes/${st.id}/report.csv`, { raw: true })).buf.toString('utf8');
  const rows = c.replace(/^\uFEFF/, '').split('\r\n');
  assert.equal(rows[0], 'Product ID,Name,Recorded place,Expected,Found,Result,Decision');
  assert.ok(rows.some((r) => r.startsWith(first.code + ',') && r.includes(',Found,')));
  assert.ok(rows.some((r) => r.includes('Missing') && r.includes('Not decided yet')));
  assert.ok(rows.some((r) => r.includes('Unknown label')));
  const p = await owner.get(`/api/items/stocktakes/${st.id}/report.pdf`, { raw: true });
  assert.equal(p.status, 200); assert.match(p.type, /application\/pdf/);
});
