import React, { useEffect, useRef } from 'react';
import { Routes, Route, Navigate, Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useApp } from './store';
import { post } from './api';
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
import { ProfilePage, SecurityPage, BusinessPage, TeamPage, DataPage } from './pages/Settings';
import AdminPage, { AdminUsers, AdminBusinesses, AdminAnalytics } from './pages/Admin';
import { ShopCart, MyOrders } from './pages/Shop';
import { Storefront, StoreHome } from './pages/Store';
import { isApp } from './native';
import { OrdersPage, OrderDetail } from './pages/Orders';
import { SignOutRow } from './components';
import PublicCatalog from './pages/Public';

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
  useEffect(() => {
    const ref = first.current ? document.referrer : '';
    first.current = false;
    const t = setTimeout(() => { post('/track', { path: loc.pathname, ref }).catch(() => {}); }, 300);
    return () => clearTimeout(t);
  }, [loc.pathname]);
}

/** Home for an account without a business: a shop customer (or a team member whose access ended). */
function CustomerHome() {
  const { me, settings } = useApp();
  return (
    <div className="shop">
      <header className="shop-top">
        <img src={`/brand/icon-192.png?v=${settings?.branding?.logoVersion || 0}`} alt="" className="shop-logo" />
        <span className="shop-name">{settings?.branding?.appName}</span>
        <Link to="/" className="btn small secondary">Shop</Link>
      </header>
      <div className="shop-body narrow">
        <h2>Namaste{me.user.name ? ', ' + me.user.name.split(' ')[0] : ''}</h2>
        <h3>My orders</h3>
        <MyOrders />
        <div className="card pad mt">
          <b>Selling things yourself?</b>
          <p className="small t-muted">{me.user.account_type === 'customer' ? 'Create your own business to keep stock, bills and khata.' : 'You are not part of any business. Ask the owner to invite you, or create your own.'}</p>
          <a className="btn secondary block" href="/settings/profile">Profile / create my business</a>
        </div>
        <div className="list mt"><SignOutRow /></div>
      </div>
    </div>
  );
}

function StoreRoute() {
  const { slug, id } = useParams();
  return <Storefront slug={slug} productId={id} />;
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

export default function App() {
  const { ready, me } = useApp();
  const loc = useLocation();
  useAndroidBack();
  useTrack();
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
  if (!ready) return <div className="boot"><img src="/brand/logo.png" alt="" width="150" /><Spinner /></div>;
  if (!me?.user) {
    // the website opens on the shop; the Android app (staff) opens on sign-in
    if (loc.pathname === '/' && !isApp()) return <StoreHome fallback={<Login />} />;
    return <Login />;
  }
  if (!me.business) {
    return (
      <Routes>
        <Route path="/" element={<StoreHome fallback={<CustomerHome />} />} />
        <Route path="/account" element={<CustomerHome />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="/settings/profile" element={<ProfilePage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/my-orders" element={<MyOrdersPage />} />
        <Route path="/my-orders/:id" element={<MyOrdersPage />} />
        <Route path="*" element={<CustomerHome />} />
      </Routes>
    );
  }
  return (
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
      <Route path="/reports" element={<ReportsPage />} />
      <Route path="/reports/:type" element={<ReportView />} />
      <Route path="/more" element={<MorePage />} />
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
      {me.user.is_admin && <Route path="/admin/activity" element={<ActivityPage admin />} />}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
