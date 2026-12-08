import React, { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from './store';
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
import AdminPage, { AdminUsers, AdminBusinesses } from './pages/Admin';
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

function NoBusiness() {
  const { me, logout } = useApp();
  return (
    <div className="auth"><div className="auth-card">
      <img className="auth-logo" src="/brand/logo.png" alt="" />
      <div className="card">
        <h2 style={{ marginTop: 0 }}>No business yet</h2>
        <p className="t-muted">You ({me.user.email}) are not part of any business. Ask the owner to invite you, or create your own from your profile.</p>
        <a className="btn block" href="/settings/profile">Create my business</a>
        <button className="btn ghost block mt" onClick={logout}>Sign out</button>
      </div>
    </div></div>
  );
}

export default function App() {
  const { ready, me } = useApp();
  const loc = useLocation();
  useAndroidBack();
  if (loc.pathname.startsWith('/p/')) return <Routes><Route path="/p/:token" element={<PublicCatalog />} /></Routes>;
  if (!ready) return <div className="boot"><img src="/brand/logo.png" alt="" width="150" /><Spinner /></div>;
  if (!me?.user) return <Login />;
  if (!me.business && loc.pathname !== '/settings/profile') return <NoBusiness />;
  return (
    <Routes>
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
      {me.user.is_admin && <Route path="/admin/businesses" element={<AdminBusinesses />} />}
      {me.user.is_admin && <Route path="/admin/activity" element={<ActivityPage admin />} />}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
