/* The app's Menu screen (bottom bar → Menu) and the website's public site map (/sitemap): the same groups and labels
   as the website footer (lib/siteLinks.js), shown as tidy lists instead of a long footer. */
import React from 'react';
import BrandWordmark from '../lib/BrandWordmark';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Mail, MapPin, Phone, Smartphone, UserRound, Info, FileText } from 'lucide-react';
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
  const groups = siteGroups(settings);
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
        {(c.whatsapp || c.phone || c.email || c.address) && (
          <section className="menu-group" aria-labelledby="mg-contact">
            <h2 id="mg-contact">{t('Contact')}</h2>
            <ul>
              {c.whatsapp && <li><a href={`https://wa.me/${c.whatsapp}?text=${encodeURIComponent('Namaste, I saw your website.')}`} target="_blank" rel="noreferrer">{SOCIAL.whatsapp.icon}<span>{t('WhatsApp support')}</span><ChevronRight size={18} aria-hidden="true" /></a></li>}
              {c.phone && <li><a href={`tel:${c.phone.length === 10 ? '+91' + c.phone : c.phone}`}><Phone size={20} aria-hidden="true" /><span>{prettyPhone(c.phone)}</span><ChevronRight size={18} aria-hidden="true" /></a></li>}
              {c.email && <li><a href={`mailto:${c.email}`}><Mail size={20} aria-hidden="true" /><span>{c.email}</span><ChevronRight size={18} aria-hidden="true" /></a></li>}
              {c.address && <li><span className="menu-row"><MapPin size={20} aria-hidden="true" /><span>{c.address}</span></span></li>}
            </ul>
          </section>
        )}
        {c.social.length > 0 && (
          <section className="menu-group" aria-labelledby="mg-social">
            <h2 id="mg-social">{t('Follow us')}</h2>
            <ul className="menu-social">{c.social.map((s) => <li key={s.k}><a href={s.url} target="_blank" rel="noreferrer me" aria-label={SOCIAL[s.k].name}>{SOCIAL[s.k].icon}<span>{SOCIAL[s.k].name}</span></a></li>)}</ul>
          </section>
        )}
        <section className="menu-group" aria-labelledby="mg-settings">
          <h2 id="mg-settings">{t('Settings')}</h2>
          <div className="menu-set foot-lang"><span>{t('Language')}</span><LangSwitch /></div>
          {hasLooks(settings?.theme) && <div className="menu-set foot-look"><span>{t('Theme')}</span><LookPicker /></div>}
        </section>
        <section className="menu-group" aria-labelledby="mg-legal">
          <h2 id="mg-legal">{t('Legal')}</h2>
          <ul>{LEGAL.filter((l) => l.to !== '/sitemap').map((l) => <li key={l.label}><Link to={l.to}><FileText size={18} aria-hidden="true" /><span>{t(l.label)}</span><ChevronRight size={18} aria-hidden="true" /></Link></li>)}</ul>
        </section>
        <section className="menu-group" aria-labelledby="mg-app">
          <h2 id="mg-app">{app ? t('App info') : t('Android app')}</h2>
          <ul>
            <li><Link to="/app">{app ? <Info size={20} aria-hidden="true" /> : <Smartphone size={20} aria-hidden="true" />}<span>{app ? t('Version {v}', { v: settings?.version || '' }) : t('Android app (APK)')}</span><ChevronRight size={18} aria-hidden="true" /></Link></li>
          </ul>
        </section>
        <p className="menu-copy">© {new Date().getFullYear()} <BrandWordmark name={name} />{settings?.site?.byline ? ` · ${settings.site.byline}` : ''}</p>
      </main>
    </div>
  );
}
