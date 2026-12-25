'use strict';
/**
 * Command-line helpers used by the Windows installer:
 *   node src/cli.js check-db      → connects to PostgreSQL, creates the database if missing, runs migrations
 *   node src/cli.js migrate       → same as check-db
 *   node src/cli.js test-smtp you@example.com → sends a test email with the SMTP settings from config.env
 *   node src/cli.js decrypt-backup <folder> → turns data.json.enc of an off-site backup copy back into data.json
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
  if (cmd === 'decrypt-backup') {
    const path = require('path'); const fs = require('fs');
    const backup = require('./services/backup');
    backup.init(cfg);
    const dir = path.resolve(arg || '.');
    const enc = path.join(dir, 'data.json.enc');
    if (!fs.existsSync(enc)) { console.error('No data.json.enc in ' + dir); process.exitCode = 1; return; }
    try { fs.writeFileSync(path.join(dir, 'data.json'), backup.openBackup(fs.readFileSync(enc))); } catch (e) {
      console.error('Cannot decrypt: ' + e.message + ' (it needs the config.env of the server that made it)'); process.exitCode = 1; return;
    }
    console.log('OK  data.json written in ' + dir);
    return;
  }
  if (cmd === 'ai-eval') {
    // node src/cli.js ai-eval <folder with labels.csv> [--business N] [--limit N] [--min-items 200]
    const path = require('path'); const fs = require('fs');
    const ev = require('./services/aieval');
    const args = process.argv.slice(3);
    const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : ''; };
    const dir = path.resolve(arg || '.');
    db.init(cfg.db);
    require('./services/agent').init(cfg);
    const set = ev.loadSet(dir);
    for (const p of set.problems) console.log('!!  ' + p);
    if (!set.items.length) throw new Error('No usable rows in labels.csv.');
    const bizId = Number(opt('--business')) || (await db.one('SELECT id FROM businesses ORDER BY id LIMIT 1') || {}).id || null;
    const refs = bizId ? await db.many(`SELECT id, kind, title, country, denomination, year_from, year_to, details FROM ref_entries WHERE business_id = $1 AND status = 'approved' ORDER BY id LIMIT 200`, [bizId]) : [];
    const airead = require('./services/airead');
    const out = path.join(dir, 'results'); fs.mkdirSync(out, { recursive: true });
    const conf = await require('./services/agent').aiConfig();
    const tag = (conf.providers[0] ? conf.providers[0].id + '-' + String(conf.providers[0].model).replace(/[^\w.-]+/g, '_') : 'none') + '-' + airead.PROMPT_VERSION;
    console.log(`==> ${set.items.length} items, ${refs.length} reference entries, answers cached in results/answers-${tag}.json`);
    const r = await ev.run(set, { cacheFile: path.join(out, `answers-${tag}.json`), refs, businessId: bizId, limit: Number(opt('--limit')) || 0, log: (x) => console.log('    ' + x) });
    const labels = set.items.filter((it) => r.items.includes(it));
    const s = ev.score(labels, r.answers, { minItems: Number(opt('--min-items')) || 200 });
    const date = new Date().toISOString().slice(0, 10);
    const name = `report-${date}-${tag}`;
    fs.writeFileSync(path.join(out, name + '.md'), ev.markdown(s, { setName: path.basename(dir), date, model: r.model, provider: r.provider, promptVersion: airead.PROMPT_VERSION, refs: refs.length }));
    fs.writeFileSync(path.join(out, name + '.csv'), ev.csv(s));
    console.log(`${s.exit.pass ? 'OK ' : '!! '} exit check 1: ${s.exit.pass ? 'PASS' : 'FAIL'}${s.exit.failing.length ? ' (' + s.exit.failing.join(', ') + ')' : ''}`);
    console.log(`OK  report: ${path.join(out, name + '.md')}`);
    await db.close();
    return;
  }
  if (cmd === 'test-smtp') {
    const mailer = require('./services/mailer');
    db.init(cfg.db);
    mailer.init(cfg);
    await mailer.send({ to: arg || cfg.smtp.user, subject: '369numis test email', html: '<p>SMTP works.</p>', text: 'SMTP works.' });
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
