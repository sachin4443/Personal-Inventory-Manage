import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Link, useNavigate, useLocation } from 'react-router-dom';
import { GROUPS, visibleNav, navFor, groupOf } from './lib/nav';
import { CommandPalette, openPalette } from './CommandPalette';
import {
  ArrowLeft, Bell, Home, Package, ReceiptText, BookUser, MoreHorizontal, BarChart3, AlarmClock, Settings, Shield, Users, Database, Tags, Link2,
  Plus, Camera, Image as ImageIcon, FileText, Trash2, Download, Share2, Eye, Search, X, Wallet, History, Crown, LogOut, MessageCircle, Bot, Sun, Moon, UserRound, Store, Percent, Sparkles, Star,
  TrendingUp
} from 'lucide-react';
import { useApp, applyTheme, isDarkOnly, hasLooks, currentLook, LOOKS, lookName } from './store';
import { fileUrl, get, getBlob, post, put, del as apiDel, postForm } from './api';
import { Sheet, useToast, useConfirm, Btn, Spinner } from './ui';
import BrandWordmark from './lib/BrandWordmark';
import { initials, money, qty, dateTime } from './format';
import { isApp, saveFile, share, viewPdf } from './native';

/* ---------------- app frame ---------------- */
const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/items', label: 'Items', icon: Package },
  { to: '/bills', label: 'Bills', icon: ReceiptText },
  { to: '/khata', label: 'Khata', icon: BookUser },
  { to: '/more', label: 'More', icon: MoreHorizontal }
];

/* A slim reminder at the top of the back office for partners: plan ending (7 days or less), in grace, ended, or 80%+ of the
   product limit used. Checked once per visit; "later" hides it for the day. Not shown to the platform's own business. */
let planNudgeCache = null;
function PlanNudge() {
  const { me } = useApp();
  const loc = useLocation();
  const [x, setX] = useState(planNudgeCache);
  const day = new Date().toISOString().slice(0, 10);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('sh_plan_nudge') === day; } catch (e) { return false; } });
  const role = me?.role;
  useEffect(() => {
    if (!me?.business || me.user?.is_admin || !['owner', 'manager'].includes(role) || planNudgeCache) return;
    get('/plan').then((r) => { planNudgeCache = r; setX(r); }).catch(() => {});
  }, [me?.business?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!x || x.unlimited || hidden || loc.pathname === '/settings/plan') return null;
  const s = x.subscription;
  const pct = x.limit ? x.used / x.limit : 0;
  let msg = null; let tone = 'gold';
  if (s && s.expired) { msg = 'Your plan has ended. Your shop has the free limit now – renew to get everything back.'; tone = 'red'; }
  else if (s && s.in_grace) { msg = `Your plan ended. Grace days until ${new Date(s.grace_ends_on + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – renew to avoid limits.`; tone = 'orange'; }
  else if (s && s.days_left != null && s.days_left <= 7) msg = s.days_left === 0 ? 'Your plan ends today.' : `Your plan ends on ${new Date(s.ends_on + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} (${s.days_left + 1} days left).`;
  else if (x.limit && pct >= 0.8) msg = `You have used ${x.used} of ${x.limit} products on your plan.`;
  if (!msg) return null;
  return (
    <div className={'plan-nudge ' + tone} role="status">
      <span className="grow">{msg}{x.renewOffer && s && (s.in_grace || s.expired || s.days_left <= 7) ? ` ${x.renewOffer}` : ''}</span>
      <Link to="/settings/plan" className="btn small">{x.limit && pct >= 0.8 && !(s && (s.in_grace || s.expired || s.days_left <= 7)) ? 'Upgrade' : 'Renew'}</Link>
      <button type="button" className="icon-btn" aria-label="Hide until tomorrow" onClick={() => { setHidden(true); try { localStorage.setItem('sh_plan_nudge', day); } catch (e) { /* */ } }}><X size={16} /></button>
    </div>
  );
}

export function Layout({ children }) {
  const { settings, me, can, sees } = useApp();
  const v = settings?.branding?.logoVersion || 0;
  const nav = NAV.filter((n) => sees(n.to));
  const items = visibleNav({ me, can, sees, isApp: isApp() }).filter((n) => !n.sub && !n.action);
  const [closed, setClosed] = useState(() => { try { return JSON.parse(localStorage.getItem('sh_nav_closed') || '[]'); } catch (e) { return []; } });
  const flip = (g) => { const x = closed.includes(g) ? closed.filter((y) => y !== g) : [...closed, g]; setClosed(x); try { localStorage.setItem('sh_nav_closed', JSON.stringify(x)); } catch (e) { /* */ } };
  return (
    <div className="shell with-nav">
      <aside className="sidebar">
        <div className="brand"><img src={`/brand/icon-192.png?v=${v}`} alt="" /><b><BrandWordmark name={settings?.branding?.appName} /><small>{me?.business?.name}</small></b></div>
        <button type="button" className="side-search" onClick={openPalette} aria-keyshortcuts="Control+K Meta+K"><Search size={16} /><span className="grow">Search…</span><kbd>Ctrl K</kbd></button>
        <div className="side-scroll">
          {GROUPS.map((g) => {
            const list = items.filter((n) => n.group === g.id);
            if (!list.length) return null;
            const isClosed = closed.includes(g.id);
            return (
              <div key={g.id} className="side-group">
                <button type="button" className="side-label side-toggle" aria-expanded={!isClosed} onClick={() => flip(g.id)}>{g.label}<span className={'chev' + (isClosed ? '' : ' open')} aria-hidden="true">›</span></button>
                {!isClosed && list.map((n) => (n.external
                  ? <a key={n.to} href={n.to}><n.icon size={19} />{n.label}</a>
                  : <NavLink key={n.to} to={n.to} end={n.end || n.to === '/admin/market'}><n.icon size={19} />{n.label}{n.to === '/agent' && <span className="nav-new">AI</span>}</NavLink>))}
              </div>
            );
          })}
        </div>
        <SideUser />
      </aside>
      <div className="main"><PlanNudge />{children}</div>
      <nav className="bottomnav">
        {nav.map((n) => <NavLink key={n.to} to={n.to} end={n.end}><n.icon size={22} />{n.label}</NavLink>)}
      </nav>
      <CommandPalette />
    </div>
  );
}

/** "Catalog › Products" above the page title (larger screens), from the same list as the menu. */
function Crumbs({ title }) {
  const loc = useLocation();
  const n = navFor(loc.pathname, loc.search);
  if (!n) return null;
  const g = groupOf(n.group);
  const leaf = n.to.split('?')[0] === loc.pathname && !loc.search ? null : title;
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <ol>
        <li>{g?.label}</li>
        <li>{leaf && leaf !== n.label ? <NavLink to={n.to}>{n.label}</NavLink> : <span aria-current="page">{n.label}</span>}</li>
        {leaf && leaf !== n.label && <li><span aria-current="page">{leaf}</span></li>}
      </ol>
    </nav>
  );
}

/** Blue top bar. back=true shows ←; right = extra buttons. */
/* Admin top bar. Every page but the dashboard has Back (the previous screen, or the dashboard when there is none),
   and every page has Home: the website's home page as customers see it (/store). */
export function TopBar({ title, back, right, home }) {
  const nav = useNavigate();
  const loc = useLocation();
  const { unread, me } = useApp();
  const goBack = () => (loc.key && loc.key !== 'default' ? nav(-1) : nav(typeof back === 'string' ? back : '/'));
  return (
    <header className="topbar">
      {!home ? (
        <button className="tb-btn tb-back" aria-label="Back" title="Back" onClick={goBack}><ArrowLeft size={22} /></button>
      ) : (
        <button className="tb-btn" aria-label="Profile" onClick={() => nav('/settings/profile')}><UserAvatar user={me?.user} size={34} className="tb-avatar" /></button>
      )}
      <div className="tb-title"><Crumbs title={title} /><h1>{title}</h1></div>
      {right}
      <button className="tb-btn tb-home" aria-label="Home: open the website" title="Home – open the website" onClick={() => nav('/store')}><Home size={21} /><span className="tb-home-t">Home</span></button>
      <button className="tb-btn tb-search" aria-label="Search (Ctrl+K)" title="Search (Ctrl+K)" onClick={openPalette}><Search size={21} /></button>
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
/** "Mohan Lal" → "ML", "asha" → "A" (from the name, else the email); '' when there is neither. */
export function initialsOf(user) {
  const n = String(user?.name || '').trim() || String(user?.email || '').split('@')[0];
  const parts = n.split(/[\s._-]+/).filter(Boolean);
  return parts.length ? (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() : '';
}

export function UserAvatar({ user, size = 42, className = '' }) {
  const [broken, setBroken] = useState(false);
  const src = user?.avatar_url || user?.avatarData;
  useEffect(() => setBroken(false), [src]);
  return (
    <span className={'user-avatar ' + className} style={{ width: size, height: size }}>
      {src && !broken ? <img src={src} alt="" onError={() => setBroken(true)} />
        : initialsOf(user) ? <b className="user-initials" style={{ fontSize: Math.round(size * 0.4) }} aria-hidden="true">{initialsOf(user)}</b>
          : <UserRound size={Math.round(size * 0.58)} strokeWidth={2} />}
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
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type || '') && !/\.(jpe?g|png|webp|heic)$/i.test(file.name || '')) { toast('Choose a photo (JPG, PNG or WebP).', 'err'); return; }
    if (file.size > 15 * 1024 * 1024) { toast('This photo is bigger than 15 MB. Choose a smaller one.', 'err'); return; }
    setBusy(true);
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('This file is not a photo.')); i.src = url; });
      if (img.naturalWidth < 64 || img.naturalHeight < 64) { URL.revokeObjectURL(url); throw new Error('This photo is too small (at least 64 × 64 pixels).'); }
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

/** 369Numis Glass: three small circles – Pearl White, Royal Green, Luxury Black. Saved on this device and for the account. */
export function LookPicker({ className = '' }) {
  const { me, settings, acceptMe } = useApp();
  const [look, setLook] = useState(() => currentLook(settings?.theme, me?.user?.theme_mode));
  useEffect(() => { setLook(document.documentElement.getAttribute('data-look') || currentLook(settings?.theme, me?.user?.theme_mode)); }, [me?.user?.theme_mode, settings]);
  if (!hasLooks(settings?.theme)) return null;
  const pick = async (l) => {
    if (l === look) return;
    try { localStorage.setItem('sh_look', l); } catch (e) { /* ignore */ }
    applyTheme(settings.theme, l);
    setLook(l);
    if (me?.user) { try { acceptMe(await post('/auth/me', { themeMode: l })); } catch (e) { /* stays on this device */ } }
  };
  return (
    <div className={'look-pick ' + className} role="radiogroup" aria-label="Colour theme">
      {Object.entries(LOOKS).map(([k, l]) => (
        <button key={k} type="button" role="radio" aria-checked={look === k} aria-label={lookName(settings.theme, k)} title={lookName(settings.theme, k)} className={'look-dot lk-' + k + (look === k ? ' on' : '')} onClick={() => pick(k)} />
      ))}
    </div>
  );
}

/** ☀ / 🌙 switch: light or dark, saved for the account (and on this device). With the Glass theme: the three looks. */
export function ThemeToggle({ className = 'icon-btn', size = 19 }) {
  const { me, settings, acceptMe } = useApp();
  const dark = () => document.documentElement.getAttribute('data-theme') === 'dark';
  const [isDark, setDark] = useState(dark());
  useEffect(() => { setDark(dark()); }, [me?.user?.theme_mode, settings]);
  const flip = async () => {
    const m = dark() ? 'light' : 'dark'; // the page as it is now (the state can lag behind the account's saved mode)
    try { localStorage.setItem('sh_mode', m); } catch (e) { /* ignore */ }
    applyTheme(settings?.theme, m);
    setDark(m === 'dark');
    if (me?.user) { try { acceptMe(await post('/auth/me', { themeMode: m })); } catch (e) { /* stays on this device */ } }
  };
  if (isDarkOnly(settings?.theme)) return null; // this theme is always dark
  if (hasLooks(settings?.theme)) return <LookPicker className="in-bar" />;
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

/* ---------------- 369numis AI Smart Photo: check + edit; the original is kept untouched ---------------- */
export { PHOTO_MIN } from './smartphoto';

/**
 * Uploads a smart photo: the edited display photo, its thumbnail and the untouched original, in one request.
 * Retries by itself when the connection drops; the upload key makes sure a retry never makes a second copy.
 * onProgress({ pct, attempt }) is called while it uploads.
 */
export async function uploadSmart({ ownerType = 'item', ownerId, shot, onProgress }) {
  const fd = new FormData();
  fd.append('ownerType', ownerType); fd.append('ownerId', String(ownerId)); fd.append('kind', 'photo');
  fd.append('uploadKey', shot.key);
  fd.append('meta', JSON.stringify(shot.meta || {}));
  fd.append('file', shot.display, shot.display.name);
  fd.append('thumb', shot.thumb, shot.display.name.replace(/\.jpg$/, '_thumb.jpg'));
  if (shot.original) { fd.append('original', shot.original, shot.original.name || 'original.jpg'); fd.append('originalName', shot.original.name || 'original.jpg'); }
  const waits = [0, 1500, 3000, 6000, 10000];
  let last;
  for (let attempt = 0; attempt < waits.length; attempt++) {
    if (waits[attempt]) { onProgress && onProgress({ pct: 0, attempt, waiting: true }); await new Promise((r) => setTimeout(r, waits[attempt])); }
    try {
      return await postForm('/files', fd, (pct) => onProgress && onProgress({ pct, attempt }));
    } catch (e) {
      last = e;
      if (e.code !== 'NETWORK') throw e; // a real error (e.g. 30 files already): retrying will not help
    }
  }
  throw last;
}

/** A product photo from the camera or the gallery: checked for size and saved exactly as the phone took it (full quality). */
export async function uploadItemPhoto({ file, ownerId }) {
  const { plainShot, releaseShot } = await import('./smartphoto'); // the camera code loads only when a photo is added
  const shot = await plainShot(file);
  try { return await uploadSmart({ ownerType: 'item', ownerId, shot }); } finally { releaseShot(shot); }
}

/** Uploads one picked file (item photo → smart photo; other photos → compressed + thumbnail; PDF as is). */
export async function uploadFile({ file, ownerType, ownerId, kind, onWarn }) {
  if (ownerType === 'item' && kind === 'photo' && /^image\//.test(file.type) && !/gif/.test(file.type)) return uploadItemPhoto({ file, ownerId, onWarn });
  const fd = new FormData();
  fd.append('ownerType', ownerType); fd.append('ownerId', String(ownerId)); fd.append('kind', kind);
  if (/^image\//.test(file.type) && !/gif/.test(file.type)) {
    const img = await loadImage(file);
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
  const [orig, setOrig] = useState(false);
  const hd = false;
  const smart = ownerType === 'item' && kind === 'photo'; // product photos: 369numis AI Smart Photo
  const camRef = useRef(); const galRef = useRef(); const docRef = useRef();
  async function onFiles(list) {
    setPick(false);
    if (!list || !list.length) return;
    const arr = Array.from(list).slice(0, 10);
    if (list.length > 10) toast('Only the first 10 files are uploaded at once.', 'err');
    setBusy(arr.length > 1 ? `0/${arr.length}` : true);
    try {
      for (const [i, f] of arr.entries()) {
        await uploadFile({ file: f, ownerType, ownerId, kind: /pdf/.test(f.type) ? (kind === 'photo' ? 'doc' : kind) : kind, onWarn: (m) => toast(m, 'err') });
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
    } else { setOrig(false); setView(f); }
  }
  async function makeMain(f) {
    try { await post(`/files/${f.id}/primary`, {}); toast('Now the main photo', 'ok'); setView(null); onChange && onChange(); } catch (e) { toast(e, 'err'); }
  }
  async function undoHd(f) {
    try { const o = await post(`/files/${f.id}/ai-hd/undo`, {}); toast('The photo from before AI HD is back', 'ok'); setView(null); onChange && onChange(); return o; } catch (e) { toast(e, 'err'); }
  }
  async function remove(f) {
    if (!await confirm({ title: 'Delete file?', message: f.name, ok: 'Delete', danger: true })) return;
    try { await apiDel(`/files/${f.id}`); setView(null); onChange && onChange(); } catch (e) { toast(e, 'err'); }
  }
  // Save / Share act on what is shown: the edited photo, or the original when "Original" is picked
  const shown = (f) => (orig && f.original_id ? { id: f.original_id, name: 'original-' + f.name } : f);
  async function download(f) { const x = shown(f); try { const { blob } = await getBlob(`/files/${x.id}`); await saveFile(blob, x.name); } catch (e) { toast(e, 'err'); } }
  async function shareIt(f) { const x = shown(f); try { const { blob } = await getBlob(`/files/${x.id}`); await share({ blob, name: x.name, text: f.caption || f.name }); } catch (e) { toast(e, 'err'); } }
  return (
    <div>
      {label && <div className="label mb">{label}</div>}
      <div className="gallery">
        {files.map((f) => (
          <button key={f.id} className="g" onClick={() => open(f)} aria-label={f.name}>
            {f.mime.startsWith('image/') ? <img src={fileUrl(f.id, true)} alt={f.caption || f.name} loading="lazy" /> : <div className="pdf"><FileText size={28} />{f.name}</div>}
            {f.original_id && <span className="g-ai" title="AI edited – original kept"><Sparkles size={11} /></span>}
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
            <button className="qa" onClick={() => camRef.current.click()}><div className="icon-circle c-blue"><Camera size={22} /></div>Camera{smart && <span className="small t-muted">full quality</span>}</button>
            <button className="qa" onClick={() => galRef.current.click()}><div className="icon-circle c-green"><ImageIcon size={22} /></div>Gallery<span className="small t-muted">many at once</span></button>
            <button className="qa" onClick={() => docRef.current.click()}><div className="icon-circle c-red"><FileText size={22} /></div>PDF / file</button>
          </div>
        </Sheet>
      )}
      {view && createPortal(
        <div className="viewer" role="dialog" aria-label={view.name}>
          <div className="vbar">
            {view.original_id && (
              <div className="v-toggle" role="tablist">
                <button type="button" role="tab" aria-selected={!orig} className={!orig ? 'on' : ''} onClick={() => setOrig(false)}><Sparkles size={13} />Edited</button>
                <button type="button" role="tab" aria-selected={orig} className={orig ? 'on' : ''} onClick={() => setOrig(true)}>Original</button>
              </div>
            )}
            {canEdit && smart && view.meta && view.meta.aiHd && <button className="btn small secondary" onClick={() => undoHd(view)}>Undo AI HD</button>}
            {canEdit && smart && files[0] && files[0].id !== view.id && <button className="btn small secondary" onClick={() => makeMain(view)}><Star size={16} />Main photo</button>}
            <button className="btn small secondary" onClick={() => shareIt(view)}><Share2 size={16} />Share</button>
            <button className="btn small secondary" onClick={() => download(view)}><Download size={16} />Save</button>
            {canEdit && <button className="btn small danger" onClick={() => remove(view)}><Trash2 size={16} /></button>}
            <button className="btn small secondary" onClick={() => setView(null)} aria-label="Close"><X size={16} /></button>
          </div>
          <img src={fileUrl(orig && view.original_id ? view.original_id : view.id)} alt={orig ? 'Original photo' : view.name} />
          {orig && <div className="v-note">Original photo, exactly as it was taken – the shop shows the edited one.</div>}
          {hd && <div className="v-note">AI is making an HD photo… (up to a minute). The original stays untouched.</div>}
          {!orig && !hd && view.meta && view.meta.aiHd && <div className="v-note">AI HD photo · {view.meta.aiHd}. Check that every detail is right; “Undo AI HD” puts the photo from before back.</div>}
        </div>,
        document.body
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
export function ItemPicker({ items, onPick, onClose, allowNew, type, orderId }) {
  const [q, setQ] = useState('');
  const list = items.filter((i) => !q || (i.name + ' ' + i.code).toLowerCase().includes(q.toLowerCase())).slice(0, 200);
  return (
    <Sheet title="Choose item" onClose={onClose}>
      <SearchBox value={q} onChange={setQ} placeholder="Search items" autoFocus />
      <div className="picker-list mt">
        {allowNew && q.trim() && !items.some((i) => i.name.toLowerCase() === q.trim().toLowerCase()) && (
          <button className="row" onClick={() => onPick({ newName: q.trim() })}><div className="icon-circle c-green"><Plus size={20} /></div><div className="grow"><div className="title">Add “{q.trim()}”</div><div className="sub">New item, created with this purchase</div></div></button>
        )}
        {list.map((i) => {
          // a one-off piece: sold once (no sale at 0), and only one copy (no purchase at 1)
          const one = i.quantity_item === false;
          const sold = one && (type === 'purchase' ? Number(i.stock) >= 1 : Number(i.stock) <= 0);
          // held for a shop order: only that order may bill it
          const held = type !== 'purchase' && !sold && i.hold && Number(i.hold.order_id) !== Number(orderId) ? i.hold : null;
          const blocked = sold || !!held;
          return (
            <button key={i.id} className={'row' + (blocked ? ' is-blocked' : '')} disabled={blocked} onClick={() => onPick(i)}>
              <div className="thumb" style={{ width: 42, height: 42 }}>{i.thumb_id ? <img src={fileUrl(i.thumb_id, true)} alt="" /> : <Package size={20} />}</div>
              <div className="grow"><div className="title">{i.name}</div>
                <div className="sub">{i.code} · {held ? `Held for order ${held.number} until ${dateTime(held.until)}` : blocked ? (type === 'purchase' ? 'One-off piece, already in stock' : 'Sold – a one-off piece is sold once') : one ? (Number(i.stock) > 0 ? 'Single piece' : 'Not in stock') : `Stock ${qty(i.stock)} ${i.unit}`}</div></div>
              {blocked ? <span className="pill">{held ? 'Held' : type === 'purchase' ? 'In stock' : 'Sold'}</span> : <div className="end small bold">{money(type === 'purchase' ? i.cost_price : i.sale_price)}</div>}
            </button>
          );
        })}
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
      <NavLink to="/app" className="side-getapp"><Download size={18} />Android app (APK)</NavLink>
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

/** A plain page top with a back button (info pages, Get the app, Learn, carts). */
export function PlainTop({ title, back = '/' }) {
  const nav = useNavigate();
  return (
    <header className="shop-top">
      <button className="icon-btn light" aria-label="Back" onClick={() => (window.history.length > 1 ? nav(-1) : nav(back))}><ArrowLeft size={20} /></button>
      <span className="shop-name">{title}</span>
    </header>
  );
}
