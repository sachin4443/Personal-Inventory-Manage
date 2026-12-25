'use strict';
/* POST /api/mail/webhook/resend – Resend tells us about bounces and spam complaints. Signed (Svix); unsigned or old
   requests are refused. A bounced or complaining address gets no more emails (except verification codes), and the
   event is written to mail_log so Admin → Email shows it. */
const db = require('../db');
const settings = require('../services/settings');
const { decrypt } = require('../lib/security');
const { verifySvix } = require('../services/maildns');

module.exports = (cfg) => async (req, res) => {
  try {
    const sm = await settings.get('smtp');
    const secret = sm && sm.webhookSecretEnc ? decrypt(sm.webhookSecretEnc, cfg.secretKey) : '';
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    if (!secret || !verifySvix(secret, req.headers, raw)) return res.status(401).json({ error: { code: 'BAD_SIGNATURE', message: 'Signature check failed.' } });
    const ev = JSON.parse(raw || '{}');
    const d = ev.data || {};
    const to = (Array.isArray(d.to) ? d.to : [d.to]).filter(Boolean).map((x) => String(x).toLowerCase());
    const status = ev.type === 'email.bounced' ? 'bounced' : ev.type === 'email.complained' ? 'complained' : null;
    if (status) {
      // a soft (temporary) bounce is only logged; a hard bounce or a complaint stops further mail to that address
      const soft = status === 'bounced' && d.bounce && /transient|temporary|soft/i.test(String(d.bounce.type || ''));
      for (const t of to) {
        if (!soft) await db.q(`INSERT INTO mail_suppress (email, reason) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET reason = EXCLUDED.reason, at = now()`, [t, status]);
        await db.q(`INSERT INTO mail_log (to_addr, subject, kind, status, error, message_id) VALUES ($1, $2, 'webhook', $3, $4, $5)`,
          [t, String(d.subject || '').slice(0, 200), status, String((d.bounce && d.bounce.message) || (soft ? 'temporary bounce' : '')).slice(0, 300), String(d.email_id || '').slice(0, 200)]);
      }
    }
    res.json({ ok: true });
  } catch (e) {
    console.error('[mailhook]', e.message);
    res.status(400).json({ error: { code: 'BAD_WEBHOOK', message: 'Could not read the webhook.' } });
  }
};
