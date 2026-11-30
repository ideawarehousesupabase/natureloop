import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Activity,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  FileBarChart2,
  GitCompareArrows,
  History,
  LayoutDashboard,
  Leaf,
  LogOut,
  MapPin,
  Scale,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout: () => void;
}

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
}

const TOP_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { label: 'Site Records', to: '/sites', icon: MapPin },
];

const PHASE_A_ITEMS: NavItem[] = [
  { label: 'Baseline Surveys', to: '/baseline-surveys', icon: ClipboardList },
  { label: 'Feasibility', to: '/feasibility', icon: Compass },
  { label: 'Regulatory Pathway', to: '/regulatory-pathway', icon: Scale },
];

const PHASE_B_ITEMS: NavItem[] = [
  { label: 'Monitoring', to: '/monitoring', icon: Activity },
  { label: 'Survey Schedule', to: '/survey-schedule', icon: CalendarClock },
  { label: 'Data Loop', to: '/data-loop', icon: GitCompareArrows },
];

const COMPLIANCE_ITEMS: NavItem[] = [
  { label: 'Reports', to: '/reports', icon: FileBarChart2 },
  { label: 'Audit Trail', to: '/audit-trail', icon: History },
];

const ADMIN_ITEMS: NavItem[] = [
  { label: 'Settings & Data', to: '/settings', icon: Settings },
  { label: 'Users', to: '/admin/users', icon: Users },
];

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  onLogout,
}) => {
  const { user } = useAuth();
  const adminItems = user?.role === 'NatureLoop Ecologist' ? ADMIN_ITEMS : ADMIN_ITEMS.slice(0, 1);
  const renderNavSection = (title: string | null, items: NavItem[]) => (
    <div className="space-y-1">
      {title && !collapsed && (
        <div className="px-3 pt-4 pb-1 text-[11px] font-semibold tracking-wider text-[#64748B] uppercase">
          {title}
        </div>
      )}
      {title && collapsed && <div className="my-2 border-t border-[#E2E8E3]" />}
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onCloseMobile}
            title={collapsed ? item.label : undefined}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-[#245C42] text-white'
                  : 'text-[#24332B] hover:bg-[#E8F3E9] hover:text-[#173C2B]',
                collapsed && 'justify-center px-2'
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            {!collapsed && <span className="truncate">{item.label}</span>}
          </NavLink>
        );
      })}
    </div>
  );

  const sidebarContent = (
    <div className="flex h-full flex-col border-r border-[#E2E8E3] bg-white">
      <div
        className={cn(
          'flex h-16 items-center justify-between border-b border-[#E2E8E3] px-4',
          collapsed && 'justify-center px-2'
        )}
      >
        <NavLink to="/dashboard" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#245C42] text-white">
            <Leaf className="h-4 w-4" />
          </div>
          {!collapsed && (
            <div className="leading-tight">
              <span className="block text-base font-bold text-[#173C2B]">NatureLoop</span>
              <span className="block text-[10px] font-medium text-[#64748B]">
                Biodiversity Gain MVP
              </span>
            </div>
          )}
        </NavLink>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="hidden rounded-md p-1.5 text-[#64748B] hover:bg-[#F7F9F6] hover:text-[#24332B] lg:inline-flex cursor-pointer"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1.5 text-[#64748B] hover:bg-[#F7F9F6] lg:hidden cursor-pointer"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {renderNavSection(null, TOP_ITEMS)}
        {renderNavSection('PHASE A – FEASIBILITY', PHASE_A_ITEMS)}
        {renderNavSection('PHASE B – MONITORING', PHASE_B_ITEMS)}
        {renderNavSection('COMPLIANCE', COMPLIANCE_ITEMS)}
        {renderNavSection('WORKSPACE', adminItems)}
      </nav>

      <div className="border-t border-[#E2E8E3] p-3">
        <button
          type="button"
          onClick={onLogout}
          title={collapsed ? 'Logout' : undefined}
          className={cn(
            'flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-[#24332B] hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer',
            collapsed && 'justify-center px-2'
          )}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!collapsed && <span>Logout</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={cn(
          'hidden lg:block shrink-0 transition-all duration-200',
          collapsed ? 'w-[70px]' : 'w-64'
        )}
      >
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#173C2B]/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[85vw]">{sidebarContent}</aside>
        </div>
      )}
    </>
  );
};
