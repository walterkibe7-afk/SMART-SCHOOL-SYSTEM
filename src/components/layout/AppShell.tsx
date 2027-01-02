import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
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
  CalendarDays,
  Library,
  FileSpreadsheet,
  HeartHandshake,
  History,
  Menu,
  X,
  KeyRound,
  UserCog,
  UserRound,
  LogOut,
  WifiOff,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import {
  ROLE_HOME,
  ROLE_ROUTES,
  useSchool,
} from '../../data/schoolData';
import { PasswordForm, useAuth } from '../../auth';
import { Button, Modal } from '../ui';

interface NavItem {
  path: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  group: 'Core' | 'Operations' | 'Resources' | 'Portal';
}

const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, group: 'Core' },
  { path: '/portal', label: 'My Portal', icon: UserRound, group: 'Core' },
  { path: '/registration', label: 'Class Registration', icon: ClipboardCheck, group: 'Core' },
  { path: '/students', label: 'Students & Parents', icon: Users, group: 'Core' },
  { path: '/exams', label: 'Exams', icon: FileSpreadsheet, group: 'Core' },
  { path: '/calendar', label: 'Calendar', icon: CalendarDays, group: 'Core' },
  { path: '/teachers', label: 'Teachers', icon: GraduationCap, group: 'Core' },
  { path: '/finance', label: 'Finance', icon: Wallet, group: 'Operations' },
  { path: '/transport', label: 'Transport', icon: Bus, group: 'Operations' },
  { path: '/kitchen', label: 'Kitchen', icon: Utensils, group: 'Operations' },
  { path: '/sports', label: 'Sports', icon: Trophy, group: 'Operations' },
  { path: '/uniform', label: 'Uniform', icon: Shirt, group: 'Resources' },
  { path: '/books', label: 'Books', icon: BookOpen, group: 'Resources' },
  { path: '/library', label: 'Library', icon: Library, group: 'Resources' },
  { path: '/accounts', label: 'Accounts', icon: UserCog, group: 'Portal' },
  { path: '/audit', label: 'Audit Log', icon: History, group: 'Portal' },
  { path: '/parent', label: 'Parent Portal', icon: HeartHandshake, group: 'Portal' },
  { path: '/drive', label: 'My Bus', icon: Bus, group: 'Core' },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    role,
    userName,
    term,
    year,
    isOnline,
    usingCache,
    syncingQueue,
    queuedMutations,
    syncOfflineQueue,
    discardOfflineMutation,
    forceOfflineMutation,
  } = useSchool();
  const { signOut } = useAuth();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const pendingCount = queuedMutations.filter((m) => m.status === 'pending' || m.status === 'syncing').length;
  const conflictsAndErrors = queuedMutations.filter((m) => m.status === 'conflict' || m.status === 'failed');
  /** Parents and drivers have one screen, so they need no menu. */
  const oneScreen = role === 'Parent' || role === 'Driver';

  const visibleNav = NAV_ITEMS.filter((item) => ROLE_ROUTES[role].includes(item.path));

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
          {!oneScreen && (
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
            className="min-w-0 truncate text-[15px] sm:text-[17px] font-semibold tracking-tight text-[#0C1C33]"
          >
            Mlimani Ridge School
          </Link>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <span className="hidden sm:inline text-[13px] font-medium text-[#0C1C33] max-w-[220px] truncate">{userName}</span>
          <button
            type="button"
            onClick={() => setPasswordOpen(true)}
            aria-label="Change password"
            title="Change password"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void signOut().catch((e) => window.alert(e.message))}
            aria-label="Sign out"
            title="Sign out"
            className="min-w-[40px] min-h-[40px] px-2 sm:px-3 inline-flex items-center justify-center rounded-lg border border-slate-300 text-[13px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-4 h-4 sm:hidden" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <Modal open={passwordOpen} onClose={() => setPasswordOpen(false)} title="Change password">
        <PasswordForm shared={role === 'Parent'} onDone={() => setPasswordOpen(false)} onCancel={() => setPasswordOpen(false)} cancelLabel="Cancel" />
      </Modal>

      {/* Body Layout */}
      <div className="flex-1 flex min-w-0">
        {/* Desktop Sidebar */}
        {!oneScreen && (
          <aside className="hidden lg:flex lg:flex-col w-60 shrink-0 bg-white border-r border-slate-200 p-4 sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto">
            <div className="flex-1">{renderNavLinks()}</div>
            <div className="pt-4 mt-4 border-t border-slate-200 space-y-2">
              <div className="px-2">
                <p className="text-[12px] font-medium text-slate-900 truncate">
                  {userName}
                </p>
                <p className="text-[12px] text-slate-500">{term} · {year} · Nairobi</p>
              </div>
            </div>
          </aside>
        )}

        {/* Mobile Drawer */}
        {mobileMenuOpen && !oneScreen && (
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
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main
          className={`flex-1 min-w-0 px-4 py-5 sm:px-6 lg:px-8 lg:py-7 ${
            !oneScreen && mobileBottomItems.length > 1 ? 'pb-24 lg:pb-8' : 'pb-10'
          }`}
        >
          <div className="max-w-6xl mx-auto">
            {(!isOnline || usingCache || pendingCount > 0) && (
              <div
                role="status"
                className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-900"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <WifiOff className="w-4 h-4 shrink-0 text-amber-700" />
                  <p className="font-medium">
                    {!isOnline || usingCache
                      ? 'Offline mode — showing cached school records. Class registers and bus boarding marks will queue and sync when reconnected.'
                      : `${pendingCount} offline ${pendingCount === 1 ? 'change' : 'changes'} waiting to sync.`}
                  </p>
                </div>
                {pendingCount > 0 && isOnline && (
                  <Button size="sm" variant="secondary" disabled={syncingQueue} onClick={() => void syncOfflineQueue()}>
                    <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${syncingQueue ? 'animate-spin' : ''}`} />
                    {syncingQueue ? 'Syncing…' : 'Sync now'}
                  </Button>
                )}
              </div>
            )}

            {conflictsAndErrors.length > 0 && (
              <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 space-y-3 text-sm">
                <div className="flex items-center gap-2 font-semibold text-red-900">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-red-700" />
                  <span>Offline sync {conflictsAndErrors.some((m) => m.status === 'conflict') ? 'conflict' : 'error'}</span>
                </div>
                <ul className="space-y-2">
                  {conflictsAndErrors.map((m) => (
                    <li key={m.id} className="bg-white border border-red-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-[#0C1C33]">{m.label}</p>
                        <p className="text-[13px] text-red-700 mt-0.5">{m.conflictDetail ?? m.error}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="secondary" onClick={() => void discardOfflineMutation(m.id)}>
                          Keep server version
                        </Button>
                        {(m.kind === 'register_change' || m.kind === 'trip_mark' || m.status === 'failed') && (
                          <Button size="sm" onClick={() => void forceOfflineMutation(m.id)}>
                            {m.status === 'conflict' ? 'Overwrite with my marks' : 'Retry'}
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {children}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Nav (non-Parent roles with multiple screens) */}
      {!oneScreen && mobileBottomItems.length > 1 && (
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
                <span className="truncate max-w-[90%]">{item.path === '/portal' ? 'Portal' : item.label.split(' ')[0]}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
};
