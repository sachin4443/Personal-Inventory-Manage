'use strict';
/** Background jobs: reminder notifications (every minute), daily backups (02:30), cleanup (hourly). */
const db = require('../db');
const settings = require('./settings');
const mailer = require('./mailer');
const backup = require('./backup');
const pdf = require('./pdf');
const agent = require('./agent');
const alerts = require('./alerts');

let timer = null;
let running = false;
let lastCleanup = 0;
let lastBackupDay = '';
let cfg = null;

async function runReminders() {
  const due = await db.many(`SELECT r.*, u.email, u.name AS user_name, u.email_reminders, b.name AS business, b.currency, p.name AS party_name, p.phone AS party_phone
    FROM reminders r JOIN users u ON u.id = r.user_id JOIN businesses b ON b.id = r.business_id LEFT JOIN parties p ON p.id = r.party_id
    WHERE r.done_at IS NULL AND r.due_at <= now() AND (r.notified_for IS NULL OR r.notified_for <> r.due_at) AND u.status = 'active'
    ORDER BY r.due_at LIMIT 100`);
  if (!due.length) return 0;
  const feats = await settings.get('features');
  for (const r of due) {
    const amount = r.amount ? ' · ' + pdf.money(r.amount, r.currency || '₹') : '';
    const body = [r.party_name && `${r.party_name}${r.party_phone ? ' (' + r.party_phone + ')' : ''}`, r.notes].filter(Boolean).join(' — ') + amount;
    await db.q(`INSERT INTO notifications(user_id, business_id, title, body, link) VALUES ($1,$2,$3,$4,$5)`, [r.user_id, r.business_id, '⏰ ' + r.title, body, `/reminders?open=${r.id}`]);
    await db.q('UPDATE reminders SET notified_for = due_at WHERE id = $1', [r.id]);
    if (r.notify_email && r.email_reminders && feats.reminderEmails) {
      try {
        const html = await mailer.layout('Reminder: ' + r.title, `<p style="font-size:15px">${mailer.esc(body || r.title)}</p>
          <p style="color:#6b7280;font-size:13px">${mailer.esc(r.business)} · due ${mailer.esc(new Date(r.due_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))}</p>
          <p><a href="${mailer.esc(cfg.publicUrl)}/reminders" style="display:inline-block;background:#1F4FD8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open reminders</a></p>`);
        await mailer.send({ to: r.email, subject: '⏰ Reminder: ' + r.title, html, text: `Reminder: ${r.title}\n${body}` });
      } catch (e) { console.error('[scheduler] reminder email failed:', e.message); }
    }
  }
  return due.length;
}

async function runDailyBackups() {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  if (lastBackupDay === day || now.getHours() < 2 || (now.getHours() === 2 && now.getMinutes() < 30)) return;
  lastBackupDay = day;
  if (!(await settings.get('features')).dailyBackup) return;
  const list = await db.many(`SELECT b.id FROM businesses b WHERE NOT EXISTS (SELECT 1 FROM backups k WHERE k.business_id = b.id AND k.kind = 'auto' AND k.created_at::date = CURRENT_DATE)
    AND (EXISTS (SELECT 1 FROM items i WHERE i.business_id = b.id) OR EXISTS (SELECT 1 FROM txns t WHERE t.business_id = b.id))`);
  for (const b of list) {
    try { await backup.create(b.id, 'auto', null); } catch (e) { console.error('[scheduler] backup failed for business', b.id, e.message); }
  }
}

/** Monthly restore test of each business's latest backup (after the nightly backup); owners are told if it fails. */
let lastTestDay = '';
async function runRestoreTests() {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  if (lastTestDay === day || now.getHours() < 3) return;
  lastTestDay = day;
  if ((await settings.get('features')).monthlyRestoreTest === false) return;
  const list = await db.many(`SELECT b.id FROM businesses b WHERE EXISTS (SELECT 1 FROM backups k WHERE k.business_id = b.id)
    AND NOT EXISTS (SELECT 1 FROM backup_tests t WHERE t.business_id = b.id AND t.created_at > now() - interval '30 days')`);
  for (const b of list) {
    try {
      const r = await backup.restoreTest(b.id, { trigger: 'monthly' });
      if (!r.ok) {
        await db.q(`INSERT INTO notifications(user_id, business_id, title, body, link) SELECT m.user_id, $1::bigint, 'Backup restore test failed', $2, '/settings/data'
          FROM memberships m WHERE m.business_id = $1::bigint AND m.role = 'owner'`, [b.id, r.summary]);
      }
    } catch (e) { console.error('[scheduler] restore test failed for business', b.id, e.message); }
  }
}

async function runCleanup() {
  if (Date.now() - lastCleanup < 3600e3) return;
  lastCleanup = Date.now();
  await db.q(`DELETE FROM sessions WHERE expires_at < now()`);
  await db.q(`DELETE FROM otp_codes WHERE created_at < now() - interval '1 day'`);
  await db.q(`DELETE FROM auth_challenges WHERE expires_at < now()`);
  await db.q(`DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at < now() - interval '90 days'`);
  await db.q(`DELETE FROM activity_log WHERE created_at < now() - interval '2 years'`);
}

let lastWish = 0; let lastPlan = 0; let lastWatch = 0;
let lastDel = 0;
async function tick() {
  if (running) return;
  running = true;
  try {
    await runReminders();
    await agent.runDue();
    await runDailyBackups();
    await runRestoreTests();
    await alerts.dailySummary();
    await require('./offerplans').dailyRecheck();
    if (Date.now() - lastWish > 60 * 60e3) { lastWish = Date.now(); await require('./crm').wishlistAlerts(); }
    if (Date.now() - lastWatch > 60 * 60e3) { lastWatch = Date.now(); const C = require('./collector'); await C.watchAlerts((cfg && cfg.publicUrl) || '').catch((e) => console.error('[watch alerts]', e.message)); await C.digest((cfg && cfg.publicUrl) || '').catch((e) => console.error('[digest]', e.message)); }
    if (Date.now() - lastDel > 60 * 60e3) { lastDel = Date.now(); await require('../routes/storeAccount').finishDeletions(); }
    if (Date.now() - lastPlan > 60 * 60e3) { lastPlan = Date.now(); await require('./plans').expiryAlerts(cfg && cfg.publicUrl); }
    await require('./mailer').flushQueue();
    await runCleanup();
  } catch (e) {
    console.error('[scheduler]', e.message);
  } finally { running = false; }
}

function start(config) {
  cfg = config;
  if (timer) return;
  timer = setInterval(tick, 60e3);
  setTimeout(tick, 5e3);
}
function stop() { if (timer) clearInterval(timer); timer = null; }

module.exports = { start, stop, tick, runReminders, init: (c) => { cfg = c; } };
