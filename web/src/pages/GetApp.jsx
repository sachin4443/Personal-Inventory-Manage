import React, { useRef, useState } from 'react';
import BrandWordmark from '../lib/BrandWordmark';
import { Link } from 'react-router-dom';
import { Download, RotateCw, Copy, Smartphone, ShieldCheck, Fingerprint, Bell, Camera, ShoppingBag, Package, CheckCircle2, Settings2, FolderDown } from 'lucide-react';
import { get } from '../api';
import { useApp } from '../store';
import { Spinner, useLoad } from '../ui';
import { isApp, copyText } from '../native';
import { PlainTop } from '../components';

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
            <h1><BrandWordmark name={name} size={32} /> <span>for Android</span></h1>
            <p className="muted">The whole website in an app: shop, orders, invoices, stock, khata – with fingerprint sign-in and notifications.</p>
            {info.loading ? <Spinner /> : a?.available ? (
              <>
                <DownloadButton info={a} />
                <div className="getapp-meta">{[a.version && `Version ${a.version}`, a.sizeMB && `${a.sizeMB} MB`, date && `Released ${date}`, a.minAndroid || 'Android 8.0 or newer'].filter(Boolean).join(' · ')}</div>
                {a.sha256 && <Checksum sha={a.sha256} />}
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


/* The download button. It never moves the page: it is a plain button (no link to follow, no focus jump), the page's
   scroll position is put back after the browser takes the download, and taps during the next few seconds are ignored.
   Before downloading it checks that the file is there, so a failure shows "Failed – Retry" next to the button. */
function DownloadButton({ info }) {
  const [state, setState] = useState('idle'); // idle | checking | started | failed
  const lock = useRef(0);
  const start = async (e) => {
    e.preventDefault();
    const now = Date.now();
    if (now < lock.current) return; // repeat tap
    lock.current = now + 5000;
    const x = window.scrollX; const y = window.scrollY;
    const keep = () => { if (window.scrollY !== y || window.scrollX !== x) window.scrollTo(x, y); };
    setState('checking');
    try {
      const r = await fetch(info.url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' });
      if (!r.ok) throw new Error(String(r.status));
      const link = document.createElement('a');
      link.href = info.url; link.download = info.version ? `369numis-${info.version}.apk` : '369numis.apk'; link.rel = 'noopener';
      link.style.position = 'fixed'; link.style.top = '0'; link.style.left = '0'; link.style.opacity = '0';
      document.body.appendChild(link); link.click(); link.remove();
      setState('started');
    } catch (err) {
      lock.current = 0;
      setState('failed');
    }
    keep(); requestAnimationFrame(keep); setTimeout(keep, 300);
  };
  return (
    <div className="getapp-dl">
      <button type="button" className="btn getapp-btn" onClick={start} disabled={state === 'checking'} aria-describedby="getapp-dl-msg">
        {state === 'failed' ? <RotateCw size={18} /> : <Download size={18} />} {state === 'failed' ? 'Retry download' : `Download the app${info.version ? ` (v${info.version})` : ''}`}
      </button>
      <span id="getapp-dl-msg" className={'getapp-dl-msg ' + state} role="status" aria-live="polite">
        {state === 'checking' ? 'Starting…' : state === 'started' ? 'Download started – check your notifications or Downloads.' : state === 'failed' ? 'Download failed. Check your internet and tap Retry.' : ''}
      </span>
    </div>
  );
}

function Checksum({ sha }) {
  const [copied, setCopied] = useState(false);
  return (
    <details className="getapp-sha small">
      <summary>File check (SHA-256)</summary>
      <code>{sha}</code>
      <button type="button" className="btn ghost small" onClick={async () => { await copyText(sha); setCopied(true); }}><Copy size={14} />{copied ? 'Copied' : 'Copy'}</button>
      <p className="muted">Advanced: after downloading, a checksum app should show the same code. If it does not, do not install the file.</p>
    </details>
  );
}
