'use strict';
/** 369numis server entry point. */
const fs = require('fs');
const path = require('path');
const config = require('./config');
const db = require('./db');
const files = require('./services/files');
const mailer = require('./services/mailer');
const scheduler = require('./services/scheduler');
const agent = require('./services/agent');
const { createApp } = require('./app');
const pkg = require('../package.json');

async function boot(overrides = {}) {
  const cfg = { ...config.load(), ...overrides };
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  files.init(cfg);
  require('./services/backup').init(cfg);
  mailer.init(cfg);
  scheduler.init(cfg);
  agent.init(cfg);
  const created = await db.ensureDatabase(cfg.db);
  if (created) console.log(`[db] created database "${cfg.db.database}"`);
  db.init(cfg.db);
  const applied = await db.migrate();
  if (applied.length) console.log('[db] migrations applied:', applied.join(', '));
  const app = createApp(cfg);
  return { cfg, app };
}

async function main() {
  const { cfg, app } = await boot();
  const server = app.listen(cfg.port, cfg.host, () => {
    console.log(`[${new Date().toISOString()}] 369numis ${pkg.version} listening on http://${cfg.host}:${cfg.port} (public URL ${cfg.publicUrl})`);
  });
  fs.writeFileSync(path.join(cfg.dataDir, 'server.pid'), String(process.pid));
  if (cfg.schedulerEnabled) { scheduler.start(cfg); require('./services/monitor').start(cfg); require('./services/aibatch').start(); }
  const stop = async () => {
    scheduler.stop(); require('./services/aibatch').stop();
    server.close();
    await db.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (require.main === module) {
  main().catch((e) => {
    console.error('[fatal] could not start:', e && e.message ? e.message : e);
    if (e && e.code === '28P01') console.error('        The PostgreSQL password in config.env is wrong.');
    if (e && e.code === 'ECONNREFUSED') console.error('        PostgreSQL is not running or not reachable at DB_HOST:DB_PORT.');
    process.exit(1);
  });
}

module.exports = { boot };
