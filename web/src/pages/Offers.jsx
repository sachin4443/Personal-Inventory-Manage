import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Gift, X, Percent, Tag, Search, Trash2, Upload, Copy, CalendarClock, Sparkles, Package } from 'lucide-react';
import { get, put, del as apiDel, fileUrl } from '../api';
import { useApp } from '../store';
import { Btn, Input, Switch, Spinner, useLoad, useToast, useConfirm, ErrorBox, useAction, useDialogKeys } from '../ui';
import { Layout, TopBar } from '../components';
import { copyText } from '../native';

/* ======================================================================
   Offers
   - a product's own offer (% off), set in the item form or here
   - a sale on every product of a shop (X% off, with a name and an end date)
   - the festival offer of the site (Admin): a picture shown big once to every
     visitor of the home page, then as a small card in the corner
   ====================================================================== */

const PCTS = [5, 10, 15, 20, 25, 30];
const left = (iso) => {
  const ms = Date.parse(iso) - Date.now();
  if (!(ms > 0)) return '';
  const d = Math.floor(ms / 864e5); const h = Math.floor((ms % 864e5) / 36e5); const m = Math.floor((ms % 36e5) / 6e4);
  return d ? `${d}d ${h}h left` : h ? `${h}h ${m}m left` : `${m} min left`;
};

/* ---------------- on the home page ---------------- */
export function FestivalOffer() {
  const { settings } = useApp();
  const f = settings?.festival;
  const seenKey = 'sh_fest_seen';
  const [big, setBig] = useState(false);
  const dlg = useRef(null);
  useDialogKeys(dlg, { escape: true, active: big, onClose: () => { setBig(false); try { localStorage.setItem(seenKey, f.id); } catch (e) { /* ignore */ } } });
  const [hidden, setHidden] = useState(() => { try { return sessionStorage.getItem('sh_fest_hide') === (f && f.id); } catch (e) { return false; } });
  const [, tick] = useState(0);
  useEffect(() => {
    if (!f) return;
    let seen = null;
    try { seen = localStorage.getItem(seenKey); } catch (e) { /* ignore */ }
    if (seen !== f.id) { const t = setTimeout(() => setBig(true), 700); return () => clearTimeout(t); }
    return undefined;
  }, [f && f.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!f?.endsAt) return undefined; const t = setInterval(() => tick((n) => n + 1), 60e3); return () => clearInterval(t); }, [f?.endsAt]);
  if (!f) return null;
  const close = () => { setBig(false); try { localStorage.setItem(seenKey, f.id); } catch (e) { /* ignore */ } };
  const hide = () => { setHidden(true); try { sessionStorage.setItem('sh_fest_hide', f.id); } catch (e) { /* ignore */ } };
  const cta = f.link
    ? (f.link.startsWith('/') ? <Link className="btn fest-btn" to={f.link} onClick={close}>{f.button}</Link> : <a className="btn fest-btn" href={f.link} target="_blank" rel="noreferrer" onClick={close}>{f.button}</a>)
    : <button className="btn fest-btn" onClick={() => { close(); document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' }); }}>{f.button}</button>;
  return (
    <>
      {big && (
        <div className="fest-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }} role="dialog" aria-modal="true" aria-label={f.title || 'Special offer'} ref={dlg}>
          <div className="fest-card">
            <button className="fest-x" onClick={close} aria-label="Close offer"><X size={20} /></button>
            {f.image && <img className="fest-img" src={f.image} alt={f.title || 'Special offer'} />}
            <div className="fest-body">
              <span className="fest-kicker"><Sparkles size={14} /> Special offer{f.endsAt && left(f.endsAt) ? ` · ${left(f.endsAt)}` : ''}</span>
              {f.title && <h2>{f.title}</h2>}
              {f.text && <p>{f.text}</p>}
              {f.code && <button className="fest-code" onClick={async () => { await copyText(f.code); }} title="Copy code"><Tag size={15} />Code <b>{f.code}</b><Copy size={14} /></button>}
              {cta}
            </div>
          </div>
        </div>
      )}
      {!big && !hidden && (
        <div className="fest-mini" role="complementary" aria-label="Special offer">
          <button className="fest-mini-open" onClick={() => setBig(true)}>
            {f.image ? <img src={f.image} alt="" /> : <span className="fest-mini-ic"><Gift size={22} /></span>}
            <span className="fest-mini-t"><b>{f.title || 'Special offer'}</b><small>{f.endsAt && left(f.endsAt) ? left(f.endsAt) : 'Tap to see the offer'}</small></span>
          </button>
          <button className="fest-mini-x" onClick={hide} aria-label="Hide offer"><X size={14} /></button>
        </div>
      )}
    </>
  );
}

/* ---------------- More → Offers (a business) ---------------- */
export function OffersPage() {
  const toast = useToast();
  const biz = useLoad(() => get('/business'), []);
  const items = useLoad(() => get('/items?limit=5000'), []);
  const [f, setF] = useState(null);
  const [q, setQ] = useState('');
  const [pct, setPct] = useState('10');
  const [busy, run] = useAction();
  useEffect(() => {
    if (biz.data && !f) setF({ on: Number(biz.data.offer_pct) > 0, pct: String(Number(biz.data.offer_pct) || 10), label: biz.data.offer_label || '', until: biz.data.offer_until ? String(biz.data.offer_until).slice(0, 10) : '' });
  }, [biz.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => (Array.isArray(items.data) ? items.data : items.data?.items) || [], [items.data]);
  const withOffer = list.filter((i) => Number(i.discount_pct) > 0);
  const found = q.trim().length > 1 ? list.filter((i) => `${i.name} ${i.code}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  async function setItem(i, v) {
    try {
      const r = await put('/items/' + i.id, { discountPct: v });
      items.setData((d) => { const arr = (Array.isArray(d) ? d : d.items).map((x) => (x.id === i.id ? { ...x, discount_pct: r.discount_pct } : x)); return Array.isArray(d) ? arr : { ...d, items: arr }; });
      toast(v ? `${i.code}: ${v}% off` : `${i.code}: offer removed`, 'ok');
    } catch (e) { toast(e, 'err'); }
  }
  if (biz.error) return <Layout><TopBar title="Offers" back="/more" /><div className="page narrow"><ErrorBox error={biz.error} onRetry={biz.reload} /></div></Layout>;
  if (!f) return <Layout><TopBar title="Offers" back="/more" /><Spinner /></Layout>;
  const p = Number(f.pct) || 0;
  return (
    <Layout>
      <TopBar title="Offers" back="/more" />
      <div className="page narrow">
        <Link to="/settings/offers/smart" className="card pad mb flex gap" style={{ alignItems: 'center', textDecoration: 'none', color: 'inherit' }}><span className="icon-circle c-blue sm"><Sparkles size={20} /></span><div className="grow"><b>Smart offers</b><div className="tiny t-muted">Suggested discounts with their reason and price source, your approval, limits and monthly rechecks</div></div></Link>
        <div className="card pad mb offer-card">
          <div className="flex gap" style={{ alignItems: 'center' }}><span className="icon-circle c-orange sm"><Percent size={20} /></span><div className="grow"><b>Sale on all products</b><div className="tiny t-muted">Every product of your shop shows the old price struck through and “{p || 'X'}% OFF”. A product’s own offer wins.</div></div></div>
          <div className="mt"><Switch checked={f.on} onChange={(on) => setF({ ...f, on })} label="Sale is on" /></div>
          {f.on && (
            <>
              <div className="field"><label>Discount</label>
                <div className="flex gap wrap">{PCTS.map((x) => <button key={x} type="button" className={'chip' + (p === x ? ' on' : '')} onClick={() => setF({ ...f, pct: String(x) })}>{x}%</button>)}</div>
              </div>
              <div className="row2">
                <Input label="Or your own %" type="number" inputMode="decimal" min="1" max="90" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} suffix="%" />
                <Input label="Ends on (optional)" type="date" value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} hint="Last day of the sale" />
              </div>
              <Input label="Offer name (optional)" value={f.label} maxLength={60} placeholder="Diwali sale" onChange={(e) => setF({ ...f, label: e.target.value })} />
              {p > 0 && <div className="offer-preview"><span>Example</span><b>₹{Math.round(1000 * (100 - p) / 100).toLocaleString('en-IN')}</b><s>₹1,000</s><em className="off">{p}% OFF</em></div>}
            </>
          )}
          <Btn busy={busy} onClick={() => run(async () => { const r = await put('/business/offer', { on: f.on, pct: f.pct, label: f.label, until: f.until || null }); biz.setData((d) => ({ ...d, offer_pct: r.pct, offer_label: r.label, offer_until: r.until })); }, f.on ? 'Sale saved' : 'Sale switched off')}>Save</Btn>
        </div>

        <div className="card pad mb">
          <div className="flex gap" style={{ alignItems: 'center' }}><span className="icon-circle c-purple sm"><Tag size={20} /></span><div className="grow"><b>Offer on one product</b><div className="tiny t-muted">Find a product and give it its own % off. Many at once: Items → ☑ Select → Edit → Offer %.</div></div></div>
          <div className="row2 mt">
            <Input icon={Search} placeholder="Search name or code" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" />
            <Input type="number" inputMode="decimal" min="1" max="90" value={pct} onChange={(e) => setPct(e.target.value)} suffix="% off" aria-label="Offer percent" />
          </div>
          {items.loading && !list.length && <Spinner />}
          {found.map((i) => (
            <div key={i.id} className="offer-row">
              {i.thumb_id ? <img src={fileUrl(i.thumb_id, true)} alt="" /> : <span className="ph"><Package size={18} /></span>}
              <div className="grow"><b className="small">{i.name}</b><div className="tiny t-muted">{i.code} · ₹{Number(i.sale_price).toLocaleString('en-IN')}{Number(i.discount_pct) > 0 ? ` · now ${Number(i.discount_pct)}% off` : ''}</div></div>
              <button className="btn small" onClick={() => setItem(i, Number(pct) || 0)} disabled={!(Number(pct) > 0)}>Give {Number(pct) || 0}%</button>
            </div>
          ))}
          <h4 className="mt2 mb0">Products with an offer ({withOffer.length})</h4>
          {!withOffer.length && <div className="tiny t-muted mt">None yet.</div>}
          {withOffer.map((i) => {
            const now = Math.round(Number(i.sale_price) * (100 - Number(i.discount_pct)) / 100);
            return (
              <div key={i.id} className="offer-row">
                {i.thumb_id ? <img src={fileUrl(i.thumb_id, true)} alt="" /> : <span className="ph"><Package size={18} /></span>}
                <div className="grow"><b className="small">{i.name}</b><div className="tiny"><b>₹{now.toLocaleString('en-IN')}</b> <s className="t-muted">₹{Number(i.sale_price).toLocaleString('en-IN')}</s> <em className="off sm">{Number(i.discount_pct)}% OFF</em></div></div>
                <button className="icon-btn" aria-label={`Remove offer of ${i.code}`} onClick={() => setItem(i, 0)}><Trash2 size={17} /></button>
              </div>
            );
          })}
        </div>
      </div>
    </Layout>
  );
}

/* ---------------- Admin → Festival offer ---------------- */
const toLocal = (iso) => { if (!iso) return ''; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
const fromLocal = (v) => (v ? new Date(v).toISOString() : '');

export function FestivalAdmin() {
  const toast = useToast();
  const confirm = useConfirm();
  const { loadSettings } = useApp();
  const d = useLoad(() => get('/admin/festival'), []);
  const [f, setF] = useState(null);
  const [imgBusy, setImgBusy] = useState(false);
  const ref = useRef(null);
  const [busy, run] = useAction();
  useEffect(() => { if (d.data) setF({ ...d.data, startsAt: toLocal(d.data.startsAt), endsAt: toLocal(d.data.endsAt) }); }, [d.data]);
  if (d.error) return <ErrorBox error={d.error} onRetry={d.reload} />;
  if (!f) return <Spinner />;
  const after = (r) => { d.setData(r); loadSettings && loadSettings(); };
  async function pick(file) {
    if (!file) return;
    setImgBusy(true);
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('This file is not a picture.')); i.src = url; });
      const k = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      after(await put('/admin/festival/image', { image: c.toDataURL('image/jpeg', 0.86) }));
      toast('Picture saved', 'ok');
    } catch (e) { toast(e, 'err'); } finally { setImgBusy(false); if (ref.current) ref.current.value = ''; }
  }
  const status = !f.on ? 'Off' : d.data.running ? 'Running now' : (f.startsAt && Date.parse(fromLocal(f.startsAt)) > Date.now() ? 'Starts later' : 'Ended / not running');
  return (
    <div className="fest-admin">
      <div className={'pill ' + (d.data.running ? 'green' : 'gray')}>{status}</div>
      <div className="fest-admin-img mt">
        {d.data.imageVersion ? <img src={`/api/festival/image?v=${d.data.imageVersion}`} alt="Offer" /> : <div className="ph"><Gift size={32} /><span className="tiny">No picture</span></div>}
        <div className="flex gap wrap mt">
          <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pick(e.target.files[0])} />
          <Btn className="small" busy={imgBusy} onClick={() => ref.current.click()}><Upload size={16} />{d.data.imageVersion ? 'Change picture' : 'Add picture'}</Btn>
          {!!d.data.imageVersion && <button className="btn ghost small" onClick={async () => { if (await confirm({ title: 'Remove the picture?', ok: 'Remove', danger: true })) { try { after(await apiDel('/admin/festival/image')); } catch (e) { toast(e, 'err'); } } }}><Trash2 size={16} />Remove</button>}
        </div>
        <div className="tiny t-muted mt">A square or tall poster looks best (e.g. 1080 × 1080).</div>
      </div>
      <Input label="Title" value={f.title} maxLength={80} placeholder="Diwali Dhamaka – 20% off" onChange={(e) => setF({ ...f, title: e.target.value })} />
      <Input label="Offer text" as="textarea" rows={2} value={f.text} maxLength={300} placeholder="On every note and coin. Free delivery above ₹999." onChange={(e) => setF({ ...f, text: e.target.value })} />
      <div className="row2">
        <Input label="Button" value={f.button} maxLength={30} onChange={(e) => setF({ ...f, button: e.target.value })} />
        <Input label="Coupon code (optional)" value={f.code} maxLength={30} onChange={(e) => setF({ ...f, code: e.target.value })} />
      </div>
      <Input label="Button opens (optional)" value={f.link} maxLength={300} placeholder="/shop/sita-coins or https://…" onChange={(e) => setF({ ...f, link: e.target.value })} hint="Empty: scrolls to the products" />
      <div className="row2">
        <Input label={<><CalendarClock size={14} /> Starts</>} type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} hint="Empty: right away" />
        <Input label={<><CalendarClock size={14} /> Ends</>} type="datetime-local" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} hint="Empty: until you switch it off" />
      </div>
      <Switch checked={f.on} onChange={(on) => setF({ ...f, on })} label="Show this offer on the home page" hint="Each visitor sees it big once, then as a small card in the corner." />
      <Btn busy={busy} onClick={() => run(async () => after(await put('/admin/festival', { ...f, startsAt: fromLocal(f.startsAt), endsAt: fromLocal(f.endsAt) })), 'Festival offer saved')}>Save offer</Btn>
    </div>
  );
}
