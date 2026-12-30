import type { ReactNode } from 'react';
import {
  BarChart3,
  BookOpen,
  FolderLock,
  LayoutDashboard,
  LogOut,
  PlusCircle,
  Settings,
  Swords,
} from 'lucide-react';
import type { AppSection, UserProfile } from '../shared/types';
import { BrandLogo, UserAvatar } from './BrandMark';

const NAV_ITEMS: Array<{
  id: AppSection;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'create', label: 'Create Quiz', shortLabel: 'Create', icon: PlusCircle },
  { id: 'library', label: 'My Quizzes', shortLabel: 'Library', icon: FolderLock },
  { id: 'practice', label: 'Individual Practice', shortLabel: 'Practice', icon: BookOpen },
  { id: 'arena', label: 'Multiplayer Arena', shortLabel: 'Arena', icon: Swords },
  { id: 'performance', label: 'Performance', shortLabel: 'Stats', icon: BarChart3 },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

const MOBILE_BAR_ITEMS: AppSection[] = [
  'dashboard',
  'create',
  'library',
  'arena',
  'performance',
];

export function AppShell({
  user,
  activeSection,
  onNavigate,
  onLogout,
  children,
}: {
  user: UserProfile;
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const currentMeta = NAV_ITEMS.find((i) => i.id === activeSection) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#0B1220] text-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-[#0B1220] border-r border-[#263449] z-30">
        <div className="h-16 px-6 flex items-center border-b border-[#263449]">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="focus:outline-none"
          >
            <BrandLogo />
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Main Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#14B8A6]/12 text-[#14B8A6] border border-[#14B8A6]/30'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#111C2E] border border-transparent'
                }`}
              >
                <Icon className="w-4.5 h-4.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#263449]">
          <div className="flex items-center gap-3">
            <UserAvatar name={user.displayName} color={user.avatarColor} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#F8FAFC] truncate">{user.displayName}</p>
              <p className="text-xs text-[#94A3B8] truncate">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 rounded-lg text-[#94A3B8] hover:text-[#EF4444] hover:bg-[#1E293B] transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-[#0B1220]/95 backdrop-blur border-b border-[#263449] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden">
              <BrandLogo compact />
            </div>
            <h1 className="text-base lg:text-lg font-semibold text-[#F8FAFC] truncate">
              {currentMeta.label}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="lg:hidden p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#111C2E]"
              aria-label="Settings"
            >
              <Settings className="w-4.5 h-4.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('create')}
              className="px-3.5 py-2 rounded-lg bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              New Quiz
            </button>
          </div>
        </header>

        {/* Page Container */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-[#0B1220]/95 backdrop-blur border-t border-[#263449] grid grid-cols-5 px-1"
      >
        {MOBILE_BAR_ITEMS.map((id) => {
          const item = NAV_ITEMS.find((i) => i.id === id)!;
          const Icon = item.icon;
          const active = activeSection === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                active ? 'text-[#14B8A6]' : 'text-[#94A3B8]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
