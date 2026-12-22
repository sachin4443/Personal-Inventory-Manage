import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Bell, Home, Package, ReceiptText, BookUser, MoreHorizontal, BarChart3, AlarmClock, Settings, Shield, Users, Database, Tags, Link2,
  Plus, Camera, Image as ImageIcon, FileText, Trash2, Download, Share2, Eye, Search, X, Wallet, History, Crown, LogOut, MessageCircle, Bot, Sun, Moon, UserRound, Store, Percent
} from 'lucide-react';
import { useApp, applyTheme } from './store';
import { fileUrl, getBlob, post, put, del as apiDel } from './api';
import { Sheet, useToast, useConfirm, Btn, Spinner } from './ui';
import { initials, money, qty } from './format';
import { isApp, saveFile, share, viewPdf } from './native';

/* ---------------- app frame ---------------- */
const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/items', label: 'Items', icon: Package },
  { to: '/bills', label: 'Bills', icon: ReceiptText },
  { to: '/khata', label: 'Khata', icon: BookUser },
  { to: '/more', label: 'More', icon: MoreHorizontal }
];

export function Layout({ children }) {
  const { settings, me, can } = useApp();
  const v = settings?.branding?.logoVersion || 0;
  return (
    <div className="shell with-nav">
      <aside className="sidebar">
        <div className="brand"><img src={`/brand/icon-192.png?v=${v}`} alt="" /><b>{settings?.branding?.appName}<small>{me?.business?.name}</small></b></div>
        {NAV.slice(0, 4).map((n) => <NavLink key={n.to} to={n.to} end={n.end}><n.icon size={19} />{n.label}</NavLink>)}
        {can('manager') && <NavLink to="/agent" className="nav-agent"><Bot size={19} />AI Agent<span className="nav-new">NEW</span></NavLink>}
        <NavLink to="/reminders"><AlarmClock size={19} />Reminders</NavLink>
        <NavLink to="/reports"><BarChart3 size={19} />Reports</NavLink>
        <NavLink to="/expenses"><Wallet size={19} />Expenses</NavLink>
        <div className="sep" />
        <div className="side-label">Settings</div>
        <NavLink to="/settings/business"><Settings size={19} />Business</NavLink>
        <NavLink to="/settings/security"><Shield size={19} />Sign-in & security</NavLink>
        <NavLink to="/settings/team"><Users size={19} />Team</NavLink>
        <NavLink to="/categories"><Tags size={19} />Categories</NavLink>
        <NavLink to="/links"><Link2 size={19} />Public links</NavLink>
        <NavLink to="/settings/data"><Database size={19} />Backup & data</NavLink>
        <NavLink to="/activity"><History size={19} />Activity</NavLink>
        {me?.user?.is_admin && <NavLink to="/admin" end><Crown size={19} />Admin</NavLink>}
        {me?.user?.is_admin && <NavLink to="/admin/market"><Store size={19} />Partners & plans</NavLink>}
        <NavLink to="/settings/offers"><Percent size={19} />Offers</NavLink>
        {me?.user && !me.user.is_admin && <NavLink to="/settings/plan"><Crown size={19} />My plan</NavLink>}
        <NavLink to="/more"><MoreHorizontal size={19} />More</NavLink>
        <SideUser />
      </aside>
      <div className="main">{children}</div>
      <nav className="bottomnav">
        {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end}><n.icon size={22} />{n.label}</NavLink>)}
      </nav>
    </div>
  );
}

/** Blue top bar. back=true shows ←; right = extra buttons. */
export function TopBar({ title, back, right, home }) {
  const nav = useNavigate();
  const { unread, me } = useApp();
  return (
    <header className="topbar">
      {back ? (
        <button className="tb-btn" aria-label="Back" onClick={() => (window.history.length > 1 ? nav(-1) : nav(typeof back === 'string' ? back : '/'))}><ArrowLeft size={22} /></button>
      ) : home ? (
        <button className="tb-btn" aria-label="Profile" onClick={() => nav('/settings/profile')}><UserAvatar user={me?.user} size={34} className="tb-avatar" /></button>
      ) : null}
      <h1>{title}</h1>
      {right}
      {home && <ThemeToggle className="tb-btn" size={21} />}
      {home && (
        <button className="tb-btn" aria-label="Notifications" onClick={() => nav('/notifications')}>
          <Bell size={22} />{unread > 0 && <span className="badge-dot">{unread > 9 ? '9+' : unread}</span>}
        </button>
      )}
    </header>
  );
}

export function TbBtn({ icon: Icon, label, onClick, busy }) {
  return <button className="tb-btn" aria-label={label} title={label} onClick={onClick} disabled={busy}>{busy ? <span className="spin" /> : <Icon size={21} />}</button>;
}

export function Fab({ onClick, label = 'Add' }) {
  return <button className="fab" aria-label={label} onClick={onClick}><Plus size={28} /></button>;
}

export function SearchBox({ value, onChange, placeholder = 'Search…', autoFocus }) {
  return (
    <div className="input-wrap" style={{ flex: 1 }}>
      <Search size={18} />
      <input className="input" type="search" value={value} placeholder={placeholder} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} style={{ paddingRight: value ? 40 : 13 }} />
      {value && <button className="icon-btn" style={{ position: 'absolute', right: 5, width: 34, height: 34, border: 0 }} onClick={() => onChange('')} aria-label="Clear"><X size={16} /></button>}
    </div>
  );
}

/** The user's own photo, or a default person icon. */
export function UserAvatar({ user, size = 42, className = '' }) {
  const [broken, setBroken] = useState(false);
  const src = user?.avatar_url || user?.avatarData;
  useEffect(() => setBroken(false), [src]);
  return (
    <span className={'user-avatar ' + className} style={{ width: size, height: size }}>
      {src && !broken ? <img src={src} alt="" onError={() => setBroken(true)} /> : <UserRound size={Math.round(size * 0.58)} strokeWidth={2} />}
    </span>
  );
}

/** Profile photo with "change / remove". The photo is made small (square, 320 px) in the browser before upload. */
export function AvatarPicker({ size = 84 }) {
  const { me, acceptMe } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const u = me?.user;
  async function pick(file) {
    if (!file) return;
    setBusy(true);
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('This file is not a photo.')); i.src = url; });
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas'); c.width = c.height = 320;
      c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 320, 320);
      URL.revokeObjectURL(url);
      const data = c.toDataURL('image/jpeg', 0.86);
      acceptMe(await put('/auth/me/avatar', { image: data }));
      rememberAvatar(data);
      toast('Photo updated', 'ok');
    } catch (e) { toast(e, 'err'); } finally { setBusy(false); if (ref.current) ref.current.value = ''; }
  }
  async function remove() {
    if (!await confirm({ title: 'Remove your photo?', ok: 'Remove', danger: true })) return;
    try { acceptMe(await apiDel('/auth/me/avatar')); rememberAvatar(''); } catch (e) { toast(e, 'err'); }
  }
  return (
    <div className="avatar-picker">
      <button type="button" className="avatar-pick-btn" onClick={() => ref.current?.click()} aria-label="Change photo" disabled={busy}>
        <UserAvatar user={u} size={size} />
        <span className="avatar-cam">{busy ? <span className="spin" /> : <Camera size={15} />}</span>
      </button>
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
      <div className="avatar-pick-actions">
        <button type="button" className="btn ghost small" onClick={() => ref.current?.click()} disabled={busy}><Camera size={15} />{u?.avatar_url ? 'Change photo' : 'Add photo'}</button>
        {u?.avatar_url && <button type="button" className="btn ghost small t-red" onClick={remove}><Trash2 size={15} />Remove</button>}
      </div>
    </div>
  );
}

/** A small copy of the photo on this device, for the quick PIN screen (the photo itself needs a sign-in). */
export function rememberAvatar(data) { try { if (data) localStorage.setItem('sh_last_avatar', data); else localStorage.removeItem('sh_last_avatar'); } catch (e) { /* full */ } }

/** ☀ / 🌙 switch: light or dark, saved for the account (and on this device). */
export function ThemeToggle({ className = 'icon-btn', size = 19 }) {
  const { me, settings, acceptMe } = useApp();
  const dark = () => document.documentElement.getAttribute('data-theme') === 'dark';
  const [isDark, setDark] = useState(dark());
  useEffect(() => { setDark(dark()); }, [me?.user?.theme_mode, settings]);
  const flip = async () => {
    const m = isDark ? 'light' : 'dark';
    try { localStorage.setItem('sh_mode', m); } catch (e) { /* ignore */ }
    applyTheme(settings?.theme, m);
    setDark(m === 'dark');
    if (me?.user) { try { acceptMe(await post('/auth/me', { themeMode: m })); } catch (e) { /* stays on this device */ } }
  };
  return (
    <button type="button" className={className + ' theme-toggle'} onClick={flip} aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'} title={isDark ? 'Light mode' : 'Dark mode'}>
      {isDark ? <Sun size={size} /> : <Moon size={size} />}
    </button>
  );
}

export function Avatar({ name, color = 'c-blue', size = 42 }) {
  return <div className={'icon-circle ' + color} style={{ width: size, height: size, fontWeight: 800, fontSize: size * 0.38 }}>{initials(name)}</div>;
}

export function Money({ value, signColor }) {
  const v = Number(value) || 0;
  return <span className={signColor ? (v > 0 ? 't-green' : v < 0 ? 't-red' : '') : ''}>{money(v)}</span>;
}

/* ---------------- images: compress before upload ---------------- */
export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = () => reject(new Error('This image could not be read.'));
    img.src = url;
  });
}
export async function resizeImage(fileOrImg, max, quality = 0.82, type = 'image/jpeg') {
  const img = (fileOrImg instanceof HTMLImageElement || fileOrImg instanceof HTMLCanvasElement) ? fileOrImg : await loadImage(fileOrImg);
  const iw = img.naturalWidth || img.width; const ih = img.naturalHeight || img.height;
  const scale = Math.min(1, max / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * scale)); const h = Math.max(1, Math.round(ih * scale));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
  ctx.drawImage(img, 0, 0, w, h);
  return new Promise((resolve) => c.toBlob((b) => resolve(b), type, quality));
}

/* ---------------- 369numis AI Smart Listing: photo check + automatic adjustment ---------------- */
export const PHOTO_MIN = 400;
/**
 * Checks a product photo (big enough, not a thin strip) and adjusts it for the shop:
 * a plain background border around the item is trimmed (with a little margin). Throws Error(message) when it is not usable.
 * Returns { image (canvas or img), width, height, trimmed }.
 */
export async function smartPhoto(file, { min = PHOTO_MIN } = {}) {
  if (file && file.type && !/^image\//.test(file.type)) throw new Error('This file is not a photo.');
  const img = await loadImage(file);
  const W = img.naturalWidth; const H = img.naturalHeight;
  if (Math.min(W, H) < min) throw new Error(`This photo is too small (${W}×${H} px). Use a clear photo of at least ${min}×${min} px.`);
  if (Math.max(W, H) / Math.min(W, H) > 4) throw new Error(`This photo is too long and thin (${W}×${H} px). Take it closer to the item.`);
  // find the item on a plain background, on a small copy
  const k = Math.min(1, 240 / Math.max(W, H)); const w = Math.max(1, Math.round(W * k)); const h = Math.max(1, Math.round(H * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0, w, h);
  let box = null;
  try {
    const d = ctx.getImageData(0, 0, w, h).data;
    const px = (x, y) => { const i = (y * w + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
    const corners = [px(1, 1), px(w - 2, 1), px(1, h - 2), px(w - 2, h - 2)];
    const bg = [0, 1, 2].map((n) => corners.reduce((t, q) => t + q[n], 0) / 4);
    const diff = (q) => Math.abs(q[0] - bg[0]) + Math.abs(q[1] - bg[1]) + Math.abs(q[2] - bg[2]);
    if (corners.every((q) => diff(q) < 45)) { // the four corners share one plain colour
      const TOL = 60;
      const rowHas = (y) => { let n = 0; for (let x = 0; x < w; x++) if (diff(px(x, y)) > TOL) n++; return n > w * 0.01; };
      const colHas = (x) => { let n = 0; for (let y = 0; y < h; y++) if (diff(px(x, y)) > TOL) n++; return n > h * 0.01; };
      let t = 0; let b = h - 1; let l = 0; let r = w - 1;
      while (t < b && !rowHas(t)) t++; while (b > t && !rowHas(b)) b--;
      while (l < r && !colHas(l)) l++; while (r > l && !colHas(r)) r--;
      const bw = r - l + 1; const bh = b - t + 1;
      if (bw * bh > w * h * 0.12 && bw * bh < w * h * 0.85) {
        const pad = Math.round(Math.max(bw, bh) * 0.05);
        l = Math.max(0, l - pad); t = Math.max(0, t - pad); r = Math.min(w - 1, r + pad); b = Math.min(h - 1, b + pad);
        box = { x: Math.round(l / k), y: Math.round(t / k), w: Math.round((r - l + 1) / k), h: Math.round((b - t + 1) / k) };
      }
    }
  } catch { /* the photo cannot be read pixel by pixel: keep it as it is */ }
  if (!box || Math.min(box.w, box.h) < min * 0.75) return { image: img, width: W, height: H, trimmed: false };
  const out = document.createElement('canvas'); out.width = box.w; out.height = box.h;
  out.getContext('2d').drawImage(img, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  return { image: out, width: box.w, height: box.h, trimmed: true };
}
/** The adjusted photo as a JPEG file (max 1600 px), ready to keep or upload. */
export async function smartPhotoFile(file) {
  const r = await smartPhoto(file);
  const blob = await resizeImage(r.image, 1600, 0.85);
  const name = (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
  return Object.assign(new File([blob], name, { type: 'image/jpeg' }), { smart: r });
}

/** Uploads one picked file (photo → compressed + thumbnail; PDF as is). */
export async function uploadFile({ file, ownerType, ownerId, kind }) {
  const fd = new FormData();
  fd.append('ownerType', ownerType); fd.append('ownerId', String(ownerId)); fd.append('kind', kind);
  if (/^image\//.test(file.type) && !/gif/.test(file.type)) {
    // product photos: checked and adjusted first (369numis AI Smart Listing)
    const img = ownerType === 'item' && kind === 'photo' && !file.smart ? (await smartPhoto(file)).image : await loadImage(file);
    const big = await resizeImage(img, 1600, 0.82);
    const small = await resizeImage(img, 360, 0.75);
    const base = (file.name || 'photo').replace(/\.[^.]+$/, '');
    fd.append('file', big, base + '.jpg');
    fd.append('thumb', small, base + '_thumb.jpg');
  } else {
    if (file.size > 15 * 1024 * 1024) throw new Error('The file is larger than 15 MB.');
    fd.append('file', file, file.name);
  }
  return post('/files', fd);
}

/** Photos and documents of an item / bill / party with add, view, download, share, delete. */
export function FileGallery({ files, ownerType, ownerId, kind = 'photo', onChange, canEdit = true, label }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState(null);
  const [pick, setPick] = useState(false);
  const camRef = useRef(); const galRef = useRef(); const docRef = useRef();
  async function onFiles(list) {
    setPick(false);
    if (!list || !list.length) return;
    const arr = Array.from(list).slice(0, 10);
    if (list.length > 10) toast('Only the first 10 files are uploaded at once.', 'err');
    setBusy(arr.length > 1 ? `0/${arr.length}` : true);
    try {
      for (const [i, f] of arr.entries()) {
        await uploadFile({ file: f, ownerType, ownerId, kind: /pdf/.test(f.type) ? (kind === 'photo' ? 'doc' : kind) : kind });
        if (arr.length > 1) setBusy(`${i + 1}/${arr.length}`);
      }
      toast(arr.length > 1 ? `${arr.length} files uploaded` : 'Uploaded', 'ok');
      onChange && onChange();
    } catch (e) { toast(e, 'err'); }
    finally { setBusy(false); }
  }
  async function open(f) {
    if (f.mime === 'application/pdf') {
      try { const { blob } = await getBlob(`/files/${f.id}`); await viewPdf(blob, f.name); } catch (e) { toast(e, 'err'); }
    } else setView(f);
  }
  async function remove(f) {
    if (!await confirm({ title: 'Delete file?', message: f.name, ok: 'Delete', danger: true })) return;
    try { await apiDel(`/files/${f.id}`); setView(null); onChange && onChange(); } catch (e) { toast(e, 'err'); }
  }
  async function download(f) { try { const { blob } = await getBlob(`/files/${f.id}`); await saveFile(blob, f.name); } catch (e) { toast(e, 'err'); } }
  async function shareIt(f) { try { const { blob } = await getBlob(`/files/${f.id}`); await share({ blob, name: f.name, text: f.caption || f.name }); } catch (e) { toast(e, 'err'); } }
  return (
    <div>
      {label && <div className="label mb">{label}</div>}
      <div className="gallery">
        {files.map((f) => (
          <button key={f.id} className="g" onClick={() => open(f)} aria-label={f.name}>
            {f.mime.startsWith('image/') ? <img src={fileUrl(f.id, true)} alt={f.caption || f.name} loading="lazy" /> : <div className="pdf"><FileText size={28} />{f.name}</div>}
          </button>
        ))}
        {canEdit && (
          <button className="g add" onClick={() => setPick(true)} disabled={busy}>{busy ? <><span className="spin" />{typeof busy === 'string' ? busy : ''}</> : <><Plus size={22} />Add</>}</button>
        )}
      </div>
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
      <input ref={galRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
      <input ref={docRef} type="file" accept="application/pdf,image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
      {pick && (
        <Sheet title="Add file" onClose={() => setPick(false)}>
          <div className="grid three">
            <button className="qa" onClick={() => camRef.current.click()}><div className="icon-circle c-blue"><Camera size={22} /></div>Camera</button>
            <button className="qa" onClick={() => galRef.current.click()}><div className="icon-circle c-green"><ImageIcon size={22} /></div>Gallery<span className="small t-muted">many at once</span></button>
            <button className="qa" onClick={() => docRef.current.click()}><div className="icon-circle c-red"><FileText size={22} /></div>PDF / file</button>
          </div>
        </Sheet>
      )}
      {view && (
        <div className="viewer" role="dialog" aria-label={view.name}>
          <div className="vbar">
            <button className="btn small secondary" onClick={() => shareIt(view)}><Share2 size={16} />Share</button>
            <button className="btn small secondary" onClick={() => download(view)}><Download size={16} />Save</button>
            {canEdit && <button className="btn small danger" onClick={() => remove(view)}><Trash2 size={16} /></button>}
            <button className="btn small secondary" onClick={() => setView(null)} aria-label="Close"><X size={16} /></button>
          </div>
          <img src={fileUrl(view.id)} alt={view.name} />
        </div>
      )}
    </div>
  );
}

/** PDF ready sheet: View / Download / WhatsApp / Share. */
export function PdfSheet({ title = 'PDF', loader, text = '', phone = '', onClose }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { let ok = true; loader().then((f) => ok && setFile(f)).catch((e) => ok && setError(e)); return () => { ok = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (fn) => { try { await fn(); } catch (e) { toast(e, 'err'); } };
  return (
    <Sheet title={title} onClose={onClose}>
      {!file && !error && <Spinner />}
      {error && <div className="danger-box">{error.message}</div>}
      {file && (
        <>
          <div className="flex gap mb"><div className="icon-circle c-red"><FileText size={22} /></div><div className="grow small bold" style={{ wordBreak: 'break-all' }}>{file.name}</div></div>
          <div className="grid two">
            <button className="btn wa" onClick={() => act(async () => { const r = await share({ blob: file.blob, name: file.name, text, target: 'whatsapp', phone }); if (r === 'whatsapp-link') toast('PDF downloaded — attach it in WhatsApp'); })}><MessageCircle size={18} />WhatsApp</button>
            <button className="btn secondary" onClick={() => act(() => share({ blob: file.blob, name: file.name, text }))}><Share2 size={18} />Share…</button>
            <button className="btn secondary" onClick={() => act(() => viewPdf(file.blob, file.name))}><Eye size={18} />View</button>
            <button className="btn secondary" onClick={() => act(async () => { await saveFile(file.blob, file.name); if (!isApp()) toast('Downloaded', 'ok'); })}><Download size={18} />Download</button>
          </div>
        </>
      )}
    </Sheet>
  );
}

/** Searchable item picker. */
export function ItemPicker({ items, onPick, onClose, allowNew, type }) {
  const [q, setQ] = useState('');
  const list = items.filter((i) => !q || (i.name + ' ' + i.code).toLowerCase().includes(q.toLowerCase())).slice(0, 200);
  return (
    <Sheet title="Choose item" onClose={onClose}>
      <SearchBox value={q} onChange={setQ} placeholder="Search items" autoFocus />
      <div className="picker-list mt">
        {allowNew && q.trim() && !items.some((i) => i.name.toLowerCase() === q.trim().toLowerCase()) && (
          <button className="row" onClick={() => onPick({ newName: q.trim() })}><div className="icon-circle c-green"><Plus size={20} /></div><div className="grow"><div className="title">Add “{q.trim()}”</div><div className="sub">New item, created with this purchase</div></div></button>
        )}
        {list.map((i) => (
          <button key={i.id} className="row" onClick={() => onPick(i)}>
            <div className="thumb" style={{ width: 42, height: 42 }}>{i.thumb_id ? <img src={fileUrl(i.thumb_id, true)} alt="" /> : <Package size={20} />}</div>
            <div className="grow"><div className="title">{i.name}</div><div className="sub">{i.code} · Stock {qty(i.stock)} {i.unit}</div></div>
            <div className="end small bold">{money(type === 'purchase' ? i.cost_price : i.sale_price)}</div>
          </button>
        ))}
        {!list.length && !allowNew && <div className="empty small">No items found</div>}
      </div>
    </Sheet>
  );
}

/** Searchable customer/vendor picker with quick add. */
export function PartyPicker({ parties, onPick, onClose, type }) {
  const [q, setQ] = useState('');
  const list = parties.filter((p) => !q || (p.name + ' ' + p.phone).toLowerCase().includes(q.toLowerCase())).slice(0, 200);
  return (
    <Sheet title={type === 'vendor' ? 'Choose vendor' : 'Choose customer'} onClose={onClose}>
      <SearchBox value={q} onChange={setQ} placeholder="Search or type a new name" autoFocus />
      <div className="picker-list mt">
        {q.trim() && !parties.some((p) => p.name.toLowerCase() === q.trim().toLowerCase()) && (
          <button className="row" onClick={() => onPick({ newName: q.trim() })}><div className="icon-circle c-green"><Plus size={20} /></div><div className="grow"><div className="title">Add “{q.trim()}”</div></div></button>
        )}
        <button className="row" onClick={() => onPick(null)}><div className="icon-circle c-teal"><Wallet size={20} /></div><div className="grow"><div className="title">{type === 'vendor' ? 'Cash purchase' : 'Cash sale'}</div><div className="sub">No customer / vendor</div></div></button>
        {list.map((p) => (
          <button key={p.id} className="row" onClick={() => onPick(p)}>
            <Avatar name={p.name} size={40} />
            <div className="grow"><div className="title">{p.name}</div><div className="sub">{p.phone || p.type}</div></div>
            {Math.abs(p.balance) > 0.004 && <div className={'end small bold ' + (p.balance > 0 ? 't-green' : 't-red')}>{money(Math.abs(p.balance))}</div>}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** Bottom of the computer menu: who is signed in, and Sign out. */
function SideUser() {
  const { me, logout } = useApp();
  const confirm = useConfirm();
  const u = me?.user;
  if (!u) return null;
  return (
    <div className="side-user">
      <NavLink to="/settings/profile" className="side-user-me" title="Profile"><UserAvatar user={u} size={34} /><span><b>{u.name || 'My profile'}</b><small>{u.email}</small></span></NavLink>
      <button type="button" className="side-signout" onClick={async () => { if (await confirm({ title: 'Sign out?', message: 'You can sign in again with your email code, PIN or fingerprint.', ok: 'Sign out' })) logout(); }}><LogOut size={18} />Sign out</button>
    </div>
  );
}

export function SignOutRow() {
  const { logout } = useApp();
  const confirm = useConfirm();
  return (
    <button className="row" onClick={async () => { if (await confirm({ title: 'Sign out?', message: 'You can sign in again with your email code, PIN or fingerprint.', ok: 'Sign out' })) logout(); }}>
      <div className="icon-circle c-red"><LogOut size={20} /></div><div className="grow"><div className="title t-red">Sign out</div></div>
    </button>
  );
}

export { Btn };
