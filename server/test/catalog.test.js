'use strict';
/* Shop search, collections, data check, delivery totals and the list of app pages (no database needed). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cat = require('../src/lib/catalog');
const { isAppPath } = require('../src/lib/routes');

const it = (id, name, o = {}) => ({ id, shop: 's', name, category: o.category || 'Banknotes', subcategory: '', country: o.country ?? 'India', year_series: o.year ?? '', denomination: o.denomination || '', governor: o.governor || '', grade: o.grade ?? 'UNC', serial_no: o.serial || '', code: 'C' + id, fancy_type: o.fancy || '', region: o.region || '' });
const ITEMS = [
  it(1, '1943 India One Anna', { category: 'Coins', year: '1943', denomination: '1 Anna', grade: 'XF' }),
  it(2, 'Two Annas George VI', { category: 'Coins', year: '1943', denomination: '2 Annas', grade: 'VF' }),
  it(3, '10 Rupees Gandhi Centenary', { year: '1969', denomination: '10 Rupees', governor: 'L.K. Jha', serial: '76A 123456' }),
  it(4, '500 Rupees Mahatma Gandhi New Series', { year: '2017', denomination: '500 Rupees', governor: 'Urjit Patel' }),
  it(5, 'USA 1 Dollar', { country: 'USA', year: '1957', denomination: '1 Dollar', grade: 'AU' }),
  it(6, '10 Rupees 786786 fancy note', { year: '1985', denomination: '10 Rupees', serial: '2AB 786786', fancy: '786' }),
  it(7, 'Proof set 1975', { category: 'Proof sets', year: '1975', grade: 'Proof' })
];
const ids = (q) => cat.search(ITEMS, q).map((x) => x.id);

test('search: all words in any order, case and punctuation ignored', () => {
  assert.deepEqual(ids('1943 anna').slice(0, 1), [1], '"1943 anna" finds "1943 India One Anna" first');
  assert.ok(ids('1943 anna').includes(2), '…and the Two Annas of 1943');
  assert.deepEqual(ids('india 1943').sort(), ids('1943 india').sort(), 'word order does not matter');
  assert.deepEqual(ids('INDIA, 1943!').sort(), ids('india 1943').sort(), 'case and punctuation ignored');
  assert.deepEqual(ids('gandi').sort(), [3, 4], 'a small typo still finds the Gandhi notes');
  assert.deepEqual(ids('gandhiji'), ids('gandhi'));
  assert.deepEqual(ids('rs 10').sort(), [3, 6], '"rs" means rupees');
});
test('search: numbers and serials match strictly, other fields are searched', () => {
  assert.deepEqual(ids('1944'), [], 'a year never matches a near year');
  assert.deepEqual(ids('786'), [6]);
  assert.deepEqual(ids('76a'), [3], 'serial prefix');
  assert.deepEqual(ids('jha'), [3], 'signatory');
  assert.deepEqual(ids('usa dollar'), [5], 'country + denomination');
  assert.deepEqual(ids('xf'), [1], 'grade');
  assert.deepEqual(ids('500 gandhi'), [4]);
  assert.deepEqual(ids('nepal'), [], 'unknown words give nothing');
  assert.ok(cat.closeMatches(ITEMS, '1943 anna nepal').some((x) => x.id === 1), 'close matches when nothing matches every word');
});
test('search: the exact title ranks first', () => {
  assert.equal(ids('10 rupees gandhi centenary')[0], 3);
  assert.equal(ids('one anna')[0], 1);
});

test('collections use country, year and type (not loose words)', () => {
  const inC = (key) => ITEMS.filter(cat.COLLECTIONS.find((c) => c.key === key).test).map((x) => x.id);
  assert.deepEqual(inC('foreign'), [5], 'Indian notes (the Gandhi Centenary) are never "foreign"');
  assert.deepEqual(inC('notes'), [3, 5], `historical banknotes = notes of ${cat.HISTORICAL_UNTIL} or earlier`);
  assert.ok(!inC('notes').includes(4), 'the 2017 ₹500 is not historical');
  assert.ok(!inC('notes').includes(6), 'a 1985 note is not historical');
  assert.deepEqual(inC('british'), [1, 2], 'India up to 1947');
  assert.deepEqual(inC('fancy'), [6], 'fancy = the fancy-number field');
  assert.deepEqual(inC('coins'), [1, 2]);
  assert.deepEqual(inC('proof'), [7]);
  assert.equal(new Set(cat.COLLECTIONS.map((c) => c.slug)).size, cat.COLLECTIONS.length);
});

test('data check names missing or doubtful details, and never guesses', () => {
  const fields = (i) => cat.dataProblems(i).map(([f]) => f);
  assert.deepEqual(fields(ITEMS[0]), []);
  assert.ok(fields(it(9, 'India 5 Rupees', { country: '' })).includes('country'));
  assert.ok(fields(it(9, '5 Rupees note', { year: '' })).includes('year'));
  assert.ok(fields(it(9, '5 Rupees note', { year: '1960', category: 'Misc' })).includes('type'));
  assert.ok(fields(it(9, 'India 10 Rupees Gandhi', { country: 'USA', year: '1969' })).includes('country'), 'title looks Indian but the country differs');
  assert.ok(fields(it(9, '1 Rupee coin 1940', { year: '1945', category: 'Coins' })).includes('year'), 'title year differs from the year field');
});

test('delivery and totals per seller', () => {
  const lines = [{ price: 400, qty: 1 }, { price: 250, qty: 2 }];
  assert.deepEqual(cat.cartTotals(lines, null), { subtotal: 900, delivery: null, free: false, total: null }, 'not set: confirmed on the invoice');
  assert.deepEqual(cat.cartTotals(lines, { charge: 80, freeAbove: 999 }), { subtotal: 900, delivery: 80, free: false, total: 980 });
  assert.deepEqual(cat.cartTotals([...lines, { price: 99, qty: 1 }], { charge: 80, freeAbove: 999 }), { subtotal: 999, delivery: 0, free: true, total: 999 }, 'free from the threshold');
  assert.deepEqual(cat.cartTotals(lines, { charge: 0 }), { subtotal: 900, delivery: 0, free: true, total: 900 });
  assert.equal(cat.cartTotals([{ price: 0.1, qty: 3 }], { charge: 0.2 }).total, 0.5, 'no floating-point pennies');
});

test('server copy of the catalogue module is in step with the web one', () => {
  const { build, SRC, OUT } = require('../../scripts/sync-catalog');
  assert.equal(fs.readFileSync(OUT, 'utf8'), build(fs.readFileSync(SRC, 'utf8')), 'run: node scripts/sync-catalog.js');
});

test('every page of the web app is a known address (others get 404)', () => {
  const app = fs.readFileSync(path.join(__dirname, '../../web/src/App.jsx'), 'utf8');
  const paths = [...app.matchAll(/path="([^"*]+)"/g)].map((m) => m[1].replace(/:[a-z]+/gi, 'x1'));
  assert.ok(paths.length > 40);
  for (const p of paths) assert.ok(isAppPath(p), `${p} is listed in server/src/lib/routes.js`);
  for (const p of ['/help', '/learn', '/app', '/agent-connected']) assert.ok(isAppPath(p));
  for (const p of ['/no-such-page', '/shop', '/items/1/2/3', '/wp-admin', '/.env']) assert.equal(isAppPath(p), false, p);
});
