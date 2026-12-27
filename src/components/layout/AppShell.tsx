import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ClipboardCheck,
  Wallet,
  GraduationCap,
  Bus,
  Users,
  Utensils,
  Trophy,
  Shirt,
  BookOpen,
  Library,
  FileSpreadsheet,
  HeartHandshake,
  History,
  Menu,
  X,
  Wifi,
  WifiOff,
  RotateCcw,
} from 'lucide-react';
import {
  ALL_ROLES,
  ROLE_HOME,
  ROLE_ROUTES,
  UserRole,
  useSchool,
} from '../../data/schoolData';

interface NavItem {
  path: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  group: 'Core' | 'Operations' | 'Resources' | 'Portal';
}

const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, group: 'Core' },
  { path: '/registration', label: 'Class Registration', icon: ClipboardCheck, group: 'Core' },
  { path: '/students', label: 'Students & Parents', icon: Users, group: 'Core' },
  { path: '/exams', label: 'Exams', icon: FileSpreadsheet, group: 'Core' },
  { path: '/teachers', label: 'Teachers', icon: GraduationCap, group: 'Core' },
  { path: '/finance', label: 'Finance', icon: Wallet, group: 'Operations' },
  { path: '/transport', label: 'Transport', icon: Bus, group: 'Operations' },
  { path: '/kitchen', label: 'Kitchen', icon: Utensils, group: 'Operations' },
  { path: '/sports', label: 'Sports', icon: Trophy, group: 'Operations' },
  { path: '/uniform', label: 'Uniform', icon: Shirt, group: 'Resources' },
  { path: '/books', label: 'Books', icon: BookOpen, group: 'Resources' },
  { path: '/library', label: 'Library', icon: Library, group: 'Resources' },
  { path: '/audit', label: 'Audit Log', icon: History, group: 'Portal' },
  { path: '/parent', label: 'Parent Portal', icon: HeartHandshake, group: 'Portal' },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    state, role, setRole, isOffline, setIsOffline, pendingSyncCount, resetDemoData,
    userName, activeTeacherId, setActiveTeacherId, demoParentId, setDemoParentId,
  } = useSchool();
  // Stands in for login: which teacher or parent is using the app
  const people = role === 'Teacher' ? state.teachers : role === 'Parent' ? state.guardians : [];
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => ROLE_ROUTES[role].includes(item.path));

  const handleRoleChange = (nextRole: UserRole) => {
    setRole(nextRole);
    setMobileMenuOpen(false);
    const allowed = ROLE_ROUTES[nextRole];
    if (!allowed.includes(location.pathname)) {
      navigate(ROLE_HOME[nextRole]);
    }
  };

  const renderNavLinks = (onItemClick?: () => void) => {
    const groups: NavItem['group'][] = ['Core', 'Operations', 'Resources', 'Portal'];
    return groups.map((group) => {
      const items = visibleNav.filter((n) => n.group === group);
      if (items.length === 0) return null;
      return (
        <div key={group} className="mb-4 last:mb-0">
          {visibleNav.length > 5 && (
            <p className="px-3 mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400">
              {group}
            </p>
          )}
          <div className="space-y-0.5">
            {items.map((item) => {
              const Icon = item.icon;
              const active =
                item.path === '/'
                  ? location.pathname === '/'
                  : location.pathname.startsWith(item.path);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={onItemClick}
                  className={`flex items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-lg text-[14px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#132A4A] text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-[#0C1C33]'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      );
    });
  };

  const mobileBottomItems = visibleNav.slice(0, 4);

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 h-16 px-4 lg:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {role !== 'Parent' && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}
          <Link
            to={ROLE_HOME[role]}
            className="text-[17px] font-semibold tracking-tight text-[#0C1C33] whitespace-nowrap shrink-0"
          >
            Mlimani Ridge School
          </Link>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setIsOffline(!isOffline)}
            title="Toggle simulated offline mode"
            className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-[13px] font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isOffline
                ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {isOffline ? <WifiOff className="w-4 h-4" /> : <Wifi className="w-4 h-4 text-[#15803D]" />}
            <span className="hidden sm:inline">{isOffline ? 'Offline' : 'Online'}</span>
          </button>

          {people.length > 0 && (
            <select
              aria-label={`Signed in ${role}`}
              value={role === 'Teacher' ? activeTeacherId : demoParentId}
              onChange={(e) =>
                role === 'Teacher' ? setActiveTeacherId(e.target.value) : setDemoParentId(e.target.value)
              }
              className="min-h-[40px] max-w-[110px] sm:max-w-[200px] px-2 bg-white border border-slate-300 rounded-lg text-[13px] font-medium cursor-pointer"
            >
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}

          <label className="flex items-center gap-2 shrink-0">
            <span className="sr-only">Switch demo role</span>
            <select
              value={role}
              onChange={(e) => handleRoleChange(e.target.value as UserRole)}
              className="min-h-[40px] pl-3 pr-7 py-1.5 bg-[#F6F7F9] border border-slate-300 rounded-lg text-[13px] font-medium text-[#0C1C33] cursor-pointer focus:border-[#1B3A61] focus:outline-none max-w-[165px] sm:max-w-none"
            >
              {ALL_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      {/* Offline Banner */}
      {isOffline && (
        <div
          role="status"
          className="bg-[#92400E] text-white px-4 py-2.5 text-[13px] font-medium flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              Offline mode active. Changes are saved on this device and will sync when back online.
              {pendingSyncCount > 0 && ` (${pendingSyncCount} waiting to sync)`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsOffline(false)}
            className="text-[12px] font-semibold underline underline-offset-2 cursor-pointer whitespace-nowrap"
          >
            Reconnect &amp; sync
          </button>
        </div>
      )}

      {/* Body Layout */}
      <div className="flex-1 flex min-w-0">
        {/* Desktop Sidebar */}
        {role !== 'Parent' && (
          <aside className="hidden lg:flex lg:flex-col w-60 shrink-0 bg-white border-r border-slate-200 p-4 sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto">
            <div className="flex-1">{renderNavLinks()}</div>
            <div className="pt-4 mt-4 border-t border-slate-200 space-y-2">
              <div className="px-2">
                <p className="text-[12px] font-medium text-slate-900 truncate">
                  {userName}
                </p>
                <p className="text-[12px] text-slate-500">Term 3 · 2026 · Nairobi</p>
              </div>
              <button
                type="button"
                onClick={resetDemoData}
                className="w-full flex items-center gap-2 px-2 py-2 text-[12px] font-medium text-slate-500 hover:text-[#0C1C33] hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear all data</span>
              </button>
            </div>
          </aside>
        )}

        {/* Mobile Drawer */}
        {mobileMenuOpen && role !== 'Parent' && (
          <div
            className="fixed inset-0 z-50 lg:hidden bg-[#0C1C33]/50 flex"
            onClick={() => setMobileMenuOpen(false)}
          >
            <div
              className="w-72 max-w-[85vw] bg-white h-full flex flex-col p-4 overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-4 mb-3 border-b border-slate-200">
                <span className="font-semibold text-[#0C1C33]">Menu</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close menu"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1">{renderNavLinks(() => setMobileMenuOpen(false))}</div>
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  setMobileMenuOpen(false);
                }}
                className="mt-4 flex items-center gap-2 px-3 py-2.5 text-[13px] font-medium text-slate-600 border border-slate-200 rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Clear all data</span>
              </button>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main
          className={`flex-1 min-w-0 px-4 py-5 sm:px-6 lg:px-8 lg:py-7 ${
            role !== 'Parent' && mobileBottomItems.length > 1 ? 'pb-24 lg:pb-8' : 'pb-10'
          }`}
        >
          <div className="max-w-6xl mx-auto">{children}</div>
        </main>
      </div>

      {/* Mobile Bottom Nav (non-Parent roles with multiple screens) */}
      {role !== 'Parent' && mobileBottomItems.length > 1 && (
        <nav
          aria-label="Primary mobile navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-slate-200 grid h-16"
          style={{ gridTemplateColumns: `repeat(${mobileBottomItems.length}, minmax(0, 1fr))` }}
        >
          {mobileBottomItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.path === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`flex flex-col items-center justify-center gap-1 min-h-[44px] text-[11px] font-medium ${
                  active ? 'text-[#132A4A]' : 'text-slate-500'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'text-[#B46910]' : ''}`} />
                <span className="truncate max-w-[90%]">{item.label.split(' ')[0]}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
};
