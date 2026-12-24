import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { QrCode } from 'lucide-react';
import { get, post } from '../api';
import { useApp } from '../store';
import { Spinner } from '../ui';

/** A scanned QR label (/q/<token>): staff go to the product page, anyone else to the product in the shop if published. */
export function QrOpen() {
  const { token } = useParams();
  const nav = useNavigate();
  const { me, acceptMe } = useApp();
  const [error, setError] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = await get('/q/' + encodeURIComponent(token));
        if (r.businessId && me?.business?.id !== r.businessId) acceptMe(await post('/auth/switch-business', { businessId: r.businessId }));
        if (live) nav(r.to, { replace: true });
      } catch (e) { if (live) setError(e); }
    })();
    return () => { live = false; };
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!error) return <div className="boot"><Spinner /></div>;
  return (
    <div className="page narrow" style={{ paddingTop: 48 }}>
      <div className="card pad center">
        <QrCode size={40} className="t-muted" aria-hidden="true" />
        <h1 style={{ fontSize: 20 }}>This product is not available</h1>
        <p className="small t-muted">{error.status === 404 ? 'It may have been sold or is not shown in the shop.' : error.message}{!me?.user ? ' If you work here, sign in and scan the label again.' : ''}</p>
        <div className="flex gap" style={{ justifyContent: 'center' }}>
          <Link className="btn" to="/">See the shop</Link>
          {!me?.user && <Link className="btn secondary" to="/login">Sign in</Link>}
        </div>
      </div>
    </div>
  );
}
