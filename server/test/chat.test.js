'use strict';
/* Shop chat: the agreed questions get the right answers; it never shows another client's data; anything unsure
   goes to staff (enquiry lead + notification), who reply in the same thread. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let other; let a; let bCust; let visitor; let item; let orderA;
const SLUG = 'chat-coins';
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'chat@example.com', 'Chetan', 'Chat Coins');
  assert.equal((await owner.put('/api/business', { name: 'Chat Coins', shopSlug: SLUG, shopEnabled: true })).ok, true);
  await srv.db.q(`UPDATE businesses SET delivery_charge = 100, free_delivery_above = 5000, upi_id = 'chatcoins@upi', shop_enabled = true WHERE shop_slug = $1`, [SLUG]);
  other = new Client2(srv.base);
  await register(srv, other, 'otherchat@example.com', 'Om', 'Other Shop');
  const reqs = await owner.get('/api/admin/partners?status=pending');
  assert.equal((await owner.post(`/api/admin/partners/${reqs.data[0].id}/approve`, { businessName: 'Other Shop' })).ok, true);
  item = (await owner.post('/api/items', { name: '1943 India One Anna', country: 'India', salePrice: 450, costPrice: 200, inShop: true, openingStock: 1 })).data;
  await owner.post('/api/items', { name: 'Gandhi 500 rupees star note', salePrice: 1800, inShop: true, openingStock: 1 });
  a = new Client2(srv.base);
  assert.equal((await a.post('/api/auth/customer/register', { email: 'ca@example.com', name: 'Asha', phone: '9876500051' })).ok, true);
  orderA = (await a.post(`/api/shop/${SLUG}/orders`, { lines: [{ itemId: item.id, qty: 1 }], name: 'Asha', phone: '9876500051', address: '1 MG Road, Jaipur 302001' })).data;
  assert.ok(orderA.number, JSON.stringify(orderA));
  bCust = new Client2(srv.base);
  assert.equal((await bCust.post('/api/auth/customer/register', { email: 'cb@example.com', name: 'Bala', phone: '9876500052' })).ok, true);
  visitor = new Client2(srv.base);
});
test.after(() => srv.stop());

async function open(client, body = {}) {
  const s = await client.post(`/api/chat/${SLUG}/start`, body);
  assert.equal(s.ok, true, JSON.stringify(s));
  return s.data.key;
}
const ask = (client, key, text) => client.post('/api/chat/thread/messages', { text }, { headers: { 'x-chat-key': key } });
const last = (r) => r.data.messages[r.data.messages.length - 1];

test('the agreed questions get the right answers', async () => {
  const key = await open(visitor, { name: 'Vik', contact: 'vik@example.com' });
  const cases = [
    ['hello', /Namaste/],
    ['what are the delivery charges?', /₹100 per order.*Free delivery on orders of ₹5,000 or more/],
    ['how many days for delivery', /depends on the courier/],
    ['can I return it?', /unboxing video.*within 48 hours/],
    ['how do I pay, is UPI ok', /pay only to the details on the invoice/i],
    ['do you give a GST invoice', /invoice/],
    ['1943 anna', /1943 India One Anna.*reserved:450/],
    ['gandhi star note', /Gandhi 500 rupees star note/],
    ['thanks', /welcome/]
  ];
  for (const [q, want] of cases) {
    const r = await ask(visitor, key, q);
    assert.equal(r.ok, true, JSON.stringify(r));
    const m = last(r);
    const said = m.text + ' ' + m.links.map((l) => l.label).join(' | ') + ' ' + (m.cards || []).map((c) => `${c.name} ${c.state}:${c.price}`).join(' | ');
    assert.ok(!/chatcoins@upi|chat@example\.com/.test(said), `"${q}" must not show the shop's UPI id or email: ${said}`);
    assert.match(said, want, `"${q}" got: ${said}`);
  }
  const p = last(await ask(visitor, key, '1943 anna'));
  assert.equal(p.cards[0].href, `/shop/${SLUG}/p/${item.id}`);
  assert.equal(p.source, 'store');
  const unsure = last(await ask(visitor, key, 'what is the price'));
  assert.match(unsure.text, /not sure/, 'nothing found: says so');
  assert.ok(unsure.links.some((l) => l.kind === 'team') && unsure.links.some((l) => l.kind === 'whatsapp' && /^https:\/\/wa\.me\/91\d{10}/.test(l.href)), 'and offers the team and WhatsApp');
});

test('never reveals another client\'s orders or chats', async () => {
  // a visitor without an account typing someone's order number
  const kv = await open(visitor);
  const r1 = last(await ask(visitor, kv, `where is my order ${orderA.number}`));
  assert.match(r1.text, /sign in/i); assert.ok(!r1.text.includes(orderA.number));
  // another signed-in customer typing Asha's order number
  const kb = await open(bCust);
  const r2 = last(await ask(bCust, kb, `track ${orderA.number} please`));
  assert.match(r2.text, /do not see any order/); assert.ok(!r2.text.includes(orderA.number) && !/Asha/.test(r2.text));
  // Asha sees her own
  const ka = await open(a);
  const r3 = last(await ask(a, ka, 'order status'));
  assert.ok(r3.text.includes(orderA.number)); assert.match(r3.text, /waiting for the seller to confirm/);
  // a thread that belongs to Asha's account cannot be opened by someone else holding the key
  assert.equal((await bCust.get('/api/chat/thread', { headers: { 'x-chat-key': ka } })).status, 403);
  assert.equal((await visitor.get('/api/chat/thread', { headers: { 'x-chat-key': ka } })).status, 403);
  assert.equal((await visitor.get('/api/chat/thread', { headers: { 'x-chat-key': 'f'.repeat(48) } })).status, 404);
  // another business's staff cannot see this shop's chats
  const inb = await owner.get('/api/parties/chat'); assert.equal(inb.ok, true, JSON.stringify(inb));
  const tid = inb.data.list[0].id;
  assert.equal((await other.get(`/api/parties/chat/${tid}`)).status, 404);
  const ol = await other.get('/api/parties/chat'); assert.equal(ol.ok, true, JSON.stringify(ol)); assert.equal(ol.data.list.length, 0);
});

test('handover: enquiry lead, staff notified, staff reply reaches the customer, then back to the assistant', async () => {
  const key = await open(visitor, { name: 'Ravi', contact: 'ravi@example.com' });
  const r = await ask(visitor, key, 'Is this note genuine? I want to talk to someone');
  assert.equal(r.data.status, 'waiting');
  const lead = await srv.db.one(`SELECT * FROM leads WHERE source = 'chat' AND name = 'Ravi'`);
  assert.ok(lead); assert.equal(lead.email, 'ravi@example.com'); assert.match(lead.reason, /genuine/);
  const inbox = (await owner.get('/api/parties/chat?status=waiting')).data;
  const th = inbox.list.find((t) => t.name === 'Ravi');
  assert.ok(th && th.unread);
  assert.ok(await srv.db.one(`SELECT 1 FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.email = 'chat@example.com' AND n.title LIKE '%chat needs a reply%'`));
  // while staff handle it, the assistant stays quiet
  const r2 = await ask(visitor, key, 'hello?');
  assert.equal(last(r2).sender, 'customer');
  assert.equal((await owner.post(`/api/parties/chat/${th.id}/reply`, { text: 'Yes, it is genuine. We can send more photos.' })).ok, true);
  const seen = (await visitor.get('/api/chat/thread', { headers: { 'x-chat-key': key } })).data;
  assert.equal(seen.status, 'staff'); assert.equal(last({ data: seen }).sender, 'staff');
  assert.ok(srv.mailer.outbox.some((m) => m.to === 'ravi@example.com' && /genuine/.test(m.text)), 'reply goes to the email they left');
  assert.ok((await srv.db.many('SELECT kind FROM lead_events WHERE lead_id = $1', [lead.id])).some((e) => e.kind === 'sent'));
  await owner.post(`/api/parties/chat/${th.id}/status`, { status: 'bot' });
  assert.match(last(await ask(visitor, key, 'return policy')).text, /unboxing/);
  await owner.post(`/api/parties/chat/${th.id}/status`, { status: 'closed' });
  assert.equal((await ask(visitor, key, 'hi')).status, 400);
});
