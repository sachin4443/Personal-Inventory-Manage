import React, { useEffect, useState } from 'react';
import BrandWordmark from '../lib/BrandWordmark';
import { useParams } from 'react-router-dom';
import { Package, MessageCircle, Phone, MapPin } from 'lucide-react';
import { get } from '../api';
import { useApp } from '../store';
import { Spinner, Sheet } from '../ui';

export default function PublicCatalog() {
  const { token } = useParams();
  const { settings } = useApp();
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [view, setView] = useState(null);
  useEffect(() => { get('/public/' + token).then(setD).catch(setErr); }, [token]);
  const cur = d?.currency || '₹';
  const price = (n) => cur + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const photo = (id, full) => `/api/public/${token}/photo/${id}${full ? '?full=1' : ''}`;
  const wa = (text) => `https://wa.me/${(d.whatsapp || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
  if (err) return <div className="auth"><div className="auth-card center"><img className="auth-logo" src="/brand/logo.png" alt="" /><div className="card"><b>{err.message}</b></div></div></div>;
  if (!d) return <Spinner />;
  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)' }}>
      <header className="pub-header">
        <img src={`/brand/icon-192.png?v=${settings?.branding?.logoVersion || 0}`} alt="" style={{ width: 56, height: 56, borderRadius: 14, background: '#fff' }} />
        <h1 style={{ margin: '8px 0 2px', fontSize: 22 }}>{d.business}</h1>
        <div style={{ opacity: 0.9 }}>{d.title !== d.business ? d.title : 'Catalogue'}</div>
        <div className="flex gap wrap" style={{ justifyContent: 'center', marginTop: 10 }}>
          {d.whatsapp && <a className="btn wa small" href={wa(`Namaste, I saw your catalogue "${d.title}".`)} target="_blank" rel="noreferrer"><MessageCircle size={16} />WhatsApp</a>}
          {d.phone && <a className="btn secondary small" href={`tel:${d.phone}`}><Phone size={16} />Call</a>}
        </div>
        {d.address && <div className="small" style={{ opacity: 0.85, marginTop: 8 }}><MapPin size={12} /> {d.address}</div>}
      </header>
      <div className="page" style={{ maxWidth: 1100, margin: '0 auto' }}>
        <div className="pub-grid">
          {d.items.map((i) => (
            <div key={i.id} className="pub-card" onClick={() => setView(i)} style={{ cursor: 'pointer' }}>
              <div className="img">{i.photos.length ? <img src={photo(i.photos[0])} alt={i.name} loading="lazy" /> : <Package size={40} />}</div>
              <div className="body">
                <b className="small">{i.name}</b>
                {i.category && <span className="tiny t-muted">{i.category}</span>}
                {i.price != null && <b style={{ color: 'var(--primary)' }}>{price(i.price)}<span className="tiny t-muted"> / {i.unit}</span></b>}
                {i.inStock != null && <span className={'tiny ' + (i.inStock ? 't-green' : 't-red')}>{i.inStock ? 'In stock' : 'Out of stock'}</span>}
              </div>
            </div>
          ))}
        </div>
        <p className="center tiny t-muted mt2 made-with">Made with <BrandWordmark name={settings?.branding?.appName || '369numis'} /></p>
      </div>
      {view && (
        <Sheet title={view.name} onClose={() => setView(null)} wide>
          {view.photos.length > 0 && <div className="flex gap" style={{ overflowX: 'auto' }}>{view.photos.map((p) => <img key={p} src={photo(p, true)} alt="" style={{ maxHeight: 320, borderRadius: 12 }} />)}</div>}
          {view.price != null && <div className="bold mt" style={{ fontSize: 20, color: 'var(--primary)' }}>{price(view.price)} <span className="small t-muted">/ {view.unit}</span></div>}
          {view.code && <div className="small t-muted">Code: {view.code}</div>}
          {view.description && <p style={{ whiteSpace: 'pre-line' }}>{view.description}</p>}
          {d.whatsapp && <a className="btn wa block mt" href={wa(`Namaste, I want to order: ${view.name}${view.code ? ' (' + view.code + ')' : ''}`)} target="_blank" rel="noreferrer"><MessageCircle size={18} />Order on WhatsApp</a>}
        </Sheet>
      )}
    </div>
  );
}
