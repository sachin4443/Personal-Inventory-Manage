'use strict';
/* Phase 2 step 5: stock-take. The exit check from the plan: 50 labelled pieces in a place, 48 scanned plus one piece
   recorded elsewhere → the report lists 2 missing and 1 unexpected. Nothing changes until a line is resolved. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let vault; let shelf; const users = {};
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'take@example.com', 'Ravi', 'Take Coins');
  vault = (await owner.post('/api/items/places', { name: 'Vault A', kind: 'vault' })).data.id;
  shelf = (await owner.post('/api/items/places', { name: 'Shelf 2', kind: 'shelf' })).data.id;
  for (const role of ['scanner', 'sales']) {
    assert.equal((await owner.post('/api/team/invite', { email: `${role}@example.com`, role })).status, 200);
    users[role] = new Client2(srv.base);
    await register(srv, users[role], `${role}@example.com`, role, '');
  }
});
test.after(() => srv.stop());

const add = async (b) => (await owner.post('/api/items', { salePrice: 100, openingStock: 1, ...b })).data;
const tok = async (id) => (await srv.db.one('SELECT qr_token FROM items WHERE id = $1', [id])).qr_token;
const stockOf = async (id) => Number((await srv.db.one('SELECT stock FROM items WHERE id = $1', [id])).stock);

test('50 expected, 48 scanned + 1 from another place: 2 missing, 1 unexpected; a double scan counts once', async () => {
  const ids = [];
  for (let k = 0; k < 50; k++) ids.push((await add({ name: `Vault note ${k}`, placeId: vault })).id);
  const stray = await add({ name: 'Shelf note', placeId: shelf });
  const s = (await users.scanner.post('/api/items/stocktakes', { placeId: vault })).data;
  assert.equal(s.totals.expected, 50);
  assert.equal(s.place_path, 'Vault A');
  // a second open stock-take of the same place is refused
  assert.equal((await owner.post('/api/items/stocktakes', { placeId: vault })).status, 409);
  for (const id of ids.slice(0, 48)) {
    const r = await users.scanner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: `https://369numis.shop/q/${await tok(id)}` });
    assert.equal(r.data.result, 'ok', JSON.stringify(r.data));
  }
  const again = await users.scanner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: await tok(ids[0]) });
  assert.equal(again.data.result, 'again');
  // typed product ID works too
  const typed = await users.scanner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: stray.code.toLowerCase() });
  assert.equal(typed.data.result, 'unexpected');
  assert.match(typed.data.message, /recorded in Shelf 2/);
  const unknown = await users.scanner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: 'https://369numis.shop/q/ZZZZZZZZZZZZ' });
  assert.equal(unknown.data.result, 'unknown');
  assert.deepEqual(unknown.data.totals, { expected: 50, found: 48, extra: 2, scans: 51 });
  // a resent scan from the phone (same clientKey) is kept once
  const k1 = await users.scanner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: await tok(ids[1]), clientKey: 'phone-1' });
  const k2 = await users.scanner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: await tok(ids[1]), clientKey: 'phone-1' });
  assert.equal(k2.data.repeated, true);
  assert.equal(k2.data.totals.scans, k1.data.totals.scans);
  // finish: the report
  const fin = await users.scanner.post(`/api/items/stocktakes/${s.id}/finish`, {});
  assert.equal(fin.data.status, 'finished');
  const rep = (await owner.get(`/api/items/stocktakes/${s.id}`)).data;
  const kinds = rep.lines.map((l) => l.kind).sort();
  assert.deepEqual(kinds, ['missing', 'missing', 'unexpected', 'unknown']);
  assert.deepEqual(rep.lines.filter((l) => l.kind === 'missing').map((l) => Number(l.item_id)).sort(), ids.slice(48).sort());
  // nothing changed yet
  for (const id of ids.slice(48)) assert.equal(await stockOf(id), 1);
  assert.equal(Number((await srv.db.one('SELECT place_id FROM items WHERE id = $1', [stray.id])).place_id), shelf);
  // scanning after Finish is refused
  assert.equal((await users.scanner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: stray.code })).status, 400);

  // only owner or manager resolves
  const miss = rep.lines.find((l) => l.kind === 'missing');
  assert.equal((await users.scanner.post(`/api/items/stocktakes/${s.id}/lines/${miss.id}`, { action: 'missing' })).status, 403);
  assert.equal((await users.sales.get(`/api/items/stocktakes/${s.id}`)).status, 403);
  // mark missing → stock 0, adjustment names the stock-take
  assert.equal((await owner.post(`/api/items/stocktakes/${s.id}/lines/${miss.id}`, { action: 'missing' })).status, 200);
  assert.equal(await stockOf(Number(miss.item_id)), 0);
  const adj = await srv.db.one('SELECT reason FROM stock_adjustments WHERE item_id = $1 ORDER BY id DESC LIMIT 1', [miss.item_id]);
  assert.match(adj.reason, /^Stock-take #1 \(Vault A\): missing/);
  assert.equal((await owner.post(`/api/items/stocktakes/${s.id}/lines/${miss.id}`, { action: 'missing' })).status, 409, 'resolved once');
  // look into it: needs a note, changes nothing
  const miss2 = rep.lines.filter((l) => l.kind === 'missing')[1];
  assert.equal((await owner.post(`/api/items/stocktakes/${s.id}/lines/${miss2.id}`, { action: 'note' })).status, 400);
  assert.equal((await owner.post(`/api/items/stocktakes/${s.id}/lines/${miss2.id}`, { action: 'note', note: 'Maybe with the framer' })).status, 200);
  assert.equal(await stockOf(Number(miss2.item_id)), 1);
  // move here → place changes, history says stock-take
  const un = rep.lines.find((l) => l.kind === 'unexpected');
  assert.equal((await owner.post(`/api/items/stocktakes/${s.id}/lines/${un.id}`, { action: 'moved' })).status, 200);
  assert.equal(Number((await srv.db.one('SELECT place_id FROM items WHERE id = $1', [stray.id])).place_id), vault);
  const ver = await srv.db.one('SELECT source FROM item_versions WHERE item_id = $1 ORDER BY version DESC LIMIT 1', [stray.id]);
  assert.equal(ver.source, 'stocktake');
  // wrong action for a kind is refused
  const unk = rep.lines.find((l) => l.kind === 'unknown');
  assert.equal((await owner.post(`/api/items/stocktakes/${s.id}/lines/${unk.id}`, { action: 'moved' })).status, 400);
  const last = await owner.post(`/api/items/stocktakes/${s.id}/lines/${unk.id}`, { action: 'note', note: 'Label from the old shop' });
  assert.equal(last.data.status, 'closed');
  assert.equal((await owner.get('/api/items/stocktakes')).data[0].status, 'closed');
});

test('sold but here, and quantity items counted', async () => {
  const sold = await add({ name: 'Sold note', placeId: shelf });
  await owner.post(`/api/items/${sold.id}/adjust`, { qty: -1, reason: 'Sold at fair' });
  const q = await add({ name: 'Common coin', placeId: shelf, quantityItem: true, openingStock: 20 });
  const q2 = await add({ name: 'Other coin', placeId: shelf, quantityItem: true, openingStock: 5 });
  const s = (await owner.post('/api/items/stocktakes', { placeId: shelf })).data;
  const r1 = await owner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: sold.code });
  assert.equal(r1.data.result, 'sold');
  const r2 = await owner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: q.code });
  assert.equal(r2.data.needsCount, true);
  await owner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: q.code, counted: 18 });
  await owner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: q2.code, counted: 5 });
  await owner.post(`/api/items/stocktakes/${s.id}/finish`, {});
  const rep = (await owner.get(`/api/items/stocktakes/${s.id}`)).data;
  const byKind = Object.fromEntries(rep.lines.map((l) => [l.kind + ':' + l.item_id, l]));
  const cnt = byKind[`count:${q.id}`];
  assert.equal(Number(cnt.expected), 20); assert.equal(Number(cnt.found), 18);
  assert.equal(byKind[`count:${q2.id}`], undefined, 'a right count is not a mismatch');
  assert.ok(byKind[`sold:${sold.id}`]);
  await owner.post(`/api/items/stocktakes/${s.id}/lines/${cnt.id}`, { action: 'corrected' });
  assert.equal(await stockOf(q.id), 18);
  await owner.post(`/api/items/stocktakes/${s.id}/lines/${byKind[`sold:${sold.id}`].id}`, { action: 'found' });
  assert.equal(await stockOf(sold.id), 1);
  // the items missing from this shelf (the stray moved away earlier is not expected here)
  const left = rep.lines.filter((l) => !['count', 'sold'].includes(l.kind));
  for (const l of left) await owner.post(`/api/items/stocktakes/${s.id}/lines/${l.id}`, { action: 'note', note: 'checked' });
  assert.equal((await owner.get(`/api/items/stocktakes/${s.id}`)).data.status, 'closed');
});

test('a stock-take with no mismatches closes at Finish; cancel; backups keep stock-takes', async () => {
  const p = (await owner.post('/api/items/places', { name: 'Box 9', kind: 'box' })).data.id;
  const a = await add({ name: 'Box note', placeId: p });
  const s = (await owner.post('/api/items/stocktakes', { placeId: p })).data;
  await owner.post(`/api/items/stocktakes/${s.id}/scan`, { raw: a.code });
  assert.equal((await owner.post(`/api/items/stocktakes/${s.id}/finish`, {})).data.status, 'closed');
  const c = (await owner.post('/api/items/stocktakes', { placeId: p })).data;
  assert.equal((await owner.post(`/api/items/stocktakes/${c.id}/cancel`, {})).data.status, 'cancelled');
  const all = (await owner.post('/api/items/stocktakes', {})).data;
  assert.ok(all.totals.expected >= 50, 'everything');
  await owner.post(`/api/items/stocktakes/${all.id}/cancel`, {});
  const bk = await owner.post('/api/data/backups', {});
  assert.equal(bk.status, 200, JSON.stringify(bk.error));
  const before = (await srv.db.one(`SELECT (SELECT count(*) FROM stocktakes)::int AS s, (SELECT count(*) FROM stocktake_scans)::int AS sc, (SELECT count(*) FROM stocktake_lines)::int AS l, (SELECT count(*) FROM stocktake_expected)::int AS e`));
  const t = await owner.post('/api/data/backups/test', {});
  assert.equal(t.status, 200, JSON.stringify(t.error));
  assert.equal(t.data.ok, true, JSON.stringify(t.data).slice(0, 400));
  const r = await owner.post(`/api/data/backups/${bk.data.id}/restore`, { confirm: 'RESTORE' });
  assert.equal(r.status, 200, JSON.stringify(r.error));
  const after = (await srv.db.one(`SELECT (SELECT count(*) FROM stocktakes)::int AS s, (SELECT count(*) FROM stocktake_scans)::int AS sc, (SELECT count(*) FROM stocktake_lines)::int AS l, (SELECT count(*) FROM stocktake_expected)::int AS e`));
  assert.deepEqual(after, before);
});
