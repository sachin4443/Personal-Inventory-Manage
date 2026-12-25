'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Client } = require('pg');

const DB = {
  host: process.env.TEST_DB_HOST || 'localhost', port: Number(process.env.TEST_DB_PORT || 5432),
  user: process.env.TEST_DB_USER || 'postgres', password: process.env.TEST_DB_PASSWORD || 'testpw', database: process.env.TEST_DB_NAME || 'sh_test'
};

async function freshDb() {
  const c = new Client({ ...DB, database: 'postgres' });
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS "${DB.database}" WITH (FORCE)`);
  await c.end();
}

/** strictAuth: keep the default that quick shop sign-ups confirm their email with a code (tests of that rule);
    other tests make accounts the quick way and are about other things. */
async function startServer(extra = {}) {
  const strict = !!extra.strictAuth; extra = { ...extra }; delete extra.strictAuth;
  await freshDb();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-test-'));
  Object.assign(process.env, {
    SH_CONFIG: path.join(dataDir, 'none.env'), DB_HOST: DB.host, DB_PORT: String(DB.port), DB_USER: DB.user, DB_PASSWORD: DB.password,
    DB_NAME: DB.database, DATA_DIR: dataDir, MAIL_TRANSPORT: 'memory', PUBLIC_URL: 'http://localhost', SCHEDULER: 'false', ...extra
  });
  const { boot } = require('../src/index');
  const { cfg, app } = await boot();
  if (!strict) await require('../src/services/settings').set('auth', { verifySignup: false });
  require('../src/services/authguard').reset();
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const mailer = require('../src/services/mailer');
  const db = require('../src/db');
  return {
    cfg, base, dataDir, mailer, db,
    async stop() { await new Promise((r) => server.close(r)); await db.close(); require('../src/middleware').resetLimits(); }
  };
}

/** A browser-like client with its own cookie jar. */
class Client2 {
  constructor(base) { this.base = base; this.cookie = ''; this.td = ''; this.business = null; }
  async req(method, url, body, opts = {}) {
    const headers = { 'X-SH': '1', ...(opts.headers || {}) };
    const jar = [this.cookie, this.td].filter(Boolean).join('; ');
    if (jar) headers.Cookie = jar;
    if (this.business) headers['X-Business'] = String(this.business);
    let payload;
    if (body instanceof FormData) payload = body;
    else if (typeof body === 'string') { payload = body; headers['Content-Type'] = 'text/csv'; }
    else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
    if (opts.noCsrf) delete headers['X-SH'];
    const res = await fetch(this.base + url, { method, headers, body: payload });
    for (const sc of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
      const m = /^sh_session=([^;]*)/.exec(sc); if (m) this.cookie = m[1] ? `sh_session=${m[1]}` : '';
      const t = /^sh_td=([^;]*)/.exec(sc); if (t) this.td = t[1] ? `sh_td=${t[1]}` : ''; // trusted device (PIN unlock)
    }
    const type = res.headers.get('content-type') || '';
    if (opts.raw) return { status: res.status, type, buf: Buffer.from(await res.arrayBuffer()), headers: res.headers };
    const json = type.includes('json') ? await res.json() : { text: await res.text() };
    return { status: res.status, ...json };
  }
  get(u, o) { return this.req('GET', u, undefined, o); }
  post(u, b, o) { return this.req('POST', u, b, o); }
  put(u, b, o) { return this.req('PUT', u, b, o); }
  del(u, b, o) { return this.req('DELETE', u, b, o); }
}

function lastCode(mailer, email) {
  for (let i = mailer.outbox.length - 1; i >= 0; i--) {
    const m = mailer.outbox[i];
    if (m.to === email && m.kind === 'otp') { const x = /verification code is (\d{6})/.exec(m.text); if (x) return x[1]; }
  }
  return null;
}

/** Registers (or signs in) through the real OTP flow. */
async function register(srv, client, email, name, businessName) {
  const s = await client.post('/api/auth/otp/send', { email, purpose: 'register', name, businessName, consent: true });
  if (!s.ok) throw new Error('otp send failed: ' + JSON.stringify(s));
  const v = await client.post('/api/auth/otp/verify', { email, purpose: 'register', code: lastCode(srv.mailer, email) });
  if (!v.ok) throw new Error('otp verify failed: ' + JSON.stringify(v));
  return v.data;
}

module.exports = { startServer, Client2, lastCode, register, DB };
