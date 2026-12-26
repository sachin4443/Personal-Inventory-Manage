/* One place for the app's navigation: the left menu, the mobile "More" page, breadcrumbs, the command palette
   (Ctrl/Cmd-K) and the Site map screen are all drawn from this list, so they never disagree or go stale.
   Each entry: to (route), label, group, icon, desc (one line), keys (extra search words), show(ctx) (who sees it).
   ctx = { can, sees, me, isApp }. */
import {
  Home, Package, ReceiptText, BookUser, BarChart3, AlarmClock, Settings, Shield, Users, Database, Tags, Link2, History, Crown, Store, Percent,
  Bot, TrendingUp, Wallet, ShoppingBag, HandCoins, FileText, ClipboardCheck, MapPin, ScanLine, Truck, Bell, Library, Sparkles, MessageCircle, Target,
  UserCircle, Globe, Search, Gauge, Handshake, Building2, UserX, Image as ImageIcon, Smartphone, Palette, Gift, HelpCircle, Mail, ShieldCheck,
  Sliders, Server, Download, BookOpen, Network, LayoutDashboard, LifeBuoy, Package2, Boxes, Star, LayoutGrid, MessageSquare
} from 'lucide-react';

const admin = ({ me }) => !!me?.user?.is_admin;
const ai = ({ can, me }) => can('manager', 'agent') && !!me?.user?.ai;

export const GROUPS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'catalog', label: 'Catalog', icon: Boxes },
  { id: 'sales', label: 'Sales', icon: ShoppingBag },
  { id: 'people', label: 'People', icon: Users },
  { id: 'marketing', label: 'Marketing', icon: Sparkles },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'platform', label: 'Platform admin', icon: Crown },
  { id: 'help', label: 'Help', icon: LifeBuoy }
];

export const NAV_ITEMS = [
  // overview
  { to: '/', end: true, label: 'Home', group: 'overview', icon: Home, desc: 'Today: sales, stock, orders to confirm', keys: 'dashboard start' },
  { to: '/notifications', label: 'Notifications', group: 'overview', icon: Bell, desc: 'Orders, alerts and messages', keys: 'bell alerts' },
  { to: '/reports', label: 'Reports', group: 'overview', icon: BarChart3, desc: 'Stock, sales, profit, khata, day book', keys: 'report gst profit' },
  { to: '/reports/owner', label: 'Owner dashboard', group: 'overview', icon: Gauge, desc: 'Stock value, ageing, branches', keys: 'kpi value', show: ({ can }) => can('manager') },

  // catalog
  { to: '/items', label: 'Products', group: 'catalog', icon: Package, desc: 'All products: filter, edit, photos, bulk actions', keys: 'items stock inventory notes coins' },
  { to: '/items/new', label: 'Add product', group: 'catalog', icon: Package2, desc: 'New note, coin or collectible', keys: 'new item create', action: true, show: ({ can }) => can('staff') },
  { to: '/items/bulk-smart', label: 'AI Bulk Smart Listing', group: 'catalog', icon: Sparkles, desc: 'Many photos → reviewed draft products', keys: 'bulk ai listing photos drafts', show: ({ can }) => can('staff') },
  { to: '/categories', label: 'Categories', group: 'catalog', icon: Tags, desc: 'Product categories', keys: 'category' },
  { to: '/items/review', label: 'AI review', group: 'catalog', icon: Sparkles, desc: 'Approve AI corrections to product details', keys: 'ai suggestions scan', show: ai },
  { to: '/items/library', label: 'Reference library', group: 'catalog', icon: Library, desc: 'Approved facts and the grading guide', keys: 'reference grading guide' },
  { to: '/items/alerts', label: 'Stock alerts', group: 'catalog', icon: AlarmClock, desc: 'Low stock, ageing, unlisted, holds', keys: 'low stock ageing' },
  { to: '/items/places', label: 'Places & branches', group: 'catalog', icon: MapPin, desc: 'Where stock is kept', keys: 'location branch shelf' },
  { to: '/items/stocktake', label: 'Stock-take', group: 'catalog', icon: ScanLine, desc: 'Scan QR labels and match stock', keys: 'count audit qr scan' },
  { to: '/items/transfers', label: 'Transfers', group: 'catalog', icon: Truck, desc: 'Move pieces between branches', keys: 'move branch' },
  { to: '/settings/offers', label: 'Offers', group: 'catalog', icon: Percent, desc: '% off products or the whole shop', keys: 'discount sale', show: ({ can }) => can('manager') },
  { to: '/settings/offers/smart', label: 'Smart offers', group: 'catalog', icon: Target, desc: 'Market-based offers with limits and approval', keys: 'pricing margin', show: ({ can }) => can('manager') },
  { to: '/prices', label: 'Market prices', group: 'catalog', icon: TrendingUp, desc: 'AI compares your prices with other portals', keys: 'price compare', show: ai },

  // sales
  { to: '/orders', label: 'Online orders', group: 'sales', icon: ShoppingBag, desc: 'Confirm orders, send invoices', keys: 'order confirm shop' },
  { to: '/bids', label: 'Offers & questions', group: 'sales', icon: HandCoins, desc: 'Buyer offers: accept, counter, decline. Answer product questions', keys: 'offer bid counter question answer make an offer' },
  { to: '/bills', label: 'Bills', group: 'sales', icon: ReceiptText, desc: 'Sales and purchase bills', keys: 'invoice bill sale purchase' },
  { to: '/bills/new', label: 'New bill', group: 'sales', icon: ReceiptText, desc: 'Make a sale or purchase bill', keys: 'create invoice sell', action: true, show: ({ can }) => can('staff') },
  { to: '/documents', label: 'Quotes & credit notes', group: 'sales', icon: FileText, desc: 'Quotations, proforma, credit notes', keys: 'quotation proforma credit note documents' },
  { to: '/expenses', label: 'Expenses', group: 'sales', icon: Wallet, desc: 'Rent, salary, transport…', keys: 'cost spend' },
  { to: '/reminders', label: 'Reminders', group: 'sales', icon: AlarmClock, desc: 'Payments to collect, bills to pay', keys: 'due payment' },
  { to: '/my-orders', label: 'My purchases', group: 'sales', icon: Package, desc: 'Orders I placed in shops', keys: 'bought' },

  // people
  { to: '/khata', label: 'Customers & suppliers', group: 'people', icon: BookUser, desc: 'Khata: parties, balances, statements', keys: 'khata party customer supplier ledger' },
  { to: '/khata/leads', label: 'Leads', group: 'people', icon: Target, desc: 'Pipeline: new, contacted, negotiating, won/lost', keys: 'crm pipeline enquiry' },
  { to: '/khata/chat', label: 'Customer chat', group: 'people', icon: MessageCircle, desc: 'Questions from shop visitors', keys: 'chatbot messages support' },
  { to: '/settings/team', label: 'Team', group: 'people', icon: Users, desc: 'Invite staff, set roles', keys: 'staff roles users' },

  // marketing
  { to: '/agent', label: 'AI Agent', group: 'marketing', icon: Bot, desc: 'Facebook & Instagram posts with your approval', keys: 'social post instagram facebook', show: ai },
  { to: '/reviews', label: 'Reviews', group: 'marketing', icon: Star, desc: 'Star ratings: approve, hide, reply', keys: 'ratings stars feedback moderation' },
  { to: '/links', label: 'Public links', group: 'marketing', icon: Link2, desc: 'Share selected products with customers', keys: 'catalogue share link' },
  { to: '/app', label: 'Android app (APK)', group: 'marketing', icon: Download, desc: 'Install 369numis on a phone', keys: 'apk download install', external: true },

  // settings
  { to: '/settings/business', label: 'Business details', group: 'settings', icon: Settings, desc: 'Name, address, GST, shop, delivery, UPI', keys: 'gstin invoice shop delivery upi payment', show: ({ can }) => can('owner') },
  { to: '/settings/profile', label: 'Profile & appearance', group: 'settings', icon: UserCircle, desc: 'Name, photo, light/dark, emails', keys: 'theme dark avatar' },
  { to: '/settings/security', label: 'Sign-in & security', group: 'settings', icon: Shield, desc: 'PIN, fingerprint, devices', keys: 'pin password biometric' },
  { to: '/settings/plan', label: 'My plan', group: 'settings', icon: Crown, desc: 'Plan, days left, limits', keys: 'subscription upgrade', show: ({ me, sees }) => !!me?.user && !me.user.is_admin && sees('/settings/plan') },
  { to: '/settings/store-account', label: 'Store account', group: 'settings', icon: Store, desc: 'Rename, disable or delete the store', keys: 'close delete store', show: ({ can }) => can('owner') },
  { to: '/settings/data', label: 'Backup & data', group: 'settings', icon: Database, desc: 'Backup, restore test, import, export', keys: 'backup restore excel import export', show: ({ can }) => can('owner') },
  { to: '/activity', label: 'Activity log', group: 'settings', icon: History, desc: 'Who changed what', keys: 'audit log history', show: ({ can }) => can('manager') },

  // platform admin (site owner)
  { to: '/admin', end: true, label: 'Admin home', group: 'platform', icon: Crown, desc: 'Logo, theme, website, email, system', keys: 'admin settings', show: admin },
  { to: '/admin/market', label: 'Partners', group: 'platform', icon: Store, desc: 'Partner order, show/hide, plans given', keys: 'sellers partners marketplace', show: admin },
  { to: '/admin/tiles', label: 'Home tiles & deals', group: 'platform', icon: LayoutGrid, desc: 'Home page tiles, deal amounts, byline, gift note', keys: 'bento tiles homepage deals under gift byline layout', show: admin },
  { to: '/admin/assistant', label: 'Assistant', group: 'platform', icon: Bot, desc: 'What the "Ask anything" assistant knows, and the questions it could not answer', keys: 'assistant chatbot ask anything knowledge base faq unanswered questions ai chat', show: admin },
  { to: '/admin/feedback', label: 'Feedback', group: 'platform', icon: MessageSquare, desc: 'Problem reports, suggestions and ratings from shoppers', keys: 'feedback bug report suggestion rating complaints experience', show: admin },
  { to: '/admin/market/mix', label: 'Home page mix', group: 'platform', icon: Sparkles, desc: 'Fair curation: weights, caps, editor’s picks, why it ranks', keys: 'curation ranking homepage featured pins editors', show: admin },
  { to: '/admin/market/plans', label: 'Plans', group: 'platform', icon: Crown, desc: 'Subscription plans, monthly & yearly prices, limits', keys: 'subscription pricing tiers', show: admin },
  { to: '/admin/market/report', label: 'Partner report', group: 'platform', icon: BarChart3, desc: 'Products, orders and plans per partner', keys: 'report partners', show: admin },
  { to: '/admin/partners', label: 'Partner requests', group: 'platform', icon: Handshake, desc: 'Approve new partners', keys: 'approve sellers', show: admin },
  { to: '/admin/users', label: 'Users', group: 'platform', icon: Users, desc: 'Disable, admin, AI on/off', keys: 'accounts customers', show: admin },
  { to: '/admin/businesses', label: 'Businesses', group: 'platform', icon: Building2, desc: 'All shops on the site', keys: 'shops', show: admin },
  { to: '/admin/analytics', label: 'Website analytics', group: 'platform', icon: BarChart3, desc: 'Visitors, pages, orders', keys: 'traffic visitors', show: admin },
  { to: '/admin/seo', label: 'SEO & Google', group: 'platform', icon: Search, desc: 'Search Console, health, backlinks', keys: 'google seo sitemap', show: admin },
  { to: '/admin/data-check', label: 'Data check', group: 'platform', icon: ClipboardCheck, desc: 'Products with missing details', keys: 'quality missing', show: admin },
  { to: '/admin/ai-usage', label: 'AI usage', group: 'platform', icon: Gauge, desc: 'Cost and monthly budget', keys: 'ai cost budget', show: admin },
  { to: '/admin/deletion-requests', label: 'Deletion requests', group: 'platform', icon: UserX, desc: 'From the public page', keys: 'delete account privacy', show: admin },
  { to: '/admin/activity', label: 'Admin activity', group: 'platform', icon: History, desc: 'Changes by admins', keys: 'audit', show: admin },
  { to: '/admin?s=logo', label: 'Logo & name', group: 'platform', icon: ImageIcon, desc: 'Brand logo and app name', keys: 'brand', show: admin, sub: true },
  { to: '/admin?s=theme', label: 'Theme', group: 'platform', icon: Palette, desc: 'Colours, glass, looks', keys: 'colour design', show: admin, sub: true },
  { to: '/admin?s=signin', label: 'Sign-in screen', group: 'platform', icon: Smartphone, desc: 'Wallpaper & glass', keys: 'login background', show: admin, sub: true },
  { to: '/admin?s=home', label: 'Home page shop', group: 'platform', icon: Globe, desc: 'Which shop opens, store skin', keys: 'storefront skin', show: admin, sub: true },
  { to: '/admin?s=festival', label: 'Festival offer', group: 'platform', icon: Gift, desc: 'Home page pop-up', keys: 'banner popup', show: admin, sub: true },
  { to: '/admin?s=pages', label: 'Help & T&C pages', group: 'platform', icon: HelpCircle, desc: 'Website pages and policies', keys: 'terms privacy returns shipping policy', show: admin, sub: true },
  { to: '/admin?s=ai', label: 'AI keys', group: 'platform', icon: Bot, desc: 'Gemini, OpenAI, Claude, Facebook', keys: 'api key', show: admin, sub: true },
  { to: '/admin?s=email', label: 'Email (SMTP)', group: 'platform', icon: Mail, desc: 'Sign-in codes and notices', keys: 'smtp gmail', show: admin, sub: true },
  { to: '/admin?s=rules', label: 'Sign-in rules', group: 'platform', icon: ShieldCheck, desc: 'PIN, logout time', keys: 'session', show: admin, sub: true },
  { to: '/admin?s=features', label: 'Features', group: 'platform', icon: Sliders, desc: 'Backups, reminders, off-site copy', keys: 'toggle', show: admin, sub: true },
  { to: '/admin?s=system', label: 'System', group: 'platform', icon: Server, desc: 'Version, database, photo sizes', keys: 'version database', show: admin, sub: true },

  // help
  { to: '/library', label: 'Price guides', group: 'help', icon: Library, desc: '369 Numis coin price guides: British India and Republic India, searchable', keys: 'price guide book catalogue catalog library ebook rate value' },
  { to: '/guide', label: 'User guide', group: 'help', icon: BookOpen, desc: 'How to use every feature (English, हिंदी, Hinglish)', keys: 'guide manual how to' },
  { to: '/site-map', label: 'Site map', group: 'help', icon: Network, desc: 'Every screen, as a tree', keys: 'sitemap navigation tree' },
  { to: '/contact', label: 'Help & contact us', group: 'help', icon: LifeBuoy, desc: 'Questions, support, terms', keys: 'support contact', external: true }
];

/** Entries this person can see. */
export function visibleNav(ctx) {
  return NAV_ITEMS.filter((n) => (n.show ? n.show(ctx) : ctx.sees ? ctx.sees(n.to.split('?')[0]) : true));
}

/** The nav entry that best matches a path (longest prefix), for breadcrumbs. */
export function navFor(pathname, search = '') {
  const full = pathname + (search || '');
  const exact = NAV_ITEMS.find((n) => n.to === full);
  if (exact) return exact;
  let best = null;
  for (const n of NAV_ITEMS) {
    if (n.to.includes('?')) continue;
    const ok = n.end ? pathname === n.to : pathname === n.to || pathname.startsWith(n.to.replace(/\/$/, '') + '/');
    if (ok && (!best || n.to.length > best.to.length)) best = n;
  }
  return best;
}

export const groupOf = (id) => GROUPS.find((g) => g.id === id);

/* fuzzy match: every query word must match a word start, a substring, or be within one typo of a word */
function lev1(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let e = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++e > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return e + (a.length - i) + (b.length - j) <= 1;
}
export function fuzzyScore(query, text) {
  const q = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!q.length) return 0;
  const t = String(text || '').toLowerCase();
  const words = t.split(/[^a-z0-9\u0900-\u097f]+/).filter(Boolean);
  let score = 0;
  for (const w of q) {
    if (words.some((x) => x.startsWith(w))) score += 3;
    else if (t.includes(w)) score += 2;
    else if (w.length >= 4 && words.some((x) => lev1(w, x) || lev1(w, x.slice(0, w.length)))) score += 1;
    else return -1;
  }
  return score;
}
