import React from 'react';
import { Truck, Wallet, RotateCcw, MessageCircle, ShieldCheck } from 'lucide-react';
import { useApp } from '../store';
import { t } from './i18n';

const inr = (n, cur = '₹') => `${cur}${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** "Before you order": delivery charge and time, how payment works (UPI), returns, WhatsApp and (only if the admin
    wrote one) the authenticity promise – shown on the product page and the cart, before checkout.
    Only facts the seller or admin set are shown; nothing is invented. */
export function TrustBox({ shop, compact }) {
  const { settings } = useApp();
  if (!shop) return null;
  const d = shop.delivery || {};
  const cur = shop.currency || '₹';
  const promise = (settings?.site?.authenticity || '').trim();
  const delivery = d.charge == null ? null
    : d.charge === 0 ? t('Free delivery')
      : t('Delivery & handling {a}', { a: inr(d.charge, cur) }) + (d.freeAbove ? ' · ' + t('free above {a}', { a: inr(d.freeAbove, cur) }) : '');
  const rows = [
    delivery || d.time ? { icon: Truck, t: [delivery, d.time && t('Delivery time: {t}', { t: d.time })].filter(Boolean).join(' · ') } : null,
    { icon: Wallet, t: t('Pay after {s} confirms and sends the invoice', { s: shop.name || 'the seller' }) + (shop.upi || shop.upiOk ? ' · ' + t('UPI accepted') : '') },
    { icon: RotateCcw, t: t('Returns only if the item differs from the order or is damaged in transit (unboxing video, within 48 hours)'), link: '/terms' },
    promise ? { icon: ShieldCheck, t: promise } : null,
    shop.whatsapp ? { icon: MessageCircle, t: t('Questions? WhatsApp the seller'), href: `https://wa.me/${String(shop.whatsapp).replace(/\D/g, '')}` } : null
  ].filter(Boolean);
  return (
    <section className={'trust-box' + (compact ? ' compact' : '')} aria-label={t('Before you order')}>
      {!compact && <h3>{t('Before you order')}</h3>}
      <ul>
        {rows.map((r) => (
          <li key={r.t}><r.icon size={16} aria-hidden="true" />
            {r.href ? <a href={r.href} target="_blank" rel="noreferrer">{r.t}</a> : <span>{r.t}{r.link && <> · <a href={r.link}>{t('Policy')}</a></>}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
