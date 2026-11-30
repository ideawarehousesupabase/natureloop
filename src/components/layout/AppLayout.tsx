import React, { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/sites': 'Site Records',
  '/baseline-surveys': 'Phase A – Baseline Surveys',
  '/feasibility': 'Phase A – Feasibility & Carry-Forward',
  '/regulatory-pathway': 'Phase A – Regulatory Pathway',
  '/monitoring': 'Phase B – Monitoring & Biodiversity Metrics',
  '/survey-schedule': 'Phase B – Instrument-Aware Survey Schedule',
  '/data-loop': 'Phase B – Bidirectional Data Loop',
  '/reports': 'Compliance – Multi-Standard Reports',
  '/audit-trail': 'Compliance – Versioned Audit Trail',
  '/settings': 'Settings & Data',
  '/admin/users': 'User Administration',
  '/account/password': 'Change Password',
};

export const AppLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout } = useAuth();
  const { store } = useSiteContext();
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const pageTitle = ROUTE_TITLES[location.pathname] || 'NatureLoop Workspace';
  const storeNotices = store.notices();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  if (user?.mustChangePassword && location.pathname !== '/account/password') {
    return <Navigate to="/account/password" replace />;
  }

  return (
    <div className="flex min-h-screen bg-[#F7F9F6] text-[#24332B]">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        onLogout={() => void handleLogout()}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Header pageTitle={pageTitle} onOpenMobileMenu={() => setMobileOpen(true)} onLogout={() => void handleLogout()} />



        {storeNotices.length > 0 && (
          <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-900 sm:px-6">
            {storeNotices.join(' ')} See Settings for details.
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
};
