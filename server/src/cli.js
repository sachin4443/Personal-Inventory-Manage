'use strict';
/**
 * Command-line helpers used by the Windows installer:
 *   node src/cli.js check-db      → connects to PostgreSQL, creates the database if missing, runs migrations
 *   node src/cli.js migrate       → same as check-db
 *   node src/cli.js test-smtp you@example.com → sends a test email with the SMTP settings from config.env
 */
const config = require('./config');
const db = require('./db');

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  const cfg = config.load();
  if (cmd === 'check-db' || cmd === 'migrate') {
    const created = await db.ensureDatabase(cfg.db);
    db.init(cfg.db);
    const applied = await db.migrate();
    const v = await db.one('SELECT version() AS v');
    console.log(`OK  database "${cfg.db.database}" ${created ? '(created now) ' : ''}- ${String(v.v).split(',')[0]}`);
    console.log(`OK  migrations: ${applied.length ? applied.join(', ') : 'already up to date'}`);
    await db.close();
    return;
  }
  if (cmd === 'test-smtp') {
    const mailer = require('./services/mailer');
    db.init(cfg.db);
    mailer.init(cfg);
    await mailer.send({ to: arg || cfg.smtp.user, subject: 'Seetaram Hisab test email', html: '<p>SMTP works.</p>', text: 'SMTP works.' });
    console.log('OK  test email sent to', arg || cfg.smtp.user);
    await db.close();
    return;
  }
  console.log('Usage: node src/cli.js check-db | migrate | test-smtp <email>');
}

main().catch((e) => {
  console.error('ERROR', e.message);
  if (e.code === '28P01') console.error('      The PostgreSQL user name or password is wrong.');
  if (e.code === 'ECONNREFUSED') console.error('      PostgreSQL is not running or not reachable.');
  process.exit(1);
});
