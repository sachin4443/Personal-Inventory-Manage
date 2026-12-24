'use strict';
/* Phase 1 step 12: the accuracy report. Scoring rules on a hand-made set, then the full command against a fake AI. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ev = require('../src/services/aieval');

const F = (field, value, confidence = 0.9, basis = 'read') => ({ field, value, confidence, basis, ref: 0 });

test('matching rules: serials, denominations, years, grades', () => {
  assert.equal(ev.match('serial_no', '12A 345678', '12A345678'), true);
  assert.equal(ev.match('serial_no', '12A 345678', '12A 345679'), false);
  assert.equal(ev.match('denomination', '1 Rupee', 'One Rupee'), true);
  assert.equal(ev.match('denomination', '10 Rupees', 'Rs. 10'), true);
  assert.equal(ev.match('denomination', '10 Rupees', '100 Rupees'), false);
  assert.equal(ev.match('year_series', '1943', '1943'), true);
  assert.equal(ev.match('year_series', '1985-1990', '1987'), true);
  assert.equal(ev.match('year_series', '1985-1990', '1992'), false);
  assert.equal(ev.match('grade', 'XF', 'AU'), true); // one step
  assert.equal(ev.match('grade', 'XF', 'F'), false); // two steps
  assert.equal(ev.match('governor', 'RN Malhotra', 'R.N. Malhotra'), true);
});

test('score: accuracy, coverage, guessing, calibration, exit check', () => {
  const labels = [
    { id: 'a', fields: { country: 'India', serial_no: '12A 345678', mint_mark: '-' }, highlights: ['fancy_serial'] },
    { id: 'b', fields: { country: 'India', serial_no: '5B 000111', mint_mark: 'Bombay' }, highlights: [] },
    { id: 'c', fields: { country: 'Nepal', serial_no: '1', mint_mark: 'Calcutta' }, highlights: null }
  ];
  const answers = {
    a: { out: { fields: [F('country', 'India', 0.99), F('serial_no', '12A345678', 0.95), F('mint_mark', '', 0, 'unknown')], highlights: ['fancy_serial'] } },
    b: { out: { fields: [F('country', 'India', 0.99), F('serial_no', '5B 000112', 0.95), F('mint_mark', 'Calcutta', 0.4, 'inferred')], highlights: ['star'] } },
    c: { out: null, error: 'timeout' }
  };
  const s = ev.score(labels, answers, { minItems: 3 });
  const f = Object.fromEntries(s.fields.map((x) => [x.field, x]));
  assert.equal(s.failedReads, 1);
  assert.deepEqual([f.country.correct, f.country.answered, f.country.labelled, f.country.accuracy, f.country.coverage], [2, 2, 3, 100, 66.7]);
  assert.deepEqual([f.serial_no.correct, f.serial_no.wrong], [1, 1]);
  // mint mark: a says unknown on an item with none (good), b guessed wrong, c unknown → guessing 1 of 2
  assert.deepEqual([f.mint_mark.abstained, f.mint_mark.wrong, f.mint_mark.guessRate, f.mint_mark.verdict], [2, 1, 50, 'fail']);
  assert.deepEqual([f.fancy_serial.correct, f.star.wrong], [1, 1]);
  // high-confidence: country ×2 right, serial 1 right 1 wrong → 3/4 = 75% → calibration fails
  assert.equal(s.calibration.high, 4); assert.equal(s.calibration.highAccuracy, 75); assert.equal(s.calibration.pass, false);
  assert.equal(s.exit.pass, false); assert.ok(s.exit.failing.includes('high-confidence calibration'));
  const md = ev.markdown(s, { setName: 't', date: '2026-12-24', model: 'm', provider: 'gemini', promptVersion: 'item-read-v1', refs: 0 });
  assert.match(md, /Exit check 1: \*\*FAIL\*\*/); assert.match(md, /\| Country \| 3 \| 2 \| 2 \| 0 \| 1 \| 100% \| 66\.7% /);
  assert.match(ev.csv(s), /^id,error,/);
  // a perfect run on too small a set still does not pass the exit check
  const ok = ev.score([labels[0]], { a: { out: { fields: [F('country', 'India', 0.99), F('serial_no', '12A345678', 0.95)], highlights: ['fancy_serial'] } } });
  assert.equal(ok.exit.pass, false); assert.equal(ok.exit.tooSmall, true);
  assert.equal(ev.score([labels[0]], { a: { out: { fields: [F('country', 'India', 0.99), F('serial_no', '12A345678', 0.95)], highlights: ['fancy_serial'] } } }, { minItems: 1 }).exit.pass, true);
});

test('labels.csv: quoted values, missing photos reported', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aieval-'));
  fs.writeFileSync(path.join(dir, 'a.jpg'), 'x');
  fs.writeFileSync(path.join(dir, 'labels.csv'), '\uFEFFid,front,back,country,denomination,highlights\nA1,a.jpg,,"India, British",1 Rupee,star;fancy serial\nA2,missing.jpg,,India,,-\n');
  const set = ev.loadSet(dir);
  assert.equal(set.items.length, 1); assert.equal(set.items[0].fields.country, 'India, British');
  assert.deepEqual(set.items[0].highlights, ['star', 'fancy_serial']);
  assert.match(set.problems[0], /A2.*missing\.jpg/);
});

test('command: runs the set through the AI, caches answers, writes the report', async () => {
  const { startServer, Client2, register } = require('./helpers');
  const http = require('http');
  let calls = 0;
  const fake = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
      calls++;
      const out = { fields: [F('country', 'India', 0.97), F('denomination', '1 Rupee', 0.95), F('item_type', 'banknote', 0.99)], defects: [], highlights: [], doubt: '' };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }));
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${fake.address().port}`;
  const srv = await startServer({ GEMINI_BASE: base, OPENAI_BASE: base });
  try {
    const owner = new Client2(srv.base); await register(srv, owner, 'ev@example.com', 'Esha', 'Eval Shop');
    await owner.put('/api/admin/agent', { geminiKey: 'AIzaSy' + 'e'.repeat(33), geminiModel: 'gemini-2.5-flash', order: ['gemini', 'claude', 'openai'] });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aieval-run-'));
    for (const n of ['1', '2']) fs.writeFileSync(path.join(dir, `n${n}.jpg`), Buffer.from([0xFF, 0xD8, 0xFF, 0xD9]));
    fs.writeFileSync(path.join(dir, 'labels.csv'), 'id,front,item_type,country,denomination\nN1,n1.jpg,banknote,India,One Rupee\nN2,n2.jpg,banknote,Nepal,1 Rupee\n');
    const set = ev.loadSet(dir);
    const cacheFile = path.join(dir, 'answers.json');
    const r = await ev.run(set, { cacheFile, businessId: owner.business });
    assert.equal(calls, 2);
    const s = ev.score(set.items, r.answers);
    const f = Object.fromEntries(s.fields.map((x) => [x.field, x]));
    assert.equal(f.country.accuracy, 50); assert.equal(f.denomination.accuracy, 100);
    await ev.run(set, { cacheFile }); // cached: no new AI calls
    assert.equal(calls, 2);
    const u = await srv.db.one(`SELECT count(*)::int AS n FROM ai_usage WHERE feature = 'ai_eval'`);
    assert.equal(u.n, 2, 'logged as AI usage');
  } finally { await srv.stop(); fake.closeAllConnections(); fake.close(); }
});
