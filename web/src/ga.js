/* Google Analytics 4: loads only when the admin set a measurement ID (Admin → SEO & Google), and only on the public
   shop pages – never in the back office. Page views are sent as the visitor moves around the shop. */
let loaded = '';
const PUBLIC = /^\/(?:$|shop\/|collection\/|learn|help$|terms$|contact$|corner$|app$|cart$|partner$|wishlist$)/;

export function gaPage(id, path) {
  if (!id || !/^G-[A-Z0-9]{4,15}$/.test(id) || !PUBLIC.test(path)) return;
  if (loaded !== id) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() { window.dataLayer.push(arguments); }; // eslint-disable-line prefer-rest-params
    window.gtag('js', new Date());
    window.gtag('config', id, { send_page_view: false });
    const s = document.createElement('script');
    s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
    document.head.appendChild(s);
    loaded = id;
  }
  setTimeout(() => window.gtag('event', 'page_view', { page_location: window.location.href, page_title: document.title }), 400);
}

/** A conversion (an order placed, a partner request…), when Analytics is on. */
export function gaEvent(name, params) { if (loaded && window.gtag) window.gtag('event', name, params || {}); }
