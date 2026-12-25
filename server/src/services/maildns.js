'use strict';
/* Email deliverability: which mail service the SMTP settings use, the DNS records it needs, and a live check of the
   sending domain's SPF, DKIM and DMARC (Admin → Email → "Check my domain").
   Why it matters: receiving mail servers check that an email "From @369numis.shop" really comes from a service the
   domain allows (SPF) and is signed for the domain (DKIM). With DMARC set to quarantine and neither in place, every
   code goes to spam. A transactional service (Resend recommended: free 3,000 emails a month) signs for the domain once
   its DNS records are added at the domain host (GoDaddy). */
const dns = require('dns').promises;
const crypto = require('crypto');

const PROVIDERS = {
  resend: { name: 'Resend', host: 'smtp.resend.com', port: 465, secure: true, user: 'resend', selector: 'resend', spfAt: 'send', spfInclude: 'amazonses.com',
    note: 'Free plan: 3,000 emails a month (100 a day). Password = an API key from resend.com → API Keys.' },
  brevo: { name: 'Brevo', host: 'smtp-relay.brevo.com', port: 587, secure: false, user: '', selector: 'brevo1', spfAt: '', spfInclude: 'spf.brevo.com',
    note: 'Free plan: 300 emails a day. Username and SMTP key from Brevo → SMTP & API.' },
  zeptomail: { name: 'Zoho ZeptoMail', host: 'smtp.zeptomail.in', port: 587, secure: false, user: 'emailapikey', selector: '', spfAt: '', spfInclude: 'zeptomail.net',
    note: 'Pay as you go (first 10,000 emails free). Password = the SMTP token of your Mail Agent.' },
  ses: { name: 'Amazon SES', host: 'email-smtp.ap-south-1.amazonaws.com', port: 587, secure: false, user: '', selector: '', spfAt: '', spfInclude: 'amazonses.com',
    note: 'Very low cost, needs an AWS account and a request to leave the "sandbox".' },
  sendgrid: { name: 'SendGrid', host: 'smtp.sendgrid.net', port: 587, secure: false, user: 'apikey', selector: 's1', spfAt: '', spfInclude: 'sendgrid.net', note: '' },
  postmark: { name: 'Postmark', host: 'smtp.postmarkapp.com', port: 587, secure: false, user: '', selector: '', spfAt: '', spfInclude: 'spf.mtasv.net', note: '' }
};
const FREEMAIL = /@(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|rediffmail|icloud|aol|proton(mail)?)\.[a-z.]+$/i;

function providerOf(host) {
  const h = String(host || '').toLowerCase();
  if (h === 'smtp.gmail.com') return 'gmail';
  if (h.endsWith('resend.com')) return 'resend';
  if (h.includes('brevo') || h.includes('sendinblue')) return 'brevo';
  if (h.includes('zeptomail')) return 'zeptomail';
  if (/^email-smtp\.[a-z0-9-]+\.amazonaws\.com$/.test(h)) return 'ses';
  if (h.includes('sendgrid')) return 'sendgrid';
  if (h.includes('postmark')) return 'postmark';
  return h ? 'other' : '';
}

/** A problem with the From address for this mail service (null when fine). */
function fromProblem(host, from, user) {
  const addr = String(from || user || '').toLowerCase();
  const prov = providerOf(host);
  if (!addr) return null;
  if (prov !== 'gmail' && FREEMAIL.test(addr)) {
    return `Use an address of your own domain as "From" (for example no-reply@369numis.shop). A ${addr.split('@')[1]} address sent through another service fails the receiving check (DMARC) and lands in spam.`;
  }
  return null;
}

const txt = async (name) => { try { return (await dns.resolveTxt(name)).map((r) => r.join('')); } catch (e) { return []; } };
const cname = async (name) => { try { return await dns.resolveCname(name); } catch (e) { return []; } };
const mx = async (name) => { try { return (await dns.resolveMx(name)).map((r) => `${r.priority} ${r.exchange}`); } catch (e) { return []; } };

/** The records to add at the DNS host, for the chosen service (exact where they are the same for everyone). */
function records(domain, prov, region = 'us-east-1') {
  const d = String(domain || '').toLowerCase();
  const dmarcVerify = 'v=DMARC1; p=none; rua=mailto:dmarc_rua@onsecureserver.net; adkim=s; aspf=r';
  const dmarcFinal = 'v=DMARC1; p=quarantine; rua=mailto:dmarc_rua@onsecureserver.net; adkim=s; aspf=r';
  const list = [];
  if (prov === 'resend') {
    list.push({ type: 'MX', host: 'send', value: `feedback-smtp.${region}.amazonses.com`, priority: 10, why: 'Bounces come back to Resend (Return-Path send.' + d + ').' });
    list.push({ type: 'TXT', host: 'send', value: 'v=spf1 include:amazonses.com ~all', why: 'SPF: allows Resend to send for send.' + d + '.' });
    list.push({ type: 'TXT', host: 'resend._domainkey', value: 'p=… (copy the long key from Resend → Domains → ' + d + ')', why: 'DKIM: Resend signs every email for ' + d + '. The key is made for your domain, so only Resend can show it.' });
  } else if (PROVIDERS[prov]) {
    list.push({ type: 'TXT', host: '@', value: `v=spf1 include:${PROVIDERS[prov].spfInclude} ~all`, why: 'SPF. If the domain already has a "v=spf1" record, add the include to it – a domain may have only one.' });
    list.push({ type: 'TXT/CNAME', host: (PROVIDERS[prov].selector || '<selector>') + '._domainkey', value: `copy from ${PROVIDERS[prov].name} (domain authentication)`, why: 'DKIM: the value is made for your domain by the service.' });
  }
  list.push({ type: 'TXT', host: '_dmarc', value: dmarcVerify, why: 'While checking: p=none (nothing is quarantined). Keep the reports address GoDaddy set up.' });
  list.push({ type: 'TXT', host: '_dmarc', value: dmarcFinal, why: 'After the check below shows SPF and DKIM pass: back to quarantine (later p=reject).', later: true });
  return list;
}

/** Live check of the sending domain. */
async function check({ host, from, user, selector }) {
  const prov = providerOf(host);
  const addr = String(from || user || '').toLowerCase();
  const domain = addr.includes('@') ? addr.split('@')[1] : '';
  const out = { provider: prov, providerName: prov === 'gmail' ? 'Gmail' : (PROVIDERS[prov] || {}).name || (prov === 'other' ? host : ''), domain, items: [] };
  const item = (key, ok, label, detail) => out.items.push({ key, ok, label, detail });
  if (!domain) { item('from', false, 'From address', 'Set a From address first.'); return out; }
  const fp = fromProblem(host, from, user);
  item('from', !fp, 'From address on your own domain', fp || `${addr} – good.`);
  if (prov === 'gmail') item('service', false, 'Transactional email service', 'Gmail SMTP is meant for a person, not for codes sent to customers: daily limits, and mail "From" your domain fails DMARC. Use Resend, Brevo, ZeptoMail or Amazon SES.');
  else item('service', !!PROVIDERS[prov], 'Transactional email service', PROVIDERS[prov] ? `${PROVIDERS[prov].name} – good.` : 'Not a known transactional service; the checks below still apply.');
  const [rootTxt, dmarcTxt] = await Promise.all([txt(domain), txt('_dmarc.' + domain)]);
  // SPF: on the domain, or for Resend on send.<domain> (its Return-Path)
  const spfRoot = rootTxt.filter((t) => /^v=spf1/i.test(t));
  const p = PROVIDERS[prov];
  let spfOk = false; let spfDetail = '';
  if (spfRoot.length > 1) spfDetail = 'There are ' + spfRoot.length + ' SPF records on ' + domain + ' – merge them into one.';
  if (p && p.spfAt) {
    const sub = (await txt(`${p.spfAt}.${domain}`)).filter((t) => /^v=spf1/i.test(t));
    spfOk = sub.some((t) => t.includes('include:' + p.spfInclude));
    const m = await mx(`${p.spfAt}.${domain}`);
    spfDetail = spfDetail || (spfOk ? `${p.spfAt}.${domain}: ${sub[0]}` : `No SPF for ${p.spfAt}.${domain} yet (needs "v=spf1 include:${p.spfInclude} ~all").`);
    item('mx', m.length > 0, `Bounce address (MX on ${p.spfAt}.${domain})`, m.length ? m.join(', ') : 'Missing.');
  } else if (spfRoot.length === 1) {
    spfOk = p ? spfRoot[0].includes('include:' + p.spfInclude) : true;
    spfDetail = spfDetail || spfRoot[0] + (spfOk ? '' : ` – add include:${p.spfInclude}`);
  } else if (!spfDetail) spfDetail = `No SPF record on ${domain}.`;
  item('spf', spfOk && spfRoot.length <= 1, 'SPF', spfDetail);
  // DKIM
  const sel = String(selector || (p && p.selector) || '').replace(/[^a-z0-9_-]/gi, '');
  if (sel) {
    const [t, c] = await Promise.all([txt(`${sel}._domainkey.${domain}`), cname(`${sel}._domainkey.${domain}`)]);
    const ok = t.some((x) => /p=[A-Za-z0-9+/]{40,}/.test(x)) || c.length > 0;
    item('dkim', ok, `DKIM (${sel}._domainkey)`, ok ? (c[0] ? 'CNAME → ' + c[0] : 'Key found.') : `Missing – add the DKIM record from ${p ? p.name : 'your mail service'}.`);
  } else item('dkim', false, 'DKIM', 'Enter the DKIM selector your mail service shows (the part before ._domainkey).');
  // DMARC
  const dm = dmarcTxt.find((t) => /^v=DMARC1/i.test(t));
  const pol = dm && (/;\s*p=(\w+)/i.exec(dm) || [])[1];
  item('dmarc', !!dm, 'DMARC', dm ? `${dm}${pol === 'quarantine' || pol === 'reject' ? ' – emails that fail SPF and DKIM go to spam or are refused, so both above must pass.' : ''}` : 'No DMARC record (add one; start with p=none).');
  out.records = records(domain, prov);
  out.allOk = out.items.every((x) => x.ok);
  return out;
}

/* ---------------- bounce / complaint webhook (Resend, signed the Svix way) ---------------- */
/** true when the webhook really comes from Resend: HMAC-SHA256 of "id.timestamp.body" with the signing secret. */
function verifySvix(secret, headers, raw, now = Date.now()) {
  const id = headers['svix-id']; const ts = headers['svix-timestamp']; const sig = headers['svix-signature'];
  if (!secret || !id || !ts || !sig) return false;
  if (Math.abs(now / 1000 - Number(ts)) > 300) return false; // older than 5 minutes: a replay
  const key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
  const expected = crypto.createHmac('sha256', key).update(`${id}.${ts}.${raw}`).digest('base64');
  return String(sig).split(' ').some((part) => {
    const v = part.split(',')[1] || '';
    return v.length === expected.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(expected));
  });
}

module.exports = { PROVIDERS, providerOf, fromProblem, check, records, verifySvix };
