import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Sparkles, Image as ImageIcon, Palette, Mail, ShieldCheck, Sliders, Users, Building2, Server, History, ChevronRight, Upload, RotateCcw, Send, Download, Crown, Ban, CheckCircle2, BarChart3, Globe, Handshake, XCircle, Gift, HelpCircle, Bot, Smartphone, FileText, Search, ClipboardCheck, Gauge , UserX } from 'lucide-react';
import { get, post, put, del } from '../api';
import { useApp, applyTheme } from '../store';
import { Layout, TopBar, loadImage } from '../components';
import { Spinner, ErrorBox, useLoad, useConfirm, useToast, Btn, Input, Switch, Seg, useAction, Sheet, Select } from '../ui';
import { dateTime, relTime } from '../format';
import { AdminAgentSettings } from './Agent';
import { FestivalAdmin } from './Offers';
import { PagesAdmin, RichText } from './InfoPages';
import { LoginLookPreview, LOOK } from './Login';

const OpenCtx = createContext(null);
/** One admin setting. Only the one picked from the cards is shown (?s=id); without an id it always shows (used inside a picked pane). */
function Section({ id, icon: Icon, c, title, children }) {
  const open = useContext(OpenCtx);
  if (id && open !== id) return null;
  return (
    <>
      <div className="section-title"><h2 className="flex gap" style={{ alignItems: 'center' }}><span className={'icon-circle ' + c} style={{ width: 30, height: 30 }}><Icon size={16} /></span>{title}</h2></div>
      <div className="card pad">{children}</div>
    </>
  );
}

/** Draws the chosen image into every size the app needs (PNG). */
async function brandFiles(file) {
  const img = await loadImage(file);
  const draw = (w, h, { pad = 0, bg = null } = {}) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
    const s = Math.min((w * (1 - pad * 2)) / img.naturalWidth, (h * (1 - pad * 2)) / img.naturalHeight);
    const dw = img.naturalWidth * s; const dh = img.naturalHeight * s;
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  };
  const full = Math.min(1024, Math.max(img.naturalWidth, img.naturalHeight));
  const ratio = img.naturalWidth / img.naturalHeight;
  return {
    'logo.png': await draw(ratio >= 1 ? full : Math.round(full * ratio), ratio >= 1 ? Math.round(full / ratio) : full),
    'icon-512.png': await draw(512, 512, { pad: 0.04 }),
    'icon-192.png': await draw(192, 192, { pad: 0.04 }),
    'icon-180.png': await draw(180, 180, { pad: 0.06, bg: '#ffffff' }),
    'icon-maskable-512.png': await draw(512, 512, { pad: 0.16, bg: '#ffffff' }),
    'favicon-64.png': await draw(64, 64),
    'favicon-32.png': await draw(32, 32)
  };
}

/** Email deliverability: a live SPF / DKIM / DMARC check of the From domain, the records to add, and the send log. */
function MailHealth() {
  const [chk, setChk] = useState(null);
  const [log, setLog] = useState(null);
  const [busy, run] = useAction();
  return (
    <div className="mail-health">
      <div className="flex gap wrap">
        <Btn variant="secondary" busy={busy} onClick={() => run(async () => setChk(await get('/admin/smtp/check')))}>Check my domain</Btn>
        <button type="button" className="btn ghost" onClick={() => run(async () => setLog(await get('/admin/smtp/log')))}>Show sent emails</button>
      </div>
      {chk && (
        <div className="mh-box">
          <p className="small"><b>{chk.domain || '—'}</b> · {chk.providerName || 'no service'} {chk.allOk ? '· ✅ all checks pass' : ''}</p>
          <ul className="mh-list">{chk.items.map((x) => <li key={x.key} className={x.ok ? 'ok' : 'bad'}><span aria-hidden="true">{x.ok ? '✅' : '⚠️'}</span><span><b>{x.label}</b><br /><small>{x.detail}</small></span></li>)}</ul>
          {chk.records?.length > 0 && (
            <>
              <p className="small"><b>Records to add at your domain host</b> (GoDaddy → DNS → Add record):</p>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Type</th><th>Name</th><th>Value</th><th>Why</th></tr></thead>
                <tbody>{chk.records.map((r, n) => <tr key={n} className={r.later ? 't-muted' : ''}><td>{r.type}{r.priority ? ` (priority ${r.priority})` : ''}</td><td><code>{r.host}</code></td><td><code className="mh-val">{r.value}</code></td><td className="small">{r.later ? 'Later: ' : ''}{r.why}</td></tr>)}</tbody></table></div>
              <p className="tiny t-muted">Bounce webhook address: <code>{chk.webhookUrl}</code>. DNS changes can take up to a few hours.</p>
            </>
          )}
        </div>
      )}
      {log && (
        <div className="mh-box">
          <p className="small">Last 7 days: {Object.entries(log.week).map(([k, n]) => `${n} ${k}`).join(' · ') || 'nothing yet'}{log.waiting ? ` · ${log.waiting} waiting to retry` : ''}</p>
          <div className="table-wrap"><table className="data-table"><thead><tr><th>When</th><th>To</th><th>Subject</th><th>Result</th></tr></thead>
            <tbody>{log.log.map((r) => <tr key={r.id}><td className="nowrap small">{new Date(r.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td className="small">{r.to_addr}</td><td className="small">{r.subject}</td><td className="small">{r.status}{r.attempts > 1 ? ` (${r.attempts} tries)` : ''}{r.error ? ` – ${r.error}` : ''}</td></tr>)}</tbody></table></div>
          {log.suppressed.length > 0 && <p className="tiny t-muted">Not emailed any more (bounced or marked spam): {log.suppressed.map((x) => x.email).join(', ')}</p>}
        </div>
      )}
    </div>
  );
}

export default function AdminPage() {
  const nav = useNavigate();
  const { loadSettings, me } = useApp();
  const toast = useToast(); const confirm = useConfirm();
  const s = useLoad(() => get('/admin/settings'), []);
  const sys = useLoad(() => get('/admin/system'), []);
  const [brand, setBrand] = useState(null);
  const [theme, setTheme] = useState(null);
  const [smtp, setSmtp] = useState(null);
  const [auth, setAuth] = useState(null);
  const [feat, setFeat] = useState(null);
  const [site, setSite] = useState(null);
  const [testTo, setTestTo] = useState(me.user.email);
  const [busy, run] = useAction();
  const [logoBusy, setLogoBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!s.data) return;
    setBrand({ ...s.data.branding });
    setTheme({ ...s.data.theme });
    setSmtp({ ...s.data.smtp, pass: '' });
    setAuth({ ...s.data.auth });
    setFeat({ ...s.data.features });
    setSite({ homeShop: '', storefront: true, ...(s.data.site || {}) });
  }, [s.data]);

  const after = async () => { await loadSettings(); s.reload(); };
  async function uploadLogo(file) {
    if (!file) return;
    setLogoBusy(true);
    try {
      const out = await brandFiles(file);
      const fd = new FormData();
      for (const [name, blob] of Object.entries(out)) fd.append(name, blob, name);
      await post('/admin/branding/logo', fd);
      toast('Logo updated everywhere', 'ok');
      await after();
    } catch (e) { toast(e, 'err'); } finally { setLogoBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  }
  async function resetLogo() {
    if (!await confirm({ title: 'Use the original logo again?', ok: 'Reset' })) return;
    if (await run(() => del('/admin/branding/logo'), 'Original logo restored')) after();
  }
  const [sp] = useSearchParams();
  const open = sp.get('s');
  const pick = (id) => nav('/admin?s=' + id);
  const previewTheme = (t) => { setTheme(t); applyTheme(t, document.documentElement.getAttribute('data-theme')); };

  const TILES = [
    { g: 'Business', id: 'market', icon: Crown, c: 'c-orange', t: 'Partners & plans', sub: 'Order, plans, limits', go: '/admin/market', n: s.data?.planRequests },
    { g: 'Business', id: 'partners', icon: Handshake, c: 'c-orange', t: 'Partner requests', sub: 'Approve new partners', go: '/admin/partners', n: s.data?.pendingPartners },
    { g: 'Business', id: 'analytics', icon: BarChart3, c: 'c-green', t: 'Website analytics', sub: 'Visitors & orders', go: '/admin/analytics' },
    { g: 'Business', id: 'users', icon: Users, c: 'c-blue', t: 'Users', sub: 'Disable, admin, AI on/off', go: '/admin/users' },
    { g: 'Business', id: 'biz', icon: Building2, c: 'c-purple', t: 'Businesses', go: '/admin/businesses' },
    { g: 'Business', id: 'deletion', icon: UserX, c: 'c-red', t: 'Deletion requests', sub: 'From the public page', go: '/admin/deletion-requests' },
    { g: 'Look', id: 'logo', icon: ImageIcon, c: 'c-purple', t: 'Logo & name' },
    { g: 'Look', id: 'signin', icon: Smartphone, c: 'c-blue', t: 'Sign-in screen', sub: 'Wallpaper & glass' },
    { g: 'Look', id: 'theme', icon: Palette, c: 'c-orange', t: 'Theme', sub: 'Colours, glass' },
    { g: 'Website', id: 'home', icon: Globe, c: 'c-blue', t: 'Home page', sub: 'Which shop opens' },
    { g: 'Website', id: 'festival', icon: Gift, c: 'c-red', t: 'Festival offer', sub: 'Home page pop-up' },
    { g: 'Website', id: 'pages', icon: HelpCircle, c: 'c-teal', t: 'Help & T&C', sub: 'Website pages' },
    { g: 'Website', id: 'seo', icon: Search, c: 'c-green', t: 'SEO & Google', sub: 'Search Console, health, backlinks', go: '/admin/seo' },
    { g: 'Website', id: 'datacheck', icon: ClipboardCheck, c: 'c-orange', t: 'Data check', sub: 'Products with missing country, year or grade', go: '/admin/data-check' },
    { g: 'Website', id: 'ai', icon: Bot, c: 'c-purple', t: 'AI Agent', sub: 'AI keys, Facebook' },
    { g: 'Website', id: 'ailisting', icon: Sparkles, c: 'c-purple', t: 'AI Smart Listing', sub: 'Steps, limits, watermark' },
    { g: 'Website', id: 'aiusage', icon: Gauge, c: 'c-orange', t: 'AI usage', sub: 'Cost, monthly budget', go: '/admin/ai-usage' },
    { g: 'System', id: 'email', icon: Mail, c: 'c-blue', t: 'Email (SMTP)', sub: s.data?.mailConfigured ? 'Working' : 'Not set up', warn: !s.data?.mailConfigured },
    { g: 'System', id: 'rules', icon: ShieldCheck, c: 'c-green', t: 'Sign-in rules', sub: 'PIN, logout time' },
    { g: 'System', id: 'features', icon: Sliders, c: 'c-teal', t: 'Features', sub: 'Backups, reminders' },
    { g: 'System', id: 'system', icon: Server, c: 'c-red', t: 'System', sub: 'Version, database' },
    { g: 'System', id: 'activity', icon: History, c: 'c-teal', t: 'Admin activity', go: '/admin/activity' },
    { g: 'System', id: 'apk', icon: Download, c: 'c-green', t: 'Android app', sub: 'Download page', href: '/app' }
  ];
  const cur = TILES.find((x) => x.id === open);
  if (s.error) return <Layout><TopBar title="Admin" back="/more" /><div className="page"><ErrorBox error={s.error} onRetry={s.reload} /></div></Layout>;
  if (!brand) return <Layout><TopBar title="Admin" back="/more" /><Spinner /></Layout>;
  const presets = s.data.presets;
  return (
    <Layout>
      <TopBar title={cur ? cur.t : 'Admin'} back={cur ? '/admin' : '/more'} />
      <OpenCtx.Provider value={open}>
      <div className={'page ' + (open === 'signin' ? '' : 'narrow')}>
        {!cur && !s.data.mailConfigured && <div className="warn-box small mb"><b>Email is not set up.</b> Sign-in codes cannot be sent until you fill in <button type="button" className="linkish" onClick={() => pick('email')}>Email (SMTP)</button>.</div>}
        {!cur && ['Business', 'Look', 'Website', 'System'].map((g) => (
          <div key={g}>
            <div className="adm-group">{g}</div>
            <div className="adm-grid">
              {TILES.filter((x) => x.g === g).map((x) => {
                const inner = <><span className={'icon-circle ' + x.c}><x.icon size={20} /></span><b>{x.t}</b>{x.sub && <small className={x.warn ? 't-red' : ''}>{x.sub}</small>}{x.n > 0 && <span className="pill orange">{x.n}</span>}</>;
                return x.href ? <a key={x.id} className="adm-tile" href={x.href}>{inner}</a>
                  : <button key={x.id} type="button" className="adm-tile" onClick={() => (x.go ? nav(x.go) : pick(x.id))}>{inner}</button>;
              })}
            </div>
          </div>
        ))}

        <Section icon={Sparkles} c="c-purple" title="AI Smart Listing" id="ailisting"><AiListingConfig /></Section>

        <Section icon={ImageIcon} c="c-purple" title="Logo & name" id="logo">
          <div className="flex gap" style={{ alignItems: 'center' }}>
            <img className="logo-preview" src={`/brand/logo.png?v=${s.data.branding.logoVersion || 0}`} alt="Logo" />
            <div style={{ flex: 1 }}>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => uploadLogo(e.target.files[0])} />
              <Btn className="small" busy={logoBusy} onClick={() => fileRef.current.click()}><Upload size={16} />Change logo</Btn>
              {s.data.branding.customLogo && <button className="btn ghost small mt" onClick={resetLogo}><RotateCcw size={16} />Original logo</button>}
              <div className="tiny t-muted mt">PNG with transparent background works best. App icon, favicon and invoice logo are made from it.</div>
            </div>
          </div>
          <div className="mt2">
            <Input label="App name" value={brand.appName} onChange={(e) => setBrand({ ...brand, appName: e.target.value })} maxLength={40} />
            <div className="row2">
              <Input label="Short name" value={brand.shortName || ''} onChange={(e) => setBrand({ ...brand, shortName: e.target.value })} maxLength={16} hint="Under the phone icon" />
              <Input label="Tagline" value={brand.tagline || ''} onChange={(e) => setBrand({ ...brand, tagline: e.target.value })} maxLength={80} />
            </div>
            <Btn busy={busy} disabled={!brand.appName.trim()} onClick={async () => { if (await run(() => put('/admin/branding', brand), 'Saved')) after(); }}>Save</Btn>
          </div>
        </Section>

        <Section icon={ImageIcon} c="c-blue" title="Sign-in screen" id="signin">
          <LoginLook version={s.data.branding.loginBgVersion || 0} look={s.data.loginLook} after={after} />
        </Section>

        <Section icon={Palette} c="c-orange" title="Theme" id="theme">
          <div className="grid two">
            {Object.entries(presets).map(([k, p]) => (
              <button key={k} type="button" className={'preset' + (theme.preset === k ? ' on' : '')} onClick={() => previewTheme({ ...theme, preset: k, primary: p.primary, accent: p.accent, glass: !!p.glass })}>
                <span className="sw"><i style={{ background: p.primary }} /><i style={{ background: p.accent }} /></span><span className="small bold">{p.name}</span>
              </button>
            ))}
          </div>
          <div className="row2 mt">
            <div className="field"><label>Main colour</label><input type="color" className="input" style={{ padding: 4, height: 44 }} value={theme.primary} onChange={(e) => previewTheme({ ...theme, preset: 'custom', primary: e.target.value })} /></div>
            <div className="field"><label>Highlight colour</label><input type="color" className="input" style={{ padding: 4, height: 44 }} value={theme.accent} onChange={(e) => previewTheme({ ...theme, preset: 'custom', accent: e.target.value })} /></div>
          </div>
          <div className="field"><label>Corner roundness: {theme.radius}px</label><input type="range" min="4" max="22" value={theme.radius} onChange={(e) => previewTheme({ ...theme, radius: Number(e.target.value) })} style={{ width: '100%' }} /></div>
          <Switch checked={theme.glass !== false} onChange={(g) => previewTheme({ ...theme, glass: g })} label="Glass look" hint="See-through frosted cards and bars over a soft royal background" />
          {presets[theme.preset]?.looks ? (
            <div className="field"><label>Look for first-time visitors</label>
              <Seg value={theme.defaultLook || 'pearl'} onChange={(l) => setTheme({ ...theme, defaultLook: l })} options={[{ value: 'pearl', label: 'Pearl White' }, { value: 'green', label: 'Royal Green' }, { value: 'black', label: 'Luxury Black' }]} />
              <div className="hint">Everyone can switch with the three circles at the top right; their choice is remembered.</div>
            </div>
          ) : (
            <div className="field"><label>Default mode for new users</label>
              <Seg value={theme.defaultMode} onChange={(m) => setTheme({ ...theme, defaultMode: m })} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'Auto' }]} />
            </div>
          )}
          <Btn busy={busy} onClick={async () => { if (await run(() => put('/admin/theme', theme), 'Theme saved for everyone')) after(); }}>Save theme</Btn>
        </Section>

        <Section icon={Gift} c="c-red" title="Festival offer (home page pop-up)" id="festival">
          <FestivalAdmin />
        </Section>

        <Section icon={HelpCircle} c="c-teal" title="Help & T&C pages (website)" id="pages">
          <PagesAdmin />
        </Section>

        <Section icon={Mail} c="c-blue" title="Email (SMTP)" id="email">
          {smtp.fromConfigFile && <div className="muted-box small mb">Now using the email from the server’s config file ({smtp.fileUser || smtp.fileHost}). Fill this in to override it.</div>}
          <div className="muted-box small mb">Codes reach the inbox (not spam) only when they are sent by an email service that signs for your domain. Use <b>Resend</b> (free 3,000 emails a month), Brevo, Zoho ZeptoMail or Amazon SES with a From address like <b>no-reply@{(location.host || '369numis.shop').replace(/^www\./, '')}</b>, then press <b>Check my domain</b> below and add the records it lists at your domain host (GoDaddy).</div>
          <div className="flex gap wrap mb">
            <button type="button" className="chip" onClick={() => setSmtp({ ...smtp, host: 'smtp.resend.com', port: 465, secure: true, user: 'resend' })}>Resend (recommended)</button>
            <button type="button" className="chip" onClick={() => setSmtp({ ...smtp, host: 'smtp-relay.brevo.com', port: 587, secure: false })}>Brevo</button>
            <button type="button" className="chip" onClick={() => setSmtp({ ...smtp, host: 'smtp.zeptomail.in', port: 587, secure: false, user: 'emailapikey' })}>ZeptoMail</button>
            <button type="button" className="chip" onClick={() => setSmtp({ ...smtp, host: 'email-smtp.ap-south-1.amazonaws.com', port: 587, secure: false })}>Amazon SES (Mumbai)</button>
            <button type="button" className="chip" onClick={() => setSmtp({ ...smtp, host: 'smtp.gmail.com', port: 587, secure: false })}>Gmail (testing only)</button>
          </div>
          <div className="row2">
            <Input label="SMTP host" value={smtp.host} onChange={(e) => setSmtp({ ...smtp, host: e.target.value.trim() })} placeholder="smtp.gmail.com" />
            <Input label="Port" type="number" value={smtp.port} onChange={(e) => setSmtp({ ...smtp, port: e.target.value, secure: e.target.value === '465' ? true : smtp.secure })} />
          </div>
          <Input label="Username (email)" value={smtp.user} onChange={(e) => setSmtp({ ...smtp, user: e.target.value.trim() })} autoComplete="off" />
          <Input label={smtp.hasPassword ? 'Password / app password (saved — leave empty to keep)' : 'Password / app password'} type="password" value={smtp.pass} onChange={(e) => setSmtp({ ...smtp, pass: e.target.value })} autoComplete="new-password"
            hint="Resend: an API key (resend.com → API Keys). Gmail: an app password. It is stored encrypted." />
          <div className="row2">
            <Input label="From name" value={smtp.fromName} onChange={(e) => setSmtp({ ...smtp, fromName: e.target.value })} placeholder={brand.appName} />
            <Input label="From address" type="email" value={smtp.from} onChange={(e) => setSmtp({ ...smtp, from: e.target.value.trim() })} placeholder="no-reply@yourdomain" />
          </div>
          <div className="row2">
            <Input label="Reply-to address (optional)" type="email" value={smtp.replyTo || ''} onChange={(e) => setSmtp({ ...smtp, replyTo: e.target.value.trim() })} hint="Where customers’ replies go (a mailbox you read)." />
            <Input label="DKIM selector (optional)" value={smtp.dkimSelector || ''} onChange={(e) => setSmtp({ ...smtp, dkimSelector: e.target.value.trim() })} placeholder="resend" hint="For the domain check. Resend: resend." />
          </div>
          <Input label={smtp.hasWebhookSecret ? 'Bounce webhook signing secret (saved — leave empty to keep)' : 'Bounce webhook signing secret (optional)'} type="password" value={smtp.webhookSecret || ''} onChange={(e) => setSmtp({ ...smtp, webhookSecret: e.target.value.trim() })} autoComplete="off"
            hint="Resend → Webhooks → add the address shown by “Check my domain”, events email.bounced and email.complained; paste its secret (starts with whsec_). Bounced addresses then get no more emails." />
          <Switch checked={smtp.secure} onChange={(x) => setSmtp({ ...smtp, secure: x })} label="Use SSL (port 465)" hint="Leave off for port 587 (STARTTLS)." />
          <Btn busy={busy} onClick={async () => { if (await run(() => put('/admin/smtp', smtp), 'Email settings saved')) after(); }}>Save</Btn>
          <div className="flex gap mt2" style={{ alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}><Input label="Send a test email to" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value.trim())} /></div>
            <Btn className="secondary" busy={busy} onClick={() => run(() => post('/admin/smtp/test', { to: testTo }), 'Test email sent — check the inbox')} style={{ marginBottom: 14 }}><Send size={16} />Test</Btn>
          </div>
          <MailHealth />
        </Section>

        <Section icon={ShieldCheck} c="c-green" title="Sign-in rules" id="rules">
          <Switch checked={auth.registrationOpen} onChange={(x) => setAuth({ ...auth, registrationOpen: x })} label="Anyone can register" hint="Off: only invited people can register." />
          <Switch checked={auth.allowBiometric} onChange={(x) => setAuth({ ...auth, allowBiometric: x })} label="Allow fingerprint / passkey sign-in" hint="The main way to sign in: shown first on the sign-in screen." />
          <Switch checked={auth.allowPin} onChange={(x) => setAuth({ ...auth, allowPin: x })} label="Allow PIN unlock" hint="Only on a phone or browser that already signed in with a passkey, fingerprint or email code. On a new device the PIN is refused." />
          <Switch checked={auth.adminMfa !== false} onChange={(x) => setAuth({ ...auth, adminMfa: x })} label="Second step for admins and sellers" hint="After an email code, anyone with a business (and the site admin) also uses their passkey, fingerprint or PIN. People who have none set up yet are asked to add one." />
          <Switch checked={auth.verifySignup !== false} onChange={(x) => setAuth({ ...auth, verifySignup: x })} label="New shop customers confirm their email" hint="A 6-digit code is emailed before the account is made, so nobody can sign up with someone else's email." />
          <Switch checked={auth.blockDisposable !== false} onChange={(x) => setAuth({ ...auth, blockDisposable: x })} label="Refuse throw-away email addresses" hint="Mailinator, 10minutemail, YOPmail and similar." />
          <div className="row2">
            <Input label="Email code valid for (minutes)" type="number" min="3" max="10" value={auth.otpMinutes} onChange={(e) => setAuth({ ...auth, otpMinutes: e.target.value })} hint="5 is safest for most people; 3 to 10." />
            <Input label="“Keep me signed in”: stay signed in for (days)" type="number" min="1" max="365" value={auth.sessionDays} onChange={(e) => setAuth({ ...auth, sessionDays: e.target.value })} />
            <Input label="Otherwise sign out after (minutes without use)" type="number" min="5" max="1440" value={auth.idleMinutes ?? 30} onChange={(e) => setAuth({ ...auth, idleMinutes: e.target.value })} hint="Without “Keep me signed in” the sign-in also ends when the app or browser is closed." />
            <Input label="Confirm it's you again after (minutes)" type="number" min="1" max="120" value={auth.stepUpMinutes ?? 10} onChange={(e) => setAuth({ ...auth, stepUpMinutes: e.target.value })} hint="Team roles, backups, deleting many products, withdrawing invoices and admin settings ask for a fingerprint, passkey or email code when the last check is older than this." />
          </div>
          <details className="mt2">
            <summary>“I am human” check on sign-up (optional, Cloudflare Turnstile)</summary>
            <p className="muted small">Free from Cloudflare (dash.cloudflare.com → Turnstile → add the site 369numis.shop). Off until both keys are saved. Cloudflare sees the visitor's browser while the check runs; no account details are sent to it. Sign-up already has a hidden bot trap and rate limits without it.</p>
            <div className="row2">
              <Input label="Site key" value={auth.turnstileSiteKey || ''} onChange={(e) => setAuth({ ...auth, turnstileSiteKey: e.target.value.trim() })} />
              <Input label={auth.hasTurnstileSecret ? 'Secret key (saved — leave empty to keep)' : 'Secret key'} type="password" value={auth.turnstileSecret || ''} onChange={(e) => setAuth({ ...auth, turnstileSecret: e.target.value.trim() })} />
            </div>
            {auth.hasTurnstileSecret && <Switch checked={!!auth.clearTurnstile} onChange={(x) => setAuth({ ...auth, clearTurnstile: x })} label="Remove the saved secret key (turns the check off)" />}
          </details>
          <details className="mt2" open={!!auth.google}>
            <summary>Continue with Google (optional)</summary>
            <p className="muted small">Free. In Google Cloud Console → APIs &amp; Services → Credentials: create an OAuth client ID of type “Web application”. Add the authorised redirect URI <code>{window.location.origin}/api/auth/google/callback</code>. On the OAuth consent screen keep only the scopes email, profile and openid. Paste the client ID and secret here. A Google account with the same verified email is linked to the existing account; no second account is made. Passkey stays the first choice on the sign-in screen.</p>
            <Switch checked={!!auth.google} onChange={(x) => setAuth({ ...auth, google: x })} label="Show “Continue with Google” on sign-in and sign-up" />
            <div className="row2">
              <Input label="Client ID" value={auth.googleClientId || ''} placeholder="123…apps.googleusercontent.com" onChange={(e) => setAuth({ ...auth, googleClientId: e.target.value.trim() })} />
              <Input label={auth.hasGoogleSecret ? 'Client secret (saved — leave empty to keep)' : 'Client secret'} type="password" value={auth.googleSecret || ''} onChange={(e) => setAuth({ ...auth, googleSecret: e.target.value.trim() })} />
            </div>
            {auth.google && !(auth.googleClientId && (auth.hasGoogleSecret || auth.googleSecret)) && <p className="muted small">The button shows once both the client ID and the secret are saved.</p>}
            {auth.hasGoogleSecret && <Switch checked={!!auth.clearGoogle} onChange={(x) => setAuth({ ...auth, clearGoogle: x })} label="Remove the saved client secret (turns Google sign-in off)" />}
          </details>
          <Btn busy={busy} onClick={async () => { if (await run(() => put('/admin/auth', auth), 'Saved')) after(); }}>Save</Btn>
        </Section>

        {site && (
          <Section icon={Globe} c="c-blue" title="Website home page" id="home">
            <Switch checked={site.storefront !== false} onChange={(x) => setSite({ ...site, storefront: x })} label="Open the website on the online shop" hint="Visitors see your products first, with a Login button at the top. Off: the website opens on the sign-in page. The Android app always opens on sign-in." />
            {site.storefront !== false && (
              <div className="field"><label htmlFor="home-shop">Shop shown on the home page</label>
                <select id="home-shop" className="input" value={site.homeShop} onChange={(e) => setSite({ ...site, homeShop: e.target.value })}>
                  <option value="">First business (automatic)</option>
                  {(s.data.shops || []).map((b) => <option key={b.id} value={b.shop_slug} disabled={!b.shop_enabled}>{b.name}{b.shop_enabled ? '' : ' (shop closed)'}</option>)}
                </select>
              </div>
            )}
            <div className="field"><label>Home page style</label>
              <div className="skin-pick">
                {[['glass', '369Numis Glass', 'Pearl White, Royal Green or Luxury Black – visitors pick (default)'], ['editorial', '369Numis LUXURY EDITORIAL', "An elegant, Sotheby's-inspired luxury editorial experience for collectors, featuring sophisticated typography, heritage-inspired visuals, premium product presentation and three refined colour variations. Visitors pick Pearl Heritage, Emerald Royal or Royal Obsidian; it styles the whole site and the Android app."], ['royalblack', 'Royal Black & Gold', 'Royal black, champagne gold, coins & notes header (always dark)'], ['signature', 'Signature', 'Royal pearl white, deep navy, champagne gold'], ['noir', 'Black & Gold', 'Obsidian black, royal gold (light + dark)'], ['luxe', 'Royal Luxury', 'Pearl white, navy, champagne gold'], ['rheritage', 'Royal Heritage', 'Navy top, heritage gold, ivory (light + dark)'], ['problue', 'Professional Blue', 'Clean blue & white, no gold'], ['pearl', 'Royal Pearl', 'Pearl white, champagne gold, serif headings'], ['royal', 'Royal White', 'White, navy band, gold – Discover History'], ['navy', 'Navy & Gold', '369Numis brand: navy, gold, ivory'], ['aurora', 'Aurora', 'Pearl white, glowing colours (default)'], ['classic', 'Classic', 'Royal purple top'], ['vault', 'Vault', 'Notes & coins photo, gold'], ['sunrise', 'Sunrise', 'Logo gradient, shine'],
                  ['midnight', 'Midnight', 'Dark glass, glowing colours'], ['ivory', 'Ivory', 'Cream & gold, classic serif'], ['heritage', 'Heritage', 'Old paper, maroon'], ['emerald', 'Emerald', 'Currency green & gold'],
                  ['ocean', 'Ocean', 'Teal-blue, floating search'], ['rose', 'Rose', 'Soft blush, rounded']].map(([k, n, d]) => (
                  <button key={k} type="button" className={'skin-opt sk-' + k + ((site.homeSkin || 'glass') === k ? ' on' : '')} onClick={() => setSite({ ...site, homeSkin: k })}>
                    <i /><b>{n}</b><small>{d}</small>
                  </button>
                ))}
              </div>
              <a className="small" href={'/?skin=' + (site.homeSkin || 'glass')} target="_blank" rel="noreferrer">Preview this style ↗</a>
            </div>
            <div className="field"><label htmlFor="cat-click">When a shopper taps a “Shop by category” icon</label>
              <select id="cat-click" className="input" value={site.catClick || 'scroll'} onChange={(e) => setSite({ ...site, catClick: e.target.value })}>
                <option value="scroll">Show that category and scroll to its first product (recommended)</option>
                <option value="open">Open the first product of that category</option>
              </select>
            </div>
            <Input label="Authenticity promise (optional)" as="textarea" maxLength={240} value={site.authenticity || ''} onChange={(e) => setSite({ ...site, authenticity: e.target.value })}
              hint="Shown to buyers on the product page and cart, before checkout. Leave empty unless you really offer it (for example a money-back promise on items proven not genuine). Ask a lawyer about the wording." />
            <Btn busy={busy} onClick={async () => { if (await run(() => put('/admin/site', site), 'Saved')) after(); }}>Save</Btn>
          </Section>
        )}

        {open === 'ai' && <AdminAgentSettings Section={Section} />}

        <Section icon={Sliders} c="c-teal" title="Features" id="features">
          <Switch checked={feat.reminderEmails} onChange={(x) => setFeat({ ...feat, reminderEmails: x })} label="Send reminder emails" />
          <Switch checked={feat.dailyBackup} onChange={(x) => setFeat({ ...feat, dailyBackup: x })} label="Automatic nightly backup (2:30 AM)" />
          <Input label="Automatic backups to keep (per business)" type="number" min="3" max="90" value={feat.backupKeep} onChange={(e) => setFeat({ ...feat, backupKeep: e.target.value })} />
          <Switch checked={feat.monthlyRestoreTest !== false} onChange={(x) => setFeat({ ...feat, monthlyRestoreTest: x })} label="Test the latest backup once a month (owners are told if it fails)" />
          <Input label="Off-site copy folder (optional)" value={feat.backupCopyDir || ''} onChange={(e) => setFeat({ ...feat, backupCopyDir: e.target.value })} placeholder="D:\\369numis-backups" hint="A second copy of every backup goes here – best on another disk, or a folder your cloud drive (Google Drive, OneDrive) syncs. Leave empty for none." />
          <Btn busy={busy} onClick={async () => { if (await run(() => put('/admin/features', feat), 'Saved')) after(); }}>Save</Btn>
        </Section>

        <Section icon={Server} c="c-red" title="System" id="system">
          {!sys.data ? <Spinner /> : (
            <div className="kv small">
              <div><span>App version</span><b>{sys.data.app}</b></div>
              <div><span>Website</span><b>{sys.data.publicUrl}</b></div>
              <div><span>Node.js</span><b>{sys.data.node}</b></div>
              <div><span>Server</span><b>{sys.data.platform}</b></div>
              <div><span>Database</span><b>{sys.data.database.name} · {(sys.data.database.size / 1048576).toFixed(1)} MB</b></div>
              <div><span>PostgreSQL</span><b>{sys.data.database.version}</b></div>
              <div><span>Files</span><b>{(sys.data.dataSize / 1048576).toFixed(1)} MB</b></div>
              <div><span>Data folder</span><b style={{ wordBreak: 'break-all' }}>{sys.data.dataDir}</b></div>
              <div><span>Email</span><b className={sys.data.mailConfigured ? 't-green' : 't-red'}>{sys.data.mailConfigured ? 'Configured' : 'Not set up'}</b></div>
              <div><span>Photo sizes</span><b className={sys.data.imageSizes ? 't-green' : 't-red'}>{sys.data.imageSizes ? 'Working' : 'Not working – run the installer again'}</b></div>
              <div><span>Last backup</span><b>{sys.data.lastBackup ? dateTime(sys.data.lastBackup.created_at) : '—'}</b></div>
              <div><span>Running for</span><b>{Math.floor(sys.data.uptimeSec / 3600)} h {Math.floor((sys.data.uptimeSec % 3600) / 60)} min · {sys.data.memoryMb} MB RAM</b></div>
            </div>
          )}
          {sys.data?.speed && <SpeedPanel s={sys.data.speed} reload={sys.reload} />}
        </Section>
      </div>
      </OpenCtx.Provider>
    </Layout>
  );
}

/** Admin → System: how fast the website answers (since the app started), slow database queries, disk and memory. */
function SpeedPanel({ s, reload }) {
  const worst = s.routes.slice(0, 12);
  const slowAny = s.routes.some((r) => r.p95 > s.thresholds.slowRequestMs);
  const diskLow = s.disk && s.disk.totalMb && s.disk.freeMb / s.disk.totalMb < 0.1;
  return (
    <div className="speed-panel mt">
      <div className="flex between center-v"><h3 className="m0">Speed</h3><button className="btn ghost small" onClick={reload}>Refresh</button></div>
      <div className="kv small">
        <div><span>Status</span><b className={slowAny || diskLow || s.errors ? 't-orange' : 't-green'}>{slowAny ? 'Some pages are slow' : diskLow ? 'Disk almost full' : s.errors ? `${s.errors} server errors` : 'Fast'}</b></div>
        <div><span>Requests since start</span><b>{s.requests} · {s.errors} errors</b></div>
        <div><span>Database queries</span><b>{s.queries} · {s.slowQueryCount} slower than {s.thresholds.slowQueryMs} ms</b></div>
        {s.db && <div><span>Database connections</span><b>{s.db.open} open · {s.db.idle} idle · {s.db.waiting} waiting</b></div>}
        {s.disk && <div><span>Disk free</span><b className={diskLow ? 't-red' : ''}>{(s.disk.freeMb / 1024).toFixed(1)} GB of {(s.disk.totalMb / 1024).toFixed(1)} GB</b></div>}
        <div><span>Server memory</span><b>{s.systemFreeMemMb} MB free of {s.systemMemMb} MB · CPU load {s.load[0]} ({s.cpus} cores)</b></div>
      </div>
      {worst.length > 0 && (
        <div className="table-wrap mt"><table className="speed-table">
          <thead><tr><th>Page / data</th><th>Count</th><th>Typical</th><th>Slowest 5%</th><th>Max</th></tr></thead>
          <tbody>{worst.map((r) => (
            <tr key={r.route} className={r.p95 > s.thresholds.slowRequestMs ? 't-red' : ''}><td className="mono">{r.route}</td><td>{r.count}</td><td>{r.p50} ms</td><td>{r.p95} ms</td><td>{r.max} ms</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {s.slowQueries.length > 0 && (
        <details className="mt small"><summary>Slow database queries ({s.slowQueries.length})</summary>
          {s.slowQueries.map((q, k) => <div key={k} className="mono tiny">{q.ms} ms · {q.sql}</div>)}
        </details>
      )}
      <p className="tiny t-muted">Measured on this server since the app last started. Slow requests (over {s.thresholds.slowRequestMs} ms) and slow queries are also written to the server log; admins get an email when the site is slow, shows many errors, or the disk is almost full.</p>
    </div>
  );
}

export function AdminUsers() {
  const { me } = useApp();
  const toast = useToast(); const confirm = useConfirm();
  const list = useLoad(() => get('/admin/users'), []);
  async function update(u, patch, msg) {
    if (!await confirm({ title: msg, message: u.email, ok: 'Yes', danger: patch.status === 'disabled' })) return;
    try { await put('/admin/users/' + u.id, patch); list.reload(); } catch (e) { toast(e, 'err'); }
  }
  return (
    <Layout>
      <TopBar title="Users" back="/admin" />
      <div className="page narrow">
        <ErrorBox error={list.error} onRetry={list.reload} />
        {!list.data ? <Spinner /> : (
          <div className="list">
            {list.data.map((u) => (
              <div key={u.id} className="row" style={{ opacity: u.status === 'disabled' ? 0.55 : 1, alignItems: 'flex-start' }}>
                <div className={'icon-circle ' + (u.is_admin ? 'c-red' : 'c-blue')}>{u.is_admin ? <Crown size={18} /> : <Users size={18} />}</div>
                <div className="grow">
                  <div className="title">{u.name || u.email}{u.status === 'disabled' && <span className="pill" style={{ marginLeft: 6 }}>disabled</span>}</div>
                  <div className="sub">{u.email}{u.phone ? ' · ' + u.phone : ''}</div>
                  <div className="sub">{u.businesses || 'No business'} · {u.last_login_at ? 'seen ' + relTime(u.last_login_at) : 'never signed in'}</div>
                  <div className="user-ai">
                    <Sparkles size={14} /><span className="small">AI features</span>
                    {u.is_admin ? <span className="pill purple">Always on (admin)</span> : (
                      <label className="switch" title="AI features"><input type="checkbox" aria-label={'AI features for ' + (u.name || u.email)} checked={!!u.ai_enabled} onChange={async (e) => { const on = e.target.checked;
                        try { await put('/admin/users/' + u.id, { aiEnabled: on }); list.setData((d) => d.map((x) => (x.id === u.id ? { ...x, ai_enabled: on } : x))); toast(on ? 'AI turned on for ' + (u.name || u.email) : 'AI turned off', 'ok'); } catch (e) { toast(e, 'err'); }
                      }} /><span /></label>
                    )}
                    {!u.is_admin && <span className="tiny t-muted">{u.ai_enabled ? 'On' : 'Off'}</span>}
                  </div>
                  {u.id !== me.user.id && (
                    <div className="flex gap wrap" style={{ marginTop: 6 }}>
                      {u.status === 'disabled'
                        ? <button className="btn small secondary" onClick={() => update(u, { status: 'active' }, 'Enable this account?')}><CheckCircle2 size={14} />Enable</button>
                        : <button className="btn small secondary t-red" onClick={() => update(u, { status: 'disabled' }, 'Disable this account? They are signed out everywhere.')}><Ban size={14} />Disable</button>}
                      <button className="btn small ghost" onClick={() => update(u, { isAdmin: !u.is_admin }, u.is_admin ? 'Remove admin rights?' : 'Make this person an admin? They can change all settings.')}>{u.is_admin ? 'Remove admin' : 'Make admin'}</button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}

export function AdminBusinesses() {
  const list = useLoad(() => get('/admin/businesses'), []);
  return (
    <Layout>
      <TopBar title="Businesses" back="/admin" />
      <div className="page narrow">
        <ErrorBox error={list.error} onRetry={list.reload} />
        {!list.data ? <Spinner /> : (
          <div className="list">
            {list.data.map((b) => (
              <div key={b.id} className="row">
                <div className="icon-circle c-purple"><Building2 size={18} /></div>
                <div className="grow"><div className="title">{b.name}</div><div className="sub">{b.owner} · {b.members} members · {b.items} items · {b.bills} bills · since {dateTime(b.created_at).split(',')[0]}</div></div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}

/* ---------------- Partner requests: a new business gets access only after approval ---------------- */
const P_STATUS = { pending: ['Waiting', 'orange'], approved: ['Approved', 'green'], rejected: ['Rejected', 'red'] };
export function AdminPartners() {
  const [f, setF] = useState('pending');
  const list = useLoad(() => get('/admin/partners' + (f ? `?status=${f}` : '')), [f]);
  const [act, setAct] = useState(null); // { p, kind }
  return (
    <Layout>
      <TopBar title="Partner requests" back="/admin" />
      <div className="page narrow">
        <p className="small t-muted" style={{ marginTop: 0 }}>People who register a business get no stock, bills or khata until you approve them here. Till then they can only shop as customers.</p>
        <div className="mb"><Seg value={f} onChange={setF} options={[{ value: 'pending', label: 'Waiting' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }, { value: '', label: 'All' }]} /></div>
        <ErrorBox error={list.error} onRetry={list.reload} />
        {!list.data ? <Spinner /> : !list.data.length ? <div className="card pad center t-muted">{f === 'pending' ? 'No requests waiting.' : 'Nothing here.'}</div> : list.data.map((p) => {
          const [t, c] = P_STATUS[p.status];
          return (
            <div key={p.id} className="card pad mb">
              <div className="flex gap" style={{ alignItems: 'center' }}>
                <div className="icon-circle c-orange"><Handshake size={18} /></div>
                <div className="grow" style={{ minWidth: 0 }}><b>{p.business_name}</b><div className="tiny t-muted">{dateTime(p.created_at)}</div></div>
                <span className={'pill ' + c}>{t}</span>
              </div>
              <dl className="kv mt small">
                <><dt>Name</dt><dd>{p.name || '—'}</dd></>
                <><dt>Email</dt><dd>{p.email}</dd></>
                <><dt>Mobile</dt><dd>{p.phone || p.user_phone || '—'}</dd></>
                {p.city && <><dt>City</dt><dd>{p.city}</dd></>}
                {p.note && <><dt>Note</dt><dd>{p.note}</dd></>}
                {p.plan_name && <><dt>Plan</dt><dd>{p.plan_name} · ₹{Number(p.plan_price).toLocaleString('en-IN')} / {p.plan_days} days</dd></>}
                {p.status === 'rejected' && p.reason && <><dt>Reason</dt><dd>{p.reason}</dd></>}
                {p.status === 'approved' && <><dt>Business</dt><dd>{p.business || p.business_name}</dd></>}
              </dl>
              {p.consent_at && <button type="button" className="btn ghost small mt" onClick={() => setAct({ p, kind: 'consent' })}><FileText size={15} />Signed consent letter · {dateTime(p.consent_at)}</button>}
              {p.status === 'pending' && (
                <div className="grid two mt">
                  <button className="btn green" onClick={() => setAct({ p, kind: 'approve' })}><CheckCircle2 size={17} />Approve</button>
                  <button className="btn danger secondary" onClick={() => setAct({ p, kind: 'reject' })}><XCircle size={17} />Reject</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {act?.kind === 'consent' && <ConsentView p={act.p} onClose={() => setAct(null)} />}
      {act && act.kind !== 'consent' && <PartnerDecision {...act} onClose={() => setAct(null)} onDone={() => { setAct(null); list.reload(); }} />}
    </Layout>
  );
}

function ConsentView({ p, onClose }) {
  const c = useLoad(() => get(`/admin/partners/${p.id}/consent`), [p.id]);
  return (
    <Sheet title={`Consent letter · ${p.business_name}`} onClose={onClose}>
      {!c.data ? <Spinner /> : <><div className="tiny t-muted mb">Accepted by {p.name || p.email} on {dateTime(c.data.at)}</div><div className="info-page consent-copy"><RichText text={c.data.text} /></div></>}
    </Sheet>
  );
}

function PartnerDecision({ p, kind, onClose, onDone }) {
  const [name, setName] = useState(p.business_name);
  const [reason, setReason] = useState('');
  const [planId, setPlanId] = useState(String(p.plan_id || ''));
  const [paid, setPaid] = useState(false);
  const [billing, setBilling] = useState(p.billing && p.billing !== 'custom' ? p.billing : 'monthly');
  const plans = useLoad(() => get('/admin/plans'), []);
  const [busy, run] = useAction();
  const approve = kind === 'approve';
  const chosen = (plans.data || []).find((x) => String(x.id) === planId);
  return (
    <Sheet title={approve ? 'Approve partner' : 'Reject request'} onClose={onClose} footer={
      <Btn className={'block' + (approve ? ' green' : ' danger')} busy={busy} disabled={approve && !name.trim()} onClick={async () => {
        if (await run(() => post(`/admin/partners/${p.id}/${kind}`, approve ? { businessName: name, planId: planId ? Number(planId) : undefined, paid, billing } : { reason }), approve ? 'Approved – the business is open' : 'Rejected')) onDone();
      }}>{approve ? 'Approve & open the business' : 'Reject'}</Btn>}>
      <p className="small" style={{ marginTop: 0 }}><b>{p.name}</b> ({p.email})</p>
      {approve
        ? <><Input label="Business name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          <div className="field"><label htmlFor="pd-plan">Plan</label>
            <select id="pd-plan" className="input" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">No plan now (give one later)</option>
              {(plans.data || []).filter((x) => x.active || String(x.id) === planId).map((x) => <option key={x.id} value={x.id}>{x.name} · ₹{Number(x.price).toLocaleString('en-IN')} · {x.days} days · {x.max_products || 'no'} limit{String(x.id) === String(p.plan_id) ? ' (asked for)' : ''}</option>)}
            </select>
          </div>
          {planId && (
            <div className="field"><label>Billing{p.billing && p.billing !== 'custom' && <span className="t-muted"> · they asked for {p.billing === 'trial' ? 'the free trial' : p.billing}</span>}</label>
              <Seg value={billing} onChange={setBilling} options={[{ value: 'monthly', label: 'Monthly' }, ...(chosen?.price_year > 0 ? [{ value: 'yearly', label: 'Yearly' }] : []), ...(chosen?.trial_days > 0 ? [{ value: 'trial', label: `${chosen.trial_days}-day trial` }] : []), { value: 'custom', label: `${chosen?.days || ''} days` }]} />
            </div>
          )}
          {planId && billing !== 'trial' && <Switch checked={paid} onChange={setPaid} label="Payment received" />}
          <p className="small t-muted">They become the owner of this business and get an email. They can add their own staff later.</p></>
        : <Input label="Reason (sent to them, optional)" as="textarea" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />}
    </Sheet>
  );
}

/* ---------------- Website analytics ---------------- */
function Bars({ data, k, alt }) {
  const max = Math.max(1, ...data.map((d) => d[k]));
  return (
    <>
      <div className="bars">{data.map((d) => <div key={d.day} className={'bar ' + (alt ? 'alt' : '')} style={{ height: `${(d[k] / max) * 100}%` }} title={`${d.day}: ${d[k]}`} />)}</div>
      <div className="bars-x"><span>{data[0]?.day.slice(5)}</span><span>max {max}</span><span>{data[data.length - 1]?.day.slice(5)}</span></div>
    </>
  );
}
function TopList({ title, rows, label, value }) {
  return (
    <div className="card pad mt">
      <b>{title}</b>
      {!rows.length ? <div className="small t-muted">No data yet.</div> : rows.map((r, i) => (
        <div key={i} className="flex small" style={{ justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid var(--border)' }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{label(r)}</span><b>{value(r)}</b></div>
      ))}
    </div>
  );
}
export function AdminAnalytics() {
  const [days, setDays] = useState('30');
  const a = useLoad(() => get('/admin/analytics?days=' + days), [days]);
  const d = a.data;
  const tile = (c, lbl, val, sub) => <div className={'stat ' + c} style={{ display: 'block' }}><div className="lbl">{lbl}</div><div className="val">{val}</div>{sub && <div className="tiny t-muted">{sub}</div>}</div>;
  const KIND = { app: 'App pages', shop: 'Shop page', product: 'Product pages', login: 'Login / register', catalogue: 'Catalogue links' };
  return (
    <Layout>
      <TopBar title="Website analytics" back="/admin" />
      <div className="page">
        <Seg value={days} onChange={setDays} options={[{ value: '1', label: 'Today' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '365', label: '1 year' }]} />
        <ErrorBox error={a.error} onRetry={a.reload} />
        {!d ? <Spinner /> : (
          <>
            <div className="grid two mt">
              {tile('blue', 'Visitors (people)', d.visitors, `${d.online} online now`)}
              {tile('purple', 'Visits', d.visits, `${d.views} page views`)}
              {tile('green', 'Registrations', d.registrations, `${d.customers} customers · ${d.businesses} business`)}
              {tile('orange', 'Shop orders', d.orders, `₹${Number(d.order_amount).toLocaleString('en-IN')}`)}
            </div>
            <div className="small t-muted mt">All time: {d.total_users} users ({d.total_customers} shop customers) · {d.total_businesses} businesses · {d.total_orders} orders</div>
            {d.daily.length > 1 && (
              <>
                <div className="card pad mt"><b>Visitors per day</b><Bars data={d.daily} k="visitors" /></div>
                <div className="card pad mt"><b>Registrations per day</b><Bars data={d.daily} k="registrations" alt /></div>
              </>
            )}
            <div className="grid two">
              <TopList title="Where visitors came from" rows={d.referrers} label={(r) => r.source} value={(r) => r.visitors} />
              <TopList title="Devices" rows={d.devices} label={(r) => ({ 'android-app': 'Android app', mobile: 'Mobile browser', desktop: 'Computer', tablet: 'Tablet' }[r.device] || r.device)} value={(r) => r.visitors} />
              <TopList title="Most viewed products" rows={d.products} label={(r) => `${r.code} · ${r.name} (${r.business})`} value={(r) => r.views} />
              <TopList title="Pages" rows={d.pages} label={(r) => r.path} value={(r) => r.views} />
              <TopList title="Kind of page" rows={d.kinds} label={(r) => KIND[r.kind] || r.kind} value={(r) => r.views} />
            </div>
            <p className="tiny t-muted mt">A visitor is one browser or phone (a random id, no personal data). A visit is a visitor on one day. Search engines and link-preview bots are not counted.</p>
          </>
        )}
      </div>
    </Layout>
  );
}

/** Admin → Sign-in screen: wallpaper (built-in or your own photo), glass and darkness, with a live preview beside it. */
function LoginLook({ version, look, after }) {
  const toast = useToast();
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [l, setL] = useState({ ...LOOK, ...(look || {}) });
  const [ver, setVer] = useState(version);
  useEffect(() => setVer(version), [version]);
  async function pick(file) {
    if (!file) return;
    setBusy(true);
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('This file is not a picture.')); i.src = url; });
      const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      await put('/admin/login-bg', { image: c.toDataURL('image/jpeg', 0.82) });
      setL({ ...l, photo: true });
      await after(); toast('Wallpaper saved', 'ok');
    } catch (e) { toast(e, 'err'); } finally { setBusy(false); if (ref.current) ref.current.value = ''; }
  }
  async function save() {
    setBusy(true);
    try { await put('/admin/login-look', l); await after(); toast('Sign-in screen saved', 'ok'); } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
  }
  const range = ({ k, label, min, max, unit = '%', hint }) => (
    <div className="range-row">
      <label htmlFor={'lk-' + k}>{label}</label><b>{l[k]}{unit}</b>
      <input id={'lk-' + k} type="range" min={min} max={max} value={l[k]} onChange={(e) => setL({ ...l, [k]: Number(e.target.value) })} />
      {hint && <span className="tiny t-muted" style={{ gridColumn: '1 / -1' }}>{hint}</span>}
    </div>
  );
  return (
    <div className="look-grid">
      <div>
        <b className="small">Wallpaper</b>
        <div className="flex gap mt mb" style={{ alignItems: 'center' }}>
          <div className="login-bg-prev" style={ver ? { backgroundImage: `url(/api/login-bg?v=${ver})` } : (l.photo ? undefined : { backgroundImage: 'none' })}>{!ver && !l.photo && <span className="tiny">None</span>}</div>
          <div style={{ flex: 1 }}>
            <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pick(e.target.files[0])} />
            <Btn className="small" busy={busy} onClick={() => ref.current.click()}><Upload size={16} />{ver ? 'Change wallpaper' : 'Upload your own'}</Btn>
            {!!ver && <button className="btn ghost small mt" onClick={async () => { try { await del('/admin/login-bg'); await after(); } catch (e) { toast(e, 'err'); } }}><RotateCcw size={16} />Use the built-in wallpaper</button>}
            <div className="tiny t-muted mt">{ver ? 'Your own photo is shown.' : 'Built-in: old notes & coins.'} A tall (phone size) photo works best.</div>
          </div>
        </div>
        {!ver && <Switch checked={l.photo} onChange={(x) => setL({ ...l, photo: x })} label="Photo wallpaper" hint="Off: plain purple-gold background." />}
        {range({ k: 'glass', label: "Glass fill", min: 5, max: 90, hint: "Low = more see-through card, high = more solid." })}
        {range({ k: 'blur', label: "Glass blur", min: 0, max: 40, unit: 'px', hint: "How much the wallpaper behind the card is blurred." })}
        {range({ k: 'shade', label: "Darken wallpaper", min: 0, max: 90, hint: "More dark = text easier to read." })}
        <div className="flex gap wrap">
          <Btn busy={busy} onClick={save}>Save</Btn>
          <button type="button" className="btn ghost" onClick={() => setL({ ...LOOK })}><RotateCcw size={16} />Default</button>
        </div>
        <div className="tiny t-muted mt">The preview changes as you move the sliders. Customers see it after you press Save.</div>
      </div>
      <LoginLookPreview look={l} bgVersion={ver} />
    </div>
  );
}


/* 369numis AI Smart Listing configuration: which AI steps run, limits, watermark, description template, categories + use in the last 30 days */
function AiListingConfig() {
  const toast = useToast();
  const s = useLoad(() => get('/admin/ai-listing'), []);
  const [c, setC] = useState(null);
  const [busy, run] = useAction();
  useEffect(() => { if (s.data) setC({ ...s.data, categories: (s.data.categories || []).join(', ') }); }, [s.data]);
  if (s.error) return <ErrorBox error={s.error} onRetry={s.reload} />;
  if (!c) return <Spinner />;
  const sw = (k, label, hint) => <Switch key={k} label={label} hint={hint} checked={!!c[k]} onChange={(x) => setC({ ...c, [k]: x })} />;
  const save = async () => { const r = await run(() => put('/admin/ai-listing', c), 'Saved'); if (r) { setC({ ...r, categories: (r.categories || []).join(', ') }); s.reload(); } else toast && null; };
  return (
    <>
      {sw('recognition', 'AI recognition', 'Reads the photos and suggests country, denomination, year, signature… (off: sellers fill in everything themselves)')}
      {sw('descriptions', 'Descriptions', 'Short summary, detailed description and background')}
      {sw('seo', 'SEO', 'Search title, search description, photo alt text and search tags')}
      {sw('condition', 'Condition assistant', 'A preliminary visual note the seller confirms (never a certified grade)')}
      {sw('pricing', 'Price suggestions', 'Only from real data: your sales, your listings, other 369numis listings')}
      {sw('enhancement', 'AI photo enhancement', 'AI enhance in the photo studio (glare, shadows, clarity); the original is always kept')}
      <div className="row2">
        <Select label="Watermark on shop photos" value={c.watermark} onChange={(e) => setC({ ...c, watermark: e.target.value })} options={[{ value: 'on', label: 'On – bottom-left mark' }, { value: 'off', label: 'Off' }]} hint="Originals are never marked." />
        <Input label="Watermark text" value={c.watermarkText} onChange={(e) => setC({ ...c, watermarkText: e.target.value })} maxLength={30} />
      </div>
      <div className="row2">
        <Input label="Photos per product" type="number" min="1" max="10" value={c.maxPhotos} onChange={(e) => setC({ ...c, maxPhotos: e.target.value })} />
        <Input label="Photos the AI reads" type="number" min="1" max="6" value={c.aiPhotos} onChange={(e) => setC({ ...c, aiPhotos: e.target.value })} />
      </div>
      <div className="row2">
        <Input label="AI readings per user per day" type="number" min="1" max="1000" value={c.perUserDaily} onChange={(e) => setC({ ...c, perUserDaily: e.target.value })} />
        <Select label="Fill in fields when the AI is at least" value={c.threshold} onChange={(e) => setC({ ...c, threshold: e.target.value })}
          options={[{ value: 'low', label: 'Low confidence' }, { value: 'medium', label: 'Medium confidence' }, { value: 'high', label: 'High confidence' }]} hint="Below this, every answer is only offered as “needs verification”." />
      </div>
      <Input label="Description template (added at the end)" as="textarea" value={c.template} onChange={(e) => setC({ ...c, template: e.target.value })} maxLength={400} hint="Optional. You can use {country}, {denomination} and {year}. e.g. “Ships in a protective sleeve.”" />
      <Input label="Categories the AI may choose (comma separated)" value={c.categories} onChange={(e) => setC({ ...c, categories: e.target.value })} hint="Empty = all your categories." />
      <Btn busy={busy} onClick={save}>Save</Btn>
      <div className="label mt2">Use in the last 30 days</div>
      {(s.data.usage || []).length ? (
        <table className="tbl small"><thead><tr><th>Action</th><th>Times</th><th>Users</th></tr></thead>
          <tbody>{s.data.usage.map((u) => <tr key={u.action}><td>{({ 'item.ai_listing': 'Photo readings', 'item.ai_regenerate': 'New wording', 'item.ai_enhance_photo': 'Photo enhancements', 'item.ai_check': 'Description checks' })[u.action] || u.action.replace('item.ai_', '')}</td><td>{u.n}</td><td>{u.users}</td></tr>)}</tbody></table>
      ) : <p className="small t-muted">Not used yet.</p>}
      <p className="small t-muted">Costs: see AI usage (monthly budget and the cost of each AI service). Which users may use AI: Users → AI on/off.</p>
    </>
  );
}
