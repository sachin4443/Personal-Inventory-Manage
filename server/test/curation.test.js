'use strict';
/* Standard plans with monthly / yearly billing and perks (photo limit, featured slots), and the fair home page mix. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register, lastCode } = require('./helpers');
const curation = require('../src/services/curation');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let srv; let admin;
const sellers = [];

async function photo(c, itemId) {
  const fd = new FormData(); fd.append('file', new Blob([PNG]), 'p.png'); fd.append('ownerType', 'item'); fd.append('ownerId', String(itemId));
  return c.post('/api/files', fd);
}

test.before(async () => {
  srv = await startServer();
  admin = new Client2(srv.base);
  await register(srv, admin, 'admin@example.com', 'Admin', '369numis');
  await admin.put('/api/business', { name: '369numis', shopSlug: 'numis', shopEnabled: true });
});
test.after(async () => { await srv.stop(); });

test('standard plans: added once, monthly and yearly prices, perks kept on the subscription', async () => {
  const r = await admin.post('/api/admin/plans/standard', {});
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.data.added, 4);
  assert.deepEqual(r.data.plans.map((p) => p.name), ['Fine', 'Very Fine', 'Uncirculated', 'Proof']);
  const again = await admin.post('/api/admin/plans/standard', {});
  assert.equal(again.data.added, 0, 'a second click adds nothing');
  const fine = r.data.plans[0];
  assert.equal(fine.price, 199); assert.equal(fine.price_year, 1990); assert.equal(fine.max_products, 25); assert.equal(fine.trial_days, 14);
  const pub = (await new Client2(srv.base).get('/api/market/plans')).data.plans;
  assert.equal(pub.length, 4);
  assert.equal(pub[0].commission_pct, undefined, 'commission is not public unless the admin says so');

  // three partners, approved with different plans and billing
  for (const [k, billing] of ['monthly', 'yearly', 'trial'].entries()) {
    const c = new Client2(srv.base);
    const email = `seller${k}@example.com`;
    await c.post('/api/auth/otp/send', { email, purpose: 'register', name: 'S' + k, businessName: 'Seller ' + k, planId: r.data.plans[k].id, consent: true });
    await c.post('/api/auth/otp/verify', { email, purpose: 'register', code: lastCode(srv.mailer, email) });
    const req = (await admin.get('/api/admin/partners?status=pending')).data.find((x) => x.business_name === 'Seller ' + k);
    const ok = await admin.post(`/api/admin/partners/${req.id}/approve`, { planId: r.data.plans[k].id, billing });
    assert.equal(ok.status, 200, JSON.stringify(ok));
    const me = (await c.get('/api/auth/me')).data;
    await c.put('/api/business', { name: 'Seller ' + k, shopSlug: 'seller-' + k, shopEnabled: true });
    sellers.push({ c, biz: me.business });
  }
  const p0 = (await sellers[0].c.get('/api/plan')).data.subscription;
  assert.equal(p0.billing, 'monthly'); assert.equal(p0.price, 199); assert.equal(p0.days_left, 29); assert.equal(p0.perks.photos_per_item, 4);
  const p1 = (await sellers[1].c.get('/api/plan')).data.subscription;
  assert.equal(p1.billing, 'yearly'); assert.equal(p1.price, 4990); assert.equal(p1.days_left, 364); assert.equal(p1.perks.featured_slots, 1);
  const p2 = (await sellers[2].c.get('/api/plan')).data.subscription;
  assert.equal(p2.billing, 'trial'); assert.equal(p2.price, 0); assert.equal(p2.days_left, 13);
  const twice = await admin.post(`/api/admin/businesses/${sellers[2].biz.id}/subscriptions`, { planId: r.data.plans[2].id, billing: 'trial' });
  assert.equal(twice.status, 400, 'one free trial per partner');
});

test('plan perks are enforced: photos per product and featured slots', async () => {
  const [s0, s1] = sellers;
  const it = (await s0.c.post('/api/items', { name: 'One Rupee 1940', salePrice: 500, openingStock: 1, inShop: true, grade: 'VF', yearSeries: '1940' })).data;
  for (let k = 0; k < 4; k++) assert.equal((await photo(s0.c, it.id)).status, 200, 'photo ' + k);
  const fifth = await photo(s0.c, it.id);
  assert.equal(fifth.status, 400);
  assert.match(fifth.error.message, /4 photos per product/);
  const nofeat = await s0.c.put(`/api/items/${it.id}/featured`, { featured: true });
  assert.equal(nofeat.status, 400, 'Fine has no featured slot');
  const a = (await s1.c.post('/api/items', { name: 'A', salePrice: 100, openingStock: 1, inShop: true })).data;
  const b = (await s1.c.post('/api/items', { name: 'B', salePrice: 100, openingStock: 1, inShop: true })).data;
  assert.equal((await s1.c.put(`/api/items/${a.id}/featured`, { featured: true })).status, 200);
  const over = await s1.c.put(`/api/items/${b.id}/featured`, { featured: true });
  assert.equal(over.status, 400);
  assert.match(over.error.message, /1 featured slot/);
});

test('home page mix: gates, per-seller cap, no seller or plan dominates, rotates, admin controls', async () => {
  // seller 2 (biggest plan) lists 12 complete products; the admin 3; seller 0 adds 2 more; one incomplete, one sold out
  const big = sellers[2].c;
  for (let k = 0; k < 12; k++) { const x = (await big.post('/api/items', { name: 'Big ' + k, salePrice: 900 + k, openingStock: 1, inShop: true, grade: 'UNC', yearSeries: String(1950 + k), country: 'India' })).data; await photo(big, x.id); }
  for (let k = 0; k < 3; k++) { const x = (await admin.post('/api/items', { name: 'Adm ' + k, salePrice: 300, openingStock: 1, inShop: true, grade: 'XF', yearSeries: '1920' })).data; await photo(admin, x.id); }
  for (let k = 0; k < 2; k++) { const x = (await sellers[0].c.post('/api/items', { name: 'Small ' + k, salePrice: 200, openingStock: 1, inShop: true, grade: 'F', yearSeries: '1970' })).data; await photo(sellers[0].c, x.id); }
  const noGrade = (await admin.post('/api/items', { name: 'No grade', salePrice: 100, openingStock: 1, inShop: true, yearSeries: '1980' })).data; await photo(admin, noGrade.id);
  const sold = (await admin.post('/api/items', { name: 'Sold out', salePrice: 100, openingStock: 0, inShop: true, grade: 'VF', yearSeries: '1980' })).data; await photo(admin, sold.id);

  const m = (await new Client2(srv.base).get('/api/market')).data;
  assert.ok(Array.isArray(m.sections) && m.sections.length >= 1, JSON.stringify(m.sections));
  const byId = new Map(m.items.map((i) => [i.id, i]));
  assert.equal(m.items[0]._biz, undefined, 'internal fields are not sent');
  for (const s of m.sections) {
    const per = {};
    for (const id of s.items) { const i = byId.get(id); per[i.shop] = (per[i.shop] || 0) + 1; assert.ok(i.inStock, 'only in stock'); assert.ok(i.grade && i.year_series && i.photos.length, 'only complete listings'); }
    for (const [shop, n] of Object.entries(per)) assert.ok(n <= 2, `${s.key}: ${shop} has ${n} > 2`);
    assert.ok(!s.items.includes(noGrade.id) && !s.items.includes(sold.id));
  }
  const fresh = m.sections.find((s) => s.key === 'fresh');
  assert.ok(new Set(fresh.items.map((id) => byId.get(id).shop)).size >= 3, 'newly listed mixes sellers');

  // rotation: different seeds give different draws from the same pool
  const draws = new Set();
  for (let k = 0; k < 6; k++) draws.add((await new Client2(srv.base).get('/api/market')).data.sections.find((s) => s.key === 'fresh').items.join(','));
  assert.ok(draws.size > 1, 'the mix changes between visits');

  // admin: explain, weights, editor's picks, exclusions, caps
  const cur = (await admin.get('/api/admin/curation')).data;
  const gated = cur.explain.find((x) => x.id === noGrade.id);
  assert.equal(gated.why, 'no grade');
  assert.equal(cur.explain.find((x) => x.id === sold.id).why, 'out of stock');
  const ok = cur.explain.find((x) => x.score !== null);
  assert.ok(ok.parts && 'quality' in ok.parts && 'plan' in ok.parts);
  const bigIds = m.items.filter((i) => i.shop === 'seller-2').map((i) => i.id);
  const put = await admin.put('/api/admin/curation', { perSeller: 1, editors: bigIds.slice(0, 3), excludeSellers: [sellers[0].biz.id], weights: { plan: 100 } });
  assert.equal(put.status, 200, JSON.stringify(put));
  const m2 = (await new Client2(srv.base).get('/api/market')).data;
  const ed = m2.sections.find((s) => s.key === 'editors');
  assert.deepEqual(ed.items, bigIds.slice(0, 3), "editor's picks keep the admin's order");
  for (const s of m2.sections.filter((x) => x.key !== 'editors')) {
    const shops = s.items.map((id) => m2.items.find((i) => i.id === id).shop);
    assert.equal(new Set(shops).size, shops.length, `${s.key}: one per seller`);
    assert.ok(!shops.includes('seller-0'), 'excluded seller is not shown');
  }
  assert.equal((await new Client2(srv.base).get('/api/admin/curation')).status, 401);
});

test('scoring: the plan boost is capped, freshness and quality count', () => {
  const cfg = { ...curation.DEFAULTS };
  const sig = { views: new Map(), wish: new Map(), sellers: new Map() };
  const now = Date.now();
  const base = { id: 1, _biz: 1, photos: [1, 2], grade: 'VF', year_series: '1940', country: 'India', denomination: '1 Rupee', governor: 'X', _descLen: 200, created_at: new Date(now).toISOString() };
  const noPlan = curation.score(base, { perks: null }, sig, cfg, now);
  const maxPlan = curation.score(base, { perks: { boost: 100 } }, sig, { ...cfg, weights: { ...cfg.weights, plan: 1000 } }, now);
  assert.ok(maxPlan.parts.plan <= cfg.planCap * 100 + 0.1, 'plan part never above the cap: ' + maxPlan.parts.plan);
  const old = curation.score({ ...base, created_at: new Date(now - 90 * 864e5).toISOString() }, { perks: null }, sig, cfg, now);
  assert.ok(old.score < noPlan.score, 'older listing scores lower');
  const poor = curation.score({ ...base, photos: [1], governor: '', denomination: '', _descLen: 0 }, { perks: null }, sig, cfg, now);
  assert.ok(poor.parts.quality < noPlan.parts.quality);
  assert.equal(curation.gate({ inStock: true, photos: [1], price: 10, grade: 'VF', year_series: '' }), 'no year');
});
