/* A calm banner when the connection drops ("You are offline – what you see may be out of date"), dismissible;
   a short "Back online" when it returns. Announced to screen readers. Nothing is shown while online. */
import React, { useEffect, useState } from 'react';
import { WifiOff, Wifi, X } from 'lucide-react';
import { t as tx } from './i18n';

export default function OfflineBar() {
  const [state, setState] = useState(() => (typeof navigator !== 'undefined' && navigator.onLine === false ? 'off' : 'on'));
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let t0 = 0;
    const off = () => { clearTimeout(t0); setHidden(false); setState('off'); };
    const on = () => { setState((s) => (s === 'off' ? 'back' : s)); clearTimeout(t0); t0 = setTimeout(() => setState('on'), 2600); };
    window.addEventListener('offline', off); window.addEventListener('online', on);
    return () => { window.removeEventListener('offline', off); window.removeEventListener('online', on); clearTimeout(t0); };
  }, []);
  if (state === 'on' || (state === 'off' && hidden)) return null;
  return (
    <div className={'offline-bar' + (state === 'back' ? ' back' : '')} role="status" aria-live="polite">
      {state === 'off' ? <WifiOff size={16} aria-hidden="true" /> : <Wifi size={16} aria-hidden="true" />}
      <span>{state === 'off' ? tx('You are offline. What you see may be out of date.') : tx('Back online')}</span>
      {state === 'off' && <button type="button" aria-label={tx('Close')} onClick={() => setHidden(true)}><X size={16} /></button>}
    </div>
  );
}
