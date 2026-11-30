import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, KeyRound, LogOut, MapPin, Menu, Settings, ShieldCheck, User as UserIcon, Users } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { StatusBadge } from '@/components/ui/StatusBadge';

interface HeaderProps {
  pageTitle: string;
  onOpenMobileMenu: () => void;
  onLogout: () => void;
}

export const Header: React.FC<HeaderProps> = ({ pageTitle, onOpenMobileMenu, onLogout }) => {
  const { user } = useAuth();
  const { sites, selectedSiteId, setSelectedSiteId, selectedSite } = useSiteContext();
  const [dropdownOpen, setDropdownOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-[#E2E8E3] bg-white px-4 py-2.5 sm:px-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-md border border-[#E2E8E3] p-1.5 text-[#24332B] hover:bg-[#F7F9F6] lg:hidden cursor-pointer"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-lg font-semibold text-[#173C2B] leading-tight">{pageTitle}</h1>
          <div className="flex items-center gap-2 text-xs text-[#64748B]">
            {selectedSite ? (
              <>
                <span className="font-medium text-[#245C42]">{selectedSite.siteId}</span>
                <StatusBadge status={selectedSite.currentPhase} className="text-[11px] py-0" />
              </>
            ) : (
              <span>No site selected</span>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {sites.length > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-[#E2E8E3] bg-[#F7F9F6] px-2.5 py-1.5">
          <MapPin className="h-4 w-4 text-[#245C42] shrink-0" />
          <label htmlFor="global-site-selector" className="sr-only">
            Selected Ecological Site
          </label>
          <select
            id="global-site-selector"
            value={selectedSiteId}
            onChange={(e) => setSelectedSiteId(e.target.value)}
            className="bg-transparent text-sm font-medium text-[#24332B] focus:outline-none cursor-pointer max-w-[230px]"
          >
            {sites.map((site) => (
              <option key={site.siteId} value={site.siteId}>
                {site.siteId} – {site.siteName}
              </option>
            ))}
          </select>
        </div>
        )}

        <div className="relative">
          <button
            type="button"
            onClick={() => setDropdownOpen((o) => !o)}
            className="flex items-center gap-2.5 rounded-md border border-[#E2E8E3] bg-white px-3 py-1.5 text-left hover:bg-[#F7F9F6] cursor-pointer"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#E8F3E9] text-[#245C42]">
              <UserIcon className="h-4 w-4" />
            </div>
            <div className="hidden sm:block leading-tight">
              <div className="text-sm font-medium text-[#24332B]">
                {user?.fullName}
              </div>
              <div className="text-[11px] text-[#64748B]">{user?.role}</div>
            </div>
            <ChevronDown className="h-4 w-4 text-[#64748B]" />
          </button>

          {dropdownOpen && (
            <>
              <div
                className="fixed inset-0 z-10"
                onClick={() => setDropdownOpen(false)}
                aria-hidden="true"
              />
              <div className="absolute right-0 z-20 mt-1.5 w-64 rounded-lg border border-[#E2E8E3] bg-white p-3 shadow-lg">
                <div className="border-b border-[#E2E8E3] pb-2.5 mb-2.5">
                  <p className="text-sm font-semibold text-[#173C2B]">{user?.fullName}</p>
                  <p className="text-xs text-[#64748B] truncate">{user?.email}</p>
                  <p className="mt-1 inline-flex items-center gap-1 rounded bg-[#E8F3E9] px-2 py-0.5 text-[11px] font-medium text-[#245C42]">
                    <ShieldCheck className="h-3 w-3" />
                    {user?.role}
                  </p>
                  <p className="mt-1 text-[11px] text-[#64748B]">{user?.organisation}</p>
                </div>
                <div className="mb-2 space-y-0.5 border-b border-[#E2E8E3] pb-2">
                  <Link to="/account/password" onClick={() => setDropdownOpen(false)} className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-[#24332B] hover:bg-[#F7F9F6]">
                    <KeyRound className="h-4 w-4" /> Change password
                  </Link>
                  <Link to="/settings" onClick={() => setDropdownOpen(false)} className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-[#24332B] hover:bg-[#F7F9F6]">
                    <Settings className="h-4 w-4" /> Settings &amp; backups
                  </Link>
                  {user?.role === 'NatureLoop Ecologist' && (
                    <Link to="/admin/users" onClick={() => setDropdownOpen(false)} className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-[#24332B] hover:bg-[#F7F9F6]">
                      <Users className="h-4 w-4" /> Manage users
                    </Link>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    onLogout();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  Log out
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
