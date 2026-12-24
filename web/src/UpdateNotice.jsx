import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, X } from 'lucide-react';
import { get } from './api';
import { isApp } from './native';

/** The version of the installed Android app, from its user agent ("SeetaramApp/3.2.3"), or ''. */
export const appVersion = () => (/SeetaramApp\/([\d.]+)/.exec(navigator.userAgent) || [])[1] || '';
/** -1, 0 or 1 for two versions like 3.2.3 and 3.10.0. */
export function cmpVersion(a, b) {
  const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number);
  for (let n = 0; n < Math.max(x.length, y.length); n++) { const d = (x[n] || 0) - (y[n] || 0); if (d) return d < 0 ? -1 : 1; }
  return 0;
}

/** In the Android app only: a small notice when this server has a newer app. "Later" hides it for that version. */
export function UpdateNotice() {
  const nav = useNavigate();
  const [v, setV] = useState('');
  useEffect(() => {
    const mine = appVersion();
    if (!isApp() || !mine) return;
    get('/app-info').then((a) => {
      if (a && a.available && a.version && cmpVersion(mine, a.version) < 0 && localStorage.getItem('sh_update_later') !== a.version) setV(a.version);
    }).catch(() => {});
  }, []);
  if (!v) return null;
  const later = () => { localStorage.setItem('sh_update_later', v); setV(''); };
  return (
    <div className="update-notice" role="status">
      <span>New app version <b>v{v}</b> is ready.</span>
      <button type="button" className="btn small" onClick={() => { later(); nav('/app'); }}><Download size={16} />Update</button>
      <button type="button" className="btn ghost small" onClick={later} aria-label="Later"><X size={16} /></button>
    </div>
  );
}
