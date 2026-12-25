/* The website footer, kept short: a brand block (wordmark, tagline, one WhatsApp line, a small app badge), three
   tight link columns (Shop, Collectors, Company & help — account pages live in the profile menu), a one-line
   "offers by email" row, and ONE slim bottom bar: © year, policies, site map, how paying works, language, theme.
   On phones the columns fold (closed). Deep pages (a product) pass slim: only the bottom bar and a few links.
   Contact and social links come from Admin → Home tiles & deals → Footer & contact (empty fields are hidden). */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Mail, ShieldCheck, Smartphone, Receipt, Lock, BadgeCheck } from 'lucide-react';
import { t } from './i18n';
import { siteGroups, LEGAL, contactOf, prettyPhone } from './siteLinks';
import { openFeedback } from './Feedback';
import { LangSwitch } from './LangSwitch';
import BrandWordmark from './BrandWordmark';
import { LookPicker } from '../components';
import { useApp, hasLooks } from '../store';
import { post } from '../api';
import { useToast, Btn } from '../ui';

/* small brand marks (lucide has none); aria-hidden, the link carries the name */
const SVG = { viewBox: '0 0 24 24', width: 20, height: 20, 'aria-hidden': true, focusable: 'false', fill: 'currentColor' };
export const SOCIAL = {
  whatsapp: { name: 'WhatsApp', icon: <svg {...SVG}><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.3 0 .5l-.4.6-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.2.5.1.6-.1l.9-1c.2-.3.4-.2.7-.1l2 1c.3.1.5.2.5.3.1.2.1.7-.1 1.2Z" /></svg> },
  instagram: { name: 'Instagram', icon: <svg {...SVG}><path d="M12 7.3a4.7 4.7 0 1 0 0 9.4 4.7 4.7 0 0 0 0-9.4Zm0 7.7a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm6-7.9a1.1 1.1 0 1 1-2.2 0 1.1 1.1 0 0 1 2.2 0ZM21.9 8c0-1.6-.4-3-1.6-4.2C19.1 2.6 17.6 2.2 16 2.1c-1.6-.1-6.4-.1-8 0-1.6.1-3 .5-4.2 1.6C2.6 4.9 2.2 6.4 2.1 8c-.1 1.6-.1 6.4 0 8 .1 1.6.5 3 1.6 4.2 1.2 1.2 2.6 1.6 4.2 1.6 1.6.1 6.4.1 8 0 1.6-.1 3-.5 4.2-1.6 1.2-1.2 1.6-2.6 1.6-4.2.1-1.6.1-6.4 0-8Zm-2.1 9.7a3.3 3.3 0 0 1-1.8 1.8c-1.3.5-4.3.4-5.7.4s-4.4.1-5.7-.4a3.3 3.3 0 0 1-1.8-1.8c-.5-1.3-.4-4.3-.4-5.7s-.1-4.4.4-5.7A3.3 3.3 0 0 1 6.3 4.5c1.3-.5 4.3-.4 5.7-.4s4.4-.1 5.7.4a3.3 3.3 0 0 1 1.8 1.8c.5 1.3.4 4.3.4 5.7s.1 4.4-.4 5.7Z" /></svg> },
  facebook: { name: 'Facebook', icon: <svg {...SVG}><path d="M22 12a10 10 0 1 0-11.6 9.9v-7H7.9V12h2.5V9.8c0-2.5 1.5-3.9 3.8-3.9 1.1 0 2.2.2 2.2.2v2.5h-1.3c-1.2 0-1.6.8-1.6 1.6V12h2.8l-.4 2.9h-2.3v7A10 10 0 0 0 22 12Z" /></svg> },
  youtube: { name: 'YouTube', icon: <svg {...SVG}><path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12 31 31 0 0 0 1 16.8a3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8ZM9.8 15V9l5.8 3-5.8 3Z" /></svg> },
  x: { name: 'X', icon: <svg {...SVG}><path d="M17.8 2.5h3.1l-6.8 7.8 8 10.6h-6.3l-4.9-6.4-5.6 6.4H2.2l7.3-8.3L1.8 2.5h6.4l4.4 5.9 5.2-5.9Zm-1.1 16.5h1.7L7.4 4.3H5.6L16.7 19Z" /></svg> }
};

/* wide screens: the four columns are always open; phones: they fold */
function useWide() {
  const q = '(min-width: 768px)';
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(q).matches : true);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const m = window.matchMedia(q); const on = () => setWide(m.matches);
    m.addEventListener ? m.addEventListener('change', on) : m.addListener(on);
    return () => (m.removeEventListener ? m.removeEventListener('change', on) : m.removeListener(on));
  }, []);
  return wide;
}

function Newsletter() {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [ok, setOk] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    // pressing "Sign up" next to the stated terms is the consent (helper text under the row)
    try { await post('/newsletter', { email, consent: true, website: e.currentTarget.website.value }); setDone(true); }
    catch (err) { toast.error(err.message); }
    finally { setBusy(false); }
  };
  if (done) return <p className="sf-news-done" role="status"><BadgeCheck size={18} aria-hidden="true" /> {t('Thank you. We will email you new arrivals and offers. You can ask us to stop at any time.')}</p>;
  return (
    <form className="sf-news" onSubmit={send} aria-describedby="sf-news-note">
      <label htmlFor="sf-news-email" className="sf-h">{t('Offers by email')}</label>
      <div className="sf-news-row">
        <input id="sf-news-email" type="email" required autoComplete="email" inputMode="email" placeholder={t('Your email')} value={email} onChange={(e) => { setEmail(e.target.value); setOk(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.target.value.trim())); }} />
        <Btn type="submit" busy={busy} disabled={!ok}>{t('Sign up')}</Btn>
      </div>
      <input name="website" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
      <p id="sf-news-note" className="sf-note">{t('Signing up means you agree to offers by email. We never ask for OTPs or passwords by email. Unsubscribe any time.')}</p>
    </form>
  );
}

/* the slim bottom bar: © year · policies · site map · how paying works · language · theme (one line on wide screens) */
function BottomBar({ name, market, settings }) {
  const year = new Date().getFullYear();
  const auth = settings?.site?.authenticity;
  return (
    <div className="sf-bar">
      <p className="sf-copy">© {year} {market ? <BrandWordmark name={name} /> : name}</p>
      <nav className="sf-legal-links" aria-label={t('Legal')}>
        {LEGAL.map((l) => <Link key={l.label} to={l.to}>{t(l.label)}</Link>)}
      </nav>
      <ul className="sf-trust" aria-label={t('How buying works')}>
        <li title={t('UPI and bank transfer accepted')}><span className="sf-upi" aria-hidden="true">UPI</span><span className="sr-only">{t('UPI and bank transfer accepted')}</span></li>
        <li><Receipt size={15} aria-hidden="true" />{t('Pay after invoice')}</li>
        <li title={t('Secure site (HTTPS)')}><Lock size={15} aria-hidden="true" />{t('Secure')}</li>
        {auth && <li><ShieldCheck size={15} aria-hidden="true" />{auth}</li>}
      </ul>
      <div className="sf-switches">
        <div className="foot-look foot-lang"><span className="sr-only">{t('Language')}</span><LangSwitch /></div>
        {hasLooks(settings?.theme) && <div className="foot-look"><span className="sr-only">{t('Theme')}</span><LookPicker /></div>}
      </div>
    </div>
  );
}

export function SiteFooter({ shop, name, tagline, market = true, app = false, slim = false }) {
  const { settings } = useApp();
  const wide = useWide();
  const c = contactOf(settings, shop);
  const groups = siteGroups(settings, { market });
  const wa = c.whatsapp && `https://wa.me/${c.whatsapp}?text=${encodeURIComponent('Namaste, I saw your website.')}`;
  if (slim) {
    // product and other task pages: a few links and the bottom bar only
    const few = [{ to: '/help', label: 'Help & FAQ' }, { to: '/terms#delivery', label: 'Shipping & delivery' }, { to: '/contact', label: 'Contact us' }];
    return (
      <footer className="store-foot site-foot sf-slim" aria-label={t('Site footer')}>
        <nav className="sf-slim-links" aria-label={t('Footer')}>{few.map((l) => <Link key={l.to} to={l.to}>{t(l.label)}</Link>)}{wa && <a href={wa} target="_blank" rel="noreferrer">WhatsApp {prettyPhone(c.whatsapp)}</a>}</nav>
        <BottomBar name={name} market={market} settings={settings} />
      </footer>
    );
  }
  return (
    <footer className="store-foot site-foot" aria-label={t('Site footer')}>
      <div className="sf-in">
        <div className="sf-brand">
          <div className="sf-name">{market ? <BrandWordmark name={name} /> : <b>{name}</b>}</div>
          {tagline && <p className="sf-small">{tagline}</p>}
          <address className="sf-contact">
            {wa && <a href={wa} target="_blank" rel="noreferrer">{SOCIAL.whatsapp.icon}<span>WhatsApp {prettyPhone(c.whatsapp)}</span></a>}
            {!wa && c.phone && <a href={`tel:${c.phone.length === 10 ? '+91' + c.phone : c.phone}`}><span>{prettyPhone(c.phone)}</span></a>}
            {c.email && <a href={`mailto:${c.email}`}><Mail size={16} aria-hidden="true" /><span>{c.email}</span></a>}
          </address>
          <div className="sf-brand-row">
            {c.social.length > 0 && (
              <ul className="sf-social" aria-label={t('Follow us')}>
                {c.social.map((s) => <li key={s.k}><a href={s.url} target="_blank" rel="noreferrer me" aria-label={SOCIAL[s.k].name} title={SOCIAL[s.k].name}>{SOCIAL[s.k].icon}</a></li>)}
              </ul>
            )}
            {!app && settings?.androidApp && (
              <Link to="/app" className="sf-app"><Smartphone size={16} aria-hidden="true" /><span>{t('Get the Android app')}</span></Link>
            )}
          </div>
        </div>

        <nav className="sf-cols" aria-label={t('Footer')}>
          {groups.map((g) => (
            <details key={g.key} className="sf-col" open={wide || undefined} onToggle={(e) => { if (wide && !e.currentTarget.open) e.currentTarget.open = true; }}>
              <summary onClick={(e) => { if (wide) e.preventDefault(); }} tabIndex={wide ? -1 : 0}>
                <h2 className="sf-h">{t(g.title)}</h2><ChevronDown size={18} aria-hidden="true" className="sf-chev" />
              </summary>
              <ul>{g.links.map((l) => <li key={l.to}>{l.to === '#feedback' ? <button type="button" className="sf-linkbtn" onClick={() => openFeedback('bug')}>{t(l.label)}</button> : <Link to={l.to}>{t(l.label, l.vars)}</Link>}</li>)}</ul>
            </details>
          ))}
        </nav>

        {c.newsletter && !app && <div className="sf-newsbox"><Newsletter /></div>}
      </div>
      <BottomBar name={name} market={market} settings={settings} />
    </footer>
  );
}
