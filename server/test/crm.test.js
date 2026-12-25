'use strict';
/* Growth: leads from the business's own data (wishlist, new stock, win back) with source, score, reason and draft;
   nothing sent without consent and a staff member pressing Send; pipeline, timeline, segments; wishlist alerts. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let staff; let bizId; let cust; let noConsent;
const SLUG = 'lead-coins';
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'lead@example.com', 'Lata', 'Lead Coins');
  assert.equal((await owner.put('/api/business', { name: 'Lead Coins', shopSlug: SLUG })).ok, true);
  bizId = (await srv.db.one(`SELECT id FROM businesses WHERE name = 'Lead Coins'`)).id;
  assert.equal((await owner.post('/api/team/invite', { email: 'lstaff@example.com', role: 'staff' })).status, 200);
  staff = new Client2(srv.base);
  await register(srv, staff, 'lstaff@example.com', 'Sunil', '');
  cust = new Client2(srv.base);
  assert.equal((await cust.post('/api/auth/customer/register', { email: 'yes@example.com', name: 'Yamini Rao', phone: '9876500041', marketingConsent: true })).ok, true);
  noConsent = new Client2(srv.base);
  assert.equal((await noConsent.post('/api/auth/customer/register', { email: 'no@example.com', name: 'Naveen', phone: '9876500042', marketingConsent: false })).ok, true);
});

test('a new customer account gets email updates by default and can turn them off', async () => {
  const c = new Client2(srv.base);
  assert.equal((await c.post('/api/auth/customer/register', { email: 'default@example.com', name: 'Deepa', phone: '9876500043' })).ok, true);
  const p = (await c.get('/api/shop/my/prefs')).data;
  assert.equal(p.marketingConsent, true);
  assert.ok(p.since, 'the start time of the updates is kept');
  assert.equal((await c.put('/api/shop/my/prefs', { marketingConsent: false })).data.marketingConsent, false);
  assert.equal((await c.get('/api/shop/my/prefs')).data.marketingConsent, false);
});
test.after(() => srv.stop());

const item = async (b) => (await owner.post('/api/items', { salePrice: 1000, costPrice: 600, inShop: true, openingStock: 1, ...b })).data;

test('wishlist leads: source, score, reason and a draft; consent decides what may be sent; staff must press Send', async () => {
  const a = await item({ name: 'Wish note' });
  assert.equal((await cust.put('/api/shop/my/wishlist', { keys: [`${SLUG}:${a.id}`, 'unknown-shop:1', 'bad key'] })).data.saved, 1);
  assert.equal((await noConsent.put('/api/shop/my/wishlist', { keys: [`${SLUG}:${a.id}`] })).data.saved, 1);
  assert.equal((await staff.post('/api/parties/crm/leads/generate', {})).status, 403, 'manager or owner runs the agent');
  const g = await owner.post('/api/parties/crm/leads/generate', {});
  assert.equal(g.ok, true, JSON.stringify(g));
  assert.equal(g.data.bySource.wishlist, 2);
  assert.equal((await owner.post('/api/parties/crm/leads/generate', {})).data.made, 0, 'no duplicates while open');
  const list = (await staff.get('/api/parties/crm/leads')).data.list;
  const y = list.find((l) => l.name === 'Yamini Rao'); const n = list.find((l) => l.name === 'Naveen');
  assert.equal(y.source, 'wishlist'); assert.ok(y.score >= 55 && y.score <= 100);
  assert.match(y.reason, /Saved "Wish note" to their wishlist/);
  const yl = (await staff.get(`/api/parties/crm/leads/${y.id}`)).data;
  assert.match(yl.draft, /^Namaste Yamini/); assert.equal(yl.consent.email, true);
  assert.equal(yl.events[0].kind, 'created');
  // nothing went out by itself
  assert.equal(srv.mailer.outbox.filter((m) => m.to === 'yes@example.com' || m.to === 'no@example.com').length, 0);
  // no consent: refused on both channels
  assert.equal((await staff.post(`/api/parties/crm/leads/${n.id}/send`, { via: 'email' })).status, 403);
  assert.equal((await staff.post(`/api/parties/crm/leads/${n.id}/send`, { via: 'whatsapp' })).status, 403);
  // consent: email goes out when staff presses Send, WhatsApp gives a link to open
  assert.equal((await staff.post(`/api/parties/crm/leads/${y.id}/send`, { via: 'email', message: 'Namaste Yamini, it is in stock.' })).ok, true);
  assert.ok(srv.mailer.outbox.some((m) => m.to === 'yes@example.com' && /in stock/.test(m.text)));
  const wa = await staff.post(`/api/parties/crm/leads/${y.id}/send`, { via: 'whatsapp' });
  assert.match(wa.data.url, /^https:\/\/wa\.me\/919876500041\?text=/);
  const after = (await staff.get(`/api/parties/crm/leads/${y.id}`)).data;
  assert.equal(after.stage, 'contacted');
  assert.deepEqual(after.events.filter((e) => e.kind === 'sent').map((e) => e.channel), ['email', 'whatsapp']);
});

test('pipeline: stages, lost needs a reason, replies move to negotiating, follow-up lands in Reminders', async () => {
  const party = (await owner.post('/api/parties', { name: 'Pipeline Buyer', type: 'customer', phone: '9876500043' })).data;
  const l = (await staff.post('/api/parties/crm/leads', { partyId: party.id, reason: 'Asked for George V rupees at the coin fair', value: 5000 })).data;
  assert.equal(l.source, 'manual'); assert.equal(l.consent.whatsapp, false);
  // staff records the customer's consent, with how they agreed
  assert.equal((await staff.put(`/api/parties/crm/consent/${party.id}`, { consent: 'whatsapp' })).status, 400, 'how they agreed is required');
  assert.equal((await staff.put(`/api/parties/crm/consent/${party.id}`, { consent: 'whatsapp', note: 'Said yes at the coin fair, 20 Dec' })).ok, true);
  assert.equal((await staff.get(`/api/parties/crm/leads/${l.id}`)).data.consent.whatsapp, true);
  assert.equal((await staff.put(`/api/parties/crm/leads/${l.id}`, { stage: 'contacted' })).ok, true);
  await staff.post(`/api/parties/crm/leads/${l.id}/events`, { kind: 'reply', channel: 'whatsapp', text: 'Please send photos of the 1919 rupee' });
  assert.equal((await staff.get(`/api/parties/crm/leads/${l.id}`)).data.stage, 'negotiating');
  assert.equal((await staff.put(`/api/parties/crm/leads/${l.id}`, { stage: 'lost' })).status, 400);
  const when = new Date(Date.now() + 864e5).toISOString();
  const up = (await staff.put(`/api/parties/crm/leads/${l.id}`, { nextActionAt: when })).data;
  assert.ok(up.events.some((e) => e.kind === 'reminder'));
  assert.ok(await srv.db.one(`SELECT 1 FROM reminders WHERE business_id = $1 AND title = 'Follow up: Pipeline Buyer'`, [bizId]));
  const lost = (await staff.put(`/api/parties/crm/leads/${l.id}`, { stage: 'lost', lostReason: 'Bought elsewhere' })).data;
  assert.equal(lost.stage, 'lost'); assert.ok(lost.closed_at);
  assert.ok(lost.events.some((e) => e.kind === 'stage' && /Bought elsewhere/.test(e.text)));
});

test('new-stock and win-back leads come from past purchases; segments count customers', async () => {
  const cat = (await owner.post('/api/categories', { name: 'British India coins' })).data;
  const p = (await owner.post('/api/parties', { name: 'Coin Collector', type: 'customer', phone: '9876500044' })).data;
  const old1 = await item({ name: 'Old coin 1', categoryId: cat.id }); const old2 = await item({ name: 'Old coin 2', categoryId: cat.id });
  const s1 = (await owner.post('/api/txns', { type: 'sale', partyId: p.id, lines: [{ itemId: old1.id, qty: 1, rate: 30000 }] })).data;
  const s2 = (await owner.post('/api/txns', { type: 'sale', partyId: p.id, lines: [{ itemId: old2.id, qty: 1, rate: 25000 }] })).data;
  await srv.db.q(`UPDATE txns SET date = CURRENT_DATE - 200 WHERE id = ANY($1)`, [[s1.id, s2.id]]);
  await item({ name: 'Fresh coin', categoryId: cat.id });
  const g = (await owner.post('/api/parties/crm/leads/generate', {})).data;
  assert.equal(g.bySource.new_stock, 1); assert.equal(g.bySource.win_back, 1);
  const list = (await owner.get('/api/parties/crm/leads?source=new_stock')).data.list;
  assert.match(list[0].reason, /New in the same category: Fresh coin/);
  const seg = (await owner.get('/api/parties/crm/segments')).data;
  assert.equal(seg.find((s) => s.key === 'big_spenders').count, 1);
  assert.equal(seg.find((s) => s.key === 'lapsed').count, 1);
  assert.equal((await owner.get('/api/parties/crm/segments/big_spenders')).data[0].name, 'Coin Collector');
  assert.equal((await owner.get('/api/parties/crm/segments/nope')).status, 404);
});

test('wishlist alerts: back in stock and price drop, in the account; email only with consent; once each', async () => {
  const a = await item({ name: 'Alert note', openingStock: 0 });
  await cust.put('/api/shop/my/wishlist', { keys: [`${SLUG}:${a.id}`] });
  await noConsent.put('/api/shop/my/wishlist', { keys: [`${SLUG}:${a.id}`] });
  await owner.post(`/api/items/${a.id}/adjust`, { qty: 1, reason: 'Found' });
  const crm = require('../src/services/crm');
  await crm.wishlistAlerts();
  await crm.wishlistAlerts();
  const notes = async (email) => srv.db.many(`SELECT n.title FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email = $1 AND n.title LIKE '%Alert note'`, [email]);
  assert.equal((await notes('yes@example.com')).length, 1);
  assert.equal((await notes('no@example.com')).length, 1, 'in the account for everyone who saved it');
  assert.ok(srv.mailer.outbox.some((m) => m.to === 'yes@example.com' && /Back in stock: Alert note/.test(m.subject)));
  assert.ok(!srv.mailer.outbox.some((m) => m.to === 'no@example.com' && /Alert note/.test(m.subject)), 'no email without consent');
  await owner.put(`/api/items/${a.id}`, { salePrice: 900 });
  await crm.wishlistAlerts();
  assert.ok((await notes('yes@example.com')).some((n) => /Price drop/.test(n.title)));
  // the customer can change their mind
  assert.equal((await cust.put('/api/shop/my/prefs', { marketingConsent: false })).data.marketingConsent, false);
});
