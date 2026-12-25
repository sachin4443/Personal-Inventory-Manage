/* The app's Menu screen (bottom bar → Menu) and the website's public site map (/sitemap). The Menu mirrors the
   condensed website footer: the same three groups, one WhatsApp line, and the same slim bottom bar (policies, how
   paying works, language, theme). The site map lists every page (lib/siteLinks.js with full: true). */
import React from 'react';
import BrandWordmark from '../lib/BrandWordmark';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Mail, MapPin, Smartphone, UserRound, Info, Receipt, Lock } from 'lucide-react';
import { t } from '../lib/i18n';
import { siteGroups, LEGAL, contactOf, prettyPhone } from '../lib/siteLinks';
import { openFeedback } from '../lib/Feedback';
import { SOCIAL } from '../lib/SiteFooter';
import { LangSwitch } from '../lib/LangSwitch';
import { LookPicker } from '../components';
import { useApp, hasLooks } from '../store';
import { isApp } from '../native';

export function MenuPage() {
  const { me, settings } = useApp();
  const loc = useLocation();
  const nav = useNavigate();
  const app = isApp();
  const asMap = loc.pathname === '/sitemap' && !app;
  const c = contactOf(settings);
  const name = settings?.branding?.appName || '';
  const groups = siteGroups(settings, { full: asMap }).map((g) => ({ ...g, links: g.links.filter((l) => asMap || l.to !== '/account') }));
  const user = me?.user;
  return (
    <div className="menu-page">
      <header className="menu-head">
        <button type="button" className="icon-btn" aria-label={t('Back')} onClick={() => (window.history.length > 1 ? nav(-1) : nav('/'))}><ArrowLeft size={22} /></button>
        <h1>{asMap ? t('Sitemap') : t('Menu')}</h1>
      </header>
      <main className="menu-body">
        {!asMap && (
          <Link to={user ? (me.business ? '/' : '/account') : '/login'} className="menu-me">
            {user?.avatar ? <img src={user.avatar} alt="" /> : <span className="menu-me-ico"><UserRound size={24} aria-hidden="true" /></span>}
            <span><b>{user ? user.name || t('My account') : t('Login')}</b><small>{user ? user.email : t('Sign in to see your orders and wishlist')}</small></span>
            <ChevronRight size={20} aria-hidden="true" />
          </Link>
        )}
        {groups.map((g) => (
          <section key={g.key} className="menu-group" aria-labelledby={'mg-' + g.key}>
            <h2 id={'mg-' + g.key}>{t(g.title)}</h2>
            <ul>{g.links.map((l) => <li key={l.to}>{l.to === '#feedback' ? <button type="button" onClick={() => openFeedback('bug')}><span>{t(l.label)}</span><ChevronRight size={18} aria-hidden="true" /></button> : <Link to={l.to}><span>{t(l.label, l.vars)}</span><ChevronRight size={18} aria-hidden="true" /></Link>}</li>)}</ul>
          </section>
        ))}
        {(c.whatsapp || c.email || c.address) && (
          <section className="menu-group" aria-labelledby="mg-contact">
            <h2 id="mg-contact">{t('Contact')}</h2>
            <ul>
              {c.whatsapp && <li><a href={`https://wa.me/${c.whatsapp}?text=${encodeURIComponent('Namaste, I saw your website.')}`} target="_blank" rel="noreferrer">{SOCIAL.whatsapp.icon}<span>WhatsApp {prettyPhone(c.whatsapp)}</span><ChevronRight size={18} aria-hidden="true" /></a></li>}
              {c.email && <li><a href={`mailto:${c.email}`}><Mail size={20} aria-hidden="true" /><span>{c.email}</span><ChevronRight size={18} aria-hidden="true" /></a></li>}
              {c.address && <li><span className="menu-row"><MapPin size={20} aria-hidden="true" /><span>{c.address}</span></span></li>}
            </ul>
            {c.social.length > 0 && <ul className="menu-social" aria-label={t('Follow us')}>{c.social.map((s) => <li key={s.k}><a href={s.url} target="_blank" rel="noopener noreferrer me" aria-label={`${SOCIAL[s.k].name} (${t('opens in a new tab')})`}>{SOCIAL[s.k].icon}<span>{SOCIAL[s.k].name}</span></a></li>)}</ul>}
          </section>
        )}
        <section className="menu-group" aria-labelledby="mg-settings">
          <h2 id="mg-settings">{t('Settings')}</h2>
          <div className="menu-set foot-lang"><span>{t('Language')}</span><LangSwitch /></div>
          {hasLooks(settings?.theme) && <div className="menu-set foot-look"><span>{t('Theme')}</span><LookPicker /></div>}
          <ul><li><Link to="/app">{app ? <Info size={20} aria-hidden="true" /> : <Smartphone size={20} aria-hidden="true" />}<span>{app ? t('Version {v}', { v: settings?.version || '' }) : t('Android app (APK)')}</span><ChevronRight size={18} aria-hidden="true" /></Link></li></ul>
        </section>
        <nav className="menu-bar" aria-label={t('Legal')}>
          {LEGAL.filter((l) => !(asMap && l.to === '/sitemap')).map((l) => <Link key={l.label} to={l.to}>{t(l.label)}</Link>)}
        </nav>
        <p className="menu-trust"><span className="sf-upi" aria-hidden="true">UPI</span><span className="sr-only">{t('UPI and bank transfer accepted')}</span><span><Receipt size={14} aria-hidden="true" />{t('Pay after invoice')}</span><span><Lock size={14} aria-hidden="true" />{t('Secure')}</span></p>
        <p className="menu-copy">© {new Date().getFullYear()} <BrandWordmark name={name} />{settings?.site?.byline ? ` · ${settings.site.byline}` : ''}</p>
      </main>
    </div>
  );
}
