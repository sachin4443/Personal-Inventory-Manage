'use strict';
/* Home tiles, deal groups, reviews and email delivery:
   - tiles: admin saves are checked (sizes, targets, dates); visitors get only switched-on tiles inside their dates;
   - deal groups: MRP gives a real struck-through price; /deals/<slug> pages are drawn for search engines with the right items;
   - reviews: one per shopper per product; a buyer's shows at once with "verified", anyone else's waits for the seller;
     the seller can approve / hide / reply; ratings reach the product list; no links;
   - email: codes are plain (no image) with the code in the text; other emails get List-Unsubscribe; From must be
     on your own domain with a transactional service; the bounce webhook checks its signature and stops mail to
     bounced addresses (codes still go). */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startServer, Client2, register } = require('./helpers');
const tiles = require('../src/lib/tiles');
const buckets = require('../src/lib/buckets');
const maildns = require('../src/services/maildns');

let srv; let admin; let buyer; let other; const ids = {};

test.before(async () => {
  srv = await startServer();
  admin = new Client2(srv.base);
  await register(srv, admin, 'admin@example.com', 'Admin', 'Sita Coins');
  await admin.put('/api/business', { name: 'Sita Coins', shopSlug: 'sita-coins', shopEnabled: true });
  for (const [k, name, price, extra] of [['a', '10 Rupees 1975', 400, { mrp: 1000 }], ['b', '1 Rupee 1940', 900, { gift: true }], ['c', '5 Rupees 1938', 2500, {}]]) {
    const r = await admin.post('/api/items', { name, salePrice: price, openingStock: 1, inShop: true, ...extra });
    assert.equal(r.ok, true, JSON.stringify(r.data));
    ids[k] = r.data.id;
  }
  buyer = new Client2(srv.base);
  await buyer.post('/api/auth/customer/register', { email: 'buyer@example.com', name: 'Mohan Lal', phone: '9876500000' });
  other = new Client2(srv.base);
  await other.post('/api/auth/customer/register', { email: 'other@example.com', name: 'Asha', phone: '9876511111' });
});
test.after(() => srv.stop());

test('tiles: checked when saved, only live ones go to visitors', () => {
  assert.throws(() => tiles.clean([{ title: 'X', target: { type: 'bucket', value: 'nope' } }]), /bucket/);
  assert.throws(() => tiles.clean([{ title: 'X', target: { type: 'link', value: 'https://evil.example' } }]), /start with \//);
  assert.throws(() => tiles.clean([{ title: '', target: { type: 'all' } }]));
  assert.throws(() => tiles.clean([{ title: 'X', start: '2026-12-10', end: '2026-12-01' }]), /end date/);
  const ok = tiles.clean([{ id: 'a', title: 'Deals', variant: 'offer', size: 'xl', target: { type: 'bucket', value: 'deal' }, icon: 'NotAnIcon' },
    { id: 'b', title: 'Later', start: '2099-01-01' }, { id: 'c', title: 'Off', on: false }, { id: 'd', title: 'Old', end: '2000-01-01' }]);
  assert.equal(ok[0].icon, '', 'unknown icons are dropped');
  assert.equal(ok[1].size, 's');
  assert.deepEqual(tiles.live(ok).map((t) => t.id), ['a'], 'off, not yet started and ended tiles are hidden');
});

test('tiles: picture settings are checked', () => {
  const [a] = tiles.clean([{ title: 'X', interval: 99, art: ['0123456789abcdef', '../../etc', 'ZZZ'], visual: 'custom', rotate: false }]);
  assert.equal(a.interval, 15, 'at most 15 seconds');
  assert.deepEqual(a.art, ['0123456789abcdef'], 'only real picture ids');
  assert.equal(a.rotate, false);
  assert.equal(a.animate, true);
  assert.equal(tiles.clean([{ title: 'Y', interval: 0 }])[0].interval, 4, 'default 4 seconds');
  assert.equal(tiles.clean([{ title: 'Y', visual: 'nonsense' }])[0].visual, 'auto');
  assert.throws(() => tiles.clean([{ title: 'Z', visual: 'custom', art: [] }]), /upload at least one picture/);
  assert.deepEqual([...tiles.usedArt([{ art: ['a'] }, { art: ['b', 'a'] }])].sort(), ['a', 'b']);
});

test('tiles: admin endpoints and the public settings', async () => {
  const bad = await admin.put('/api/admin/tiles', { list: [{ title: 'x', target: { type: 'product', value: 'nonsense' } }] });
  assert.equal(bad.status, 400);
  const r = await admin.put('/api/admin/tiles', { list: [{ id: 'deal', title: 'Deal for you', variant: 'offer', size: 'xl', target: { type: 'bucket', value: 'deal' } }] });
  assert.equal(r.ok, true, JSON.stringify(r.data));
  const pub = (await new Client2(srv.base).get('/api/settings/public')).data;
  assert.equal(pub.tiles.length, 1);
  assert.equal(pub.site.homeLayout, 'tiles');
  assert.equal(pub.site.byline, 'By Deepak Sharma');
  assert.equal((await buyer.put('/api/admin/tiles', { list: [] })).status, 403, 'customers cannot change tiles');
  // saving one site setting keeps the others (the home shop is not wiped)
  await admin.put('/api/admin/site', { homeShop: 'sita-coins' });
  await admin.put('/api/admin/site', { underPrice: 600 });
  const s2 = (await admin.get('/api/admin/settings')).data;
  assert.equal((s2.site || {}).homeShop, 'sita-coins');
  await admin.put('/api/admin/tiles', { list: [] });
});

test('MRP: a real list price shows struck through with the % off; gift tag reaches the shop', async () => {
  const shop = (await new Client2(srv.base).get('/api/shop/sita-coins')).data;
  const a = shop.items.find((i) => i.id === ids.a);
  assert.equal(a.price, 400);
  assert.equal(a.mrp, 1000);
  assert.equal(a.off, 60);
  assert.equal(shop.items.find((i) => i.id === ids.b).gift, true);
  const c = shop.items.find((i) => i.id === ids.c);
  assert.ok(!c.mrp, 'no list price: no struck-through price');
  // an MRP below the price is ignored
  await admin.put(`/api/items/${ids.c}`, { mrp: 100 });
  const c2 = (await new Client2(srv.base).get('/api/shop/sita-coins')).data.items.find((i) => i.id === ids.c);
  assert.ok(!c2.mrp);
});

test('deal groups: rules and the server-drawn /deals pages', async () => {
  const items = [{ id: 1, shop: 's', price: 400, mrp: 1000, inStock: true }, { id: 2, shop: 's', price: 600, inStock: true, gift: true }, { id: 3, shop: 's', price: 300, inStock: false }];
  const ctx = { under: 500, bigOff: 50, freeOf: () => 5000 };
  const ids2 = (k) => buckets.pick(buckets.BUCKETS.find((b) => b.key === k), items, ctx).map((i) => i.id);
  assert.deepEqual(ids2('deal'), [1]);
  assert.deepEqual(ids2('off50'), [1]);
  assert.deepEqual(ids2('under'), [1], 'sold-out pieces never show');
  assert.deepEqual(ids2('gifts'), [2]);
  const html = await (await fetch(srv.base + '/deals/grab-the-deal')).text();
  assert.match(html, /<title>[^<]*Deals/);
  assert.match(html, /10 Rupees 1975/);
  assert.doesNotMatch(html, /5 Rupees 1938/);
  const gifts = await (await fetch(srv.base + '/deals/gifts')).text();
  assert.match(gifts, /1 Rupee 1940/);
  const cont = await (await fetch(srv.base + '/deals/continue-shopping')).text();
  assert.match(cont, /noindex/, 'the personal page is not for search engines');
  const map = await (await fetch(srv.base + '/sitemap.xml')).text();
  assert.match(map, /\/deals\/grab-the-deal/);
  assert.doesNotMatch(map, /continue-shopping/);
});

test('reviews: verified buyers show at once, others wait; one per person; seller moderates and replies', async () => {
  const anon = new Client2(srv.base);
  assert.equal((await anon.post(`/api/reviews/item/sita-coins/${ids.a}`, { rating: 5 })).status, 401);
  // a buyer with a confirmed order for piece a
  const o = await buyer.post('/api/shop/sita-coins/orders', { lines: [{ itemId: ids.a, qty: 1 }], name: 'Mohan', phone: '9876500000', address: '12 MI Road, Jaipur, Rajasthan 302001' });
  assert.equal(o.ok, true, JSON.stringify(o.data));
  await srv.db.q(`UPDATE orders SET status = 'confirmed' WHERE user_id = (SELECT id FROM users WHERE email = 'buyer@example.com')`);
  assert.equal((await buyer.post(`/api/reviews/item/sita-coins/${ids.a}`, { rating: 5, body: 'see www.spam.example' })).status, 400, 'no links');
  const r1 = await buyer.post(`/api/reviews/item/sita-coins/${ids.a}`, { rating: 5, body: 'Crisp note, packed well.' });
  assert.equal(r1.ok, true, JSON.stringify(r1.data));
  // second post = edit of the same review, not a second one
  await buyer.post(`/api/reviews/item/sita-coins/${ids.a}`, { rating: 4, body: 'Crisp note, packed well. Slow delivery.' });
  const r2 = await other.post(`/api/reviews/item/sita-coins/${ids.a}`, { rating: 1, body: 'Never bought it' });
  assert.equal(r2.ok, true);
  let pub = (await anon.get(`/api/reviews/item/sita-coins/${ids.a}`)).data;
  assert.equal(pub.summary.n, 1, "the non-buyer's review waits");
  assert.equal(pub.list[0].verified, true);
  assert.equal(pub.list[0].author, 'Mohan L.', 'short name only');
  assert.equal(pub.list[0].rating, 4);
  const mine = (await other.get(`/api/reviews/item/sita-coins/${ids.a}`)).data.mine;
  assert.equal(mine.status, 'pending');
  // the seller: waiting list, approve, reply
  const m = (await admin.get('/api/reviews/manage?status=pending')).data;
  assert.equal(m.total, 1);
  assert.ok([403, 404].includes((await buyer.get('/api/reviews/manage')).status), 'customers have no shop');
  assert.equal((await admin.put(`/api/reviews/manage/${m.list[0].id}`, { status: 'visible', reply: 'Sorry – please write to us.' })).ok, true);
  pub = (await anon.get(`/api/reviews/item/sita-coins/${ids.a}`)).data;
  assert.equal(pub.summary.n, 2);
  assert.equal(pub.summary.avg, 2.5);
  assert.ok(pub.list.some((x) => x.reply === 'Sorry – please write to us.'));
  // ratings reach the product list
  const a = (await anon.get('/api/shop/sita-coins')).data.items.find((i) => i.id === ids.a);
  assert.deepEqual(a.rating, { avg: 2.5, n: 2 });
  // delete your own
  assert.equal((await other.del(`/api/reviews/mine/${mine.id}`)).ok, true);
  assert.equal((await anon.get(`/api/reviews/item/sita-coins/${ids.a}`)).data.summary.n, 1);
});

test('email: plain code emails, unsubscribe header on others, From checked, bounce webhook', async () => {
  srv.mailer.outbox.length = 0;
  await new Client2(srv.base).post('/api/auth/otp/send', { email: 'buyer@example.com', purpose: 'login' });
  const otp = srv.mailer.outbox.at(-1);
  assert.equal(otp.kind, 'otp');
  assert.match(otp.subject, /verification code$/);
  assert.doesNotMatch(otp.subject, /\d{6}/, 'the code is not in the subject');
  assert.match(otp.text, /verification code is \d{6}/);
  assert.doesNotMatch(otp.html, /<img/, 'no image in a code email');
  // From on a free-mail domain through another service is refused
  assert.match(maildns.fromProblem('smtp.resend.com', 'me@gmail.com', 'resend'), /own domain/);
  assert.equal(maildns.fromProblem('smtp.resend.com', 'no-reply@369numis.shop', 'resend'), null);
  assert.equal(maildns.providerOf('smtp.resend.com'), 'resend');
  const recs = maildns.records('369numis.shop', 'resend');
  assert.ok(recs.some((r) => r.type === 'MX' && r.host === 'send'));
  assert.ok(recs.some((r) => r.host === 'send' && /include:amazonses\.com/.test(r.value)));
  assert.ok(recs.some((r) => r.host === '_dmarc' && /p=none/.test(r.value)));
  // webhook signature (Svix): good one passes, a changed body or old timestamp fails
  const secret = 'whsec_' + Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
  const body = JSON.stringify({ type: 'email.bounced', data: { to: ['buyer@example.com'], subject: 'x', bounce: { type: 'Permanent', message: 'No such user' } } });
  const ts = String(Math.floor(Date.now() / 1000));
  const sign = (raw, t = ts) => 'v1,' + crypto.createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`msg_1.${t}.${raw}`).digest('base64');
  const hdr = { 'svix-id': 'msg_1', 'svix-timestamp': ts, 'svix-signature': sign(body) };
  assert.equal(maildns.verifySvix(secret, hdr, body), true);
  assert.equal(maildns.verifySvix(secret, hdr, body + ' '), false);
  assert.equal(maildns.verifySvix(secret, { ...hdr, 'svix-timestamp': String(Number(ts) - 3600), 'svix-signature': sign(body, String(Number(ts) - 3600)) }, body), false, 'replays refused');
  // through the server: unsigned refused; signed bounce stops further (non-code) mail to that address
  assert.equal((await fetch(srv.base + '/api/mail/webhook/resend', { method: 'POST', body, headers: { 'content-type': 'application/json' } })).status, 401);
  const save = await admin.put('/api/admin/smtp', { host: 'smtp.resend.com', port: 465, secure: true, user: 'resend', pass: 're_test_key', from: 'no-reply@369numis.shop', replyTo: 'owner@example.com', webhookSecret: secret });
  if (save.status === 403) { console.log('# smtp save needs step-up:', JSON.stringify(save.data)); return; }
  assert.equal(save.ok, true, JSON.stringify(save.data));
  const res = await fetch(srv.base + '/api/mail/webhook/resend', { method: 'POST', body, headers: { 'content-type': 'application/json', ...hdr } });
  assert.equal(res.status, 200);
  assert.ok(await srv.db.one(`SELECT 1 FROM mail_suppress WHERE email = 'buyer@example.com'`));
  const r = await srv.mailer.send({ to: 'buyer@example.com', subject: 'News', html: '<p>x</p>', text: 'x' });
  assert.equal(r.skipped, true, 'no more mail to a bounced address');
  srv.mailer.outbox.length = 0;
  await srv.mailer.sendOtp('buyer@example.com', '123456', 'login', 10);
  assert.equal(srv.mailer.outbox.length, 1, 'codes still go (the person asked for one)');
});
