import React, { useEffect, useRef } from 'react';
import { Routes, Route, Navigate, Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useApp } from './store';
import { post, get } from './api';
import { closeTopSheet, Spinner } from './ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import { ItemsPage, ItemForm, ItemDetail } from './pages/Items';
import { BillsPage, BillForm, BillDetail } from './pages/Bills';
import { KhataPage, PartyDetail } from './pages/Khata';
import ExpensesPage from './pages/Expenses';
import RemindersPage from './pages/Reminders';
import ReportsPage, { ReportView } from './pages/Reports';
import MorePage, { NotificationsPage, CategoriesPage, LinksPage, ActivityPage } from './pages/More';
import { ProfilePage, SecurityPage, BusinessPage, TeamPage, DataPage, PinSheet } from './pages/Settings';
import AdminPage, { AdminUsers, AdminBusinesses, AdminAnalytics, AdminPartners } from './pages/Admin';
import { ShopCart, MyOrders } from './pages/Shop';
import Account from './pages/Account';
import { StoreHome, ShopOrMarket } from './pages/Store';
import { AllCartsPage, BecomePartnerPage, MyPlanPage } from './pages/Market';
import { AdminMarket } from './pages/AdminMarket';
import { OrdersPage, OrderDetail } from './pages/Orders';
import PublicCatalog from './pages/Public';
import { PricesPage } from './pages/Prices';
import { AgentPage, PostEditor, PostDetail, ConnectionsPage, ApprovePostPage, AgentConnectedPage, DescCheckPage } from './pages/Agent';
import { OffersPage } from './pages/Offers';
import { InfoPage } from './pages/InfoPages';
import { startUpdateCheck, reloadIfStale } from './update';

startUpdateCheck();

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
  const first = useRef(true);
  useEffect(() => { if (!first.current) reloadIfStale(); }, [loc.pathname]);
  useEffect(() => {
    const ref = first.current ? document.referrer : '';
    first.current = false;
    const t = setTimeout(() => { post('/track', { path: loc.pathname, ref }).catch(() => {}); }, 300);
    return () => clearTimeout(t);
  }, [loc.pathname]);
}

function StoreRoute() {
  const { slug, id } = useParams();
  return <ShopOrMarket key={id ? 'p' : slug} slug={slug} productId={id} />;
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

export default function App() {
  const { ready, me } = useApp();
  const loc = useLocation();
  useAndroidBack();
  useTrack();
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
  if (loc.pathname === '/help' || loc.pathname === '/terms') return <InfoPage kind={loc.pathname.slice(1)} />;
  if (!ready) return <div className="boot"><img src="/brand/logo.png" alt="" width="150" /><Spinner /></div>;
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
      <PinUpgrade />
      <Routes>
        <Route path="/" element={<StoreHome fallback={<Account />} />} />
        <Route path="/account" element={<Account />} />
        <Route path="/cart" element={<AllCartsPage />} />
      <Route path="/wishlist" element={<StoreHome fallback={<Navigate to="/" replace />} />} />
        <Route path="/wishlist" element={<StoreHome fallback={<Navigate to="/" replace />} />} />
        <Route path="/partner" element={<BecomePartnerPage />} />
        <Route path="/account/:tab" element={<Account />} />
        <Route path="/account/:tab/:id" element={<Account />} />
        <Route path="/my-orders" element={<Navigate to="/account/orders" replace />} />
        <Route path="/my-orders/:id" element={<MyOrdersRedirect />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="/settings/profile" element={<Navigate to="/account/profile" replace />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="*" element={<Navigate to="/account" replace />} />
      </Routes>
      </>
    );
  }
  return (
    <>
    <PinUpgrade />
    <Routes>
      <Route path="/orders" element={<OrdersPage />} />
      <Route path="/orders/:id" element={<OrderDetail />} />
      <Route path="/my-orders" element={<MyOrdersPage />} />
      <Route path="/my-orders/:id" element={<MyOrdersPage />} />
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/" element={<Dashboard />} />
      <Route path="/items" element={<ItemsPage />} />
      <Route path="/items/new" element={<ItemForm />} />
      <Route path="/items/:id" element={<ItemDetail />} />
      <Route path="/items/:id/edit" element={<ItemForm />} />
      <Route path="/bills" element={<BillsPage />} />
      <Route path="/bills/new" element={<BillForm />} />
      <Route path="/bills/:id" element={<BillDetail />} />
      <Route path="/bills/:id/edit" element={<BillForm />} />
      <Route path="/khata" element={<KhataPage />} />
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
      <Route path="/reports/:type" element={<ReportView />} />
      <Route path="/more" element={<MorePage />} />
      <Route path="/cart" element={<AllCartsPage />} />
      <Route path="/partner" element={<BecomePartnerPage />} />
      <Route path="/settings/plan" element={<MyPlanPage />} />
      <Route path="/settings/offers" element={<OffersPage />} />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/categories" element={<CategoriesPage />} />
      <Route path="/links" element={<LinksPage />} />
      <Route path="/activity" element={<ActivityPage />} />
      <Route path="/settings/profile" element={<ProfilePage />} />
      <Route path="/settings/security" element={<SecurityPage />} />
      <Route path="/settings/business" element={<BusinessPage />} />
      <Route path="/settings/team" element={<TeamPage />} />
      <Route path="/settings/data" element={<DataPage />} />
      {me.user.is_admin && <Route path="/admin" element={<AdminPage />} />}
      {me.user.is_admin && <Route path="/admin/users" element={<AdminUsers />} />}
      {me.user.is_admin && <Route path="/admin/analytics" element={<AdminAnalytics />} />}
      {me.user.is_admin && <Route path="/admin/businesses" element={<AdminBusinesses />} />}
      {me.user.is_admin && <Route path="/admin/partners" element={<AdminPartners />} />}
      {me.user.is_admin && <Route path="/admin/market" element={<AdminMarket />} />}
      {me.user.is_admin && <Route path="/admin/market/:tab" element={<AdminMarket />} />}
      {me.user.is_admin && <Route path="/admin/activity" element={<ActivityPage admin />} />}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
