import { Languages, Type } from 'lucide-react';
import { t } from '../lib/i18n';
import type { Lang, PageRoute, RegionEmergencyProfile } from '../types/safety';
import { PWAInstallButton } from './PWAInstallButton';

interface FooterProps {
  region: RegionEmergencyProfile;
  lang?: Lang;
  textScale?: 'normal' | 'large';
  onToggleLang?: () => void;
  onToggleTextScale?: () => void;
  onNavigate: (route: PageRoute) => void;
  onOpenAuth: (mode: 'login' | 'admin') => void;
  onOpenSos: () => void;
}

export function Footer({
  region,
  lang = 'en',
  textScale = 'normal',
  onToggleLang,
  onToggleTextScale,
  onNavigate,
  onOpenAuth,
  onOpenSos,
}: FooterProps) {
  const tx = t(lang);

  return (
    <footer className="no-print mt-20 border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <p className="font-display text-lg font-bold tracking-tight text-slate-900">
              {tx.brand}
            </p>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-600">
              Public safety information portal providing active advisories, neighborhood
              facility locations, citizen incident reporting, and household preparedness
              planning.
            </p>
            <p className="mt-4 text-xs text-slate-500">
              Powered by Node.js + SQLite · Personal checklists and family cards stay private on your device.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              {onToggleLang && (
                <button
                  type="button"
                  onClick={onToggleLang}
                  className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Languages className="h-3.5 w-3.5" />
                  {tx.langSwitch}
                </button>
              )}
              {onToggleTextScale && (
                <button
                  type="button"
                  onClick={onToggleTextScale}
                  className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-semibold ${
                    textScale === 'large'
                      ? 'border-blue-700 bg-blue-50 text-blue-800'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <Type className="h-3.5 w-3.5" />
                  {textScale === 'large' ? tx.textSizeNormal : tx.textSizeLarge}
                </button>
              )}
              <PWAInstallButton label={tx.installApp} />
            </div>
          </div>

          <div className="md:col-span-3">
            <h3 className="text-xs font-semibold text-slate-900">Portal Sections</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('overview')}
                  className="cursor-pointer hover:text-slate-900 hover:underline"
                >
                  {tx.navOverview}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('alerts')}
                  className="cursor-pointer hover:text-slate-900 hover:underline"
                >
                  {tx.navAlerts}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('map')}
                  className="cursor-pointer hover:text-slate-900 hover:underline"
                >
                  {tx.navMap}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('report')}
                  className="cursor-pointer hover:text-slate-900 hover:underline"
                >
                  {tx.navReport}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('directory')}
                  className="cursor-pointer hover:text-slate-900 hover:underline"
                >
                  {tx.navDirectory}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenAuth('admin')}
                  className="cursor-pointer font-medium text-slate-800 hover:text-slate-950 hover:underline"
                >
                  {tx.adminPanel}
                </button>
              </li>
            </ul>
          </div>

          <div className="md:col-span-4">
            <h3 className="text-xs font-semibold text-slate-900">
              Emergency Lines · {region.shortLabel}
            </h3>
            <div className="mt-4 divide-y divide-slate-100 border-y border-slate-100">
              {region.quickStrip.slice(0, 3).map((item) => (
                <div key={item.label} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="text-slate-600">{item.label}</span>
                  <a
                    href={`tel:${item.number.replace(/\s+/g, '')}`}
                    className="font-mono font-semibold text-slate-900 tabular-nums hover:text-red-700"
                  >
                    {item.number}
                  </a>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={onOpenSos}
              className="mt-4 cursor-pointer text-sm font-semibold text-red-700 hover:text-red-800 hover:underline"
            >
              {tx.sosButton}
            </button>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-slate-200 pt-6 text-xs text-slate-500 sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} CivicShield Public Safety Portal.</p>
          <p>For immediate life-threatening emergencies, dial your local emergency service directly.</p>
        </div>
      </div>
    </footer>
  );
}
