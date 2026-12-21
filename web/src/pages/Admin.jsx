import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Image as ImageIcon, Palette, Mail, ShieldCheck, Sliders, Users, Building2, Server, History, ChevronRight, Upload, RotateCcw, Send, Download, Crown, Ban, CheckCircle2, BarChart3, Globe, Handshake, XCircle, Gift, HelpCircle } from 'lucide-react';
import { get, post, put, del } from '../api';
import { useApp, applyTheme } from '../store';
import { Layout, TopBar, loadImage } from '../components';
import { Spinner, ErrorBox, useLoad, useConfirm, useToast, Btn, Input, Switch, Seg, useAction, Sheet } from '../ui';
import { dateTime, relTime } from '../format';
import { AdminAgentSettings } from './Agent';
import { FestivalAdmin } from './Offers';
import { PagesAdmin } from './InfoPages';

function Section({ icon: Icon, c, title, children }) {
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
  const previewTheme = (t) => { setTheme(t); applyTheme(t, document.documentElement.getAttribute('data-theme')); };

  if (s.error) return <Layout><TopBar title="Admin" back="/more" /><div className="page"><ErrorBox error={s.error} onRetry={s.reload} /></div></Layout>;
  if (!brand) return <Layout><TopBar title="Admin" back="/more" /><Spinner /></Layout>;
  const presets = s.data.presets;
  return (
    <Layout>
      <TopBar title="Admin" back="/more" />
      <div className="page narrow">
        {!s.data.mailConfigured && <div className="warn-box small mb"><b>Email is not set up.</b> Sign-in codes cannot be sent until you fill in the Email (SMTP) section below.</div>}

        <Section icon={ImageIcon} c="c-purple" title="Logo & name">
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

        <Section icon={ImageIcon} c="c-blue" title="Sign-in screen photo">
          <LoginBgPicker version={s.data.branding.loginBgVersion || 0} after={after} />
        </Section>

        <Section icon={Palette} c="c-orange" title="Theme">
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
          <div className="field"><label>Default mode for new users</label>
            <Seg value={theme.defaultMode} onChange={(m) => setTheme({ ...theme, defaultMode: m })} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'Auto' }]} />
          </div>
          <Btn busy={busy} onClick={async () => { if (await run(() => put('/admin/theme', theme), 'Theme saved for everyone')) after(); }}>Save theme</Btn>
        </Section>

        <Section icon={Gift} c="c-red" title="Festival offer (home page pop-up)">
          <FestivalAdmin />
        </Section>

        <Section icon={HelpCircle} c="c-teal" title="Help & T&C pages (website)">
          <PagesAdmin />
        </Section>

        <Section icon={Mail} c="c-blue" title="Email (SMTP)">
          {smtp.fromConfigFile && <div className="muted-box small mb">Now using the email from the server’s config file ({smtp.fileUser || smtp.fileHost}). Fill this in to override it.</div>}
          <div className="flex gap wrap mb">
            <button type="button" className="chip" onClick={() => setSmtp({ ...smtp, host: 'smtp.gmail.com', port: 587, secure: false })}>Gmail</button>
            <button type="button" className="chip" onClick={() => setSmtp({ ...smtp, host: 'smtp.office365.com', port: 587, secure: false })}>Outlook</button>
            <button type="button" className="chip" onClick={() => setSmtp({ ...smtp, host: 'smtp.zoho.in', port: 465, secure: true })}>Zoho</button>
          </div>
          <div className="row2">
            <Input label="SMTP host" value={smtp.host} onChange={(e) => setSmtp({ ...smtp, host: e.target.value.trim() })} placeholder="smtp.gmail.com" />
            <Input label="Port" type="number" value={smtp.port} onChange={(e) => setSmtp({ ...smtp, port: e.target.value, secure: e.target.value === '465' ? true : smtp.secure })} />
          </div>
          <Input label="Username (email)" value={smtp.user} onChange={(e) => setSmtp({ ...smtp, user: e.target.value.trim() })} autoComplete="off" />
          <Input label={smtp.hasPassword ? 'Password / app password (saved — leave empty to keep)' : 'Password / app password'} type="password" value={smtp.pass} onChange={(e) => setSmtp({ ...smtp, pass: e.target.value })} autoComplete="new-password"
            hint="For Gmail: Google Account → Security → 2-Step Verification → App passwords. It is stored encrypted." />
          <div className="row2">
            <Input label="From name" value={smtp.fromName} onChange={(e) => setSmtp({ ...smtp, fromName: e.target.value })} placeholder={brand.appName} />
            <Input label="From address" type="email" value={smtp.from} onChange={(e) => setSmtp({ ...smtp, from: e.target.value.trim() })} placeholder="Same as username" />
          </div>
          <Switch checked={smtp.secure} onChange={(x) => setSmtp({ ...smtp, secure: x })} label="Use SSL (port 465)" hint="Leave off for port 587 (STARTTLS)." />
          <Btn busy={busy} onClick={async () => { if (await run(() => put('/admin/smtp', smtp), 'Email settings saved')) after(); }}>Save</Btn>
          <div className="flex gap mt2" style={{ alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}><Input label="Send a test email to" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value.trim())} /></div>
            <Btn className="secondary" busy={busy} onClick={() => run(() => post('/admin/smtp/test', { to: testTo }), 'Test email sent — check the inbox')} style={{ marginBottom: 14 }}><Send size={16} />Test</Btn>
          </div>
        </Section>

        <Section icon={ShieldCheck} c="c-green" title="Sign-in rules">
          <Switch checked={auth.registrationOpen} onChange={(x) => setAuth({ ...auth, registrationOpen: x })} label="Anyone can register" hint="Off: only invited people can register." />
          <Switch checked={auth.allowPin} onChange={(x) => setAuth({ ...auth, allowPin: x })} label="Allow PIN sign-in" />
          <Switch checked={auth.allowBiometric} onChange={(x) => setAuth({ ...auth, allowBiometric: x })} label="Allow fingerprint / passkey sign-in" />
          <div className="row2">
            <Input label="Email code valid for (minutes)" type="number" min="3" max="30" value={auth.otpMinutes} onChange={(e) => setAuth({ ...auth, otpMinutes: e.target.value })} />
            <Input label="“Keep me signed in”: stay signed in for (days)" type="number" min="1" max="365" value={auth.sessionDays} onChange={(e) => setAuth({ ...auth, sessionDays: e.target.value })} />
            <Input label="Otherwise sign out after (minutes without use)" type="number" min="5" max="1440" value={auth.idleMinutes ?? 30} onChange={(e) => setAuth({ ...auth, idleMinutes: e.target.value })} hint="Without “Keep me signed in” the sign-in also ends when the app or browser is closed." />
          </div>
          <Btn busy={busy} onClick={async () => { if (await run(() => put('/admin/auth', auth), 'Saved')) after(); }}>Save</Btn>
        </Section>

        {site && (
          <Section icon={Globe} c="c-blue" title="Website home page">
            <Switch checked={site.storefront !== false} onChange={(x) => setSite({ ...site, storefront: x })} label="Open the website on the online shop" hint="Visitors see your products first, with a Login button at the top. Off: the website opens on the sign-in page. The Android app always opens on sign-in." />
            {site.storefront !== false && (
              <div className="field"><label htmlFor="home-shop">Shop shown on the home page</label>
                <select id="home-shop" className="input" value={site.homeShop} onChange={(e) => setSite({ ...site, homeShop: e.target.value })}>
                  <option value="">First business (automatic)</option>
                  {(s.data.shops || []).map((b) => <option key={b.id} value={b.shop_slug} disabled={!b.shop_enabled}>{b.name}{b.shop_enabled ? '' : ' (shop closed)'}</option>)}
                </select>
              </div>
            )}
            <Btn busy={busy} onClick={async () => { if (await run(() => put('/admin/site', site), 'Saved')) after(); }}>Save</Btn>
          </Section>
        )}

        <AdminAgentSettings Section={Section} />

        <Section icon={Sliders} c="c-teal" title="Features">
          <Switch checked={feat.reminderEmails} onChange={(x) => setFeat({ ...feat, reminderEmails: x })} label="Send reminder emails" />
          <Switch checked={feat.dailyBackup} onChange={(x) => setFeat({ ...feat, dailyBackup: x })} label="Automatic nightly backup (2:30 AM)" />
          <Input label="Automatic backups to keep (per business)" type="number" min="3" max="90" value={feat.backupKeep} onChange={(e) => setFeat({ ...feat, backupKeep: e.target.value })} />
          <Btn busy={busy} onClick={async () => { if (await run(() => put('/admin/features', feat), 'Saved')) after(); }}>Save</Btn>
        </Section>

        <div className="section-title"><h2>Manage</h2></div>
        <div className="list">
          <button className="row" onClick={() => nav('/admin/market')}><div className="icon-circle c-orange"><Crown size={18} /></div><div className="grow"><div className="title">Partners & plans</div><div className="sub">Home page order with preview, plans, product limits, report</div></div>{s.data?.planRequests > 0 && <span className="pill orange">{s.data.planRequests} plan request{s.data.planRequests === 1 ? '' : 's'}</span>}<ChevronRight size={18} className="t-muted" /></button>
          <button className="row" onClick={() => nav('/admin/partners')}><div className="icon-circle c-orange"><Handshake size={18} /></div><div className="grow"><div className="title">Partner requests</div><div className="sub">Approve new businesses before they get access</div></div>{s.data?.pendingPartners > 0 && <span className="pill orange">{s.data.pendingPartners} waiting</span>}<ChevronRight size={18} className="t-muted" /></button>
          <button className="row" onClick={() => nav('/admin/analytics')}><div className="icon-circle c-green"><BarChart3 size={18} /></div><div className="grow"><div className="title">Website analytics</div><div className="sub">Visitors, visits, registrations, orders</div></div><ChevronRight size={18} className="t-muted" /></button>
          <button className="row" onClick={() => nav('/admin/users')}><div className="icon-circle c-blue"><Users size={18} /></div><div className="grow"><div className="title">Users</div><div className="sub">Disable accounts, make admins</div></div><ChevronRight size={18} className="t-muted" /></button>
          <button className="row" onClick={() => nav('/admin/businesses')}><div className="icon-circle c-purple"><Building2 size={18} /></div><div className="grow"><div className="title">Businesses</div></div><ChevronRight size={18} className="t-muted" /></button>
          <button className="row" onClick={() => nav('/admin/activity')}><div className="icon-circle c-teal"><History size={18} /></div><div className="grow"><div className="title">Admin activity</div></div><ChevronRight size={18} className="t-muted" /></button>
          <a className="row" href="/download/android"><div className="icon-circle c-green"><Download size={18} /></div><div className="grow"><div className="title">Android app (APK)</div><div className="sub">Share this link with your staff</div></div></a>
        </div>

        <Section icon={Server} c="c-red" title="System">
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
              <div><span>Last backup</span><b>{sys.data.lastBackup ? dateTime(sys.data.lastBackup.created_at) : '—'}</b></div>
              <div><span>Running for</span><b>{Math.floor(sys.data.uptimeSec / 3600)} h {Math.floor((sys.data.uptimeSec % 3600) / 60)} min · {sys.data.memoryMb} MB RAM</b></div>
            </div>
          )}
        </Section>
      </div>
    </Layout>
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
      {act && <PartnerDecision {...act} onClose={() => setAct(null)} onDone={() => { setAct(null); list.reload(); }} />}
    </Layout>
  );
}

function PartnerDecision({ p, kind, onClose, onDone }) {
  const [name, setName] = useState(p.business_name);
  const [reason, setReason] = useState('');
  const [planId, setPlanId] = useState(String(p.plan_id || ''));
  const [paid, setPaid] = useState(false);
  const plans = useLoad(() => get('/admin/plans'), []);
  const [busy, run] = useAction();
  const approve = kind === 'approve';
  return (
    <Sheet title={approve ? 'Approve partner' : 'Reject request'} onClose={onClose} footer={
      <Btn className={'block' + (approve ? ' green' : ' danger')} busy={busy} disabled={approve && !name.trim()} onClick={async () => {
        if (await run(() => post(`/admin/partners/${p.id}/${kind}`, approve ? { businessName: name, planId: planId ? Number(planId) : undefined, paid } : { reason }), approve ? 'Approved – the business is open' : 'Rejected')) onDone();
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
          {planId && <Switch checked={paid} onChange={setPaid} label="Payment received" />}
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

/** Admin → the photo behind the sign-in / sign-up screens (dark glass on top). */
function LoginBgPicker({ version, after }) {
  const toast = useToast();
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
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
      await after(); toast('Photo saved', 'ok');
    } catch (e) { toast(e, 'err'); } finally { setBusy(false); if (ref.current) ref.current.value = ''; }
  }
  return (
    <div className="flex gap" style={{ alignItems: 'center' }}>
      <div className="login-bg-prev" style={version ? { backgroundImage: `url(/api/login-bg?v=${version})` } : undefined}>{!version && <span className="tiny">Default</span>}</div>
      <div style={{ flex: 1 }}>
        <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pick(e.target.files[0])} />
        <Btn className="small" busy={busy} onClick={() => ref.current.click()}><Upload size={16} />{version ? 'Change photo' : 'Add photo'}</Btn>
        {!!version && <button className="btn ghost small mt" onClick={async () => { try { await del('/admin/login-bg'); await after(); } catch (e) { toast(e, 'err'); } }}><RotateCcw size={16} />Default backdrop</button>}
        <div className="tiny t-muted mt">A photo of notes / coins, tall (phone) size works best. It is darkened so the text stays readable.</div>
      </div>
    </div>
  );
}
