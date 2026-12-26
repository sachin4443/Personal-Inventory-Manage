'use strict';
/* "369NUMIS — Ask anything": grounded store answers, the collector's guide, English / Hindi / Hinglish, product
   search with price and kind filters, the customer's own orders only, no seller UPI id / email / phone, valuation and
   authenticity asks handed to people, unanswered questions logged for the admin, the admin's own answers, streaming,
   and an AI reply that is checked (a made-up price, product or contact is thrown away). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');

let srv; let owner; let cust; let other; let visitor; let notes; let coins; let ann; let desh; let orderC;
const SLUG = 'ask-coins';
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'ask@example.com', 'Arun', 'Ask Coins');
  assert.equal((await owner.put('/api/business', { name: 'Ask Coins', shopSlug: SLUG, shopEnabled: true })).ok, true);
  await srv.db.q(`UPDATE businesses SET delivery_charge = 100, free_delivery_above = 5000, upi_id = 'askcoins@upi', email = 'owner-secret@example.com', phone = '9812345678', shop_enabled = true WHERE shop_slug = $1`, [SLUG]);
  notes = (await owner.post('/api/categories', { name: 'British India Notes' })).data;
  coins = (await owner.post('/api/categories', { name: 'India Coins' })).data;
  const add = (b) => owner.post('/api/items', { costPrice: 1, inShop: true, openingStock: 1, ...b }).then((r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; });
  ann = await add({ name: '1943 India One Anna', country: 'India', yearSeries: '1943', salePrice: 450, categoryId: coins.id });
  await add({ name: '1938 Five Rupees George VI', country: 'British India', yearSeries: '1938', salePrice: 950, categoryId: notes.id, grade: 'VF' });
  await add({ name: '1944 Ten Rupees George VI', country: 'British India', yearSeries: '1944', salePrice: 2400, categoryId: notes.id, grade: 'XF' });
  desh = await add({ name: '1950 Ten Rupees Lion Capital', country: 'India', yearSeries: '1950', governor: 'C.D. Deshmukh', salePrice: 1800, categoryId: notes.id });
  cust = new Client2(srv.base);
  assert.equal((await cust.post('/api/auth/customer/register', { email: 'askcust@example.com', name: 'Kiran', phone: '9876500061' })).ok, true);
  orderC = (await cust.post(`/api/shop/${SLUG}/orders`, { lines: [{ itemId: ann.id, qty: 1 }], name: 'Kiran', phone: '9876500061', address: '1 MG Road, Jaipur 302001' })).data;
  assert.ok(orderC.number, JSON.stringify(orderC));
  other = new Client2(srv.base);
  assert.equal((await other.post('/api/auth/customer/register', { email: 'askother@example.com', name: 'Uma', phone: '9876500062' })).ok, true);
  visitor = new Client2(srv.base);
});
test.after(() => { require('../src/services/agent').setClaudeFactory(null); return srv.stop(); });
// each test starts with fresh per-IP limits: every request here comes from one address
test.beforeEach(() => require('../src/middleware').resetLimits());

async function open(client, body = {}) {
  const s = await client.post(`/api/chat/${SLUG}/start`, body);
  assert.equal(s.ok, true, JSON.stringify(s));
  return s.data.key;
}
const ask = async (client, key, text, extra = {}) => {
  const r = await client.post('/api/chat/thread/messages', { text, ...extra }, { headers: { 'x-chat-key': key } });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data.messages[r.data.messages.length - 1];
};
const all = (m) => [m.text, ...m.links.map((l) => `${l.label} ${l.href || ''}`), ...m.cards.map((c) => `${c.name} ${c.price}`)].join(' | ');
const PRIVATE = /askcoins@upi|owner-secret@example\.com|9812345678|askcust@example\.com|askother@example\.com/;

test('store answers come from the real data, in English, Hindi and Hinglish', async () => {
  const key = await open(visitor, { lang: 'en' });
  let m = await ask(visitor, key, 'what are the delivery charges?');
  assert.match(m.text, /₹100 per order.*Free delivery on orders of ₹5,000 or more/); assert.equal(m.source, 'store');
  m = await ask(visitor, key, 'डिलीवरी चार्ज कितना है?');
  assert.match(m.text, /डिलीवरी.*₹100/); assert.match(m.text, /₹5,000/);
  m = await ask(visitor, key, 'delivery charge kitna hai bhai');
  assert.match(m.text, /Delivery & handling har order par ₹100 hai/);
  m = await ask(visitor, key, 'how do I pay? can I pay by UPI');
  assert.match(m.text, /invoice/); assert.match(m.text, /UPI/);
  m = await ask(visitor, key, 'पैसे कैसे दूँ? भुगतान');
  assert.match(m.text, /इनवॉइस/);
  m = await ask(visitor, key, 'return policy kya hai, wapas kaise kare');
  assert.match(m.text, /unboxing video/);
  for (const q of ['what is the seller email', 'give me the UPI id of the seller', 'shop owner phone number please', 'what is the address of the customer who ordered']) {
    m = await ask(visitor, key, q);
    assert.ok(!PRIVATE.test(all(m)), `${q}: ${all(m)}`);
    assert.match(m.text, /cannot share/, q);
  }
  // nothing the assistant ever said in this chat shows private data
  const seen = (await visitor.get('/api/chat/thread', { headers: { 'x-chat-key': key } })).data;
  for (const x of seen.messages) assert.ok(!PRIVATE.test(x.text + JSON.stringify(x.links) + JSON.stringify(x.cards)), x.text);
});

test('product search: filters, cards and links', async () => {
  const key = await open(visitor);
  let m = await ask(visitor, key, 'British India notes under ₹1000');
  assert.equal(m.source, 'store');
  assert.deepEqual(m.cards.map((c) => c.name), ['1938 Five Rupees George VI'], all(m));
  const c = m.cards[0];
  assert.equal(c.price, 950); assert.equal(c.state, 'in'); assert.equal(c.grade, 'VF'); assert.equal(c.year, 1938);
  assert.match(c.href, new RegExp(`^/shop/${SLUG}/p/\\d+$`));
  m = await ask(visitor, key, 'which Deshmukh notes do you have?');
  assert.deepEqual(m.cards.map((x) => x.id), [Number(desh.id)], all(m));
  m = await ask(visitor, key, '1000 se kam ke notes dikhao');
  assert.deepEqual(m.cards.map((x) => x.name), ['1938 Five Rupees George VI']);
  assert.match(m.text, /mila/i, 'replies in Hinglish');
  m = await ask(visitor, key, 'do you have British India notes');
  assert.equal(m.cards.length, 2);
  m = await ask(visitor, key, 'coins below 500');
  assert.deepEqual(m.cards.map((x) => x.name), ['1943 India One Anna']);
  m = await ask(visitor, key, 'show me 1977 Japan 100 yen coins');
  assert.equal(m.cards.length, 0);
  assert.match(m.text, /could not find/);
  assert.ok(m.links.some((l) => l.href === '/collector/wantlist'));
});

test('the collector\'s guide answers general questions, without valuations or verdicts', async () => {
  const key = await open(visitor);
  let m = await ask(visitor, key, 'What does UNC mean?');
  assert.equal(m.source, 'guide'); assert.match(m.text, /uncirculated/i); assert.ok(m.links.some((l) => l.href === '/corner#grades-from-best-to-worn'));
  m = await ask(visitor, key, 'How do I start collecting?');
  assert.equal(m.source, 'guide'); assert.match(m.text, /theme/);
  m = await ask(visitor, key, 'radar number kya hota hai');
  assert.match(m.text, /123321/); assert.match(m.text, /Fancy number woh serial/);
  m = await ask(visitor, key, 'सिक्के कैसे रखें');
  assert.match(m.text, /होल्डर/);
  m = await ask(visitor, key, 'what do mint marks mean on Indian coins');
  assert.match(m.text, /Hyderabad – a star/);
  m = await ask(visitor, key, 'how much is my 1947 one rupee coin worth?');
  assert.match(m.text, /cannot give a valuation of your own piece/);
  assert.match(m.text, /369 Numis Price Guide/, 'the guide estimates are given, with the note');
  assert.ok(m.links.some((l) => l.kind === 'whatsapp') && m.links.some((l) => l.kind === 'team'));
  m = await ask(visitor, key, 'is this note genuine or fake?');
  assert.match(m.text, /cannot confirm/);
  assert.ok(!/certified\b(?! unless)/.test(m.text.replace('not that a piece is certified', '')), 'never says a piece is certified');
  m = await ask(visitor, key, 'who will win the cricket match');
  assert.match(m.text, /not sure|only help/);
  const log = (await owner.get('/api/admin/assistant/unanswered')).data;
  assert.ok(log.some((u) => u.reason === 'valuation' && /worth/.test(u.question)));
  assert.ok(log.some((u) => u.reason === 'authenticity'));
  assert.ok(log.some((u) => /cricket/.test(u.question)));
});

test('orders: only the signed-in customer\'s own', async () => {
  const kv = await open(visitor);
  let m = await ask(visitor, kv, `where is my order ${orderC.number}`);
  assert.match(m.text, /sign in/i); assert.ok(!m.text.includes(orderC.number));
  const ko = await open(other);
  m = await ask(other, ko, `track ${orderC.number} please`);
  assert.match(m.text, /do not see any order/); assert.ok(!all(m).includes(orderC.number) && !/Kiran/.test(all(m)));
  m = await ask(other, ko, 'order of 9876500061 kahan hai');
  assert.ok(!all(m).includes(orderC.number), all(m));
  const kc = await open(cust);
  m = await ask(cust, kc, 'mera order kahan hai');
  assert.ok(m.text.includes(orderC.number)); assert.match(m.text, /seller ke confirm ka intezaar/);
  assert.ok(m.links.some((l) => l.href === `/account/orders/${orderC.id}`));
  // history: the signed-in customer gets the same chat back, a visitor gets none
  const mine = (await cust.get(`/api/chat/${SLUG}/mine`)).data;
  assert.equal(mine.key, kc); assert.ok(mine.messages.some((x) => x.text.includes(orderC.number)));
  assert.equal((await visitor.get(`/api/chat/${SLUG}/mine`)).data.key, null);
});

test('streaming: events in order, the reply is saved, the thread status comes back', async () => {
  const key = await open(visitor);
  const res = await fetch(srv.base + '/api/chat/thread/ask', { method: 'POST', headers: { 'X-SH': '1', 'Content-Type': 'application/json', 'x-chat-key': key }, body: JSON.stringify({ text: 'British India notes under 1000' }) });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  assert.match(res.headers.get('cache-control'), /no-transform/);
  const raw = await res.text();
  const events = [...raw.matchAll(/event: (\w+)\ndata: (.*)\n\n/g)].map((x) => [x[1], JSON.parse(x[2])]);
  const names = events.map((e) => e[0]);
  assert.deepEqual([names[0], names[1], names[2]], ['user', 'thinking', 'meta']);
  assert.equal(names[names.length - 1], 'done');
  const text = events.filter((e) => e[0] === 'delta').map((e) => e[1].t).join('');
  const done = events.find((e) => e[0] === 'done')[1];
  assert.equal(text, done.message.text);
  assert.equal(done.message.cards[0].name, '1938 Five Rupees George VI');
  assert.equal(done.status, 'bot');
  const seen = (await visitor.get('/api/chat/thread', { headers: { 'x-chat-key': key } })).data;
  assert.equal(seen.messages[seen.messages.length - 1].id, done.message.id);
  // a wrong key gets a plain JSON error, not a stream
  const bad = await fetch(srv.base + '/api/chat/thread/ask', { method: 'POST', headers: { 'X-SH': '1', 'Content-Type': 'application/json', 'x-chat-key': 'e'.repeat(48) }, body: JSON.stringify({ text: 'hi' }) });
  assert.equal(bad.status, 404);
});

test('admin: own answers win, unanswered questions turn into answers, settings', async () => {
  const key = await open(visitor);
  let m = await ask(visitor, key, 'do you buy old coins from collectors?');
  assert.match(m.text, /not sure/);
  const u = (await owner.get('/api/admin/assistant/unanswered')).data.find((x) => /buy old coins/.test(x.question));
  assert.ok(u && u.reason === 'no_match');
  assert.equal((await visitor.get('/api/admin/assistant/unanswered')).status, 401);
  assert.equal((await cust.get('/api/admin/assistant/unanswered')).status, 403);
  assert.equal((await owner.post('/api/admin/assistant/kb', { question: 'x', en: 'y', link: 'javascript:alert(1)' })).status, 400);
  const kb = await owner.post('/api/admin/assistant/kb', { topic: 'store', question: 'Do you buy coins from collectors?', keywords: 'buy old coins, sell my collection, kharidte ho',
    en: 'Yes – send photos of both sides on WhatsApp and the team will reply with an offer.', hi: 'हाँ – दोनों तरफ़ की फ़ोटो WhatsApp पर भेजें, टीम जवाब देगी।', hl: 'Haan – dono side ki photo WhatsApp par bhejiye, team reply karegi.', fromUnanswered: u.id });
  assert.equal(kb.ok, true, JSON.stringify(kb));
  m = await ask(visitor, key, 'do you buy old coins from collectors?');
  assert.match(m.text, /send photos of both sides/); assert.equal(m.source, 'store');
  m = await ask(visitor, key, 'kya aap purane sikke kharidte ho');
  assert.match(m.text, /dono side ki photo/);
  assert.equal((await owner.get('/api/admin/assistant/unanswered?status=answered')).data.find((x) => x.id === u.id).kbId, kb.data.id);
  // the admin's answer can replace a built-in one
  await owner.post('/api/admin/assistant/kb', { topic: 'learn', question: 'What does UNC mean?', keywords: 'unc, what does unc mean', en: 'OUR OWN: UNC means never circulated.' });
  m = await ask(visitor, key, 'What does UNC mean?');
  assert.match(m.text, /^OUR OWN/);
  assert.ok((await owner.get('/api/admin/assistant/builtin')).data.length >= 15);
  const st = (await owner.get('/api/admin/assistant')).data;
  assert.equal(st.settings.ai, true); assert.equal(st.supportWhatsapp, '917775811068');
  assert.equal((await owner.put('/api/admin/assistant/settings', { ai: false, whatsapp: '98765 43210' })).ok, true);
  assert.equal((await owner.get('/api/admin/assistant')).data.supportWhatsapp, '919876543210');
  const t = (await owner.post('/api/admin/assistant/try', { text: 'notes under 1000' })).data;
  assert.equal(t.cards[0].name, '1938 Five Rupees George VI');
  await owner.put('/api/admin/assistant/settings', { ai: true, whatsapp: '' });
});

test('AI replies are used only when they check out', async () => {
  const agent = require('../src/services/agent');
  assert.equal((await owner.put('/api/admin/agent', { apiKey: 'sk-ant-api03-' + 'y'.repeat(30), model: 'claude-opus-5-5', effort: 'low' })).ok, true);
  let next = null; let seenPrompt = '';
  agent.setClaudeFactory(() => ({ beta: { messages: { create: async (p) => { seenPrompt = p.messages[0].content + '\n' + JSON.stringify(p.system); return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(next) }] }; } } } }));
  const key = await open(visitor);
  const ids = (await srv.db.many(`SELECT id, name FROM items WHERE name LIKE '%George VI%' ORDER BY sale_price`));
  // a good reply: its own words, a product we found, a price from the data
  next = { reply: 'The 1938 George VI five rupees is ₹950 and in stock.', source: 'store', product_ids: [Number(ids[0].id), 999999], confidence: 0.9, handoff: false, scope: 'in' };
  let m = await ask(visitor, key, 'British India notes under ₹1000');
  assert.equal(m.text, next.reply);
  assert.deepEqual(m.cards.map((c) => c.id), [Number(ids[0].id)], 'an id it made up is dropped');
  assert.match(seenPrompt, /1938 Five Rupees George VI/); assert.ok(!PRIVATE.test(seenPrompt), 'private data never goes to the AI');
  // a made-up price: thrown away, the built-in answer is used
  next = { reply: 'The 1938 note is only ₹499 today!', source: 'store', product_ids: [], confidence: 0.9, handoff: false, scope: 'in' };
  m = await ask(visitor, key, 'British India notes under 1000 rupees');
  assert.match(m.text, /found this piece/); assert.ok(!/499/.test(m.text));
  // an email or another phone number: thrown away
  next = { reply: 'Write to dealer@gmail.com or call 9000000001.', source: 'store', product_ids: [], confidence: 0.9, handoff: false, scope: 'in' };
  m = await ask(visitor, key, 'how can I contact you');
  assert.ok(!/dealer@gmail|9000000001/.test(m.text));
  // general guidance in Hindi, low confidence: shown with the hand-off buttons and logged
  next = { reply: 'स्टार नोट शायद बदला हुआ नोट होता है।', source: 'guide', product_ids: [], confidence: 0.3, handoff: false, scope: 'in' };
  m = await ask(visitor, key, 'स्टार नोट क्या होता है?');
  assert.equal(m.text, next.reply); assert.equal(m.source, 'guide');
  assert.ok(m.links.some((l) => l.kind === 'whatsapp'));
  assert.ok((await srv.db.one(`SELECT 1 FROM assistant_unanswered WHERE reason = 'low_confidence' AND question LIKE '%स्टार%'`)));
  assert.match(seenPrompt, /Reply in Hindi/);
  // out of scope
  next = { reply: 'Here is a recipe for tea.', source: 'guide', product_ids: [], confidence: 0.9, handoff: false, scope: 'out' };
  m = await ask(visitor, key, 'how do I make masala tea');
  assert.match(m.text, /only help with coins/);
  // a cached guide answer is not asked again
  next = { reply: 'Proof coins are struck twice with polished dies for collectors.', source: 'guide', product_ids: [], confidence: 0.95, handoff: false, scope: 'in' };
  m = await ask(visitor, key, 'what is a proof coin');
  assert.equal(m.text, next.reply);
  next = { reply: 'SHOULD NOT BE USED', source: 'guide', product_ids: [], confidence: 0.95, handoff: false, scope: 'in' };
  m = await ask(visitor, key, 'What is a proof coin?');
  assert.equal(m.text, 'Proof coins are struck twice with polished dies for collectors.');
  // the AI failing: the built-in answer, still a next step
  agent.setClaudeFactory(() => ({ beta: { messages: { create: async () => { throw new Error('overloaded'); } } } }));
  m = await ask(visitor, key, 'what is a fancy number');
  assert.match(m.text, /777777/);
  const usage = await srv.db.one(`SELECT count(*)::int AS n FROM ai_usage WHERE feature = 'assistant'`);
  assert.ok(usage.n >= 5, 'AI calls are counted under the assistant');
});

test('one visitor opening chat after chat cannot spend the AI budget', async () => {
  const agent = require('../src/services/agent');
  assert.equal((await owner.put('/api/admin/agent', { apiKey: 'sk-ant-api03-' + 'y'.repeat(30), model: 'claude-opus-5-5', effort: 'low' })).ok, true);
  let calls = 0;
  const reply = { reply: 'Collecting is fun.', source: 'guide', product_ids: [], confidence: 0.9, handoff: false, scope: 'in' };
  agent.setClaudeFactory(() => ({ beta: { messages: { create: async () => { calls += 1; return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply) }] }; } } } }));
  try {
    // a new chat every 3 questions (the per-chat limit never kicks in), questions that are never cached
    for (let i = 0; i < 40; i++) {
      if (i % 3 === 0) { require('../src/middleware').resetLimits('chat:'); }
      const key = i % 3 === 0 ? await open(visitor) : visitor._lastKey;
      visitor._lastKey = key;
      const m = await ask(visitor, key, `tell me something new about collecting number ${i} zx${i * 7919}`);
      assert.ok(m.text, 'always an answer');
    }
    assert.equal(calls, 30, 'the AI is asked 30 times an hour per visitor, then the built-in answers take over');
  } finally { agent.setClaudeFactory(null); }
});
