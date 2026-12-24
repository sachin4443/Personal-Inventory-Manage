import React from 'react';
import { appBarDue } from '../lib/catalog';
import { Link } from 'react-router-dom';
import { Download, Smartphone, ShieldCheck, Fingerprint, Bell, Camera, ShoppingBag, Package, CheckCircle2, Settings2, FolderDown } from 'lucide-react';
import { get } from '../api';
import { useApp } from '../store';
import { Spinner, useLoad } from '../ui';
import { isApp } from '../native';
import { PlainTop } from './Market';

/* /app – "Get the Android app": the APK on this server, its version and size, and how to install it.
   The app opens this same website, so every feature of the website is in the app too. */
export function GetAppPage() {
  const { settings } = useApp();
  const info = useLoad(() => get('/app-info').catch(() => ({ available: false })), []);
  const name = settings?.branding?.appName || '369numis';
  const a = info.data;
  const date = a?.updatedAt ? new Date(a.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  return (
    <div className="store info-page">
      <PlainTop title="Android app" />
      <main className="getapp">
        <section className="getapp-hero card">
          <img src="/brand/icon-192.png" alt="" width="84" height="84" className="getapp-icon" />
          <div>
            <h1>{name} for Android</h1>
            <p className="muted">The whole website in an app: shop, orders, invoices, stock, khata – with fingerprint sign-in and notifications.</p>
            {info.loading ? <Spinner /> : a?.available ? (
              <>
                <a className="btn getapp-btn" href={a.url} download><Download size={18} /> Download the app{a.version ? ` (v${a.version})` : ''}</a>
                <div className="getapp-meta">{[a.version && `Version ${a.version}`, a.sizeMB && `${a.sizeMB} MB`, date && `Updated ${date}`, 'Android 8 or newer'].filter(Boolean).join(' · ')}</div>
              </>
            ) : <p className="getapp-none">The app is not on this server yet. Please check again later.</p>}
            {isApp() && <p className="getapp-in"><CheckCircle2 size={15} /> You are using the app now. Download again only to update it.</p>}
          </div>
        </section>

        <section className="card getapp-steps">
          <h2>How to install</h2>
          <ol>
            <li><FolderDown size={18} /><span>Tap <b>Download the app</b>. If the phone asks, tap <b>Download anyway</b> (the app comes from this website, not the Play Store).</span></li>
            <li><Settings2 size={18} /><span>Open the downloaded file. The first time, Android asks to <b>allow installs from this source</b> – turn it on for your browser and go back.</span></li>
            <li><Smartphone size={18} /><span>Tap <b>Install</b>, then <b>Open</b>. To update later, download again and install over the old app – your sign-in and data stay.</span></li>
          </ol>
        </section>

        <section className="card getapp-feat">
          <h2>In the app</h2>
          <div className="getapp-grid">
            <div><ShoppingBag size={20} /><b>Shop &amp; orders</b><span>Browse, wishlist, cart, checkout, invoices</span></div>
            <div><Package size={20} /><b>Business</b><span>Stock, purchases, sales, khata, reports, AI tools</span></div>
            <div><Fingerprint size={20} /><b>Fingerprint</b><span>Sign in with your fingerprint or PIN</span></div>
            <div><Bell size={20} /><b>Notifications</b><span>Orders, reminders and messages</span></div>
            <div><Camera size={20} /><b>Camera</b><span>Take product photos straight from the app</span></div>
            <div><ShieldCheck size={20} /><b>Always up to date</b><span>New website features reach the app on their own</span></div>
          </div>
        </section>
        <p className="muted center small">Need help? <Link to="/contact">Contact us</Link></p>
      </main>
    </div>
  );
}

/* A slim "Get the app" bar for phone browsers on Android (not inside the app; can be closed). */
// a visit = a new browser session; counted once per session
function visitCount() {
  try {
    let n = Number(localStorage.getItem('sh_visits')) || 0;
    if (!sessionStorage.getItem('sh_visit_counted')) { n += 1; localStorage.setItem('sh_visits', String(n)); sessionStorage.setItem('sh_visit_counted', '1'); }
    return n;
  } catch { return 0; }
}
function closedAt() {
  try {
    if (localStorage.getItem('sh_appbar_off') === '1') { localStorage.removeItem('sh_appbar_off'); localStorage.setItem('sh_appbar_closed', String(Date.now())); } // older "closed for good"
    return Number(localStorage.getItem('sh_appbar_closed')) || 0;
  } catch { return 0; }
}
/* Shown from the second visit on; closing it hides it for 30 days. */
export function AppBar() {
  const [hide, setHide] = React.useState(() => !appBarDue({ visits: visitCount(), closedAt: closedAt(), now: Date.now() }));
  if (hide || isApp() || !/Android/i.test(navigator.userAgent || '')) return null;
  const close = () => { try { localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch { /* private mode */ } setHide(true); };
  return (
    <div className="appbar-get">
      <img src="/brand/icon-192.png" alt="" width="30" height="30" />
      <span><b>Get the app</b> – faster, with fingerprint sign-in</span>
      <Link className="btn sm" to="/app">Get</Link>
      <button className="appbar-x" aria-label="Close the app banner for 30 days" onClick={close}>×</button>
    </div>
  );
}
