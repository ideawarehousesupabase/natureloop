import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { AppLayout } from './AppLayout';

export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();
  const { ready } = useSiteContext();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F9F6] text-sm text-[#64748B]">
        Restoring your session…
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F9F6] text-sm text-[#64748B]">
        Loading your sites…
      </div>
    );
  }

  return <AppLayout>{children}</AppLayout>;
};
