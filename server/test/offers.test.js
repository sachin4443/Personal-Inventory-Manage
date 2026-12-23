'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
let srv; let owner;

test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  await owner.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins' });
});
test.after(async () => { await srv.stop(); });

test('a product offer and a shop-wide sale change the price everywhere, and the order uses it', async () => {
  const a = (await owner.post('/api/items', { name: 'Note A', salePrice: 1000, discountPct: 10, openingStock: 2 })).data;
  const b = (await owner.post('/api/items', { name: 'Note B', salePrice: 500, openingStock: 2 })).data;
  assert.equal(Number(a.discount_pct), 10);
  assert.equal((await owner.post('/api/items', { name: 'X', salePrice: 5, discountPct: 95 })).status, 400, 'at most 90%');
  const anon = new Client2(srv.base);
  let shop = (await anon.get('/api/shop/sita-coins')).data;
  let A = shop.items.find((i) => i.id === a.id); let B = shop.items.find((i) => i.id === b.id);
  assert.deepEqual([A.price, A.mrp, A.off], [900, 1000, 10]);
  assert.deepEqual([B.price, B.mrp, B.off], [500, null, 0]);
  assert.equal(A.discount_pct, undefined);

  // 20% off everything; the product's own 10% wins
  const so = await owner.put('/api/business/offer', { on: true, pct: 20, label: 'Diwali sale', until: '2099-12-31' });
  assert.equal(so.status, 200, JSON.stringify(so));
  shop = (await anon.get('/api/shop/sita-coins')).data;
  assert.deepEqual(shop.shop.offer, { pct: 20, label: 'Diwali sale', until: '2099-12-31' });
  A = shop.items.find((i) => i.id === a.id); B = shop.items.find((i) => i.id === b.id);
  assert.equal(A.price, 900);
  assert.deepEqual([B.price, B.mrp, B.off], [400, 500, 20]);
  const m = (await anon.get('/api/market')).data;
  assert.equal(m.items.find((i) => i.id === b.id).price, 400, 'home page too');
  assert.equal(m.shops[0].offer.pct, 20);
  assert.equal((await anon.get(`/api/shop/sita-coins/items/${b.id}`)).data.item.mrp, 500);

  // the order is priced with the offer
  const cust = new Client2(srv.base);
  await cust.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan', phone: '9876500000' });
  const o = await cust.post('/api/shop/sita-coins/orders', { lines: [{ itemId: a.id, qty: 1 }, { itemId: b.id, qty: 2 }], name: 'Mohan', phone: '9876500000', address: 'Jaipur' });
  assert.equal(o.status, 200, JSON.stringify(o));
  assert.equal(Number(o.data.total), 900 + 800);

  // many products at once, and an ended sale is not used
  await owner.post('/api/items/bulk-update', { ids: [a.id, b.id], set: { discountPct: 0 } });
  await owner.put('/api/business/offer', { on: true, pct: 20, until: '2001-01-01' });
  shop = (await anon.get('/api/shop/sita-coins')).data;
  assert.equal(shop.shop.offer, null);
  assert.equal(shop.items.find((i) => i.id === a.id).price, 1000);
  await owner.put('/api/business/offer', { on: false });
  assert.equal(Number((await owner.get('/api/business')).data.offer_pct), 0);
});

test('festival offer: admin sets picture, text and times; shown only while it runs', async () => {
  const pub = () => new Client2(srv.base).get('/api/settings/public');
  assert.equal((await pub()).data.festival, null);
  assert.equal((await owner.put('/api/admin/festival', { on: true })).status, 400, 'needs a picture or a title');
  const img = await owner.put('/api/admin/festival/image', { image: PNG });
  assert.equal(img.status, 200, JSON.stringify(img));
  const later = new Date(Date.now() + 3 * 864e5).toISOString();
  let r = await owner.put('/api/admin/festival', { on: true, title: 'Diwali Dhamaka', text: '20% off', code: 'diwali20', endsAt: later });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.data.running, true);
  const f = (await pub()).data.festival;
  assert.equal(f.title, 'Diwali Dhamaka');
  assert.equal(f.code, 'DIWALI20');
  assert.match(f.image, /^\/api\/festival\/image\?v=1$/);
  assert.equal((await new Client2(srv.base).get('/api/festival/image', { raw: true })).status, 200);
  // starts tomorrow: not shown yet
  r = await owner.put('/api/admin/festival', { on: true, title: 'Diwali Dhamaka', startsAt: new Date(Date.now() + 864e5).toISOString(), endsAt: later });
  assert.equal(r.data.running, false);
  assert.equal((await pub()).data.festival, null);
  assert.equal((await owner.put('/api/admin/festival', { on: true, title: 'x', startsAt: later, endsAt: new Date().toISOString() })).status, 400);
  // a customer cannot change it
  const c = new Client2(srv.base);
  await c.post('/api/auth/customer/register', { email: 'c2@example.com', name: 'C', phone: '9876500001' });
  assert.equal((await c.put('/api/admin/festival', { on: false })).status, 403);
});

test('theme: 369Numis Glass (three looks, Pearl White first) is the default; the admin can pick royal glass and switch glass off', async () => {
  const t = (await new Client2(srv.base).get('/api/settings/public')).data;
  assert.equal(t.theme.preset, 'numis-glass');
  assert.equal(t.theme.defaultLook, 'pearl');
  assert.ok(t.presets['numis-glass'].looks);
  assert.ok(t.presets['royal-glass']);
  const page = await (await fetch(srv.base + '/')).text();
  assert.match(page, /<html lang="en"[^>]*data-brand="glass"[^>]*data-glass="0"/, 'the Glass looks do not use the old purple glass layer');
  assert.doesNotMatch(page, /data-dark-only/);
  // a signed-in visitor's pick is kept on the account
  const lk = await owner.post('/api/auth/me', { themeMode: 'green' });
  assert.equal(lk.status, 200);
  assert.equal(lk.data.user.theme_mode, 'green');
  assert.equal((await owner.post('/api/auth/me', { themeMode: 'gold' })).status, 400);
  const fl = await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 16, defaultLook: 'black' });
  assert.equal(fl.data.defaultLook, 'black');
  assert.equal((await owner.put('/api/admin/theme', { preset: 'numis-glass', radius: 16, defaultLook: 'pink' })).status, 400);
  const r = await owner.put('/api/admin/theme', { preset: 'royal-glass', radius: 16, defaultMode: 'light', glass: false });
  assert.equal(r.data.glass, false);
  const r2 = await owner.put('/api/admin/theme', { preset: 'saffron', radius: 16, defaultMode: 'light' });
  assert.equal(r2.data.glass, false, 'a classic preset has no glass');
});

test('delete an item with POST (for phones that hold back DELETE)', async () => {
  const x = (await owner.post('/api/items', { name: 'Gone soon', salePrice: 10 })).data;
  const r = await owner.post(`/api/items/${x.id}/delete`, { force: true });
  assert.equal(r.status, 200);
  assert.equal(r.data.deleted, 1);
  assert.equal((await owner.get('/api/items/' + x.id)).status, 404);
});

test('Help and T&C pages: built-in text until the admin writes their own', async () => {
  const anon = new Client2(srv.base);
  assert.equal((await anon.get('/api/pages/help')).data.text, '');
  assert.equal((await anon.get('/api/pages/other')).status, 404);
  const r = await owner.put('/api/admin/pages', { help: '# Help\n- Call us', terms: '# Terms\nBe nice' });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal((await anon.get('/api/pages/terms')).data.text, '# Terms\nBe nice');
  assert.equal((await anon.put('/api/admin/pages', { help: 'x' })).status, 401);
});

test('sign-in screen photo: admin uploads it, everyone can load it, admin can remove it', async () => {
  const anon = new Client2(srv.base);
  assert.equal((await anon.put('/api/admin/login-bg', { image: PNG })).status, 401);
  assert.equal((await owner.put('/api/admin/login-bg', { image: 'data:text/plain;base64,aGk=' })).status, 400);
  const r = await owner.put('/api/admin/login-bg', { image: PNG });
  assert.equal(r.status, 200, JSON.stringify(r));
  const v = (await anon.get('/api/settings/public')).data.branding.loginBgVersion;
  assert.ok(v >= 1);
  const img = await fetch(srv.base + '/api/login-bg?v=' + v);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  await owner.del('/api/admin/login-bg');
  assert.equal((await anon.get('/api/settings/public')).data.branding.loginBgVersion, 0);
  assert.equal((await fetch(srv.base + '/api/login-bg')).status, 404);
});

test('sign-in screen look: wallpaper on by default, glass and darkness are kept in range', async () => {
  const anon = new Client2(srv.base);
  const d = (await anon.get('/api/settings/public')).data.loginLook;
  assert.equal(d.photo, true);
  const r = await owner.put('/api/admin/login-look', { photo: false, glass: 999, blur: 12, shade: -5 });
  assert.equal(r.status, 200, JSON.stringify(r));
  const l = (await anon.get('/api/settings/public')).data.loginLook;
  assert.deepEqual([l.photo, l.glass, l.blur, l.shade], [false, 90, 12, 0]);
  assert.equal((await anon.put('/api/admin/login-look', { glass: 10 })).status, 401);
});

test('partner consent letter: must be accepted; the signed copy is kept for the admin', async () => {
  const p = new Client2(srv.base);
  const no = await p.post('/api/auth/otp/send', { email: 'consent@example.com', purpose: 'register', name: 'Vikas', businessName: 'Vikas Coins' });
  assert.equal(no.status, 400);
  assert.match(no.error.message, /consent letter/);
  await owner.put('/api/admin/pages', { consent: '# Agreement\nI, {name} of {business}, agree to sell only genuine items on {site}.' });
  assert.equal((await p.post('/api/auth/otp/send', { email: 'consent@example.com', purpose: 'register', name: 'Vikas', businessName: 'Vikas Coins', consent: true })).status, 200);
  const { lastCode } = require('./helpers');
  assert.equal((await p.post('/api/auth/otp/verify', { email: 'consent@example.com', purpose: 'register', code: lastCode(srv.mailer, 'consent@example.com') })).status, 200);
  const row = (await owner.get('/api/admin/partners?status=pending')).data.find((x) => x.business_name === 'Vikas Coins');
  assert.ok(row.consent_at);
  const c = (await owner.get(`/api/admin/partners/${row.id}/consent`)).data;
  assert.match(c.text, /I, Vikas of Vikas Coins, agree to sell only genuine items on /);
  const pub = (await new Client2(srv.base).get('/api/pages/consent')).data;
  assert.match(pub.defaultText, /Partner Consent Letter/);
});

test('home page style: Royal Black & Gold by default, the admin can change it', async () => {
  const anon = new Client2(srv.base);
  assert.equal((await anon.get('/api/settings/public')).data.site.homeSkin, 'glass');
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'vault' });
  assert.equal((await anon.get('/api/settings/public')).data.site.homeSkin, 'vault');
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'nonsense' });
  assert.equal((await anon.get('/api/settings/public')).data.site.homeSkin, 'vault');
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'aurora' });
});

test('brand themes: the page arrives already in the chosen theme (no flash), and the home page style is saved', async () => {
  const html = async () => (await fetch(srv.base + '/')).text();
  for (const [preset, brand, skin] of [['numis-luxe', 'luxe', 'luxe'], ['numis-heritage', 'heritage', 'rheritage'], ['pro-blue', 'problue', 'problue'], ['numis-noir', 'noir', 'noir'], ['numis-signature', 'signature', 'signature'], ['numis-royalblack', 'royalblack', 'royalblack'], ['numis-glass', 'glass', 'glass']]) {
    const t = await owner.put('/api/admin/theme', { preset, radius: 12, defaultMode: 'light' });
    assert.equal(t.status, 200);
    const page = await html();
    assert.match(page, new RegExp(`<html lang="en"[^>]*data-preset="${preset}"`));
    assert.match(page, new RegExp(`data-brand="${brand}"`));
    assert.match(page, /<script src="\/theme-boot\.js"[^>]*integrity="sha384-[^"]+"[^>]*><\/script>/);
    await owner.put('/api/admin/site', { storefront: true, homeSkin: skin });
    assert.equal((await new Client2(srv.base).get('/api/settings/public')).data.site.homeSkin, skin);
  }
  await owner.put('/api/admin/theme', { preset: 'numis-navy', radius: 14, defaultMode: 'light' });
  assert.doesNotMatch(await html(), /data-brand=/); // the older themes have no brand layer
  await owner.put('/api/admin/site', { storefront: true, homeSkin: 'aurora' });
});

test("Collector's Corner page: built-in text until the admin writes their own", async () => {
  const anon = new Client2(srv.base);
  assert.equal((await anon.get('/api/pages/corner')).data.text, '');
  await owner.put('/api/admin/pages', { corner: '# Our guide\n- Hold notes by the edges.' });
  assert.match((await anon.get('/api/pages/corner')).data.text, /Our guide/);
  await owner.put('/api/admin/pages', { corner: '' });
});
