'use strict';
/**
 * The pages the web app really has. Any other address gets the "Page not found" screen with a real 404 status,
 * so search engines don't keep empty pages and a mistyped link isn't shown the login screen.
 * Keep in step with web/src/App.jsx (a test reads every <Route path> there and checks it is listed).
 */
const SEG = '[^/]+';
const PATTERNS = [
  '/', '/login', '/store', '/cart', '/wishlist', '/partner', '/help', '/terms', '/contact', '/corner', '/app', '/menu', '/sitemap', '/delete-account', '/learn', `/learn/${SEG}`,
  '/glossary', '/library', `/library/${SEG}`, `/c/${SEG}`, `/series/${SEG}/${SEG}`, '/collector', `/collector/${SEG}`, '/bids',
  `/collection/${SEG}`, `/deals/${SEG}`, '/reviews', '/admin/tiles', '/admin/feedback', '/admin/assistant', '/agent-connected', `/approve-post/${SEG}`, `/p/${SEG}`, `/q/${SEG}`,
  `/shop/${SEG}`, `/shop/${SEG}/cart`, `/shop/${SEG}/p/${SEG}`,
  // signed-in pages (customers and the back office); they show the login screen when signed out
  '/account', `/account/${SEG}`, `/account/${SEG}/${SEG}`, '/my-orders', `/my-orders/${SEG}`, '/notifications',
  '/items', '/items/new', '/items/review', '/items/library', '/items/places', '/items/transfers', `/items/transfers/${SEG}`, '/items/alerts', '/items/stocktake', `/items/stocktake/${SEG}`, `/items/${SEG}`, `/items/${SEG}/edit`, `/items/${SEG}/review`, '/categories', '/bills', '/bills/new', `/bills/${SEG}`, `/bills/${SEG}/edit`, '/documents', '/documents/new', `/documents/${SEG}`,
  '/khata', '/khata/leads', `/khata/leads/${SEG}`, '/khata/chat', `/khata/chat/${SEG}`, `/khata/${SEG}`, '/reports', `/reports/${SEG}`, '/expenses', '/reminders', '/orders', `/orders/${SEG}`, '/more', '/links', '/activity', '/prices', '/guide', '/site-map',
  '/agent', '/agent/new', '/agent/connections', '/agent/descriptions', `/agent/${SEG}`, `/agent/${SEG}/edit`,
  '/settings/business', '/settings/data', '/settings/offers', '/settings/offers/smart', '/settings/store-account', '/settings/plan', '/settings/profile', '/settings/security', '/settings/team',
  '/admin', '/admin/activity', '/admin/deletion-requests', '/admin/ai-usage', '/admin/analytics', '/admin/businesses', '/admin/data-check', '/admin/market', `/admin/market/${SEG}`, '/admin/partners', '/admin/seo', '/admin/users'
];
const RX = new RegExp(`^(?:${PATTERNS.map((p) => p.replace(/[.]/g, '\\.')).join('|')})/?$`);
/** true when the path is a page of the web app (not a check of the data behind it: an unknown shop or product is found later). */
const isAppPath = (p) => RX.test(String(p || '').split('?')[0]);
module.exports = { isAppPath, PATTERNS };
