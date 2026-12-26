'use strict';
/* Price guides (Reference Library): the books and their pages for signed-in users only (unless Admin makes them public),
   search, contents, the strict price-row reader (it never quotes a misread row), the assistant quoting a guide
   estimate with the book and page (rule answer and AI answer), and the Admin switches. Uses the real book files. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');
const library = require('../src/services/library');

let srv; let owner; let cust; let visitor;
const SLUG = 'guide-coins';
test.before(async () => {
  srv = await startServer();
  owner = new Client2(srv.base);
  await register(srv, owner, 'guide@example.com', 'Arun', 'Guide Coins');
  assert.equal((await owner.put('/api/business', { name: 'Guide Coins', shopSlug: SLUG, shopEnabled: true })).ok, true);
  cust = new Client2(srv.base);
  assert.equal((await cust.post('/api/auth/customer/register', { email: 'guidecust@example.com', name: 'Kiran', phone: '9876500071' })).ok, true);
  visitor = new Client2(srv.base);
});
test.after(() => { require('../src/services/agent').setClaudeFactory(null); return srv.stop(); });
test.beforeEach(() => require('../src/middleware').resetLimits());

test('the price-row reader only keeps rows that read cleanly', () => {
  const carry = {};
  const rows = library.rowsOf([
    'VICTORIA QUEEN - 1/12 ANNA',
    'ICB | Year | Remarks F VF XF UNC Rarity Mint',
    '003 | 1862 | 100 150 400 2000 C Calcutta',
    '| 1863 | 400 150 700 2500 S Bombay', // goes down from F to VF: a misread, dropped
    'Size 1874-76 : 17.50-18.0mm', // a description, not a row
    '(1882, 1883, 1885, 1886, 1887)', // a list of years, not prices
    '1875 5K 10K 20K 40K R Calcutta'
  ].join('\n'), carry, { from: 1835, to: 1947, fixedCols: true });
  assert.deepEqual(rows.map((r) => [r.year, ...r.prices, r.mint]), [[1862, 100, 150, 400, 2000, 'Calcutta'], [1875, 5000, 10000, 20000, 40000, 'Calcutta']]);
  assert.equal(library.rowText(rows[0]), 'VICTORIA QUEEN - 1/12 ANNA, 1862 (Calcutta): F ₹100 · VF ₹150 · XF ₹400 · UNC ₹2,000 · rarity C');
  assert.equal(library.norm('One Quarter Anna two annas ½ pice'), '1/4 anna 2 anna 1/2 pice');
});

test('both books are on the server, with contents, search and price rows', () => {
  const b = library.books();
  assert.deepEqual(b.map((x) => x.id), ['british-india', 'republic-india']);
  assert.ok(b[0].pages >= 90 && b[1].pages >= 120, JSON.stringify(b));
  assert.ok(b.every((x) => x.series === '369 Numis Price Guide'));
  const c = library.contents('british-india');
  assert.ok(c.some((x) => x.heads.includes('VICTORIA QUEEN - 1/12 ANNA') && x.page === 4), 'the 1/12 anna page is in the contents');
  const s = library.search('1/12 anna victoria 1862');
  assert.equal(s[0].book, 'british-india'); assert.equal(s[0].page, 4);
  assert.ok(library.search('george vi one rupee 1947').slice(0, 3).some((x) => x.page === 36));
  assert.ok(library.search('25 paise').every((x) => x.book === 'republic-india' || x.score < library.search('25 paise')[0].score), 'paise is Republic India first');
  const g = library.priceLookup('price of george vi one rupee 1947');
  assert.equal(g.rows[0].page, 36); assert.deepEqual(g.rows[0].prices, [100, 150, 400, 1000]);
  assert.equal(library.priceLookup('1/2 rupee 1954').rows[0].book, 'republic-india');
  assert.equal(library.pageFile('british-india', 1).endsWith('cover.webp'), true, 'page 1 is the 369 Numis cover');
  assert.equal(library.pageFile('british-india', 999), null); assert.equal(library.pageFile('../etc', 2), null);
});

test('only signed-in users read the guides, unless Admin makes them public', async () => {
  assert.equal((await visitor.get('/api/library')).status, 401);
  assert.equal((await visitor.get('/api/library/british-india/page/4')).status, 401);
  const l = await cust.get('/api/library');
  assert.equal(l.ok, true); assert.equal(l.data.books.length, 2); assert.match(l.data.credit, /Used with permission/);
  const page = await fetch(srv.base + '/api/library/british-india/page/4', { headers: { cookie: cust.cookie } });
  assert.equal(page.status, 200); assert.equal(page.headers.get('content-type'), 'image/webp');
  assert.match(page.headers.get('cache-control'), /^private/); assert.equal(page.headers.get('x-robots-tag'), 'noindex');
  assert.ok((await page.arrayBuffer()).byteLength > 20_000);
  assert.equal((await cust.get('/api/library/british-india/page/0')).status, 404);
  assert.equal((await cust.get('/api/library/nope/page/2')).status, 404);
  const s = await cust.get('/api/library/search?q=' + encodeURIComponent('edward vii 1/12 anna') + '&book=british-india');
  assert.equal(s.data.results[0].page, 7);
  assert.ok((await cust.get('/api/library/republic-india/contents')).data.contents.length > 10);
  // public: anyone; off: nobody
  const base = (await owner.get('/api/admin/assistant')).data;
  assert.deepEqual({ ...base.library, books: undefined }, { enabled: true, public: false, chat: true, books: undefined });
  assert.equal((await owner.put('/api/admin/assistant/settings', { ai: true, whatsapp: '', library: { enabled: true, public: true, chat: true } })).ok, true);
  assert.equal((await visitor.get('/api/library')).ok, true);
  assert.equal((await visitor.get('/api/settings/public')).data.library.public, true);
  assert.equal((await owner.put('/api/admin/assistant/settings', { ai: true, whatsapp: '', library: { enabled: false, public: true, chat: true } })).ok, true);
  assert.equal((await cust.get('/api/library')).status, 404);
  assert.equal((await owner.put('/api/admin/assistant/settings', { ai: true, whatsapp: '', library: { enabled: true, public: false, chat: true } })).ok, true);
});

async function open(client) {
  const s = await client.post(`/api/chat/${SLUG}/start`, { lang: 'en' });
  assert.equal(s.ok, true, JSON.stringify(s));
  return s.data.key;
}
const ask = async (client, key, text) => {
  const r = await client.post('/api/chat/thread/messages', { text }, { headers: { 'x-chat-key': key } });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data.messages[r.data.messages.length - 1];
};

test('the assistant answers price questions from the guide, with the book and page', async () => {
  await owner.put('/api/admin/assistant/settings', { ai: false, whatsapp: '', library: { enabled: true, public: false, chat: true } });
  const key = await open(visitor);
  let m = await ask(visitor, key, 'What is the price of a George VI one rupee 1947?');
  assert.match(m.text, /369 Numis Price Guide \(British India Coins, page 36\)/);
  assert.match(m.text, /F ₹100 · VF ₹150 · XF ₹400 · UNC ₹1,000/);
  assert.match(m.text, /depends on its condition/);
  assert.ok(!/Indian Coinage|Reddappa/i.test(m.text), 'the chat names the 369 Numis guide');
  assert.ok(m.links.some((l) => l.href === '/library/british-india?p=36'), JSON.stringify(m.links));
  // Hinglish
  m = await ask(visitor, key, '1950 one anna ka rate kitna hai');
  assert.match(m.text, /369 Numis Price Guide se \(Republic India Coins, page 20\)/);
  // no clean row: the page is pointed to, no numbers are made up
  m = await ask(visitor, key, 'price of 1 rupee 1975');
  assert.match(m.text, /page \d+ of Republic India Coins/); assert.ok(!/₹/.test(m.text));
  // not a coin question: the guide stays out of it
  m = await ask(visitor, key, 'what are the delivery charges?');
  assert.ok(!/Price Guide/.test(m.text));
  // the guide switched off for the assistant
  await owner.put('/api/admin/assistant/settings', { ai: false, whatsapp: '', library: { enabled: true, public: false, chat: false } });
  m = await ask(visitor, key, 'What is the price of a George VI one rupee 1947?');
  assert.ok(!/Price Guide/.test(m.text));
  await owner.put('/api/admin/assistant/settings', { ai: true, whatsapp: '', library: { enabled: true, public: false, chat: true } });
});

test('an AI reply may quote the guide, but not a price that is not in it', async () => {
  const agent = require('../src/services/agent');
  assert.equal((await owner.put('/api/admin/agent', { apiKey: 'sk-ant-api03-' + 'z'.repeat(30), model: 'claude-opus-5-5', effort: 'low' })).ok, true);
  let next = null; let seen = '';
  agent.setClaudeFactory(() => ({ beta: { messages: { create: async (p) => { seen = p.messages[0].content + '\n' + JSON.stringify(p.system); return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(next) }] }; } } } }));
  const key = await open(visitor);
  next = { reply: 'In the 369 Numis Price Guide (British India Coins, page 36), a 1947 George VI rupee from Lahore is ₹100 in F and ₹1,000 in UNC.', source: 'guide', product_ids: [], confidence: 0.9, handoff: false, scope: 'in' };
  let m = await ask(visitor, key, 'How much is a 1947 George VI one rupee worth?');
  assert.equal(m.text, next.reply);
  assert.match(seen, /PRICE GUIDE/); assert.match(seen, /GEORGE VI - ONE RUPEE, 1947/);
  assert.ok(m.links.some((l) => l.href === '/library/british-india?p=36'));
  // a price that is not in the guide: thrown away, the checked rule answer is used
  next = { reply: 'A 1947 George VI rupee is worth ₹7,777.', source: 'guide', product_ids: [], confidence: 0.9, handoff: false, scope: 'in' };
  m = await ask(visitor, key, 'How much is a 1947 George VI one rupee worth now?');
  assert.ok(!/7,777/.test(m.text)); assert.match(m.text, /UNC ₹1,000/);
  agent.setClaudeFactory(null);
});
