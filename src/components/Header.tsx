import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { t } from '../lib/i18n';
import type { AuthUser, Lang, PageRoute } from '../types/safety';

interface HeaderProps {
  activeRoute: PageRoute;
  currentUser: AuthUser | null;
  lang?: Lang;
  onNavigate: (route: PageRoute) => void;
  onOpenAuth: (mode: 'login' | 'admin') => void;
  onOpenSos: () => void;
}

export function Header({
  activeRoute,
  currentUser,
  lang = 'en',
  onNavigate,
  onOpenAuth,
  onOpenSos,
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const tx = t(lang);

  const navItems: { id: PageRoute; label: string }[] = [
    { id: 'overview', label: tx.navOverview },
    { id: 'alerts', label: tx.navAlerts },
    { id: 'map', label: tx.navMap },
    { id: 'report', label: tx.navReport },
    { id: 'directory', label: tx.navDirectory },
  ];

  const handleNav = (route: PageRoute) => {
    onNavigate(route);
    setMobileMenuOpen(false);
  };

  const handleAccountClick = () => {
    setMobileMenuOpen(false);
    if (currentUser?.role === 'admin') {
      onNavigate('admin');
    } else {
      onOpenAuth('login');
    }
  };

  const accountLabel = currentUser
    ? currentUser.role === 'admin'
      ? tx.adminPanel
      : currentUser.name.split(' ')[0]
    : tx.signIn;

  return (
    <header className="no-print sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => handleNav('overview')}
          className="font-display shrink-0 cursor-pointer whitespace-nowrap text-lg font-bold tracking-tight text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700"
        >
          {tx.brand}
        </button>

        {/* Zone 2: 5 concise single-line text nav links */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-7 md:flex"
        >
          {navItems.map((item) => {
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`shrink-0 cursor-pointer whitespace-nowrap border-b-2 py-1 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700 ${
                  isActive
                    ? 'border-blue-700 text-slate-900'
                    : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Account link + primary SOS action */}
        <div className="flex shrink-0 items-center gap-4">
          <button
            type="button"
            onClick={handleAccountClick}
            className="hidden shrink-0 cursor-pointer whitespace-nowrap text-sm font-medium text-slate-700 transition-colors hover:text-slate-950 hover:underline md:inline-block"
          >
            {accountLabel}
          </button>

          <button
            type="button"
            onClick={onOpenSos}
            className="shrink-0 cursor-pointer whitespace-nowrap rounded-md bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors duration-150 hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 sm:text-sm"
          >
            {tx.sosButton}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 md:hidden"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-slate-200 bg-white px-4 py-3 md:hidden"
        >
          <div className="flex flex-col divide-y divide-slate-100">
            {navItems.map((item) => {
              const isActive = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`flex min-h-[44px] w-full cursor-pointer items-center justify-between px-2 text-left text-sm font-medium ${
                    isActive ? 'text-blue-700' : 'text-slate-700'
                  }`}
                >
                  <span>{item.label}</span>
                  {isActive && <span className="text-xs font-normal text-blue-700">Current</span>}
                </button>
              );
            })}
            <button
              type="button"
              onClick={handleAccountClick}
              className="flex min-h-[44px] w-full cursor-pointer items-center justify-between px-2 text-left text-sm font-medium text-slate-900"
            >
              <span>{accountLabel}</span>
            </button>
            {currentUser?.role !== 'admin' && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('admin');
                }}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-between px-2 text-left text-sm font-medium text-slate-600"
              >
                <span>Admin Sign In</span>
              </button>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
