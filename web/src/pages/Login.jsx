import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, User, Store, Phone, KeyRound, Fingerprint, ArrowLeft, Delete, ShieldCheck, ShoppingBag, Briefcase, MapPin, Clock } from 'lucide-react';
import { startAuthentication } from '@simplewebauthn/browser';
import { post, get } from '../api';
import { useApp } from '../store';
import { Btn, Input, OtpInput, useToast, KeepSignedIn, useLoad } from '../ui';
import { bio, isApp, webauthnSupported } from '../native';
import { CustomerAuth } from './Shop';
import { UserAvatar } from '../components';

const lastEmail = () => { try { return localStorage.getItem('sh_last_email') || ''; } catch (e) { return ''; } };
const lastName = () => { try { return localStorage.getItem('sh_last_name') || ''; } catch (e) { return ''; } };
const ls = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
/** This device remembers the last account (with a PIN): only the PIN is asked. Security → "Quick sign-in" turns it off. */
const quickReady = (auth) => auth.allowPin !== false && !!lastEmail() && ls('sh_last_pin') === '1' && ls('sh_quick') !== '0';

export default function Login() {
  const { settings, acceptMe } = useApp();
  const toast = useToast();
  const setup = !!settings?.setup;
  const [mode, setMode] = useState(setup ? 'register' : new URLSearchParams(window.location.search).get('partner') ? 'register' : lastEmail() ? 'login' : (settings?.auth?.registrationOpen ? 'register' : 'login'));
  const [step, setStep] = useState(() => (!settings?.setup && !new URLSearchParams(window.location.search).get('partner') && quickReady(settings?.auth || {}) ? 'quick' : 'start')); // quick | start | otp | pin
  const [email, setEmail] = useState(lastEmail());
  const [name, setName] = useState('');
  const [bizName, setBizName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  // "Become a partner" → a plan: /login?partner=1&plan=3
  const qs = new URLSearchParams(window.location.search);
  const [planId, setPlanId] = useState(() => qs.get('plan') || '');
  const plansList = useLoad(() => (qs.get('partner') || qs.get('plan') ? get('/market/plans') : Promise.resolve({ plans: [] })), []);
  const [who, setWhoState] = useState(() => { if (new URLSearchParams(window.location.search).get('partner')) return 'partner'; try { return localStorage.getItem('sh_login_who') || (isApp() ? 'partner' : 'customer'); } catch (e) { return 'customer'; } });
  const setWho = (w) => { setWhoState(w); try { localStorage.setItem('sh_login_who', w); } catch (e) { /* ignore */ } };
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [timer, setTimer] = useState(0);
  const [bioState, setBioState] = useState({ available: false, enrolled: false });
  const b = settings?.branding || {};
  const auth = settings?.auth || {};

  useEffect(() => { bio.status().then(setBioState).catch(() => {}); }, []);
  useEffect(() => { if (timer <= 0) return undefined; const t = setTimeout(() => setTimer(timer - 1), 1000); return () => clearTimeout(t); }, [timer]);

  const nav = useNavigate();
  const done = (m) => {
    acceptMe(m);
    // a new partner lands on their account page, which shows the approval status
    if (!m.business && m.partner?.status === 'pending') nav('/account', { replace: true });
    toast(`Welcome${m.user.name ? ', ' + m.user.name.split(' ')[0] : ''}!`, 'ok'); };
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { toast(e, 'err'); } finally { setBusy(false); } };

  const sendCode = () => run(async () => {
    const purpose = mode === 'register' ? 'register' : 'login';
    const r = await post('/auth/otp/send', { email, purpose, name, businessName: bizName, phone, city, planId: mode === 'register' && planId ? Number(planId) : undefined });
    setStep('otp'); setCode(''); setTimer(r.resendAfter || 30);
    setSentTo(r.to || email);
    toast(`Code sent to ${r.to || email}`, 'ok');
  });
  const verify = (c = code) => run(async () => {
    const m = await post('/auth/otp/verify', { email, purpose: mode === 'register' ? 'register' : 'login', code: c });
    done(m);
  });
  const pinLogin = (p = pin) => run(async () => {
    try { done(await post('/auth/pin/login', { email, pin: p })); } catch (e) { setPin(''); throw e; }
  });
  const fingerprint = () => run(async () => {
    if (isApp()) {
      let key;
      try { key = await bio.unlock(); } // shows the Android fingerprint prompt
      catch (e) { if (e.code === 'CANCELLED') return; throw e; }
      try { done(await post('/auth/device/login', { deviceId: key.deviceId, secret: key.secret })); }
      catch (e) { if (e.status === 401) { await bio.clear(); setBioState({ available: true, enrolled: false }); } throw e; }
      return;
    }
    const { options, challengeId } = await post('/auth/webauthn/login/options', email ? { email } : {});
    const response = await startAuthentication({ optionsJSON: options });
    done(await post('/auth/webauthn/login/verify', { challengeId, response }));
  });

  const header = (
    <>
      <img className="auth-logo" src={`/brand/logo.png?v=${b.logoVersion || 0}`} alt={b.appName} />
      <p className="tag">{b.tagline}</p>
    </>
  );

  if (step === 'otp') {
    return (
      <div className="auth"><div className="auth-card">
        {header}
        <div className="card">
          <button className="btn ghost small" onClick={() => setStep('start')}><ArrowLeft size={16} />Change email</button>
          <h2 className="center mt" style={{ fontSize: 20 }}>Enter the 6-digit code</h2>
          <p className="center t-muted small">We sent it to <b>{sentTo || email}</b>. Check spam if you don’t see it.</p>
          <OtpInput value={code} onChange={setCode} onComplete={(c) => verify(c)} autoFocus />
          <Btn className="block mt2" busy={busy} disabled={code.length !== 6} onClick={() => verify()}>{mode === 'register' ? 'Create account' : 'Verify & sign in'}</Btn>
          <div className="center mt small">
            {timer > 0 ? <span className="t-muted">Resend code in {timer}s</span> : <button className="btn ghost small" onClick={sendCode} disabled={busy}>Resend code</button>}
          </div>
        </div>
      </div></div>
    );
  }

  if (step === 'pin' || step === 'quick') {
    const quick = step === 'quick';
    const press = (d) => { if (pin.length >= 6) return; const p = pin + d; setPin(p); if (p.length === 6) pinLogin(p); };
    const finger = auth.allowBiometric !== false && ((isApp() && bioState.enrolled) || (!isApp() && webauthnSupported() && ls('sh_last_passkey') === '1'));
    return (
      <div className="auth"><div className="auth-card">
        {!quick && header}
        {quick && <a href="/" className="back-shop"><ArrowLeft size={16} /> Back to the shop</a>}
        <div className="card">
          {quick ? (
            <div className="quick-who">
              <UserAvatar user={{ avatarData: ls('sh_last_avatar') }} size={78} />
              <h2 style={{ fontSize: 20, margin: '6px 0 0' }}>Welcome back{lastName() ? ', ' + lastName().split(' ')[0] : ''}</h2>
              <p className="t-muted small" style={{ margin: 0 }}>Enter your PIN to continue</p>
            </div>
          ) : (<>
            <button className="btn ghost small" onClick={() => { setStep('start'); setPin(''); }}><ArrowLeft size={16} />Back</button>
            <h2 className="center mt" style={{ fontSize: 20 }}>Enter your PIN</h2>
            <p className="center t-muted small">{email}</p>
          </>)}
          <div className="pin-dots">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
          <div className="keypad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} onClick={() => press(d)} disabled={busy}>{d}</button>)}
            <button onClick={() => setPin(pin.slice(0, -1))} aria-label="Delete"><Delete size={22} /></button>
            <button onClick={() => press('0')} disabled={busy}>0</button>
            <button onClick={() => pinLogin()} disabled={busy || pin.length < 4} aria-label="Sign in" style={{ background: 'var(--primary)', color: '#fff' }}>{busy ? <span className="spin" /> : '→'}</button>
          </div>
          <input className="input mt" type="password" inputMode="numeric" autoComplete="current-password" placeholder="or type PIN here" value={pin} maxLength={6}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter' && pin.length >= 4) pinLogin(); }} />
          {quick && finger && <button type="button" className="btn secondary block mt" onClick={fingerprint} disabled={busy}><Fingerprint size={18} />Use fingerprint</button>}
          {quick && <KeepSignedIn />}
          {quick && (
            <div className="quick-links">
              <button className="btn ghost small" onClick={() => { setEmail(lastEmail()); setStep('start'); setPin(''); }}>Forgot PIN? Email code</button>
              <button className="btn ghost small" onClick={() => { setEmail(''); setStep('start'); setPin(''); }}>Use another account</button>
            </div>
          )}
        </div>
      </div></div>
    );
  }

  const known = !!lastEmail() && email === lastEmail();
  const showFinger = auth.allowBiometric !== false && ((isApp() && bioState.enrolled) || webauthnSupported());
  return (
    <div className="auth"><div className="auth-card">
      <a href="/" className="back-shop"><ArrowLeft size={16} /> Back to the shop</a>
      {header}
      {!setup && <div className="who-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={who === 'customer'} className={who === 'customer' ? 'on' : ''} onClick={() => setWho('customer')}>
          <div className="icon-circle c-green"><ShoppingBag size={18} /></div><div><b>Customer</b><small>Shop & my orders</small></div>
        </button>
        <button type="button" role="tab" aria-selected={who === 'partner'} className={who === 'partner' ? 'on' : ''} onClick={() => setWho('partner')}>
          <div className="icon-circle c-blue"><Briefcase size={18} /></div><div><b>Partner / Staff</b><small>Stock, bills, khata</small></div>
        </button>
      </div>}
      {who === 'customer' && !setup ? <CustomerAuth title="" /> : (<>
      <div className="card">
        {mode === 'login' ? (
          <form onSubmit={(e) => { e.preventDefault(); sendCode(); }}>
            <h2 style={{ fontSize: 20, marginBottom: 4 }}>{known && lastName() ? `Welcome back, ${lastName().split(' ')[0]}` : 'Sign in'}</h2>
            <p className="t-muted small" style={{ marginTop: 0 }}>Choose how you want to sign in.</p>
            <Input icon={Mail} type="text" inputMode="email" autoCapitalize="none" autoComplete="username" placeholder="Email or username" value={email} onChange={(e) => setEmail(e.target.value.trim())} required />
            <button type="submit" className="method-btn" disabled={busy || !email}>
              <div className="icon-circle c-blue"><Mail size={20} /></div><div className="grow"><b>Email code (OTP)</b><div className="small t-muted">We email you a 6-digit code</div></div>{busy && <span className="spin" />}
            </button>
            {auth.allowPin !== false && (
              <button type="button" className="method-btn" disabled={!email} onClick={() => { setPin(''); setStep('pin'); }}>
                <div className="icon-circle c-purple"><KeyRound size={20} /></div><div className="grow"><b>PIN</b><div className="small t-muted">If you have set a PIN</div></div>
              </button>
            )}
            {showFinger && (
              <button type="button" className="method-btn" onClick={fingerprint} disabled={busy}>
                <div className="icon-circle c-green"><Fingerprint size={20} /></div><div className="grow"><b>{isApp() ? 'Fingerprint' : 'Fingerprint / passkey'}</b><div className="small t-muted">{isApp() ? 'Use this phone’s fingerprint' : 'Windows Hello, Touch ID or phone'}</div></div>
              </button>
            )}
            <KeepSignedIn />
          </form>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); sendCode(); }}>
            <h2 style={{ fontSize: 20, marginBottom: 8 }}>{setup ? 'Create your account' : 'Register as a partner'}</h2>
            {setup ? <p className="small t-muted" style={{ marginTop: 0 }}>First account on this server: you become the site admin.</p> : <div className="approval-note"><Clock size={16} style={{ flex: 'none', marginTop: 2 }} /><span>A new business opens <b>after the admin approves it</b>. You get an email then. Staff invited by a business join it at once.</span></div>}
            <Input icon={User} label="Your name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
            <Input icon={Store} label="Business / shop name" value={bizName} onChange={(e) => setBizName(e.target.value)} placeholder="e.g. 369numis" maxLength={120} hint="Leave empty if you were invited to someone’s business." />
            <Input icon={Phone} label="Mobile" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} />
            <Input icon={MapPin} label="City (optional)" value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} />
            <Input icon={Mail} label="Email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} required />
            {!setup && (plansList.data?.plans || []).length > 0 && (
              <div className="field"><label htmlFor="reg-plan">Plan</label>
                <select id="reg-plan" className="input" value={planId} onChange={(e) => setPlanId(e.target.value)}>
                  <option value="">Decide later</option>
                  {plansList.data.plans.map((p) => <option key={p.id} value={p.id}>{p.name} · ₹{Number(p.price).toLocaleString('en-IN')} / {p.days} days{p.max_products ? ` · ${p.max_products} products` : ''}</option>)}
                </select>
                <div className="hint">The admin starts the plan when your business is approved.</div>
              </div>
            )}
            <Btn className="block" busy={busy} type="submit" disabled={!email || !name}><ShieldCheck size={18} />{setup ? 'Verify email & register' : 'Verify email & send request'}</Btn>
          </form>
        )}
      </div>
      <div className="auth-switch">
        {mode === 'login'
          ? (auth.registrationOpen !== false && <>New partner? <button className="btn ghost small" onClick={() => setMode('register')}>Register</button></>)
          : <>Already registered? <button className="btn ghost small" onClick={() => setMode('login')}>Sign in</button></>}
      </div>
      </>)}
    </div></div>
  );
}
