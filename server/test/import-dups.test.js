'use strict';
/* Phase 1 step 7: import shows the column mapping, bad rows and possible duplicates (in stock or in the same file);
   nothing is saved by the check; duplicates are skipped unless chosen; new catalog columns; optional AI check after. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner;
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'imp@example.com', 'Ravi', 'Import Shop');
  const cat = (await owner.post('/api/categories', { name: 'Banknote' })).data.id;
  await owner.post('/api/items', { name: 'Old 10', categoryId: cat, country: 'India', denomination: '10 Rupees', yearSeries: '1986', prefix: '78A', serialNo: '000786', salePrice: 100, openingStock: 1 });
});
test.after(() => srv.stop());

const CSV = [
  'name,category,country,denomination,year_series,prefix,serial_no,metal,mint_mark,printer,weight_g,colour,qty,selling_price',
  'A,Banknote,India,10 Rupees,1986,78A,000 786,,,Nasik,,red,1,100', // same as the one in stock (serial spacing ignored)
  'B,Banknote,India,10 Rupees,1986,78A,000787,,,,,,1,100',
  'C,Banknote,India,10 Rupees,1986,78A,000787,,,,,,1,100', // same as row 3 of this file
  'D,Coin,India,1 Rupee,1947,,,Silver,B,,11.66,,1,500',
  'E,Coin,India,1 Rupee,1947,,,Silver,B,,11.66,,1,500', // same coin type as row 5
  'F,Coin,India,1 Rupee,1947,,,Silver,C,,,,1,500', // other mint: not a duplicate
  'G,Coin,India,,,,,,,,,,abc,10' // bad qty
].join('\n');
const send = (q) => owner.post('/api/data/import/items' + q, CSV);

test('the check shows mapping, duplicates and bad rows, and saves nothing', async () => {
  const before = (await srv.db.one('SELECT count(*)::int AS n FROM items')).n;
  const r = await send('?dryRun=1');
  assert.equal(r.status, 200, JSON.stringify(r.error));
  const d = r.data;
  assert.equal(d.dryRun, true);
  assert.equal((await srv.db.one('SELECT count(*)::int AS n FROM items')).n, before, 'nothing saved');
  assert.deepEqual(d.unused, ['colour']);
  assert.equal(d.mapping.find((m) => m.column === 'printer').field, 'printer');
  assert.equal(d.mapping.find((m) => m.column === 'weight_g').field, 'weightG');
  const rows = d.duplicates.map((x) => x.row);
  assert.deepEqual(rows, [2, 4, 6]);
  assert.match(d.duplicates[0].with, /already in stock/);
  assert.match(d.duplicates[1].with, /row 3 of this file/);
  assert.equal(d.created, 3, 'B, D, F');
  assert.equal(d.errors.length, 1); assert.equal(d.errors[0].row, 8); assert.match(d.errors[0].message, /qty/);
  assert.equal(d.createdIds, undefined);
});

test('import skips duplicates by default; new columns are saved; choosing "import them too" adds them', async () => {
  const r = (await send('')).data;
  assert.equal(r.created, 3); assert.equal(r.duplicates.length, 3);
  const d = await srv.db.one(`SELECT metal, mint_mark, weight_g, item_type FROM items WHERE name = 'D'`);
  assert.deepEqual([d.metal, d.mint_mark, Number(d.weight_g), d.item_type], ['Silver', 'B', 11.66, 'coin']);
  assert.equal((await srv.db.one(`SELECT printer FROM items WHERE name = 'B'`)).printer, '');
  const again = (await send('?dup=import')).data;
  assert.ok(again.created >= 3);
  assert.ok(await srv.db.one(`SELECT 1 FROM items WHERE name = 'A'`), 'duplicate imported when chosen');
});

test('AI check after import starts a scan of the new products that have photos', async () => {
  await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'i'.repeat(33), geminiModel: 'gemini-2.5-flash', order: ['gemini', 'claude', 'openai'] });
  const csv = 'name,country,denomination,year_series\nZ1,Nepal,5 Rupees,1990\n';
  const r = (await owner.post('/api/data/import/items?aiCheck=1', csv)).data;
  assert.equal(r.created, 1);
  assert.match(r.aiScanError || '', /photo/, 'no photos yet: told, not an error of the import');
});
