'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, Client2, register } = require('./helpers');
const db = require('../src/db');

let srv;
test.before(async () => { srv = await startServer(); await register(srv, new Client2(srv.base), 'admin@example.com', 'Admin', 'Shop'); });
test.after(async () => { await srv.stop(); });

async function signUp(email, remember) {
  const res = await fetch(srv.base + '/api/auth/customer/register', {
    method: 'POST',
    headers: { 'X-SH': '1', 'Content-Type': 'application/json', ...(remember ? { 'X-Remember': '1' } : {}) },
    body: JSON.stringify({ email, name: 'Buyer', phone: '9876500000', pin: '4826' })
  });
  assert.equal(res.status, 200);
  const sc = res.headers.get('set-cookie');
  const c = new Client2(srv.base); c.cookie = /sh_session=[^;]*/.exec(sc)[0];
  return { sc, c };
}

test('without "Keep me signed in": session cookie, ends after time without use', async () => {
  const { sc, c } = await signUp('a@example.com', false);
  assert.doesNotMatch(sc, /Max-Age/i, 'browser drops it when closed');
  assert.ok((await c.get('/api/auth/me')).data.user, 'signed in');
  // 40 minutes without use (default limit 30)
  await db.q("UPDATE sessions SET last_seen_at = now() - interval '40 minutes' WHERE remember = false");
  assert.equal((await c.get('/api/auth/me')).data.user, null, 'signed out');
});

test('with "Keep me signed in": lasting cookie, survives a long pause', async () => {
  const { sc, c } = await signUp('b@example.com', true);
  assert.match(sc, /Max-Age=\d+/);
  await db.q("UPDATE sessions SET last_seen_at = now() - interval '3 days' WHERE remember = true AND user_id = (SELECT id FROM users WHERE email = 'b@example.com')");
  assert.ok((await c.get('/api/auth/me')).data.user, 'signed in');
});

test('the admin can change the time limit', async () => {
  const { c } = await signUp('c@example.com', false);
  await db.q("UPDATE sessions SET last_seen_at = now() - interval '40 minutes' WHERE user_id = (SELECT id FROM users WHERE email = 'c@example.com')");
  const settings = require('../src/services/settings');
  await settings.set('auth', { idleMinutes: 120 });
  assert.ok((await c.get('/api/auth/me')).data.user, 'signed in');
});
