import { QrOpen } from './pages/QrOpen';
import { seesPage } from './lib/roles';
import React, { useEffect, useRef } from 'react';
import { Routes, Route, Navigate, Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useApp } from './store';
import { post, get } from './api';
import { closeTopSheet, Spinner } from './ui';
import { StoreHome, ShopOrMarket } from './pages/Store';
import { gaPage } from './ga';
import { startUpdateCheck, reloadIfStale } from './update';
import { NotFound, serverNotFound } from './pages/NotFound';

/* Back-office pages load only when they are opened: shoppers on the home page never download them. */
function L(load, name = 'default') {
  return React.lazy(() => load().then((m) => { try { sessionStorage.removeItem('sh_chunk_reload'); } catch (x) { /* ignore */ } return { default: m[name] }; }).catch((e) => {
    // a new version was installed on the server: the old page parts are gone, so load the new version once
    try { if (!sessionStorage.getItem('sh_chunk_reload')) { sessionStorage.setItem('sh_chunk_reload', '1'); window.location.reload(); return new Promise(() => {}); } } catch (x) { /* ignore */ }
    throw e;
  }));
}
const items = () => import('./pages/Items'); const bills = () => import('./pages/Bills'); const khata = () => import('./pages/Khata');
const reports = () => import('./pages/Reports'); const more = () => import('./pages/More'); const sett = () => import('./pages/Settings');
const admin = () => import('./pages/Admin'); const orders = () => import('./pages/Orders'); const agent = () => import('./pages/Agent');
// public pages other than the shop: loaded when opened, so the shop's first visit downloads less
const Login = L(() => import('./pages/Login')); const SecondStep = L(() => import('./pages/Login'), 'SecondStep'); const Account = L(() => import('./pages/Account'));
const market = () => import('./pages/Market'); const AllCartsPage = L(market, 'AllCartsPage'); const BecomePartnerPage = L(market, 'BecomePartnerPage'); const MyPlanPage = L(market, 'MyPlanPage');
const InfoPage = L(() => import('./pages/InfoPages'), 'InfoPage'); const MenuPage = L(() => import('./pages/MenuPage'), 'MenuPage'); const GetAppPage = L(() => import('./pages/GetApp'), 'GetAppPage');
const learn = () => import('./pages/Learn'); const LearnList = L(learn, 'LearnList'); const LearnArticle = L(learn, 'LearnArticle');
const PinSheet = L(sett, 'PinSheet');
// the cart, checkout and order screens: loaded when opened (the home page needs only the small helpers in shopCore)
const shopPages = () => import('./pages/Shop'); const ShopCart = L(shopPages, 'ShopCart'); const MyOrders = L(shopPages, 'MyOrders');
const Dashboard = L(() => import('./pages/Dashboard'));
const AiReviewQueue = L(() => import('./pages/AiReview'), 'AiReviewQueue');
const AiReviewItem = L(() => import('./pages/AiReview'), 'AiReviewItem');
const Library = L(() => import('./pages/Library'));
const Places = L(() => import('./pages/Places'));
const Alerts = L(() => import('./pages/Alerts'));
const SmartOffers = L(() => import('./pages/SmartOffers'));
const intel = () => import('./pages/Intel'); const TransfersPage = L(intel, 'TransfersPage'); const TransferDetail = L(intel, 'TransferDetail'); const OwnerDashboard = L(intel, 'OwnerDashboard');
const storeAcc = () => import('./pages/StoreAccount'); const StoreAccountPage = L(storeAcc, 'StoreAccountPage'); const DeleteRequestPage = L(storeAcc, 'DeleteRequestPage'); const DeletionRequestsPage = L(storeAcc, 'DeletionRequestsPage');
const stock = () => import('./pages/Stocktake'); const Stocktakes = L(stock); const StocktakePage = L(stock, 'StocktakePage');
const BulkListingPage = L(() => import('./pages/BulkListing'), 'BulkListingPage');
const ItemsPage = L(items, 'ItemsPage'); const ItemForm = L(items, 'ItemForm'); const ItemDetail = L(items, 'ItemDetail');
const docs = () => import('./pages/Documents'); const DocumentsPage = L(docs, 'DocumentsPage'); const DocumentForm = L(docs, 'DocumentForm'); const DocumentDetail = L(docs, 'DocumentDetail');
const BillsPage = L(bills, 'BillsPage'); const BillForm = L(bills, 'BillForm'); const BillDetail = L(bills, 'BillDetail');
const leads = () => import('./pages/Leads'); const LeadsPage = L(leads, 'LeadsPage'); const LeadDetail = L(leads, 'LeadDetail'); const ChatInbox = L(leads, 'ChatInbox'); const ChatThread = L(leads, 'ChatThread');
const KhataPage = L(khata, 'KhataPage'); const PartyDetail = L(khata, 'PartyDetail');
const ExpensesPage = L(() => import('./pages/Expenses')); const RemindersPage = L(() => import('./pages/Reminders'));
const ReportsPage = L(reports); const ReportView = L(reports, 'ReportView');
const MorePage = L(more); const NotificationsPage = L(more, 'NotificationsPage'); const CategoriesPage = L(more, 'CategoriesPage'); const LinksPage = L(more, 'LinksPage'); const ActivityPage = L(more, 'ActivityPage');
const ProfilePage = L(sett, 'ProfilePage'); const SecurityPage = L(sett, 'SecurityPage'); const BusinessPage = L(sett, 'BusinessPage'); const TeamPage = L(sett, 'TeamPage'); const DataPage = L(sett, 'DataPage');
const AdminPage = L(admin); const AdminUsers = L(admin, 'AdminUsers'); const AdminBusinesses = L(admin, 'AdminBusinesses'); const AdminAnalytics = L(admin, 'AdminAnalytics'); const AdminPartners = L(admin, 'AdminPartners');
const AdminMarket = L(() => import('./pages/AdminMarket'), 'AdminMarket');
const coll = () => import('./pages/Collector'); const CollectorPage = L(coll, 'CollectorPage'); const SeriesPage = L(coll, 'SeriesPage'); const ShowcasePage = L(coll, 'ShowcasePage'); const GlossaryPage = L(coll, 'GlossaryPage');
const libp = () => import('./pages/PriceGuides'); const LibraryHome = L(libp, 'LibraryHome'); const BookReader = L(libp, 'BookReader'); const BidsPage = L(coll, 'BidsPage');
const ReviewsAdmin = L(() => import('./pages/ReviewsAdmin'), 'default');
const AdminTiles = L(() => import('./pages/AdminTiles'), 'default');
const AdminFeedback = L(() => import('./pages/AdminFeedback'), 'default');
const AdminAssistant = L(() => import('./pages/AdminAssistant'), 'default');
const HelpGuide = L(() => import('./pages/HelpGuide'), 'HelpGuide');
const SiteMap = L(() => import('./pages/HelpGuide'), 'SiteMap');
const AdminSeo = L(() => import('./pages/Seo'), 'AdminSeo');
const DataCheck = L(() => import('./pages/DataCheck'), 'DataCheck');
const AiUsage = L(() => import('./pages/AiUsage'), 'AiUsage');
const OrdersPage = L(orders, 'OrdersPage'); const OrderDetail = L(orders, 'OrderDetail');
const PublicCatalog = L(() => import('./pages/Public'));
const PricesPage = L(() => import('./pages/Prices'), 'PricesPage');
const AgentPage = L(agent, 'AgentPage'); const PostEditor = L(agent, 'PostEditor'); const PostDetail = L(agent, 'PostDetail'); const ConnectionsPage = L(agent, 'ConnectionsPage');
const ApprovePostPage = L(agent, 'ApprovePostPage'); const AgentConnectedPage = L(agent, 'AgentConnectedPage'); const DescCheckPage = L(agent, 'DescCheckPage');
const OffersPage = L(() => import('./pages/Offers'), 'OffersPage');

startUpdateCheck();

// the same small logo the page started with (no second download)
const BOOT_LOGO = (typeof document !== 'undefined' && document.querySelector('#root .boot img')?.getAttribute('src')) || '/brand/icon-192.png';

/** Android back button: close the top sheet, else go back, else let the app close. */
function useAndroidBack() {
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => {
    window.SHBack = () => {
      if (closeTopSheet()) return true;
      if (loc.pathname !== '/' && !loc.pathname.startsWith('/p/')) {
        if (window.history.length > 1) nav(-1); else nav('/', { replace: true });
        return true;
      }
      return false;
    };
    return () => { window.SHBack = undefined; };
  }, [nav, loc.pathname]);
}

/** Counts page views for Admin → Analytics (no personal data; bots are ignored by the server). */
function useTrack() {
  const loc = useLocation();
  const { settings } = useApp();
  const first = useRef(true);
  const ga = settings?.seo?.ga4 || '';
  useEffect(() => { gaPage(ga, loc.pathname); }, [loc.pathname, ga]);
  useEffect(() => { if (!first.current) reloadIfStale(); }, [loc.pathname]);
  useEffect(() => {
    const ref = first.current ? document.referrer : '';
    first.current = false;
    const t = setTimeout(() => { post('/track', { path: loc.pathname, ref }).catch(() => {}); }, 300);
    return () => clearTimeout(t);
  }, [loc.pathname]);
}

function StoreRoute() {
  const { slug, id: raw } = useParams();
  // /p/123-british-india-1-rupee → product 123 (the words are only for people and search engines)
  const id = raw ? String(parseInt(raw, 10) || raw) : raw;
  return <ShopOrMarket key={id ? 'p' : slug} slug={slug} productId={id} />;
}

function CollectionRoute() {
  const { slug } = useParams();
  return <StoreHome key={slug} collection={slug} fallback={<Navigate to="/" replace />} />;
}

function DealsRoute() {
  const { slug } = useParams();
  return <StoreHome key={'deal:' + slug} bucket={slug} fallback={<Navigate to="/" replace />} />;
}

function MyOrdersRedirect() {
  const { id } = useParams();
  return <Navigate to={`/account/orders/${id}`} replace />;
}

function MyOrdersPage() {
  const { me } = useApp();
  const { id } = useParams();
  return (
    <div className="shop">
      <header className="shop-top"><Link to={me?.business ? '/more' : '/account'} className="icon-btn light" aria-label="Back"><ArrowLeft size={20} /></Link><span className="shop-name">My orders</span></header>
      <div className="shop-body narrow"><MyOrders focus={id} /></div>
    </div>
  );
}

// someone who signed in with an old 4/5-digit PIN is asked once for a new 6-digit one
// after "Forgot PIN?" (signed in with the email code: no old PIN needed)
function PinUpgrade() {
  const { me, acceptMe } = useApp();
  const flag = (() => { try { return localStorage.getItem('sh_pin6') || ''; } catch { return ''; } })();
  const [open, setOpen] = React.useState(() => flag !== '' || !!me?.user?.pin_upgrade);
  if (!open) return null;
  const forgot = flag === 'otp';
  const close = () => { try { localStorage.removeItem('sh_pin6'); } catch { /* ignore */ } setOpen(false); };
  return <PinSheet hasPin={!!me?.user?.has_pin && !forgot}
    note={forgot ? 'Set your new 6-digit PIN.' : 'For better security PINs are now 6 digits. Please set a new 6-digit PIN.'} onClose={close}
    onDone={async () => { close(); acceptMe(await get('/auth/me')); }} />;
}

// business accounts sign in with two steps: someone with no passkey, fingerprint or PIN yet is reminded to add one
function MfaNudge() {
  const { me } = useApp();
  const [off, setOff] = React.useState(() => { try { return sessionStorage.getItem('sh_mfa_nudge') === '0'; } catch { return false; } });
  if (off || !me?.mfa?.setup) return null;
  const close = () => { try { sessionStorage.setItem('sh_mfa_nudge', '0'); } catch { /* ignore */ } setOff(true); };
  return (
    <div className="mfa-nudge" role="status">
      <span>Protect your business: add a passkey, fingerprint or PIN. It becomes the second step after the email code.</span>
      <Link className="btn sm" to="/settings/security" onClick={close}>Set up</Link>
      <button type="button" className="mfa-x" aria-label="Later" onClick={close}>×</button>
    </div>
  );
}

export default function App() {
  const { ready, me, mfaMe, settings } = useApp();
  const loc = useLocation();
  useAndroidBack();
  useTrack();
  // an address the server answered with 404 (not a product: a removed product opens the shop with "no longer available")
  if (serverNotFound && serverNotFound === (loc.pathname.replace(/\/+$/, '') || '/') && !/^\/shop\/[^/]+\/p\//.test(loc.pathname)) return <NotFound />;
  if (loc.pathname === '/agent-connected') return <AgentConnectedPage />;
  if (loc.pathname.startsWith('/approve-post/')) return <Routes><Route path="/approve-post/:token" element={<ApprovePostPage />} /></Routes>;
  if (loc.pathname.startsWith('/p/')) return <Routes><Route path="/p/:token" element={<PublicCatalog />} /></Routes>;
  if (loc.pathname.startsWith('/shop/')) {
    return (
      <Routes>
        <Route path="/shop/:slug" element={<StoreRoute />} />
        <Route path="/shop/:slug/p/:id" element={<StoreRoute />} />
        <Route path="/shop/:slug/cart" element={<ShopCart />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }
  if (['/help', '/terms', '/contact', '/corner'].includes(loc.pathname)) return <InfoPage kind={loc.pathname.slice(1)} />;
  if (loc.pathname === '/app') return <GetAppPage />;
  if (loc.pathname === '/delete-account') return <DeleteRequestPage />;
  if (loc.pathname === '/learn') return <LearnList />;
  if (loc.pathname === '/glossary') return <GlossaryPage />;
  if (loc.pathname.startsWith('/c/')) return <Routes><Route path="/c/:token" element={<ShowcasePage />} /></Routes>;
  if (loc.pathname.startsWith('/learn/')) return <Routes><Route path="/learn/:slug" element={<LearnArticle />} /><Route path="*" element={<Navigate to="/learn" replace />} /></Routes>;
  if (loc.pathname.startsWith('/collection/')) return <Routes><Route path="/collection/:slug" element={<CollectionRoute />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes>;
  if (!ready) return <div className="boot"><img src={BOOT_LOGO} alt="" width="150" /><Spinner /></div>;
  // the app's Menu screen and the public site map: the same groups as the website footer
  if (loc.pathname === '/menu' || loc.pathname === '/sitemap') return <MenuPage />;
  // deal pages after the account is known ("Continue shopping" is for signed-in shoppers)
  if (loc.pathname.startsWith('/deals/')) return <Routes><Route path="/deals/:slug" element={<DealsRoute />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes>;
  if (loc.pathname.startsWith('/q/')) return <Routes><Route path="/q/:token" element={<QrOpen />} /></Routes>;
  // collector pages: a series is public (owned / missing need an account); My Collection, wantlist and offers need one
  if (loc.pathname.startsWith('/series/')) return <Routes><Route path="/series/:by/:value" element={<SeriesPage />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes>;
  // the price guides: signed-in users (the server also lets everyone in when Admin makes them public)
  if (loc.pathname === '/library' || loc.pathname.startsWith('/library/')) return me?.user || settings?.library?.public ? <Routes><Route path="/library" element={<LibraryHome />} /><Route path="/library/:book" element={<BookReader />} /><Route path="*" element={<Navigate to="/library" replace />} /></Routes> : <Login />;
  if (loc.pathname.startsWith('/collector')) return me?.user ? <Routes><Route path="/collector" element={<CollectorPage />} /><Route path="/collector/:tab" element={<CollectorPage />} /></Routes> : <Login />;
  if (mfaMe) return <SecondStep />; // admin / seller: email code done, passkey, fingerprint or PIN still to come
  if (!me?.user) {
    // the website and the Android app open on the shop; Login is at the top of it
    if (loc.pathname === '/') return <StoreHome fallback={<Login />} />;
    if (loc.pathname === '/cart') return <AllCartsPage />;
    if (loc.pathname === '/partner') return <BecomePartnerPage />;
    if (loc.pathname === '/wishlist') return <StoreHome fallback={<Navigate to="/" replace />} />;
    return <Login />;
  }
  if (!me.business) {
    // customers (and partners waiting for approval): the shop and their own portal
    return (
      <>
      <PinUpgrade /><MfaNudge />
      <Routes>
        <Route path="/" element={<StoreHome fallback={<Account />} />} />
        <Route path="/account" element={<Account />} />
        <Route path="/cart" element={<AllCartsPage />} />
        <Route path="/wishlist" element={<StoreHome fallback={<Navigate to="/" replace />} />} />
        <Route path="/partner" element={<BecomePartnerPage />} />
        <Route path="/account/:tab" element={<Account />} />
        <Route path="/account/:tab/:id" element={<Account />} />
        <Route path="/my-orders" element={<Navigate to="/account/orders" replace />} />
        <Route path="/my-orders/:id" element={<MyOrdersRedirect />} />
        {/* just signed in on /login: a partner waiting for approval goes to the portal (decided here, not by a navigate
            call that can lose the race with this redirect) */}
        <Route path="/login" element={<Navigate to={me.partner?.status === 'pending' ? '/account' : '/'} replace />} />
        <Route path="/settings/profile" element={<Navigate to="/account/profile" replace />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="*" element={<Navigate to="/account" replace />} />
      </Routes>
      </>
    );
  }
  return (
    <>
    <PinUpgrade /><MfaNudge />
    <Routes>
      <Route path="/orders" element={<OrdersPage />} />
      <Route path="/bids" element={<BidsPage />} />
      <Route path="/orders/:id" element={<OrderDetail />} />
      <Route path="/my-orders" element={<MyOrdersPage />} />
      <Route path="/my-orders/:id" element={<MyOrdersPage />} />
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/" element={seesPage(me.role, '/') ? <Dashboard /> : <Navigate to="/items" replace />} />
      {/* the website's home page as customers see it, opened from the admin top bar's Home button */}
      <Route path="/store" element={<StoreHome fallback={<Navigate to="/" replace />} />} />
      <Route path="/items" element={<ItemsPage />} />
      <Route path="/items/new" element={<ItemForm />} />
      <Route path="/items/bulk-smart" element={<BulkListingPage />} />
      <Route path="/items/review" element={<AiReviewQueue />} />
      <Route path="/items/library" element={<Library />} />
      <Route path="/items/places" element={<Places />} />
      <Route path="/items/transfers" element={<TransfersPage />} />
      <Route path="/items/transfers/:id" element={<TransferDetail />} />
      <Route path="/items/alerts" element={<Alerts />} />
      <Route path="/items/stocktake" element={<Stocktakes />} />
      <Route path="/items/stocktake/:id" element={<StocktakePage />} />
      <Route path="/items/:id/review" element={<AiReviewItem />} />
      <Route path="/items/:id" element={<ItemDetail />} />
      <Route path="/items/:id/edit" element={<ItemForm />} />
      <Route path="/bills" element={<BillsPage />} />
      <Route path="/bills/new" element={<BillForm />} />
      <Route path="/bills/:id" element={<BillDetail />} />
      <Route path="/bills/:id/edit" element={<BillForm />} />
      <Route path="/documents" element={<DocumentsPage />} />
      <Route path="/documents/new" element={<DocumentForm />} />
      <Route path="/documents/:id" element={<DocumentDetail />} />
      <Route path="/khata" element={<KhataPage />} />
      <Route path="/khata/leads" element={<LeadsPage />} />
      <Route path="/khata/leads/:id" element={<LeadDetail />} />
      <Route path="/khata/chat" element={<ChatInbox />} />
      <Route path="/khata/chat/:id" element={<ChatThread />} />
      <Route path="/khata/:id" element={<PartyDetail />} />
      <Route path="/expenses" element={<ExpensesPage />} />
      <Route path="/reminders" element={<RemindersPage />} />
      <Route path="/agent" element={<AgentPage />} />
      <Route path="/agent/new" element={<PostEditor key="new" />} />
      <Route path="/agent/connections" element={<ConnectionsPage />} />
      <Route path="/agent/descriptions" element={<DescCheckPage />} />
      <Route path="/prices" element={<PricesPage />} />
      <Route path="/agent/:id" element={<PostDetail />} />
      <Route path="/agent/:id/edit" element={<PostEditor />} />
      <Route path="/reports" element={<ReportsPage />} />
      <Route path="/reports/owner" element={<OwnerDashboard />} />
      <Route path="/reports/:type" element={<ReportView />} />
      <Route path="/more" element={<MorePage />} />
      <Route path="/cart" element={<AllCartsPage />} />
      <Route path="/partner" element={<BecomePartnerPage />} />
      <Route path="/settings/plan" element={<MyPlanPage />} />
      <Route path="/settings/offers" element={<OffersPage />} />
      <Route path="/settings/offers/smart" element={<SmartOffers />} />
      <Route path="/settings/store-account" element={<StoreAccountPage />} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/categories" element={<CategoriesPage />} />
      <Route path="/links" element={<LinksPage />} />
      <Route path="/reviews" element={<ReviewsAdmin />} />
      <Route path="/activity" element={<ActivityPage />} />
      <Route path="/guide" element={<HelpGuide />} />
      <Route path="/site-map" element={<SiteMap />} />
      <Route path="/settings/profile" element={<ProfilePage />} />
      <Route path="/settings/security" element={<SecurityPage />} />
      <Route path="/settings/business" element={<BusinessPage />} />
      <Route path="/settings/team" element={<TeamPage />} />
      <Route path="/settings/data" element={<DataPage />} />
      {me.user.is_admin && <Route path="/admin" element={<AdminPage />} />}
      {me.user.is_admin && <Route path="/admin/users" element={<AdminUsers />} />}
      {me.user.is_admin && <Route path="/admin/tiles" element={<AdminTiles />} />}
      {me.user.is_admin && <Route path="/admin/feedback" element={<AdminFeedback />} />}
      {me.user.is_admin && <Route path="/admin/assistant" element={<AdminAssistant />} />}
      {me.user.is_admin && <Route path="/admin/analytics" element={<AdminAnalytics />} />}
      {me.user.is_admin && <Route path="/admin/seo" element={<AdminSeo />} />}
      {me.user.is_admin && <Route path="/admin/data-check" element={<DataCheck />} />}
      {me.user.is_admin && <Route path="/admin/ai-usage" element={<AiUsage />} />}
      {me.user.is_admin && <Route path="/admin/businesses" element={<AdminBusinesses />} />}
      {me.user.is_admin && <Route path="/admin/partners" element={<AdminPartners />} />}
      {me.user.is_admin && <Route path="/admin/deletion-requests" element={<DeletionRequestsPage />} />}
      {me.user.is_admin && <Route path="/admin/market" element={<AdminMarket />} />}
      {me.user.is_admin && <Route path="/admin/market/:tab" element={<AdminMarket />} />}
      {me.user.is_admin && <Route path="/admin/activity" element={<ActivityPage admin />} />}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
