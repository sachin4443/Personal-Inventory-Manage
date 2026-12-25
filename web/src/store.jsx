import { allowed, pageArea, seesPage } from './lib/roles';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get, post, setBusiness, setUnauthorizedHandler } from './api';
import { setCurrency } from './format';
import { setStatusBar } from './native';
import { resetCategories } from './catalog';

let lastBiz;

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return [31, 79, 216];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex, f) {
  const [r, g, b] = hexToRgb(hex);
  const c = (x) => Math.max(0, Math.min(255, Math.round(x * f)));
  return '#' + [c(r), c(g), c(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/* brand themes (brand.css): their own primary colour in dark mode, and the colour of the phone's status bar */
const BRANDS = {
  'numis-glass': { brand: 'glass', looks: true, dark: { primary: '#E2C47E' } },
  // 369Numis Luxury Editorial: chosen as the home page style; runs on the Glass engine with its own tokens (editorial.css)
  'numis-editorial': { brand: 'glass', ed: 'editorial', looks: true, radius: 6, dark: { primary: '#D4AF62' } },
  'numis-luxe': { brand: 'luxe', bar: '#142B4A', dark: { primary: '#D9BE7E', bar: '#0B1B30' } },
  'numis-heritage': { brand: 'heritage', bar: '#102B49', dark: { primary: '#D8BD7B', bar: '#192635' } },
  'numis-signature': { brand: 'signature', bar: '#10243A', dark: { primary: '#D8C18A', bar: '#0B1726' } },
  'numis-royalblack': { brand: 'royalblack', bar: '#080808', darkOnly: true, dark: { primary: '#D4AF62', bar: '#080808' } },
  'numis-noir': { brand: 'noir', bar: '#080808', dark: { primary: '#E2C47E', bar: '#080808' } },
  'pro-blue': { brand: 'problue', bar: '#FFFFFF', dark: { primary: '#70B5F9', bar: '#1B1F23' } },
  'numis-pearl': { bar: '#FFFEFC' }, 'numis-royal': { bar: '#FFFFFF' }
};

/** 369Numis Glass: the visitor picks one of three looks (light Pearl White, dark Royal Green and Luxury Black). */
export const LOOKS = {
  pearl: { name: 'Pearl White', mode: 'light', bar: '#F6F3EA' },
  green: { name: 'Royal Green', mode: 'dark', bar: '#0A3326' },
  black: { name: 'Luxury Black', mode: 'dark', bar: '#070707' }
};
export const hasLooks = (theme) => !!(BRANDS[theme?.preset] || {}).looks;
/* the same three looks, named for the Luxury Editorial theme */
const ED_LOOKS = { pearl: { name: 'Pearl Heritage', bar: '#F8F6F0' }, green: { name: 'Emerald Royal', bar: '#0B3A2C' }, black: { name: 'Royal Obsidian', bar: '#0B0B0C' } };
export const lookName = (theme, k) => ((BRANDS[theme?.preset] || {}).ed ? ED_LOOKS[k].name : LOOKS[k].name);
/** The theme the site shows: the admin's theme, or Luxury Editorial when it is the home page style (Admin → Website home
    page). The admin's saved theme is never changed, so choosing another home page style brings it back as it was.
    "?skin=editorial" previews it in this tab without saving. */
export function withEditorial(s) {
  if (!s || !s.theme) return s;
  let skin = s.site && s.site.homeSkin;
  try { const q = new URLSearchParams(window.location.search).get('skin'); if (q) { sessionStorage.setItem('sh_skin_preview', q); skin = q; } else if (sessionStorage.getItem('sh_skin_preview')) skin = sessionStorage.getItem('sh_skin_preview'); } catch (e) { /* ignore */ }
  if (skin !== 'editorial') return s.theme.preset === 'numis-editorial' && s.theme.basePreset ? { ...s, theme: { ...s.theme, preset: s.theme.basePreset } } : s;
  if (s.theme.preset === 'numis-editorial') return s;
  return { ...s, theme: { ...s.theme, basePreset: s.theme.preset, preset: 'numis-editorial' }, site: { ...(s.site || {}), homeSkin: 'editorial' } };
}
/** The look to show: the one asked for, else this device's last pick, else the admin's first-visit look. */
export function currentLook(theme, asked) {
  if (LOOKS[asked]) return asked;
  try { const l = localStorage.getItem('sh_look'); if (LOOKS[l]) return l; } catch (e) { /* ignore */ }
  return LOOKS[theme?.defaultLook] ? theme.defaultLook : 'pearl';
}

/** A brand that is always dark (Royal Black & Gold): no light mode, the ☀/🌙 switch is hidden. */
export const isDarkOnly = (theme) => !!(BRANDS[theme?.preset] || {}).darkOnly;

export function applyTheme(theme, mode) {
  const root = document.documentElement;
  if (isDarkOnly(theme)) mode = 'dark';
  let look = null;
  if (hasLooks(theme)) { look = currentLook(theme, mode); mode = LOOKS[look].mode; }
  const m0 = mode === 'system' || !mode ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : mode;
  const B = BRANDS[theme?.preset] || {};
  const primary = (m0 === 'dark' && B.dark?.primary) || theme?.primary || '#1F4FD8';
  root.style.setProperty('--primary', primary);
  root.style.setProperty('--primary-rgb', hexToRgb(primary).join(', '));
  root.style.setProperty('--primary-dark', shade(primary, 0.78));
  root.style.setProperty('--accent', theme?.accent || '#F59E0B');
  root.style.setProperty('--radius', (B.radius ?? theme?.radius ?? 14) + 'px');
  const m = mode === 'system' || !mode ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : mode;
  root.setAttribute('data-theme', m);
  root.setAttribute('data-glass', theme && theme.glass && !look ? '1' : '0'); // the Glass looks bring their own glass (glass.css)
  root.setAttribute('data-preset', (theme && theme.preset) || 'custom'); // a brand preset can set more tokens (styles.css)
  if (B.brand) root.setAttribute('data-brand', B.brand); else root.removeAttribute('data-brand');
  if (look) root.setAttribute('data-look', look); else root.removeAttribute('data-look');
  if (B.ed) root.setAttribute('data-ed', B.ed); else root.removeAttribute('data-ed');
  try { localStorage.setItem('sh_mode_last', m0); localStorage.setItem('sh_brand_last', B.brand || ''); if (look) localStorage.setItem('sh_look_last', look); } catch (e) { /* ignore */ }
  root.style.setProperty('--accent-rgb', hexToRgb(theme?.accent || '#F59E0B').join(', '));
  const meta = document.querySelector('meta[name="theme-color"]');
  const bar = look ? (B.ed ? ED_LOOKS[look].bar : LOOKS[look].bar) : m === 'dark' ? (B.dark?.bar || primary) : (B.bar || primary);
  if (meta) meta.setAttribute('content', bar);
  setStatusBar(bar);
}

/** Keeps a small copy of the profile photo on this device, for the quick PIN screen (signed out, the photo URL needs a sign-in). */
async function cacheAvatar(url) {
  try {
    if (!url) { localStorage.removeItem('sh_last_avatar'); localStorage.removeItem('sh_last_avatar_url'); return; }
    if (localStorage.getItem('sh_last_avatar_url') === url) return;
    const blob = await (await fetch(url, { credentials: 'same-origin' })).blob();
    const data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
    if (String(data).length < 200000) { localStorage.setItem('sh_last_avatar', data); localStorage.setItem('sh_last_avatar_url', url); }
  } catch (e) { /* not important */ }
}

export function AppProvider({ children }) {
  const [settings, setSettings] = useState(null);
  const [me, setMe] = useState(null); // { user, businesses, business, role, devices }
  // an admin / seller signed in with an email code who still has to pass the second step (passkey, fingerprint, PIN)
  const [mfaMe, setMfaMe] = useState(null);
  const [ready, setReady] = useState(false);
  const [unread, setUnread] = useState(0);

  const loadSettings = useCallback(async () => {
    const s = withEditorial(await get('/settings/public'));
    setSettings(s);
    return s;
  }, []);

  const acceptMe = useCallback((m) => {
    if (m && m.user && m.mfa && m.mfa.pending) { setMe(null); setBusiness(null); setMfaMe(m); return; }
    setMfaMe(null);
    if (m && m.user) {
      const bid = m.business ? m.business.id : null;
      setBusiness(bid);
      try { localStorage.setItem('sh_role', bid ? 'biz' : 'shopper'); } catch (e) { /* ignore */ }
      if (bid !== lastBiz) { lastBiz = bid; resetCategories(); } // categories belong to one business
      setMe(m);
      try {
        localStorage.setItem('sh_last_email', m.user.email); localStorage.setItem('sh_last_name', m.user.name || '');
        localStorage.setItem('sh_last_pin', m.user.has_pin ? '1' : '');
        localStorage.setItem('sh_last_passkey', (m.devices || []).some((d) => d.kind === 'webauthn') ? '1' : '');
      } catch (e) { /* ignore */ }
      cacheAvatar(m.user.avatar_url);
    } else { setBusiness(null); lastBiz = null; resetCategories(); setMe(null); }
  }, []);

  const refreshMe = useCallback(async () => { const m = await get('/auth/me'); acceptMe(m); return m; }, [acceptMe]);

  useEffect(() => {
    setUnauthorizedHandler(() => { setMe(null); setBusiness(null); setMfaMe(null); });
    // the server puts the public settings into the page: use them at once and ask who is signed in straight away
    // (before: settings, then /auth/me – two round trips one after the other)
    let inline = null;
    try { const el = document.getElementById('sh-settings'); if (el) inline = withEditorial(JSON.parse(el.textContent)); } catch (e) { /* old page */ }
    if (inline) setSettings(inline);
    const s = inline ? Promise.resolve(inline) : loadSettings().catch(() => null); // offline: show login
    const m = refreshMe().catch(() => null); // signed out
    Promise.all([s, m]).then(() => setReady(true));
    // the page may come from the offline copy: refresh the settings quietly
    if (inline && navigator.onLine !== false) setTimeout(() => { loadSettings().catch(() => {}); }, 4000);
  }, [loadSettings, refreshMe]);

  // theme follows admin theme + user's light/dark choice
  useEffect(() => {
    if (!settings) return;
    const local = (() => { try { return localStorage.getItem('sh_mode'); } catch (e) { return null; } })();
    // a look saved on the account (Glass theme) means light or dark for the other themes
    const um = !hasLooks(settings.theme) && LOOKS[me?.user?.theme_mode] ? LOOKS[me.user.theme_mode].mode : me?.user?.theme_mode;
    const mode = hasLooks(settings.theme) ? (LOOKS[um] ? um : null) : um && um !== 'system' ? um : (local || settings.theme.defaultMode || 'light');
    applyTheme(settings.theme, mode);
    document.title = settings.branding.appName;
  }, [settings, me]);

  useEffect(() => { if (me?.business) loadBusinessCurrency(); }, [me?.business?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function loadBusinessCurrency() { try { const b = await get('/business'); setCurrency(b.currency); setBiz(b); } catch (e) { /* ignore */ } }
  const [biz, setBiz] = useState(null);

  // notifications badge: poll every 60 s while signed in
  useEffect(() => {
    if (!me?.user) return undefined;
    let stop = false;
    const tick = async () => { try { const n = await get('/notifications'); if (!stop) setUnread(n.unread); } catch (e) { /* ignore */ } };
    tick();
    const t = setInterval(tick, 60000);
    return () => { stop = true; clearInterval(t); };
  }, [me?.user?.id]);

  const logout = useCallback(async () => { try { sessionStorage.setItem('sh_signed_out', '1'); } catch (e) { /* ignore */ } try { await post('/auth/logout'); } catch (e) { /* ignore */ } acceptMe(null); }, [acceptMe]);
  const switchBusiness = useCallback(async (id) => { const m = await post('/auth/switch-business', { businessId: id }); acceptMe(m); return m; }, [acceptMe]);

  const value = useMemo(() => ({
    settings, setSettings, loadSettings, me, mfaMe, acceptMe, refreshMe, ready, logout, switchBusiness, unread, setUnread, biz, setBiz, reloadBiz: loadBusinessCurrency,
    // area: the API area the button acts on; by default the one behind the screen that is open (lib/roles.js)
    can: (min, area) => !!me?.role && allowed(me.role, min, area || pageArea(window.location.pathname) || 'business'),
    sees: (path) => !!me?.role && seesPage(me.role, path)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [settings, me, mfaMe, ready, unread, biz]);
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
