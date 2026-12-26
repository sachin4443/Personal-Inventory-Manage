/* One list of the site's pages, grouped the same way everywhere: the website footer, the app's Menu screen and the
   public site map. Labels are English keys for t(); pages that do not exist are simply not listed. */
import { BUCKETS } from './buckets';

const bucketPath = (key) => { const b = BUCKETS.find((x) => x.key === key); return b ? `/deals/${b.slug}` : null; };

/** The footer (and the app's Menu) show three short columns with only their most useful links; account pages live in
    the profile menu (one "Your account" link). The public site map passes { full: true } for every page, Account too.
    @returns [{ key, title, links: [{ to, label, vars? }] }] */
export function siteGroups(settings, { market = true, full = false } = {}) {
  const site = (settings && settings.site) || {};
  const under = Number(site.underPrice) > 0 ? Number(site.underPrice) : 500;
  const has = (x) => !!x.to;
  const library = !settings || !settings.library || settings.library.enabled !== false;
  const only = (x) => full || !x.more;
  return [
    { key: 'shop', title: 'Shop', links: [
      { to: '/?view=all', label: 'Explore collection' },
      { to: '/?view=all#categories', label: 'Categories', more: true },
      { to: bucketPath('newest'), label: 'New arrivals' },
      { to: bucketPath('deal'), label: 'Deals & offers' },
      { to: bucketPath('under'), label: 'Under ₹{under}', vars: { under: under.toLocaleString('en-IN') } },
      { to: bucketPath('gifts'), label: 'Gifts', more: true }
    ].filter(has).filter(only) },
    { key: 'collectors', title: 'Collectors', links: [
      { to: '/corner', label: "Collector's Corner" },
      library ? { to: '/library', label: 'Price guides' } : {},
      { to: '/corner#grades-from-best-to-worn', label: 'How grading works' },
      { to: '/corner#fancy-numbers', label: 'Fancy numbers guide' },
      { to: '/glossary', label: 'Glossary' },
      { to: '/learn', label: 'Learn', more: true },
      { to: '/collector/collection', label: 'My Collection', more: true },
      { to: '/corner#buying-wisely', label: 'Authenticity', more: true }
    ].filter(has).filter(only) },
    { key: 'help', title: 'Company & help', links: [
      { to: '/contact', label: 'Contact us' },
      { to: '/help', label: 'Help & FAQ' },
      { to: '/terms#delivery', label: 'Shipping & delivery' },
      market ? { to: '/partner', label: 'Sell with us' } : {},
      { to: '#feedback', label: 'Give feedback' },
      { to: '/terms#returns', label: 'Returns & refunds', more: true },
      full ? {} : { to: '/account', label: 'Your account' }
    ].filter(has).filter(only) },
    ...(full ? [{ key: 'account', title: 'Account', links: [
      { to: '/account/orders', label: 'My orders' },
      { to: '/account/tracking', label: 'Order tracking' },
      { to: '/wishlist', label: 'Wishlist' },
      { to: '/account/invoices', label: 'Billing & invoices' },
      { to: '/account', label: 'Account' }
    ] }] : [])
  ];
}

export const LEGAL = [
  { to: '/terms', label: 'Terms & policies' },
  { to: '/terms#privacy', label: 'Privacy' },
  { to: '/terms#returns', label: 'Return policy' },
  { to: '/sitemap', label: 'Sitemap' }
];

/** Contact details: the footer settings first, then the shop's own. */
export function contactOf(settings, shop) {
  const f = (settings && settings.footer) || {};
  const s = shop || {};
  const wa = String(f.whatsapp || s.whatsapp || '').replace(/[^\d]/g, '');
  const phone = String(f.phone || s.phone || '').replace(/[^\d+]/g, '');
  return {
    whatsapp: wa ? (wa.length === 10 ? '91' + wa : wa) : (phone.replace(/^\+/, '').length >= 10 ? (phone.replace(/^\+/, '').length === 10 ? '91' + phone : phone.replace(/^\+/, '')) : ''),
    phone,
    email: f.email || s.email || '',
    address: f.address || s.address || '',
    social: ['instagram', 'facebook', 'youtube', 'x'].filter((k) => f[k]).map((k) => ({ k, url: f[k] }))
  };
}

/** "7775811068" → "+91 77758 11068" (Indian 10-digit numbers), else as given. */
export function prettyPhone(p) {
  const d = String(p || '').replace(/[^\d]/g, '');
  const ten = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 10 ? d : '';
  return ten ? `+91 ${ten.slice(0, 5)} ${ten.slice(5)}` : p;
}

/** Heading text → the id the help pages give it ("Grades, from best to worn" → "grades-from-best-to-worn"). */
export const headingId = (s) => String(s || '').toLowerCase().replace(/\*\*/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9\u0900-\u097f]+/g, '-').replace(/^-+|-+$/g, '');
