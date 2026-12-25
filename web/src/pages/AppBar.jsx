import React from 'react';
import { Link } from 'react-router-dom';
import { appBarDue } from '../lib/catalog';
import { isApp } from '../native';
import { get } from '../api';

/** The downloadable app's version ("v2.3.0"), asked once per page load; '' when unknown. */
let infoP = null;
export function useAppVersion() {
  const [v, setV] = React.useState('');
  React.useEffect(() => {
    if (isApp()) return;
    infoP = infoP || get('/app-info').catch(() => null);
    infoP.then((r) => setV(r && r.available && r.version ? 'v' + r.version : ''));
  }, []);
  return v;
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
  const ver = useAppVersion();
  if (hide || isApp() || !/Android/i.test(navigator.userAgent || '')) return null;
  const close = () => { try { localStorage.setItem('sh_appbar_closed', String(Date.now())); } catch { /* private mode */ } setHide(true); };
  return (
    <div className="appbar-get">
      <img src="/brand/icon-192.png" alt="" width="30" height="30" />
      <span><b>Get the app</b>{ver ? <small className="appbar-ver"> {ver}</small> : null} – faster, with fingerprint sign-in</span>
      <Link className="btn sm" to="/app">Get</Link>
      <button className="appbar-x" aria-label="Close the app banner for 30 days" onClick={close}>×</button>
    </div>
  );
}
