import React, { useEffect, useRef, useState } from 'react';
import { PH } from '../lib/placeholders';
import BrandWordmark from '../lib/BrandWordmark';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, User, Store, Phone, Fingerprint, ArrowLeft, ArrowRight, Delete, ShieldCheck, MapPin, Clock, Lock, KeyRound, ChevronRight, BadgeCheck, Smartphone, Home, Check, X, UserRound } from 'lucide-react';
import '../bio.css';
import '../login-lux.css';
import { startAuthentication } from '@simplewebauthn/browser';
import { post, get } from '../api';
import { useApp, currentLook } from '../store';
import { t } from '../lib/i18n';
import { Btn, OtpInput, useToast, KeepSignedIn, useLoad } from '../ui';
import { ConsentLetter } from './InfoPages';
import { bio, isApp, webauthnSupported } from '../native';

/* ======================================================================
   Sign in / sign up — glass screens over a photo backdrop.
   Collector (customer): Email OTP or PIN, quick "Create Account".
   Dealer & consignor (partner / staff): its own portal, register → admin approves.
   ====================================================================== */

const ls = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };
const lastEmail = () => ls('sh_last_email');
const lastName = () => ls('sh_last_name');
/** This device remembers the last account (with a PIN): only the PIN is asked. Security → "Quick sign-in" turns it off. */
const quickReady = (auth) => auth.allowPin !== false && !!lastEmail() && ls('sh_last_pin') === '1' && ls('sh_quick') !== '0';
const okEmail = (e) => /^\S+@\S+\.\S+$/.test(e);
const okPhone = (p) => String(p).replace(/\D/g, '').length >= 7;
const mask = (e) => { const [u, d] = String(e).split('@'); return d ? `${u[0]}${'•'.repeat(Math.max(2, Math.min(6, u.length - 1)))}@${d}` : e; };

/** The shared screen: backdrop, logo, title and the glass card at the bottom. */
export const LOOK = { photo: true, glass: 35, blur: 18, shade: 45 };
/** CSS variables for the wallpaper and the glass (Admin → Sign-in screen). */
export function lookStyle(look, bgVersion) {
  const l = { ...LOOK, ...(look || {}) };
  const photo = bgVersion ? `url(/api/login-bg?v=${bgVersion})` : l.photo ? 'url(/img/login-bg-760.webp)' : 'none';
  return { '--ax-photo': photo, '--ax-glass': l.glass / 100, '--ax-blur': l.blur + 'px', '--ax-shade': l.shade / 100 };
}

/** The official 369numis coin logo (the same file as the shop header's coin, the app's launch screen and the chat). */
export function CoinLogo({ size = 84, className = 'ax-logo' }) {
  return <img className={className} src="/img/numis-coin-logo-280.webp" srcSet="/img/numis-coin-logo-280.webp 1x, /img/numis-coin-logo.webp 2x" alt="369Numis" width={size} height={size} fetchpriority="high" decoding="async" />;
}
/** The look the shopper picked (Pearl White / Royal Green / Luxury Black), the same as the rest of the site. */
export function loginLook(theme) {
  const l = (typeof document !== 'undefined' && document.documentElement.getAttribute('data-look')) || currentLook(theme);
  return ['pearl', 'green', 'black'].includes(l) ? l : 'pearl';
}

const G_ERR = {
  cancelled: 'Google sign-in was cancelled.', state: 'That Google sign-in took too long. Please try again.', off: 'Google sign-in is turned off.',
  unverified: 'Google has not confirmed this email address. Sign in with an email code instead.',
  conflict: 'This email is linked to a different Google account. Sign in with an email code instead.',
  closed: 'New accounts are closed right now.', setup: 'The site is not set up yet.', disabled: 'This account cannot sign in.',
  busy: 'Too many tries. Please wait a few minutes.', failed: 'Google sign-in did not work. Please try again or use an email code.'
};
/** The standard white "Continue with Google" button (the same in every look, as Google's brand rules ask). */
function GoogleButton({ onError }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { const r = await post('/auth/google/begin', { app: isApp() }); window.location.assign(r.url); }
    catch (e) { setBusy(false); onError(e && e.message ? e.message : G_ERR.failed); }
  };
  return (
    <button type="button" className="ax-google" onClick={go} disabled={busy} aria-busy={busy}>
      {busy ? <span className="spin" aria-hidden="true" /> : (
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" /><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" /><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" /><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>
      )}
      <span>{t('Continue with Google')}</span>
    </button>
  );
}

/** Desktop only: the brand side of the two-column sign-in screen. */
function SidePanel({ name }) {
  return (
    <aside className="ax-side" aria-hidden="true">
      <CoinLogo size={150} className="ax-side-logo" />
      <div className="ax-brand"><BrandWordmark name={name} /></div>
      <p className="ax-side-tag">{t('Keep yesterday alive')}</p>
      <ul>
        <li><BadgeCheck size={18} />{t('Rare coins, banknotes and collectibles from trusted dealers')}</li>
        <li><Fingerprint size={18} />{t('Passkey or fingerprint – no password to remember')}</li>
        <li><ShieldCheck size={18} />{t('Your orders, invoices and wishlist in one place')}</li>
      </ul>
    </aside>
  );
}

function Screen({ kicker, title, sub, chips, children, foot, wide, look, bgVersion, preview, low, side, vault }) {
  const { settings } = useApp();
  const b = settings?.branding || {};
  const lk = look || settings?.loginLook;
  const ver = bgVersion !== undefined ? bgVersion : b.loginBgVersion;
  // the glass look sits on the theme colour; a photo shows only when the admin uploaded their own wallpaper
  const hasPhoto = !!ver;
  const theme = loginLook(settings?.theme);
  return (
    <div className={'ax lux lk-' + theme + (hasPhoto ? ' has-photo' : '') + (preview ? ' preview' : '') + (side && !preview ? ' split' : '') + (vault ? ' vault' : '')} style={lookStyle(lk, ver)}>
      {side && !preview && <SidePanel name={b.appName} />}
      <div className="ax-col">
        <header className="ax-head">
          {kicker}
          <CoinLogo />
          <div className="ax-brand"><BrandWordmark name={b.appName} /></div>
          <h1>{title}</h1>
          {sub && <p>{sub}</p>}
          {chips}
        </header>
        <div className={'ax-space' + (low ? ' low' : '')} />
        <div className="ax-stage"><main className={'ax-card' + (wide ? ' wide' : '')}>{children}</main></div>
        <div className="ax-space2" />
        {foot}
      </div>
    </div>
  );
}

/** Bottom of the sign-in and create-account screens (same layout on both): "Back to shop" on the left, the switch
   ("New here? Create Account" / "Already have an account? Login") on the right, then the Dealer & Consignor button. */
function AuthFoot({ text, label, onSwitch, children }) {
  return (
    <div className="ax-foot">
      <div className="ax-foot-line">
        <a href="/" className="ax-back"><Home size={15} aria-hidden="true" /><span>{t('Back to shop')}</span></a>
        {onSwitch && <span className="ax-foot-switch">{text} <button type="button" onClick={onSwitch}>{label}</button></span>}
      </div>
      {children}
    </div>
  );
}

/** Home icon with "Back to shop" written under it. */
function HomeLink({ className = '' }) {
  return <a href="/" className={'ax-home ' + className}><span className="ax-home-ico"><Home size={18} /></span><small>{t('Back to shop')}</small></a>;
}

const signedOutNow = () => { try { return sessionStorage.getItem('sh_signed_out') === '1'; } catch (e) { return false; } };
/** The fingerprint screen's look: the one the visitor picked, else Royal Green. */
const BIO_TEXT = {
  ready: 'Touch to unlock',
  wait: 'Waiting for your fingerprint…',
  ok: 'Unlocked. Welcome back!',
  fail: 'Not recognised. Touch to try again.',
  none: 'Fingerprint is not available on this device.',
  unenrolled: 'Fingerprint is not set up here yet.'
};

/** Fingerprint / passkey unlock: logo, glass panel, gold fingerprint coin. The check itself is done by the phone
    (Android BiometricPrompt) or the browser (passkey); this screen never sees a fingerprint. */
function BioUnlock({ state, detail, onTouch, onPin, onOtp, canPin, web }) {
  const { settings } = useApp();
  const ver = settings?.branding?.loginBgVersion;
  const off = state === 'none' || state === 'unenrolled';
  return (
    <div className={'bio glassy lk-' + loginLook(settings?.theme) + ' st-' + state + (ver ? ' has-photo' : '')} style={ver ? { '--bio-photo': `url(/api/login-bg?v=${ver})` } : undefined}>
      <div className="bio-col">
        <div className="bio-top"><HomeLink className="bio-home" /></div>
        <div className="bio-logo"><img src="/img/numis-coin-logo-280.webp" srcSet="/img/numis-coin-logo-280.webp 1x, /img/numis-coin-logo.webp 2x" alt="369Numis" width="280" height="280" fetchpriority="high" /></div>
        <div className="ax-stage bio-stage"><main className="bio-glass">
          <h1>Welcome Back, Collector</h1>
          <p className="bio-sub">Your collection awaits you.</p>
          <button type="button" className="bio-coin" onClick={onTouch} disabled={state === 'wait' || state === 'ok' || off}
            aria-label={web ? 'Unlock with your passkey' : 'Unlock with your fingerprint'}>
            <span className="bio-reed" aria-hidden="true" />
            <span className="bio-disc" aria-hidden="true"><Fingerprint className="bio-fp" strokeWidth={1.25} /><span className="bio-scan" /></span>
            <span className="bio-badge" aria-hidden="true">{state === 'ok' ? <Check size={20} strokeWidth={3} /> : state === 'fail' ? <X size={20} strokeWidth={3} /> : null}</span>
          </button>
          <p className="bio-state" role="status" aria-live="polite">{BIO_TEXT[state]}</p>
          {detail && <p className="bio-detail">{detail}</p>}
          <p className="bio-secure"><Lock size={12} /> Secure access to your 369Numis account</p>
        </main></div>
        <div className="bio-alt">
          {canPin && <button type="button" className="bio-pin" onClick={onPin}><KeyRound size={16} /> Use PIN instead</button>}
          <button type="button" className="bio-otp" onClick={onOtp}><Mail size={14} /> Sign in with Email OTP</button>
        </div>
      </div>
    </div>
  );
}

function Keypad({ onDigit, onBack, left, right, disabled }) {
  const back = <button type="button" onClick={onBack} aria-label="Delete"><Delete size={20} /></button>;
  return (
    <div className="ax-keys">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" onClick={() => onDigit(d)} disabled={disabled}>{d}</button>)}
      {right ? back : (left || <span />)}
      <button type="button" onClick={() => onDigit('0')} disabled={disabled}>0</button>
      {right || back}
    </div>
  );
}

// PINs are 6 digits (an old 4-digit PIN: "Forgot PIN?" → email code → set a new 6-digit one)
const pinGoal = () => 6;

export default function Login() {
  const { settings, acceptMe } = useApp();
  const toast = useToast();
  const nav = useNavigate();
  const setup = !!settings?.setup;
  const auth = settings?.auth || {};
  const qs = new URLSearchParams(window.location.search);
  const partnerLink = !!(qs.get('partner') || qs.get('plan'));
  // the home page's "Sign up" opens the collector sign-up form straight away
  const signupLink = !partnerLink && qs.get('signup') === '1' && auth.registrationOpen !== false;
  // collector = customer, partner = dealer / staff
  const [who, setWhoState] = useState(() => (setup || partnerLink ? 'partner' : signupLink ? 'collector' : ls('sh_login_who') === 'partner' ? 'partner' : 'collector'));
  const setWho = (w) => { setWhoState(w); lsSet('sh_login_who', w); };
  const bioFirst = !setup && !partnerLink && !signupLink && auth.allowBiometric !== false && !signedOutNow()
    && ((isApp() && ls('sh_bio_hint') === '1') || (!isApp() && webauthnSupported() && ls('sh_last_passkey') === '1'));
  const [view, setView] = useState(() => (setup || partnerLink || signupLink ? 'register' : bioFirst ? 'bio' : quickReady(auth) ? 'quick' : (!lastEmail() && auth.registrationOpen !== false && who === 'collector' ? 'login' : 'login'))); // quick | login | register | otp | pin | reset
  const [tab, setTab] = useState('otp'); // otp | pin
  const [email, setEmail] = useState(lastEmail());
  const [f, setF] = useState({ name: '', phone: '', bizName: '', city: '', pin: '', agree: false });
  const [planId, setPlanId] = useState(() => qs.get('plan') || '');
  const plansList = useLoad(() => (partnerLink ? get('/market/plans') : Promise.resolve({ plans: [] })), []);
  const [purpose, setPurpose] = useState('login');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [timer, setTimer] = useState(0);
  const [note, setNote] = useState('');
  const [bioState, setBioState] = useState({ available: false, enrolled: false });
  const [bioUi, setBioUi] = useState('ready'); // ready | wait | ok | fail | none | unenrolled
  const [bioMsg, setBioMsg] = useState('');
  // PIN unlock only on a device where this account signed in before with a passkey, fingerprint or email code (server-side cookie)
  const [pinOk, setPinOk] = useState(true);
  const [hp, setHp] = useState(''); // hidden bot trap: people never fill it in
  const [tsToken, setTsToken] = useState('');
  useEffect(() => {
    if (auth.allowPin === false) { setPinOk(false); return; }
    post('/auth/pin/available', { email: lastEmail() }).then((r) => {
      setPinOk(!!r.pin);
      if (!r.pin) { setTab('otp'); setView((v) => (v === 'quick' || v === 'pin' ? 'login' : v)); }
    }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    bio.status().then((s) => {
      setBioState(s);
      if (!isApp()) return;
      lsSet('sh_bio_hint', s.enrolled ? '1' : '0');
      if (!s.enrolled) setView((v) => (v === 'bio' ? (quickReady(auth) ? 'quick' : 'login') : v));
    }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // while the person types, fetch the code of the screen that opens after sign-in, so it shows at once
  useEffect(() => {
    const t = setTimeout(() => { if (ls('sh_role') !== 'shopper') import('./Dashboard').catch(() => {}); }, 300);
    return () => clearTimeout(t);
  }, []);
  // back from Google: a one-time ticket (signs in, only in the browser or app that started) or the reason it failed
  const gDone = useRef(false);
  useEffect(() => {
    if (gDone.current) return;
    gDone.current = true;
    const gt = qs.get('gt'); const gerr = qs.get('gerr');
    if (!gt && !gerr) return;
    window.history.replaceState(null, '', '/login');
    if (gerr) { setNote(G_ERR[gerr] || G_ERR.failed); return; }
    run(async () => { done(await post('/auth/google/ticket', { ticket: gt })); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (timer <= 0) return undefined; const t = setTimeout(() => setTimer(timer - 1), 1000); return () => clearTimeout(t); }, [timer]);

  const done = (m) => {
    try { sessionStorage.removeItem('sh_signed_out'); } catch (e) { /* ignore */ }
    acceptMe(m);
    if (m.mfa?.pending) return; // the second step opens (passkey, fingerprint or PIN)
    if (!m.business && m.partner?.status === 'pending') nav('/account', { replace: true });
    toast(`Welcome${m.user.name ? ', ' + m.user.name.split(' ')[0] : ''}!`, 'ok');
  };
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { toast(e, 'err'); } finally { setBusy(false); } };

  const [sending, setSending] = useState(false);
  const sendCode = (p = 'login') => run(async () => {
    // sign-in: the code screen opens at once while the email goes out (sending an email can take a few seconds);
    // if it cannot be sent, the person is taken back with the reason
    const back = view;
    if (p === 'login') { setPurpose(p); setView('otp'); setCode(''); setTimer(30); setSentTo(email); setSending(true); }
    try {
      const r = await post('/auth/otp/send', p === 'register'
        ? { email, purpose: 'register', name: f.name, businessName: f.bizName, phone: f.phone, city: f.city, planId: planId ? Number(planId) : undefined, billing: planId ? (qs.get('billing') === 'yearly' ? 'yearly' : 'monthly') : undefined, consent: isPartner && !setup ? !!f.agree : undefined, website: hp, turnstile: tsToken }
        : { email, purpose: 'login' });
      setPurpose(p); setView('otp'); setTimer(r.resendAfter || 30); setSentTo(r.to || email);
      if (p !== 'login') setCode('');
      toast(p === 'login' ? 'If this account exists, a code is on its way' : `Code sent to ${r.to || email}`, 'ok');
    } catch (e) {
      if (p === 'login' && back !== 'otp') setView(back);
      throw e;
    } finally { setSending(false); }
  });
  const verify = (c = code) => run(async () => { done(await post('/auth/otp/verify', { email, purpose, code: c })); });
  const pinLogin = (p = pin) => run(async () => {
    try { const m = await post('/auth/pin/login', { email, pin: p }); try { localStorage.removeItem('sh_pin6'); } catch { /* ignore */ } done(m); } catch (e) { setPin(''); throw e; }
  });
  // the PIN goes straight into the dots: number pad on the screen, or the keyboard
  useEffect(() => {
    if (view !== 'pin' && view !== 'quick') return undefined;
    const want = Number(ls('sh_pin_len')) || 0;
    const onKey = (e) => {
      if (busy || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) && t.type !== 'checkbox') return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        if (pin.length >= 6) return;
        const p = pin + e.key; setPin(p);
        if (p.length === pinGoal(want)) pinLogin(p);
      } else if (e.key === 'Backspace') { e.preventDefault(); setPin(pin.slice(0, -1)); } else if (e.key === 'Escape') setPin('');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, pin, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const fingerprint = () => run(async () => {
    if (isApp()) {
      let key;
      try { key = await bio.unlock(); } catch (e) { if (e.code === 'CANCELLED') return; throw e; }
      try { done(await post('/auth/device/login', { deviceId: key.deviceId, secret: key.secret })); }
      catch (e) { if (e.status === 401) { await bio.clear(); setBioState({ available: true, enrolled: false }); } throw e; }
      return;
    }
    const { options, challengeId } = await post('/auth/webauthn/login/options', {});
    const response = await startAuthentication({ optionsJSON: options });
    done(await post('/auth/webauthn/login/verify', { challengeId, response }));
  });
  /* the fingerprint screen: the phone (or the browser's passkey) does the check, the screen shows each step */
  const bioUnlock = async () => {
    if (busy) return;
    setBioMsg(''); setBioUi('wait'); setBusy(true);
    try {
      let m;
      if (isApp()) {
        let key;
        try { key = await bio.unlock(); } catch (e) {
          if (e.code === 'CANCELLED') { setBioUi('ready'); return; }
          if (/not set up|changed/i.test(e.message || '')) { setBioUi('unenrolled'); setBioMsg(e.message); return; }
          setBioUi('fail'); setBioMsg(e.message && e.message !== 'Fingerprint failed.' ? e.message : ''); return;
        }
        try { m = await post('/auth/device/login', { deviceId: key.deviceId, secret: key.secret }); } catch (e) {
          if (e.status === 401) { await bio.clear(); setBioState({ available: true, enrolled: false }); lsSet('sh_bio_hint', '0'); setBioUi('unenrolled'); setBioMsg('Sign in with your PIN or email code, then turn fingerprint on again in Sign-in & security.'); return; }
          throw e;
        }
      } else {
        const { options, challengeId } = await post('/auth/webauthn/login/options', {});
        let response;
        try { response = await startAuthentication({ optionsJSON: options }); } catch (e) { setBioUi(e && e.name === 'NotAllowedError' ? 'ready' : 'fail'); return; }
        m = await post('/auth/webauthn/login/verify', { challengeId, response });
      }
      setBioUi('ok');
      await new Promise((r) => setTimeout(r, 700));
      done(m);
    } catch (e) {
      setBioUi('fail'); setBioMsg((e && e.message) || '');
    } finally { setBusy(false); }
  };
  // in the app, a phone with fingerprint unlock opens on the fingerprint screen and asks at once
  // (not right after pressing Sign out: then the PIN screen shows, with the fingerprint key on it)
  const autoBio = useRef(false);
  useEffect(() => {
    if (autoBio.current || !isApp() || !bioState.enrolled || auth.allowBiometric === false || setup || signedOutNow()) return;
    if (!['login', 'quick', 'pin', 'bio'].includes(view)) return;
    autoBio.current = true;
    if (view !== 'bio') setView('bio');
    bioUnlock();
  }, [bioState.enrolled, view]); // eslint-disable-line react-hooks/exhaustive-deps
  const collectorSignUp = () => run(async () => {
    try {
      const r = await post('/auth/customer/register', { name: f.name, phone: f.phone, email, address: '', pin: f.pin, website: hp, turnstile: tsToken });
      lsSet('sh_last_email', email);
      if (r.verify) { // the account is made once the emailed code is entered
        setPurpose('register'); setCode(''); setView('otp'); setTimer(r.resendAfter || 60); setSentTo(r.to || email);
        toast(`Code sent to ${r.to || email}`, 'ok');
        return;
      }
      done(r);
    } catch (e) {
      if (e.status === 409) { setView('login'); setNote('This email already has an account. Sign in with your passkey or an email code.'); return; }
      throw e;
    }
  });

  const isPartner = who === 'partner';
  const canBio = auth.allowBiometric !== false && ((isApp() && bioState.enrolled) || (!isApp() && webauthnSupported()));
  const toLogin = () => { setView('login'); setPin(''); setCode(''); setNote(''); };
  const partnerKicker = isPartner ? <span className="ax-badge"><i />Verified partner</span> : null;
  const switchFoot = setup ? null : isPartner
    ? <button type="button" className="ax-link center" onClick={() => { setWho('collector'); toLogin(); }}><ArrowLeft size={15} /> {t('Back to Collector Login')}</button>
    : <button type="button" className="ax-pill" onClick={() => { setWho('partner'); toLogin(); }}><em>Partner</em><span>{t('Dealer & Consignor Login')}</span><ChevronRight size={16} /></button>;

  /* ---------- fingerprint / passkey ---------- */
  if (view === 'bio') {
    const canPin = auth.allowPin !== false && pinOk;
    return (
      <BioUnlock state={bioUi} detail={bioMsg} web={!isApp()} canPin={canPin} onTouch={bioUnlock}
        onPin={() => { setEmail(email || lastEmail()); setPin(''); setBioUi('ready'); if (quickReady(auth) && pinOk) setView('quick'); else { setTab('pin'); setView('login'); } }}
        onOtp={() => { setEmail(email || lastEmail()); setBioUi('ready'); setTab('otp'); setView('login'); }} />
    );
  }

  /* ---------- email code ---------- */
  if (view === 'otp') {
    const add = (d) => { if (code.length >= 6) return; const c = code + d; setCode(c); if (c.length === 6) verify(c); };
    return (
      <Screen low title={t('Verify Email OTP')} sub={<>{purpose === 'login' ? <>If an account exists for <b className="ax-hl">{mask(sentTo || email)}</b>, we've emailed it a 6-digit code.</> : <>Enter the 6-digit code sent to <b className="ax-hl">{mask(sentTo || email)}</b></>} <button type="button" className="ax-edit" onClick={() => setView(purpose === 'register' ? 'register' : 'login')}>Edit</button></>}
        foot={<button type="button" className="ax-link center" onClick={toLogin}><ArrowLeft size={15} /> Back to Login</button>}>
        <OtpInput value={code} onChange={setCode} onComplete={(c) => verify(c)} autoFocus={!isApp()} />
        {sending && <p className="ax-hint" aria-live="polite"><span className="spin ax-spin" /> Sending the code to your email…</p>}
        <div className="ax-resend">{timer > 0 ? <>Resend in <b>00:{String(timer).padStart(2, '0')}</b></> : <button type="button" onClick={() => (purpose === 'register' && who !== 'partner' && !setup ? collectorSignUp() : sendCode(purpose))} disabled={busy}>Resend code</button>}</div>
        <p className="ax-tiny">{t('Check spam if you don’t see the email.')}</p>
        <Btn className="ax-go block" busy={busy} disabled={code.length !== 6} onClick={() => verify()}>{purpose === 'register' ? t('Verify Email & Register') : t('Verify Email & Continue')}</Btn>
        <Keypad onDigit={add} onBack={() => setCode(code.slice(0, -1))} left={<button type="button" onClick={() => setCode('')} aria-label="Clear">C</button>} disabled={busy} />
      </Screen>
    );
  }

  /* ---------- PIN (quick unlock on a known phone, or after typing the email) ---------- */
  if (view === 'pin' || view === 'quick') {
    const quick = view === 'quick';
    const want = Number(ls('sh_pin_len')) || 0;
    const goal = pinGoal(want);
    const add = (d) => { if (pin.length >= goal || busy) return; const p = pin + d; setPin(p); if (p.length === goal) pinLogin(p); };
    const finger = auth.allowBiometric !== false && ((isApp() && bioState.enrolled) || (!isApp() && webauthnSupported() && ls('sh_last_passkey') === '1'));
    const dots = goal;
    return (
      <Screen low vault title={quick ? (lastName() ? t('Welcome back, {n}', { n: lastName().split(' ')[0] }) : t('Welcome back')) : t('Quick PIN Vault')}
        sub={<>{quick ? t('Quick PIN Vault') : t('Enter your PIN')}{(email || lastEmail()) && <span className="ax-who">{mask(email || lastEmail())}</span>}</>}
        foot={quick
          ? <div className="ax-foot-btns"><a href="/" className="ax-chip"><Home size={16} aria-hidden="true" /><span>{t('Back to shop')}</span></a><button type="button" className="ax-chip" onClick={() => { setEmail(''); setView('login'); setPin(''); }}><UserRound size={16} aria-hidden="true" /><span>{t('Use another account')}</span></button></div>
          : <button type="button" className="ax-link center" onClick={toLogin}><ArrowLeft size={15} /> Back to Login</button>}>
        <div className="ax-dots" role="status" aria-label={`PIN: ${pin.length} digits entered`}>{Array.from({ length: dots }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
        <p className="ax-hint" aria-live="polite">{busy ? <><span className="spin ax-spin" /> Signing in…</> : t('Enter your {n}-digit PIN', { n: goal })}</p>
        <Keypad onDigit={add} onBack={() => setPin(pin.slice(0, -1))} disabled={busy}
          right={finger ? <button type="button" className="ax-finger" onClick={fingerprint} aria-label="Use fingerprint"><Fingerprint size={22} /></button> : null} />
        <div className="ax-pin-under">
          <button type="button" className="hl" onClick={() => { lsSet('sh_pin6', 'otp'); setEmail(email || lastEmail()); setTab('otp'); setView(quick ? 'login' : 'reset'); setPin(''); }}>{t('Forgot PIN? Use Email OTP')}</button>
          {quick && <KeepSignedIn compact />}
        </div>
      </Screen>
    );
  }

  /* ---------- forgot PIN ---------- */
  if (view === 'reset') {
    return (
      <Screen title="Reset PIN" sub="Enter your registered email. We send a code to sign in; then set a new PIN in Sign-in & security."
        foot={<button type="button" className="ax-link center" onClick={toLogin}><ArrowLeft size={15} /> Back to Login</button>}>
        <form onSubmit={(e) => { e.preventDefault(); sendCode('login'); }}>
          <label className="ax-label" htmlFor="ax-reset">Registered email address</label>
          <input id="ax-reset" className="ax-input" type="text" inputMode="email" autoCapitalize="none" autoComplete="username" placeholder={PH.login()} value={email} onChange={(e) => setEmail(e.target.value.trim())} required />
          <Btn className="ax-go block" busy={busy} type="submit" disabled={!email}>Send Email Code</Btn>
        </form>
      </Screen>
    );
  }

  /* ---------- create an account ---------- */
  if (view === 'register') {
    const set = (k) => (e) => setF({ ...f, [k]: k === 'pin' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value });
    const plans = plansList.data?.plans || [];
    const ok = f.name.trim() && okEmail(email) && (setup || f.agree) && (isPartner || (okPhone(f.phone) && (!f.pin || f.pin.length === 6)));
    return (
      <Screen kicker={partnerKicker} wide side
        title={setup ? 'Set up 369numis' : isPartner ? 'Become a Partner' : 'Create Collector Account'}
        sub={setup ? 'First account on this server: you become the site admin.' : isPartner ? 'Sell your notes & coins on the marketplace' : 'Build your verified numismatic collection'}
        foot={!setup && <AuthFoot text={t('Already have an account?')} label={t('Login')} onSwitch={toLogin}>{!partnerLink && switchFoot}</AuthFoot>}>
        <form onSubmit={(e) => { e.preventDefault(); if (isPartner || setup) sendCode('register'); else collectorSignUp(); }}>
          {!isPartner && !setup && auth.google && <><GoogleButton onError={setNote} /><p className="ax-or"><span>{t('or fill in your details')}</span></p></>}
          {note && view === 'register' && <div className="ax-note" role="alert">{note}</div>}
          {isPartner && !setup && <div className="ax-note"><Clock size={15} /><span>A new business opens <b>after the admin approves it</b>. Staff invited by a business join it at once.</span></div>}
          <label className="ax-label" htmlFor="ax-name">Full name</label>
          <div className="ax-field"><User size={16} /><input id="ax-name" className="ax-input" autoComplete="name" value={f.name} onChange={set('name')} maxLength={80} placeholder={PH.name()} required /></div>
          {isPartner && <>
            <label className="ax-label" htmlFor="ax-biz">Business / shop name</label>
            <div className="ax-field"><Store size={16} /><input id="ax-biz" className="ax-input" value={f.bizName} onChange={set('bizName')} maxLength={120} placeholder="Empty if you were invited to a business" /></div>
          </>}
          <label className="ax-label" htmlFor="ax-email">Email address</label>
          <div className="ax-field"><Mail size={16} /><input id="ax-email" className="ax-input" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} placeholder={PH.email()} required /></div>
          <div className="ax-two">
            <div><label className="ax-label" htmlFor="ax-phone">Mobile</label><div className="ax-field"><Phone size={16} /><input id="ax-phone" className="ax-input" type="tel" inputMode="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} maxLength={20} placeholder={PH.phone()} required={!isPartner} /></div></div>
            {isPartner
              ? <div><label className="ax-label" htmlFor="ax-city">City</label><div className="ax-field"><MapPin size={16} /><input id="ax-city" className="ax-input" value={f.city} onChange={set('city')} maxLength={80} /></div></div>
              : <div><label className="ax-label" htmlFor="ax-pin">PIN <small>6 digits, optional</small></label><div className="ax-field"><KeyRound size={16} /><input id="ax-pin" className="ax-input" type="password" inputMode="numeric" autoComplete="new-password" value={f.pin} onChange={set('pin')} placeholder="Create a PIN" /></div></div>}
          </div>
          {isPartner && !setup && plans.length > 0 && (
            <><label className="ax-label" htmlFor="reg-plan">Plan</label>
              <select id="reg-plan" className="ax-input" value={planId} onChange={(e) => setPlanId(e.target.value)}>
                <option value="">Decide later</option>
                {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · ₹{Number(p.price).toLocaleString('en-IN')} / {p.days} days{p.max_products ? ` · ${p.max_products} products` : ''}</option>)}
              </select></>
          )}
          {!setup && isPartner && <ConsentLetter dark name={f.name} business={f.bizName || f.name} checked={f.agree} onChange={(x) => setF({ ...f, agree: x })} />}
          <input className="ax-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={hp} onChange={(e) => setHp(e.target.value)} />
          {auth.turnstile && <TurnstileBox siteKey={auth.turnstile} onToken={setTsToken} />}
          {!setup && !isPartner && <label className="ax-agree"><input type="checkbox" checked={f.agree} onChange={(e) => setF({ ...f, agree: e.target.checked })} /><span>I agree to the <Link to="/terms" target="_blank">Terms &amp; Conditions</Link></span></label>}
          <Btn className="ax-go block" busy={busy} type="submit" disabled={!ok || (!!auth.turnstile && !tsToken)}><ShieldCheck size={17} />{setup ? 'Verify email & register' : isPartner ? 'Verify email & send request' : 'Create Account'}</Btn>
          {!isPartner && <p className="ax-tiny">{auth.verifySignup !== false ? 'We email you a 6-digit code to confirm the address is yours. Your details are saved for your orders.' : 'No email code needed. Your details are saved for your orders.'}</p>}
          {!isPartner && <KeepSignedIn />}
        </form>
      </Screen>
    );
  }

  /* ---------- sign in ---------- */
  return (
    <Screen kicker={partnerKicker} side
      title={isPartner ? t('Dealer & Consignor Portal') : lastName() && email === lastEmail() ? t('Welcome back, {n}', { n: lastName().split(' ')[0] }) : t('Welcome, Collector')}
      sub={isPartner ? t('Stock, bills & khata for certified coin and banknote sellers') : t('Buy & sell rare coins, vintage notes & world currency')}
      foot={<AuthFoot text={isPartner ? '' : t('New here?')} label={isPartner ? t('Register as partner') : t('Create Account')}
        onSwitch={auth.registrationOpen !== false || !isPartner ? () => { setNote(''); setView('register'); } : null}>{switchFoot}</AuthFoot>}>
      {canBio && <>
        <Btn className="ax-go block ax-passkey" busy={busy} onClick={fingerprint}><Fingerprint size={18} />{isApp() ? t('Sign in with fingerprint') : t('Sign in with passkey')}</Btn>
      </>}
      {auth.google && <GoogleButton onError={setNote} />}
      {(canBio || auth.google) && <p className="ax-or"><span>{t('or use an email code')}</span></p>}
      {pinOk && auth.allowPin !== false && <div className="ax-seg" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'otp'} className={tab === 'otp' ? 'on' : ''} onClick={() => setTab('otp')}>{t('Email OTP')}</button>
        <button type="button" role="tab" aria-selected={tab === 'pin'} className={tab === 'pin' ? 'on' : ''} onClick={() => setTab('pin')}>{t('PIN')}</button>
      </div>}
      {note && <div className="ax-note" role="alert">{note}</div>}
      <form onSubmit={(e) => { e.preventDefault(); if (tab === 'otp' || !pinOk) sendCode('login'); else { setPin(''); setView('pin'); } }}>
        <label className="ax-label" htmlFor="ax-login">{isPartner ? t('Email or username') : t('Email address')}</label>
        <div className="ax-field"><Mail size={16} /><input id="ax-login" className="ax-input" type="text" inputMode="email" autoCapitalize="none" autoComplete="username webauthn" placeholder={PH.login()} value={email} onChange={(e) => setEmail(e.target.value.trim())} required /></div>
        <Btn className={(canBio ? 'ax-ghost' : 'ax-go') + ' block'} busy={busy} type="submit" disabled={!email}>{tab === 'otp' || !pinOk ? <>{t('Continue with Email OTP')} <ArrowRight size={17} /></> : <>{t('Continue with PIN')} <ArrowRight size={17} /></>}</Btn>
      </form>
      {auth.allowPin !== false && pinOk && <div className="ax-row-links">
        <button type="button" onClick={() => setView('reset')}><Lock size={13} /> {t('Forgot PIN?')}</button>
      </div>}
      <KeepSignedIn />
      {isPartner && <p className="ax-tiny"><BadgeCheck size={13} /> Partner accounts are checked and approved by 369numis.</p>}
    </Screen>
  );
}


/** Admin: a live copy of the sign-in screen with the chosen wallpaper and glass. */
export function LoginLookPreview({ look, bgVersion }) {
  return (
    <div className="ax-preview-frame" aria-hidden="true">
      <Screen preview look={look} bgVersion={bgVersion} title="Welcome back, Collector" sub="Buy & sell rare coins, vintage notes & world currency"
        foot={<div className="ax-pill"><em>Partner</em><span>Dealer &amp; Consignor Login</span><ChevronRight size={16} /></div>}>
        <div className="ax-seg"><button type="button" className="on">Email OTP</button><button type="button">PIN</button></div>
        <label className="ax-label">Email address</label>
        <div className="ax-field"><Mail size={16} /><input className="ax-input" readOnly placeholder={PH.email()} tabIndex={-1} /></div>
        <div className="btn ax-go block">Continue with Email OTP <ArrowRight size={17} /></div>
        <div className="ax-ghost block"><Fingerprint size={18} />Fingerprint Login</div>
      </Screen>
    </div>
  );
}

/** Cloudflare Turnstile, only when the admin saved its keys (Admin → Sign-in rules). Loaded on the sign-up form only. */
function TurnstileBox({ siteKey, onToken }) {
  const box = useRef(null);
  useEffect(() => {
    let id = null; let gone = false;
    const draw = () => {
      if (gone || !box.current || !window.turnstile) return;
      id = window.turnstile.render(box.current, { sitekey: siteKey, callback: onToken, 'expired-callback': () => onToken(''), 'error-callback': () => onToken('') });
    };
    if (window.turnstile) draw();
    else {
      let sc = document.getElementById('cf-ts');
      if (!sc) { sc = document.createElement('script'); sc.id = 'cf-ts'; sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; sc.async = true; document.head.appendChild(sc); }
      sc.addEventListener('load', draw);
    }
    return () => { gone = true; try { if (id !== null) window.turnstile.remove(id); } catch (e) { /* ignore */ } };
  }, [siteKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="ax-ts" ref={box} />;
}

/**
 * Second step for admins and sellers: after an email code, the business opens only with the passkey, the fingerprint
 * of this phone or the PIN (one of them, whichever is set up).
 */
export function SecondStep() {
  const { mfaMe, acceptMe, logout } = useApp();
  const toast = useToast();
  const m = mfaMe?.mfa || {};
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [bioOk, setBioOk] = useState(false);
  useEffect(() => { if (isApp() && m.fingerprint) bio.status().then((s) => setBioOk(!!s.enrolled)).catch(() => {}); }, [m.fingerprint]);
  const finish = (r) => { acceptMe(r); toast(`Welcome${r.user?.name ? ', ' + r.user.name.split(' ')[0] : ''}!`, 'ok'); };
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { toast(e, 'err'); } finally { setBusy(false); } };
  const passkey = () => run(async () => {
    const { options, challengeId } = await post('/auth/mfa/webauthn/options');
    let response;
    try { response = await startAuthentication({ optionsJSON: options }); } catch (e) { if (e && e.name === 'NotAllowedError') return; throw e; }
    finish(await post('/auth/mfa/webauthn/verify', { challengeId, response }));
  });
  const finger = () => run(async () => {
    let key;
    try { key = await bio.unlock(); } catch (e) { if (e.code === 'CANCELLED') return; throw e; }
    finish(await post('/auth/mfa/device', { deviceId: key.deviceId, secret: key.secret }));
  });
  const sendPin = (p) => run(async () => { try { finish(await post('/auth/mfa/pin', { pin: p })); } catch (e) { setPin(''); throw e; } });
  const add = (d) => { if (pin.length >= 6 || busy) return; const p = pin + d; setPin(p); if (p.length === 6) sendPin(p); };
  const showPasskey = m.passkey && !isApp() && webauthnSupported();
  const showFinger = m.fingerprint && isApp() && bioOk;
  return (
    <Screen low title="One more step" sub={<>Confirm it is you, <b className="ax-hl">{mfaMe?.user?.name || mask(mfaMe?.user?.email || '')}</b>. Business accounts use two steps.</>}
      foot={<button type="button" className="ax-link center" onClick={logout}><ArrowLeft size={15} /> Sign out</button>}>
      {(showPasskey || showFinger) && <Btn className="ax-go block ax-passkey" busy={busy} onClick={showFinger ? finger : passkey}><Fingerprint size={18} />{showFinger ? 'Confirm with fingerprint' : 'Confirm with passkey'}</Btn>}
      {m.pin && <>
        {(showPasskey || showFinger) && <p className="ax-or"><span>or enter your PIN</span></p>}
        <div className="ax-dots" role="status" aria-label={`PIN: ${pin.length} digits entered`}>{Array.from({ length: 6 }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
        <p className="ax-hint" aria-live="polite">{busy ? <><span className="spin ax-spin" /> Checking…</> : 'Enter your 6-digit PIN'}</p>
        <Keypad onDigit={add} onBack={() => setPin(pin.slice(0, -1))} disabled={busy} />
      </>}
      {!m.pin && !showPasskey && !showFinger && <div className="ax-note"><ShieldCheck size={15} /><span>Your passkey or fingerprint is set up on another device. Open 369numis there, or ask the site admin for help.</span></div>}
    </Screen>
  );
}
