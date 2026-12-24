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
  const noGst = { amount: 0, percent: 0, included: false };
  assert.deepEqual(cat.cartTotals(lines, null), { subtotal: 900, gst: noGst, delivery: null, free: false, total: null }, 'not set: confirmed on the invoice');
  assert.deepEqual(cat.cartTotals(lines, { charge: 80, freeAbove: 999 }), { subtotal: 900, gst: noGst, delivery: 80, free: false, total: 980 });
  assert.deepEqual(cat.cartTotals([...lines, { price: 99, qty: 1 }], { charge: 80, freeAbove: 999 }), { subtotal: 999, gst: noGst, delivery: 0, free: true, total: 999 }, 'free from the threshold');
  assert.deepEqual(cat.cartTotals(lines, { charge: 0 }), { subtotal: 900, gst: noGst, delivery: 0, free: true, total: 900 });
  // GST: added on the items (not on delivery, as on the invoice), or already inside the prices
  const g = cat.cartTotals(lines, { charge: 100 }, { percent: 18, included: false });
  assert.deepEqual([g.gst.amount, g.total], [162, 1162]);
  const inc = cat.cartTotals(lines, { charge: 100 }, { percent: 18, included: true });
  assert.deepEqual([inc.gst.amount, inc.gst.inside, inc.total], [0, 137.29, 1000], 'prices include GST: nothing added');
  assert.equal(cat.cartTotals(lines, { charge: 100 }, null).total, 1000, 'no GST');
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

test('filters: facets with counts among the other filters, empty options hidden, chosen kept, years, address round trip', () => {
  const I = [
    it(11, 'A', { grade: 'UNC', country: 'India', year: '1969', governor: 'L K Jha', fancy: '786', denomination: '10 Rupees' }),
    it(12, 'B', { grade: 'unc', country: 'India', year: '2017', denomination: '500 Rupees' }),
    it(13, 'C', { grade: 'XF', country: 'USA', year: '1957', fancy: 'Solid', denomination: '1 Dollar' }),
    it(14, 'D', { grade: 'VF', country: 'India', year: '1943', fancy: 'None' })
  ];
  const f = cat.noFilters();
  f.country = ['India'];
  assert.deepEqual(cat.facetOptions(I, f, 'grade').map((o) => [o.label, o.count]), [['UNC', 2], ['VF', 1]], 'UNC/unc grouped; XF (USA only) hidden');
  assert.deepEqual(cat.facetOptions(I, f, 'country').map((o) => [o.label, o.count]), [['India', 3], ['USA', 1]], 'a facet counts without its own choice');
  assert.deepEqual(cat.facetOptions(I, cat.noFilters(), 'fancy').map((o) => o.value), ['solid', '786'], '"None" is not fancy; fixed order');
  const g = { ...cat.noFilters(), grade: ['Gem UNC'] };
  assert.deepEqual(cat.facetOptions(I, g, 'grade').find((o) => o.value === 'Gem UNC'), { value: 'Gem UNC', label: 'Gem UNC', count: 0 }, 'a chosen option stays so it can be removed');
  f.yMin = '1940'; f.yMax = '1970';
  assert.deepEqual(I.filter((i) => cat.matchFilters(i, f)).map((i) => i.id), [11, 14]);
  assert.equal(cat.filterCount(f), 2);
  assert.deepEqual(cat.yearSpan(I, cat.noFilters()), { min: 1943, max: 2017 });
  const sp = cat.filtersToParams({ ...f, sign: ['Jha, L K'] }, new URLSearchParams('q=gandhi'));
  assert.equal(sp.get('q'), 'gandhi', 'other address parts kept');
  assert.deepEqual(cat.filtersFromParams(new URLSearchParams(sp.toString())), { ...f, sign: ['Jha, L K'] }, 'filters survive the address (commas in values too)');
  assert.deepEqual(cat.filtersFromParams(new URLSearchParams('y=abc&grade=')), cat.noFilters(), 'junk in the address is ignored');
});

test('checkout address: PIN code, mobile, one-line address and back', () => {
  assert.ok(cat.okPin('302001')); assert.ok(!cat.okPin('012345')); assert.ok(!cat.okPin('99999')); assert.ok(!cat.okPin('999999'));
  for (const p of ['9876543210', '+91 98765 43210', '09876543210', '+91-98765-43210']) assert.ok(cat.okMobile(p), p);
  for (const p of ['12345', '5876543210', '98765432']) assert.ok(!cat.okMobile(p), p);
  const a = { line: '12, MG Road, Shastri Nagar', landmark: 'near City Mall', city: 'Jaipur', state: 'Rajasthan', pin: '302001' };
  const s = cat.joinAddress(a);
  assert.equal(s, '12, MG Road, Shastri Nagar, Near City Mall, Jaipur, Rajasthan - 302001');
  assert.deepEqual(cat.splitAddress(s), { ...a, landmark: 'City Mall' });
  assert.deepEqual(cat.splitAddress('House 5, Sector 7, Gurgaon 122001'), { line: 'House 5, Sector 7, Gurgaon', landmark: '', city: '', state: '', pin: '122001' }, 'an older free-text address keeps its text and PIN');
  assert.deepEqual(Object.keys(cat.addressErrors(cat.emptyAddress())).sort(), ['city', 'line', 'pin', 'state']);
  assert.deepEqual(cat.addressErrors(a), {});
});

test('PIN-code list (India Post, served by the site) finds city and state', () => {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '../../web/public/data/pincodes.json'), 'utf8'));
  assert.ok(Object.keys(d.pins).length > 19000);
  const look = (p) => { const k = d.pins[p]; return k == null ? null : `${d.districts[k][0]}, ${d.states[d.districts[k][1]]}`; };
  assert.equal(look('110001'), 'New Delhi, Delhi');
  assert.equal(look('302001'), 'Jaipur, Rajasthan');
  assert.equal(look('400001'), 'Mumbai, Maharashtra');
  assert.equal(look('999999'), null);
  for (const s of d.states) assert.ok(cat.STATES.includes(s.replace(/^The\s+/i, '')), `${s} is in the State list`);
});

test('order timeline follows the order', () => {
  const done = (o) => cat.orderStepsOf(o).map((x) => x[1]);
  assert.deepEqual(done({ status: 'new' }), [true, false, false, false, false, false]);
  assert.deepEqual(done({ status: 'new', placed: false }), [false, false, false, false, false, false], 'at checkout: a preview');
  assert.deepEqual(done({ status: 'confirmed', invoice: { due: 500 } }), [true, true, true, false, false, false], 'invoice published, not paid');
  assert.deepEqual(done({ status: 'shipped', invoice: { due: 0 } }), [true, true, true, true, true, false]);
  assert.deepEqual(done({ status: 'delivered', invoice: { due: 0 } }), [true, true, true, true, true, true]);
  assert.deepEqual(cat.orderStepsOf().map((x) => x[0]), ['Order placed', 'Seller confirms', 'Invoice sent', 'You pay', 'Shipped', 'Delivered']);
});

test('short card titles: Country Denomination · Year · Key feature, serial second line; no guessing', () => {
  assert.deepEqual(cat.cardTitle({ name: 'India 10 Rupees Gandhi Centenary 1969 UNC', country: 'India', denomination: '10 Rupees', year_series: '1969', grade: 'UNC', serial_no: '12A 345678' }),
    { title: 'India 10 Rupees · 1969 · Gandhi Centenary', second: 'Serial 12A 345678', short: true });
  assert.equal(cat.cardTitle({ name: '1943 India One Anna coin', country: 'India', denomination: '1 Anna', year_series: '1943' }).title, 'India 1 Anna · 1943');
  assert.equal(cat.cardTitle({ name: 'India 500 Rupees fancy', country: 'India', denomination: '500 Rupees', year_series: '2017', fancy_type: '786' }).title, 'India 500 Rupees · 2017 · 786', 'the fancy type is the key feature');
  assert.deepEqual(cat.cardTitle({ name: 'Old note bundle' }), { title: 'Old note bundle', second: '', short: false }, 'no denomination: the full name');
  assert.equal(cat.cardTitle({ name: 'India 5 Rupees note', country: 'India', denomination: 'India 5 Rupees' }).title, 'India 5 Rupees', 'country not repeated');
});

test('app bar: from the second visit, and 30 days after it was closed', () => {
  const now = Date.now(); const day = 86400000;
  assert.equal(cat.appBarDue({ visits: 1, closedAt: 0, now }), false, 'first visit: not shown');
  assert.equal(cat.appBarDue({ visits: 2, closedAt: 0, now }), true);
  assert.equal(cat.appBarDue({ visits: 5, closedAt: now - 29 * day, now }), false, 'closed 29 days ago');
  assert.equal(cat.appBarDue({ visits: 5, closedAt: now - 31 * day, now }), true, 'back after 30 days');
});
