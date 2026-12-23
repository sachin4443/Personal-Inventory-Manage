'use strict';
const fs = require('fs');
const path = require('path');
const { Pool, Client, types } = require('pg');

types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v))); // numeric → number
types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10))); // bigint → number (ids are far below 2^53)
types.setTypeParser(1082, (v) => v); // date → 'YYYY-MM-DD' string

let pool = null;

function init(dbCfg) {
  pool = new Pool({ ...dbCfg, idleTimeoutMillis: 300000, connectionTimeoutMillis: 10000 });
  pool.on('error', (e) => console.error('[db] idle client error', e.message));
  return pool;
}

const monitor = require('./services/monitor');
// every query is timed; slow ones show in Admin → System (only the SQL text, never the values)
async function timed(run, text) {
  const t = process.hrtime.bigint();
  try { return await run(); } finally { monitor.sql(text, Number(process.hrtime.bigint() - t) / 1e6); }
}
const q = (text, params) => timed(() => pool.query(text, params), text);
const one = async (text, params) => (await q(text, params)).rows[0] || null;
const many = async (text, params) => (await q(text, params)).rows;

/** Runs fn(client) in a transaction. client has q/one/many helpers. */
async function tx(fn) {
  const client = await pool.connect();
  const c = {
    q: (t, p) => client.query(t, p),
    one: async (t, p) => (await client.query(t, p)).rows[0] || null,
    many: async (t, p) => (await client.query(t, p)).rows
  };
  try {
    await client.query('BEGIN');
    const r = await fn(c);
    await client.query('COMMIT');
    return r;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (ignore) { /* ignore */ }
    throw e;
  } finally {
    client.release();
  }
}

/** Creates the database if it does not exist (connects to the "postgres" maintenance database). */
async function ensureDatabase(dbCfg) {
  const probe = new Client({ ...dbCfg, connectionTimeoutMillis: 10000 });
  try {
    await probe.connect();
    await probe.end();
    return false;
  } catch (e) {
    if (e.code !== '3D000') throw e; // 3D000 = database does not exist
  }
  const admin = new Client({ ...dbCfg, database: 'postgres', connectionTimeoutMillis: 10000 });
  await admin.connect();
  try {
    const name = String(dbCfg.database).replace(/"/g, '""');
    await admin.query(`CREATE DATABASE "${name}" ENCODING 'UTF8' TEMPLATE template0`);
  } finally {
    await admin.end();
  }
  return true;
}

async function migrate() {
  await q(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const dir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const done = new Set((await many('SELECT name FROM schema_migrations')).map((r) => r.name));
  const applied = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    await tx(async (c) => {
      await c.q(sql);
      await c.q('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
    });
    applied.push(f);
  }
  return applied;
}

async function close() { if (pool) await pool.end(); pool = null; }

module.exports = { init, q, one, many, tx, ensureDatabase, migrate, close, get pool() { return pool; } };
